import { DEFAULT_LENS, type LensCorrection } from './lens'
import { DEFAULT_LENS_BLUR, type LensBlur } from './lensblur'
import { normalizeMask, type Mask } from './masks'
import { defaultCurves, defaultGrading, defaultHsl, type ColorGrading, type Curves, type HslBands } from './color'

/** All tonal and color adjustments. Every value is 0 when neutral. */
export interface Adjustments {
  exposure: number // -5..5 EV
  contrast: number // -100..100
  highlights: number
  shadows: number
  whites: number
  blacks: number
  temperature: number // -100..100 (cool..warm)
  tint: number // -100..100 (green..magenta)
  vibrance: number
  saturation: number
  clarity: number
  dehaze: number
  sharpening: number // 0..150
  vignette: number // -100..100 (negative darkens edges)
  grain: number // 0..100
  texture: number // -100..100
  noiseLuma: number // 0..100
  noiseDetail: number // 0..100
  noiseColor: number // 0..100
  hdr: number // 0 = off, 1..100 = strength of the HDR (local tone mapping) look
  mono: number // 0 = color, 1 = black & white
  glow: number // 0..100
  glowRange: number // 0..100: how much of the image glows (lower threshold)
  glowSpread: number // 0..100: size of the glow
  glowStyle: number // index into GLOW_STYLES
  glowWarmth: number // -100..100 (cool..warm; amber..red for halation)
  glowDirection: number // -180..180 degrees, trail styles only
  glowSoftness: number // 0..100, trail styles only
}

export interface Crop {
  /** Normalized rectangle inside the oriented (rotated 90°/flipped) image. */
  x: number
  y: number
  w: number
  h: number
}

export interface Geometry {
  rotate90: 0 | 1 | 2 | 3 // quarter turns clockwise
  flipH: boolean
  straighten: number // degrees, -45..45
  crop: Crop
}

/** A filled area from object removal; the pixels live in IndexedDB under `key`. */
export interface HealPatch {
  id: string
  /** Rectangle in source uv the patch covers. */
  x: number
  y: number
  w: number
  h: number
  key: string
}

export interface EditState {
  adjustments: Adjustments
  hsl: HslBands
  curves: Curves
  grading: ColorGrading
  masks: Mask[]
  heals: HealPatch[]
  lens: LensCorrection
  lensBlur: LensBlur
  geometry: Geometry
}

export type AdjustmentKey = keyof Adjustments

export const DEFAULT_ADJUSTMENTS: Adjustments = {
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  temperature: 0,
  tint: 0,
  vibrance: 0,
  saturation: 0,
  clarity: 0,
  dehaze: 0,
  sharpening: 0,
  vignette: 0,
  grain: 0,
  texture: 0,
  noiseLuma: 0,
  noiseDetail: 50,
  noiseColor: 0,
  hdr: 0,
  mono: 0,
  glow: 0,
  glowRange: 50,
  glowSpread: 50,
  glowStyle: 0,
  glowWarmth: 0,
  glowDirection: 0,
  glowSoftness: 50,
}

export const FULL_CROP: Crop = { x: 0, y: 0, w: 1, h: 1 }

export const DEFAULT_GEOMETRY: Geometry = {
  rotate90: 0,
  flipH: false,
  straighten: 0,
  crop: FULL_CROP,
}

export function defaultEditState(): EditState {
  return {
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    hsl: defaultHsl(),
    curves: defaultCurves(),
    grading: defaultGrading(),
    masks: [],
    heals: [],
    lens: { ...DEFAULT_LENS },
    lensBlur: { ...DEFAULT_LENS_BLUR },
    geometry: { ...DEFAULT_GEOMETRY, crop: { ...FULL_CROP } },
  }
}

export interface SliderSpec {
  key: AdjustmentKey
  label: string
  min: number
  max: number
  step: number
  /** CSS gradient for the slider track, if it represents a color axis. */
  track?: string
}

export interface SliderGroup {
  id: string
  label: string
  sliders: SliderSpec[]
}

