import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { defaultEditState } from '../engine/adjustments'
import { ACCEPT_ATTR, prepareImage } from '../engine/formats'
import { COVER_EDGE, decodeBlob, makeThumbnail } from '../engine/image'
import { addPhoto, deletePhoto, newId, type PhotoRecord } from '../store/db'
import { Icon } from './Icon'
import { relativeTime } from './time'
import { PHOTO_TRANSITION } from './viewTransition'
import { Welcome } from './Welcome'
import './home.css'

export type OpenSource = 'hero' | 'grid'

interface Props {
  /** Most recently opened first; null while loading. */
  photos: PhotoRecord[] | null
  refresh: () => Promise<void>
  shared: { id: string; from: OpenSource } | null
  scrollTopRef: RefObject<number>
  onOpen: (id: string, from: OpenSource) => void
}

function Thumb({ blob, alt, shared }: { blob: Blob; alt: string; shared: boolean }) {
  const [url, setUrl] = useState<string>()
  useLayoutEffect(() => {
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return (
    <img
      src={url}
      alt={alt}
      draggable={false}
      data-shared-photo={shared || undefined}
      style={shared ? { viewTransitionName: PHOTO_TRANSITION } : undefined}
    />
  )
}

export function Library({ photos, refresh, shared, scrollTopRef, onOpen }: Props) {
  const [importing, setImporting] = useState(0)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const hero = useRef<HTMLElement>(null)

  const latest = photos?.[0]
  // grid order stays put while editing, so a photo is always found where it was left
  const ordered = useMemo(() => [...(photos ?? [])].sort((a, b) => b.createdAt - a.createdAt), [photos])

  // ---------- scroll: parallax on the cover, glass on the bar ----------
  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    scrollTopRef.current = el.scrollTop
    const h = hero.current?.offsetHeight ?? 0
    setScrolled(h > 0 && el.scrollTop > h - 110)
    hero.current?.style.setProperty('--scroll', String(Math.min(1, Math.max(0, el.scrollTop / (h || 1)))))
  }
  useLayoutEffect(() => {
    if (!photos || !scroller.current) return
    scroller.current.scrollTop = scrollTopRef.current
  }, [photos, scrollTopRef])

  // ---------- import ----------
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
        const cover = await makeThumbnail(img, img.naturalWidth, img.naturalHeight, COVER_EDGE)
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
            cover,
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
    // the welcome page may have been scrolled; the library starts at its cover
    if (!latest) scrollTopRef.current = 0
    await refresh()
    if (list.length === 1 && firstId) onOpen(firstId, 'hero')
  }
  const pick = () => input.current?.click()

  // ---------- selection ----------
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const stopSelecting = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const removeSelected = async () => {
    if (!selected.size || !window.confirm(`Hapus ${selected.size} foto? Ini tidak bisa dibatalkan.`)) return
    for (const id of selected) await deletePhoto(id)
    stopSelecting()
    await refresh()
  }

  // leave the page still when coming back from the editor; animate only a fresh visit
  const [entering] = useState(!shared)
  useEffect(() => {
    if (!error) return
    const t = window.setTimeout(() => setError(null), 8000)
    return () => clearTimeout(t)
  }, [error])

  return (
    <div
      className={dragging ? 'home dragging' : 'home'}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        void importFiles(Array.from(e.dataTransfer.files))
      }}
    >
      <header className={scrolled ? 'home-bar solid' : 'home-bar'}>
        <span className="wordmark">Kilau</span>
      </header>

      <div className="home-scroll" ref={scroller} onScroll={onScroll}>
        {photos && !latest && <Welcome heroRef={hero} onPick={pick} />}

        {latest && (
          <div className={entering ? 'entering' : undefined}>
            <section className="hero" ref={hero}>
              <div className="hero-media">
                <Thumb blob={latest.cover ?? latest.thumb} alt="" shared={shared?.from === 'hero' && shared.id === latest.id} />
              </div>
              <div className="hero-copy">
                <h1>Lanjutkan editanmu.</h1>
                <p>Terakhir dibuka {relativeTime(latest.updatedAt)}</p>
                <button className="cta" onClick={() => onOpen(latest.id, 'hero')} disabled={selecting}>
                  Buka foto
                </button>
              </div>
            </section>

            <section className="shelf">
              <div className="shelf-head">
                <h2>
                  Semua foto <span>{ordered.length}</span>
                </h2>
                <button className="text-btn" onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
                  {selecting ? 'Selesai' : 'Pilih'}
                </button>
              </div>
              <div className="grid">
                {ordered.map((p, i) => (
                  <button
                    key={p.id}
                    className={selected.has(p.id) ? 'cell selected' : 'cell'}
                    style={{ animationDelay: `${Math.min(i, 11) * 35 + 250}ms` }}
                    aria-pressed={selecting ? selected.has(p.id) : undefined}
                    onClick={() => (selecting ? toggle(p.id) : onOpen(p.id, 'grid'))}
                  >
                    <Thumb blob={p.thumb} alt={p.name} shared={shared?.from === 'grid' && shared.id === p.id} />
                    {selecting && <span className="cell-check">{selected.has(p.id) && <Icon name="check" size={14} />}</span>}
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>

      {error && (
        <div className="toast error" role="alert">
          {error}
        </div>
      )}
      {importing > 0 && (
        <div className="toast" role="status">
          {status ?? `Mengimpor ${importing} foto…`}
        </div>
      )}

      {latest && !selecting && (
        <button className="fab" onClick={pick} aria-label="Impor foto">
          <Icon name="plus" size={26} />
        </button>
      )}
      {selecting && (
        <div className="select-bar">
          <span>{selected.size ? `${selected.size} foto dipilih` : 'Ketuk foto untuk memilih'}</span>
          <button onClick={() => void removeSelected()} disabled={!selected.size}>
            <Icon name="trash" size={20} /> Hapus
          </button>
        </div>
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
