import { PALETTES, type Params } from '../params';

export type RGB = [number, number, number];

/** Palette entry after the hue / saturation / lightness adjustments, as HSL. */
export function adjustedHsl(p: Params, i: number): RGB {
  const pal = PALETTES[p.palette] ?? PALETTES.sunset;
  const c = pal[((i % pal.length) + pal.length) % pal.length];
  const h = (((c[0] + p.hueShift) % 360) + 360) % 360;
  return [h, Math.min(100, c[1] * p.sat), Math.max(0, Math.min(100, c[2] + p.light))];
}

export function hslCss([h, s, l]: RGB): string {
  return `hsl(${h.toFixed(1)} ${s.toFixed(1)}% ${l.toFixed(1)}%)`;
}

export function hslToSrgb(h: number, s: number, l: number): RGB {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

export function srgbToLinear(c: RGB): RGB {
  return [toLinear(c[0]), toLinear(c[1]), toLinear(c[2])];
}

export function hexToLinear(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return srgbToLinear([(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]);
}

/** Linear-light palette, packed for a vec3[8] uniform. */
export function paletteLinear(p: Params): { data: Float32Array; count: number } {
  const pal = PALETTES[p.palette] ?? PALETTES.sunset;
  const count = Math.min(8, pal.length);
  const data = new Float32Array(8 * 3);
  for (let i = 0; i < count; i++) {
    const [h, s, l] = adjustedHsl(p, i);
    data.set(srgbToLinear(hslToSrgb(h, s, l)), i * 3);
  }
  return { data, count };
}
