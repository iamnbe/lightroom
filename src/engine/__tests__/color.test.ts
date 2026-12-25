import { describe, expect, it } from 'vitest'
import { normalizeEditState } from '../adjustments'
import { buildCurveLut, curveFunction, defaultCurves } from '../color'

describe('curveFunction', () => {
  it('is the identity for the default curve', () => {
    const f = curveFunction(defaultCurves().rgb)
    for (const x of [0, 0.1, 0.5, 0.9, 1]) expect(f(x)).toBeCloseTo(x)
  })
  it('passes through every control point', () => {
    const pts = [
      { x: 0, y: 0.1 },
      { x: 0.3, y: 0.2 },
      { x: 0.7, y: 0.85 },
      { x: 1, y: 0.95 },
    ]
    const f = curveFunction(pts)
    for (const p of pts) expect(f(p.x)).toBeCloseTo(p.y)
  })
  it('never overshoots between points (monotone)', () => {
    const f = curveFunction([
      { x: 0, y: 0 },
      { x: 0.4, y: 0.5 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
    ])
    let prev = -1
    for (let i = 0; i <= 200; i++) {
      const y = f(i / 200)
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9)
      prev = y
    }
    expect(f(0.45)).toBeCloseTo(0.5)
  })
})

describe('buildCurveLut', () => {
  it('applies the master curve before the channel curve', () => {
    const c = defaultCurves()
    c.rgb = [
      { x: 0, y: 1 },
      { x: 1, y: 0 },
    ] // invert
    c.r = [
      { x: 0, y: 0 },
      { x: 1, y: 0.5 },
    ] // halve red
    const lut = buildCurveLut(c)
    expect(lut[0]).toBe(128) // red at input 0 -> 1 -> 0.5
    expect(lut[1]).toBe(255) // green at input 0 -> 1
    expect(lut[255 * 4 + 1]).toBe(0)
  })
})

describe('normalizeEditState', () => {
  it('fills color mixer and curves for edits saved before phase 2', () => {
    const old = { adjustments: { exposure: 1 } } as never
    const s = normalizeEditState(old)
    expect(s.adjustments.exposure).toBe(1)
    expect(s.hsl.blue).toEqual({ hue: 0, sat: 0, lum: 0 })
    expect(s.curves.rgb).toHaveLength(2)
  })
})
