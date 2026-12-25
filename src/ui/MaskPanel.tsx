import { useState } from 'react'
import { layerLabel, LOCAL_SLIDERS, MAX_MASKS, type Mask, type MaskKind, type MaskLayer } from '../engine/masks'
import { Icon } from './Icon'
import type { BrushSettings } from './MaskOverlay'
import { Slider } from './Slider'

/** Where the next selection goes: a mask of its own, or a layer of the selected mask. */
export type PickMode = 'new' | 'add' | 'subtract'

interface Props {
  masks: Mask[]
  selectedId: string | null
  layerId: string | null
  brush: BrushSettings
  showOverlay: boolean
  busy: string | null
  error: string | null
  onSelect: (id: string | null) => void
  onSelectLayer: (id: string) => void
  onRemoveLayer: (m: Mask, layerId: string) => void
  onAdd: (kind: MaskKind, target: PickMode) => void
  /** Let the user tap an object in the photo. */
  onPick: (target: PickMode) => void
  onRemove: (id: string) => void
  onToggleOverlay: () => void
  onBrush: (b: BrushSettings) => void
  onStart: () => void
  onChange: (m: Mask) => void
  onEnd: () => void
  onApply: (m: Mask) => void
}

const TOOLS: { kind: MaskKind | 'object'; label: string; icon: string }[] = [
  { kind: 'subject', label: 'Subjek', icon: 'subject' },
  { kind: 'object', label: 'Objek', icon: 'object' },
  { kind: 'brush', label: 'Kuas', icon: 'brush' },
  { kind: 'linear', label: 'Linear', icon: 'linear' },
  { kind: 'radial', label: 'Radial', icon: 'radial' },
]

const layerIcon = (l: MaskLayer) => (l.picked ? 'object' : l.kind)

export function MaskPanel(props: Props) {
  const { masks, selectedId, brush, busy, error } = props
  const sel = masks.find((m) => m.id === selectedId) ?? null
  const layer = sel?.layers.find((l) => l.id === props.layerId) ?? null
  const full = masks.length >= MAX_MASKS
  /** Which tool list is open. Without a selected mask it is always the one for a new mask. */
  const [open, setOpen] = useState<PickMode | null>(null)
  const target = sel ? open : full ? null : 'new'

  const toggle = (t: PickMode) => setOpen(open === t ? null : t)
  const choose = (kind: MaskKind | 'object') => {
    if (!target) return
    setOpen(null)
    if (kind === 'object') props.onPick(target)
    else props.onAdd(kind, target)
  }
  const setLayer = (m: Mask, l: MaskLayer): Mask => ({ ...m, layers: m.layers.map((x) => (x.id === l.id ? l : x)) })
  const editLayer = (l: MaskLayer) => sel && props.onChange(setLayer(sel, l))
  const applyLayer = (l: MaskLayer) => sel && props.onApply(setLayer(sel, l))

  const tools = target && (
    <div className="add-grid">
      {TOOLS.map((t) => (
        <button key={t.kind} className="add-btn" disabled={!!busy} onClick={() => choose(t.kind)}>
          <Icon name={t.icon} size={22} />
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  )

  return (
    <div className="mask-panel">
      {masks.length > 0 && (
        <div className="chips">
          {masks.map((m, i) => (
            <button
              key={m.id}
              className={m.id === selectedId ? 'chip on' : 'chip'}
              onClick={() => {
                setOpen(null)
                props.onSelect(m.id)
              }}
            >
              Masker {i + 1}
            </button>
          ))}
          {!full && (
            <button
              className={!sel ? 'chip on' : 'chip'}
              onClick={() => {
                setOpen(null)
                props.onSelect(null)
              }}
            >
              + Baru
            </button>
          )}
        </div>
      )}
      {busy && <div className="hint">{busy}</div>}
      {error && <div className="error">{error}</div>}

      {!sel && (
        <>
          <div className="section-label">Buat masker baru</div>
          {tools}
          {full && <div className="hint">Maksimal {MAX_MASKS} masker per foto. Pilih masker untuk menambah lapisan.</div>}
          {!masks.length && (
            <p className="hint">
              <b>Subjek</b> memilih objek utama foto secara otomatis. <b>Objek</b> memilih apa pun yang kamu ketuk. Setelah itu, lapisan lain bisa ditambahkan ke masker yang sama.
            </p>
          )}
        </>
      )}

      {sel && (
        <>
          <ul className="layers">
            {[...sel.layers].reverse().map((l) => {
              const name = layerLabel(sel, l)
              return (
                <li key={l.id} className={['layer', l.id === layer?.id && 'on', l.hidden && 'off'].filter(Boolean).join(' ')}>
                  <button className="layer-name" onClick={() => props.onSelectLayer(l.id)} aria-pressed={l.id === layer?.id}>
                    <Icon name={layerIcon(l)} size={20} />
                    <span>{name}</span>
                  </button>
                  <button
                    className={l.op === 'add' ? 'layer-op' : 'layer-op minus'}
                    onClick={() => applyLayer({ ...l, op: l.op === 'add' ? 'subtract' : 'add' })}
                    aria-label={`${name}: ${l.op === 'add' ? 'menambah, ubah jadi mengurangi' : 'mengurangi, ubah jadi menambah'}`}
                  >
                    <Icon name={l.op === 'add' ? 'plus' : 'minus'} size={16} />
                  </button>
                  <button className="layer-btn" onClick={() => applyLayer({ ...l, hidden: !l.hidden })} aria-label={`${l.hidden ? 'Tampilkan' : 'Sembunyikan'} ${name}`}>
                    <Icon name={l.hidden ? 'eyeOff' : 'eye'} size={19} />
                  </button>
                  <button className="layer-btn" onClick={() => props.onRemoveLayer(sel, l.id)} aria-label={`Hapus ${name}`}>
                    <Icon name="trash" size={19} />
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="row-buttons">
            <button className={open === 'add' ? 'btn on' : 'btn'} disabled={!!busy} onClick={() => toggle('add')}>
              <Icon name="plus" size={18} /> Tambah
            </button>
            <button className={open === 'subtract' ? 'btn on' : 'btn'} disabled={!!busy} onClick={() => toggle('subtract')}>
              <Icon name="minus" size={18} /> Kurangi
            </button>
          </div>
          {tools && (
            <>
              <div className="section-label">{open === 'add' ? 'Tambahkan ke masker ini dengan' : 'Kurangi masker ini dengan'}</div>
              {tools}
            </>
          )}

          {layer?.kind === 'brush' && (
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
          {layer?.kind === 'radial' && layer.radial && (
            <Slider
              label="Kelembutan tepi"
              value={Math.round(layer.radial.feather * 100)}
              min={0}
              max={100}
              step={1}
              neutral={50}
              onStart={props.onStart}
              onChange={(v) => editLayer({ ...layer, radial: { ...layer.radial!, feather: v / 100 } })}
              onEnd={props.onEnd}
            />
          )}
          {layer?.kind === 'linear' && <p className="hint">Geser titik besar (efek penuh) dan titik kecil (efek habis). Titik tengah memindahkan gradien.</p>}

          <div className="row-buttons" style={{ marginTop: 14 }}>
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
    </div>
  )
}
