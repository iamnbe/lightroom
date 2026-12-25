import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  DEFAULT_ADJUSTMENTS,
  SLIDER_GROUPS,
  defaultEditState,
  type AdjustmentKey,
  type Crop,
  type EditState,
  type Geometry,
  type SliderSpec,
} from '../engine/adjustments'
import { clampCrop, cropForAspect, fitCropToStraighten, orientedSize, outputSize, outputToSource, type Size } from '../engine/geometry'
import * as H from '../engine/history'
import { COVER_EDGE, decodeBlob, fitImage, makeThumbnail } from '../engine/image'
import { defaultCurves, defaultGrading, defaultHsl, type ColorGrading, type Curves, type HslBands } from '../engine/color'
import { BUILT_IN_PRESETS, type Preset } from '../engine/presets'
import { Renderer } from '../engine/renderer'
import { getOriginal, getPhoto, updatePhoto, type PhotoRecord } from '../store/db'
import { ColorMixer } from './ColorMixer'
import { ColorGradingPanel } from './ColorGradingPanel'
import { CropOverlay } from './CropOverlay'
import { CurveEditor } from './CurveEditor'
import { MaskOverlay, type BrushSettings } from './MaskOverlay'
import { MaskPanel, type PickMode } from './MaskPanel'
import { HealOverlay } from './HealOverlay'
import { healStroke } from '../engine/heal'
import { DEFAULT_LENS, LENS_SLIDERS, PERSPECTIVE_SLIDERS, type LensKey } from '../engine/lens'
import { newLayer, newMask, type LayerOp, type Mask, type MaskKind, type MaskLayer } from '../engine/masks'
import { detectCut, detectObject, detectSubject, isSelected } from '../engine/subject'
import { getMaskRaster, newId, saveMaskRaster } from '../store/db'
import { ExportSheet } from './ExportSheet'
import { Histogram } from './Histogram'
import { Icon } from './Icon'
import { PresetsPanel } from './PresetsPanel'
import { Slider } from './Slider'
import { useZoom } from './useZoom'
import { Toggle } from './Toggle'
import { modeEdited, modeOf, resetTab, tabEdited, isAdjustTab, type AdjustTab, type EditTab, type Mode } from '../engine/tabs'
import { PHOTO_TRANSITION, transitionSettled } from './viewTransition'
import { FocusOverlay } from './FocusOverlay'
import { BOKEH_SHAPES, bokehIcon } from '../engine/lensblur'
import { GLOW_STYLES, glowStyle, hasTrail } from '../engine/glow'
import { WB_PRESETS, autoTone, autoWhiteBalance, neutralizeColor, sampleAt, samplePixels } from '../engine/auto'

const PREVIEW_EDGE = 2048

type Tab = EditTab
const TABS: { id: AdjustTab; label: string; icon: string }[] = [
  { id: 'light', label: 'Cahaya', icon: 'light' },
  { id: 'color', label: 'Warna', icon: 'color' },
  { id: 'curve', label: 'Kurva', icon: 'curve' },
  { id: 'blur', label: 'Blur', icon: 'blur' },
  { id: 'effects', label: 'Efek', icon: 'effects' },
  { id: 'detail', label: 'Detail', icon: 'detail' },
]

const MODES: { id: Mode; label: string; icon: string }[] = [
  { id: 'presets', label: 'Preset', icon: 'presets' },
  { id: 'crop', label: 'Potong', icon: 'crop' },
  { id: 'adjust', label: 'Sesuaikan', icon: 'adjust' },
  { id: 'masks', label: 'Masker', icon: 'mask' },
  { id: 'heal', label: 'Hapus objek', icon: 'heal' },
]

const TAB_TITLE: Record<Tab, string> = {
  presets: 'Preset',
  light: 'Cahaya',
  curve: 'Kurva tone',
  color: 'Warna',
  effects: 'Efek',
  detail: 'Detail',
  blur: 'Blur lensa',
  masks: 'Masker',
  heal: 'Hapus objek',
  crop: 'Potong & geometri',
}

