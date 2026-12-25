/**
 * Flattens each mask's layers into one weight per pixel, so the develop shader
 * reads a single channel per mask however many layers it has.
 */
import { MAX_MASKS, rasterizeStrokes, strokesSignature, type BrushStroke, type Mask, type MaskLayer } from './masks'
import type { Program, Renderer, Target } from './renderer'
import { MASK_LAYER_FRAG } from './shaders'

const MASK_EDGE = 1536
const BRUSH_EDGE = 1024

interface LayerTexture {
  tex: WebGLTexture
  key: string
}

export class MaskPass {
  private readonly r: Renderer
  private readonly program: Program
  /** Four masks per target, one in each colour channel. */
  private targets: (Target | null)[] = [null, null]
  private slotKeys: string[] = Array(MAX_MASKS).fill('')
  private textures = new Map<string, LayerTexture>()
  private subjects = new Map<string, TexImageSource>()
  /** Bumped when a raster arrives, so masks that use it are drawn again. */
  private subjectVersions = new Map<string, number>()
  private brushCanvas: HTMLCanvasElement | OffscreenCanvas | null = null

  constructor(r: Renderer) {
    this.r = r
    this.program = r.makeProgram(MASK_LAYER_FRAG)
  }

  setSubject(key: string, img: TexImageSource) {
    this.subjects.set(key, img)
    this.subjectVersions.set(key, (this.subjectVersions.get(key) ?? 0) + 1)
  }

  subject(key: string) {
    return this.subjects.get(key)
  }

  target(i: number) {
    return this.targets[i]?.tex ?? null
  }

  /** Whether a layer can be drawn: AI selections have to be loaded from storage first. */
  private ready(l: MaskLayer) {
    return !l.hidden && (l.kind !== 'subject' || (!!l.subjectKey && this.subjects.has(l.subjectKey)))
  }

  isActive(m: Mask) {
    return m.layers.some((l) => this.ready(l))
  }

  /** Redraw the masks whose layers changed. Leaves the GL program and framebuffer changed. */
  update(masks: Mask[]) {
    const { srcSize } = this.r
    const s = MASK_EDGE / Math.max(srcSize.w, srcSize.h)
    const w = Math.max(1, Math.round(srcSize.w * s))
    const h = Math.max(1, Math.round(srcSize.h * s))
    masks.slice(0, MAX_MASKS).forEach((m, slot) => {
      const layers = m.layers.filter((l) => this.ready(l))
      const group = slot >> 2
      let target = this.targets[group]
      if (!target || target.w !== w || target.h !== h) {
        this.r.freeTarget(target)
        target = this.targets[group] = this.r.makeTarget(w, h, this.r.halfFloat)
        for (let i = group * 4; i < group * 4 + 4; i++) this.slotKeys[i] = ''
      }
      const key = `${layers.map((l) => `${l.op}:${this.contentKey(l)}`).join('|')}#`
      if (key === this.slotKeys[slot]) return
      this.draw(target, slot & 3, layers)
      this.slotKeys[slot] = key
    })
    this.dropUnused(masks)
  }

  private contentKey(l: MaskLayer): string {
    if (l.kind === 'linear') return `linear:${JSON.stringify(l.linear)}`
    if (l.kind === 'radial') return `radial:${JSON.stringify(l.radial)}`
    if (l.kind === 'brush') return `brush:${l.id}:${strokesSignature(l.strokes)}`
    return `subject:${l.subjectKey}:${this.subjectVersions.get(l.subjectKey!)}`
  }

