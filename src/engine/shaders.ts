export const VERT = /* glsl */ `#version 300 es
in vec2 aPos;
uniform bool uFlipY;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, uFlipY ? 0.5 - aPos.y * 0.5 : aPos.y * 0.5 + 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

/** Plain copy, used to downsample the source (mipmapped) into the blur buffer. */
export const COPY_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
out vec4 outColor;
void main() { outColor = texture(uTex, vUv); }`

/** Weight of one mask layer in source-uv space, blended into its mask's channel. */
export const MASK_LAYER_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform int uType;       // 1 linear, 2 radial, 3 raster (brush/AI selection)
uniform vec4 uGeo;       // linear: x0,y0,x1,y1 / radial: cx,cy,rx,ry (scaled space)
uniform float uFeather;
uniform vec2 uSrcScale;  // source size / long edge: makes distances round
uniform sampler2D uTex;
out vec4 outColor;
void main() {
  vec2 p = vUv * uSrcScale;
  float w;
  if (uType == 1) {
    vec2 a = uGeo.xy * uSrcScale;
    vec2 ab = uGeo.zw * uSrcScale - a;
    w = 1.0 - smoothstep(0.0, 1.0, dot(p - a, ab) / max(dot(ab, ab), 1e-8));
  } else if (uType == 2) {
    float d = length((p - uGeo.xy * uSrcScale) / max(uGeo.zw, vec2(1e-4)));
    w = 1.0 - smoothstep(1.0 - clamp(uFeather, 0.001, 1.0), 1.0, d);
  } else {
    w = texture(uTex, vUv).a;
  }
  outColor = vec4(w);
}`

/** Separable 9-tap gaussian blur. */
export const BLUR_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  vec4 c = texture(uTex, vUv) * 0.2270270270;
  c += texture(uTex, vUv + uStep * 1.3846153846) * 0.3162162162;
  c += texture(uTex, vUv - uStep * 1.3846153846) * 0.3162162162;
  c += texture(uTex, vUv + uStep * 3.2307692308) * 0.0702702703;
  c += texture(uTex, vUv - uStep * 3.2307692308) * 0.0702702703;
  outColor = c;
}`

