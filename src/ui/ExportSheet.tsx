import { useState } from 'react'
import type { EditState } from '../engine/adjustments'
import { exportPhoto, saveOrShare, type ExportOptions } from '../engine/image'
import { getMaskRaster, getOriginal } from '../store/db'
import { Slider } from './Slider'

interface Props {
  photoId: string
  state: EditState
  filename: string
  onClose: () => void
}

const SIZES = [
  { label: 'Ukuran asli', value: 0 },
  { label: '2048 px', value: 2048 },
  { label: '1080 px', value: 1080 },
]

export function ExportSheet({ photoId, state, filename, onClose }: Props) {
  const [opts, setOpts] = useState<ExportOptions>({ type: 'image/jpeg', quality: 0.92, maxEdge: 0 })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const original = await getOriginal(photoId)
      if (!original) throw new Error('File asli tidak ditemukan')
      const blob = await exportPhoto(original, state, opts, getMaskRaster)
      const ext = opts.type === 'image/png' ? 'png' : 'jpg'
      const res = await saveOrShare(blob, `${filename}.${ext}`)
      if (res === 'cancelled') setMsg(null)
      else onClose()
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h2>Ekspor foto</h2>
        <div className="section-label">Format</div>
        <div className="chips">
          {(['image/jpeg', 'image/png'] as const).map((t) => (
            <button key={t} className={opts.type === t ? 'chip on' : 'chip'} onClick={() => setOpts({ ...opts, type: t })}>
              {t === 'image/jpeg' ? 'JPEG' : 'PNG'}
            </button>
          ))}
        </div>
        <div className="section-label">Ukuran</div>
        <div className="chips">
          {SIZES.map((s) => (
            <button
              key={s.value}
              className={opts.maxEdge === s.value ? 'chip on' : 'chip'}
              onClick={() => setOpts({ ...opts, maxEdge: s.value })}
            >
              {s.label}
            </button>
          ))}
        </div>
        {opts.type === 'image/jpeg' && (
          <Slider
            label="Kualitas"
            value={Math.round(opts.quality * 100)}
            min={50}
            max={100}
            step={1}
            neutral={92}
            format={(v) => `${v}%`}
            onChange={(v) => setOpts({ ...opts, quality: v / 100 })}
          />
        )}
        {msg && <div className="error">{msg}</div>}
        <div className="row-buttons">
          <button className="btn" onClick={onClose} disabled={busy}>
            Batal
          </button>
          <button className="btn primary" onClick={run} disabled={busy}>
            {busy ? 'Memproses…' : 'Simpan / Bagikan'}
          </button>
        </div>
        <p className="hint">Di iPhone, pilih “Simpan Gambar” di lembar berbagi untuk menyimpan ke app Foto.</p>
      </div>
    </div>
  )
}
