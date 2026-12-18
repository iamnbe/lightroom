import type { Adjustments, EditState } from './adjustments'
import { buildCurveLut, COLOR_BANDS, isCurvesNeutral, isHslNeutral, type Curves, type HslBands } from './color'
import { orientedSize, type Size } from './geometry'
import { BLUR_FRAG, COPY_FRAG, DEVELOP_FRAG, VERT } from './shaders'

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
  private vao: WebGLVertexArrayObject
  private src: WebGLTexture | null = null
  private blurA: Target | null = null
  private blurB: Target | null = null
  private histTarget: Target | null = null
  private curveTex: WebGLTexture | null = null
  private curveKey = ''
  srcSize: Size = { w: 1, h: 1 }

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
    const gl = this.gl
    if (this.src) gl.deleteTexture(this.src)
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

    const useHsl = !isHslNeutral(state.hsl)
    gl.uniform1i(this.u(p, 'uUseHsl'), useHsl ? 1 : 0)
    if (useHsl) gl.uniform3fv(this.u(p, 'uHsl'), hslUniform(state.hsl))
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
    const gl = this.gl
    const w = this.canvas.width
    const h = this.canvas.height
    gl.useProgram(this.develop.prog)
    gl.uniform1i(this.u(this.develop, 'uFlipY'), 1)
    this.setDevelopUniforms(state, opts, w, h)
    this.bindSources()
    this.drawTo(null, w, h)
  }

  private bindSources() {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.src)
    gl.uniform1i(this.u(this.develop, 'uSrc'), 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.blurA!.tex)
    gl.uniform1i(this.u(this.develop, 'uBlur'), 1)
    gl.activeTexture(gl.TEXTURE0)
  }

  /** RGB + luminance histogram (64 bins each) of the edited result. */
  histogram(state: EditState): { r: Uint32Array; g: Uint32Array; b: Uint32Array; l: Uint32Array } | null {
    if (!this.src || !this.blurA) return null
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
    this.setDevelopUniforms(state, {}, w, h)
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
    this.freeTarget(this.blurA)
    this.freeTarget(this.blurB)
    this.freeTarget(this.histTarget)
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
  const t = a.temperature / 100
  const m = a.tint / 100
  let wb: [number, number, number] = [Math.exp(t * 0.35 + m * 0.12), Math.exp(-m * 0.3), Math.exp(-t * 0.35 + m * 0.12)]
  // keep overall brightness stable
  const lum = wb[0] * 0.2126 + wb[1] * 0.7152 + wb[2] * 0.0722
  wb = [wb[0] / lum, wb[1] / lum, wb[2] / lum]
  return {
    uExposure: a.exposure,
    uContrast: a.contrast / 100,
    uHighlights: a.highlights / 100,
    uShadows: a.shadows / 100,
    uWhites: a.whites / 100,
    uBlacks: a.blacks / 100,
    uWB: wb,
    uVibrance: a.vibrance / 100,
    uSaturation: a.saturation / 100,
    uClarity: a.clarity / 100,
    uDehaze: a.dehaze / 100,
    uSharpen: (a.sharpening / 150) * 1.6,
    uVignette: a.vignette / 100,
    uGrain: a.grain / 100,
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
