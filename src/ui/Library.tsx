import { useEffect, useRef, useState } from 'react'
import { defaultEditState } from '../engine/adjustments'
import { ACCEPT_ATTR, prepareImage } from '../engine/formats'
import { decodeBlob, makeThumbnail } from '../engine/image'
import { addPhoto, deletePhoto, listPhotos, newId, type PhotoRecord } from '../store/db'
import { Icon } from './Icon'

function Thumb({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url ? <img src={url} alt={alt} draggable={false} /> : null
}

export function Library({ onOpen }: { onOpen: (id: string) => void }) {
  const [photos, setPhotos] = useState<PhotoRecord[] | null>(null)
  const [importing, setImporting] = useState(0)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const refresh = () => listPhotos().then(setPhotos)
  useEffect(() => {
    void refresh()
  }, [])

  const importFiles = async (files: FileList | File[] | null) => {
    if (!files?.length) return
    setError(null)
    const list = Array.from(files)
    const failed: string[] = []
    setImporting(list.length)
    let firstId: string | null = null
    for (const file of list) {
      try {
        setStatus(null)
        const { blob } = await prepareImage(file, setStatus)
        const img = await decodeBlob(blob)
        const thumb = await makeThumbnail(img, img.naturalWidth, img.naturalHeight)
        const now = Date.now()
        const id = newId()
        await addPhoto(
          {
            id,
            name: file.name || 'Foto',
            width: img.naturalWidth,
            height: img.naturalHeight,
            createdAt: now,
            updatedAt: now,
            edits: defaultEditState(),
            thumb,
          },
          blob,
        )
        firstId ??= id
      } catch (e) {
        console.error(e)
        failed.push(file.name)
      }
      setImporting((n) => n - 1)
    }
    setStatus(null)
    if (failed.length) setError(`Tidak bisa membuka ${failed.join(', ')}. File mungkin rusak atau formatnya belum didukung.`)
    await refresh()
    if (list.length === 1 && firstId) onOpen(firstId)
  }

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const removeSelected = async () => {
    if (!selected.size || !window.confirm(`Hapus ${selected.size} foto? Ini tidak bisa dibatalkan.`)) return
    for (const id of selected) await deletePhoto(id)
    setSelected(new Set())
    setSelecting(false)
    await refresh()
  }

  return (
    <div
      className={dragging ? 'library dragging' : 'library'}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        void importFiles(Array.from(e.dataTransfer.files))
      }}
    >
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" />
          Kilau
        </div>
        <div className="spacer" />
        {selecting ? (
          <>
            <button className="icon-btn" onClick={removeSelected} disabled={!selected.size} aria-label="Hapus">
              <Icon name="trash" />
            </button>
            <button className="text-btn" onClick={() => (setSelecting(false), setSelected(new Set()))}>
              Selesai
            </button>
          </>
        ) : (
          photos?.length ? (
            <button className="text-btn" onClick={() => setSelecting(true)}>
              Pilih
            </button>
          ) : null
        )}
      </header>

      {error && <div className="error banner">{error}</div>}

      {photos && photos.length === 0 && (
        <div className="empty">
          <div className="empty-mark" />
          <h1>Mulai edit foto</h1>
          <p>Impor foto dari galeri atau seret file ke sini. Mendukung JPEG, PNG, HEIC, WebP, AVIF, TIFF, dan RAW kamera (DNG, CR2, CR3, NEF, ARW, RAF, dll.).</p>
          <button className="btn primary" onClick={() => input.current?.click()}>
            <Icon name="plus" size={18} /> Impor foto
          </button>
        </div>
      )}

      <div className="grid">
        {photos?.map((p) => (
          <button
            key={p.id}
            className={selected.has(p.id) ? 'cell selected' : 'cell'}
            onClick={() => (selecting ? toggle(p.id) : onOpen(p.id))}
          >
            <Thumb blob={p.thumb} alt={p.name} />
            {selecting && <span className="cell-check">{selected.has(p.id) && <Icon name="check" size={14} />}</span>}
          </button>
        ))}
      </div>

      {importing > 0 && <div className="toast">{status ?? `Mengimpor ${importing} foto…`}</div>}

      {!!photos?.length && !selecting && (
        <button className="fab" onClick={() => input.current?.click()} aria-label="Impor foto">
          <Icon name="plus" size={26} />
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept={ACCEPT_ATTR}
        multiple
        hidden
        onChange={(e) => {
          void importFiles(e.target.files)
          e.target.value = ''
        }}
      />
    </div>
  )
}
