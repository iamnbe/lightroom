import { describe, expect, it } from 'vitest'
import { apply, createHistory, endGesture, preview, redo, undo } from '../history'

const eq = (a: number, b: number) => a === b

describe('history', () => {
  it('turns a gesture into one undo step', () => {
    let h = createHistory(0)
    h = preview(h, 1)
    h = preview(h, 2)
    h = preview(h, 3)
    h = endGesture(h, eq)
    expect(h.past).toEqual([0])
    expect(undo(h).present).toBe(0)
  })
  it('ignores gestures that end where they started', () => {
    let h = createHistory(5)
    h = preview(h, 6)
    h = preview(h, 5)
    h = endGesture(h, eq)
    expect(h.past).toEqual([])
  })
  it('undoes and redoes discrete changes, and a new change clears redo', () => {
    let h = apply(apply(createHistory('a'), 'b'), 'c')
    h = undo(h)
    expect(h.present).toBe('b')
    h = redo(h)
    expect(h.present).toBe('c')
    h = apply(undo(h), 'd')
    expect(h.future).toEqual([])
    expect(h.past).toEqual(['a', 'b'])
  })
})
