import type { Adjustments, Geometry } from './adjustments'
import { orientedToSource, type Size } from './geometry'
import { GLOW_BRIGHT_FRAG, GLOW_DOWN_FRAG, GLOW_TRAIL_FRAG, GLOW_UP_FRAG } from './shaders'
import type { Program, Renderer, Target } from './renderer'

/** Styles by the number stored in `adjustments.glowStyle`; the order must not change. */
export const GLOW_STYLES = [
  { id: 'bloom', label: 'Bloom', hint: 'Cahaya terang memancar lembut ke segala arah.' },
  { id: 'diffusion', label: 'Diffusion', hint: 'Seluruh foto jadi lembut dan bercahaya, seperti memakai filter kabut.' },
  { id: 'halation', label: 'Halation', hint: 'Lingkar merah-oranye di sekitar cahaya, seperti film analog.' },
  { id: 'motion', label: 'Motion', hint: 'Cahaya tertarik ke satu arah, seperti kamera digerakkan.' },
  { id: 'streak', label: 'Streak', hint: 'Garis cahaya memanjang ke dua arah berlawanan.' },
] as const
export type GlowStyle = (typeof GLOW_STYLES)[number]['id']

export const glowStyle = (a: Adjustments) => GLOW_STYLES[a.glowStyle] ?? GLOW_STYLES[0]
/** Only the trail styles have a direction and softness. */
export const hasTrail = (s: GlowStyle) => s === 'motion' || s === 'streak'

/** The glow is always built at this size, so preview and export look the same. */
const GLOW_EDGE = 1024
const LEVELS = 7
/** Trails are three passes of 8 taps, which add up to one smooth 512-tap trail. */
const TRAIL_TAPS = 8

/** How much each blur level (sharp to wide) contributes; adds up to 1. */
export function levelWeights(center: number, width: number, tail: number): number[] {
  const w = Array.from({ length: LEVELS }, (_, i) => Math.exp(-(((i - center) / width) ** 2)) + tail)
  const sum = w.reduce((a, b) => a + b, 0)
  return w.map((v) => v / sum)
}

/** Unit vector of the trail in source pixels (y down). 0 points right, positive turns counterclockwise on screen. */
export function trailDirection(degrees: number, g: Pick<Geometry, 'rotate90' | 'flipH'>): [number, number] {
  const t = (degrees * Math.PI) / 180
  const [x0, y0] = orientedToSource(0, 0, g.rotate90, g.flipH)
  const [x1, y1] = orientedToSource(Math.cos(t), -Math.sin(t), g.rotate90, g.flipH)
  return [x1 - x0, y1 - y0]
}

/** Colour multiplier for the glow. For halation, warmth runs from amber to red. */
export function glowTint(style: GlowStyle, warmth: number): [number, number, number] {
  const w = warmth / 100
  if (style === 'halation') return [1, 0.3 - 0.2 * w, 0.07 - 0.04 * w]
  return w >= 0 ? [1 + 0.25 * w, 1 - 0.1 * w, 1 - 0.65 * w] : [1 + 0.6 * w, 1 + 0.12 * w, 1 - 0.3 * w]
}

/** Overall strength per style; wide glows are dimmer per pixel, so they get a boost. */
export function glowGain(a: Adjustments): number {
  const s = a.glowSpread / 100
  switch (glowStyle(a).id) {
    case 'bloom':
      return 3 + 5 * s
    case 'diffusion':
      return 2.5 + 2 * s
    case 'halation':
      return 5 + 6 * s
    default:
      return 5
  }
}

function threshold(a: Adjustments): number {
  const r = a.glowRange / 100
  return glowStyle(a).id === 'diffusion' ? 0.3 - r * 0.35 : 0.92 - r * 0.8
}

/**
 * Builds the glow layer: pick out the bright parts, then blur them through a
 * pyramid (each level filtered on the way down and up, so no pixel grid shows).
 */
export class GlowPass {
  private bright: Program
  private down: Program
  private up: Program
  private trail: Program
  private downs: Target[] = []
  private ups: Target[] = []
  private trails: Target[] = []
  private brightKey = ''
  private key = ''
  private result: Target | null = null
  private r: Renderer

  constructor(r: Renderer) {
    this.r = r
    this.bright = r.makeProgram(GLOW_BRIGHT_FRAG)
    this.down = r.makeProgram(GLOW_DOWN_FRAG)
    this.up = r.makeProgram(GLOW_UP_FRAG)
    this.trail = r.makeProgram(GLOW_TRAIL_FRAG)
  }

  get texture(): WebGLTexture | null {
    return this.result?.tex ?? null
  }

