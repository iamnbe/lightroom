import type { Adjustments } from './adjustments'

const toLin = (v: number) => Math.pow(Math.max(v, 0), 2.2)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * Temperature/tint slider values that make a color (display-space 0..1 RGB) neutral.
 * Inverse of the shader's wbGain(): r = e^(.35t+.12m), g = e^(-.3m), b = e^(-.35t+.12m).
 */
export function neutralizeColor(r: number, g: number, b: number): { temperature: number; tint: number } {
  const lr = Math.log(Math.max(toLin(r), 1e-5))
  const lg = Math.log(Math.max(toLin(g), 1e-5))
  const lb = Math.log(Math.max(toLin(b), 1e-5))
  const t = (lb - lr) / 0.7
  const m = (lg - (lr + lb) / 2) / 0.42
  return { temperature: Math.round(clamp(t * 100, -100, 100)), tint: Math.round(clamp(m * 100, -100, 100)) }
}

/** Downscaled RGBA pixels of an image, for analysis. */
export function samplePixels(src: CanvasImageSource & { width: number; height: number }, maxEdge = 256): ImageData {
  const s = Math.min(1, maxEdge / Math.max(src.width, src.height))
  const w = Math.max(1, Math.round(src.width * s))
  const h = Math.max(1, Math.round(src.height * s))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(src, 0, 0, w, h)
  return ctx.getImageData(0, 0, w, h)
}

/** Average display-space color of a small square around (u, v) in source uv. */
export function sampleAt(src: CanvasImageSource & { width: number; height: number }, u: number, v: number, radius = 3): [number, number, number] {
  const c = document.createElement('canvas')
  const n = radius * 2 + 1
  c.width = n
  c.height = n
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(src, Math.round(u * src.width) - radius, Math.round(v * src.height) - radius, n, n, 0, 0, n, n)
  const d = ctx.getImageData(0, 0, n, n).data
  let r = 0, g = 0, b = 0
  for (let i = 0; i < d.length; i += 4) {
    r += d[i]
    g += d[i + 1]
    b += d[i + 2]
  }
  const k = 255 * (d.length / 4)
  return [r / k, g / k, b / k]
}

/** Gray-world white balance, ignoring near-black, clipped and very saturated pixels. */
export function autoWhiteBalance(img: ImageData): { temperature: number; tint: number } {
  const d = img.data
  let r = 0, g = 0, b = 0, n = 0
  for (let i = 0; i < d.length; i += 4) {
    const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255
    const mx = Math.max(R, G, B)
    const mn = Math.min(R, G, B)
    if (mx < 0.06 || mx > 0.97 || (mx - mn) / mx > 0.6) continue
    r += toLin(R)
    g += toLin(G)
    b += toLin(B)
    n++
  }
  if (n < 20) return { temperature: 0, tint: 0 }
  const back = (v: number) => Math.pow(v / n, 1 / 2.2)
  const res = neutralizeColor(back(r), back(g), back(b))
  // gray world over-corrects scenes that are meant to be warm/cool: go 75% of the way
  return { temperature: Math.round(res.temperature * 0.75), tint: Math.round(res.tint * 0.75) }
}

function percentile(sorted: Float32Array, p: number) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))]
}

/** One-tap tone: exposure, contrast, highlights, shadows, whites, blacks and a little vibrance. */
export function autoTone(img: ImageData): Partial<Adjustments> {
  const d = img.data
  const ys = new Float32Array(d.length / 4)
  for (let i = 0, j = 0; i < d.length; i += 4, j++) ys[j] = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255
  const sorted = ys.slice().sort()
  const median = percentile(sorted, 0.5)
  let mean = 0
  for (const y of ys) mean += y
  mean /= ys.length
  let variance = 0
  for (const y of ys) variance += (y - mean) ** 2
  const std = Math.sqrt(variance / ys.length)

  const key = 0.6 * median + 0.4 * mean
  const exposure = clamp(2.2 * Math.log2(0.46 / Math.max(key, 0.02)) * 0.6, -1.5, 2)
  const f = Math.pow(2, exposure / 2.2) // brightness factor in display space
  const p005 = percentile(sorted, 0.005) * f
  const p10 = percentile(sorted, 0.1) * f
  const p99 = percentile(sorted, 0.99) * f
  const p995 = percentile(sorted, 0.995) * f

  const highlights = p99 > 0.88 ? -clamp((p99 - 0.8) * 160, 0, 70) : 0
  const shadows = p10 < 0.14 ? clamp((0.14 - p10) * 280, 0, 55) : 0
  const whites = p995 < 0.9 ? clamp((0.95 - p995) * 110, 0, 40) : p995 > 1.05 ? -clamp((p995 - 1) * 40, 0, 30) : 0
  const blacks = p005 > 0.03 ? -clamp(p005 * 160, 0, 40) : 0
  const contrast = std < 0.2 ? clamp((0.2 - std) * 160, 0, 25) : 0

  return {
    exposure: Math.round(exposure * 100) / 100,
    contrast: Math.round(contrast),
    highlights: Math.round(highlights),
    shadows: Math.round(shadows),
    whites: Math.round(whites),
    blacks: Math.round(blacks),
    vibrance: 15,
  }
}

export interface WbPreset {
  id: string
  label: string
  temperature: number
  tint: number
}

/** Relative to the color the photo was taken with ("Asli"). */
export const WB_PRESETS: WbPreset[] = [
  { id: 'asis', label: 'Asli', temperature: 0, tint: 0 },
  { id: 'cloudy', label: 'Berawan', temperature: 15, tint: 3 },
  { id: 'shade', label: 'Teduh', temperature: 28, tint: 6 },
  { id: 'flash', label: 'Flash', temperature: 8, tint: 0 },
  { id: 'tungsten', label: 'Lampu pijar', temperature: -38, tint: -2 },
  { id: 'fluor', label: 'Neon', temperature: -22, tint: 18 },
]
