/** Local adjustments: masks limit a set of adjustments to part of the photo. */

export const MAX_MASKS = 8

export type MaskKind = 'linear' | 'radial' | 'brush' | 'subject'

export interface LocalAdjustments {
  exposure: number // -4..4 EV
  contrast: number
  highlights: number
  shadows: number
  whites: number
  blacks: number
  temperature: number
  tint: number
  saturation: number
  clarity: number
  dehaze: number
}

export type LocalKey = keyof LocalAdjustments

export const DEFAULT_LOCAL: LocalAdjustments = {
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  temperature: 0,
  tint: 0,
  saturation: 0,
  clarity: 0,
  dehaze: 0,
}

export const LOCAL_SLIDERS: { key: LocalKey; label: string; min: number; max: number; step: number }[] = [
  { key: 'exposure', label: 'Eksposur', min: -4, max: 4, step: 0.01 },
  { key: 'contrast', label: 'Kontras', min: -100, max: 100, step: 1 },
  { key: 'highlights', label: 'Highlight', min: -100, max: 100, step: 1 },
  { key: 'shadows', label: 'Bayangan', min: -100, max: 100, step: 1 },
  { key: 'whites', label: 'Putih', min: -100, max: 100, step: 1 },
  { key: 'blacks', label: 'Hitam', min: -100, max: 100, step: 1 },
  { key: 'temperature', label: 'Suhu', min: -100, max: 100, step: 1 },
  { key: 'tint', label: 'Rona', min: -100, max: 100, step: 1 },
  { key: 'saturation', label: 'Saturasi', min: -100, max: 100, step: 1 },
  { key: 'clarity', label: 'Kejelasan', min: -100, max: 100, step: 1 },
  { key: 'dehaze', label: 'Hilangkan Kabut', min: -100, max: 100, step: 1 },
]

/**
 * All mask coordinates live in source-image uv space (0..1), so masks stay put
 * when the photo is cropped, rotated or flipped. Sizes are fractions of the
 * image's long edge so circles stay round.
 */
export interface LinearMask {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface RadialMask {
  cx: number
  cy: number
  rx: number
  ry: number
  feather: number // 0..1
}

export interface BrushStroke {
  /** Flat list of x, y pairs in source uv. */
  points: number[]
  /** Diameter as a fraction of the long edge. */
  size: number
  feather: number // 0..1
  erase: boolean
}

export type LayerOp = 'add' | 'subtract'

/** One selection inside a mask. Layers are applied in order, each adding to or taking away from the ones before. */
export interface MaskLayer {
  id: string
  kind: MaskKind
  op: LayerOp
  hidden?: boolean
  linear?: LinearMask
  radial?: RadialMask
  strokes?: BrushStroke[]
  /** Key of the stored AI selection (IndexedDB). A changed selection gets a new key, so undo works. */
  subjectKey?: string
  /** Selected by tapping an object rather than found automatically. */
  picked?: boolean
}

export interface Mask {
  id: string
  invert: boolean
  adjustments: LocalAdjustments
  layers: MaskLayer[]
}

const KIND_LABEL: Record<MaskKind, string> = {
  linear: 'Gradien Linear',
  radial: 'Gradien Radial',
  brush: 'Kuas',
  subject: 'Subjek',
}

const kindLabel = (l: MaskLayer) => (l.picked ? 'Objek' : KIND_LABEL[l.kind])

/** "Kuas", or "Kuas 2" when the mask has several of the same kind. */
export function layerLabel(m: Mask, l: MaskLayer): string {
  const same = m.layers.filter((x) => kindLabel(x) === kindLabel(l))
  return same.length > 1 ? `${kindLabel(l)} ${same.indexOf(l) + 1}` : kindLabel(l)
}

export function newLayer(kind: MaskKind, id: string, op: LayerOp = 'add', extra: Partial<MaskLayer> = {}): MaskLayer {
  const l: MaskLayer = { id, kind, op, ...extra }
  if (kind === 'linear' && !l.linear) l.linear = { x0: 0.5, y0: 0.05, x1: 0.5, y1: 0.5 }
  if (kind === 'radial' && !l.radial) l.radial = { cx: 0.5, cy: 0.5, rx: 0.25, ry: 0.25, feather: 0.5 }
  if (kind === 'brush' && !l.strokes) l.strokes = []
  return l
}

export function newMask(id: string, layer: MaskLayer): Mask {
  return { id, invert: false, adjustments: { ...DEFAULT_LOCAL }, layers: [layer] }
}

/** Masks saved before layers existed were a single selection stored on the mask itself. */
type StoredMask = Omit<Mask, 'layers'> & Partial<Pick<Mask, 'layers'>> & Partial<Omit<MaskLayer, 'id' | 'op'>>

export function normalizeMask(m: StoredMask): Mask {
  const { id, invert, adjustments, layers, ...old } = m
  return {
    id,
    invert: !!invert,
    adjustments: { ...DEFAULT_LOCAL, ...adjustments },
    layers: layers ?? (old.kind ? [newLayer(old.kind, id, 'add', old)] : []),
  }
}

/** Cheap change signature for a brush mask (avoids stringifying every point). */
export function strokesSignature(strokes: BrushStroke[] | undefined): string {
  if (!strokes?.length) return '0'
  let n = 0
  for (const s of strokes) n += s.points.length
  const last = strokes[strokes.length - 1]
  const p = last.points
  return `${strokes.length}:${n}:${p[p.length - 2]}:${p[p.length - 1]}:${last.size}:${last.feather}:${last.erase}`
}

/** Paint brush strokes into the alpha channel of a canvas (source-uv space). */
export function rasterizeStrokes(ctx: CanvasRenderingContext2D, strokes: BrushStroke[]) {
  const { width: w, height: h } = ctx.canvas
  const long = Math.max(w, h)
  ctx.clearRect(0, 0, w, h)
  for (const s of strokes) {
    const r = Math.max(0.5, (s.size * long) / 2)
    const hard = 1 - Math.min(1, Math.max(0, s.feather))
    ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over'
    const stamp = (x: number, y: number) => {
      const g = ctx.createRadialGradient(x, y, r * hard * 0.999, x, y, r)
      g.addColorStop(0, 'rgba(255,255,255,1)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    const pts = s.points
    const step = Math.max(1, r * 0.3)
    let px = pts[0] * w
    let py = pts[1] * h
    stamp(px, py)
    for (let i = 2; i < pts.length; i += 2) {
      const x = pts[i] * w
      const y = pts[i + 1] * h
      const dist = Math.hypot(x - px, y - py)
      if (dist < step) continue
      const n = Math.floor(dist / step)
      for (let k = 1; k <= n; k++) stamp(px + ((x - px) * k) / n, py + ((y - py) * k) / n)
      px = x
      py = y
    }
  }
  ctx.globalCompositeOperation = 'source-over'
}