  /** Bring the glow layer up to date. `version` changes whenever the photo's pixels do. */
  update(src: WebGLTexture, size: Size, version: number, a: Adjustments, g: Geometry) {
    if (a.glow <= 0) return
    const style = glowStyle(a).id
    const trail = hasTrail(style)
    const brightKey = `${version}:${threshold(a)}`
    const key = [brightKey, style, a.glowSpread, trail && [a.glowDirection, a.glowSoftness, g.rotate90, g.flipH]].join(':')
    if (key === this.key && this.result) return

    this.allocate(size)
    if (brightKey !== this.brightKey) {
      this.extract(src, size, threshold(a))
      this.brightKey = brightKey
    }
    const s = a.glowSpread / 100
    if (trail) {
      const soft = a.glowSoftness / 100
      const base = this.blur(levelWeights(soft * 4, 0.7, 0))
      this.result = this.stretch(base, trailDirection(a.glowDirection, g), 12 + 108 * s, style === 'streak')
    } else if (style === 'halation') {
      this.result = this.blur(levelWeights(1 + s * 4, 1.2, 0.01))
    } else if (style === 'diffusion') {
      this.result = this.blur(levelWeights(1.5 + s * 4.5, 2.4, 0.1))
    } else {
      this.result = this.blur(levelWeights(0.5 + s * 5, 1.6, 0.06))
    }
    this.r.gl.bindFramebuffer(this.r.gl.FRAMEBUFFER, null)
    this.key = key
  }

  private allocate(size: Size) {
    const k = GLOW_EDGE / Math.max(size.w, size.h)
    const w = Math.max(1, Math.round(size.w * k))
    const h = Math.max(1, Math.round(size.h * k))
    if (this.downs[0]?.w === w && this.downs[0].h === h) return
    this.free()
    for (let i = 0; i < LEVELS; i++) {
      const lw = Math.max(1, Math.round(w / 2 ** i))
      const lh = Math.max(1, Math.round(h / 2 ** i))
      this.downs.push(this.r.makeTarget(lw, lh, true))
      this.ups.push(this.r.makeTarget(lw, lh, true))
    }
  }

  private bind(p: Program, name: string, tex: WebGLTexture, unit: number) {
    const gl = this.r.gl
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1i(this.r.u(p, name), unit)
    gl.activeTexture(gl.TEXTURE0)
  }

  private use(p: Program) {
    this.r.gl.useProgram(p.prog)
    this.r.gl.uniform1i(this.r.u(p, 'uFlipY'), 0)
  }

  private extract(src: WebGLTexture, size: Size, t: number) {
    const { gl } = this.r
    const top = this.downs[0]
    this.use(this.bright)
    this.bind(this.bright, 'uTex', src, 0)
    gl.uniform2f(this.r.u(this.bright, 'uTexel'), 1 / top.w, 1 / top.h)
    gl.uniform1f(this.r.u(this.bright, 'uLod'), Math.max(0, Math.log2(Math.max(size.w, size.h) / (GLOW_EDGE * 4))))
    gl.uniform1f(this.r.u(this.bright, 'uThreshold'), t)
    this.r.drawTo(top, top.w, top.h)

    this.use(this.down)
    for (let i = 1; i < LEVELS; i++) {
      const from = this.downs[i - 1]
      this.bind(this.down, 'uTex', from.tex, 0)
      gl.uniform2f(this.r.u(this.down, 'uTexel'), 1 / from.w, 1 / from.h)
      this.r.drawTo(this.downs[i], this.downs[i].w, this.downs[i].h)
    }
  }

  /** Mix the pyramid levels back into one full-size layer. */
  private blur(weights: number[]): Target {
    const { gl } = this.r
    this.use(this.up)
    for (let i = LEVELS - 1; i >= 0; i--) {
      const last = i === LEVELS - 1
      const low = last ? this.downs[i] : this.ups[i + 1]
      this.bind(this.up, 'uLow', low.tex, 0)
      this.bind(this.up, 'uHigh', this.downs[i].tex, 1)
      gl.uniform2f(this.r.u(this.up, 'uTexel'), 1 / low.w, 1 / low.h)
      gl.uniform2f(this.r.u(this.up, 'uMix'), last ? 0 : 1, weights[i])
      this.r.drawTo(this.ups[i], this.ups[i].w, this.ups[i].h)
    }
    return this.ups[0]
  }

  /** Smear a layer along a direction with an exponential fade of `length` texels. */
  private stretch(base: Target, dir: [number, number], length: number, both: boolean): Target {
    const { gl } = this.r
    const { w, h } = base
    while (this.trails.length < 3) this.trails.push(this.r.makeTarget(w, h, true))
    const [a, b, out] = this.trails
    const p = this.trail
    this.use(p)
    const pass = (from: Target, to: Target, sign: number, step: number, gain: number, add = false) => {
      this.bind(p, 'uTex', from.tex, 0)
      gl.uniform2f(this.r.u(p, 'uStep'), (sign * dir[0] * step) / w, (sign * dir[1] * step) / h)
      const fade = Math.exp(-step / length)
      gl.uniform1f(this.r.u(p, 'uFade'), fade)
      // each pass is normalized, so the trail keeps the light's total energy
      gl.uniform1f(this.r.u(p, 'uGain'), (gain * (1 - fade)) / (1 - fade ** TRAIL_TAPS))
      if (add) {
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE)
      }
      this.r.drawTo(to, w, h)
      gl.disable(gl.BLEND)
    }
    const sides = both ? [1, -1] : [1]
    sides.forEach((sign, i) => {
      pass(base, a, sign, 1, 1)
      pass(a, b, sign, TRAIL_TAPS, 1)
      pass(b, out, sign, TRAIL_TAPS ** 2, 1 / sides.length, i > 0)
    })
    return out
  }

  free() {
    for (const t of [...this.downs, ...this.ups, ...this.trails]) this.r.freeTarget(t)
    this.downs = []
    this.ups = []
    this.trails = []
    this.result = null
    this.brightKey = ''
    this.key = ''
  }
}
