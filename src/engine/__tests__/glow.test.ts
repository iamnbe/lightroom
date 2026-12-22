import { describe, expect, it } from 'vitest'
import { DEFAULT_ADJUSTMENTS, normalizeEditState } from '../adjustments'
import { glowStyle, levelWeights, trailDirection } from '../glow'

const near = (a: [number, number], b: [number, number]) => {
  expect(a[0]).toBeCloseTo(b[0])
  expect(a[1]).toBeCloseTo(b[1])
}

describe('glow', () => {
  it('opens older edits as Bloom', () => {
    const { glowStyle: _, ...old } = { ...DEFAULT_ADJUSTMENTS, glow: 40 }
    const s = normalizeEditState({ adjustments: old as typeof DEFAULT_ADJUSTMENTS })
    expect(glowStyle(s.adjustments).id).toBe('bloom')
    expect(s.adjustments.glow).toBe(40)
  })

  it('keeps total strength the same for every spread', () => {
    for (const c of [0, 2.5, 6]) expect(levelWeights(c, 1.6, 0.06).reduce((a, b) => a + b)).toBeCloseTo(1)
  })

  it('keeps the trail direction as seen on screen when the photo is turned or mirrored', () => {
    near(trailDirection(0, { rotate90: 0, flipH: false }), [1, 0])
    near(trailDirection(90, { rotate90: 0, flipH: false }), [0, -1])
    // turned clockwise: screen right is source up
    near(trailDirection(0, { rotate90: 1, flipH: false }), [0, -1])
    near(trailDirection(0, { rotate90: 0, flipH: true }), [-1, 0])
  })
})
