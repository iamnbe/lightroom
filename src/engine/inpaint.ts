/**
 * Content-aware fill (object removal) with multi-scale PatchMatch, after
 * Wexler et al. "Space-Time Completion of Video" and Barnes et al. "PatchMatch".
 *
 * The hole is filled coarse-to-fine: at each scale every patch that touches
 * the hole finds a similar patch from the known part of the image, then every
 * hole pixel becomes the weighted vote of the patches that cover it.
 * Pure TypeScript so it can run in a worker and in unit tests.
 */

const R = 3 // patch radius -> 7x7 patches

interface Level {
  w: number
  h: number
  img: Float32Array // rgb
  hole: Uint8Array // 1 = unknown
}

function downsample(l: Level): Level {
  const w = Math.max(1, l.w >> 1)
  const h = Math.max(1, l.h >> 1)
  const img = new Float32Array(w * h * 3)
  const hole = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let n = 0
      let r = 0
      let g = 0
      let b = 0
      let anyHole = 0
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(l.w - 1, x * 2 + dx)
          const sy = Math.min(l.h - 1, y * 2 + dy)
          const i = sy * l.w + sx
          if (l.hole[i]) {
            anyHole = 1
            continue
          }
          r += l.img[i * 3]
          g += l.img[i * 3 + 1]
          b += l.img[i * 3 + 2]
          n++
        }
      const o = y * w + x
      hole[o] = anyHole
      if (n) {
        img[o * 3] = r / n
        img[o * 3 + 1] = g / n
        img[o * 3 + 2] = b / n
      }
    }
  return { w, h, img, hole }
}

/** Fill the hole by peeling: each pass sets border hole pixels to the mean of known neighbors. */
function diffuseFill(l: Level) {
  const known = new Uint8Array(l.w * l.h)
  for (let i = 0; i < known.length; i++) known[i] = l.hole[i] ? 0 : 1
  let remaining = known.length - known.reduce((a, b) => a + b, 0)
  if (remaining === known.length) {
    l.img.fill(0.5)
    return
  }
  while (remaining > 0) {
    const next: number[] = []
    for (let y = 0; y < l.h; y++)
      for (let x = 0; x < l.w; x++) {
        const i = y * l.w + x
        if (known[i]) continue
        let n = 0
        let r = 0
        let g = 0
        let b = 0
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            const ny = y + dy
            if (nx < 0 || ny < 0 || nx >= l.w || ny >= l.h) continue
            const j = ny * l.w + nx
            if (!known[j]) continue
            r += l.img[j * 3]
            g += l.img[j * 3 + 1]
            b += l.img[j * 3 + 2]
            n++
          }
        if (n) {
          l.img[i * 3] = r / n
          l.img[i * 3 + 1] = g / n
          l.img[i * 3 + 2] = b / n
          next.push(i)
        }
      }
    if (!next.length) break
    for (const i of next) known[i] = 1
    remaining -= next.length
  }
}

