import { describe, expect, it } from 'vitest'
import { inpaint } from '../inpaint'

describe('inpaint', () => {
  it('removes an object from a striped background and continues the pattern', () => {
    const w = 80
    const h = 60
    const rgba = new Uint8ClampedArray(w * h * 4)
    const mask = new Uint8Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        const stripe = Math.floor(y / 6) % 2 ? 200 : 40
        rgba.set([stripe, stripe, stripe, 255], i * 4)
        // red "object" in the middle
        if (x >= 30 && x < 50 && y >= 20 && y < 40) {
          rgba.set([255, 0, 0, 255], i * 4)
          mask[i] = 1
        }
      }
    const t0 = performance.now()
    const out = inpaint(rgba, w, h, mask)
    const ms = performance.now() - t0
    let red = 0
    let err = 0
    let n = 0
    for (let y = 20; y < 40; y++)
      for (let x = 30; x < 50; x++) {
        const i = (y * w + x) * 4
        if (out[i] > 150 && out[i + 1] < 80) red++
        const want = Math.floor(y / 6) % 2 ? 200 : 40
        err += Math.abs(out[i + 1] - want)
        n++
      }
    expect(red).toBe(0)
    expect(err / n).toBeLessThan(40) // stripes continue through the hole
    // known pixels untouched
    expect(Array.from(out.slice(0, 4))).toEqual([40, 40, 40, 255])
    expect(ms).toBeLessThan(5000)
  })
})
