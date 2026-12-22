import { useRef, useState } from 'react'

interface Props {
  label: string
  value: number
  min: number
  max: number
  step: number
  neutral?: number
  track?: string
  format?: (v: number) => string
  onChange: (v: number) => void
  onStart?: () => void
  onEnd?: () => void
}

function roundTo(v: number, step: number) {
  const r = Math.round(v / step) * step
  return Number(r.toFixed(4))
}

/** How close (CSS px) a finger must land to the thumb to grab it. */
const GRAB_RADIUS = 26

/**
 * Touch-friendly slider. On touch screens it only moves once the thumb itself is
 * grabbed, so scrolling the panel up and down never changes a value by accident.
 * Movement is relative, so grabbing never jumps the value. Double-tap the label
 * (or the thumb) to reset.
 */
export function Slider({ label, value, min, max, step, neutral = 0, track, format, onChange, onStart, onEnd }: Props) {
  const trackRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; v: number; id: number } | null>(null)
  const lastTap = useRef(0)
  const lastThumbTap = useRef(0)
  const [grabbing, setGrabbing] = useState(false)

  const pct = (v: number) => ((v - min) / (max - min)) * 100
  const zero = pct(Math.min(max, Math.max(min, neutral)))
  const cur = pct(value)

  const onPointerDown = (e: React.PointerEvent) => {
    if (drag.current) return
    if (e.pointerType !== 'mouse') {
      const r = trackRef.current?.getBoundingClientRect()
      if (r) {
        const thumbX = r.left + (cur / 100) * r.width
        if (Math.abs(e.clientX - thumbX) > GRAB_RADIUS) return // let the panel scroll
      }
    }
    // double tap on the thumb resets, like the label
    const now = Date.now()
    if (now - lastThumbTap.current < 300) {
      lastThumbTap.current = 0
      reset()
      return
    }
    lastThumbTap.current = now
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, v: value, id: e.pointerId }
    setGrabbing(true)
    onStart?.()
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const width = trackRef.current?.clientWidth ?? 200
    const dv = ((e.clientX - d.x) / width) * (max - min)
    const nv = roundTo(Math.min(max, Math.max(min, d.v + dv)), step)
    if (nv !== value) onChange(nv)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    setGrabbing(false)
    onEnd?.()
  }

  const reset = () => {
    onStart?.()
    onChange(neutral)
    onEnd?.()
  }
  const onLabelTap = () => {
    const now = Date.now()
    if (now - lastTap.current < 350) reset()
    lastTap.current = now
  }

  const text = format ? format(value) : value > 0 && min < 0 ? `+${value}` : String(value)
  const lo = Math.min(zero, cur)
  const hi = Math.max(zero, cur)

  return (
    <div className={grabbing ? 'slider grabbing' : 'slider'}>
      <div className="slider-head" onClick={onLabelTap} title="Ketuk dua kali untuk reset">
        <span className={value !== neutral ? 'slider-label active' : 'slider-label'}>{label}</span>
        <span className="slider-value">{text}</span>
      </div>
      <div
        className="slider-hit"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        tabIndex={0}
        onKeyDown={(e) => {
          const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0
          if (!dir) return
          e.preventDefault()
          const mult = e.shiftKey ? 10 : 1
          onStart?.()
          onChange(roundTo(Math.min(max, Math.max(min, value + dir * step * mult * (step < 1 ? 10 : 1))), step))
          onEnd?.()
        }}
      >
        <div className="slider-track" ref={trackRef}>
          <div className="slider-line" style={{ '--at': `${cur}%`, background: track } as React.CSSProperties}>
            {!track && <div className="slider-fill" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />}
          </div>
          <div className="slider-thumb" style={{ left: `${cur}%` }}>
            {grabbing && <span className="slider-bubble">{text}</span>}
          </div>
        </div>
      </div>
    </div>
  )
}