/** Bright-pass for glow: what is above the threshold, in linear light. 16 taps so small lights never flicker or go blocky. */
export const GLOW_BRIGHT_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uLod;
uniform float uThreshold;
vec3 bright(vec2 uv) {
  vec3 c = pow(max(textureLod(uTex, uv, uLod).rgb, 0.0), vec3(2.2));
  float y = max(c.r, max(c.g, c.b));
  float knee = 0.12;
  float soft = clamp(y - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  return c * clamp(max(soft, y - uThreshold) / max(y, 1e-4), 0.0, 1.0);
}
void main() {
  vec3 acc = vec3(0.0);
  for (int j = 0; j < 4; j++)
    for (int i = 0; i < 4; i++)
      acc += bright(vUv + (vec2(float(i), float(j)) - 1.5) * 0.25 * uTexel);
  outColor = vec4(acc / 16.0, 1.0);
}`

/** Halve a glow layer with a wide 13-tap filter. */
export const GLOW_DOWN_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
vec3 t(float x, float y) { return textureLod(uTex, vUv + vec2(x, y) * uTexel, 0.0).rgb; }
void main() {
  vec3 c = t(0.0, 0.0) * 0.125;
  c += (t(-1.0, -1.0) + t(1.0, -1.0) + t(-1.0, 1.0) + t(1.0, 1.0)) * 0.125;
  c += (t(-2.0, 0.0) + t(2.0, 0.0) + t(0.0, -2.0) + t(0.0, 2.0)) * 0.0625;
  c += (t(-2.0, -2.0) + t(2.0, -2.0) + t(-2.0, 2.0) + t(2.0, 2.0)) * 0.03125;
  outColor = vec4(c, 1.0);
}`

/** Enlarge a glow layer with a tent filter (plain enlarging shows squares) and add the next sharper one. */
export const GLOW_UP_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uLow;
uniform sampler2D uHigh;
uniform vec2 uTexel; // of uLow
uniform vec2 uMix;   // weight of uLow, uHigh
vec3 t(float x, float y) { return textureLod(uLow, vUv + vec2(x, y) * uTexel, 0.0).rgb; }
void main() {
  vec3 c = t(0.0, 0.0) * 4.0;
  c += (t(-1.0, 0.0) + t(1.0, 0.0) + t(0.0, -1.0) + t(0.0, 1.0)) * 2.0;
  c += t(-1.0, -1.0) + t(1.0, -1.0) + t(-1.0, 1.0) + t(1.0, 1.0);
  outColor = vec4(c / 16.0 * uMix.x + textureLod(uHigh, vUv, 0.0).rgb * uMix.y, 1.0);
}`

/** One pass of a fading light trail: 8 taps back toward the light. */
export const GLOW_TRAIL_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uFade;
uniform float uGain;
void main() {
  vec3 c = vec3(0.0);
  float w = 1.0;
  for (int i = 0; i < 8; i++) {
    vec2 p = vUv - uStep * float(i);
    // nothing shines in from outside the photo
    vec2 inside = step(vec2(0.0), p) * step(p, vec2(1.0));
    c += textureLod(uTex, p, 0.0).rgb * w * inside.x * inside.y;
    w *= uFade;
  }
  outColor = vec4(c * uGain, 1.0);
}`

/**
 * Noise reduction prepass (runs only when its sliders change).
 * Edge-aware (bilateral) filter on luminance plus a wider edge-aware blur on
 * chroma, done in YCbCr so color noise can be removed harder than detail.
 */
export const DENOISE_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uLuma;    // 0..1
uniform float uColor;   // 0..1
uniform float uDetail;  // 0..1, keeps fine luminance detail
out vec4 outColor;

vec3 toYcc(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  return vec3(y, (c.b - y) * 0.564, (c.r - y) * 0.713);
}
vec3 toRgb(vec3 v) {
  return vec3(v.x + 1.403 * v.z, v.x - 0.344 * v.y - 0.714 * v.z, v.x + 1.773 * v.y);
}

void main() {
  vec3 c0 = toYcc(textureLod(uTex, vUv, 0.0).rgb);
  float sr = 0.015 + 0.11 * uLuma;          // range sigma for luminance
  float yAcc = 0.0, yW = 0.0;
  vec2 cAcc = vec2(0.0);
  float cW = 0.0;
  for (int j = -3; j <= 3; j++)
    for (int i = -3; i <= 3; i++) {
      vec2 o = vec2(float(i), float(j));
      float sp = exp(-dot(o, o) / 8.0);
      vec3 n = toYcc(textureLod(uTex, vUv + o * uTexel, 0.0).rgb);
      float dy = n.x - c0.x;
      float w = sp * exp(-(dy * dy) / (2.0 * sr * sr));
      yAcc += n.x * w;
      yW += w;
      // chroma: twice the radius, edge-aware on luminance only
      vec3 m = toYcc(textureLod(uTex, vUv + o * 2.0 * uTexel, 0.0).rgb);
      float dm = m.x - c0.x;
      float wc = exp(-dot(o, o) / 18.0) * exp(-(dm * dm) / 0.02);
      cAcc += m.yz * wc;
      cW += wc;
    }
  float y = mix(c0.x, yAcc / yW, uLuma * (1.0 - 0.6 * uDetail));
  vec2 cc = mix(c0.yz, cAcc / cW, uColor);
  outColor = vec4(clamp(toRgb(vec3(y, cc)), 0.0, 1.0), 1.0);
}`

/** Main develop shader: geometry + full color pipeline. */
export const DEVELOP_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform sampler2D uBlur;
uniform vec2 uSrcTexel;

// geometry
uniform vec2 uOrientSize;   // oriented image size in px
uniform vec2 uCropCenter;   // px in oriented space
uniform vec2 uCropSize;     // px in oriented space
uniform vec2 uRot;          // cos, sin of straighten angle
uniform int uRot90;
uniform bool uFlipH;

// adjustments (normalized to roughly -1..1)
uniform float uExposure;
uniform float uContrast;
uniform float uHighlights;
uniform float uShadows;
uniform float uWhites;
uniform float uBlacks;
uniform float uTemp;
uniform float uTint;
uniform float uVibrance;
uniform float uSaturation;
uniform float uClarity;
uniform float uDehaze;
uniform float uSharpen;
uniform float uVignette;
uniform float uGrain;
uniform float uHdr;
uniform float uGlow;         // strength, 0 = off
uniform vec3 uGlowTint;
uniform bool uGlowMono;      // color comes from the tint only (halation)
uniform sampler2D uGlowTex;  // blurred glow layer, linear light
uniform float uLensBlur;     // max bokeh radius, fraction of the long edge (0 = off)
uniform vec3 uBokeh[48];     // tap offsets in the unit disc + weight
uniform float uBokehBoost;   // highlight bloom
uniform int uFocusMode;      // 0 point, 1 subject
uniform vec3 uFocus;         // point mode: x, y (source uv), radius (long-edge fraction)
uniform sampler2D uFocusTex; // subject raster (alpha)          // 0..1 local tone mapping strength
uniform float uMono;         // 1 = black & white
uniform vec2 uOutSize;      // output size in px (for grain/vignette aspect)
uniform bool uBypass;       // show original colors (geometry still applied)
uniform sampler2D uCurve;   // 256x1 LUT, master + per-channel tone curves
uniform bool uUseCurve;
uniform vec3 uHsl[8];       // per band: hue shift (deg), saturation, luminance (-1..1)
uniform bool uUseHsl;
uniform float uTexture;      // -1..1 mid-frequency detail
uniform float uTexLod;       // mip level used as the 'texture' blur
uniform bool uUseLens;
uniform vec4 uLensA;         // cos, sin, scale, aspect
uniform vec4 uLensB;         // persp x, persp y, distortion k, lens vignetting
uniform vec2 uLensCA;        // red, blue radial scale offsets
uniform bool uUseGrade;
uniform vec4 uGrade[4];      // per zone (shadows, midtones, highlights, global): tint rgb * sat, lum
uniform vec2 uGradeShape;    // pivot, width

// masks (local adjustments), up to 8; their layers are flattened by MASK_LAYER_FRAG
uniform vec2 uSrcScale;      // source size / long edge: makes distances round
uniform bool uMaskOn[8];
uniform bool uMaskInvert[8];
uniform vec4 uMaskAdj0[8];   // exposure, contrast, highlights, shadows
uniform vec4 uMaskAdj1[8];   // whites, blacks, temperature, tint
uniform vec4 uMaskAdj2[8];   // saturation, clarity, dehaze, -
uniform sampler2D uMaskTex0;  // masks 1-4, one per channel
uniform sampler2D uMaskTex1;  // masks 5-8
uniform int uShowMask;       // index of mask to tint red, -1 for none

out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toGamma(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }

/** Corrected -> uncorrected position (centered, long-edge units). Mirrors lensWarp in lens.ts. */
vec2 lensWarp(vec2 p) {
  p = vec2(p.x / uLensA.z / uLensA.w, p.y / uLensA.z);
  p = vec2(uLensA.x * p.x + uLensA.y * p.y, -uLensA.y * p.x + uLensA.x * p.y);
  p /= 1.0 + uLensB.x * p.x + uLensB.y * p.y;
  return p * (1.0 + uLensB.z * dot(p, p));
}

vec2 orientedToSource(vec2 o) {
  if (uFlipH) o.x = 1.0 - o.x;
  if (uRot90 == 1) return vec2(o.y, 1.0 - o.x);
  if (uRot90 == 2) return vec2(1.0 - o.x, 1.0 - o.y);
  if (uRot90 == 3) return vec2(1.0 - o.y, o.x);
  return o;
}

float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

const float BAND_HUES[9] = float[9](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0, 360.0);

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}

vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}

/** Color mixer: blend the two hue bands around this pixel's hue. */
vec3 applyHsl(vec3 c) {
  vec3 hsv = rgb2hsv(clamp(c, 0.0, 1.0));
  float hue = hsv.x * 360.0;
  vec3 adj = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = BAND_HUES[i];
    float b = BAND_HUES[i + 1];
    if (hue >= a && hue < b) {
      float t = (hue - a) / (b - a);
      t = t * t * (3.0 - 2.0 * t);
      adj = mix(uHsl[i], uHsl[(i + 1) % 8], t);
    }
  }
  // neutral grays have no hue; fade the effect in with saturation
  float w = smoothstep(0.02, 0.25, hsv.y);
  hsv.x = fract(hsv.x + adj.x * w / 360.0 + 1.0);
  hsv.y = clamp(hsv.y * (1.0 + adj.y * w), 0.0, 1.0);
  vec3 o = hsv2rgb(hsv); // HSV value is kept, so a hue shift doesn't turn colors muddy
  // luminance: darken by scaling, brighten toward white
  float l = adj.z * w;
  if (l < 0.0) o *= 1.0 + l * 0.6;
  else o += (1.0 - o) * l * 0.45;
  return o;
}

vec3 applyCurve(vec3 c) {
  vec3 t = clamp(c, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0;
  return vec3(texture(uCurve, vec2(t.r, 0.5)).r, texture(uCurve, vec2(t.g, 0.5)).g, texture(uCurve, vec2(t.b, 0.5)).b);
}

vec3 wbGain(float t, float m) {
  vec3 wb = vec3(exp(t * 0.35 + m * 0.12), exp(-m * 0.3), exp(-t * 0.35 + m * 0.12));
  return wb / dot(wb, LUMA); // keep overall brightness stable
}

float blurAmount(vec2 uv) {
  if (uFocusMode == 1) return 1.0 - texture(uFocusTex, uv).a;
  float dist = length((uv - uFocus.xy) * uSrcScale);
  return smoothstep(uFocus.z, uFocus.z * 2.2 + 0.05, dist);
}

float levels(float y, float bp, float wp) { return (y - bp) / max(wp - bp, 1e-4); }

void main() {
  vec2 d = (vUv - 0.5) * uCropSize;
  vec2 q = uCropCenter + vec2(uRot.x * d.x - uRot.y * d.y, uRot.y * d.x + uRot.x * d.y);
  vec2 o = q / uOrientSize;
  float L = max(uOrientSize.x, uOrientSize.y);
  vec2 lp = vec2(0.0);
  vec3 src;
  vec2 uv;
  if (uUseLens) {
    lp = lensWarp((q - uOrientSize * 0.5) / L);
    o = lp * L / uOrientSize + 0.5;
  }
  if (o.x < 0.0 || o.y < 0.0 || o.x > 1.0 || o.y > 1.0) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  uv = orientedToSource(o);
  src = texture(uSrc, uv).rgb;
  if (uUseLens && (uLensCA.x != 0.0 || uLensCA.y != 0.0)) {
    // chromatic aberration: red and blue are sampled at slightly different radii
    vec2 orr = clamp(lp * (1.0 + uLensCA.x) * L / uOrientSize + 0.5, 0.0, 1.0);
    vec2 ob = clamp(lp * (1.0 + uLensCA.y) * L / uOrientSize + 0.5, 0.0, 1.0);
    src.r = texture(uSrc, orientedToSource(orr)).r;
    src.b = texture(uSrc, orientedToSource(ob)).b;
  }
  if (uBypass) { outColor = vec4(src, 1.0); return; }

  // --- Lens blur: gather a bokeh-shaped disc, sharp where in focus ---
  float bokehMix = 0.0;
  if (uLensBlur > 0.0) {
    bokehMix = blurAmount(uv);
    float R = uLensBlur * bokehMix;
    float Rpx = R / min(uSrcTexel.x, uSrcTexel.y);
    if (Rpx > 0.6) {
      float lod = log2(max(1.0, Rpx * 3.2 / sqrt(48.0)));
      vec3 acc = vec3(0.0);
      float wsum = 0.0;
      for (int i = 0; i < 48; i++) {
        vec2 tuv = uv + uBokeh[i].xy * R / uSrcScale;
        vec3 s = pow(max(textureLod(uSrc, tuv, lod).rgb, 0.0), vec3(2.2));
        float l = max(s.r, max(s.g, s.b));
        float hi = max(l - 0.35, 0.0) / 0.65;
        // in-focus pixels must not bleed into the blurred background
        float w = uBokeh[i].z * (1.0 + uBokehBoost * 12.0 * hi * hi) * (0.03 + blurAmount(tuv));
        acc += s * w;
        wsum += w;
      }
      vec3 b = pow(acc / max(wsum, 1e-5), vec3(1.0 / 2.2));
      src = mix(src, b, smoothstep(0.6, 3.0, Rpx));
    }
  }

  // --- Masks: blend local adjustments into the global ones per pixel ---
  float exposure = uExposure, contrast = uContrast, highlights = uHighlights, shadows = uShadows;
  float whites = uWhites, blacks = uBlacks, temp = uTemp, tint = uTint;
  float saturation = uSaturation, clarity = uClarity, dehaze = uDehaze;
  float shown = 0.0;
  vec4 masksA = texture(uMaskTex0, uv);
  vec4 masksB = texture(uMaskTex1, uv);
  for (int i = 0; i < 8; i++) {
    if (!uMaskOn[i]) continue;
    float m = i < 4 ? masksA[i] : masksB[i - 4];
    if (uMaskInvert[i]) m = 1.0 - m;
    if (i == uShowMask) shown = m;
    exposure += m * uMaskAdj0[i].x;
    contrast += m * uMaskAdj0[i].y;
    highlights += m * uMaskAdj0[i].z;
    shadows += m * uMaskAdj0[i].w;
    whites += m * uMaskAdj1[i].x;
    blacks += m * uMaskAdj1[i].y;
    temp += m * uMaskAdj1[i].z;
    tint += m * uMaskAdj1[i].w;
    saturation += m * uMaskAdj2[i].x;
    clarity += m * uMaskAdj2[i].y;
    dehaze += m * uMaskAdj2[i].z;
  }
  contrast = clamp(contrast, -1.0, 1.0);
  saturation = max(saturation, -1.0);

  // --- Detail (in display space, before tone) ---
  if (uSharpen > 0.0) {
    vec3 n = texture(uSrc, uv + vec2(uSrcTexel.x, 0.0)).rgb
           + texture(uSrc, uv - vec2(uSrcTexel.x, 0.0)).rgb
           + texture(uSrc, uv + vec2(0.0, uSrcTexel.y)).rgb
           + texture(uSrc, uv - vec2(0.0, uSrcTexel.y)).rgb;
    float detail = dot(src - n * 0.25, LUMA);
    src += clamp(detail, -0.25, 0.25) * uSharpen * (1.0 - bokehMix);
  }
  if (uTexture != 0.0) {
    // texture: boost/soften fine-to-medium detail without touching edges as much as clarity
    vec3 coarse = textureLod(uSrc, uv, uTexLod).rgb;
    float td = dot(src - coarse, LUMA);
    src += clamp(td, -0.2, 0.2) * uTexture * (uTexture > 0.0 ? 1.2 : 0.8) * (1.0 - bokehMix);
  }
  vec3 blur = texture(uBlur, uv).rgb;
  float localDetail = dot(src - blur, LUMA) * (1.0 - bokehMix);

  // --- Dehaze (dark-channel style, uses local blurred haze estimate) ---
  if (dehaze != 0.0) {
    float haze = min(min(blur.r, blur.g), blur.b);
    if (dehaze > 0.0) {
      float t = dehaze * 0.75 * haze;
      src = (src - t) / max(1.0 - t, 0.15);
    } else {
      src = mix(src, vec3(0.75), -dehaze * 0.45);
    }
  }

  // --- White balance + exposure in linear light ---
  vec3 lin = toLinear(clamp(src, 0.0, 1.0));
  lin *= wbGain(temp, tint);
  lin *= exp2(exposure);
  if (uGlow > 0.0) {
    vec3 g = texture(uGlowTex, uv).rgb;
    if (uGlowMono) g = vec3(max(g.r, max(g.g, g.b)));
    g *= uGlowTint * uGlow * exp2(exposure);
    // rolls off instead of clipping, and leaves areas that are already white alone
    lin += (1.0 - exp(-g)) * (1.0 - clamp(lin, 0.0, 1.0));
  }
  if (uUseLens && uLensB.w != 0.0) lin *= 1.0 + uLensB.w * dot(lp, lp) * 2.5;
  vec3 c = toGamma(lin);

  // --- HDR look: compress highlights, open shadows, then bring back fine detail.
  // Kept to small-scale detail so it never draws halos around edges.
  if (uHdr > 0.0) {
    float yv = dot(c, LUMA);
    float comp = yv / (yv + 0.35) * 1.35;
    float target = mix(yv, comp, uHdr * 0.75);
    vec3 fine = textureLod(uSrc, uv, uTexLod + 1.0).rgb;
    float d = dot(src - fine, LUMA) * pow(exp2(exposure), 1.0 / 2.2);
    target += clamp(d, -0.15, 0.15) * uHdr * 1.6 * (1.0 - bokehMix);
    target = max(target, 0.0);
    if (target < yv) c *= target / max(yv, 1e-4);
    else c += target - yv;
    float ty = dot(c, LUMA);
    c = ty + (c - ty) * (1.0 + uHdr * 0.18);
  }

  // --- Tone (on perceptual luminance) ---
  float y = dot(c, LUMA);
  float y0 = y;

  // whites / blacks: masked levels
  float bp = -blacks * 0.12;
  float wp = 1.0 - whites * 0.25;
  float yl = levels(y, bp, wp);
  float wMask = smoothstep(0.2, 1.0, y);
  float bMask = 1.0 - smoothstep(0.0, 0.8, y);
  y += (yl - y) * clamp(wMask * step(0.0001, abs(whites)) + bMask * step(0.0001, abs(blacks)), 0.0, 1.0);

  // highlights
  float hMask = smoothstep(0.25, 1.0, y);
  if (highlights < 0.0) y += highlights * 0.35 * hMask * y;
  else y += highlights * 0.4 * hMask * (1.0 - clamp(y, 0.0, 1.0));

  // shadows
  float sMask = 1.0 - smoothstep(0.0, 0.75, y);
  y += shadows * 0.9 * sMask * clamp(y, 0.0, 1.0) * (1.0 - clamp(y, 0.0, 1.0));

  // contrast (S-curve around mid gray)
  float yc = clamp(y, 0.0, 1.0);
  if (contrast > 0.0) {
    float s = yc * yc * (3.0 - 2.0 * yc);
    y = mix(y, s, contrast);
  } else {
    y = mix(y, 0.5 + (y - 0.5) * 0.45, -contrast);
  }

  // clarity: local contrast, strongest in the midtones
  float mid = 1.0 - pow(2.0 * clamp(y, 0.0, 1.0) - 1.0, 2.0);
  y += clarity * 1.1 * localDetail * mid;

  // re-apply luminance change to color
  if (y < y0) c *= y / max(y0, 1e-4);
  else c += (y - y0);

  // --- Tone curve, color mixer ---
  if (uUseCurve) c = applyCurve(c);
  if (uUseHsl) c = applyHsl(c);
  // black & white after the mixer (so its luminance sliders shape the gray tones),
  // before grading (so grading split-tones the monochrome image)
  if (uMono > 0.5) c = vec3(clamp(dot(c, LUMA), 0.0, 1.0));
  if (uUseGrade) {
    float gy = clamp(dot(c, LUMA), 0.0, 1.0);
    float pivot = uGradeShape.x;
    float width = uGradeShape.y;
    float ws = 1.0 - smoothstep(pivot - width, pivot, gy);
    float wh = smoothstep(pivot, pivot + width, gy);
    float wm = clamp(1.0 - ws - wh, 0.0, 1.0);
    vec4 tone = uGrade[0] * ws + uGrade[1] * wm + uGrade[2] * wh + uGrade[3];
    c += tone.rgb * 0.4;
    c += tone.a * 0.25 * (tone.a > 0.0 ? (1.0 - c) : c);
  }

  // --- Saturation / vibrance ---
  float yy = dot(c, LUMA);
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float sat = mx - mn;
  float vib = uVibrance > 0.0 ? uVibrance * (1.0 - clamp(sat, 0.0, 1.0)) * 1.2 : uVibrance;
  c = yy + (c - yy) * max(0.0, 1.0 + vib);
  c = yy + (c - yy) * max(0.0, 1.0 + saturation);
  if (clarity > 0.0) c = yy + (c - yy) * (1.0 + clarity * 0.08); // clarity adds a touch of punch

  // --- Vignette ---
  if (uVignette != 0.0) {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p) / 1.4142;
    float m = smoothstep(0.3, 1.05, r);
    if (uVignette < 0.0) c *= 1.0 + uVignette * m * 0.95;
    else c += (1.0 - c) * uVignette * m * 0.85;
  }

  // --- Grain (size independent of resolution) ---
  if (uGrain > 0.0) {
    float scale = max(uOutSize.x, uOutSize.y) / 1400.0;
    vec2 gp = floor(vUv * uOutSize / max(scale, 1.0));
    float n = hash(gp) + hash(gp + 0.5) - 1.0;
    float gy = dot(c, LUMA);
    c += n * uGrain * 0.16 * (0.4 + 0.6 * (1.0 - abs(2.0 * gy - 1.0)));
  }

  // a hint of noise keeps wide glows on dark photos from showing bands
  if (uGlow > 0.0) c += (hash(gl_FragCoord.xy * 0.37) - 0.5) / 255.0;

  if (uShowMask >= 0) c = mix(c, vec3(1.0, 0.18, 0.12), shown * 0.6);

  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`
