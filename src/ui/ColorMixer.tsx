import { useState } from 'react'
import { BAND_INFO, COLOR_BANDS, type ColorBand, type HslBands, type HslValue } from '../engine/color'
import { Slider } from './Slider'

interface Props {
  hsl: HslBands
  onStart: () => void
  onChange: (h: HslBands) => void
  onEnd: () => void
}

const hueTrack = (band: ColorBand) => {
  const i = COLOR_BANDS.indexOf(band)
  const prev = BAND_INFO[COLOR_BANDS[(i + 7) % 8]].swatch
  const next = BAND_INFO[COLOR_BANDS[(i + 1) % 8]].swatch
  return `linear-gradient(90deg,${prev},${BAND_INFO[band].swatch},${next})`
}

export function ColorMixer({ hsl, onStart, onChange, onEnd }: Props) {
  const [band, setBand] = useState<ColorBand>('red')
  const v = hsl[band]
  const sw = BAND_INFO[band].swatch
  const set = (k: keyof HslValue) => (n: number) => onChange({ ...hsl, [band]: { ...hsl[band], [k]: n } })

  return (
    <div className="mixer">
      <div className="section-label">Pencampur warna</div>
      <div className="bands">
        {COLOR_BANDS.map((b) => {
          const changed = hsl[b].hue || hsl[b].sat || hsl[b].lum
          return (
            <button
              key={b}
              className={b === band ? 'band on' : 'band'}
              style={{ background: BAND_INFO[b].swatch }}
              onClick={() => setBand(b)}
              aria-label={BAND_INFO[b].label}
              title={BAND_INFO[b].label}
            >
              {changed ? <span className="band-mark" /> : null}
            </button>
          )
        })}
      </div>
      <Slider label={`Hue ${BAND_INFO[band].label}`} value={v.hue} min={-100} max={100} step={1} track={hueTrack(band)} onStart={onStart} onChange={set('hue')} onEnd={onEnd} />
      <Slider
        label="Saturasi"
        value={v.sat}
        min={-100}
        max={100}
        step={1}
        track={`linear-gradient(90deg,#8a8a8a,${sw})`}
        onStart={onStart}
        onChange={set('sat')}
        onEnd={onEnd}
      />
      <Slider
        label="Luminans"
        value={v.lum}
        min={-100}
        max={100}
        step={1}
        track={`linear-gradient(90deg,#000,${sw},#fff)`}
        onStart={onStart}
        onChange={set('lum')}
        onEnd={onEnd}
      />
    </div>
  )
}
