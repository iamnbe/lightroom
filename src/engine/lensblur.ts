export type BokehShape = 'circle' | 'bubble' | 'blade' | 'ring'

export interface LensBlur {
  amount: number // 0..100
  shape: BokehShape
  /** What stays sharp: the AI-detected subject, or a point you tap. */
  focus: 'subject' | 'point'
  subjectKey?: string
  /** Focus point (source uv) and the radius of the sharp area (fraction of the long edge). */
  x: number
  y: number
  size: number
  /** How strongly bright spots bloom into bokeh discs, 0..100. */
  boost: number
}

export const DEFAULT_LENS_BLUR: LensBlur = {
  amount: 0,
  shape: 'circle',
  focus: 'point',
  x: 0.5,
  y: 0.5,
  size: 0.22,
  boost: 50,
}

/** Limits for the radius of the sharp area. */
export const FOCUS_SIZE = { min: 0.02, max: 0.6 }

export const BOKEH_SHAPES: { id: BokehShape; label: string }[] = [
  { id: 'circle', label: 'Lingkaran' },
  { id: 'bubble', label: 'Gelembung' },
  { id: 'blade', label: '5 bilah' },
  { id: 'ring', label: 'Cincin' },
]

export const BOKEH_TAPS = 48
const GOLDEN = Math.PI * (3 - Math.sqrt(5))

/**
 * Sample offsets (x, y in the unit disc) and weights for a bokeh shape, packed as
 * x, y, w triples. The gather in the shader averages the image over these.
 */
export function bokehTaps(shape: BokehShape): Float32Array {
  const out = new Float32Array(BOKEH_TAPS * 3)
  for (let i = 0; i < BOKEH_TAPS; i++) {
    const t = (i + 0.5) / BOKEH_TAPS
    const a = i * GOLDEN
    let r = Math.sqrt(t)
    let w = 1
    if (shape === 'bubble') w = 0.3 + 1.6 * r ** 4
    if (shape === 'ring') r = Math.sqrt(0.4 + 0.6 * t)
    if (shape === 'blade') {
      // scale to a pentagon: distance to the edge at this angle
      const seg = (2 * Math.PI) / 5
      const rel = ((((a + Math.PI / 2) % seg) + seg) % seg) - seg / 2
      r *= Math.cos(seg / 2) / Math.cos(rel)
    }
    out[i * 3] = Math.cos(a) * r
    out[i * 3 + 1] = Math.sin(a) * r
    out[i * 3 + 2] = w
  }
  return out
}

/** SVG path (24x24 box) showing each shape, for the picker. */
export function bokehIcon(shape: BokehShape): string {
  switch (shape) {
    case 'circle':
      return 'M12 4a8 8 0 100 16 8 8 0 000-16z'
    case 'bubble':
      return 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 6.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11z'
    case 'ring':
      return 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7z'
    case 'blade':
      return 'M12 4l7.6 5.5-2.9 9H7.3l-2.9-9z'
  }
}
