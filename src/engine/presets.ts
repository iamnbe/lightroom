import { DEFAULT_ADJUSTMENTS, type Adjustments } from './adjustments'

export interface Preset {
  id: string
  name: string
  adjustments: Adjustments
  builtIn?: boolean
}

const p = (id: string, name: string, a: Partial<Adjustments>): Preset => ({
  id,
  name,
  builtIn: true,
  adjustments: { ...DEFAULT_ADJUSTMENTS, ...a },
})

export const BUILT_IN_PRESETS: Preset[] = [
  p('auto-pop', 'Segar', { exposure: 0.15, contrast: 18, highlights: -30, shadows: 25, vibrance: 25, clarity: 12 }),
  p('warm', 'Senja Hangat', { temperature: 28, tint: 6, vibrance: 15, highlights: -20, vignette: -18 }),
  p('cool', 'Pagi Dingin', { temperature: -25, tint: -4, contrast: 10, whites: 10 }),
  p('film', 'Film Pudar', { contrast: -20, blacks: 35, highlights: -25, saturation: -15, temperature: 8, grain: 25 }),
  p('matte', 'Matte', { contrast: -15, blacks: 45, shadows: 15, saturation: -8 }),
  p('vivid', 'Hidup', { contrast: 25, vibrance: 40, saturation: 10, clarity: 20, dehaze: 10 }),
  p('mono', 'Hitam Putih', { saturation: -100, contrast: 30, clarity: 25, blacks: -10 }),
  p('mono-soft', 'Monokrom Lembut', { saturation: -100, contrast: -10, blacks: 25, grain: 20 }),
  p('moody', 'Moody', { exposure: -0.3, contrast: 20, highlights: -40, shadows: -10, saturation: -20, vignette: -35, clarity: 15 }),
  p('airy', 'Terang Lembut', { exposure: 0.4, contrast: -15, highlights: -25, shadows: 35, vibrance: 10, temperature: 6 }),
  p('dramatic', 'Dramatis', { contrast: 35, clarity: 45, dehaze: 20, highlights: -45, shadows: 20, vignette: -30 }),
]
