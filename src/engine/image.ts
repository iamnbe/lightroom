import type { EditState } from './adjustments'
import { outputSize } from './geometry'
import { Renderer } from './renderer'

/** iOS Safari refuses canvases larger than ~16.7 MP. */
const MAX_AREA = 16_000_000

export interface Decoded {
  source: HTMLCanvasElement | HTMLImageElement
  width: number
  height: number
}

export async function decodeBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return img
  } finally {
    // the decoded image stays usable after revoking
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

/** Scale an image so it fits a long-edge limit and the iOS area limit. */
export function fitImage(img: HTMLImageElement, maxEdge: number): Decoded {
  const w0 = img.naturalWidth
  const h0 = img.naturalHeight
  let s = Math.min(1, maxEdge / Math.max(w0, h0))
  s = Math.min(s, Math.sqrt(MAX_AREA / (w0 * h0)))
  if (s >= 1) return { source: img, width: w0, height: h0 }
  const w = Math.max(1, Math.round(w0 * s))
  const h = Math.max(1, Math.round(h0 * s))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, w, h)
  return { source: c, width: w, height: h }
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/jpeg', quality = 0.92): Promise<Blob> {
  return new Promise((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal membuat file gambar'))), type, quality),
  )
}

/** Long edge of the home page cover. */
export const COVER_EDGE = 1440

export async function makeThumbnail(src: CanvasImageSource, w: number, h: number, edge = 360): Promise<Blob> {
  const s = Math.min(1, edge / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * s))
  c.height = Math.max(1, Math.round(h * s))
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, c.width, c.height)
  return canvasToBlob(c, 'image/jpeg', 0.8)
}

export interface ExportOptions {
  type: 'image/jpeg' | 'image/png'
  quality: number
  /** Long edge in px; 0 = full size. */
  maxEdge: number
}

/** Render the original at full resolution with all edits and encode it. */
export async function exportPhoto(
  original: Blob,
  state: EditState,
  opts: ExportOptions,
  loadRaster?: (key: string) => Promise<Blob | undefined>,
): Promise<Blob> {
  const img = await decodeBlob(original)
  const canvas = document.createElement('canvas')
  const r = new Renderer(canvas)
  try {
    const limit = r.maxTextureSize
    const fitted = fitImage(img, limit)
    r.setImage(fitted.source, fitted.width, fitted.height)
    for (const h of state.heals) {
      const blob = loadRaster && (await loadRaster(h.key))
      if (blob) r.setHealPatch(h.key, await decodeBlob(blob))
    }
    const subjectKeys = state.masks.flatMap((m) => m.layers.map((l) => l.subjectKey))
    if (state.lensBlur.amount > 0 && state.lensBlur.focus === 'subject') subjectKeys.push(state.lensBlur.subjectKey)
    for (const key of subjectKeys) {
      if (!key || !loadRaster) continue
      const blob = await loadRaster(key)
      if (blob) r.setSubjectRaster(key, await decodeBlob(blob))
    }
    let out = outputSize({ w: fitted.width, h: fitted.height }, state.geometry)
    if (opts.maxEdge > 0 && Math.max(out.w, out.h) > opts.maxEdge) {
      const s = opts.maxEdge / Math.max(out.w, out.h)
      out = { w: Math.round(out.w * s), h: Math.round(out.h * s) }
    }
    canvas.width = out.w
    canvas.height = out.h
    r.render(state)
    return await canvasToBlob(canvas, opts.type, opts.quality)
  } finally {
    r.dispose()
  }
}

/** Share to the iOS share sheet (Save Image → Photos) or fall back to a download. */
export async function saveOrShare(blob: Blob, filename: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'downloaded'
}