  private draw(target: Target, channel: number, layers: MaskLayer[]) {
    const { gl, srcSize } = this.r
    const p = this.program
    const u = (name: string) => this.r.u(p, name)
    const long = Math.max(srcSize.w, srcSize.h)
    // upload first: it binds textures of its own
    const textures = layers.map((l) => (l.kind === 'brush' || l.kind === 'subject' ? this.layerTexture(l) : null))
    gl.useProgram(p.prog)
    gl.uniform1i(u('uFlipY'), 0)
    gl.uniform1i(u('uTex'), 0)
    gl.uniform2f(u('uSrcScale'), srcSize.w / long, srcSize.h / long)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo)
    gl.colorMask(channel === 0, channel === 1, channel === 2, channel === 3)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.activeTexture(gl.TEXTURE0)
    layers.forEach((l, i) => {
      // also unbinds the target itself, which GL refuses to draw into while it can be sampled
      gl.bindTexture(gl.TEXTURE_2D, textures[i])
      if (l.op === 'add') {
        gl.blendEquation(gl.MAX)
        gl.blendFunc(gl.ONE, gl.ONE)
      } else {
        gl.blendEquation(gl.FUNC_ADD)
        gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR)
      }
      if (l.linear && l.kind === 'linear') {
        gl.uniform1i(u('uType'), 1)
        gl.uniform4f(u('uGeo'), l.linear.x0, l.linear.y0, l.linear.x1, l.linear.y1)
      } else if (l.radial && l.kind === 'radial') {
        gl.uniform1i(u('uType'), 2)
        gl.uniform4f(u('uGeo'), l.radial.cx, l.radial.cy, l.radial.rx, l.radial.ry)
        gl.uniform1f(u('uFeather'), l.radial.feather)
      } else if (textures[i]) {
        gl.uniform1i(u('uType'), 3)
      } else return
      this.r.drawTo(target, target.w, target.h)
    })
    gl.disable(gl.BLEND)
    gl.blendEquation(gl.FUNC_ADD)
    gl.colorMask(true, true, true, true)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  private layerTexture(l: MaskLayer): WebGLTexture | null {
    const { gl } = this.r
    const key = this.contentKey(l)
    let entry = this.textures.get(l.id)
    if (entry?.key === key) return entry.tex
    const source = l.kind === 'brush' ? this.rasterizeBrush(l.strokes ?? []) : this.subjects.get(l.subjectKey!)
    if (!source) return null
    gl.activeTexture(gl.TEXTURE0)
    if (!entry) {
      entry = { tex: gl.createTexture()!, key }
      this.textures.set(l.id, entry)
      gl.bindTexture(gl.TEXTURE_2D, entry.tex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    }
    gl.bindTexture(gl.TEXTURE_2D, entry.tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    // only the alpha channel matters; a quarter of the memory of RGBA
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, gl.ALPHA, gl.UNSIGNED_BYTE, source)
    entry.key = key
    return entry.tex
  }

  private rasterizeBrush(strokes: BrushStroke[]): TexImageSource {
    const { w, h } = this.r.srcSize
    const s = BRUSH_EDGE / Math.max(w, h)
    const bw = Math.max(1, Math.round(w * s))
    const bh = Math.max(1, Math.round(h * s))
    if (!this.brushCanvas || this.brushCanvas.width !== bw || this.brushCanvas.height !== bh) {
      this.brushCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bw, bh) : Object.assign(document.createElement('canvas'), { width: bw, height: bh })
    }
    rasterizeStrokes(this.brushCanvas.getContext('2d') as CanvasRenderingContext2D, strokes)
    return this.brushCanvas
  }

  /** Free textures of deleted layers. Undo uploads them again. */
  private dropUnused(masks: Mask[]) {
    if (!this.textures.size) return
    const used = new Set(masks.flatMap((m) => m.layers.map((l) => l.id)))
    for (const [id, t] of this.textures) {
      if (used.has(id)) continue
      this.r.gl.deleteTexture(t.tex)
      this.textures.delete(id)
    }
  }

  free() {
    for (const t of this.textures.values()) this.r.gl.deleteTexture(t.tex)
    this.textures.clear()
    for (const t of this.targets) this.r.freeTarget(t)
    this.targets = [null, null]
  }
}
