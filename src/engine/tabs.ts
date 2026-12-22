import { DEFAULT_ADJUSTMENTS, defaultEditState, type AdjustmentKey, type EditState } from './adjustments'
import { defaultCurves, defaultGrading, defaultHsl, isCurvesNeutral, isGradingNeutral, isHslNeutral } from './color'
import { DEFAULT_LENS, isLensNeutral } from './lens'
import { DEFAULT_LENS_BLUR } from './lensblur'

export type EditTab = 'presets' | 'light' | 'curve' | 'color' | 'effects' | 'detail' | 'blur' | 'masks' | 'heal' | 'crop'

/** Bottom bar: the tool you are in. "adjust" holds the slider tabs. */
export type Mode = 'presets' | 'crop' | 'adjust' | 'masks' | 'heal'

export const ADJUST_TABS = ['light', 'curve', 'color', 'effects', 'detail', 'blur'] as const satisfies readonly EditTab[]
export type AdjustTab = (typeof ADJUST_TABS)[number]

export const isAdjustTab = (t: EditTab): t is AdjustTab => (ADJUST_TABS as readonly EditTab[]).includes(t)
export const modeOf = (t: EditTab): Mode => (isAdjustTab(t) ? 'adjust' : t)

const KEYS: Partial<Record<EditTab, AdjustmentKey[]>> = {
  light: ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'hdr'],
  color: ['temperature', 'tint', 'vibrance', 'saturation', 'mono'],
  effects: ['clarity', 'dehaze', 'vignette', 'grain', 'glow', 'glowRange', 'glowSpread', 'glowStyle', 'glowWarmth', 'glowDirection', 'glowSoftness'],
  detail: ['texture', 'sharpening', 'noiseLuma', 'noiseDetail', 'noiseColor'],
}

const adjChanged = (s: EditState, tab: EditTab) => (KEYS[tab] ?? []).some((k) => s.adjustments[k] !== DEFAULT_ADJUSTMENTS[k])

const geometryChanged = (s: EditState) => {
  const g = s.geometry
  const d = defaultEditState().geometry
  return g.rotate90 !== d.rotate90 || g.flipH !== d.flipH || g.straighten !== 0 || g.crop.x !== 0 || g.crop.y !== 0 || g.crop.w !== 1 || g.crop.h !== 1
}

/** Whether a tab holds any edits (shown as a dot under the tab). */
export function tabEdited(tab: EditTab, s: EditState): boolean {
  switch (tab) {
    case 'light':
    case 'effects':
    case 'detail':
      return adjChanged(s, tab)
    case 'color':
      return adjChanged(s, tab) || !isHslNeutral(s.hsl) || !isGradingNeutral(s.grading)
    case 'curve':
      return !isCurvesNeutral(s.curves)
    case 'blur':
      return s.lensBlur.amount > 0
    case 'masks':
      return s.masks.length > 0
    case 'heal':
      return s.heals.length > 0
    case 'crop':
      return geometryChanged(s) || !isLensNeutral(s.lens)
    default:
      return false
  }
}

/** Whether anything reachable from a bottom bar tool holds edits. */
export const modeEdited = (mode: Mode, s: EditState): boolean =>
  mode === 'adjust' ? ADJUST_TABS.some((t) => tabEdited(t, s)) : tabEdited(mode, s)

/** The state with this tab's edits put back to default. */
export function resetTab(tab: EditTab, s: EditState): EditState {
  const adj = { ...s.adjustments }
  for (const k of KEYS[tab] ?? []) adj[k] = DEFAULT_ADJUSTMENTS[k]
  switch (tab) {
    case 'light':
    case 'effects':
    case 'detail':
      return { ...s, adjustments: adj }
    case 'color':
      return { ...s, adjustments: adj, hsl: defaultHsl(), grading: defaultGrading() }
    case 'curve':
      return { ...s, curves: defaultCurves() }
    case 'blur':
      return { ...s, lensBlur: { ...DEFAULT_LENS_BLUR } }
    case 'masks':
      return { ...s, masks: [] }
    case 'heal':
      return { ...s, heals: [] }
    case 'crop':
      return { ...s, geometry: defaultEditState().geometry, lens: { ...DEFAULT_LENS } }
    default:
      return s
  }
}
