/**
 * AI selection, off the main thread so the editor stays responsive.
 *
 * Two models work together, both on the device:
 *  - U²-Net-P finds what stands out in the photo, whatever it is (Apache-2.0, 4.6 MB, served by the app);
 *  - MediaPipe's interactive segmenter turns points on an object into a precise mask (Apache-2.0, 30 MB).
 */
import type { InteractiveSegmenter } from '@mediapipe/tasks-vision'
import type { InferenceSession } from 'onnxruntime-web/wasm'
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { combineMasks, coverage, mainRegions, overlap, promptPoints, regionAt, resizeMask, valueAt, type MaskData, type Point } from './segment'

export type SegmentJob =
  | { kind: 'auto'; image: ImageData }
  | { kind: 'point'; image: ImageData; point: Point }
  | { kind: 'refine'; image: ImageData; point: Point; op: 'add' | 'subtract'; base: MaskData }

export type SegmentReply =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'working' }
  | { type: 'done'; mask: MaskData; rough: boolean }
  | { type: 'error'; message: string }

const SEGMENTER_URL =
  'https://storage.googleapis.com/mediapipe-models/interactive_segmenter_v2/magic_touch/int8/1/interactive_segmentation.task'
const SALIENCY_URL = `${import.meta.env.BASE_URL}models/u2netp.onnx`
/** Not cleared by the service worker, so the large model is downloaded once. */
const MODEL_CACHE = 'kilau-models-v1'

const post = (m: SegmentReply, transfer: Transferable[] = []) => self.postMessage(m, { transfer })

async function loadSegmenterModel(): Promise<Uint8Array> {
  const cache = await caches.open(MODEL_CACHE).catch(() => null)
  const hit = await cache?.match(SEGMENTER_URL)
  if (hit) return new Uint8Array(await hit.arrayBuffer())
  const res = await fetch(SEGMENTER_URL)
  if (!res.ok || !res.body) throw new Error('Model AI gagal diunduh')
  const total = Number(res.headers.get('content-length')) || 30_525_312
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let loaded = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.length
    post({ type: 'progress', loaded, total })
  }
  const blob = new Blob(chunks)
  // a full disk must not stop the detection
  await cache?.put(SEGMENTER_URL, new Response(blob)).catch(() => {})
  return new Uint8Array(await blob.arrayBuffer())
}

let segmenterP: Promise<InteractiveSegmenter> | null = null
function getSegmenter() {
  segmenterP ??= (async () => {
    const { FilesetResolver, InteractiveSegmenter } = await import('@mediapipe/tasks-vision')
    const [fileset, modelAssetBuffer] = await Promise.all([
      FilesetResolver.forVisionTasks(new URL(`${import.meta.env.BASE_URL}mediapipe`, self.location.origin).href, true),
      loadSegmenterModel(),
    ])
    post({ type: 'working' })
    // the GPU delegate returns empty masks for this model on some devices
    return InteractiveSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer, delegate: 'CPU' },
      canvas: new OffscreenCanvas(1, 1),
    })
  })()
  segmenterP.catch(() => (segmenterP = null))
  return segmenterP
}

const POSITIVE = 1
const NEGATIVE = 2

/** Pixels the model is unsure about would show as a faint haze: push them to in or out, keeping a soft edge. */
const sureness = (v: number) => Math.round(Math.min(1, Math.max(0, (v - 0.25) * 2)) * 255)

async function segment(image: ImageData, points: Point[], exclude: Point[] = []): Promise<MaskData> {
  const seg = await getSegmenter()
  seg.setImage(image)
  const stroke = (brushMode: number) => (p: Point) => ({ brushMode, point: [p], isCompleted: true })
  const mask = seg.segment([...points.map(stroke(POSITIVE)), ...exclude.map(stroke(NEGATIVE))])
  const values = mask.getAsFloat32Array()
  const data = new Uint8Array(values.length)
  for (let i = 0; i < data.length; i++) data[i] = sureness(values[i])
  const out = { data, w: mask.width, h: mask.height }
  mask.close()
  return resizeMask(out, image.width, image.height)
}

let saliencyP: Promise<{ ort: typeof import('onnxruntime-web/wasm'); session: InferenceSession }> | null = null
function getSaliency() {
  saliencyP ??= (async () => {
    const ort = await import('onnxruntime-web/wasm')
    ort.env.wasm.numThreads = 1 // threads need cross-origin isolation
    ort.env.wasm.wasmPaths = { wasm: ortWasmUrl }
    return { ort, session: await ort.InferenceSession.create(SALIENCY_URL) }
  })()
  saliencyP.catch(() => (saliencyP = null))
  return saliencyP
}