/** Seeded RNG so results are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

function solveLevel(l: Level, initNnf: Int32Array | null, iterations: number, rand: () => number, sharp = false): Int32Array {
  const { w, h, img, hole } = l
  // valid source centers: whole patch inside the image and outside the hole
  const valid = new Uint8Array(w * h)
  const validList: number[] = []
  for (let y = R; y < h - R; y++)
    for (let x = R; x < w - R; x++) {
      let ok = 1
      for (let dy = -R; dy <= R && ok; dy++) for (let dx = -R; dx <= R; dx++) if (hole[(y + dy) * w + x + dx]) { ok = 0; break }
      if (ok) {
        valid[y * w + x] = 1
        validList.push(y * w + x)
      }
    }
  if (!validList.length) {
    // tiny image: fall back to known pixels as centers
    for (let i = 0; i < w * h; i++) if (!hole[i]) { valid[i] = 1; validList.push(i) }
  }
  // targets: centers whose patch touches the hole
  const target = new Uint8Array(w * h)
  const targets: number[] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let t = 0
      for (let dy = -R; dy <= R && !t; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx
          if (xx >= 0 && xx < w && hole[yy * w + xx]) { t = 1; break }
        }
      }
      if (t) { target[y * w + x] = 1; targets.push(y * w + x) }
    }

  const dist = (p: number, q: number, best: number) => {
    const px = p % w
    const py = (p - px) / w
    const qx = q % w
    const qy = (q - qx) / w
    let d = 0
    let n = 0
    for (let dy = -R; dy <= R; dy++) {
      const ay = py + dy
      const by = qy + dy
      if (ay < 0 || ay >= h || by < 0 || by >= h) continue
      for (let dx = -R; dx <= R; dx++) {
        const ax = px + dx
        const bx = qx + dx
        if (ax < 0 || ax >= w || bx < 0 || bx >= w) continue
        const a = (ay * w + ax) * 3
        const b = (by * w + bx) * 3
        const r = img[a] - img[b]
        const g = img[a + 1] - img[b + 1]
        const bl = img[a + 2] - img[b + 2]
        d += r * r + g * g + bl * bl
        n++
      }
      if (n && (d / n) * 49 > best) return Infinity
    }
    return n ? (d / n) * 49 : Infinity
  }

  const nnf = new Int32Array(w * h).fill(-1)
  const cost = new Float32Array(w * h).fill(Infinity)
  for (const p of targets) {
    let q = initNnf ? initNnf[p] : -1
    if (q < 0 || !valid[q]) q = validList[(rand() * validList.length) | 0]
    nnf[p] = q
    cost[p] = dist(p, q, Infinity)
  }

  const tryCand = (p: number, q: number) => {
    if (q < 0 || q >= w * h || !valid[q] || q === nnf[p]) return
    const d = dist(p, q, cost[p])
    if (d < cost[p]) { cost[p] = d; nnf[p] = q }
  }

  for (let it = 0; it < iterations; it++) {
    const forward = it % 2 === 0
    // PatchMatch: propagation + random search
    for (let k = 0; k < targets.length; k++) {
      const p = targets[forward ? k : targets.length - 1 - k]
      const x = p % w
      const step = forward ? -1 : 1
      // neighbor to the left/right
      const nx = x + step
      if (nx >= 0 && nx < w && target[p + step]) tryCand(p, nnf[p + step] - step)
      // neighbor above/below
      const ny = p + step * w
      if (ny >= 0 && ny < w * h && target[ny]) tryCand(p, nnf[ny] - step * w)
      // random search around the current best
      let radius = Math.max(w, h)
      const bx = nnf[p] % w
      const by = (nnf[p] - bx) / w
      while (radius >= 1) {
        const cx = Math.round(bx + (rand() * 2 - 1) * radius)
        const cy = Math.round(by + (rand() * 2 - 1) * radius)
        if (cx >= 0 && cy >= 0 && cx < w && cy < h) tryCand(p, cy * w + cx)
        radius >>= 1
      }
    }
    // voting: rebuild hole pixels from overlapping patches
    const acc = new Float32Array(w * h * 4)
    // a low percentile of match costs: the best matches dominate the vote, so the fill stays sharp
    const costs = targets.map((p) => cost[p]).filter(Number.isFinite).sort((a, b) => a - b)
    const sigma = Math.max(1e-6, costs[Math.floor(costs.length * 0.25)] ?? 1)
    for (const p of targets) {
      const q = nnf[p]
      const px = p % w
      const py = (p - px) / w
      const qx = q % w
      const qy = (q - qx) / w
      const wt = Math.exp(-cost[p] / (2 * sigma))
      for (let dy = -R; dy <= R; dy++) {
        const ay = py + dy
        const by = qy + dy
        if (ay < 0 || ay >= h || by < 0 || by >= h) continue
        for (let dx = -R; dx <= R; dx++) {
          const ax = px + dx
          const bx = qx + dx
          if (ax < 0 || ax >= w || bx < 0 || bx >= w) continue
          const a = ay * w + ax
          if (!hole[a]) continue
          const b = (by * w + bx) * 3
          acc[a * 4] += img[b] * wt
          acc[a * 4 + 1] += img[b + 1] * wt
          acc[a * 4 + 2] += img[b + 2] * wt
          acc[a * 4 + 3] += wt
        }
      }
    }
    if (sharp && it === iterations - 1) {
      // last pass at full size: copy each pixel straight from its best match (no averaging blur)
      for (const p of targets) {
        if (!hole[p]) continue
        const q = nnf[p]
        img[p * 3] = img[q * 3]
        img[p * 3 + 1] = img[q * 3 + 1]
        img[p * 3 + 2] = img[q * 3 + 2]
      }
      break
    }
    for (let i = 0; i < w * h; i++) {
      if (!hole[i] || acc[i * 4 + 3] <= 0) continue
      img[i * 3] = acc[i * 4] / acc[i * 4 + 3]
      img[i * 3 + 1] = acc[i * 4 + 1] / acc[i * 4 + 3]
      img[i * 3 + 2] = acc[i * 4 + 2] / acc[i * 4 + 3]
    }
  }
  return nnf
}

/**
 * Fill the masked pixels of an RGBA image. `mask[i]` = 1 marks pixels to replace.
 * Returns a new RGBA buffer; known pixels are unchanged.
 */
