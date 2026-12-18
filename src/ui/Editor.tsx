import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  SLIDER_GROUPS,
  defaultEditState,
  type AdjustmentKey,
  type Crop,
  type EditState,
  type Geometry,
} from '../engine/adjustments'
import { clampCrop, cropForAspect, fitCropToStraighten, orientedSize, outputSize, type Size } from '../engine/geometry'
import * as H from '../engine/history'
import { decodeBlob, fitImage, makeThumbnail } from '../engine/image'
import { defaultCurves, defaultHsl, type Curves, type HslBands } from '../engine/color'
import { BUILT_IN_PRESETS, type Preset } from '../engine/presets'
import { Renderer } from '../engine/renderer'
import { getOriginal, getPhoto, updatePhoto, type PhotoRecord } from '../store/db'
import { ColorMixer } from './ColorMixer'
import { CropOverlay } from './CropOverlay'
import { CurveEditor } from './CurveEditor'
import { ExportSheet } from './ExportSheet'
import { Histogram } from './Histogram'
import { Icon } from './Icon'
import { PresetsPanel } from './PresetsPanel'
import { Slider } from './Slider'

const PREVIEW_EDGE = 2048

type Tab = 'presets' | 'light' | 'curve' | 'color' | 'effects' | 'crop'
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'presets', label: 'Preset', icon: 'presets' },
  { id: 'light', label: 'Cahaya', icon: 'light' },
  { id: 'curve', label: 'Kurva', icon: 'curve' },
  { id: 'color', label: 'Warna', icon: 'color' },
  { id: 'effects', label: 'Efek', icon: 'effects' },
  { id: 'crop', label: 'Potong', icon: 'crop' },
]

