import { useRef, useState } from 'react'
import type { Geometry } from '../engine/adjustments'
import type { LensCorrection } from '../engine/lens'
import { outputToSource, sourceToOutput, type Size } from '../engine/geometry'
import type { MaskLayer } from '../engine/masks'

export interface BrushSettings {
  size: number // fraction of long edge
  feather: number // 0..1
  erase: boolean
}

interface Props {
  lens: LensCorrection
  mask: MaskLayer
  geometry: Geometry
  src: Size
  /** Displayed size in CSS px and output size in source px. */
  css: Size
  out: Size
  brush: BrushSettings
  onStart: () => void
  onChange: (m: MaskLayer) => void
  onEnd: () => void
}

type Drag =
  | { kind: 'p0' | 'p1' | 'line' | 'center' | 'rx' | 'ry'; id: number; start: [number, number]; mask: MaskLayer }
  | { kind: 'paint'; id: number }

export function MaskOverlay({ mask, lens, geometry, src, css, out, brush, onStart, onChange, onEnd }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [cursor, setCursor] = useState<[number, number] | null>(null)
  const long = Math.max(src.w, src.h)
  const scale: [number, number] = [src.w / long, src.h / long]

  const toScreen = (sx: number, sy: number): [number, number] => {
    const [u, v] = sourceToOutput(sx, sy, geometry, src, lens)
    return [u * css.w, v * css.h]
  }
  const toSource = (e: React.PointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect()
    return outputToSource((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, geometry, src, lens)
  }
  const localPx = (e: React.PointerEvent): [number, number] => {
    const r = box.current!.getBoundingClientRect()
    return [((e.clientX - r.left) * css.w) / r.width, ((e.clientY - r.top) * css.h) / r.height]
  }

  const begin = (kind: Exclude<Drag['kind'], 'paint'>) => (e: React.PointerEvent) => {
    e.stopPropagation()
    if (drag.current) return
    box.current!.setPointerCapture(e.pointerId)
    drag.current = { kind, id: e.pointerId, start: toSource(e), mask }
    onStart()
  }

  const onDownBackground = (e: React.PointerEvent) => {
    if (drag.current) {
      // second finger: pinch-zoom takes over, stop painting
      drag.current = null
      onEnd()
      return
    }
    if (mask.kind !== 'brush') return
    box.current!.setPointerCapture(e.pointerId)
    drag.current = { kind: 'paint', id: e.pointerId }
    onStart()
    const [x, y] = toSource(e)
    onChange({
      ...mask,
      strokes: [...(mask.strokes ?? []), { points: [x, y], size: brush.size, feather: brush.feather, erase: brush.erase }],
    })
    setCursor(localPx(e))
  }

  const onMove = (e: React.PointerEvent) => {
    if (mask.kind === 'brush') setCursor(localPx(e))
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const [x, y] = toSource(e)
    if (d.kind === 'paint') {
      const strokes = mask.strokes ?? []
      const last = strokes[strokes.length - 1]
      if (!last) return
      onChange({ ...mask, strokes: [...strokes.slice(0, -1), { ...last, points: [...last.points, x, y] }] })
      return
    }
    const m = d.mask
    const dx = x - d.start[0]
    const dy = y - d.start[1]
    if (m.linear) {
      const l = m.linear
      if (d.kind === 'p0') onChange({ ...m, linear: { ...l, x0: x, y0: y } })
      else if (d.kind === 'p1') onChange({ ...m, linear: { ...l, x1: x, y1: y } })
      else if (d.kind === 'line') onChange({ ...m, linear: { x0: l.x0 + dx, y0: l.y0 + dy, x1: l.x1 + dx, y1: l.y1 + dy } })
    }
    if (m.radial) {
      const r = m.radial
      if (d.kind === 'center') onChange({ ...m, radial: { ...r, cx: r.cx + dx, cy: r.cy + dy } })
      else if (d.kind === 'rx') onChange({ ...m, radial: { ...r, rx: Math.max(0.01, Math.abs(x - r.cx) * scale[0]) } })
      else if (d.kind === 'ry') onChange({ ...m, radial: { ...r, ry: Math.max(0.01, Math.abs(y - r.cy) * scale[1]) } })
    }
  }

  const onUp = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    onEnd()
  }

  const handle = (p: [number, number], kind: Exclude<Drag['kind'], 'paint'>, big = false) => (
    <g key={kind} onPointerDown={begin(kind)} style={{ cursor: 'grab' }}>
      <circle cx={p[0]} cy={p[1]} r={22} fill="transparent" />
      <circle cx={p[0]} cy={p[1]} r={big ? 9 : 7} className="mask-handle" />
    </g>
  )

  let content: React.ReactNode = null
  if (mask.kind === 'linear' && mask.linear) {
    const l = mask.linear
    const a = toScreen(l.x0, l.y0)
    const b = toScreen(l.x1, l.y1)
    const dir = [b[0] - a[0], b[1] - a[1]]
    const len = Math.hypot(dir[0], dir[1]) || 1
    const n = [(-dir[1] / len) * 4000, (dir[0] / len) * 4000]
    const line = (p: [number, number], dashed: boolean) => (
      <line x1={p[0] - n[0]} y1={p[1] - n[1]} x2={p[0] + n[0]} y2={p[1] + n[1]} className={dashed ? 'mask-line dashed' : 'mask-line'} />
    )
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    content = (
      <>
        {line(a, false)}
        {line(b, true)}
        <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="mask-line thin" />
        {handle(a, 'p0', true)}
        {handle(b, 'p1')}
        {handle(mid, 'line')}
      </>
    )
  } else if (mask.kind === 'radial' && mask.radial) {
    const r = mask.radial
    const ellipse = (k: number) => {
      let d = ''
      for (let i = 0; i <= 64; i++) {
        const t = (i / 64) * Math.PI * 2
        const p = toScreen(r.cx + (Math.cos(t) * r.rx * k) / scale[0], r.cy + (Math.sin(t) * r.ry * k) / scale[1])
        d += `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`
      }
      return d
    }
    content = (
      <>
        <path d={ellipse(1)} className="mask-line" fill="none" />
        {r.feather > 0.02 && <path d={ellipse(1 - r.feather)} className="mask-line dashed" fill="none" />}
        {handle(toScreen(r.cx, r.cy), 'center', true)}
        {handle(toScreen(r.cx + r.rx / scale[0], r.cy), 'rx')}
        {handle(toScreen(r.cx, r.cy - r.ry / scale[1]), 'ry')}
      </>
    )
  } else if (mask.kind === 'brush' && cursor) {
    const radius = ((brush.size * long) / 2) * (css.w / out.w)
    content = (
      <>
        <circle cx={cursor[0]} cy={cursor[1]} r={radius} className="mask-line" fill="none" />
        {brush.feather > 0.02 && (
          <circle cx={cursor[0]} cy={cursor[1]} r={radius * (1 - brush.feather)} className="mask-line dashed" fill="none" />
        )}
      </>
    )
  }

  return (
    <div
      className={mask.kind === 'brush' ? 'mask-overlay paint' : 'mask-overlay'}
      ref={box}
      onPointerDown={onDownBackground}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={() => !drag.current && setCursor(null)}
    >
      <svg width={css.w} height={css.h}>{content}</svg>
    </div>
  )
}