export const SLIDER_GROUPS: SliderGroup[] = [
  {
    id: 'light',
    label: 'Cahaya',
    sliders: [
      { key: 'exposure', label: 'Eksposur', min: -5, max: 5, step: 0.01 },
      { key: 'contrast', label: 'Kontras', min: -100, max: 100, step: 1 },
      { key: 'highlights', label: 'Highlight', min: -100, max: 100, step: 1 },
      { key: 'shadows', label: 'Bayangan', min: -100, max: 100, step: 1 },
      { key: 'whites', label: 'Putih', min: -100, max: 100, step: 1 },
      { key: 'blacks', label: 'Hitam', min: -100, max: 100, step: 1 },
    ],
  },
  {
    id: 'color',
    label: 'Warna',
    sliders: [
      {
        key: 'temperature',
        label: 'Suhu',
        min: -100,
        max: 100,
        step: 1,
        track: 'linear-gradient(90deg,#3d7bd9,#d8d8d8,#e0a93a)',
      },
      {
        key: 'tint',
        label: 'Rona',
        min: -100,
        max: 100,
        step: 1,
        track: 'linear-gradient(90deg,#3dbf5a,#d8d8d8,#c94fc0)',
      },
      { key: 'vibrance', label: 'Vibrance', min: -100, max: 100, step: 1 },
      {
        key: 'saturation',
        label: 'Saturasi',
        min: -100,
        max: 100,
        step: 1,
        track: 'linear-gradient(90deg,#888,#e3463c,#3cb4e3)',
      },
    ],
  },
  {
    id: 'effects',
    label: 'Efek',
    sliders: [
      { key: 'clarity', label: 'Kejelasan', min: -100, max: 100, step: 1 },
      { key: 'dehaze', label: 'Hilangkan Kabut', min: -100, max: 100, step: 1 },
      { key: 'vignette', label: 'Vinyet', min: -100, max: 100, step: 1 },
      { key: 'grain', label: 'Grain', min: 0, max: 100, step: 1 },
    ],
  },
  {
    id: 'glow',
    label: 'Glow',
    sliders: [
      { key: 'glow', label: 'Glow', min: 0, max: 100, step: 1 },
      { key: 'glowRange', label: 'Jangkauan', min: 0, max: 100, step: 1 },
      { key: 'glowSpread', label: 'Sebaran', min: 0, max: 100, step: 1 },
      { key: 'glowWarmth', label: 'Kehangatan', min: -100, max: 100, step: 1, track: 'linear-gradient(90deg,#6f9be0,#d8d8d8,#e0a93a)' },
      { key: 'glowDirection', label: 'Arah', min: -180, max: 180, step: 1 },
      { key: 'glowSoftness', label: 'Kelembutan', min: 0, max: 100, step: 1 },
    ],
  },
  {
    id: 'detail',
    label: 'Detail',
    sliders: [
      { key: 'texture', label: 'Tekstur', min: -100, max: 100, step: 1 },
      { key: 'sharpening', label: 'Ketajaman', min: 0, max: 150, step: 1 },
      { key: 'noiseLuma', label: 'Kurangi noise', min: 0, max: 100, step: 1 },
      { key: 'noiseDetail', label: 'Detail noise', min: 0, max: 100, step: 1 },
      { key: 'noiseColor', label: 'Noise warna', min: 0, max: 100, step: 1 },
    ],
  },
]

export function isNeutral(a: Adjustments): boolean {
  return (Object.keys(DEFAULT_ADJUSTMENTS) as AdjustmentKey[]).every(
    (k) => a[k] === DEFAULT_ADJUSTMENTS[k],
  )
}

/** Fill in any keys missing from older saved data. */
export function normalizeEditState(e: Partial<EditState> | undefined): EditState {
  const d = defaultEditState()
  if (!e) return d
  return {
    adjustments: { ...d.adjustments, ...e.adjustments },
    hsl: Object.fromEntries(
      Object.entries(d.hsl).map(([k, v]) => [k, { ...v, ...e.hsl?.[k as keyof HslBands] }]),
    ) as HslBands,
    curves: { ...d.curves, ...e.curves },
    grading: {
      ...d.grading,
      ...e.grading,
      shadows: { ...d.grading.shadows, ...e.grading?.shadows },
      midtones: { ...d.grading.midtones, ...e.grading?.midtones },
      highlights: { ...d.grading.highlights, ...e.grading?.highlights },
      global: { ...d.grading.global, ...e.grading?.global },
    },
    masks: (e.masks ?? []).map(normalizeMask),
    heals: e.heals ?? [],
    lens: { ...DEFAULT_LENS, ...e.lens },
    lensBlur: { ...DEFAULT_LENS_BLUR, ...e.lensBlur },
    geometry: {
      ...d.geometry,
      ...e.geometry,
      crop: { ...d.geometry.crop, ...e.geometry?.crop },
    },
  }
}
