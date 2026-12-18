import { useMemo, useRef, useState } from 'react'
import { CURVE_CHANNELS, curveFunction, type CurveChannel, type CurvePoint, type Curves } from '../engine/color'
import { Icon } from './Icon'

interface Props {
  curves: Curves
  histogram: Uint32Array | null
  onStart: () => void
  onChange: (c: Curves) => void
  onEnd: () => void
  onApply: (c: Curves) => void
}

const CHANNEL_INFO: Record<CurveChannel, { label: string; color: string }> = {
  rgb: { label: 'RGB', color: '#f2f2f2' },
  r: { label: 'Merah', color: '#ff5a4e' },
  g: { label: 'Hijau', color: '#4fd462' },
  b: { label: 'Biru', color: '#4f8cff' },
}

const SIZE = 260
const HIT = 0.08 // grab radius in curve units
const MIN_GAP = 0.02

/** Tone curve editor: tap to add a point, drag to move, select + trash to remove. */
export function CurveEditor({ curves, histogram, onStart, onChange, onEnd, onApply }: Props) {
  const [channel, setChannel] = useState<CurveChannel>('rgb')
  const [selected, setSelected] = useState<number | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{ index: number; id: number } | null>(null)
  const points = curves[channel]
  const color = CHANNEL_INFO[channel].color

  const path = useMemo(() => {
    const f = curveFunction(points)
    let d = ''
    for (let i = 0; i <= 64; i++) {
      const x = i / 64
      d += `${i ? 'L' : 'M'}${(x * SIZE).toFixed(1)} ${((1 - f(x)) * SIZE).toFixed(1)}`
    }
    return d
  }, [points])

  const histPath = useMemo(() => {
    if (!histogram) return ''
    let max = 1
    for (let i = 1; i < histogram.length - 1; i++) max = Math.max(max, histogram[i])
    let d = `M0 ${SIZE}`
    histogram.forEach((v, i) => {
      d += ` L${((i / (histogram.length - 1)) * SIZE).toFixed(1)} ${(SIZE - Math.min(1, Math.sqrt(v / max)) * SIZE * 0.9).toFixed(1)}`
    })
    return d + ` L${SIZE} ${SIZE} Z`
  }, [histogram])

  const toCurve = (e: React.PointerEvent): CurvePoint => {
    const r = svg.current!.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height)),
    }
  }

  const setPoints = (pts: CurvePoint[]) => onChange({ ...curves, [channel]: pts })

  const onDown = (e: React.PointerEvent) => {
    if (drag.current) return
    const p = toCurve(e)
    let index = -1
    let best = HIT
    points.forEach((q, i) => {
      const dist = Math.hypot(q.x - p.x, q.y - p.y)
      if (dist < best) {
        best = dist
        index = i
      }
    })
    onStart()
    if (index < 0) {
      // add a new point on the current curve under the finger
      const y = curveFunction(points)(p.x)
      const pts = [...points, { x: p.x, y }].sort((a, b) => a.x - b.x)
      index = pts.findIndex((q) => q.x === p.x)
      if (pts.some((q, i) => i !== index && Math.abs(q.x - p.x) < MIN_GAP)) {
        onEnd()
        return
      }
      setPoints(pts)
    }
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    drag.current = { index, id: e.pointerId }
    setSelected(index)
  }

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const p = toCurve(e)
    const pts = points.map((q) => ({ ...q }))
    const i = d.index
    const last = pts.length - 1
    // end points keep their x; inner points stay between neighbors
    const x = i === 0 ? pts[0].x : i === last ? pts[last].x : Math.min(pts[i + 1].x - MIN_GAP, Math.max(pts[i - 1].x + MIN_GAP, p.x))
    pts[i] = { x, y: p.y }
    setPoints(pts)
  }

  const onUp = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    onEnd()
  }

  const canDelete = selected !== null && selected > 0 && selected < points.length - 1
  const removeSelected = () => {
    if (!canDelete) return
    onApply({ ...curves, [channel]: points.filter((_, i) => i !== selected) })
    setSelected(null)
  }
  const resetChannel = () => {
    onApply({ ...curves, [channel]: [{ x: 0, y: 0 }, { x: 1, y: 1 }] })
    setSelected(null)
  }

  return (
    <div className="curve-editor">
      <div className="chips">
        {CURVE_CHANNELS.map((ch) => (
          <button
            key={ch}
            className={channel === ch ? 'chip on' : 'chip'}
            onClick={() => (setChannel(ch), setSelected(null))}
          >
            <span className="dot" style={{ background: CHANNEL_INFO[ch].color }} />
            {CHANNEL_INFO[ch].label}
          </button>
        ))}
      </div>
      <div className="curve-row">
        <svg
          ref={svg}
          className="curve-svg"
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          role="img"
          aria-label="Kurva tone"
        >
          {histPath && <path d={histPath} fill="rgba(255,255,255,0.08)" />}
          {[1, 2, 3].map((i) => (
            <g key={i} stroke="rgba(255,255,255,0.12)">
              <line x1={(i * SIZE) / 4} y1={0} x2={(i * SIZE) / 4} y2={SIZE} />
              <line x1={0} y1={(i * SIZE) / 4} x2={SIZE} y2={(i * SIZE) / 4} />
            </g>
          ))}
          <line x1={0} y1={SIZE} x2={SIZE} y2={0} stroke="rgba(255,255,255,0.15)" strokeDasharray="4 4" />
          <path d={path} fill="none" stroke={color} strokeWidth={2} />
          {points.map((q, i) => (
            <circle
              key={i}
              cx={q.x * SIZE}
              cy={(1 - q.y) * SIZE}
              r={i === selected ? 8 : 6}
              fill={i === selected ? color : '#17191c'}
              stroke={color}
              strokeWidth={2}
            />
          ))}
        </svg>
      </div>
      <div className="row-buttons">
        <button className="btn" onClick={removeSelected} disabled={!canDelete}>
          <Icon name="trash" size={18} /> Hapus titik
        </button>
        <button className="btn" onClick={resetChannel}>
          <Icon name="reset" size={18} /> Reset {CHANNEL_INFO[channel].label}
        </button>
      </div>
      <p className="hint">Ketuk kurva untuk menambah titik, lalu geser. Pilih titik dan ketuk Hapus untuk membuangnya.</p>
    </div>
  )
}
