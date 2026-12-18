import type { HealPatch } from './adjustments'
import type { Size } from './geometry'
import { rasterizeStrokes, type BrushStroke } from './masks'

/** Longest side the fill is computed at; keeps it quick on phones. */
const WORK_EDGE = 420

function runInpaint(rgba: Uint8ClampedArray, w: number, h: number, mask: Uint8Array): Promise<Uint8ClampedArray> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./inpaint.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ out?: Uint8ClampedArray; error?: string }>) => {
      worker.terminate()
      if (e.data.out) resolve(e.data.out)
      else reject(new Error(e.data.error ?? 'Gagal mengisi area'))
    }
    worker.onerror = (e) => {
      worker.terminate()
      reject(new Error(e.message || 'Gagal mengisi area'))
    }
    worker.postMessage({ rgba, w, h, mask }, [rgba.buffer, mask.buffer])
  })
}

/**
 * Remove whatever is under a brush stroke. `source` is the current photo
 * (with earlier fixes applied) at preview size. Returns the patch rectangle
 * and a canvas holding the filled pixels with a soft-edged alpha.
 */
export async function healStroke(
  source: HTMLCanvasElement,
  src: Size,
  stroke: BrushStroke,
  id: string,
  key: string,
): Promise<{ patch: HealPatch; canvas: HTMLCanvasElement }> {
  const pts = stroke.points
  const long = Math.max(src.w, src.h)
  const rPx = (stroke.size * long) / 2
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < pts.length; i += 2) {
    minX = Math.min(minX, pts[i] * src.w)
    maxX = Math.max(maxX, pts[i] * src.w)
    minY = Math.min(minY, pts[i + 1] * src.h)
    maxY = Math.max(maxY, pts[i + 1] * src.h)
  }
  // context around the hole: generous, so there is texture to copy from
  const holeW = maxX - minX + 2 * rPx
  const holeH = maxY - minY + 2 * rPx
  const margin = Math.max(24, Math.max(holeW, holeH) * 0.9)
  const x0 = Math.max(0, Math.floor(minX - rPx - margin))
  const y0 = Math.max(0, Math.floor(minY - rPx - margin))
  const x1 = Math.min(src.w, Math.ceil(maxX + rPx + margin))
  const y1 = Math.min(src.h, Math.ceil(maxY + rPx + margin))
  const bw = Math.max(1, x1 - x0)
  const bh = Math.max(1, y1 - y0)

  // stroke mask at full region size (soft alpha, used for blending)
  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = bw
  maskCanvas.height = bh
  const local: BrushStroke = {
    ...stroke,
    feather: 0.25,
    // grow the brush slightly so edges of the object are covered
    size: (stroke.size * 1.15 * long) / Math.max(bw, bh),
    points: pts.map((v, i) => (i % 2 === 0 ? (v * src.w - x0) / bw : (v * src.h - y0) / bh)),
  }
  rasterizeStrokes(maskCanvas.getContext('2d')!, [local])

  // work at a reduced size
  const s = Math.min(1, WORK_EDGE / Math.max(bw, bh))
  const ww = Math.max(8, Math.round(bw * s))
  const wh = Math.max(8, Math.round(bh * s))
  const work = document.createElement('canvas')
  work.width = ww
  work.height = wh
  const wctx = work.getContext('2d', { willReadFrequently: true })!
  wctx.drawImage(source, x0, y0, bw, bh, 0, 0, ww, wh)
  const rgba = wctx.getImageData(0, 0, ww, wh).data
  wctx.clearRect(0, 0, ww, wh)
  wctx.drawImage(maskCanvas, 0, 0, ww, wh)
  const malpha = wctx.getImageData(0, 0, ww, wh).data
  const hole = new Uint8Array(ww * wh)
  for (let i = 0; i < hole.length; i++) hole[i] = malpha[i * 4 + 3] > 8 ? 1 : 0

  const filled = await runInpaint(new Uint8ClampedArray(rgba), ww, wh, hole)

  // upscale the fill back to region size and keep it only under the (soft) stroke
  const fillCanvas = document.createElement('canvas')
  fillCanvas.width = ww
  fillCanvas.height = wh
  fillCanvas.getContext('2d')!.putImageData(new ImageData(filled as Uint8ClampedArray<ArrayBuffer>, ww, wh), 0, 0)
  const out = document.createElement('canvas')
  out.width = bw
  out.height = bh
  const octx = out.getContext('2d')!
  octx.imageSmoothingQuality = 'high'
  octx.drawImage(fillCanvas, 0, 0, bw, bh)
  octx.globalCompositeOperation = 'destination-in'
  octx.drawImage(maskCanvas, 0, 0)
  octx.globalCompositeOperation = 'source-over'

  return {
    patch: { id, key, x: x0 / src.w, y: y0 / src.h, w: bw / src.w, h: bh / src.h },
    canvas: out,
  }
}
