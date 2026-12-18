import { DEFAULT_ADJUSTMENTS, type Adjustments } from './adjustments'
import { defaultCurves, defaultGrading, defaultHsl, type ColorGrading, type Curves, type HslBands, type HslValue } from './color'

export interface Preset {
  id: string
  name: string
  adjustments: Adjustments
  /** Missing in presets saved before the color mixer existed. */
  hsl?: HslBands
  curves?: Curves
  grading?: ColorGrading
  builtIn?: boolean
}

interface Extra {
  hsl?: Partial<Record<keyof HslBands, Partial<HslValue>>>
  curves?: Partial<Curves>
  grading?: Partial<ColorGrading>
}

const p = (id: string, name: string, a: Partial<Adjustments>, extra: Extra = {}): Preset => {
  const hsl = defaultHsl()
  for (const [band, v] of Object.entries(extra.hsl ?? {})) Object.assign(hsl[band as keyof HslBands], v)
  return {
    id,
    name,
    builtIn: true,
    adjustments: { ...DEFAULT_ADJUSTMENTS, ...a },
    hsl,
    curves: { ...defaultCurves(), ...extra.curves },
    grading: { ...defaultGrading(), ...extra.grading },
  }
}

const pts = (...xy: number[]) => Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[i * 2], y: xy[i * 2 + 1] }))

export const BUILT_IN_PRESETS: Preset[] = [
  p('auto-pop', 'Segar', { exposure: 0.15, contrast: 18, highlights: -30, shadows: 25, vibrance: 25, clarity: 12 }),
  p('warm', 'Senja Hangat', { temperature: 28, tint: 6, vibrance: 15, highlights: -20, vignette: -18 }),
  p('cool', 'Pagi Dingin', { temperature: -25, tint: -4, contrast: 10, whites: 10 }),
  p('film', 'Film Pudar', { highlights: -25, saturation: -15, temperature: 8, grain: 25 }, {
    curves: { rgb: pts(0, 0.1, 0.25, 0.27, 0.75, 0.78, 1, 0.94) },
  }),
  p('teal-orange', 'Teal & Oranye', { contrast: 15, vibrance: 15 }, {
    hsl: { orange: { sat: 20, lum: 10 }, yellow: { hue: -30, sat: -20 }, aqua: { hue: 20, sat: 25 }, blue: { hue: -25, sat: 15, lum: -15 }, green: { hue: 60, sat: -40 } },
    curves: { b: pts(0, 0.08, 0.5, 0.5, 1, 0.94) },
  }),
  p('cinematic', 'Sinematik', { contrast: 12, highlights: -20, vibrance: -10 }, {
    grading: { shadows: { hue: 195, sat: 35, lum: -5 }, highlights: { hue: 35, sat: 30, lum: 0 }, midtones: { hue: 30, sat: 8, lum: 0 }, blending: 60, balance: 10 },
  }),
  p('green-soft', 'Hijau Lembut', { contrast: -5, shadows: 15 }, {
    hsl: { green: { hue: -20, sat: -45, lum: 15 }, yellow: { hue: -15, sat: -20 }, blue: { sat: -20 } },
    curves: { rgb: pts(0, 0.06, 0.5, 0.52, 1, 1) },
  }),
  p('cross', 'Cross Proses', { contrast: 10, saturation: 10 }, {
    curves: { r: pts(0, 0, 0.25, 0.2, 0.75, 0.82, 1, 1), g: pts(0, 0, 0.3, 0.27, 0.7, 0.75, 1, 1), b: pts(0, 0.15, 1, 0.85) },
  }),
  p('matte', 'Matte', { contrast: -15, blacks: 45, shadows: 15, saturation: -8 }),
  p('vivid', 'Hidup', { contrast: 25, vibrance: 40, saturation: 10, clarity: 20, dehaze: 10 }),
  p('mono', 'Hitam Putih', { saturation: -100, contrast: 30, clarity: 25, blacks: -10 }),
  p('mono-soft', 'Monokrom Lembut', { saturation: -100, contrast: -10, blacks: 25, grain: 20 }),
  p('moody', 'Moody', { exposure: -0.3, contrast: 20, highlights: -40, shadows: -10, saturation: -20, vignette: -35, clarity: 15 }),
  p('airy', 'Terang Lembut', { exposure: 0.4, contrast: -15, highlights: -25, shadows: 35, vibrance: 10, temperature: 6 }),
  p('dramatic', 'Dramatis', { contrast: 35, clarity: 45, dehaze: 20, highlights: -45, shadows: 20, vignette: -30 }),
]
