import type { Adjustments, EditState, HealPatch } from './adjustments'
import { isLensNeutral, lensParams } from './lens'
import { MAX_MASKS, rasterizeStrokes, strokesSignature, type Mask } from './masks'
import { buildCurveLut, COLOR_BANDS, GRADE_ZONES, hueTint, isGradingNeutral, isCurvesNeutral, isHslNeutral, type Curves, type HslBands } from './color'
import { orientedSize, type Size } from './geometry'
import { BLUR_FRAG, COPY_FRAG, DENOISE_FRAG, DEVELOP_FRAG, GLOW_FRAG, VERT } from './shaders'
import { bokehTaps } from './lensblur'

const BLUR_LONG_EDGE = 256

interface Program {
  prog: WebGLProgram
  uni: Map<string, WebGLUniformLocation | null>
}

interface Target {
  tex: WebGLTexture
  fbo: WebGLFramebuffer
  w: number
  h: number
}

export interface RenderOptions {
  /** Show the unedited photo (geometry is still applied). */
  bypass?: boolean
  /** Ignore the crop and straighten (used by the crop tool). */
  uncropped?: boolean
  /** Ignore only the crop rectangle but keep straighten. */
  showFullFrame?: boolean
}

export class Renderer {
  readonly gl: WebGL2RenderingContext
  private develop: Program
  private copy: Program
  private blur: Program
  private denoise: Program
  private glowProg: Program
  private glowTarget: Target | null = null
  private glowKey = ''
  private focusTex: WebGLTexture | null = null
  private focusKey = ''
  private bokehKey = ''
  /** Denoised copy of the source; used instead of it when noise reduction is on. */
  private denoised: Target | null = null
  private denoiseKey = ''
  private srcVersion = 0
  private vao: WebGLVertexArrayObject
  private src: WebGLTexture | null = null
  private blurA: Target | null = null
  private blurB: Target | null = null
  private histTarget: Target | null = null
  private curveTex: WebGLTexture | null = null
  private curveKey = ''
  /** One texture per mask slot for brush/subject rasters. */
  private maskTex: (WebGLTexture | null)[] = [null, null, null, null]
  private maskKey: string[] = ['', '', '', '']
  private brushCanvas: HTMLCanvasElement | OffscreenCanvas | null = null
  /** Subject rasters by key, provided by the app (loaded from storage). */
  private subjects = new Map<string, TexImageSource>()
  /** Mask index to tint red, or -1. */
  showMask = -1
  srcSize: Size = { w: 1, h: 1 }
  /** The decoded photo, kept so healing patches can be re-applied on top. */
  private baseImage: TexImageSource | null = null
  private healPatches = new Map<string, TexImageSource>()
  private healKey = ''

