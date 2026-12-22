import { describe, expect, it } from 'vitest'
import { defaultEditState, type EditState } from '../adjustments'
import { modeEdited, modeOf, resetTab, tabEdited } from '../tabs'

const withAdj = (patch: Partial<EditState['adjustments']>): EditState => {
  const s = defaultEditState()
  return { ...s, adjustments: { ...s.adjustments, ...patch } }
}

describe('editor tabs', () => {
  it('keeps effects and detail apart', () => {
    const s = withAdj({ sharpening: 90, clarity: 20 })
    const reset = resetTab('detail', s)
    expect(tabEdited('detail', reset)).toBe(false)
    expect(tabEdited('effects', reset)).toBe(true)
    expect(reset.adjustments.clarity).toBe(20)
  })

  it('marks the adjust tool when any of its tabs is edited', () => {
    expect(modeOf('curve')).toBe('adjust')
    expect(modeOf('heal')).toBe('heal')
    expect(modeEdited('adjust', defaultEditState())).toBe(false)
    expect(modeEdited('adjust', withAdj({ texture: 10 }))).toBe(true)
    expect(modeEdited('crop', withAdj({ texture: 10 }))).toBe(false)
  })
})
