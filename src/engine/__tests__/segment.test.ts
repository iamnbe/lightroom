import { describe, expect, it } from 'vitest'
import { combineMasks, coverage, mainRegions, overlap, promptPoints, regionAt, resizeMask, type MaskData } from '../segment'

const rect = (w: number, h: number, ...boxes: [number, number, number, number][]) => {
  const d = new Uint8Array(w * h)
  for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d[y * w + x] = 1
  return d
}
const mask = (d: Uint8Array, w: number, h: number): MaskData => ({ data: d.map((v) => v * 255), w, h })

describe('mainRegions', () => {
  it('keeps the big regions, largest first, and drops specks', () => {
    const on = rect(20, 20, [0, 0, 1, 1], [2, 2, 6, 6], [8, 8, 18, 18])
    expect(mainRegions(on, 20, 20).map((r) => r.length)).toEqual([100, 16])
  })
  it('returns nothing for an empty mask', () => {
    expect(mainRegions(new Uint8Array(9), 3, 3)).toEqual([])
  })
})

describe('promptPoints', () => {
  it('puts points inside every region and spreads them along a long one', () => {
    const w = 60
    const h = 60
    const on = rect(w, h, [5, 2, 17, 58], [35, 20, 50, 35])
    const pts = promptPoints(mainRegions(on, w, h), w, h)
    for (const p of pts) expect(on[Math.floor(p.y * h) * w + Math.floor(p.x * w)]).toBe(1)
    const tall = pts.filter((p) => p.x < 0.3)
    expect(Math.max(...tall.map((p) => p.y)) - Math.min(...tall.map((p) => p.y))).toBeGreaterThan(0.4)
    expect(pts.some((p) => p.x > 0.5)).toBe(true)
  })
})

describe('regionAt', () => {
  const m = mask(rect(20, 20, [0, 0, 5, 5], [10, 10, 20, 20]), 20, 20)
  it('keeps only the tapped object', () => {
    expect(coverage(regionAt(m, { x: 0.1, y: 0.1 })!)).toBeCloseTo(25 / 400)
  })
  it('reports a tap outside every object', () => {
    expect(regionAt(m, { x: 0.9, y: 0.1 })).toBeNull()
  })
})

describe('mask arithmetic', () => {
  const a = mask(rect(10, 10, [0, 0, 5, 10]), 10, 10)
  const b = mask(rect(10, 10, [4, 0, 8, 10]), 10, 10)
  it('adds and subtracts areas', () => {
    expect(coverage(combineMasks(a, b, 'add'))).toBeCloseTo(0.8)
    expect(coverage(combineMasks(a, b, 'subtract'))).toBeCloseTo(0.4)
  })
  it('measures overlap', () => {
    expect(overlap(a, a)).toBe(1)
    expect(overlap(a, b)).toBeCloseTo(10 / 80)
  })
  it('keeps the selected share when resized', () => {
    expect(coverage(resizeMask(a, 40, 24))).toBeCloseTo(0.5, 1)
  })
})
