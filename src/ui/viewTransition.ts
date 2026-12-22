import { flushSync } from 'react-dom'

/** Shared element name: the photo that grows from the library into the editor and back. */
export const PHOTO_TRANSITION = 'photo'

const PHOTO_WAIT_MS = 250

let running: Promise<unknown> = Promise.resolve()

/** Resolves once no screen transition is animating, so heavy work does not make it stutter. */
export const transitionSettled = () => running

/** Wait until every image in the shared element is decoded (rAF is paused in the callback). */
async function photoReady() {
  const until = Date.now() + PHOTO_WAIT_MS
  while (Date.now() < until) {
    const el = document.querySelector('[data-shared-photo]')
    if (!el) return
    const img = el instanceof HTMLImageElement ? el : el.querySelector('img')
    if (img?.complete && img.naturalWidth) return
    await new Promise((r) => setTimeout(r, 10))
  }
}

/** Swap screens with a morph where the browser supports it (Safari 18+, Chrome), instantly elsewhere. */
export function swapScreen(update: () => void) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!document.startViewTransition || reduced) {
    update()
    return
  }
  const t = document.startViewTransition(async () => {
    flushSync(update)
    await photoReady()
  })
  // ready rejects when the browser skips the animation; the screen is still swapped
  t.ready.catch(() => {})
  running = t.finished.catch(() => {})
}
