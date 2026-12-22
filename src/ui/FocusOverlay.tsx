import { useRef } from 'react'
import type { Geometry } from '../engine/adjustments'
import { clamp, outputSize, outputToSource, sourceToOutput, type Size } from '../engine/geometry'
import type { LensCorrection } from '../engine/lens'
import { FOCUS_SIZE, type LensBlur } from '../engine/lensblur'

type Focus = Pick<LensBlur, 'x' | 'y' | 'size' | 'amount'>

interface Props {
  lensBlur: LensBlur
  geometry: Geometry
  src: Size
  lens: LensCorrection
  css: Size
  /** A tap: move the focus there in one step. */
  onPick: (e: React.PointerEvent<HTMLDivElement>) => void
  onStart: () => void
  onChange: (f: Focus) => void
  onEnd: () => void
}

interface Drag {
  id: number
  kind: 'move' | 'resize' | 'none'
  /** Where the finger went down, in client pixels. */
  x: number
  y: number
  from: Focus
  started: boolean
}

/** Finger travel (client px) that turns a tap into a drag. */
const SLOP = 8
/** Blur to start with when the focus is placed before any blur is set. */
const FIRST_AMOUNT = 50

/** The in-focus circle for lens blur: drag it to move, drag its edge to resize, tap the photo to place it. */
export function FocusOverlay({ lensBlur, geometry, src, lens, css, onPick, onStart, onChange, onEnd }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [u, v] = sourceToOutput(lensBlur.x, lensBlur.y, geometry, src, lens)
  const out = outputSize(src, geometry)
  const k = (Math.max(src.w, src.h) * css.w) / out.w
  const r1 = lensBlur.size * k
  const r2 = (lensBlur.size * 2.2 + 0.05) * k
  const cx = u * css.w
  const cy = v * css.h
  // keep the resize knob on the photo when the circle runs past its right edge
  const knobX = cx + r1 < css.w - 12 || cx - r1 < 12 ? cx + r1 : cx - r1

  const onDown = (e: React.PointerEvent) => {
    const d = drag.current
    if (d) {
      // a second finger means pinch zoom: put the circle back and let go
      if (d.started) {
        onChange(d.from)
        onEnd()
      }
      drag.current = null
      return
    }
    if (!e.isPrimary) return
    const { x, y, size, amount } = lensBlur
    const kind = ((e.target as Element).getAttribute('data-grab') ?? 'none') as Drag['kind']
    drag.current = { id: e.pointerId, kind, x: e.clientX, y: e.clientY, from: { x, y, size, amount }, started: false }
    if (kind !== 'none') (e.target as Element).setPointerCapture(e.pointerId)
  }

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId || !box.current) return
    if (!d.started) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < SLOP) return
      d.started = true
      if (d.kind !== 'none') onStart()
    }
    if (d.kind === 'none') return // the stage pans
    const r = box.current.getBoundingClientRect()
    const amount = d.from.amount || FIRST_AMOUNT
    const [u0, v0] = sourceToOutput(d.from.x, d.from.y, geometry, src, lens)
    if (d.kind === 'move') {
      const [x, y] = outputToSource(u0 + (e.clientX - d.x) / r.width, v0 + (e.clientY - d.y) / r.height, geometry, src, lens)
      onChange({ ...d.from, amount, x: clamp(x, 0, 1), y: clamp(y, 0, 1) })
      return
    }
    const scale = r.width / css.w
    const reach = (x: number, y: number) => Math.hypot(x - (r.left + u0 * r.width), y - (r.top + v0 * r.height)) / scale / k
    const size = d.from.size + reach(e.clientX, e.clientY) - reach(d.x, d.y)
    onChange({ ...d.from, amount, size: clamp(size, FOCUS_SIZE.min, FOCUS_SIZE.max) })
  }

  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (d.started) {
      if (d.kind !== 'none') onEnd()
    } else if (e.type === 'pointerup') onPick(e)
  }

  return (
    <div className="mask-overlay focus-overlay" ref={box} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <svg width={css.w} height={css.h}>
        <circle cx={cx} cy={cy} r={r2} className="mask-line dashed" fill="none" />
        <circle cx={cx} cy={cy} r={r1} className="mask-line" fill="none" />
        <circle cx={cx} cy={cy} r={6} className="mask-handle" />
        <circle cx={knobX} cy={cy} r={7} className="mask-handle" />
        {/* invisible, finger-sized grab areas */}
        <circle cx={cx} cy={cy} r={r1} className="grab-area" data-grab="move" />
        <circle cx={cx} cy={cy} r={r1} className="grab-edge" data-grab="resize" />
        <circle cx={cx} cy={cy} r={Math.min(24, Math.max(14, r1 * 0.6))} className="grab-area" data-grab="move" />
      </svg>
    </div>
  )
}
