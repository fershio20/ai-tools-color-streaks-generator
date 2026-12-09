/**
 * GLSL ES 3.0 sources for the streak engine.
 *
 * Pipeline per frame:
 *   1. fade   – previous accumulation × persistence into the new HDR target (long-exposure trails)
 *   2. streak – instanced ribbons, several sub-frame time samples for motion blur
 *   3. bloom  – soft-threshold prefilter, dual-Kawase down / up chain
 *   4. final  – chromatic aberration, exposure, ACES tone map, background, vignette, grain, sRGB
 */

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
  vec2 p = P[gl_VertexID];
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export const FADE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_mul;
out vec4 o;
void main() { o = texture(u_tex, v_uv) * u_mul; }`;

export const STREAK_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_vert;   // x: position along streak 0..1, y: side -1..1
layout(location = 1) in vec4 a_r0;     // lane, start phase, speed rand, length rand
layout(location = 2) in vec4 a_r1;     // width rand, palette index, wave phase, depth

uniform vec2 u_res;
uniform vec2 u_center;
uniform float u_time;
uniform int u_mode;
uniform float u_len, u_width, u_taper, u_softness, u_depth;
uniform int u_fade;
uniform float u_speed, u_vary, u_angle, u_spread, u_accel;
uniform float u_curve, u_wave, u_freq, u_waveSpd;
uniform vec3 u_pal[8];
uniform int u_palN;
uniform int u_colorBy;
uniform float u_intensity, u_opacity, u_unit;

out vec3 v_col;
out vec3 v_base;
out float v_side;
out float v_a;

const float TAU = 6.28318530718;
float g_wscale;

float prof(float f) {
  if (u_fade == 1) return sin(3.14159265 * f);
  if (u_fade == 2) return clamp(min(f * 10.0, (1.0 - f) * 10.0), 0.0, 1.0);
  return pow(f, 1.4);
}

vec3 palAt(float f) {
  float x = clamp(f, 0.0, 0.9999) * float(u_palN - 1);
  int i = int(floor(x));
  return mix(u_pal[i], u_pal[min(i + 1, u_palN - 1)], fract(x));
}

vec2 pathPos(float f, float spd, float L, float D) {
  if (u_mode == 1) {
    float R = D * 0.75;
    float ph = fract(a_r0.y + u_time * spd * 0.18);
    float rh = pow(ph, u_accel) * R * 1.15;
    float len = L * 0.6 * pow(ph, 0.8);
    float r = max(0.0, rh - len * (1.0 - f));
    float ang = a_r0.x * TAU + u_curve * r / R * 2.0
              + u_wave * 4.0 * sin(r / R * u_freq * TAU + u_time * u_waveSpd * 3.0 + a_r1.z);
    g_wscale = 0.15 + 1.25 * ph;
    return u_center + vec2(cos(ang), sin(ang)) * r;
  }
  float span = D + L;
  float sh = mod(a_r0.y * span + u_time * spd * D * 0.25, span) - D * 0.5;
  float c0 = (a_r0.x - 0.5) * D * u_spread;
  float a = sh - L * (1.0 - f);
  float c = c0 + u_wave * D * sin(a / D * u_freq * TAU + u_time * u_waveSpd * 2.0 + a_r1.z)
          + u_curve * (a / D) * (a / D) * D * 1.2;
  float th = radians(u_angle);
  vec2 dir = vec2(cos(th), sin(th));
  g_wscale = 1.0;
  return u_center + dir * a + vec2(-dir.y, dir.x) * c;
}

void main() {
  float D = length(u_res);
  float dz = 1.0 - u_depth * (1.0 - a_r1.w);              // 1 = in focus / near, lower = far
  float spd = u_speed * (1.0 - u_vary * 0.5 + u_vary * a_r0.z) * (0.35 + 0.65 * dz);
  float L = u_len * D * a_r0.w;
  float f = a_vert.x;

  vec2 p = pathPos(f, spd, L, D);
  float ws = g_wscale;
  float e = 1.0 / 48.0;
  vec2 tng = pathPos(min(f + e, 1.0), spd, L, D) - pathPos(max(f - e, 0.0), spd, L, D);
  float tl = length(tng);
  tng = tl > 1e-4 ? tng / tl : vec2(1.0, 0.0);
  vec2 nrm = vec2(-tng.y, tng.x);

  float pr = prof(f);
  float w = u_width * u_unit * a_r1.x * ws * (0.3 + 0.7 * dz) * (1.0 - u_taper + u_taper * pr);
  float defocus = 1.0 + (1.0 - dz) * 3.0;                  // far streaks spread out softly
  float wd = max(w * defocus, 1.25);                       // never thinner than ~1px: avoids aliasing
  float energy = w / wd;                                   // keep total light constant when spread
  float halfW = wd * 0.5 * (1.0 + u_softness * 2.0) + 1.0;

  v_side = a_vert.y * halfW / (wd * 0.5);
  vec3 col = u_colorBy == 0 ? u_pal[int(a_r1.y) % u_palN]
           : u_colorBy == 1 ? palAt(f * 0.8 + a_r0.x * 0.2)
           : palAt(a_r0.x);
  v_base = col;
  v_col = col * u_intensity * energy * (0.25 + 0.75 * dz);
  v_a = tl < 0.01 ? 0.0 : pr * u_opacity * min(1.0, energy * 1.5);

  vec2 pos = p + nrm * a_vert.y * halfW;
  vec2 clip = pos / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const STREAK_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 v_col;
in vec3 v_base;
in float v_side;
in float v_a;
uniform float u_softness, u_coreHeat, u_weight;
uniform int u_blend;
out vec4 o;
void main() {
  float k = 2.2 / (1.0 + u_softness * 3.0);
  float s2 = v_side * v_side;
  float fall = exp(-s2 * k);
  if (u_blend == 1) {                                     // ink: premultiplied "over"
    float a = clamp(fall * v_a, 0.0, 1.0) * u_weight;
    o = vec4(v_base * a, a);
    return;
  }
  float core = exp(-s2 * k * 7.0);                       // white-hot centre line
  float lum = dot(v_col, vec3(0.2126, 0.7152, 0.0722));
  vec3 c = v_col * fall + vec3(core * u_coreHeat * lum);
  o = vec4(c * v_a * u_weight, fall * v_a * u_weight);
}`;

