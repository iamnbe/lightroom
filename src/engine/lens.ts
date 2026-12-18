/** Lens and perspective corrections. All values are 0 when neutral. */
export interface LensCorrection {
  distortion: number // -100..100 (positive fixes barrel / bulging lines)
  vertical: number // -100..100 perspective (converging verticals)
  horizontal: number // -100..100
  rotate: number // -10..10 degrees
  scale: number // -50..50 (%)
  aspect: number // -100..100
  caRed: number // -100..100 red/cyan fringe
  caBlue: number // -100..100 blue/yellow fringe
  vignetting: number // -100..100 lens vignetting compensation
}

export const DEFAULT_LENS: LensCorrection = {
  distortion: 0,
  vertical: 0,
  horizontal: 0,
  rotate: 0,
  scale: 0,
  aspect: 0,
  caRed: 0,
  caBlue: 0,
  vignetting: 0,
}

export type LensKey = keyof LensCorrection

export const PERSPECTIVE_SLIDERS: { key: LensKey; label: string; min: number; max: number; step: number }[] = [
  { key: 'vertical', label: 'Vertikal', min: -100, max: 100, step: 1 },
  { key: 'horizontal', label: 'Horizontal', min: -100, max: 100, step: 1 },
  { key: 'rotate', label: 'Putar', min: -10, max: 10, step: 0.1 },
  { key: 'aspect', label: 'Rasio aspek', min: -100, max: 100, step: 1 },
  { key: 'scale', label: 'Skala', min: -50, max: 50, step: 1 },
]

export const LENS_SLIDERS: { key: LensKey; label: string; min: number; max: number; step: number }[] = [
  { key: 'distortion', label: 'Distorsi', min: -100, max: 100, step: 1 },
  { key: 'vignetting', label: 'Vinyet lensa', min: -100, max: 100, step: 1 },
  { key: 'caRed', label: 'Aberasi merah/sian', min: -100, max: 100, step: 1 },
  { key: 'caBlue', label: 'Aberasi biru/kuning', min: -100, max: 100, step: 1 },
]

export function isLensNeutral(l: LensCorrection) {
  return (Object.keys(DEFAULT_LENS) as LensKey[]).every((k) => !l[k])
}

/** Values the shader needs, in the same units as lensWarp below. */
export function lensParams(l: LensCorrection) {
  const t = (l.rotate * Math.PI) / 180
  return {
    cos: Math.cos(t),
    sin: Math.sin(t),
    scale: 1 + l.scale / 100,
    aspect: 1 + (l.aspect / 100) * 0.5,
    // positive values widen the top (vertical) / right side (horizontal), straightening converging lines
    persp: [-(l.horizontal / 100) * 0.9, -(l.vertical / 100) * 0.9] as [number, number],
    k: -(l.distortion / 100) * 0.5,
    ca: [(l.caRed / 100) * 0.006, (l.caBlue / 100) * 0.006] as [number, number],
    vig: l.vignetting / 100,
  }
}

/**
 * Map a point of the corrected image to the uncorrected one. Points are
 * centered on the image and scaled by its long edge. Mirrors the shader.
 */
export function lensWarp(px: number, py: number, l: LensCorrection): [number, number] {
  const p = lensParams(l)
  let x = px / p.scale / p.aspect
  let y = py / p.scale
  // rotation
  const rx = p.cos * x + p.sin * y
  const ry = -p.sin * x + p.cos * y
  x = rx
  y = ry
  // perspective (projective divide)
  const w = 1 + p.persp[0] * x + p.persp[1] * y
  x /= w
  y /= w
  // radial distortion
  const r2 = x * x + y * y
  const f = 1 + p.k * r2
  return [x * f, y * f]
}

/** Inverse of lensWarp by Newton iteration (used to draw handles on screen). */
export function lensUnwarp(sx: number, sy: number, l: LensCorrection): [number, number] {
  if (isLensNeutral(l)) return [sx, sy]
  let x = sx
  let y = sy
  const e = 1e-4
  for (let i = 0; i < 20; i++) {
    const [fx, fy] = lensWarp(x, y, l)
    const rx = fx - sx
    const ry = fy - sy
    if (Math.abs(rx) + Math.abs(ry) < 1e-9) break
    const [ax, ay] = lensWarp(x + e, y, l)
    const [bx, by] = lensWarp(x, y + e, l)
    const j11 = (ax - fx) / e
    const j21 = (ay - fy) / e
    const j12 = (bx - fx) / e
    const j22 = (by - fy) / e
    const det = j11 * j22 - j12 * j21
    if (Math.abs(det) < 1e-12) break
    x -= (j22 * rx - j12 * ry) / det
    y -= (-j21 * rx + j11 * ry) / det
  }
  return [x, y]
}
