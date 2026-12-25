/**
 * On-device AI selection. The photo never leaves the phone; the models run in
 * a worker (see segment.worker.ts) and load only on first use.
 */
import type { MaskData, Point } from './segment'
import type { SegmentJob, SegmentReply } from './segment.worker'

type Source = HTMLCanvasElement | HTMLImageElement
/** Resolution the masks are made at. */
const MASK_EDGE = 1536
/** The models take a lot of memory for a phone; let go of them when unused. */
const IDLE_MS = 90_000

let worker: Worker | null = null
let idle = 0
let queue: Promise<unknown> = Promise.resolve()

function stopWorker() {
  worker?.terminate()
  worker = null
}

function runJob(job: SegmentJob, onStatus: (text: string) => void): Promise<{ mask: MaskData; rough: boolean }> {
  clearTimeout(idle)
  worker ??= new Worker(new URL('./segment.worker.ts', import.meta.url), { type: 'module' })
  const w = worker
  return new Promise<{ mask: MaskData; rough: boolean }>((resolve, reject) => {
    w.onmessage = (e: MessageEvent<SegmentReply>) => {
      const m = e.data
      if (m.type === 'progress') onStatus(`Mengunduh model AI… ${Math.min(100, Math.round((m.loaded / m.total) * 100))}% (sekali saja)`)
      else if (m.type === 'working') onStatus('AI sedang mengenali objek…')
      else if (m.type === 'done') resolve(m)
      else reject(new Error(m.message))
    }
    w.onerror = () => {
      stopWorker()
      reject(new Error('Deteksi AI tidak bisa dijalankan. Coba muat ulang halaman.'))
    }
    w.postMessage(job)
  }).finally(() => {
    idle = window.setTimeout(stopWorker, IDLE_MS)
  })
}

/** One job at a time: the worker holds a single conversation. */
function enqueue(job: SegmentJob, onStatus: (text: string) => void) {
  onStatus('AI sedang mengenali objek…')
  const p = queue.then(() => runJob(job, onStatus))
  queue = p.catch(() => {})
  return p
}

function pixels(source: Source, w: number, h: number): ImageData {
  const s = Math.min(1, MASK_EDGE / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * s))
  c.height = Math.max(1, Math.round(h * s))
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, c.width, c.height)
  return ctx.getImageData(0, 0, c.width, c.height)
}

/** The app stores masks as images with the selection in the alpha channel. */
function toCanvas(m: MaskData): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = m.w
  c.height = m.h
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(m.w, m.h)
  for (let i = 0; i < m.data.length; i++) {
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255
    img.data[i * 4 + 3] = m.data[i]
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function fromImage(img: CanvasImageSource & { width: number; height: number }): MaskData {
  const c = document.createElement('canvas')
  c.width = img.width
  c.height = img.height
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0)
  const px = ctx.getImageData(0, 0, c.width, c.height).data
  const data = new Uint8Array(c.width * c.height)
  for (let i = 0; i < data.length; i++) data[i] = px[i * 4 + 3]
  return { data, w: c.width, h: c.height }
}

/**
 * Selects the main object of the photo, whatever it is. `rough` means the
 * precise model could not be loaded and the edges are approximate.
 */
export async function detectSubject(source: Source, w: number, h: number, onStatus: (text: string) => void) {
  const { mask, rough } = await enqueue({ kind: 'auto', image: pixels(source, w, h) }, onStatus)
  return { raster: toCanvas(mask), rough }
}

/** Selects the object at a point (source uv). */
export async function detectObject(source: Source, w: number, h: number, point: Point, onStatus: (text: string) => void) {
  const { mask } = await enqueue({ kind: 'point', image: pixels(source, w, h), point }, onStatus)
  return toCanvas(mask)
}

/** Whether a stored selection covers a point (source uv). */
export function isSelected(img: CanvasImageSource & { width: number; height: number }, p: Point): boolean {
  const c = document.createElement('canvas')
  c.width = c.height = 1
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, -Math.floor(p.x * img.width), -Math.floor(p.y * img.height))
  return ctx.getImageData(0, 0, 1, 1).data[3] > 127
}

/** Selects the part at a point that should be taken away from an earlier selection. */
export async function detectCut(
  source: Source,
  w: number,
  h: number,
  base: CanvasImageSource & { width: number; height: number },
  point: Point,
  onStatus: (text: string) => void,
) {
  const { mask } = await enqueue({ kind: 'cut', image: pixels(source, w, h), point, base: fromImage(base) }, onStatus)
  return toCanvas(mask)
}
