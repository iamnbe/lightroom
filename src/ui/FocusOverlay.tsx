import { useRef } from 'react'
import type { Geometry } from '../engine/adjustments'
import { outputSize, sourceToOutput, type Size } from '../engine/geometry'
import type { LensCorrection } from '../engine/lens'
import type { LensBlur } from '../engine/lensblur'

interface Props {
  lensBlur: LensBlur
  geometry: Geometry
  src: Size
  lens: LensCorrection
  css: Size
  onPick: (e: React.PointerEvent<HTMLDivElement>) => void
}

/** Shows the in-focus area for lens blur; a tap moves the focus point. */
export function FocusOverlay({ lensBlur, geometry, src, lens, css, onPick }: Props) {
  const down = useRef<{ x: number; y: number } | null>(null)
  const [u, v] = sourceToOutput(lensBlur.x, lensBlur.y, geometry, src, lens)
  const out = outputSize(src, geometry)
  const k = (Math.max(src.w, src.h) * css.w) / out.w
  const r1 = lensBlur.size * k
  const r2 = (lensBlur.size * 2.2 + 0.05) * k
  const cx = u * css.w
  const cy = v * css.h
  return (
    <div
      className="mask-overlay focus-overlay"
      onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      onPointerUp={(e) => {
        const d = down.current
        down.current = null
        // only a tap moves the focus; a drag (pan / pinch) does not
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) onPick(e)
      }}
    >
      <svg width={css.w} height={css.h}>
        <circle cx={cx} cy={cy} r={r2} className="mask-line dashed" fill="none" />
        <circle cx={cx} cy={cy} r={r1} className="mask-line" fill="none" />
        <circle cx={cx} cy={cy} r={5} className="mask-handle" />
      </svg>
    </div>
  )
}
