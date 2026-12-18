import { describe, expect, it } from 'vitest'
import { cropForAspect, fitCropToStraighten, orientedToSource, outputSize } from '../geometry'
import { DEFAULT_GEOMETRY } from '../adjustments'

describe('orientedToSource', () => {
  it('maps corners for every quarter turn', () => {
    // top-left of the oriented image
    expect(orientedToSource(0, 0, 0, false)).toEqual([0, 0])
    expect(orientedToSource(0, 0, 1, false)).toEqual([0, 1]) // source bottom-left ends up top-left after cw turn
    expect(orientedToSource(0, 0, 2, false)).toEqual([1, 1])
    expect(orientedToSource(0, 0, 3, false)).toEqual([1, 0])
    expect(orientedToSource(0, 0, 0, true)).toEqual([1, 0])
  })
})

describe('outputSize', () => {
  it('swaps sides on odd rotations and applies the crop', () => {
    const g = { ...DEFAULT_GEOMETRY, rotate90: 1 as const, crop: { x: 0, y: 0, w: 0.5, h: 1 } }
    expect(outputSize({ w: 4000, h: 3000 }, g)).toEqual({ w: 1500, h: 4000 })
  })
})

describe('cropForAspect', () => {
  it('produces the requested pixel aspect', () => {
    const o = { w: 4000, h: 3000 }
    const c = cropForAspect(1, o)
    expect((c.w * o.w) / (c.h * o.h)).toBeCloseTo(1)
    expect(c.x).toBeCloseTo((1 - c.w) / 2)
  })
})

describe('fitCropToStraighten', () => {
  it('leaves the crop alone when not rotated', () => {
    const c = { x: 0, y: 0, w: 1, h: 1 }
    expect(fitCropToStraighten(c, 0, { w: 100, h: 100 })).toEqual(c)
  })
  it('shrinks so every rotated corner stays inside the photo', () => {
    const o = { w: 400, h: 300 }
    const deg = 10
    const c = fitCropToStraighten({ x: 0, y: 0, w: 1, h: 1 }, deg, o)
    expect(c.w).toBeLessThan(1)
    const t = (deg * Math.PI) / 180
    const cx = (c.x + c.w / 2) * o.w
    const cy = (c.y + c.h / 2) * o.h
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const dx = (sx * c.w * o.w) / 2
      const dy = (sy * c.h * o.h) / 2
      const qx = cx + Math.cos(t) * dx - Math.sin(t) * dy
      const qy = cy + Math.sin(t) * dx + Math.cos(t) * dy
      expect(qx).toBeGreaterThanOrEqual(-1e-6)
      expect(qx).toBeLessThanOrEqual(o.w + 1e-6)
      expect(qy).toBeGreaterThanOrEqual(-1e-6)
      expect(qy).toBeLessThanOrEqual(o.h + 1e-6)
    }
  })
})

import { outputToSource, sourceToOutput } from '../geometry'

describe('outputToSource / sourceToOutput', () => {
  it('round-trips for every orientation, flip, straighten and crop', () => {
    const src = { w: 4000, h: 3000 }
    for (const rotate90 of [0, 1, 2, 3] as const)
      for (const flipH of [false, true])
        for (const straighten of [0, 7.5, -20]) {
          const g = { rotate90, flipH, straighten, crop: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 } }
          for (const [u, v] of [[0.5, 0.5], [0.1, 0.9], [0.8, 0.3]]) {
            const [sx, sy] = outputToSource(u, v, g, src)
            const [u2, v2] = sourceToOutput(sx, sy, g, src)
            expect(u2).toBeCloseTo(u, 6)
            expect(v2).toBeCloseTo(v, 6)
          }
        }
  })
  it('maps the center of an uncropped, unrotated photo to itself', () => {
    expect(outputToSource(0.25, 0.75, DEFAULT_GEOMETRY, { w: 10, h: 10 })).toEqual([0.25, 0.75])
  })
})

import { lensUnwarp, lensWarp, DEFAULT_LENS } from '../lens'

describe('lens correction', () => {
  const lens = { ...DEFAULT_LENS, distortion: 40, vertical: -30, horizontal: 15, rotate: 3, scale: 10, aspect: -20 }
  it('lensUnwarp inverts lensWarp', () => {
    for (const [x, y] of [[0, 0], [0.3, -0.2], [-0.45, 0.3], [0.1, 0.35]]) {
      const [wx, wy] = lensWarp(x, y, lens)
      const [ux, uy] = lensUnwarp(wx, wy, lens)
      expect(ux).toBeCloseTo(x, 5)
      expect(uy).toBeCloseTo(y, 5)
    }
  })
  it('round-trips screen <-> photo coordinates with lens correction on', () => {
    const g = { ...DEFAULT_GEOMETRY, rotate90: 1 as const, straighten: 4 }
    const src = { w: 3000, h: 2000 }
    const [sx, sy] = outputToSource(0.3, 0.6, g, src, lens)
    const [u, v] = sourceToOutput(sx, sy, g, src, lens)
    expect(u).toBeCloseTo(0.3, 5)
    expect(v).toBeCloseTo(0.6, 5)
  })
})
