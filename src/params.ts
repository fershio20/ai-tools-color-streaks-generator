export type Mode = 'flow' | 'warp';
export type Fade = 'comet' | 'bell' | 'flat';
export type ColorBy = 'streak' | 'length' | 'lane';
export type Blend = 'light' | 'ink';
export type Bg = 'transparent' | 'night' | 'black' | 'plum' | 'paper';

export interface Params {
  mode: Mode;
  count: number;
  len: number;
  width: number;
  taper: number;
  fade: Fade;
  softness: number;
  depth: number;
  speed: number;
  vary: number;
  angle: number;
  spread: number;
  accel: number;
  curve: number;
  wave: number;
  freq: number;
  waveSpd: number;
  palette: string;
  hueShift: number;
  sat: number;
  light: number;
  colorBy: ColorBy;
  intensity: number;
  opacity: number;
  coreHeat: number;
  blend: Blend;
  bloom: number;
  bloomRadius: number;
  threshold: number;
  exposure: number;
  motionBlur: number;
  chroma: number;
  persist: number;
  grain: number;
  vignette: number;
  bg: Bg;
  renderScale: number;
  seed: number;
  x: number;
  y: number;
}

/** HSL triples (h 0-360, s 0-100, l 0-100), authored in sRGB. */
export const PALETTES: Record<string, [number, number, number][]> = {
  sunset: [[350, 90, 60], [15, 95, 58], [35, 100, 60], [290, 70, 60], [260, 80, 65]],
  neon: [[320, 100, 60], [190, 100, 55], [90, 100, 55], [50, 100, 55], [270, 100, 65]],
  aurora: [[150, 90, 55], [170, 85, 50], [200, 90, 60], [280, 70, 65], [130, 80, 60]],
  ocean: [[195, 90, 50], [210, 90, 60], [180, 80, 55], [230, 70, 70], [170, 60, 75]],
  'tail lights': [[0, 95, 55], [10, 100, 50], [35, 100, 60], [45, 30, 92], [0, 0, 100]],
  candy: [[340, 85, 75], [200, 85, 75], [50, 95, 72], [160, 70, 70], [280, 75, 78]],
  fire: [[0, 95, 50], [20, 100, 55], [40, 100, 55], [55, 100, 70], [10, 90, 40]],
  ice: [[200, 60, 90], [210, 90, 70], [190, 100, 60], [230, 80, 80], [0, 0, 100]],
  mono: [[220, 10, 95], [220, 10, 75], [220, 10, 55], [220, 10, 85], [220, 10, 65]],
};

export const BACKGROUNDS: Record<Exclude<Bg, 'transparent'>, [string, string]> = {
  night: ['#05070d', '#0c1224'],
  black: ['#000000', '#050506'],
  plum: ['#160a1c', '#2a0f2a'],
  paper: ['#f7f3ec', '#ece5d8'],
};

export const MAX_STREAKS = 4000;

export type Control =
  | { kind: 'range'; key: keyof Params; label: string; min: number; max: number; step: number; unit?: string }
  | { kind: 'select'; key: keyof Params; label: string; options: string[] };

const r = (key: keyof Params, label: string, min: number, max: number, step: number, unit?: string): Control =>
  ({ kind: 'range', key, label, min, max, step, unit });
const s = (key: keyof Params, label: string, options: string[]): Control => ({ kind: 'select', key, label, options });

