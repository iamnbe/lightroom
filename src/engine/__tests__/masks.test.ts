import { describe, expect, it } from 'vitest'
import { DEFAULT_LOCAL, layerLabel, newLayer, newMask, normalizeMask } from '../masks'

describe('normalizeMask', () => {
  it('turns a mask saved before layers existed into a mask with one layer', () => {
    const strokes = [{ points: [0.1, 0.2], size: 0.1, feather: 0.5, erase: false }]
    const m = normalizeMask({ id: 'a', kind: 'brush', invert: true, adjustments: { ...DEFAULT_LOCAL, exposure: 1 }, strokes })
    expect(m).toEqual({
      id: 'a',
      invert: true,
      adjustments: { ...DEFAULT_LOCAL, exposure: 1 },
      layers: [{ id: 'a', kind: 'brush', op: 'add', strokes }],
    })
  })
  it('keeps the AI selection of an old mask', () => {
    const m = normalizeMask({ id: 'a', kind: 'subject', invert: false, adjustments: DEFAULT_LOCAL, subjectKey: 'p:a', picked: true })
    expect(m.layers[0]).toMatchObject({ kind: 'subject', subjectKey: 'p:a', picked: true })
  })
  it('leaves layered masks alone', () => {
    const m = newMask('a', newLayer('radial', 'l1'))
    m.layers.push(newLayer('brush', 'l2', 'subtract'))
    expect(normalizeMask(m)).toEqual(m)
  })
})

describe('layerLabel', () => {
  it('numbers layers of the same kind', () => {
    const m = newMask('a', newLayer('brush', '1'))
    expect(layerLabel(m, m.layers[0])).toBe('Kuas')
    m.layers.push(newLayer('brush', '2'), newLayer('subject', '3', 'add', { picked: true }))
    expect(m.layers.map((l) => layerLabel(m, l))).toEqual(['Kuas 1', 'Kuas 2', 'Objek'])
  })
})
