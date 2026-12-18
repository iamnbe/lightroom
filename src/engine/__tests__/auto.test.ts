import { describe, expect, it } from 'vitest'
import { autoTone, neutralizeColor } from '../auto'

/** Same as the shader's wbGain() applied to a display-space color. */
function applyWb(rgb: [number, number, number], temperature: number, tint: number) {
  const t = temperature / 100
  const m = tint / 100
  const g = [Math.exp(t * 0.35 + m * 0.12), Math.exp(-m * 0.3), Math.exp(-t * 0.35 + m * 0.12)]
  return rgb.map((c, i) => Math.pow(Math.pow(c, 2.2) * g[i], 1 / 2.2))
}

function image(fn: (x: number, y: number) => [number, number, number], w = 64, h = 48): ImageData {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = fn(x / w, y / h)
      data.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], (y * w + x) * 4)
    }
  return { data, width: w, height: h, colorSpace: 'srgb' } as ImageData
}

describe('white balance', () => {
  it('neutralizes a warm gray', () => {
    const warm: [number, number, number] = [0.56, 0.5, 0.45]
    const { temperature, tint } = neutralizeColor(...warm)
    expect(temperature).toBeLessThan(0)
    const out = applyWb(warm, temperature, tint)
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(0.02)
  })
  it('neutralizes a green cast with positive tint', () => {
    const { tint } = neutralizeColor(0.45, 0.6, 0.45)
    expect(tint).toBeGreaterThan(0)
  })
})

describe('auto tone', () => {
  it('brightens a dark image and darkens a bright one', () => {
    const dark = autoTone(image((x) => [0.1 + x * 0.1, 0.1 + x * 0.1, 0.1 + x * 0.1]))
    const bright = autoTone(image((x) => [0.8 + x * 0.15, 0.8 + x * 0.15, 0.8 + x * 0.15]))
    expect(dark.exposure!).toBeGreaterThan(0.5)
    expect(bright.exposure!).toBeLessThan(0)
  })
})

import { defaultEditState } from '../adjustments'
import { resetTab, tabEdited } from '../tabs'

describe('tab edit markers', () => {
  it('flags and resets only the touched tab', () => {
    const s = defaultEditState()
    s.adjustments.exposure = 1
    s.adjustments.glow = 30
    s.lensBlur.amount = 40
    expect(tabEdited('light', s)).toBe(true)
    expect(tabEdited('effects', s)).toBe(true)
    expect(tabEdited('blur', s)).toBe(true)
    expect(tabEdited('color', s)).toBe(false)
    const r = resetTab('light', s)
    expect(tabEdited('light', r)).toBe(false)
    expect(r.adjustments.glow).toBe(30)
  })
})