export const SCHEMA: [string, Control[]][] = [
  ['Streaks', [
    s('mode', 'Mode', ['flow', 'warp']),
    r('count', 'Count', 1, MAX_STREAKS, 1),
    r('len', 'Length', 0.02, 1.5, 0.01),
    r('width', 'Width', 0.5, 120, 0.5, 'px'),
    r('taper', 'Taper', 0, 1, 0.01),
    s('fade', 'Fade', ['comet', 'bell', 'flat']),
    r('softness', 'Softness', 0, 1, 0.01),
    r('depth', 'Depth of field', 0, 1, 0.01),
  ]],
  ['Motion', [
    r('speed', 'Speed', 0, 3, 0.01),
    r('vary', 'Speed variance', 0, 1, 0.01),
    r('angle', 'Angle', -180, 180, 1, '°'),
    r('spread', 'Spread', 0.05, 1.5, 0.01),
    r('accel', 'Warp accel', 1, 4, 0.1),
    r('motionBlur', 'Motion blur', 0, 1, 0.01),
  ]],
  ['Shape', [
    r('curve', 'Curve', -1, 1, 0.01),
    r('wave', 'Wave', 0, 0.3, 0.005),
    r('freq', 'Wave freq', 0.2, 6, 0.1),
    r('waveSpd', 'Wave speed', 0, 3, 0.01),
  ]],
  ['Colour', [
    s('palette', 'Palette', Object.keys(PALETTES)),
    r('hueShift', 'Hue shift', -180, 180, 1, '°'),
    r('sat', 'Saturation', 0, 1.5, 0.01),
    r('light', 'Lightness', -30, 30, 1),
    s('colorBy', 'Colour by', ['streak', 'length', 'lane']),
    s('blend', 'Blend', ['light', 'ink']),
    r('intensity', 'Intensity', 0, 6, 0.01),
    r('opacity', 'Opacity', 0, 1, 0.01),
    r('coreHeat', 'Hot core', 0, 2, 0.01),
  ]],
  ['Lens', [
    r('exposure', 'Exposure', 0.1, 4, 0.01),
    r('bloom', 'Bloom', 0, 3, 0.01),
    r('bloomRadius', 'Bloom radius', 0, 1, 0.01),
    r('threshold', 'Bloom threshold', 0, 2, 0.01),
    r('chroma', 'Chromatic aberration', 0, 1, 0.01),
    r('grain', 'Film grain', 0, 1, 0.01),
    r('vignette', 'Vignette', 0, 1, 0.01),
  ]],
  ['Scene', [
    s('bg', 'Background', ['transparent', 'night', 'black', 'plum', 'paper']),
    r('persist', 'Trail persistence', 0, 0.97, 0.01),
    r('renderScale', 'Render scale', 0.5, 1, 0.05),
    r('seed', 'Seed', 1, 999, 1),
  ]],
];

export const BASE: Params = {
  mode: 'flow', count: 400, len: 0.4, width: 3, taper: 0.7, fade: 'comet', softness: 0.35, depth: 0.4,
  speed: 1, vary: 0.5, angle: 0, spread: 1, accel: 2, curve: 0, wave: 0, freq: 1.5, waveSpd: 0.5,
  palette: 'sunset', hueShift: 0, sat: 1, light: 0, colorBy: 'streak', intensity: 1.6, opacity: 0.9, coreHeat: 0.6,
  blend: 'light', bloom: 0.9, bloomRadius: 0.7, threshold: 0.6, exposure: 1, motionBlur: 0.4, chroma: 0.2,
  persist: 0, grain: 0.15, vignette: 0.45, bg: 'night', renderScale: 1, seed: 11, x: 0.5, y: 0.5,
};

export const PRESETS: [string, Partial<Params>][] = [
  ['Light trails', { count: 320, len: 0.55, width: 2.5, taper: 0.5, fade: 'comet', depth: 0.6, speed: 1.2, vary: 0.6, angle: -8, spread: 0.55, curve: 0.35, wave: 0.01, palette: 'tail lights', colorBy: 'streak', intensity: 1.0, opacity: 0.95, coreHeat: 0.7, bloom: 1.0, threshold: 0.6, persist: 0.3, motionBlur: 0.6, bg: 'night' }],
  ['Warp speed', { mode: 'warp', count: 1800, len: 0.35, width: 2, taper: 0.9, fade: 'comet', depth: 0.7, speed: 1.4, vary: 0.7, accel: 2.4, palette: 'ice', colorBy: 'length', intensity: 2.4, opacity: 1, coreHeat: 1.2, bloom: 1.1, chroma: 0.6, persist: 0.2, motionBlur: 0.8, bg: 'black' }],
  ['Aurora ribbons', { count: 40, len: 1.5, width: 40, taper: 0.3, fade: 'bell', softness: 0.9, depth: 0.5, speed: 0.06, vary: 0.3, angle: -4, spread: 0.7, curve: -0.2, wave: 0.14, freq: 1.3, waveSpd: 0.45, palette: 'aurora', colorBy: 'length', intensity: 0.5, opacity: 0.3, coreHeat: 0.1, bloom: 1.4, bloomRadius: 0.9, threshold: 0.2, motionBlur: 0, persist: 0, bg: 'night', grain: 0.12 }],
  ['Neon rain', { count: 700, len: 0.16, width: 2, taper: 0.8, fade: 'comet', depth: 0.8, speed: 1.8, vary: 0.8, angle: 90, spread: 1.2, palette: 'neon', colorBy: 'streak', intensity: 2.6, opacity: 1, coreHeat: 0.8, bloom: 1, persist: 0.3, motionBlur: 0.7, bg: 'black' }],
  ['Silk swoosh', { count: 14, len: 1.2, width: 110, taper: 0.6, fade: 'bell', softness: 0.45, depth: 0.3, speed: 0.12, vary: 0.4, angle: -28, spread: 0.6, curve: 0.7, wave: 0.05, freq: 0.8, waveSpd: 0.3, palette: 'sunset', sat: 1.1, light: -8, colorBy: 'length', blend: 'ink', opacity: 0.7, bloom: 0, chroma: 0, persist: 0, motionBlur: 0, bg: 'paper', grain: 0.3, vignette: 0.2 }],
];

