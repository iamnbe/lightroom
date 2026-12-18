/** Color mixer (HSL per hue band) and tone curves. */

export const COLOR_BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const
export type ColorBand = (typeof COLOR_BANDS)[number]

/** Center hue in degrees of every band, in the same order as COLOR_BANDS. */
export const BAND_HUES = [0, 30, 60, 120, 180, 240, 270, 300]

export const BAND_INFO: Record<ColorBand, { label: string; swatch: string }> = {
  red: { label: 'Merah', swatch: '#e5453a' },
  orange: { label: 'Oranye', swatch: '#f08a24' },
  yellow: { label: 'Kuning', swatch: '#efd23a' },
  green: { label: 'Hijau', swatch: '#3fbf4a' },
  aqua: { label: 'Toska', swatch: '#33c7c4' },
  blue: { label: 'Biru', swatch: '#3a6fe5' },
  purple: { label: 'Ungu', swatch: '#8a4fe0' },
  magenta: { label: 'Magenta', swatch: '#d84fc0' },
}

export interface HslValue {
  hue: number // -100..100 (shift toward neighbors, ±30°)
  sat: number // -100..100
  lum: number // -100..100
}

export type HslBands = Record<ColorBand, HslValue>

export function defaultHsl(): HslBands {
  return Object.fromEntries(COLOR_BANDS.map((b) => [b, { hue: 0, sat: 0, lum: 0 }])) as HslBands
}

export function isHslNeutral(h: HslBands) {
  return COLOR_BANDS.every((b) => !h[b].hue && !h[b].sat && !h[b].lum)
}

/** Point on a curve, both axes 0..1. */
export interface CurvePoint {
  x: number
  y: number
}

export const CURVE_CHANNELS = ['rgb', 'r', 'g', 'b'] as const
export type CurveChannel = (typeof CURVE_CHANNELS)[number]
export type Curves = Record<CurveChannel, CurvePoint[]>

const identity = (): CurvePoint[] => [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
]

export function defaultCurves(): Curves {
  return { rgb: identity(), r: identity(), g: identity(), b: identity() }
}

export function isCurveIdentity(pts: CurvePoint[]) {
  return pts.every((p) => Math.abs(p.x - p.y) < 1e-4)
}

export function isCurvesNeutral(c: Curves) {
  return CURVE_CHANNELS.every((ch) => isCurveIdentity(c[ch]))
}

/**
 * Monotone cubic (Fritsch–Carlson) interpolation through sorted points.
 * Returns a function y(x), clamped to 0..1. Monotone means no overshoot, so the
 * curve never wiggles between points the way a plain spline would.
 */
export function curveFunction(input: CurvePoint[]): (x: number) => number {
  const pts = [...input].sort((a, b) => a.x - b.x)
  const n = pts.length
  if (n === 0) return (x) => x
  if (n === 1) return () => pts[0].y
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const d: number[] = []
  const m: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i]
    d.push(dx > 0 ? (ys[i + 1] - ys[i]) / dx : 0)
  }
  m.push(d[0])
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2)
  m.push(d[n - 2])
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0
      m[i + 1] = 0
      continue
    }
    const a = m[i] / d[i]
    const b = m[i + 1] / d[i]
    const s = a * a + b * b
    if (s > 9) {
      const t = 3 / Math.sqrt(s)
      m[i] = t * a * d[i]
      m[i + 1] = t * b * d[i]
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return clamp01(ys[0])
    if (x >= xs[n - 1]) return clamp01(ys[n - 1])
    let i = 0
    while (i < n - 2 && x > xs[i + 1]) i++
    const h = xs[i + 1] - xs[i]
    if (h <= 0) return clamp01(ys[i])
    const t = (x - xs[i]) / h
    const t2 = t * t
    const t3 = t2 * t
    const y =
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h * m[i + 1]
    return clamp01(y)
  }
}

function clamp01(v: number) {
  return Math.min(1, Math.max(0, v))
}

/** 256-entry RGBA lookup table: master RGB curve, then per-channel curves. */
export function buildCurveLut(c: Curves): Uint8Array {
  const master = curveFunction(c.rgb)
  const fr = curveFunction(c.r)
  const fg = curveFunction(c.g)
  const fb = curveFunction(c.b)
  const lut = new Uint8Array(256 * 4)
  for (let i = 0; i < 256; i++) {
    const v = master(i / 255)
    lut[i * 4] = Math.round(fr(v) * 255)
    lut[i * 4 + 1] = Math.round(fg(v) * 255)
    lut[i * 4 + 2] = Math.round(fb(v) * 255)
    lut[i * 4 + 3] = 255
  }
  return lut
}

/** Color grading: tint shadows, midtones and highlights separately (plus a global tint). */
export interface GradeZone {
  hue: number // 0..360
  sat: number // 0..100
  lum: number // -100..100
}

export const GRADE_ZONES = ['shadows', 'midtones', 'highlights', 'global'] as const
export type GradeZoneId = (typeof GRADE_ZONES)[number]

export interface ColorGrading {
  shadows: GradeZone
  midtones: GradeZone
  highlights: GradeZone
  global: GradeZone
  blending: number // 0..100
  balance: number // -100..100
}

export function defaultGrading(): ColorGrading {
  const z = (): GradeZone => ({ hue: 0, sat: 0, lum: 0 })
  return { shadows: z(), midtones: z(), highlights: z(), global: z(), blending: 50, balance: 0 }
}

export function isGradingNeutral(g: ColorGrading) {
  return GRADE_ZONES.every((z) => !g[z].sat && !g[z].lum)
}

/** Fully saturated RGB for a hue, with its luminance removed (so tinting doesn't change brightness). */
export function hueTint(hue: number): [number, number, number] {
  const h = (((hue % 360) + 360) % 360) / 60
  const x = 1 - Math.abs((h % 2) - 1)
  const [r, g, b] = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x]
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return [r - y, g - y, b - y]
}
