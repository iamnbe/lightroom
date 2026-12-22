import { useEffect, useRef, type RefObject } from 'react'
import art from '../assets/hero.jpg'

const LOOKS = [
  { id: 'dusk', label: 'Senja' },
  { id: 'cold', label: 'Dingin' },
  { id: 'film', label: 'Film' },
  { id: 'mono', label: 'Hitam-putih' },
]

/** First visit: what Kilau does, before there is any photo to show. */
export function Welcome({ heroRef, onPick }: { heroRef: RefObject<HTMLElement | null>; onPick: () => void }) {
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const els = root.current?.querySelectorAll('.reveal')
    if (!els) return
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          e.target.classList.add('in')
          io.unobserve(e.target)
        }
      },
      { threshold: 0.2 },
    )
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])

  return (
    <div className="entering" ref={root}>
      <section className="hero welcome" ref={heroRef}>
        <div className="hero-media">
          <img src={art} alt="" draggable={false} />
          {/* the same picture, unedited, wiped away to show the edit */}
          <div className="wipe">
            <img src={art} alt="" draggable={false} />
          </div>
          <div className="wipe-line" />
        </div>
        <div className="hero-copy">
          <h1>Buat fotomu berkilau.</h1>
          <p>Atur cahaya, warna, dan detail langsung dari iPhone.</p>
          <button className="cta" onClick={onPick}>
            Pilih foto
          </button>
        </div>
      </section>

      <section className="story">
        <div className="reveal">
          <h2>Satu foto, banyak suasana.</h2>
          <p>Mulai dari preset, lalu sesuaikan sampai pas.</p>
        </div>
        <div className="looks reveal">
          {LOOKS.map((l) => (
            <figure key={l.id}>
              <div className="look">
                <img className={l.id} src={art} alt="" draggable={false} />
              </div>
              <figcaption>{l.label}</figcaption>
            </figure>
          ))}
        </div>
        <div className="reveal">
          <h2>Langsung dari kamera.</h2>
          <p>Buka RAW, HEIC, TIFF, JPEG, PNG, WebP, dan AVIF tanpa perlu mengubah formatnya dulu.</p>
        </div>
        <div className="reveal">
          <h2>Fotomu tetap milikmu.</h2>
          <p>Foto dan editan disimpan di perangkat ini. Tanpa akun, dan foto asli tidak pernah diubah.</p>
          <button className="cta blue" onClick={onPick}>
            Pilih foto pertama
          </button>
        </div>
      </section>
    </div>
  )
}
