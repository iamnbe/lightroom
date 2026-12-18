import { useRef, useState } from 'react'
import { GRADE_ZONES, type ColorGrading, type GradeZone, type GradeZoneId } from '../engine/color'
import { Slider } from './Slider'

const ZONE_LABEL: Record<GradeZoneId, string> = {
  shadows: 'Bayangan',
  midtones: 'Midtone',
  highlights: 'Highlight',
  global: 'Global',
}

interface WheelProps {
  zone: GradeZone
  onStart: () => void
  onChange: (z: GradeZone) => void
  onEnd: () => void
}

/** Hue/saturation wheel: angle is hue, distance from center is saturation. Double-tap to reset. */
function ColorWheel({ zone, onStart, onChange, onEnd }: WheelProps) {
  const ref = useRef<HTMLDivElement>(null)
  const active = useRef<number | null>(null)
  const lastTap = useRef(0)
  const pick = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    const sat = Math.min(100, Math.round((Math.hypot(x, y) / 0.5) * 100))
    // 0° = red at the top-right going counter-clockwise like most grading wheels
    const hue = Math.round(((Math.atan2(-y, x) * 180) / Math.PI + 360) % 360)
    onChange({ ...zone, hue, sat })
  }
  const a = (zone.hue * Math.PI) / 180
  const dx = Math.cos(a) * (zone.sat / 100) * 50
  const dy = -Math.sin(a) * (zone.sat / 100) * 50
  return (
    <div
      ref={ref}
      className="wheel"
      onPointerDown={(e) => {
        if (active.current !== null) return
        const now = Date.now()
        if (now - lastTap.current < 300) {
          onStart()
          onChange({ ...zone, sat: 0 })
          onEnd()
          lastTap.current = 0
          return
        }
        lastTap.current = now
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        active.current = e.pointerId
        onStart()
        pick(e)
      }}
      onPointerMove={(e) => active.current === e.pointerId && pick(e)}
      onPointerUp={(e) => {
        if (active.current !== e.pointerId) return
        active.current = null
        onEnd()
      }}
      onPointerCancel={() => {
        active.current = null
        onEnd()
      }}
      role="slider"
      aria-label="Roda warna"
      aria-valuetext={`hue ${zone.hue}, saturasi ${zone.sat}`}
    >
      <div className="wheel-dot" style={{ left: `${50 + dx}%`, top: `${50 + dy}%` }} />
    </div>
  )
}

interface Props {
  grading: ColorGrading
  onStart: () => void
  onChange: (g: ColorGrading) => void
  onEnd: () => void
}

export function ColorGradingPanel({ grading, onStart, onChange, onEnd }: Props) {
  const [zoneId, setZoneId] = useState<GradeZoneId>('shadows')
  const zone = grading[zoneId]
  const setZone = (z: GradeZone) => onChange({ ...grading, [zoneId]: z })
  return (
    <div className="grading">
      <div className="chips">
        {GRADE_ZONES.map((z) => (
          <button key={z} className={z === zoneId ? 'chip on' : 'chip'} onClick={() => setZoneId(z)}>
            {ZONE_LABEL[z]}
            {grading[z].sat || grading[z].lum ? ' •' : ''}
          </button>
        ))}
      </div>
      <div className="wheel-row">
        <ColorWheel zone={zone} onStart={onStart} onChange={setZone} onEnd={onEnd} />
        <div className="wheel-values">
          <div>Hue {zone.hue}°</div>
          <div>Saturasi {zone.sat}</div>
          <div className="hint">Ketuk dua kali roda untuk reset</div>
        </div>
      </div>
      <Slider label="Hue" value={zone.hue} min={0} max={359} step={1} neutral={0} track="linear-gradient(90deg,red,yellow,lime,cyan,blue,magenta,red)" onStart={onStart} onChange={(v) => setZone({ ...zone, hue: v })} onEnd={onEnd} />
      <Slider label="Saturasi" value={zone.sat} min={0} max={100} step={1} onStart={onStart} onChange={(v) => setZone({ ...zone, sat: v })} onEnd={onEnd} />
      <Slider label="Luminans" value={zone.lum} min={-100} max={100} step={1} onStart={onStart} onChange={(v) => setZone({ ...zone, lum: v })} onEnd={onEnd} />
      <Slider label="Pembauran" value={grading.blending} min={0} max={100} step={1} neutral={50} onStart={onStart} onChange={(v) => onChange({ ...grading, blending: v })} onEnd={onEnd} />
      <Slider label="Keseimbangan" value={grading.balance} min={-100} max={100} step={1} onStart={onStart} onChange={(v) => onChange({ ...grading, balance: v })} onEnd={onEnd} />
    </div>
  )
}