export function inpaint(rgba: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, seed = 1): Uint8ClampedArray {
  const base: Level = { w, h, img: new Float32Array(w * h * 3), hole: mask.slice() }
  for (let i = 0; i < w * h; i++) {
    base.img[i * 3] = rgba[i * 4] / 255
    base.img[i * 3 + 1] = rgba[i * 4 + 1] / 255
    base.img[i * 3 + 2] = rgba[i * 4 + 2] / 255
  }
  const levels: Level[] = [base]
  while (Math.min(levels[levels.length - 1].w, levels[levels.length - 1].h) > 4 * (2 * R + 1)) {
    levels.push(downsample(levels[levels.length - 1]))
  }
  const rand = rng(seed)
  let nnf: Int32Array | null = null
  for (let li = levels.length - 1; li >= 0; li--) {
    const l = levels[li]
    if (li === levels.length - 1) {
      diffuseFill(l)
    } else {
      // initialise hole pixels and the NNF from the coarser level
      const c = levels[li + 1]
      const up = new Int32Array(l.w * l.h).fill(-1)
      for (let y = 0; y < l.h; y++)
        for (let x = 0; x < l.w; x++) {
          const cx = Math.min(c.w - 1, x >> 1)
          const cy = Math.min(c.h - 1, y >> 1)
          const ci = cy * c.w + cx
          const i = y * l.w + x
          if (l.hole[i]) {
            l.img[i * 3] = c.img[ci * 3]
            l.img[i * 3 + 1] = c.img[ci * 3 + 1]
            l.img[i * 3 + 2] = c.img[ci * 3 + 2]
          }
          if (nnf && nnf[ci] >= 0) {
            const qx = Math.min(l.w - 1, (nnf[ci] % c.w) * 2 + (x & 1))
            const qy = Math.min(l.h - 1, Math.floor(nnf[ci] / c.w) * 2 + (y & 1))
            up[i] = qy * l.w + qx
          }
        }
      nnf = up
    }
    const iterations = li === 0 ? 5 : li === levels.length - 1 ? 12 : 7
    nnf = solveLevel(l, nnf, iterations, rand, li === 0)
  }
  const out = new Uint8ClampedArray(rgba)
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue
    out[i * 4] = base.img[i * 3] * 255
    out[i * 4 + 1] = base.img[i * 3 + 1] * 255
    out[i * 4 + 2] = base.img[i * 3 + 2] * 255
    out[i * 4 + 3] = 255
  }
  return out
}
