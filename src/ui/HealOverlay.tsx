import { useRef, useState } from 'react'
import type { Geometry } from '../engine/adjustments'
import type { LensCorrection } from '../engine/lens'
import { outputToSource, sourceToOutput, type Size } from '../engine/geometry'

interface Props {
  lens: LensCorrection
  geometry: Geometry
  src: Size
  css: Size
  out: Size
  size: number // brush diameter, fraction of long edge
  busy: boolean
  onStroke: (points: number[]) => void
}

/** Paint over something to remove it. The stroke is shown in red until it is filled. */
export function HealOverlay({ lens, geometry, src, css, out, size, busy, onStroke }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [points, setPoints] = useState<number[]>([])
  const [cursor, setCursor] = useState<[number, number] | null>(null)
  const active = useRef<number | null>(null)
  const long = Math.max(src.w, src.h)
  const radius = ((size * long) / 2) * (css.w / out.w)

  const local = (e: React.PointerEvent): [number, number] => {
    // the preview may be zoomed with a CSS transform: map back to unscaled pixels
    const r = box.current!.getBoundingClientRect()
    return [((e.clientX - r.left) * css.w) / r.width, ((e.clientY - r.top) * css.h) / r.height]
  }
  const toSource = (p: [number, number]) => outputToSource(p[0] / css.w, p[1] / css.h, geometry, src, lens)

  const down = (e: React.PointerEvent) => {
    if (active.current !== null) {
      // a second finger means pinch-zoom: drop the stroke instead of healing it
      active.current = null
      setPoints([])
      return
    }
    if (busy) return
    box.current!.setPointerCapture(e.pointerId)
    active.current = e.pointerId
    const p = local(e)
    setCursor(p)
    setPoints([...toSource(p)])
  }
  const move = (e: React.PointerEvent) => {
    const p = local(e)
    setCursor(p)
    if (active.current !== e.pointerId) return
    setPoints((pts) => [...pts, ...toSource(p)])
  }
  const up = (e: React.PointerEvent) => {
    if (active.current !== e.pointerId) return
    active.current = null
    if (points.length) onStroke(points)
    setPoints([])
  }

  const path = []
  for (let i = 0; i < points.length; i += 2) {
    const [u, v] = sourceToOutput(points[i], points[i + 1], geometry, src, lens)
    path.push(`${i ? 'L' : 'M'}${(u * css.w).toFixed(1)} ${(v * css.h).toFixed(1)}`)
  }

  return (
    <div
      ref={box}
      className="mask-overlay paint"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => active.current === null && setCursor(null)}
    >
      <svg width={css.w} height={css.h}>
        {path.length > 0 && (
          <path
            d={path.join('')}
            fill="none"
            stroke="rgba(255,60,50,0.55)"
            strokeWidth={radius * 2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {cursor && !busy && <circle cx={cursor[0]} cy={cursor[1]} r={radius} className="mask-line" fill="none" />}
      </svg>
      {busy && <div className="busy-pill">Mengisi area…</div>}
    </div>
  )
}