  readonly canvas: HTMLCanvasElement | OffscreenCanvas

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', {
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      antialias: false,
    }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('WebGL2 tidak didukung di perangkat ini')
    this.gl = gl
    this.develop = this.makeProgram(DEVELOP_FRAG)
    this.copy = this.makeProgram(COPY_FRAG)
    this.blur = this.makeProgram(BLUR_FRAG)
    this.denoise = this.makeProgram(DENOISE_FRAG)
    this.glowProg = this.makeProgram(GLOW_FRAG)
    const vao = gl.createVertexArray()!
    gl.bindVertexArray(vao)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    // one oversized triangle covers the viewport
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.vao = vao
  }

  get maxTextureSize(): number {
    return this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number
  }

  private makeProgram(frag: string): Program {
    const gl = this.gl
    const compile = (type: number, srcText: string) => {
      const sh = gl.createShader(type)!
      gl.shaderSource(sh, srcText)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error('Shader error: ' + gl.getShaderInfoLog(sh))
      }
      return sh
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, frag))
    gl.bindAttribLocation(prog, 0, 'aPos')
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Link error: ' + gl.getProgramInfoLog(prog))
    }
    return { prog, uni: new Map() }
  }

  private u(p: Program, name: string) {
    if (!p.uni.has(name)) p.uni.set(name, this.gl.getUniformLocation(p.prog, name))
    return p.uni.get(name)!
  }

  private makeTarget(w: number, h: number): Target {
    const gl = this.gl
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return { tex, fbo, w, h }
  }

  private freeTarget(t: Target | null) {
    if (!t) return
    this.gl.deleteTexture(t.tex)
    this.gl.deleteFramebuffer(t.fbo)
  }

  /** Upload a decoded image. The image should already be sized to fit maxTextureSize. */
  setImage(img: TexImageSource, w: number, h: number) {
    this.baseImage = img
    this.healKey = ''
    this.uploadSource(img, w, h)
  }

  setHealPatch(key: string, img: TexImageSource) {
    this.healPatches.set(key, img)
  }

  hasHealPatch(key: string) {
    return this.healPatches.has(key)
  }

  /** Current photo with all healing applied (what object removal should sample from). */
  composedSource(): HTMLCanvasElement | null {
    if (!this.baseImage) return null
    const c = document.createElement('canvas')
    c.width = this.srcSize.w
    c.height = this.srcSize.h
    const ctx = c.getContext('2d')!
    ctx.drawImage(this.baseImage as CanvasImageSource, 0, 0, c.width, c.height)
    for (const p of this.appliedHeals) {
      const img = this.healPatches.get(p.key)
      if (img) ctx.drawImage(img as CanvasImageSource, p.x * c.width, p.y * c.height, p.w * c.width, p.h * c.height)
    }
    return c
  }

  private appliedHeals: HealPatch[] = []

  /** Re-compose the source when the list of healing patches changes. */
  private ensureHeals(heals: HealPatch[]) {
    const ready = heals.filter((h) => this.healPatches.has(h.key))
    const key = ready.map((h) => h.key).join('|')
    if (key === this.healKey || !this.baseImage) return
    this.healKey = key
    this.appliedHeals = ready
    const { w, h } = this.srcSize
    if (!ready.length) {
      this.uploadSource(this.baseImage, w, h)
      return
    }
    this.uploadSource(this.composedSource()!, w, h)
  }

  private uploadSource(img: TexImageSource, w: number, h: number) {
    const gl = this.gl
    if (this.src) gl.deleteTexture(this.src)
    if (this.focusTex) gl.deleteTexture(this.focusTex)
    this.freeTarget(this.glowTarget)
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.src = tex
    this.srcSize = { w, h }
    this.srcVersion++
    this.buildBlur()
  }

  private drawTo(t: Target | null, w: number, h: number) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null)
    gl.viewport(0, 0, w, h)
    gl.bindVertexArray(this.vao)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  private buildBlur() {
    const gl = this.gl
    const { w, h } = this.srcSize
    const s = BLUR_LONG_EDGE / Math.max(w, h)
    const bw = Math.max(1, Math.round(w * Math.min(1, s)))
    const bh = Math.max(1, Math.round(h * Math.min(1, s)))
    this.freeTarget(this.blurA)
    this.freeTarget(this.blurB)
    this.blurA = this.makeTarget(bw, bh)
    this.blurB = this.makeTarget(bw, bh)

    gl.useProgram(this.copy.prog)
    gl.uniform1i(this.u(this.copy, 'uFlipY'), 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.src)
    gl.uniform1i(this.u(this.copy, 'uTex'), 0)
    this.drawTo(this.blurA, bw, bh)

    gl.useProgram(this.blur.prog)
    gl.uniform1i(this.u(this.blur, 'uFlipY'), 0)
    gl.uniform1i(this.u(this.blur, 'uTex'), 0)
    for (let i = 0; i < 2; i++) {
      gl.bindTexture(gl.TEXTURE_2D, this.blurA.tex)
      gl.uniform2f(this.u(this.blur, 'uStep'), 1 / bw, 0)
      this.drawTo(this.blurB, bw, bh)
      gl.bindTexture(gl.TEXTURE_2D, this.blurB.tex)
      gl.uniform2f(this.u(this.blur, 'uStep'), 0, 1 / bh)
      this.drawTo(this.blurA, bw, bh)
    }
  }

  private setDevelopUniforms(state: EditState, opts: RenderOptions, outW: number, outH: number) {
    const gl = this.gl
    const p = this.develop
    const g = state.geometry
    const a = state.adjustments
    const o = orientedSize(this.srcSize, g.rotate90)
    const crop = opts.uncropped || opts.showFullFrame ? { x: 0, y: 0, w: 1, h: 1 } : g.crop
    const angle = opts.uncropped ? 0 : (g.straighten * Math.PI) / 180

    gl.uniform2f(this.u(p, 'uSrcTexel'), 1 / this.srcSize.w, 1 / this.srcSize.h)
    gl.uniform2f(this.u(p, 'uOrientSize'), o.w, o.h)
    gl.uniform2f(this.u(p, 'uCropCenter'), (crop.x + crop.w / 2) * o.w, (crop.y + crop.h / 2) * o.h)
    gl.uniform2f(this.u(p, 'uCropSize'), crop.w * o.w, crop.h * o.h)
    gl.uniform2f(this.u(p, 'uRot'), Math.cos(angle), Math.sin(angle))
    gl.uniform1i(this.u(p, 'uRot90'), g.rotate90)
    gl.uniform1i(this.u(p, 'uFlipH'), g.flipH ? 1 : 0)
    gl.uniform2f(this.u(p, 'uOutSize'), outW, outH)
    gl.uniform1i(this.u(p, 'uBypass'), opts.bypass ? 1 : 0)
    setAdjustmentUniforms(gl, (n) => this.u(p, n), a)

    const useCurve = !isCurvesNeutral(state.curves)
    gl.uniform1i(this.u(p, 'uUseCurve'), useCurve ? 1 : 0)
    const curveTex = this.updateCurve(state.curves)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, curveTex)
    gl.uniform1i(this.u(p, 'uCurve'), 2)
    gl.activeTexture(gl.TEXTURE0)

    this.setMaskUniforms(state.masks)
    gl.uniform1f(this.u(p, 'uTexture'), a.texture / 100)
    gl.uniform1f(this.u(p, 'uTexLod'), Math.max(1, 2 + Math.log2(Math.max(this.srcSize.w, this.srcSize.h) / 2048)))

    const useLens = !isLensNeutral(state.lens)
    gl.uniform1i(this.u(p, 'uUseLens'), useLens ? 1 : 0)
    if (useLens) {
      const l = lensParams(state.lens)
      gl.uniform4f(this.u(p, 'uLensA'), l.cos, l.sin, l.scale, l.aspect)
      gl.uniform4f(this.u(p, 'uLensB'), l.persp[0], l.persp[1], l.k, l.vig)
      gl.uniform2f(this.u(p, 'uLensCA'), l.ca[0], l.ca[1])
    }

    const useGrade = !isGradingNeutral(state.grading)
    gl.uniform1i(this.u(p, 'uUseGrade'), useGrade ? 1 : 0)
    if (useGrade) {
      const gr = state.grading
      const arr = new Float32Array(16)
      GRADE_ZONES.forEach((z, i) => {
        const t = hueTint(gr[z].hue)
        const s = gr[z].sat / 100
        arr.set([t[0] * s, t[1] * s, t[2] * s, gr[z].lum / 100], i * 4)
      })
      gl.uniform4fv(this.u(p, 'uGrade'), arr)
      gl.uniform2f(this.u(p, 'uGradeShape'), 0.5 + (gr.balance / 100) * 0.25, 0.1 + (gr.blending / 100) * 0.4)
    }

    const useHsl = !isHslNeutral(state.hsl)
    gl.uniform1i(this.u(p, 'uUseHsl'), useHsl ? 1 : 0)
    if (useHsl) gl.uniform3fv(this.u(p, 'uHsl'), hslUniform(state.hsl))

    gl.uniform1f(this.u(p, 'uGlow'), a.glow / 100)
    gl.uniform1f(this.u(p, 'uGlowSpread'), a.glowSpread / 100)
    gl.activeTexture(gl.TEXTURE7)
    gl.bindTexture(gl.TEXTURE_2D, a.glow > 0 && this.glowTarget ? this.glowTarget.tex : this.emptyMaskTex())
    gl.uniform1i(this.u(p, 'uGlowTex'), 7)

    const lb = state.lensBlur
    const focusReady = lb.focus === 'point' || (!!lb.subjectKey && this.bindFocusRaster(lb.subjectKey))
    gl.uniform1f(this.u(p, 'uLensBlur'), focusReady ? (lb.amount / 100) * 0.035 : 0)
    if (lb.amount > 0) {
      if (this.bokehKey !== lb.shape) {
        gl.uniform3fv(this.u(p, 'uBokeh'), bokehTaps(lb.shape))
        this.bokehKey = lb.shape
      }
      gl.uniform1f(this.u(p, 'uBokehBoost'), lb.boost / 100)
      gl.uniform1i(this.u(p, 'uFocusMode'), lb.focus === 'subject' ? 1 : 0)
      gl.uniform3f(this.u(p, 'uFocus'), lb.x, lb.y, lb.size)
    }
    gl.activeTexture(gl.TEXTURE8)
    gl.bindTexture(gl.TEXTURE_2D, lb.focus === 'subject' && this.focusTex ? this.focusTex : this.emptyMaskTex())
    gl.uniform1i(this.u(p, 'uFocusTex'), 8)
    gl.activeTexture(gl.TEXTURE0)
  }

  /** Upload the subject raster that lens blur keeps sharp. */
  private bindFocusRaster(key: string): boolean {
    if (key === this.focusKey && this.focusTex) return true
    const img = this.subjects.get(key)
    if (!img) return false
    const gl = this.gl
    if (!this.focusTex) {
      this.focusTex = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, this.focusTex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    }
    gl.activeTexture(gl.TEXTURE8)
    gl.bindTexture(gl.TEXTURE_2D, this.focusTex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img)
    gl.activeTexture(gl.TEXTURE0)
    this.focusKey = key
    return true
  }

  /** Bright-pass for glow at half resolution, mipmapped. */
  private ensureGlow(a: Adjustments) {
    if (a.glow <= 0) return
    const key = `${this.srcVersion}:${a.glowRange}`
    if (key === this.glowKey && this.glowTarget) return
    const gl = this.gl
    const w = Math.max(1, Math.round(this.srcSize.w / 2))
    const h = Math.max(1, Math.round(this.srcSize.h / 2))
    if (!this.glowTarget || this.glowTarget.w !== w || this.glowTarget.h !== h) {
      this.freeTarget(this.glowTarget)
      this.glowTarget = this.makeTarget(w, h)
    }
    const p = this.glowProg
    gl.useProgram(p.prog)
    gl.uniform1i(this.u(p, 'uFlipY'), 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.src)
    gl.uniform1i(this.u(p, 'uTex'), 0)
    // range 0 → only the brightest highlights, 100 → most of the image
    gl.uniform1f(this.u(p, 'uThreshold'), 0.92 - (a.glowRange / 100) * 0.8)
    this.drawTo(this.glowTarget, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, this.glowTarget.tex)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    this.glowKey = key
  }

  setSubjectRaster(key: string, img: TexImageSource) {
    this.subjects.set(key, img)
    if (key === this.focusKey) this.focusKey = ''
    // force re-upload of any slot using this key
    this.maskKey = this.maskKey.map((k) => (k === 'subject:' + key ? '' : k))
  }

  hasSubjectRaster(key: string) {
    return this.subjects.has(key)
  }

  private setMaskUniforms(masks: Mask[]) {
    const gl = this.gl
    const p = this.develop
    const { w, h } = this.srcSize
    const long = Math.max(w, h)
    gl.uniform2f(this.u(p, 'uSrcScale'), w / long, h / long)
    const types = new Int32Array(4)
    const geo = new Float32Array(16)
    const opt = new Float32Array(8)
    const a0 = new Float32Array(16)
    const a1 = new Float32Array(16)
    const a2 = new Float32Array(16)
    masks.slice(0, MAX_MASKS).forEach((m, i) => {
      if (m.kind === 'linear' && m.linear) {
        types[i] = 1
        geo.set([m.linear.x0, m.linear.y0, m.linear.x1, m.linear.y1], i * 4)
      } else if (m.kind === 'radial' && m.radial) {
        types[i] = 2
        geo.set([m.radial.cx, m.radial.cy, m.radial.rx, m.radial.ry], i * 4)
        opt[i * 2] = m.radial.feather
      } else if (this.updateMaskRaster(i, m)) {
        types[i] = 3
      }
      opt[i * 2 + 1] = m.invert ? 1 : 0
      const a = m.adjustments
      a0.set([a.exposure, a.contrast / 100, a.highlights / 100, a.shadows / 100], i * 4)
      a1.set([a.whites / 100, a.blacks / 100, a.temperature / 100, a.tint / 100], i * 4)
      a2.set([a.saturation / 100, a.clarity / 100, a.dehaze / 100, 0], i * 4)
    })
    gl.uniform1iv(this.u(p, 'uMaskType'), types)
    gl.uniform4fv(this.u(p, 'uMaskGeo'), geo)
    gl.uniform2fv(this.u(p, 'uMaskOpt'), opt)
    gl.uniform4fv(this.u(p, 'uMaskAdj0'), a0)
    gl.uniform4fv(this.u(p, 'uMaskAdj1'), a1)
    gl.uniform4fv(this.u(p, 'uMaskAdj2'), a2)
    gl.uniform1i(this.u(p, 'uShowMask'), this.showMask)
    for (let i = 0; i < 4; i++) {
      gl.activeTexture(gl.TEXTURE3 + i)
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex[i] ?? this.emptyMaskTex())
      gl.uniform1i(this.u(p, `uMaskTex${i}`), 3 + i)
    }
    gl.activeTexture(gl.TEXTURE0)
  }

  private emptyTex: WebGLTexture | null = null
  private emptyMaskTex() {
    if (this.emptyTex) return this.emptyTex
    const gl = this.gl
    this.emptyTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.emptyTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    return this.emptyTex
  }

  /** Make sure slot i holds this mask's raster. Returns false if none is available. */
  private updateMaskRaster(i: number, m: Mask): boolean {
    const gl = this.gl
    let key: string
    let source: TexImageSource | null = null
    if (m.kind === 'brush') {
      key = `brush:${m.id}:${strokesSignature(m.strokes)}`
      if (key !== this.maskKey[i]) source = this.rasterizeBrush(m)
    } else if (m.kind === 'subject' && m.subjectKey) {
      key = 'subject:' + m.subjectKey
      if (key !== this.maskKey[i]) source = this.subjects.get(m.subjectKey) ?? null
      if (!this.subjects.has(m.subjectKey)) return false
    } else return false
    if (key === this.maskKey[i] && this.maskTex[i]) return true
    if (!source) return false
    gl.activeTexture(gl.TEXTURE3 + i)
    if (!this.maskTex[i]) {
      const t = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      this.maskTex[i] = t
    }
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex[i])
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.activeTexture(gl.TEXTURE0)
    this.maskKey[i] = key
    return true
  }

  private rasterizeBrush(m: Mask): TexImageSource {
    const { w, h } = this.srcSize
    const s = 1024 / Math.max(w, h)
    const bw = Math.max(1, Math.round(w * s))
    const bh = Math.max(1, Math.round(h * s))
    if (!this.brushCanvas || this.brushCanvas.width !== bw || this.brushCanvas.height !== bh) {
      this.brushCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bw, bh) : Object.assign(document.createElement('canvas'), { width: bw, height: bh })
    }
    const ctx = this.brushCanvas.getContext('2d') as CanvasRenderingContext2D
    rasterizeStrokes(ctx, m.strokes ?? [])
    return this.brushCanvas
  }

  /** Re-upload the curve lookup table only when the curves change. */
  private updateCurve(c: Curves): WebGLTexture {
    const gl = this.gl
    const key = JSON.stringify(c)
    if (this.curveTex && key === this.curveKey) return this.curveTex
    // use unit 2 so creating/uploading never disturbs the photo bound to unit 0
    gl.activeTexture(gl.TEXTURE2)
    if (!this.curveTex) {
      this.curveTex = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, this.curveTex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    }
    gl.bindTexture(gl.TEXTURE_2D, this.curveTex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, buildCurveLut(c))
    gl.activeTexture(gl.TEXTURE0)
    this.curveKey = key
    return this.curveTex
  }

  /** Render the edited photo into the canvas at its current pixel size. */
  render(state: EditState, opts: RenderOptions = {}) {
    if (!this.src || !this.blurA) return
    this.ensureHeals(state.heals)
    this.ensureDenoise(state.adjustments)
    this.ensureGlow(state.adjustments)
    const gl = this.gl
    const w = this.canvas.width
    const h = this.canvas.height
    gl.useProgram(this.develop.prog)
    gl.uniform1i(this.u(this.develop, 'uFlipY'), 1)
    this.setDevelopUniforms(state, opts, w, h)
    this.bindSources()
    this.drawTo(null, w, h)
  }

  /** Run the noise reduction prepass if its settings (or the photo) changed. */
  private ensureDenoise(a: Adjustments) {
    const gl = this.gl
    const on = a.noiseLuma > 0 || a.noiseColor > 0
    if (!on) {
      this.denoiseKey = ''
      return
    }
    const key = `${this.srcVersion}:${a.noiseLuma}:${a.noiseColor}:${a.noiseDetail}`
    if (key === this.denoiseKey && this.denoised) return
    const { w, h } = this.srcSize
    if (!this.denoised || this.denoised.w !== w || this.denoised.h !== h) {
      this.freeTarget(this.denoised)
      this.denoised = this.makeTarget(w, h)
    }
    gl.useProgram(this.denoise.prog)
    const p = this.denoise
    gl.uniform1i(this.u(p, 'uFlipY'), 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.src)
    gl.uniform1i(this.u(p, 'uTex'), 0)
    gl.uniform2f(this.u(p, 'uTexel'), 1 / w, 1 / h)
    gl.uniform1f(this.u(p, 'uLuma'), a.noiseLuma / 100)
    gl.uniform1f(this.u(p, 'uColor'), a.noiseColor / 100)
    gl.uniform1f(this.u(p, 'uDetail'), a.noiseDetail / 100)
    this.drawTo(this.denoised, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, this.denoised.tex)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    this.denoiseKey = key
  }

  private bindSources() {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.denoiseKey && this.denoised ? this.denoised.tex : this.src)
    gl.uniform1i(this.u(this.develop, 'uSrc'), 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.blurA!.tex)
    gl.uniform1i(this.u(this.develop, 'uBlur'), 1)
    gl.activeTexture(gl.TEXTURE0)
  }

  /** RGB + luminance histogram (64 bins each) of the edited result. */
  histogram(state: EditState): { r: Uint32Array; g: Uint32Array; b: Uint32Array; l: Uint32Array } | null {
    if (!this.src || !this.blurA) return null
    this.ensureHeals(state.heals)
    this.ensureDenoise(state.adjustments)
    this.ensureGlow(state.adjustments)
    const gl = this.gl
    const g = state.geometry
    const o = orientedSize(this.srcSize, g.rotate90)
    const ow = o.w * g.crop.w
    const oh = o.h * g.crop.h
    const s = 160 / Math.max(ow, oh)
    const w = Math.max(1, Math.round(ow * s))
    const h = Math.max(1, Math.round(oh * s))
    if (!this.histTarget || this.histTarget.w !== w || this.histTarget.h !== h) {
      this.freeTarget(this.histTarget)
      this.histTarget = this.makeTarget(w, h)
    }
    gl.useProgram(this.develop.prog)
    gl.uniform1i(this.u(this.develop, 'uFlipY'), 0)
    const show = this.showMask
    this.showMask = -1
    this.setDevelopUniforms(state, {}, w, h)
    this.showMask = show
    this.bindSources()
    this.drawTo(this.histTarget, w, h)
    const px = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    const bins = 64
    const r = new Uint32Array(bins)
    const gg = new Uint32Array(bins)
    const b = new Uint32Array(bins)
    const l = new Uint32Array(bins)
    for (let i = 0; i < px.length; i += 4) {
      r[px[i] >> 2]++
      gg[px[i + 1] >> 2]++
      b[px[i + 2] >> 2]++
      l[Math.round(px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722) >> 2]++
    }
    return { r, g: gg, b, l }
  }

  dispose() {
    const gl = this.gl
    if (this.src) gl.deleteTexture(this.src)
    if (this.curveTex) gl.deleteTexture(this.curveTex)
    for (const t of this.maskTex) if (t) gl.deleteTexture(t)
    if (this.emptyTex) gl.deleteTexture(this.emptyTex)
    this.freeTarget(this.blurA)
    this.freeTarget(this.blurB)
    this.freeTarget(this.histTarget)
    this.freeTarget(this.denoised)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

/** Flatten color mixer values into the shader's vec3[8] (hue in degrees). */
export function hslUniform(h: HslBands): Float32Array {
  const out = new Float32Array(24)
  COLOR_BANDS.forEach((b, i) => {
    out[i * 3] = (h[b].hue / 100) * 30
    out[i * 3 + 1] = h[b].sat / 100
    out[i * 3 + 2] = h[b].lum / 100
  })
  return out
}

/** Convert slider values to shader-friendly uniforms. */
export function adjustmentUniforms(a: Adjustments) {
  return {
    uExposure: a.exposure,
    uContrast: a.contrast / 100,
    uHighlights: a.highlights / 100,
    uShadows: a.shadows / 100,
    uWhites: a.whites / 100,
    uBlacks: a.blacks / 100,
    uTemp: a.temperature / 100,
    uTint: a.tint / 100,
    uVibrance: a.vibrance / 100,
    uSaturation: a.saturation / 100,
    uClarity: a.clarity / 100,
    uDehaze: a.dehaze / 100,
    uSharpen: (a.sharpening / 150) * 1.6,
    uVignette: a.vignette / 100,
    uGrain: a.grain / 100,
    uHdr: a.hdr / 100,
    uMono: a.mono ? 1 : 0,
  }
}

function setAdjustmentUniforms(
  gl: WebGL2RenderingContext,
  loc: (n: string) => WebGLUniformLocation | null,
  a: Adjustments,
) {
  for (const [name, v] of Object.entries(adjustmentUniforms(a))) {
    if (Array.isArray(v)) gl.uniform3f(loc(name), v[0], v[1], v[2])
    else gl.uniform1f(loc(name), v)
  }
}