const SALIENCY_SIZE = 320

/** What stands out in the photo, as a coarse mask. */
async function saliency(image: ImageData): Promise<MaskData> {
  const { ort, session } = await getSaliency()
  const n = SALIENCY_SIZE
  const full = new OffscreenCanvas(image.width, image.height)
  full.getContext('2d')!.putImageData(image, 0, 0)
  const ctx = new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(full, 0, 0, n, n)
  const px = ctx.getImageData(0, 0, n, n).data
  const input = new Float32Array(3 * n * n)
  const mean = [0.485, 0.456, 0.406]
  const std = [0.229, 0.224, 0.225]
  for (let i = 0; i < n * n; i++) for (let c = 0; c < 3; c++) input[c * n * n + i] = (px[i * 4 + c] / 255 - mean[c]) / std[c]
  const result = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, n, n]) })
  const raw = result[session.outputNames[0]].data as Float32Array
  let hi = 0
  for (const v of raw) hi = Math.max(hi, v)
  // nothing stands out: stretching the values would only select noise
  if (hi < 0.3) return { data: new Uint8Array(n * n), w: n, h: n }
  const data = new Uint8Array(n * n)
  for (let i = 0; i < data.length; i++) data[i] = Math.round(Math.min(1, raw[i] / hi) * 255)
  return { data, w: n, h: n }
}

async function auto(image: ImageData): Promise<{ mask: MaskData; rough: boolean }> {
  const found = await saliency(image)
  const regions = mainRegions(found.data.map((v) => (v > 127 ? 1 : 0)), found.w, found.h)
  if (!regions.length || coverage(found) < 0.002) throw new Error('Tidak ada objek utama yang menonjol. Coba "Objek", lalu ketuk bagian yang ingin dipilih.')
  const kept = new Uint8Array(found.data.length)
  for (const region of regions) for (const i of region) kept[i] = 1
  // drop stray specks but keep the soft edge around the main regions
  const coarse = resizeMask({ ...found, data: found.data.map((v, i) => (kept[i] || v <= 127 ? v : 0)) }, image.width, image.height)
  try {
    const mask = await segment(image, promptPoints(regions, found.w, found.h))
    // the two models should agree on what the object is
    if (overlap(mask, coarse) >= 0.5) return { mask, rough: false }
    return { mask: coarse, rough: false }
  } catch (e) {
    console.warn('Interactive segmenter unavailable, using the coarse mask', e)
    return { mask: coarse, rough: true }
  }
}

/** The object at a point, without unrelated areas the model was unsure about. */
async function objectAt(image: ImageData, point: Point): Promise<MaskData> {
  const mask = regionAt(await segment(image, [point]), point)
  if (!mask) throw new Error('Objek di titik itu tidak dikenali. Coba ketuk bagian tengah objeknya.')
  return mask
}

async function refine(job: Extract<SegmentJob, { kind: 'refine' }>): Promise<MaskData> {
  const { image, point, op } = job
  const base = resizeMask(job.base, image.width, image.height)
  const selected = valueAt(base, point) > 127
  if (op === 'add' && selected) throw new Error('Bagian itu sudah terpilih.')
  if (op === 'subtract' && !selected) throw new Error('Bagian itu memang belum terpilih.')
  const area = await objectAt(image, point)
  if (op === 'add' || overlap(area, base) < 0.5) return combineMasks(base, area, op)
  // the tap selected the whole object: ask for the object without the tapped part instead
  const regions = mainRegions(base.data.map((v) => (v > 127 ? 1 : 0)), base.w, base.h)
  const inside = promptPoints(regions, base.w, base.h).filter((p) => Math.hypot(p.x - point.x, p.y - point.y) > 0.08)
  const rest = await segment(image, inside, [point])
  if (valueAt(rest, point) > 127) throw new Error('AI menganggap bagian itu menyatu dengan objeknya, jadi tidak bisa dipisahkan.')
  return combineMasks(base, { ...rest, data: rest.data.map((v) => 255 - v) }, 'subtract')
}

self.onmessage = async (e: MessageEvent<SegmentJob>) => {
  const job = e.data
  try {
    const { mask, rough } =
      job.kind === 'auto'
        ? await auto(job.image)
        : { mask: job.kind === 'point' ? await objectAt(job.image, job.point) : await refine(job), rough: false }
    post({ type: 'done', mask, rough }, [mask.data.buffer])
  } catch (err) {
    post({ type: 'error', message: (err as Error).message || 'Deteksi AI gagal' })
  }
}
