import { LOCAL_SLIDERS, MAX_MASKS, maskLabel, type Mask, type MaskKind } from '../engine/masks'
import { Icon } from './Icon'
import type { BrushSettings } from './MaskOverlay'
import { Slider } from './Slider'

export type PickMode = 'new' | 'add' | 'subtract'

interface Props {
  masks: Mask[]
  selectedId: string | null
  brush: BrushSettings
  showOverlay: boolean
  busy: string | null
  error: string | null
  onSelect: (id: string | null) => void
  onAdd: (kind: MaskKind) => void
  /** Let the user tap an object: a new mask, or a correction of the selected one. */
  onPick: (mode: PickMode) => void
  onRemove: (id: string) => void
  onToggleOverlay: () => void
  onBrush: (b: BrushSettings) => void
  onStart: () => void
  onChange: (m: Mask) => void
  onEnd: () => void
  onApply: (m: Mask) => void
}

const ADD: { kind: MaskKind | 'object'; label: string; icon: string }[] = [
  { kind: 'subject', label: 'Subjek', icon: 'subject' },
  { kind: 'object', label: 'Objek', icon: 'object' },
  { kind: 'brush', label: 'Kuas', icon: 'brush' },
  { kind: 'linear', label: 'Linear', icon: 'linear' },
  { kind: 'radial', label: 'Radial', icon: 'radial' },
]

export function MaskPanel(props: Props) {
  const { masks, selectedId, brush, busy, error } = props
  const sel = masks.find((m) => m.id === selectedId) ?? null
  const full = masks.length >= MAX_MASKS

  return (
    <div className="mask-panel">
      <div className="section-label">Tambah masker</div>
      <div className="add-grid">
        {ADD.map((a) => (
          <button key={a.kind} className="add-btn" disabled={full || !!busy} onClick={() => (a.kind === 'object' ? props.onPick('new') : props.onAdd(a.kind))}>
            <Icon name={a.icon} size={22} />
            <span>{a.label}</span>
          </button>
        ))}
      </div>
      {busy && <div className="hint">{busy}</div>}
      {error && <div className="error">{error}</div>}
      {full && <div className="hint">Maksimal {MAX_MASKS} masker per foto.</div>}

      {masks.length > 0 && (
        <>
          <div className="section-label">Masker</div>
          <div className="chips">
            {masks.map((m, i) => (
              <button key={m.id} className={m.id === selectedId ? 'chip on' : 'chip'} onClick={() => props.onSelect(m.id === selectedId ? null : m.id)}>
                {i + 1}. {maskLabel(m)}
              </button>
            ))}
          </div>
        </>
      )}

      {sel && (
        <>
          <div className="row-buttons">
            <button className={props.showOverlay ? 'btn on' : 'btn'} onClick={props.onToggleOverlay}>
              <Icon name="eye" size={18} /> Overlay
            </button>
            <button className={sel.invert ? 'btn on' : 'btn'} onClick={() => props.onApply({ ...sel, invert: !sel.invert })}>
              <Icon name="invert" size={18} /> Balik
            </button>
            <button className="btn" onClick={() => props.onRemove(sel.id)}>
              <Icon name="trash" size={18} /> Hapus
            </button>
          </div>

          {sel.kind === 'subject' && (
            <>
              <div className="row-buttons" style={{ marginTop: 8 }}>
                <button className="btn" disabled={!!busy} onClick={() => props.onPick('add')}>
                  <Icon name="plus" size={18} /> Tambah objek
                </button>
                <button className="btn" disabled={!!busy} onClick={() => props.onPick('subtract')}>
                  <Icon name="minus" size={18} /> Kurangi
                </button>
              </div>
              <p className="hint">Ada yang kurang atau kelebihan? Ketuk bagiannya di foto, AI yang merapikan.</p>
            </>
          )}
          {sel.kind === 'brush' && (
            <>
              <div className="chips" style={{ marginTop: 10 }}>
                <button className={!brush.erase ? 'chip on' : 'chip'} onClick={() => props.onBrush({ ...brush, erase: false })}>
                  Lukis
                </button>
                <button className={brush.erase ? 'chip on' : 'chip'} onClick={() => props.onBrush({ ...brush, erase: true })}>
                  Hapus area
                </button>
              </div>
              <Slider label="Ukuran kuas" value={Math.round(brush.size * 100)} min={1} max={40} step={1} neutral={6} format={(v) => `${v}%`} onChange={(v) => props.onBrush({ ...brush, size: v / 100 })} />
              <Slider label="Kelembutan kuas" value={Math.round(brush.feather * 100)} min={0} max={100} step={1} neutral={60} onChange={(v) => props.onBrush({ ...brush, feather: v / 100 })} />
              <p className="hint">Lukis langsung di foto. Pengaturan kuas berlaku untuk goresan berikutnya.</p>
            </>
          )}
          {sel.kind === 'radial' && sel.radial && (
            <Slider
              label="Kelembutan tepi"
              value={Math.round(sel.radial.feather * 100)}
              min={0}
              max={100}
              step={1}
              neutral={50}
              onStart={props.onStart}
              onChange={(v) => props.onChange({ ...sel, radial: { ...sel.radial!, feather: v / 100 } })}
              onEnd={props.onEnd}
            />
          )}
          {sel.kind === 'linear' && <p className="hint">Geser titik besar (efek penuh) dan titik kecil (efek habis). Titik tengah memindahkan gradien.</p>}

          <div className="section-label">Penyesuaian di area masker</div>
          {LOCAL_SLIDERS.map((s) => (
            <Slider
              key={s.key}
              label={s.label}
              value={sel.adjustments[s.key]}
              min={s.min}
              max={s.max}
              step={s.step}
              format={s.key === 'exposure' ? (v) => (v > 0 ? '+' : '') + v.toFixed(2) : undefined}
              onStart={props.onStart}
              onChange={(v) => props.onChange({ ...sel, adjustments: { ...sel.adjustments, [s.key]: v } })}
              onEnd={props.onEnd}
            />
          ))}
        </>
      )}
      {!sel && masks.length > 0 && <p className="hint">Pilih masker di atas untuk mengedit.</p>}
      {!masks.length && <p className="hint"><b>Subjek</b> memilih objek utama foto secara otomatis. <b>Objek</b> memilih apa pun yang kamu ketuk, misalnya pohon, baju, atau mobil.</p>}
    </div>
  )
}
