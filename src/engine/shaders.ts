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
uniform vec3 uWB;           // per-channel white balance gain (linear)
uniform float uVibrance;
uniform float uSaturation;
uniform float uClarity;
uniform float uDehaze;
uniform float uSharpen;
uniform float uVignette;
uniform float uGrain;
uniform vec2 uOutSize;      // output size in px (for grain/vignette aspect)
uniform bool uBypass;       // show original colors (geometry still applied)
uniform sampler2D uCurve;   // 256x1 LUT, master + per-channel tone curves
uniform bool uUseCurve;
uniform vec3 uHsl[8];       // per band: hue shift (deg), saturation, luminance (-1..1)
uniform bool uUseHsl;

out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toGamma(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }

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

float levels(float y, float bp, float wp) { return (y - bp) / max(wp - bp, 1e-4); }

void main() {
  vec2 d = (vUv - 0.5) * uCropSize;
  vec2 q = uCropCenter + vec2(uRot.x * d.x - uRot.y * d.y, uRot.y * d.x + uRot.x * d.y);
  vec2 o = q / uOrientSize;
  if (o.x < 0.0 || o.y < 0.0 || o.x > 1.0 || o.y > 1.0) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 uv = orientedToSource(o);
  vec3 src = texture(uSrc, uv).rgb;
  if (uBypass) { outColor = vec4(src, 1.0); return; }

  // --- Detail (in display space, before tone) ---
  if (uSharpen > 0.0) {
    vec3 n = texture(uSrc, uv + vec2(uSrcTexel.x, 0.0)).rgb
           + texture(uSrc, uv - vec2(uSrcTexel.x, 0.0)).rgb
           + texture(uSrc, uv + vec2(0.0, uSrcTexel.y)).rgb
           + texture(uSrc, uv - vec2(0.0, uSrcTexel.y)).rgb;
    float detail = dot(src - n * 0.25, LUMA);
    src += clamp(detail, -0.25, 0.25) * uSharpen;
  }
  vec3 blur = texture(uBlur, uv).rgb;
  float localDetail = dot(src - blur, LUMA);

  // --- Dehaze (dark-channel style, uses local blurred haze estimate) ---
  if (uDehaze != 0.0) {
    float haze = min(min(blur.r, blur.g), blur.b);
    if (uDehaze > 0.0) {
      float t = uDehaze * 0.75 * haze;
      src = (src - t) / max(1.0 - t, 0.15);
    } else {
      src = mix(src, vec3(0.75), -uDehaze * 0.45);
    }
  }

  // --- White balance + exposure in linear light ---
  vec3 lin = toLinear(clamp(src, 0.0, 1.0));
  lin *= uWB;
  lin *= exp2(uExposure);
  vec3 c = toGamma(lin);

  // --- Tone (on perceptual luminance) ---
  float y = dot(c, LUMA);
  float y0 = y;

  // whites / blacks: masked levels
  float bp = -uBlacks * 0.12;
  float wp = 1.0 - uWhites * 0.25;
  float yl = levels(y, bp, wp);
  float wMask = smoothstep(0.2, 1.0, y);
  float bMask = 1.0 - smoothstep(0.0, 0.8, y);
  y += (yl - y) * clamp(wMask * step(0.0001, abs(uWhites)) + bMask * step(0.0001, abs(uBlacks)), 0.0, 1.0);

  // highlights
  float hMask = smoothstep(0.25, 1.0, y);
  if (uHighlights < 0.0) y += uHighlights * 0.35 * hMask * y;
  else y += uHighlights * 0.4 * hMask * (1.0 - clamp(y, 0.0, 1.0));

  // shadows
  float sMask = 1.0 - smoothstep(0.0, 0.75, y);
  y += uShadows * 0.9 * sMask * clamp(y, 0.0, 1.0) * (1.0 - clamp(y, 0.0, 1.0));

  // contrast (S-curve around mid gray)
  float yc = clamp(y, 0.0, 1.0);
  if (uContrast > 0.0) {
    float s = yc * yc * (3.0 - 2.0 * yc);
    y = mix(y, s, uContrast);
  } else {
    y = mix(y, 0.5 + (y - 0.5) * 0.45, -uContrast);
  }

  // clarity: local contrast, strongest in the midtones
  float mid = 1.0 - pow(2.0 * clamp(y, 0.0, 1.0) - 1.0, 2.0);
  y += uClarity * 1.1 * localDetail * mid;

  // re-apply luminance change to color
  if (y < y0) c *= y / max(y0, 1e-4);
  else c += (y - y0);

  // --- Tone curve, color mixer ---
  if (uUseCurve) c = applyCurve(c);
  if (uUseHsl) c = applyHsl(c);

  // --- Saturation / vibrance ---
  float yy = dot(c, LUMA);
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float sat = mx - mn;
  float vib = uVibrance > 0.0 ? uVibrance * (1.0 - clamp(sat, 0.0, 1.0)) * 1.2 : uVibrance;
  c = yy + (c - yy) * max(0.0, 1.0 + vib);
  c = yy + (c - yy) * max(0.0, 1.0 + uSaturation);
  if (uClarity > 0.0) c = yy + (c - yy) * (1.0 + uClarity * 0.08); // clarity adds a touch of punch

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

  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`