const ASPECTS: { label: string; value: number | null | 'orig' }[] = [
  { label: 'Bebas', value: null },
  { label: 'Asli', value: 'orig' },
  { label: '1:1', value: 1 },
  { label: '4:5', value: 4 / 5 },
  { label: '3:2', value: 3 / 2 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
]

/** Wide windows keep the options docked beside the photo. Same query as in index.css. */
const DOCKED = '(min-width: 900px) and (min-aspect-ratio: 1/1)'
const subscribeDocked = (cb: () => void) => {
  const m = window.matchMedia(DOCKED)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}
/** The control under the finger, which stays visible while everything else fades. */
const LIVE_CONTROL = '.slider, .wheel, .curve-svg'
const TAP_DELAY_MS = 300

const SLIDER_FORMAT: Partial<Record<AdjustmentKey, (v: number) => string>> = {
  exposure: (v) => (v > 0 ? '+' : '') + v.toFixed(2),
  glowDirection: (v) => `${v}°`,
}
/** Halation's warmth runs from amber to red instead of cool to warm. */
const HALATION_TRACK = 'linear-gradient(90deg,#e0a93a,#e0703a,#d93a2b)'

const equalState = (a: EditState, b: EditState) => JSON.stringify(a) === JSON.stringify(b)

interface Props {
  photoId: string
  /** Library record, shown right away while the original is being decoded. */
  preview?: PhotoRecord
  onClose: () => void
}

export function Editor({ photoId, preview, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<Renderer | null>(null)
  const [photo, setPhoto] = useState<PhotoRecord | null>(preview ?? null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [hist, setHist] = useState<H.History<EditState>>(() => H.createHistory(preview?.edits ?? defaultEditState()))
  const [tab, setTab] = useState<Tab>('light')
  const [adjustTab, setAdjustTab] = useState<AdjustTab>('light')
  const [comparing, setComparing] = useState(false)
  const docked = useSyncExternalStore(subscribeDocked, () => window.matchMedia(DOCKED).matches)
  /** On phones the options float over the photo, and only after a tool is tapped. */
  const [optionsOpen, setOptionsOpen] = useState(false)
  /** A value is being changed right now: get everything out of the way of the photo. */
  const [adjusting, setAdjusting] = useState(false)
  const [bare, setBare] = useState(false)
  /** The blur circle stays on the photo with the options closed, until another tool is picked. */
  const [focusShown, setFocusShown] = useState(false)
  const topRef = useRef<HTMLElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const optionsRef = useRef<HTMLDivElement>(null)
  const [bars, setBars] = useState({ top: 0, nav: 0, restNav: 0, options: 0 })
  const [stageSize, setStageSize] = useState<Size>({ w: 1, h: 1 })
  const [srcSize, setSrcSize] = useState<Size>({ w: preview?.width ?? 1, h: preview?.height ?? 1 })
  const [histogram, setHistogram] = useState<ReturnType<Renderer['histogram']>>(null)
  const [aspect, setAspect] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)
  const [maskId, setMaskId] = useState<string | null>(null)
  const [layerId, setLayerId] = useState<string | null>(null)
  const [brush, setBrush] = useState<BrushSettings>({ size: 0.06, feather: 0.6, erase: false })
  const [showOverlay, setShowOverlay] = useState(true)
  const [maskBusy, setMaskBusy] = useState<string | null>(null)
  const [maskError, setMaskError] = useState<string | null>(null)
  /** Waiting for a tap on the photo that tells the AI which object to select. */
  const [aiPick, setAiPick] = useState<PickMode | null>(null)
  const [rasterTick, setRasterTick] = useState(0)
  const [geoView, setGeoView] = useState<'crop' | 'perspective' | 'lens'>('crop')
  const [colorView, setColorView] = useState<'basic' | 'mixer' | 'grading'>('basic')
  const [effectsView, setEffectsView] = useState<'effects' | 'glow'>('effects')
  const [blurBusy, setBlurBusy] = useState<string | null>(null)
  const [healSize, setHealSize] = useState(0.05)
  const [healBusy, setHealBusy] = useState(false)
  const [healError, setHealError] = useState<string | null>(null)
  const previewSource = useRef<HTMLCanvasElement | HTMLImageElement | null>(null)
  const analysis = useRef<ImageData | null>(null)
  const [picking, setPicking] = useState(false)
  const [lastAutoWb, setLastAutoWb] = useState<string | null>(null)
  const state = hist.present
  const cropMode = tab === 'crop'
  const showOptions = docked || (optionsOpen && !picking && !aiPick)

  // ---------- load ----------
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [rec, blob] = await Promise.all([getPhoto(photoId), getOriginal(photoId)])
        if (!rec || !blob) throw new Error('Foto tidak ditemukan')
        const img = await decodeBlob(blob)
        await transitionSettled()
        if (cancelled) return
        const r = new Renderer(canvasRef.current!)
        const fitted = fitImage(img, Math.min(PREVIEW_EDGE, r.maxTextureSize))
        r.setImage(fitted.source, fitted.width, fitted.height)
        previewSource.current = fitted.source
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

  // ---------- instant preview ----------
  const previewBlob = preview?.cover ?? preview?.thumb
  const [previewUrl, setPreviewUrl] = useState<string>()
  useLayoutEffect(() => {
    if (!previewBlob) return
    const u = URL.createObjectURL(previewBlob)
    setPreviewUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [previewBlob])

  // ---------- layout ----------
  useLayoutEffect(() => {
    const measure = () => {
      const nav = navRef.current?.offsetHeight ?? 0
      setBars((b) => ({
        top: topRef.current?.offsetHeight ?? 0,
        nav,
        // some tools have one row less; the photo should not move because of that
        restNav: Math.max(b.restNav, nav),
        options: optionsRef.current?.offsetHeight ?? 0,
      }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    for (const r of [topRef, navRef, optionsRef]) if (r.current) ro.observe(r.current)
    return () => ro.disconnect()
  }, [showOptions])

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => setStageSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const oriented = orientedSize(srcSize, state.geometry.rotate90)
  const frame: Size = cropMode ? oriented : outputSize(srcSize, state.geometry)
  // On a phone the photo gets the whole screen and the controls float over it.
  // Cropping is the exception: every corner handle has to stay reachable.
  const clear =
    docked ? { top: 0, bottom: 0 } : cropMode ? { top: bars.top, bottom: bars.nav + (showOptions ? bars.options : 0) } : { top: 0, bottom: 0 }
  const pad = cropMode ? 20 : docked ? 24 : 0
  const fit = Math.max(
    0.001,
    Math.min((stageSize.w - pad * 2) / frame.w, (stageSize.h - clear.top - clear.bottom - pad * 2) / frame.h),
  )
  const cssW = Math.max(1, Math.floor(frame.w * fit))
  const cssH = Math.max(1, Math.floor(frame.h * fit))
  // shorter photos sit in the space between the bars, and move up to stay clear of open options; taller ones slide under
  const restBottom = stageSize.h - bars.restNav
  const restTop = cropMode
    ? clear.top + (stageSize.h - clear.top - clear.bottom - cssH) / 2
    : Math.max(0, Math.min((bars.top + restBottom - cssH) / 2, restBottom - (showOptions ? bars.options : 0) - cssH))
  const offsetY = docked ? 0 : Math.round(restTop - (stageSize.h - cssH) / 2)

  // ---------- zoom ----------
  const zoom = useZoom(stageRef, {
    content: { w: cssW, h: cssH },
    stage: stageSize,
    offsetY,
    canPan: (t) =>
      t === canvasRef.current || t === stageRef.current || (!!(t as Element | null)?.closest?.('.focus-overlay') && !(t as Element).closest('[data-grab]')),
  })
  const resetZoom = zoom.reset
  useEffect(() => {
    if (cropMode) resetZoom()
  }, [cropMode, resetZoom])
  const renderZoom = cropMode ? 1 : zoom.settled

  // press and hold on the photo itself to see the original
  const holdTimer = useRef(0)
  const holdStart = useRef<{ x: number; y: number; n: number } | null>(null)
  const lastDown = useRef(0)
  const doubleTap = useRef(false)
  const stopHold = () => {
    clearTimeout(holdTimer.current)
    holdStart.current = null
  }
  // a single tap on the photo closes the options, or hides the bars when nothing is open
  const tapTimer = useRef(0)
  useEffect(() => () => clearTimeout(tapTimer.current), [])
  const tapPhoto = () => {
    if (docked) return
    tapTimer.current = window.setTimeout(() => {
      if (optionsOpen) setOptionsOpen(false)
      else setBare((v) => !v)
    }, TAP_DELAY_MS)
  }
  const stageHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      zoom.handlers.onPointerDown(e)
      clearTimeout(tapTimer.current)
      doubleTap.current = e.timeStamp - lastDown.current < TAP_DELAY_MS
      lastDown.current = e.timeStamp
      const n = (holdStart.current?.n ?? 0) + 1
      if (n > 1 || e.target !== canvasRef.current) return stopHold()
      holdStart.current = { x: e.clientX, y: e.clientY, n }
      holdTimer.current = window.setTimeout(() => setComparing(true), 380)
    },
    onPointerMove: (e: React.PointerEvent) => {
      zoom.handlers.onPointerMove(e)
      const h = holdStart.current
      if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) stopHold()
    },
    onPointerUp: (e: React.PointerEvent) => {
      zoom.handlers.onPointerUp(e)
      if (holdStart.current && !comparing && !doubleTap.current) tapPhoto()
      stopHold()
      setComparing(false)
    },
    onPointerCancel: (e: React.PointerEvent) => {
      zoom.handlers.onPointerCancel(e)
      stopHold()
      setComparing(false)
    },
  }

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
      const pw = Math.min(Math.round(cssW * dpr * renderZoom), frame.w)
      const ph = Math.min(Math.round(cssH * dpr * renderZoom), frame.h)
      if (c.width !== pw || c.height !== ph) {
        c.width = pw
        c.height = ph
      }
      const sel = tab === 'masks' && showOverlay && !comparing ? state.masks.findIndex((m) => m.id === maskId) : -1
      r.showMask = sel
      r.render(state, { bypass: comparing, showFullFrame: cropMode })
      clearTimeout(histTimer.current)
      histTimer.current = window.setTimeout(() => {
        const rr = rendererRef.current
        if (rr) setHistogram(rr.histogram(state))
      }, 120)
    })
  }, [ready, state, comparing, cropMode, cssW, cssH, frame.w, frame.h, tab, showOverlay, maskId, rasterTick, renderZoom])

  // ---------- subject rasters ----------
  useEffect(() => {
    const r = rendererRef.current
    if (!ready || !r) return
    const keys = [...state.masks.flatMap((m) => m.layers.map((l) => l.subjectKey)), state.lensBlur.subjectKey]
    const missing = keys.filter((k): k is string => !!k && !r.hasSubjectRaster(k))
    if (!missing.length) return
    let cancelled = false
    void (async () => {
      for (const key of missing) {
        const blob = await getMaskRaster(key)
        if (!blob || cancelled) continue
        const img = await decodeBlob(blob)
        if (cancelled) return
        r.setSubjectRaster(key, img)
      }
      if (!cancelled) setRasterTick((t) => t + 1)
    })()
    return () => {
      cancelled = true
    }
  }, [ready, state.masks, state.lensBlur.subjectKey])

  // ---------- healing patches ----------
  useEffect(() => {
    const r = rendererRef.current
    if (!ready || !r) return
    const missing = state.heals.filter((h) => !r.hasHealPatch(h.key))
    if (!missing.length) return
    let cancelled = false
    void (async () => {
      for (const h of missing) {
        const blob = await getMaskRaster(h.key)
        if (!blob || cancelled) continue
        const img = await decodeBlob(blob)
        if (cancelled) return
        r.setHealPatch(h.key, img)
      }
      if (!cancelled) setRasterTick((t) => t + 1)
    })()
    return () => {
      cancelled = true
    }
  }, [ready, state.heals])

  const heal = async (points: number[]) => {
    const r = rendererRef.current
    const source = r?.composedSource()
    if (!r || !source) return
    setHealBusy(true)
    setHealError(null)
    try {
      const id = newId()
      const key = `${photoId}:heal:${id}`
      const { patch, canvas } = await healStroke(source, srcSize, { points, size: healSize, feather: 0, erase: false }, id, key)
      const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Gagal menyimpan'))), 'image/png'))
      await saveMaskRaster(key, blob)
      r.setHealPatch(key, canvas)
      setHist((h) => H.apply(h, { ...h.present, heals: [...h.present.heals, patch] }))
    } catch (e) {
      setHealError((e as Error).message)
    } finally {
      setHealBusy(false)
    }
  }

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
    let cover: Blob | undefined
    resetZoom()
    // leave crop view so the photo shrinks back with its final framing
    setTab((t) => (t === 'crop' ? 'light' : t))
    if (r && c) {
      // render the final look (cropped, not comparing) and grab a thumbnail
      const out = outputSize(srcSize, latest.current.geometry)
      const s = Math.min(1, COVER_EDGE / Math.max(out.w, out.h))
      c.width = Math.max(1, Math.round(out.w * s))
      c.height = Math.max(1, Math.round(out.h * s))
      r.showMask = -1
      r.render(latest.current)
      // draw both before awaiting: the WebGL buffer is only valid in this task
      ;[thumb, cover] = await Promise.all([
        makeThumbnail(c, c.width, c.height),
        makeThumbnail(c, c.width, c.height, COVER_EDGE),
      ])
    }
    await updatePhoto(photoId, { edits: latest.current, ...(thumb ? { thumb, cover } : {}) })
    onClose()
  }, [onClose, photoId, srcSize, resetZoom])

  // ---------- edit helpers ----------
  const pressed = useRef<Element | null>(null)
  const begin = () => {
    pressed.current?.setAttribute('data-live', '')
    setAdjusting(true)
  }
  const stopAdjusting = () => {
    pressed.current?.removeAttribute('data-live')
    pressed.current = null
    setAdjusting(false)
  }
  const end = () => {
    stopAdjusting()
    setHist((h) => H.endGesture(h, equalState))
  }
  const previewAdj = (key: AdjustmentKey, v: number) =>
    setHist((h) => H.preview(h, { ...h.present, adjustments: { ...h.present.adjustments, [key]: v } }))
  const applyAdj = (patch: Partial<typeof state.adjustments>) =>
    setHist((h) => H.apply(h, { ...h.present, adjustments: { ...h.present.adjustments, ...patch } }))
  const pixels = () => {
    if (!analysis.current && previewSource.current) analysis.current = samplePixels(previewSource.current)
    return analysis.current
  }
  const runAuto = () => {
    const px = pixels()
    if (px) applyAdj(autoTone(px))
  }
  const setWbPreset = (id: string) => {
    if (id === 'auto') {
      const px = pixels()
      if (!px) return
      const wb = autoWhiteBalance(px)
      setLastAutoWb(`${wb.temperature},${wb.tint}`)
      applyAdj(wb)
      return
    }
    const p = WB_PRESETS.find((x) => x.id === id)
    if (p) applyAdj({ temperature: p.temperature, tint: p.tint })
  }
  const pickWhite = (e: React.PointerEvent<HTMLDivElement>) => {
    const src = previewSource.current
    if (!src) return
    const r = e.currentTarget.getBoundingClientRect()
    const [u, v] = outputToSource((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, state.geometry, srcSize, state.lens)
    if (u < 0 || v < 0 || u > 1 || v > 1) return
    const [cr, cg, cb] = sampleAt(src, u, v)
    applyAdj(neutralizeColor(cr, cg, cb))
    setPicking(false)
  }
  const lb = state.lensBlur
  const previewBlur = (patch: Partial<typeof lb>) =>
    setHist((h) => H.preview(h, { ...h.present, lensBlur: { ...h.present.lensBlur, ...patch } }))
  const applyBlur = (patch: Partial<typeof lb>) =>
    setHist((h) => H.apply(h, { ...h.present, lensBlur: { ...h.present.lensBlur, ...patch } }))
  const storeRaster = async (key: string, raster: HTMLCanvasElement) => {
    const blob = await new Promise<Blob>((res, rej) => raster.toBlob((b) => (b ? res(b) : rej(new Error('Gagal menyimpan masker'))), 'image/png'))
    await saveMaskRaster(key, blob)
    rendererRef.current?.setSubjectRaster(key, raster)
  }
  const focusSubject = async () => {
    if (lb.subjectKey && rendererRef.current?.hasSubjectRaster(lb.subjectKey)) {
      applyBlur({ focus: 'subject', amount: lb.amount || 50 })
      return
    }
    const r = rendererRef.current
    const srcImg = previewSource.current
    if (!r || !srcImg) return
    try {
      const { raster } = await detectSubject(srcImg, srcSize.w, srcSize.h, setBlurBusy)
      const key = `${photoId}:lensblur:${newId()}`
      await storeRaster(key, raster)
      applyBlur({ focus: 'subject', subjectKey: key, amount: lb.amount || 50 })
      setBlurBusy(null)
    } catch (e) {
      setBlurBusy((e as Error).message || 'Gagal mendeteksi subjek')
    }
  }
  const pickFocus = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const [u, v] = outputToSource((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, state.geometry, srcSize, state.lens)
    if (u < 0 || v < 0 || u > 1 || v > 1) return
    applyBlur({ focus: 'point', x: u, y: v, amount: lb.amount || 50 })
  }
  const a = state.adjustments
  const wbKey = `${a.temperature},${a.tint}`
  const wbValue =
    WB_PRESETS.find((p) => p.temperature === a.temperature && p.tint === a.tint)?.id ?? (wbKey === lastAutoWb ? 'auto' : 'custom')
  const previewGeom = (g: Partial<Geometry>) =>
    setHist((h) => H.preview(h, { ...h.present, geometry: { ...h.present.geometry, ...g } }))
  const applyGeom = (g: Partial<Geometry>) =>
    setHist((h) => H.apply(h, { ...h.present, geometry: { ...h.present.geometry, ...g } }))
  const previewHsl = (hsl: HslBands) => setHist((h) => H.preview(h, { ...h.present, hsl }))
  const previewLens = (k: LensKey, v: number) => setHist((h) => H.preview(h, { ...h.present, lens: { ...h.present.lens, [k]: v } }))
  const previewGrading = (grading: ColorGrading) => setHist((h) => H.preview(h, { ...h.present, grading }))
  const previewCurves = (curves: Curves) => setHist((h) => H.preview(h, { ...h.present, curves }))
  const applyCurves = (curves: Curves) => setHist((h) => H.apply(h, { ...h.present, curves }))

  const previewMask = (m: Mask) =>
    setHist((h) => H.preview(h, { ...h.present, masks: h.present.masks.map((x) => (x.id === m.id ? m : x)) }))
  const applyMask = (m: Mask) =>
    setHist((h) => H.apply(h, { ...h.present, masks: h.present.masks.map((x) => (x.id === m.id ? m : x)) }))
  const removeMask = (id: string) => {
    setHist((h) => H.apply(h, { ...h.present, masks: h.present.masks.filter((x) => x.id !== id) }))
    setMaskId(null)
  }
  const selectedMask = state.masks.find((m) => m.id === maskId) ?? null
  // undo can take the selected layer away; fall back to the newest one
  const selectedLayer = selectedMask && (selectedMask.layers.find((l) => l.id === layerId) ?? selectedMask.layers.at(-1) ?? null)
  const withLayer = (m: Mask, l: MaskLayer): Mask => ({ ...m, layers: m.layers.map((x) => (x.id === l.id ? l : x)) })
  const removeLayer = (m: Mask, id: string) => {
    const layers = m.layers.filter((l) => l.id !== id)
    if (layers.length) applyMask({ ...m, layers })
    else removeMask(m.id)
  }
  /** Put a new layer in a mask of its own, or on top of the selected mask. */
  const placeLayer = (target: PickMode, layer: MaskLayer) => {
    if (target === 'new' || !selectedMask) {
      const id = newId()
      setHist((h) => H.apply(h, { ...h.present, masks: [...h.present.masks, newMask(id, layer)] }))
      setMaskId(id)
    } else {
      // read the mask from the history: sliders may have moved while the AI was working
      setHist((h) =>
        H.apply(h, { ...h.present, masks: h.present.masks.map((m) => (m.id === selectedMask.id ? { ...m, layers: [...m.layers, layer] } : m)) }),
      )
    }
    setLayerId(layer.id)
  }
  const opOf = (target: PickMode): LayerOp => (target === 'subtract' ? 'subtract' : 'add')

  const addMaskLayer = async (kind: MaskKind, target: PickMode) => {
    setMaskError(null)
    const id = newId()
    if (kind !== 'subject') {
      placeLayer(target, newLayer(kind, id, opOf(target)))
      return
    }
    const srcImg = previewSource.current
    if (!srcImg) return
    try {
      const { raster, rough } = await detectSubject(srcImg, srcSize.w, srcSize.h, setMaskBusy)
      const key = `${photoId}:${id}`
      await storeRaster(key, raster)
      if (rough) setMaskError('Model AI yang detail belum bisa dimuat, jadi tepi masker masih kasar. Coba lagi saat internet lancar.')
      placeLayer(target, newLayer('subject', id, opOf(target), { subjectKey: key }))
      setShowOverlay(true)
      // on phones the options cover the photo: show the result first, ready to be corrected
      if (!docked && !rough) setAiPick('add')
    } catch (e) {
      setMaskError((e as Error).message || 'Gagal mendeteksi subjek')
    } finally {
      setMaskBusy(null)
    }
  }

  /** The newest AI selection in the mask that covers a point. */
  const selectionAt = async (m: Mask, point: { x: number; y: number }) => {
    for (const l of [...m.layers].reverse()) {
      if (l.op !== 'add' || l.hidden || !l.subjectKey) continue
      const blob = await getMaskRaster(l.subjectKey)
      const img = blob && (await decodeBlob(blob))
      if (img && isSelected(img, point)) return img
    }
    return null
  }

  /** A tap while the AI waits for an object: it becomes a new layer. */
  const pickObject = async (e: React.MouseEvent<HTMLDivElement>) => {
    const srcImg = previewSource.current
    if (!srcImg || !aiPick || maskBusy) return
    const box = e.currentTarget.getBoundingClientRect()
    const [x, y] = outputToSource((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height, state.geometry, srcSize, state.lens)
    if (x < 0 || y < 0 || x > 1 || y > 1) return
    const point = { x, y }
    const target = selectedMask ? aiPick : 'new'
    setMaskError(null)
    setMaskBusy('AI sedang mengenali objek…')
    try {
      const covered = target === 'new' ? null : await selectionAt(selectedMask!, point)
      if (target === 'add' && covered && selectedMask!.layers.every((l) => l.op === 'add')) throw new Error('Bagian itu sudah terpilih.')
      const raster =
        target === 'subtract' && covered
          ? await detectCut(srcImg, srcSize.w, srcSize.h, covered, point, setMaskBusy)
          : await detectObject(srcImg, srcSize.w, srcSize.h, point, setMaskBusy)
      const id = newId()
      const key = `${photoId}:${id}`
      await storeRaster(key, raster)
      placeLayer(target, newLayer('subject', id, opOf(target), { subjectKey: key, picked: true }))
      setShowOverlay(true)
      // stay on the photo so the result can be seen and corrected right away
      setAiPick((m) => (m === 'new' ? 'add' : m))
    } catch (err) {
      setMaskError((err as Error).message || 'Deteksi AI gagal')
    } finally {
      setMaskBusy(null)
    }
  }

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
        adjustments: { ...DEFAULT_ADJUSTMENTS, ...p.adjustments },
        hsl: structuredClone(p.hsl ?? defaultHsl()),
        curves: structuredClone(p.curves ?? defaultCurves()),
        grading: structuredClone(p.grading ?? defaultGrading()),
      }),
    )
  const curveHist =
    histogram && ({ rgb: histogram.l, r: histogram.r, g: histogram.g, b: histogram.b } as const)

  const sliderShown = ({ key }: SliderSpec) => {
    if (key === 'vibrance' || key === 'saturation') return !a.mono
    if (key === 'glowDirection' || key === 'glowSoftness') return hasTrail(glowStyle(a).id)
    return true
  }
  const groups = SLIDER_GROUPS.filter((x) => {
    if (tab === 'effects') return x.id === effectsView
    if (tab === 'color' && colorView !== 'basic') return false
    return x.id === tab
  })
  const mode = modeOf(tab)
  const openTab = (t: Tab) => {
    // tapping the open tool again puts its options away
    setOptionsOpen(t !== tab || picking || !!aiPick || !optionsOpen)
    setFocusShown(t === 'blur')
    setTab(t)
    if (isAdjustTab(t)) setAdjustTab(t)
    setPicking(false)
    setAiPick(null)
  }
  const openMode = (m: Mode) => {
    if (m !== 'adjust') return openTab(m)
    setTab(adjustTab)
    setPicking(false)
    setAiPick(null)
    setOptionsOpen(false)
    setFocusShown(false)
  }
  const exportName = useMemo(() => (photo?.name ?? 'foto').replace(/\.[^.]+$/, '') + '-kilau', [photo])

  return (
    <div
      className={['editor', docked ? 'docked' : 'floating', adjusting && 'adjusting', comparing && 'comparing', bare && !docked && 'bare'].filter(Boolean).join(' ')}
      style={{ '--top': `${bars.top}px`, '--nav': `${bars.nav}px` } as React.CSSProperties}
    >
      <header className="topbar" ref={topRef}>
        <button className="icon-btn" onClick={close} aria-label="Kembali">
          <Icon name="back" />
        </button>
        <div className="topbar-title">{photo?.name ?? ''}</div>
        <div className="topbar-group">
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
        <button className="icon-btn" onClick={() => setExporting(true)} aria-label="Ekspor" disabled={!ready}>
          <Icon name="export" />
        </button>
        </div>
      </header>

      <div className="stage" ref={stageRef}
        onPointerDownCapture={(e) => (e.target as Element).closest('.mask-overlay.paint') && setAdjusting(true)}
        onPointerUpCapture={() => adjusting && stopAdjusting()}
        onPointerCancelCapture={() => adjusting && stopAdjusting()}
        {...(cropMode ? {} : stageHandlers)} onContextMenu={(e) => e.preventDefault()}>
        {error && <div className="stage-msg">{error}</div>}
        {!ready && !error && !preview && <div className="stage-msg">Memuat…</div>}
        <div
          className="canvas-wrap"
          data-shared-photo
          style={{
            width: cssW,
            height: cssH,
            viewTransitionName: PHOTO_TRANSITION,
            // glide when options open or close, but follow the fingers exactly while zoomed
            transition: ready && !cropMode && zoom.view.z === 1 ? 'transform .35s var(--ease-out)' : undefined,
            transform: cropMode
              ? `translateY(${offsetY}px)`
              : `translate(${zoom.view.x}px, ${zoom.view.y + offsetY * zoom.view.z}px) scale(${zoom.view.z})`,
          }}
        >
          <canvas ref={canvasRef} style={{ width: cssW, height: cssH, visibility: ready ? 'visible' : 'hidden' }} />
          {previewUrl && <img className={ready ? 'stage-preview done' : 'stage-preview'} src={previewUrl} alt="" draggable={false} />}
          {tab === 'masks' && ready && !comparing && selectedMask && selectedLayer && !selectedLayer.hidden && (
            <MaskOverlay
              lens={state.lens}
              mask={selectedLayer}
              geometry={g}
              src={srcSize}
              css={{ w: cssW, h: cssH }}
              out={outputSize(srcSize, g)}
              brush={brush}
              onStart={begin}
              onChange={(l) => previewMask(withLayer(selectedMask, l))}
              onEnd={end}
            />
          )}
          {tab === 'blur' && (docked || focusShown) && lb.focus === 'point' && ready && !comparing && !picking && (
            <FocusOverlay lensBlur={lb} geometry={g} src={srcSize} lens={state.lens} css={{ w: cssW, h: cssH }} onPick={pickFocus} onStart={begin} onChange={previewBlur} onEnd={end} />
          )}
          {picking && ready && (
            <div className="pick-overlay" onPointerUp={pickWhite}>
              <div className="pick-hint">Ketuk area yang seharusnya putih atau abu-abu</div>
            </div>
          )}
          {tab === 'masks' && aiPick && ready && !comparing && <div className={maskBusy ? 'pick-overlay busy' : 'pick-overlay'} onClick={(e) => void pickObject(e)} />}
          {tab === 'heal' && ready && !comparing && (
            <HealOverlay
              lens={state.lens}
              geometry={g}
              src={srcSize}
              css={{ w: cssW, h: cssH }}
              out={outputSize(srcSize, g)}
              size={healSize}
              busy={healBusy}
              onStroke={(pts) => void heal(pts)}
            />
          )}
          {cropMode && geoView === 'crop' && ready && (
            <CropOverlay
              crop={g.crop}
              oriented={oriented}
              aspect={aspect}
              onStart={begin}
              onChange={(crop) => previewGeom({ crop })}
              onEnd={() => {
                stopAdjusting()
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
        {tab === 'masks' && !comparing && (aiPick || (maskBusy && !showOptions)) && (
          <div className="ai-status" role="status">
            {maskBusy ?? maskError ?? { new: 'Ketuk objek yang ingin dipilih', add: 'Ketuk bagian yang belum terpilih', subtract: 'Ketuk bagian yang ingin dikeluarkan' }[aiPick ?? 'new']}
          </div>
        )}
        {tab === 'masks' && !comparing && aiPick && (
          <div className="ai-bar" onPointerDown={(e) => e.stopPropagation()}>
            {aiPick !== 'new' && (
              <>
                <button className={aiPick === 'add' ? 'on' : ''} disabled={!!maskBusy} onClick={() => setAiPick('add')}>Tambah</button>
                <button className={aiPick === 'subtract' ? 'on' : ''} disabled={!!maskBusy} onClick={() => setAiPick('subtract')}>Kurangi</button>
              </>
            )}
            <button onClick={() => setAiPick(null)}>{aiPick === 'new' ? 'Batal' : 'Selesai'}</button>
          </div>
        )}
        {!cropMode && zoom.view.z > 1.01 && (
          <button className="zoom-pill" onClick={resetZoom} onPointerDown={(e) => e.stopPropagation()} aria-label="Kembali ke ukuran pas">
            {Math.round(zoom.view.z * 100)}% <span>· Pas</span>
          </button>
        )}
        {!cropMode && showOptions && <Histogram data={histogram} />}
      </div>

      <div
        className="panel"
        onPointerDownCapture={(e) => {
          pressed.current = (e.target as Element).closest(LIVE_CONTROL)
        }}
      >
        {showOptions && <div className={cropMode ? 'options compact' : 'options'} ref={optionsRef}>
        <div className="panel-head">
          <span className="panel-title">{TAB_TITLE[tab]}</span>
          {tab !== 'presets' && tabEdited(tab, state) && (
            <button className="reset-chip" onClick={() => setHist((h) => H.apply(h, resetTab(tab, h.present)))}>
              <Icon name="reset" size={14} /> Reset
            </button>
          )}
          {!docked && (
            <button className="icon-btn" onClick={() => setOptionsOpen(false)} aria-label="Tutup opsi">
              <Icon name="chevron" size={20} />
            </button>
          )}
        </div>
        <div className="panel-body" key={tab}>
          {tab === 'presets' && <PresetsPanel current={state} onApply={applyPreset} builtIn={BUILT_IN_PRESETS} />}
          {tab === 'effects' && (
            <div className="seg">
              {(
                [
                  ['effects', 'Efek'],
                  ['glow', 'Glow'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} className={effectsView === id ? 'on' : ''} onClick={() => setEffectsView(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {tab === 'blur' && (
            <div className="blur-panel">
              <Slider label="Jumlah blur" value={lb.amount} min={0} max={100} step={1} onStart={begin} onChange={(v) => previewBlur({ amount: v })} onEnd={end} />
              <div className="shape-row">
                {BOKEH_SHAPES.map((sh) => (
                  <button key={sh.id} className={lb.shape === sh.id ? 'shape on' : 'shape'} onClick={() => applyBlur({ shape: sh.id })}>
                    <svg width={30} height={30} viewBox="0 0 24 24" aria-hidden="true">
                      <path d={bokehIcon(sh.id)} fillRule="evenodd" />
                    </svg>
                    <span>{sh.label}</span>
                  </button>
                ))}
              </div>
              <div className="section-label">Fokus</div>
              <div className="seg">
                <button className={lb.focus === 'point' ? 'on' : ''} onClick={() => applyBlur({ focus: 'point' })}>
                  Titik
                </button>
                <button className={lb.focus === 'subject' ? 'on' : ''} onClick={() => void focusSubject()}>
                  Subjek (AI)
                </button>
              </div>
              {blurBusy && <p className="hint">{blurBusy}</p>}
              {lb.focus === 'point' ? (
                <>
                  <p className="hint" style={{ margin: '0 0 6px' }}>Geser lingkaran untuk memindahkan fokus, tarik tepinya untuk mengubah ukuran. Tutup opsi ini supaya lingkarannya terlihat penuh.</p>
                  <Slider
                    label="Area fokus"
                    value={Math.round(lb.size * 100)}
                    min={2}
                    max={60}
                    step={1}
                    neutral={22}
                    onStart={begin}
                    onChange={(v) => previewBlur({ size: v / 100 })}
                    onEnd={end}
                  />
                </>
              ) : (
                <p className="hint" style={{ margin: '0 0 6px' }}>Subjek utama tetap tajam, latar belakang diburamkan.</p>
              )}
              <Slider label="Kilau bokeh" value={lb.boost} min={0} max={100} step={1} neutral={50} onStart={begin} onChange={(v) => previewBlur({ boost: v })} onEnd={end} />
            </div>
          )}
          {tab === 'color' && (
            <>
              <div className="tool-row">
                <button className={a.mono > 0 ? 'outline-btn on' : 'outline-btn'} aria-pressed={a.mono > 0} onClick={() => applyAdj({ mono: a.mono > 0 ? 0 : 1 })}>
                  Hitam-putih
                </button>
                <div className="outline-group">
                  {(
                    [
                      ['grading', 'Grading'],
                      ['mixer', 'Mix'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      className={colorView === id ? 'outline-btn on' : 'outline-btn'}
                      aria-pressed={colorView === id}
                      onClick={() => setColorView((v) => (v === id ? 'basic' : id))}
                    >
                      <Icon name={id} size={20} /> {label}
                    </button>
                  ))}
                </div>
              </div>
              {colorView === 'basic' && <div className="wb-row">
                <span className="wb-label">White balance</span>
                <label className="select">
                  <select value={wbValue} onChange={(e) => setWbPreset(e.target.value)} aria-label="Preset white balance">
                    <option value="asis">Asli</option>
                    <option value="auto">Otomatis</option>
                    {WB_PRESETS.filter((p) => p.id !== 'asis').map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                    {wbValue === 'custom' && <option value="custom">Kustom</option>}
                  </select>
                  <Icon name="chevron" size={16} />
                </label>
                <button
                  className={picking ? 'icon-btn square on' : 'icon-btn square'}
                  onClick={() => setPicking((p) => !p)}
                  aria-label="Pipet white balance"
                  title="Pipet: ketuk area netral di foto"
                >
                  <Icon name="pipette" size={20} />
                </button>
              </div>}
            </>
          )}
          {groups.map((grp, gi) => (
            <div key={grp.id}>
              {groups.length > 1 && <div className="section-label" style={gi === 0 ? { marginTop: 4 } : undefined}>{grp.label}</div>}
              {grp.id === 'glow' && (
                <>
                  <div className="wb-row">
                    <span className="wb-label">Gaya</span>
                    <label className="select">
                      <select value={GLOW_STYLES.indexOf(glowStyle(a))} onChange={(e) => applyAdj({ glowStyle: Number(e.target.value) })} aria-label="Gaya glow">
                        {GLOW_STYLES.map((s, i) => (
                          <option key={s.id} value={i}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                      <Icon name="chevron" size={16} />
                    </label>
                  </div>
                  <p className="hint" style={{ margin: '0 0 6px' }}>{glowStyle(a).hint}</p>
                </>
              )}
              {grp.sliders.filter(sliderShown).map((s) => (
              <Slider
                key={s.key}
                label={s.label}
                value={state.adjustments[s.key]}
                min={s.min}
                max={s.max}
                step={s.step}
                track={s.key === 'glowWarmth' && glowStyle(a).id === 'halation' ? HALATION_TRACK : s.track}
                format={SLIDER_FORMAT[s.key]}
                onStart={begin}
                neutral={DEFAULT_ADJUSTMENTS[s.key]}
                onChange={(v) => previewAdj(s.key, v)}
                onEnd={end}
              />
              ))}
            </div>
          ))}
          {tab === 'light' && (
            <>
              <div className="switch-card">
                <Toggle label="Mode HDR" on={a.hdr > 0} onChange={(on) => applyAdj({ hdr: on ? 60 : 0 })} />
              </div>
              {a.hdr > 0 && (
                <Slider label="Kekuatan HDR" value={a.hdr} min={1} max={100} step={1} neutral={60} onStart={begin} onChange={(v) => previewAdj('hdr', v)} onEnd={end} />
              )}
            </>
          )}
          {tab === 'masks' && (
            <MaskPanel
              masks={state.masks}
              selectedId={selectedMask?.id ?? null}
              layerId={selectedLayer?.id ?? null}
              brush={brush}
              showOverlay={showOverlay}
              busy={maskBusy}
              error={maskError}
              onSelect={(id) => {
                setMaskId(id)
                setLayerId(null)
              }}
              onSelectLayer={setLayerId}
              onRemoveLayer={removeLayer}
              onAdd={(k, target) => void addMaskLayer(k, target)}
              onPick={(m) => {
                setMaskError(null)
                setAiPick(m)
              }}
              onRemove={removeMask}
              onToggleOverlay={() => setShowOverlay((v) => !v)}
              onBrush={setBrush}
              onStart={begin}
              onChange={previewMask}
              onEnd={end}
              onApply={applyMask}
            />
          )}
          {tab === 'heal' && (
            <div className="heal-panel">
              <p className="hint" style={{ marginTop: 0 }}>
                Sapu objek atau noda yang ingin dihilangkan. Area itu akan diisi otomatis dari sekitarnya.
              </p>
              <Slider label="Ukuran kuas" value={Math.round(healSize * 100)} min={1} max={30} step={1} neutral={5} format={(v) => `${v}%`} onChange={(v) => setHealSize(v / 100)} />
              {healError && <div className="error">{healError}</div>}
              <div className="row-buttons">
                <button className="btn" disabled={!state.heals.length || healBusy} onClick={() => setHist((h) => H.apply(h, { ...h.present, heals: [] }))}>
                  <Icon name="reset" size={18} /> Hapus semua ({state.heals.length})
                </button>
              </div>
              <p className="hint">Untuk objek besar, sapu sedikit demi sedikit. Pakai Urungkan untuk membatalkan sapuan terakhir.</p>
            </div>
          )}
          {tab === 'color' && colorView === 'mixer' && <ColorMixer hsl={state.hsl} onStart={begin} onChange={previewHsl} onEnd={end} />}
          {tab === 'color' && colorView === 'grading' && (
            <ColorGradingPanel grading={state.grading} onStart={begin} onChange={previewGrading} onEnd={end} />
          )}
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
            <div className="seg" style={{ marginTop: 12 }}>
              {(
                [
                  ['crop', 'Potong'],
                  ['perspective', 'Perspektif'],
                  ['lens', 'Lensa'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} className={geoView === id ? 'on' : ''} onClick={() => setGeoView(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {cropMode && geoView !== 'crop' && (
            <div className="lens-tools">
              {(geoView === 'lens' ? LENS_SLIDERS : PERSPECTIVE_SLIDERS).map((sl) => (
                <Slider
                  key={sl.key}
                  label={sl.label}
                  value={state.lens[sl.key]}
                  min={sl.min}
                  max={sl.max}
                  step={sl.step}
                  format={sl.key === 'rotate' ? (v) => `${v.toFixed(1)}°` : undefined}
                  onStart={begin}
                  onChange={(v) => previewLens(sl.key, v)}
                  onEnd={end}
                />
              ))}
              <div className="row-buttons">
                <button
                  className="btn"
                  onClick={() => {
                    const keys = (geoView === 'lens' ? LENS_SLIDERS : PERSPECTIVE_SLIDERS).map((x) => x.key)
                    const lens = { ...state.lens }
                    for (const k of keys) lens[k] = DEFAULT_LENS[k]
                    setHist((h) => H.apply(h, { ...h.present, lens }))
                  }}
                >
                  <Icon name="reset" size={18} /> Reset {geoView === 'lens' ? 'lensa' : 'perspektif'}
                </button>
              </div>
              <p className="hint">
                {geoView === 'lens'
                  ? 'Distorsi meluruskan garis yang melengkung. Aberasi menghapus pinggiran warna di tepi kontras. Vinyet lensa mencerahkan sudut yang gelap.'
                  : 'Vertikal meluruskan gedung yang tampak miring ke belakang. Naikkan Skala bila tepi hitam terlihat.'}
              </p>
            </div>
          )}
          {cropMode && geoView === 'crop' && (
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
        </div>}
        <div className="nav-rows" ref={navRef}>
        {mode === 'adjust' && (
          <nav className="tabs" aria-label="Penyesuaian">
            <button className="tab" onClick={runAuto} disabled={!ready}>
              <Icon name="auto" size={22} />
              <span>Auto</span>
            </button>
            <i className="tab-divider" />
            {TABS.map((t) => (
              <button
                key={t.id}
                className={tab === t.id && (docked || optionsOpen || (t.id === 'blur' && focusShown)) ? 'tab on' : 'tab'}
                aria-expanded={docked ? undefined : tab === t.id && optionsOpen}
                onClick={(e) => {
                  openTab(t.id)
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
                }}
              >
                <Icon name={t.icon} size={22} />
                <span>{t.label}</span>
                <i className={tabEdited(t.id, state) ? 'tab-dot on' : 'tab-dot'} />
              </button>
            ))}
          </nav>
        )}
        <nav className="modes" aria-label="Alat">
          {MODES.map((m) => (
            <button
              key={m.id}
              className={mode === m.id ? 'mode on' : 'mode'}
              aria-current={mode === m.id ? 'page' : undefined}
              aria-label={m.label}
              title={m.label}
              onClick={() => openMode(m.id)}
            >
              <Icon name={m.icon} size={25} />
              <i className={modeEdited(m.id, state) ? 'tab-dot on' : 'tab-dot'} />
            </button>
          ))}
        </nav>
        </div>
      </div>

      {exporting && photo && (
        <ExportSheet photoId={photoId} state={state} filename={exportName} onClose={() => setExporting(false)} />
      )}
    </div>
  )
}
