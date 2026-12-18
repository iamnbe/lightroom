import { useEffect, useState } from 'react'
import { DEFAULT_ADJUSTMENTS, type Adjustments } from '../engine/adjustments'
import type { Preset } from '../engine/presets'
import { deleteUserPreset, listUserPresets, newId, saveUserPreset } from '../store/db'
import { Icon } from './Icon'

interface Props {
  current: Adjustments
  builtIn: Preset[]
  onApply: (p: Preset) => void
}

const same = (a: Adjustments, b: Adjustments) => JSON.stringify(a) === JSON.stringify(b)

export function PresetsPanel({ current, builtIn, onApply }: Props) {
  const [mine, setMine] = useState<Preset[]>([])
  useEffect(() => {
    void listUserPresets().then(setMine)
  }, [])

  const saveCurrent = async () => {
    const name = window.prompt('Nama preset:', `Preset ${mine.length + 1}`)
    if (!name?.trim()) return
    const p: Preset = { id: newId(), name: name.trim(), adjustments: { ...current } }
    await saveUserPreset(p)
    setMine(await listUserPresets())
  }

  const remove = async (p: Preset) => {
    if (!window.confirm(`Hapus preset "${p.name}"?`)) return
    await deleteUserPreset(p.id)
    setMine(await listUserPresets())
  }

  const item = (p: Preset, removable: boolean) => (
    <div key={p.id} className={same(p.adjustments, current) ? 'preset on' : 'preset'}>
      <button className="preset-name" onClick={() => onApply(p)}>
        {p.name}
      </button>
      {removable && (
        <button className="icon-btn small" onClick={() => remove(p)} aria-label={`Hapus ${p.name}`}>
          <Icon name="trash" size={16} />
        </button>
      )}
    </div>
  )

  return (
    <div className="presets">
      <button className="btn wide" onClick={saveCurrent}>
        <Icon name="plus" size={18} /> Simpan pengaturan sekarang sebagai preset
      </button>
      {mine.length > 0 && <div className="section-label">Preset saya</div>}
      {mine.map((p) => item(p, true))}
      <div className="section-label">Bawaan</div>
      {item({ id: 'none', name: 'Asli (tanpa edit)', adjustments: { ...DEFAULT_ADJUSTMENTS } }, false)}
      {builtIn.map((p) => item(p, false))}
    </div>
  )
}

