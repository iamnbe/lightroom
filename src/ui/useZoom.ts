import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface ZoomView {
  z: number
  x: number
  y: number
}

export const ZOOM_FIT: ZoomView = { z: 1, x: 0, y: 0 }
const MAX_ZOOM = 8

interface Opts {
  /** Size of the picture at zoom 1, in CSS pixels. */
  content: { w: number; h: number }
  /** Size of the viewport. */
  stage: { w: number; h: number }
  /** How far below the stage centre the picture rests at zoom 1. */
  offsetY: number
  /** Whether a single finger/mouse on the picture itself may pan it. */
  canPan: (target: EventTarget | null) => boolean
}

/** Point relative to the element's centre. */
function relTo(el: HTMLElement, clientX: number, clientY: number) {
  const r = el.getBoundingClientRect()
  return { x: clientX - r.left - r.width / 2, y: clientY - r.top - r.height / 2 }
}

/**
 * Pinch/wheel zoom and drag panning for the preview. Draw the picture with its
 * centre at (x, y + offsetY * z) from the stage centre, scaled by z.
 */
export function useZoom(stageRef: React.RefObject<HTMLDivElement | null>, { content, stage, offsetY, canPan }: Opts) {
  const [view, setView] = useState<ZoomView>(ZOOM_FIT)
  /** The zoom level the canvas is rendered at; updated when a gesture settles. */
  const [settled, setSettled] = useState(1)
  const viewRef = useRef(view)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ kind: 'pan' | 'pinch'; start: ZoomView; dist: number; mid: { x: number; y: number }; moved: boolean } | null>(null)
  const lastTap = useRef<{ t: number; x: number; y: number }>({ t: 0, x: 0, y: 0 })
  const settleTimer = useRef(0)
  const limits = useRef({ content, stage, offsetY })
  const canPanRef = useRef(canPan)
  useLayoutEffect(() => {
    limits.current = { content, stage, offsetY }
    canPanRef.current = canPan
  })

  const clamp = useCallback((v: ZoomView): ZoomView => {
    const { content: c, stage: s, offsetY: off } = limits.current
    const z = Math.min(MAX_ZOOM, Math.max(1, v.z))
    const mx = Math.max(0, (c.w * z - s.w) / 2 + 24)
    const my = Math.max(0, (c.h * z - s.h) / 2 + 24)
    if (z === 1) return ZOOM_FIT
    // the picture's centre is drawn at y + off * z; keep that within reach of the stage
    const cy = Math.min(Math.max(my, off), Math.max(Math.min(-my, off), v.y + off * z))
    return { z, x: Math.min(mx, Math.max(-mx, v.x)), y: cy - off * z }
  }, [])

  const commit = useCallback(
    (v: ZoomView, settle = false) => {
      const nv = clamp(v)
      viewRef.current = nv
      setView(nv)
      clearTimeout(settleTimer.current)
      if (settle) setSettled(nv.z)
      else settleTimer.current = window.setTimeout(() => setSettled(viewRef.current.z), 160)
    },
    [clamp],
  )

  const rel = (clientX: number, clientY: number) => relTo(stageRef.current!, clientX, clientY)

  /** Zoom to `z` keeping the stage point `p` fixed on screen. */
  const zoomAt = useCallback(
    (from: ZoomView, z: number, p: { x: number; y: number }): ZoomView => {
      const nz = Math.min(MAX_ZOOM, Math.max(1, z))
      const k = nz / from.z
      return { z: nz, x: p.x - (p.x - from.x) * k, y: p.y - (p.y - from.y) * k }
    },
    [],
  )

  const reset = useCallback(() => commit(ZOOM_FIT, true), [commit])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = relTo(el, e.clientX, e.clientY)
      const v = viewRef.current
      if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022))
        commit(zoomAt(v, v.z * factor, p))
      } else {
        commit({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY })
      }
    }
    // Safari's own pinch-zoom gestures would zoom the whole page.
    const stop = (e: Event) => e.preventDefault()
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('gesturestart', stop)
    el.addEventListener('gesturechange', stop)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('gesturestart', stop)
      el.removeEventListener('gesturechange', stop)
    }
  }, [stageRef, commit, zoomAt])

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()]
    gesture.current = {
      kind: 'pinch',
      start: viewRef.current,
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      moved: true,
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const p = rel(e.clientX, e.clientY)
    pointers.current.set(e.pointerId, p)
    if (pointers.current.size === 2) {
      startPinch()
      return
    }
    if (pointers.current.size > 2) return
    // double tap / double click toggles between fit and 2.5x at that point
    const now = Date.now()
    const lt = lastTap.current
    if (canPanRef.current(e.target) && now - lt.t < 300 && Math.hypot(p.x - lt.x, p.y - lt.y) < 30) {
      const v = viewRef.current
      commit(v.z > 1.05 ? ZOOM_FIT : zoomAt(v, 2.5, p), true)
      lastTap.current = { t: 0, x: 0, y: 0 }
      return
    }
    lastTap.current = { t: now, x: p.x, y: p.y }
    if (canPanRef.current(e.target)) {
      gesture.current = { kind: 'pan', start: viewRef.current, dist: 0, mid: p, moved: false }
      try {
        // capture on what was touched, so a tap still ends on the overlay that saw it start
        ;(e.target as Element).setPointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    const p = rel(e.clientX, e.clientY)
    pointers.current.set(e.pointerId, p)
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const zoomed = zoomAt(g.start, g.start.z * (dist / g.dist), g.mid)
      commit({ ...zoomed, x: zoomed.x + mid.x - g.mid.x, y: zoomed.y + mid.y - g.mid.y })
    } else if (g.kind === 'pan') {
      const dx = p.x - g.mid.x
      const dy = p.y - g.mid.y
      if (!g.moved && Math.hypot(dx, dy) < 4) return
      g.moved = true
      if (g.start.z > 1) commit({ ...g.start, x: g.start.x + dx, y: g.start.y + dy })
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    if (g?.kind === 'pinch' && pointers.current.size === 1) {
      // keep panning with the remaining finger
      const [rest] = [...pointers.current.values()]
      gesture.current = { kind: 'pan', start: viewRef.current, dist: 0, mid: rest, moved: true }
      return
    }
    if (pointers.current.size === 0) {
      gesture.current = null
      setSettled(viewRef.current.z)
    }
  }

  return {
    view,
    settled,
    reset,
    /** True while two fingers are on the stage: tools should stop drawing. */
    isPinching: () => gesture.current?.kind === 'pinch',
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  }
}
