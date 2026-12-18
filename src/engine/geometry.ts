import { DEFAULT_LENS, lensUnwarp, lensWarp, type LensCorrection } from './lens'
import type { Crop, Geometry } from './adjustments'

export interface Size {
  w: number
  h: number
}

/** Size of the image after quarter-turn rotation. */
export function orientedSize(src: Size, rotate90: number): Size {
  return rotate90 % 2 === 1 ? { w: src.h, h: src.w } : { ...src }
}

/** Pixel size of the final (cropped) output for a source image. */
export function outputSize(src: Size, g: Geometry): Size {
  const o = orientedSize(src, g.rotate90)
  return {
    w: Math.max(1, Math.round(o.w * g.crop.w)),
    h: Math.max(1, Math.round(o.h * g.crop.h)),
  }
}

/** Map an oriented-image normalized coordinate back to source texture uv. */
export function orientedToSource(x: number, y: number, rotate90: number, flipH: boolean): [number, number] {
  const ox = flipH ? 1 - x : x
  switch (rotate90 % 4) {
    case 1:
      return [y, 1 - ox]
    case 2:
      return [1 - ox, 1 - y]
    case 3:
      return [1 - y, ox]
    default:
      return [ox, y]
  }
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v))
}

/**
 * Shrink a crop rectangle (around its center) so that, once the image is
 * straightened by `degrees`, no area outside the photo shows up.
 */
export function fitCropToStraighten(crop: Crop, degrees: number, oriented: Size): Crop {
  const W = oriented.w
  const H = oriented.h
  const t = (degrees * Math.PI) / 180
  const cos = Math.cos(t)
  const sin = Math.sin(t)
  const cx = clamp((crop.x + crop.w / 2) * W, 0, W)
  const cy = clamp((crop.y + crop.h / 2) * H, 0, H)
  const hw = (crop.w * W) / 2
  const hh = (crop.h * H) / 2
  let s = 1
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const dx = sx * hw
    const dy = sy * hh
    // Same rotation the shader uses to sample: q = c + R(t) * d
    const qx = cos * dx - sin * dy
    const qy = sin * dx + cos * dy
    if (qx > 1e-9) s = Math.min(s, (W - cx) / qx)
    if (qx < -1e-9) s = Math.min(s, -cx / qx)
    if (qy > 1e-9) s = Math.min(s, (H - cy) / qy)
    if (qy < -1e-9) s = Math.min(s, -cy / qy)
  }
  s = clamp(s, 0.05, 1)
  const w = crop.w * s
  const h = crop.h * s
  return { x: cx / W - w / 2, y: cy / H - h / 2, w, h }
}

/** Keep a crop inside the unit square with a minimum size. */
export function clampCrop(c: Crop, min = 0.05): Crop {
  const w = clamp(c.w, min, 1)
  const h = clamp(c.h, min, 1)
  return { x: clamp(c.x, 0, 1 - w), y: clamp(c.y, 0, 1 - h), w, h }
}

/** Largest centered crop with the given pixel aspect ratio (w/h). */
export function cropForAspect(aspect: number, oriented: Size, around?: Crop): Crop {
  const imgAspect = oriented.w / oriented.h
  let w = 1
  let h = 1
  if (aspect > imgAspect) h = imgAspect / aspect
  else w = aspect / imgAspect
  const cx = around ? around.x + around.w / 2 : 0.5
  const cy = around ? around.y + around.h / 2 : 0.5
  return clampCrop({ x: cx - w / 2, y: cy - h / 2, w, h })
}

/** Inverse of orientedToSource. */
export function sourceToOriented(sx: number, sy: number, rotate90: number, flipH: boolean): [number, number] {
  let ox: number
  let y: number
  switch (rotate90 % 4) {
    case 1:
      y = sx
      ox = 1 - sy
      break
    case 2:
      ox = 1 - sx
      y = 1 - sy
      break
    case 3:
      y = 1 - sx
      ox = sy
      break
    default:
      ox = sx
      y = sy
  }
  return [flipH ? 1 - ox : ox, y]
}

/** Map a point of the displayed (cropped, straightened) output, in 0..1, to source uv. Mirrors the shader. */
export function outputToSource(u: number, v: number, g: Geometry, src: Size, lens: LensCorrection = DEFAULT_LENS): [number, number] {
  const o = orientedSize(src, g.rotate90)
  const t = (g.straighten * Math.PI) / 180
  const cos = Math.cos(t)
  const sin = Math.sin(t)
  const cx = (g.crop.x + g.crop.w / 2) * o.w
  const cy = (g.crop.y + g.crop.h / 2) * o.h
  const dx = (u - 0.5) * g.crop.w * o.w
  const dy = (v - 0.5) * g.crop.h * o.h
  const qx = cx + cos * dx - sin * dy
  const qy = cy + sin * dx + cos * dy
  const L = Math.max(o.w, o.h)
  const [wx, wy] = lensWarp((qx - o.w / 2) / L, (qy - o.h / 2) / L, lens)
  return orientedToSource(wx * L / o.w + 0.5, wy * L / o.h + 0.5, g.rotate90, g.flipH)
}

/** Map a source uv point to the displayed output (0..1 when visible). */
export function sourceToOutput(sx: number, sy: number, g: Geometry, src: Size, lens: LensCorrection = DEFAULT_LENS): [number, number] {
  const o = orientedSize(src, g.rotate90)
  const [wx, wy] = sourceToOriented(sx, sy, g.rotate90, g.flipH)
  const L = Math.max(o.w, o.h)
  const [ux, uy] = lensUnwarp((wx - 0.5) * o.w / L, (wy - 0.5) * o.h / L, lens)
  const ox = (ux * L) / o.w + 0.5
  const oy = (uy * L) / o.h + 0.5
  const t = (g.straighten * Math.PI) / 180
  const cos = Math.cos(t)
  const sin = Math.sin(t)
  const cx = (g.crop.x + g.crop.w / 2) * o.w
  const cy = (g.crop.y + g.crop.h / 2) * o.h
  const qx = ox * o.w - cx
  const qy = oy * o.h - cy
  // inverse rotation
  const dx = cos * qx + sin * qy
  const dy = -sin * qx + cos * qy
  return [dx / (g.crop.w * o.w) + 0.5, dy / (g.crop.h * o.h) + 0.5]
}
