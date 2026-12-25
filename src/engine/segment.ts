/** Pure helpers for AI selection: no DOM, no model code, so they can be unit tested. */

export interface Point {
  x: number
  y: number
}

/** A soft mask: one byte per pixel, 0 = outside, 255 = selected. */
export interface MaskData {
  data: Uint8Array
  w: number
  h: number
}

/**
 * Keep only the main regions: connected areas at least `minShare` the size of
 * the largest one. Returns one pixel-index list per region, largest first.
 */
export function mainRegions(on: Uint8Array, w: number, h: number, minShare = 0.15): number[][] {
  const seen = new Uint8Array(w * h)
  const regions: number[][] = []
  for (let start = 0; start < on.length; start++) {
    if (seen[start] || !on[start]) continue
    const region = [start]
    seen[start] = 1
    for (let n = 0; n < region.length; n++) {
      const i = region[n]
      const x = i % w
      const visit = (j: number) => {
        if (seen[j] || !on[j]) return
        seen[j] = 1
        region.push(j)
      }
      if (x > 0) visit(i - 1)
      if (x < w - 1) visit(i + 1)
      if (i >= w) visit(i - w)
      if (i < w * (h - 1)) visit(i + w)
    }
    regions.push(region)
  }
  regions.sort((a, b) => b.length - a.length)
  return regions.filter((r) => r.length >= regions[0].length * minShare)
}

/** Distance in pixels (3-4 chamfer) from each selected pixel to the nearest unselected one. The photo edge doesn't count. */
function distanceInside(on: Uint8Array, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h)
  const big = w + h
  for (let i = 0; i < d.length; i++) d[i] = on[i] ? big : 0
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? big : d[y * w + x])
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 4 / 3, at(x + 1, y - 1) + 4 / 3)
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x
      if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 4 / 3, at(x - 1, y + 1) + 4 / 3)
    }
  return d
}

/**
 * Points well inside each region, spread over its parts (a person's face, torso
 * and legs rather than just the shirt). They tell the segmenter what to select.
 */
export function promptPoints(regions: number[][], w: number, h: number, perRegion = 5, maxRegions = 4): Point[] {
  const out: Point[] = []
  for (const region of regions.slice(0, maxRegions)) {
    const on = new Uint8Array(w * h)
    for (const i of region) on[i] = 1
    const dist = distanceInside(on, w, h)
    const picked: { x: number; y: number; r: number }[] = []
    while (picked.length < perRegion) {
      let best = -1
      let bestD = picked.length ? picked[0].r * 0.3 : 0
      for (const i of region) {
        if (dist[i] <= bestD) continue
        const x = i % w
        const y = (i - x) / w
        // skip pixels already covered by the disc around an earlier point
        if (picked.some((p) => Math.hypot(p.x - x, p.y - y) < p.r * 1.5)) continue
        best = i
        bestD = dist[i]
      }
      if (best < 0) break
      const x = best % w
      picked.push({ x, y: (best - x) / w, r: bestD })
    }
    for (const p of picked) out.push({ x: (p.x + 0.5) / w, y: (p.y + 0.5) / h })
  }
  return out
}

export function resizeMask(m: MaskData, w: number, h: number): MaskData {
  if (m.w === w && m.h === h) return m
  const data = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const fy = Math.min(m.h - 1, Math.max(0, ((y + 0.5) * m.h) / h - 0.5))
    const y0 = Math.floor(fy)
    const y1 = Math.min(m.h - 1, y0 + 1)
    for (let x = 0; x < w; x++) {
      const fx = Math.min(m.w - 1, Math.max(0, ((x + 0.5) * m.w) / w - 0.5))
      const x0 = Math.floor(fx)
      const x1 = Math.min(m.w - 1, x0 + 1)
      const top = m.data[y0 * m.w + x0] * (1 - fx + x0) + m.data[y0 * m.w + x1] * (fx - x0)
      const bottom = m.data[y1 * m.w + x0] * (1 - fx + x0) + m.data[y1 * m.w + x1] * (fx - x0)
      data[y * w + x] = Math.round(top * (1 - fy + y0) + bottom * (fy - y0))
    }
  }
  return { data, w, h }
}

const indexAt = (m: MaskData, p: Point) =>
  Math.min(m.h - 1, Math.max(0, Math.floor(p.y * m.h))) * m.w + Math.min(m.w - 1, Math.max(0, Math.floor(p.x * m.w)))

export const valueAt = (m: MaskData, p: Point) => m.data[indexAt(m, p)]

const RIM = 3

/** Only the connected area around a point, or null if the point is not selected. */
export function regionAt(m: MaskData, p: Point): MaskData | null {
  if (valueAt(m, p) <= 127) return null
  const at = indexAt(m, p)
  const region = mainRegions(m.data.map((v) => (v > 127 ? 1 : 0)), m.w, m.h, 0).find((r) => r.includes(at))!
  const data = new Uint8Array(m.data.length)
  // take the soft rim along, but not half-selected areas further away
  for (const i of region) {
    const x = i % m.w
    const y = (i - x) / m.w
    for (let yy = Math.max(0, y - RIM); yy <= Math.min(m.h - 1, y + RIM); yy++)
      for (let xx = Math.max(0, x - RIM); xx <= Math.min(m.w - 1, x + RIM); xx++) data[yy * m.w + xx] = m.data[yy * m.w + xx]
  }
  return { ...m, data }
}

/** Add an area to a mask, or take it away. Both must have the same size. */
export function combineMasks(base: MaskData, area: MaskData, op: 'add' | 'subtract'): MaskData {
  const data = new Uint8Array(base.data.length)
  for (let i = 0; i < data.length; i++)
    data[i] = op === 'add' ? Math.max(base.data[i], area.data[i]) : Math.min(base.data[i], 255 - area.data[i])
  return { data, w: base.w, h: base.h }
}

/** Share of the photo that is selected, 0..1. */
export function coverage(m: MaskData): number {
  let n = 0
  for (const v of m.data) if (v > 127) n++
  return n / m.data.length
}

/** Overlap of two same-size masks: 1 = identical, 0 = nothing in common. */
export function overlap(a: MaskData, b: MaskData): number {
  let both = 0
  let any = 0
  for (let i = 0; i < a.data.length; i++) {
    const p = a.data[i] > 127
    const q = b.data[i] > 127
    if (p && q) both++
    if (p || q) any++
  }
  return any ? both / any : 0
}