const ASPECTS: { label: string; value: number | null | 'orig' }[] = [
  { label: 'Bebas', value: null },
  { label: 'Asli', value: 'orig' },
  { label: '1:1', value: 1 },
  { label: '4:5', value: 4 / 5 },
  { label: '3:2', value: 3 / 2 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
]

const equalState = (a: EditState, b: EditState) => JSON.stringify(a) === JSON.stringify(b)

export function Editor({ photoId, onClose }: { photoId: string; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<Renderer | null>(null)
  const [photo, setPhoto] = useState<PhotoRecord | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [hist, setHist] = useState<H.History<EditState>>(() => H.createHistory(defaultEditState()))
  const [tab, setTab] = useState<Tab>('light')
  const [comparing, setComparing] = useState(false)
  const [stageSize, setStageSize] = useState<Size>({ w: 1, h: 1 })
  const [srcSize, setSrcSize] = useState<Size>({ w: 1, h: 1 })
  const [histogram, setHistogram] = useState<ReturnType<Renderer['histogram']>>(null)
  const [aspect, setAspect] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)
  const state = hist.present
  const cropMode = tab === 'crop'

  // ---------- load ----------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [rec, blob] = await Promise.all([getPhoto(photoId), getOriginal(photoId)])
        if (!rec || !blob) throw new Error('Foto tidak ditemukan')
        const img = await decodeBlob(blob)
        if (cancelled) return
        const r = new Renderer(canvasRef.current!)
        const fitted = fitImage(img, Math.min(PREVIEW_EDGE, r.maxTextureSize))
        r.setImage(fitted.source, fitted.width, fitted.height)
        rendererRef.current = r
        setSrcSize({ w: fitted.width, h: fitted.height })
        setPhoto(rec)
        setHist(H.createHistory(rec.edits))
        setReady(true)
      } catch (e) {
        if (!cancelled) setError((e as Error).message)
      }
    })()
    return () => {
      cancelled = true
      rendererRef.current?.dispose()
      rendererRef.current = null
    }
  }, [photoId])

  // ---------- layout ----------
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setStageSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const oriented = orientedSize(srcSize, state.geometry.rotate90)
  const frame: Size = cropMode ? oriented : outputSize(srcSize, state.geometry)
  const pad = 16
  const fit = Math.min((stageSize.w - pad * 2) / frame.w, (stageSize.h - pad * 2) / frame.h)
  const cssW = Math.max(1, Math.floor(frame.w * fit))
  const cssH = Math.max(1, Math.floor(frame.h * fit))

  // ---------- render ----------
  const frameReq = useRef(0)
  const histTimer = useRef(0)
  useEffect(() => {
    const r = rendererRef.current
    const c = canvasRef.current
    if (!ready || !r || !c) return
    cancelAnimationFrame(frameReq.current)
    frameReq.current = requestAnimationFrame(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3)
      const pw = Math.min(Math.round(cssW * dpr), frame.w)
      const ph = Math.min(Math.round(cssH * dpr), frame.h)
      if (c.width !== pw || c.height !== ph) {
        c.width = pw
        c.height = ph
      }
      r.render(state, { bypass: comparing, showFullFrame: cropMode })
      clearTimeout(histTimer.current)
      histTimer.current = window.setTimeout(() => {
        const rr = rendererRef.current
        if (rr) setHistogram(rr.histogram(state))
      }, 120)
    })
  }, [ready, state, comparing, cropMode, cssW, cssH, frame.w, frame.h])

  // ---------- autosave ----------
  const saveTimer = useRef(0)
  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
    if (!ready) return
    clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void updatePhoto(photoId, { edits: state }), 600)
  }, [ready, state, photoId])

  const close = useCallback(async () => {
    clearTimeout(saveTimer.current)
    const r = rendererRef.current
    const c = canvasRef.current
    let thumb: Blob | undefined
    if (r && c) {
      // render the final look (cropped, not comparing) and grab a thumbnail
      const out = outputSize(srcSize, latest.current.geometry)
      const s = Math.min(1, 480 / Math.max(out.w, out.h))
      c.width = Math.max(1, Math.round(out.w * s))
      c.height = Math.max(1, Math.round(out.h * s))
      r.render(latest.current)
      thumb = await makeThumbnail(c, c.width, c.height)
    }
    await updatePhoto(photoId, { edits: latest.current, ...(thumb ? { thumb } : {}) })
    onClose()
  }, [onClose, photoId, srcSize])

  // ---------- edit helpers ----------
  const begin = () => {}
  const end = () => setHist((h) => H.endGesture(h, equalState))
  const previewAdj = (key: AdjustmentKey, v: number) =>
    setHist((h) => H.preview(h, { ...h.present, adjustments: { ...h.present.adjustments, [key]: v } }))
  const previewGeom = (g: Partial<Geometry>) =>
    setHist((h) => H.preview(h, { ...h.present, geometry: { ...h.present.geometry, ...g } }))
  const applyGeom = (g: Partial<Geometry>) =>
    setHist((h) => H.apply(h, { ...h.present, geometry: { ...h.present.geometry, ...g } }))
  const previewHsl = (hsl: HslBands) => setHist((h) => H.preview(h, { ...h.present, hsl }))
  const previewCurves = (curves: Curves) => setHist((h) => H.preview(h, { ...h.present, curves }))
  const applyCurves = (curves: Curves) => setHist((h) => H.apply(h, { ...h.present, curves }))

  const undo = () => setHist((h) => H.undo(h))
  const redo = () => setHist((h) => H.redo(h))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      setHist((h) => (e.shiftKey ? H.redo(h) : H.undo(h)))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ---------- crop helpers ----------
  const g = state.geometry
  const rotate = () => {
    const c = g.crop
    // rotating clockwise maps (x, y, w, h) -> (1 - y - h, x, h, w)
    const crop: Crop = { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w }
    applyGeom({ rotate90: ((g.rotate90 + 1) % 4) as Geometry['rotate90'], crop })
    if (aspect) setAspect(1 / aspect)
  }
  const flip = () => applyGeom({ flipH: !g.flipH, crop: { ...g.crop, x: 1 - g.crop.x - g.crop.w } })
  const chooseAspect = (v: number | null | 'orig') => {
    const a = v === 'orig' ? srcSize.w / srcSize.h : v
    const real = v === 'orig' && g.rotate90 % 2 === 1 ? 1 / a! : a
    setAspect(real)
    if (real) applyGeom({ crop: fitCropToStraighten(cropForAspect(real, oriented, g.crop), g.straighten, oriented) })
  }
  const straighten = (deg: number) => {
    const base = hist.gestureBase?.geometry ?? g
    previewGeom({ straighten: deg, crop: fitCropToStraighten(base.crop, deg, oriented) })
  }
  const resetGeometry = () => {
    setAspect(null)
    applyGeom(defaultEditState().geometry)
  }

  const applyPreset = (p: Preset) =>
    setHist((h) =>
      H.apply(h, {
        ...h.present,
        adjustments: { ...p.adjustments },
        hsl: structuredClone(p.hsl ?? defaultHsl()),
        curves: structuredClone(p.curves ?? defaultCurves()),
      }),
    )
  const curveHist =
    histogram && ({ rgb: histogram.l, r: histogram.r, g: histogram.g, b: histogram.b } as const)

  const group = SLIDER_GROUPS.find((x) => x.id === tab)
  const exportName = useMemo(() => (photo?.name ?? 'foto').replace(/\.[^.]+$/, '') + '-kilau', [photo])

  return (
    <div className="editor">
      <header className="topbar">
        <button className="icon-btn" onClick={close} aria-label="Kembali">
          <Icon name="back" />
        </button>
        <div className="topbar-title">{photo?.name ?? ''}</div>
        <button className="icon-btn" onClick={undo} disabled={!hist.past.length} aria-label="Urungkan">
          <Icon name="undo" />
        </button>
        <button className="icon-btn" onClick={redo} disabled={!hist.future.length} aria-label="Ulangi">
          <Icon name="redo" />
        </button>
        <button
          className={comparing ? 'icon-btn on' : 'icon-btn'}
          onPointerDown={() => setComparing(true)}
          onPointerUp={() => setComparing(false)}
          onPointerLeave={() => setComparing(false)}
          onPointerCancel={() => setComparing(false)}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Tahan untuk lihat sebelum"
          title="Tahan untuk lihat foto asli"
        >
          <Icon name="compare" />
        </button>
        <button className="icon-btn accent" onClick={() => setExporting(true)} aria-label="Ekspor" disabled={!ready}>
          <Icon name="export" />
        </button>
      </header>

      <div className="stage" ref={stageRef}>
        {error && <div className="stage-msg">{error}</div>}
        {!ready && !error && <div className="stage-msg">Memuat…</div>}
        <div className="canvas-wrap" style={{ width: cssW, height: cssH, visibility: ready ? 'visible' : 'hidden' }}>
          <canvas ref={canvasRef} style={{ width: cssW, height: cssH }} />
          {cropMode && ready && (
            <CropOverlay
              crop={g.crop}
              oriented={oriented}
              aspect={aspect}
              onStart={begin}
              onChange={(crop) => previewGeom({ crop })}
              onEnd={() => {
                setHist((h) => {
                  const gg = h.present.geometry
                  const fitted = fitCropToStraighten(clampCrop(gg.crop), gg.straighten, oriented)
                  return H.endGesture(H.preview(h, { ...h.present, geometry: { ...gg, crop: fitted } }), equalState)
                })
              }}
            />
          )}
        </div>
        {comparing && <div className="badge">Sebelum</div>}
        {!cropMode && <Histogram data={histogram} />}
      </div>

      <div className="panel">
        <div className="panel-body">
          {tab === 'presets' && <PresetsPanel current={state} onApply={applyPreset} builtIn={BUILT_IN_PRESETS} />}
          {group &&
            group.sliders.map((s) => (
              <Slider
                key={s.key}
                label={s.label}
                value={state.adjustments[s.key]}
                min={s.min}
                max={s.max}
                step={s.step}
                track={s.track}
                format={s.key === 'exposure' ? (v) => (v > 0 ? '+' : '') + v.toFixed(2) : undefined}
                onStart={begin}
                onChange={(v) => previewAdj(s.key, v)}
                onEnd={end}
              />
            ))}
          {tab === 'color' && <ColorMixer hsl={state.hsl} onStart={begin} onChange={previewHsl} onEnd={end} />}
          {tab === 'curve' && (
            <CurveEditor
              curves={state.curves}
              histogram={curveHist ? curveHist.rgb : null}
              onStart={begin}
              onChange={previewCurves}
              onEnd={end}
              onApply={applyCurves}
            />
          )}
          {cropMode && (
            <div className="crop-tools">
              <div className="chips">
                {ASPECTS.map((a) => {
                  const val = a.value === 'orig' ? srcSize.w / srcSize.h : a.value
                  const active =
                    a.value === null ? aspect === null : aspect !== null && val !== null && Math.abs(aspect - val) < 1e-3
                  return (
                    <button key={a.label} className={active ? 'chip on' : 'chip'} onClick={() => chooseAspect(a.value)}>
                      {a.label}
                    </button>
                  )
                })}
              </div>
              <Slider
                label="Luruskan"
                value={g.straighten}
                min={-45}
                max={45}
                step={0.1}
                format={(v) => `${v.toFixed(1)}°`}
                onStart={begin}
                onChange={straighten}
                onEnd={end}
              />
              <div className="row-buttons">
                <button className="btn" onClick={rotate}>
                  <Icon name="rotate" size={18} /> Putar 90°
                </button>
                <button className="btn" onClick={flip}>
                  <Icon name="flip" size={18} /> Balik
                </button>
                <button className="btn" onClick={resetGeometry}>
                  <Icon name="reset" size={18} /> Reset
                </button>
              </div>
            </div>
          )}
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'tab on' : 'tab'} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} size={20} />
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
      </div>

      {exporting && photo && (
        <ExportSheet photoId={photoId} state={state} filename={exportName} onClose={() => setExporting(false)} />
      )}
    </div>
  )
}