/** Accept only known keys with the right type, so pasted or stored JSON can't break the engine. */
export function sanitize(input: unknown): Params {
  const out: Params = { ...BASE };
  if (!input || typeof input !== 'object') return out;
  const src = input as Record<string, unknown>;
  const ranges = new Map<string, Control>();
  for (const [, items] of SCHEMA) for (const c of items) ranges.set(c.key, c);
  for (const key of Object.keys(BASE) as (keyof Params)[]) {
    const v = src[key];
    const c = ranges.get(key);
    if (typeof BASE[key] === 'number' && typeof v === 'number' && Number.isFinite(v)) {
      const n = c && c.kind === 'range' ? Math.min(c.max, Math.max(c.min, v)) : Math.min(1, Math.max(0, v));
      (out as unknown as Record<string, unknown>)[key] = n;
    } else if (typeof BASE[key] === 'string' && typeof v === 'string' && c?.kind === 'select' && c.options.includes(v)) {
      (out as unknown as Record<string, unknown>)[key] = v;
    }
  }
  return out;
}

export function randomParams(prev: Params): Params {
  const rnd = Math.random;
  const q = (a: number, b: number, d = 2) => +(a + (b - a) * rnd()).toFixed(d);
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  const ribbon = rnd() < 0.3;
  const ink = prev.bg === 'paper' || (ribbon && rnd() < 0.25);
  return sanitize({
    ...prev,
    mode: !ribbon && rnd() < 0.25 ? 'warp' : 'flow',
    count: ribbon ? Math.round(q(8, 50)) : Math.round(q(150, 2000)),
    len: ribbon ? q(0.8, 1.5) : q(0.08, 0.7),
    width: ribbon ? Math.round(q(20, 90)) : q(1, 5, 1),
    taper: q(0.2, 1), fade: ribbon ? 'bell' : pick(['comet', 'comet', 'flat']),
    softness: ribbon ? q(0.6, 1) : q(0.1, 0.6), depth: q(0, 0.9),
    speed: ribbon ? q(0.03, 0.2) : q(0.4, 2), vary: q(0, 0.9),
    angle: pick([0, 0, -10, 15, 90, -30, 45, Math.round(q(-180, 180))]),
    spread: q(0.3, 1.3), curve: q(-0.6, 0.6), wave: rnd() < 0.5 ? q(0, 0.18, 3) : 0,
    freq: q(0.5, 4, 1), waveSpd: q(0, 1.5),
    palette: pick(Object.keys(PALETTES)), hueShift: rnd() < 0.3 ? Math.round(q(-90, 90)) : 0,
    colorBy: pick(['streak', 'length', 'lane']),
    blend: ink ? 'ink' : 'light',
    intensity: ribbon ? q(0.3, 0.9) : q(1.2, 3), opacity: ribbon ? q(0.2, 0.45) : q(0.7, 1),
    coreHeat: q(0, 1.4), bloom: q(0.3, 1.6), chroma: q(0, 0.6), motionBlur: q(0, 0.9),
    persist: rnd() < 0.4 ? q(0.2, 0.7) : 0,
    seed: 1 + Math.floor(rnd() * 999),
  });
}
