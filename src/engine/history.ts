/** Undo/redo stack. Continuous gestures (slider drags) become one step. */
export interface History<T> {
  past: T[]
  present: T
  future: T[]
  /** Snapshot taken when a gesture started; null when idle. */
  gestureBase: T | null
}

const LIMIT = 100

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], gestureBase: null }
}

/** A discrete change: one undo step. */
export function apply<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h
  return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [], gestureBase: null }
}

/** Live change during a gesture: no undo step until `endGesture`. */
export function preview<T>(h: History<T>, next: T): History<T> {
  return { ...h, present: next, gestureBase: h.gestureBase ?? h.present }
}

export function endGesture<T>(h: History<T>, equal: (a: T, b: T) => boolean): History<T> {
  if (h.gestureBase === null) return h
  if (equal(h.gestureBase, h.present)) return { ...h, gestureBase: null }
  return { past: [...h.past, h.gestureBase].slice(-LIMIT), present: h.present, future: [], gestureBase: null }
}

export function undo<T>(h: History<T>): History<T> {
  const base = h.gestureBase !== null ? endGesture(h, () => false) : h
  if (!base.past.length) return base
  const prev = base.past[base.past.length - 1]
  return { past: base.past.slice(0, -1), present: prev, future: [base.present, ...base.future], gestureBase: null }
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h
  const [next, ...rest] = h.future
  return { past: [...h.past, h.present], present: next, future: rest, gestureBase: null }
}
