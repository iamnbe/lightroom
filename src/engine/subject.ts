/**
 * On-device subject selection with MediaPipe's DeepLab v3 segmenter.
 * Everything runs in the browser; the photo never leaves the phone.
 * The library (~15 MB of WebAssembly) and model (~3 MB) load only on first use.
 */
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/1/deeplab_v3.tflite'

/**
 * DeepLab (Pascal VOC) classes that count as a subject. Furniture, plants and
 * screens (chair 9, dining table 11, potted plant 16, sofa 18, tv 20) are left
 * out because they are usually background.
 */
const SUBJECT_CLASSES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 13, 14, 15, 17, 19])

type Segmenter = import('@mediapipe/tasks-vision').ImageSegmenter
let segmenterP: Promise<Segmenter> | null = null

async function getSegmenter(): Promise<Segmenter> {
  segmenterP ??= (async () => {
    const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision')
    const fileset = await FilesetResolver.forVisionTasks(`${import.meta.env.BASE_URL}mediapipe`)
    const make = (delegate: 'GPU' | 'CPU') =>
      ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'IMAGE',
        outputCategoryMask: true,
        outputConfidenceMasks: false,
      })
    try {
      return await make('GPU')
    } catch {
      return await make('CPU')
    }
  })()
  segmenterP.catch(() => (segmenterP = null))
  return segmenterP
}

/**
 * Returns a canvas whose alpha channel is the subject (anything that is not
 * background furniture: people, animals, vehicles, ...), soft-edged and sized like the photo.
 */
export async function detectSubject(source: HTMLCanvasElement | HTMLImageElement, w: number, h: number): Promise<HTMLCanvasElement> {
  const seg = await getSegmenter()
  const result = seg.segment(source)
  const mask = result.categoryMask
  if (!mask) throw new Error('Subjek tidak terdeteksi')
  const mw = mask.width
  const mh = mask.height
  const cats = mask.getAsUint8Array()
  const small = document.createElement('canvas')
  small.width = mw
  small.height = mh
  const sctx = small.getContext('2d')!
  const img = sctx.createImageData(mw, mh)
  const keep = mainRegions(cats, mw, mh)
  let found = 0
  for (let i = 0; i < cats.length; i++) {
    const on = keep[i] ? 255 : 0
    found += on ? 1 : 0
    img.data[i * 4] = 255
    img.data[i * 4 + 1] = 255
    img.data[i * 4 + 2] = 255
    img.data[i * 4 + 3] = on
  }
  mask.close()
  result.close()
  if (found < cats.length * 0.002) throw new Error('Tidak ada subjek yang terdeteksi di foto ini')
  sctx.putImageData(img, 0, 0)
  // upscale with smoothing for soft edges
  const s = 1024 / Math.max(w, h)
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(w * s))
  out.height = Math.max(1, Math.round(h * s))
  const ctx = out.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(small, 0, 0, out.width, out.height)
  return out
}

/**
 * Keep only the main subject regions: connected areas of subject pixels at
 * least 15% the size of the largest one. Drops small false detections.
 */
export function mainRegions(cats: Uint8Array, w: number, h: number): Uint8Array {
  const label = new Int32Array(w * h).fill(-1)
  const sizes: number[] = []
  const stack: number[] = []
  for (let start = 0; start < cats.length; start++) {
    if (label[start] !== -1 || !SUBJECT_CLASSES.has(cats[start])) continue
    const id = sizes.length
    let size = 0
    label[start] = id
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()!
      size++
      const x = i % w
      const y = (i - x) / w
      const visit = (j: number) => {
        if (label[j] === -1 && SUBJECT_CLASSES.has(cats[j])) {
          label[j] = id
          stack.push(j)
        }
      }
      if (x > 0) visit(i - 1)
      if (x < w - 1) visit(i + 1)
      if (y > 0) visit(i - w)
      if (y < h - 1) visit(i + w)
    }
    sizes.push(size)
  }
  const max = Math.max(0, ...sizes)
  const out = new Uint8Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = label[i] >= 0 && sizes[label[i]] >= max * 0.15 ? 1 : 0
  return out
}