export const PREFILTER_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel;
uniform float u_threshold;
out vec4 o;
void main() {
  vec3 c = (texture(u_tex, v_uv + u_texel * vec2(-0.5, -0.5)).rgb
          + texture(u_tex, v_uv + u_texel * vec2( 0.5, -0.5)).rgb
          + texture(u_tex, v_uv + u_texel * vec2(-0.5,  0.5)).rgb
          + texture(u_tex, v_uv + u_texel * vec2( 0.5,  0.5)).rgb) * 0.25;
  float br = max(c.r, max(c.g, c.b));
  float knee = max(u_threshold * 0.5, 1e-4);
  float soft = clamp(br - u_threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee);
  o = vec4(c * max(soft, br - u_threshold) / max(br, 1e-4), 1.0);
}`;

export const DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel;
out vec4 o;
void main() {
  vec2 h = u_texel * 0.5;
  vec4 s = texture(u_tex, v_uv) * 4.0;
  s += texture(u_tex, v_uv - h);
  s += texture(u_tex, v_uv + h);
  s += texture(u_tex, v_uv + vec2(h.x, -h.y));
  s += texture(u_tex, v_uv - vec2(h.x, -h.y));
  o = s / 8.0;
}`;

export const UP_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel;
uniform float u_gain;
out vec4 o;
void main() {
  vec2 h = u_texel * 0.5;
  vec4 s = texture(u_tex, v_uv + vec2(-h.x * 2.0, 0.0));
  s += texture(u_tex, v_uv + vec2(-h.x, h.y)) * 2.0;
  s += texture(u_tex, v_uv + vec2(0.0, h.y * 2.0));
  s += texture(u_tex, v_uv + vec2(h.x, h.y)) * 2.0;
  s += texture(u_tex, v_uv + vec2(h.x * 2.0, 0.0));
  s += texture(u_tex, v_uv + vec2(h.x, -h.y)) * 2.0;
  s += texture(u_tex, v_uv + vec2(0.0, -h.y * 2.0));
  s += texture(u_tex, v_uv + vec2(-h.x, -h.y)) * 2.0;
  o = s / 12.0 * u_gain;
}`;

export const FINAL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_scene;
uniform sampler2D u_bloom;
uniform float u_bloomAmt, u_exposure, u_chroma, u_grain, u_vignette, u_time;
uniform vec3 u_bg0, u_bg1;
uniform int u_transparent;
uniform int u_blend;
out vec4 o;

vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

void main() {
  vec2 d = v_uv - 0.5;
  vec2 off = d * u_chroma * 0.025;
  vec4 sc = texture(u_scene, v_uv);
  vec3 c = vec3(texture(u_scene, v_uv + off).r, sc.g, texture(u_scene, v_uv - off).b);
  float a = clamp(sc.a, 0.0, 1.0);
  vec3 bl = texture(u_bloom, v_uv).rgb * u_bloomAmt;
  float vig = 1.0 - u_vignette * smoothstep(0.25, 0.95, length(d * vec2(1.15, 1.0)) * 1.35);
  vec3 bg = mix(u_bg0, u_bg1, v_uv.y < 0.0 ? 0.0 : 1.0 - v_uv.y);
  float n = (hash(gl_FragCoord.xy + fract(u_time * 7.13) * 91.7) - 0.5) * u_grain * 0.12;

  vec3 rgb; float alpha;
  if (u_blend == 1) {
    vec3 ink = c * u_exposure + bl * 0.5;               // premultiplied, already in 0..1
    if (u_transparent == 1) { rgb = ink * vig; alpha = a * vig; }
    else { rgb = (ink + bg * (1.0 - a)) * vig; alpha = 1.0; }
  } else {
    vec3 tm = aces((c + bl) * u_exposure);
    if (u_transparent == 1) {
      tm *= vig;
      rgb = tm;
      alpha = clamp(max(max(tm.r, tm.g), tm.b), 0.0, 1.0);
    } else {
      rgb = (1.0 - (1.0 - bg) * (1.0 - tm)) * vig;      // screen the light over the backdrop
      alpha = 1.0;
    }
  }

  if (u_transparent == 1) {
    if (alpha < 1e-4) { o = vec4(0.0); return; }
    vec3 straight = clamp(rgb / alpha + n, 0.0, 1.0);
    o = vec4(toSrgb(straight) * alpha, alpha);
  } else {
    o = vec4(toSrgb(clamp(rgb + n, 0.0, 1.0)), 1.0);
  }
}`;
