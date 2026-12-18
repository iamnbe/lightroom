import { useRef } from 'react'
import type { Crop } from '../engine/adjustments'
import { clamp, clampCrop, type Size } from '../engine/geometry'

interface Props {
  crop: Crop
  oriented: Size
  /** Locked pixel aspect ratio (w/h), or null for free. */
  aspect: number | null
  onStart: () => void
  onChange: (c: Crop) => void
  onEnd: () => void
}

type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se'

export function CropOverlay({ crop, oriented, aspect, onStart, onChange, onEnd }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ handle: Handle; x: number; y: number; crop: Crop; id: number } | null>(null)

  const begin = (handle: Handle) => (e: React.PointerEvent) => {
    e.stopPropagation()
    if (drag.current) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { handle, x: e.clientX, y: e.clientY, crop, id: e.pointerId }
    onStart()
  }

  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId || !box.current) return
    const r = box.current.getBoundingClientRect()
    const dx = (e.clientX - d.x) / r.width
    const dy = (e.clientY - d.y) / r.height
    const c = d.crop
    if (d.handle === 'move') {
      onChange(clampCrop({ ...c, x: c.x + dx, y: c.y + dy }))
      return
    }
    // anchor is the opposite corner
    const west = d.handle.includes('w')
    const north = d.handle.includes('n')
    const ax = west ? c.x + c.w : c.x
    const ay = north ? c.y + c.h : c.y
    const px = clamp((west ? c.x : c.x + c.w) + dx, 0, 1)
    const py = clamp((north ? c.y : c.y + c.h) + dy, 0, 1)
    let w = Math.max(0.05, Math.abs(px - ax))
    let h = Math.max(0.05, Math.abs(py - ay))
    if (aspect) {
      // normalized height for a given normalized width at this aspect
      const k = oriented.w / (oriented.h * aspect)
      if (w * k > h) h = w * k
      else w = h / k
      const maxW = west ? ax : 1 - ax
      const maxH = north ? ay : 1 - ay
      const s = Math.min(1, maxW / w, maxH / h)
      w *= s
      h *= s
    } else {
      w = Math.min(w, west ? ax : 1 - ax)
      h = Math.min(h, north ? ay : 1 - ay)
    }
    onChange({ x: west ? ax - w : ax, y: north ? ay - h : ay, w, h })
  }

  const end = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    onEnd()
  }

  const style = {
    left: `${crop.x * 100}%`,
    top: `${crop.y * 100}%`,
    width: `${crop.w * 100}%`,
    height: `${crop.h * 100}%`,
  }
  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: end }

  return (
    <div className="crop-overlay" ref={box}>
      <div className="crop-rect" style={style} onPointerDown={begin('move')} {...handlers}>
        <div className="crop-grid" />
        {(['nw', 'ne', 'sw', 'se'] as const).map((h) => (
          <div key={h} className={`crop-handle ${h}`} onPointerDown={begin(h)} {...handlers} />
        ))}
      </div>
    </div>
  )
}
