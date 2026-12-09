import { BACKGROUNDS, MAX_STREAKS, type Params } from '../params';
import { hexToLinear, paletteLinear } from './color';
import * as S from './shaders';

interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }
interface Program { prog: WebGLProgram; u: (name: string) => WebGLUniformLocation | null }

export interface EngineStats { fps: number; width: number; height: number; hdr: boolean }

const SEGMENTS = 48;
const BLOOM_LEVELS = 6;

function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * WebGL2 HDR streak renderer. Owns its canvas size and animation loop;
 * React only feeds it parameters.
 */
export class StreakEngine {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private hdr: boolean;
  private p!: Params;
  private progs!: Record<'fade' | 'streak' | 'prefilter' | 'down' | 'up' | 'final', Program>;
  private emptyVao!: WebGLVertexArrayObject;
  private streakVao!: WebGLVertexArrayObject;
  private instBuf!: WebGLBuffer;
  private accum: Target[] = [];
  private mips: Target[] = [];
  private cur = 0;
  private seed = -1;
  private needsClear = true;
  private width = 0;
  private height = 0;
  private fixedSize: [number, number] | null = null;
  private raf = 0;
  private last = 0;
  private frames = 0;
  private fpsT = 0;
  private ro: ResizeObserver;
  time = 3;
  paused = false;
  onStats?: (s: EngineStats) => void;

  constructor(canvas: HTMLCanvasElement, params: Params) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float');
    this.p = params;
    this.init();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
  }

  // ---------- setup ----------
  private compile(vs: string, fs: string): Program {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link error');
    const cache = new Map<string, WebGLUniformLocation | null>();
    return {
      prog,
      u: (name) => {
        if (!cache.has(name)) cache.set(name, gl.getUniformLocation(prog, name));
        return cache.get(name)!;
      },
    };
  }

  private init() {
    const gl = this.gl;
    this.progs = {
      fade: this.compile(S.FULLSCREEN_VS, S.FADE_FS),
      streak: this.compile(S.STREAK_VS, S.STREAK_FS),
      prefilter: this.compile(S.FULLSCREEN_VS, S.PREFILTER_FS),
      down: this.compile(S.FULLSCREEN_VS, S.DOWN_FS),
      up: this.compile(S.FULLSCREEN_VS, S.UP_FS),
      final: this.compile(S.FULLSCREEN_VS, S.FINAL_FS),
    };
    this.emptyVao = gl.createVertexArray()!;

    // ribbon template: a triangle strip along the streak
    const strip = new Float32Array((SEGMENTS + 1) * 4);
    for (let i = 0; i <= SEGMENTS; i++) strip.set([i / SEGMENTS, -1, i / SEGMENTS, 1], i * 4);
    this.streakVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.streakVao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, strip, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.instBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_STREAKS * 8 * 4, gl.DYNAMIC_DRAW);
    for (const [loc, off] of [[1, 0], [2, 16]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    this.uploadSeed();
  }

  private uploadSeed() {
    const r = rng(this.p.seed * 7919 + 17);
    const d = new Float32Array(MAX_STREAKS * 8);
    for (let i = 0; i < MAX_STREAKS; i++) {
      // lane, phase, speed, length | width, palette index, wave phase, depth
      d.set([r(), r(), r(), 0.5 + r() * 0.8, 0.5 + r(), Math.floor(r() * 8), r() * Math.PI * 2, r()], i * 8);
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
    this.seed = this.p.seed;
  }

  private target(w: number, h: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }

  private freeTargets() {
    for (const t of [...this.accum, ...this.mips]) {
      this.gl.deleteTexture(t.tex);
      this.gl.deleteFramebuffer(t.fbo);
    }
    this.accum = [];
    this.mips = [];
  }

  private resize() {
    let w: number, h: number;
    if (this.fixedSize) [w, h] = this.fixedSize;
    else {
      const dpr = Math.min(2, window.devicePixelRatio || 1) * this.p.renderScale;
      w = Math.max(2, Math.round(this.canvas.clientWidth * dpr));
      h = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    }
    if (w === this.width && h === this.height && this.accum.length) return;
    this.width = w; this.height = h;
    this.canvas.width = w; this.canvas.height = h;
    this.freeTargets();
    this.accum = [this.target(w, h), this.target(w, h)];
    let mw = w, mh = h;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1);
      this.mips.push(this.target(mw, mh));
      if (mw <= 4 || mh <= 4) break;
    }
    this.needsClear = true;
    if (this.paused) this.render();
  }

  // ---------- public API ----------
  setParams(p: Params) {
    const prev = this.p;
    this.p = p;
    if (p.seed !== this.seed) this.uploadSeed();
    if (prev.mode !== p.mode || prev.blend !== p.blend || prev.bg !== p.bg) this.needsClear = true;
    if (prev.renderScale !== p.renderScale) this.resize();
    if (this.paused) { this.needsClear = true; this.render(); }
  }

  setPaused(v: boolean) { this.paused = v; }

  start() {
    const loop = (now: number) => {
      const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
      this.last = now;
      if (!this.paused) { this.time += dt; this.render(); }
      this.frames++;
      if (now - this.fpsT > 500) {
        this.onStats?.({ fps: Math.round((this.frames * 1000) / (now - this.fpsT)), width: this.width, height: this.height, hdr: this.hdr });
        this.frames = 0; this.fpsT = now;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.freeTargets();
  }

  /** Render one still at any size, with a warm-up so trails look settled. */
  async snapshot(w?: number, h?: number): Promise<Blob> {
    const prevSize = this.fixedSize;
    if (w && h) { this.fixedSize = [w, h]; this.resize(); }
    const t0 = this.time;
    const warm = this.p.persist > 0 ? Math.ceil(Math.log(0.01) / Math.log(this.p.persist)) : 0;
    this.needsClear = true;
    for (let i = Math.min(warm, 120); i >= 0; i--) { this.time = t0 - i / 60; this.render(); }
    this.time = t0;
    const blob = await new Promise<Blob | null>((res) => this.canvas.toBlob(res, 'image/png'));
    this.fixedSize = prevSize;
    if (w && h) { this.width = 0; this.resize(); this.render(); }
    if (!blob) throw new Error('Could not encode the image.');
    return blob;
  }

  // ---------- frame ----------
  private bindTarget(t: Target | null) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    gl.viewport(0, 0, t ? t.w : this.width, t ? t.h : this.height);
  }

  private fullscreen(prog: Program, tex: WebGLTexture, unit = 0) {
    const gl = this.gl;
    gl.useProgram(prog.prog);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(prog.u('u_tex'), unit);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  render() {
    const gl = this.gl, p = this.p;
    if (!this.accum.length) return;
    const W = this.width, H = this.height;
    const src = this.accum[this.cur], dst = this.accum[1 - this.cur];
    const ink = p.blend === 'ink';

    // 1. persistence
    this.bindTarget(dst);
    gl.disable(gl.BLEND);
    if (this.needsClear || p.persist <= 0) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.needsClear = false;
    } else {
      gl.useProgram(this.progs.fade.prog);
      gl.uniform1f(this.progs.fade.u('u_mul'), p.persist);
      this.fullscreen(this.progs.fade, src.tex);
    }

    // 2. streaks, with sub-frame samples for motion blur
    const sp = this.progs.streak;
    gl.useProgram(sp.prog);
    gl.enable(gl.BLEND);
    if (ink) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    else gl.blendFunc(gl.ONE, gl.ONE);
    const pal = paletteLinear(p);
    const unit = Math.min(W, H) / 600;
    gl.uniform2f(sp.u('u_res'), W, H);
    gl.uniform2f(sp.u('u_center'), p.x * W, p.y * H);
    gl.uniform1i(sp.u('u_mode'), p.mode === 'warp' ? 1 : 0);
    gl.uniform1i(sp.u('u_fade'), p.fade === 'bell' ? 1 : p.fade === 'flat' ? 2 : 0);
    gl.uniform1i(sp.u('u_colorBy'), p.colorBy === 'length' ? 1 : p.colorBy === 'lane' ? 2 : 0);
    gl.uniform1i(sp.u('u_blend'), ink ? 1 : 0);
    gl.uniform3fv(sp.u('u_pal'), pal.data);
    gl.uniform1i(sp.u('u_palN'), pal.count);
    const f1 = (n: string, v: number) => gl.uniform1f(sp.u(n), v);
    f1('u_len', p.len); f1('u_width', p.width); f1('u_taper', p.taper); f1('u_softness', p.softness);
    f1('u_depth', p.depth); f1('u_speed', p.speed); f1('u_vary', p.vary); f1('u_angle', p.angle);
    f1('u_spread', p.spread); f1('u_accel', p.accel); f1('u_curve', p.curve); f1('u_wave', p.wave);
    f1('u_freq', p.freq); f1('u_waveSpd', p.waveSpd); f1('u_intensity', p.intensity);
    f1('u_opacity', p.opacity); f1('u_coreHeat', p.coreHeat); f1('u_unit', unit);
    const samples = p.motionBlur > 0.01 && !ink ? 5 : 1;
    const shutter = p.motionBlur * 0.06;
    f1('u_weight', 1 / samples);
    gl.bindVertexArray(this.streakVao);
    const count = Math.min(MAX_STREAKS, Math.max(1, Math.round(p.count)));
    for (let i = 0; i < samples; i++) {
      f1('u_time', this.time - (samples > 1 ? (i / (samples - 1)) * shutter : 0));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, count);
    }
    gl.disable(gl.BLEND);
    this.cur = 1 - this.cur;

    // 3. bloom
    const pf = this.progs.prefilter;
    this.bindTarget(this.mips[0]);
    gl.useProgram(pf.prog);
    gl.uniform2f(pf.u('u_texel'), 1 / W, 1 / H);
    gl.uniform1f(pf.u('u_threshold'), p.threshold);
    this.fullscreen(pf, dst.tex);
    const dn = this.progs.down;
    for (let i = 1; i < this.mips.length; i++) {
      const s = this.mips[i - 1];
      this.bindTarget(this.mips[i]);
      gl.useProgram(dn.prog);
      gl.uniform2f(dn.u('u_texel'), 1 / s.w, 1 / s.h);
      this.fullscreen(dn, s.tex);
    }
    const up = this.progs.up;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.mips.length - 1; i > 0; i--) {
      const s = this.mips[i];
      this.bindTarget(this.mips[i - 1]);
      gl.useProgram(up.prog);
      gl.uniform2f(up.u('u_texel'), 1 / s.w, 1 / s.h);
      gl.uniform1f(up.u('u_gain'), 0.35 + p.bloomRadius * 0.9);
      this.fullscreen(up, s.tex);
    }
    gl.disable(gl.BLEND);

    // 4. final composite
    const fp = this.progs.final;
    this.bindTarget(null);
    gl.useProgram(fp.prog);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.mips[0].tex);
    gl.uniform1i(fp.u('u_bloom'), 1);
    gl.uniform1i(fp.u('u_scene'), 0);
    const transparent = p.bg === 'transparent';
    const [b0, b1] = transparent ? ['#000000', '#000000'] : BACKGROUNDS[p.bg as Exclude<typeof p.bg, 'transparent'>];
    gl.uniform3fv(fp.u('u_bg0'), hexToLinear(b0));
    gl.uniform3fv(fp.u('u_bg1'), hexToLinear(b1));
    gl.uniform1i(fp.u('u_transparent'), transparent ? 1 : 0);
    gl.uniform1i(fp.u('u_blend'), ink ? 1 : 0);
    gl.uniform1f(fp.u('u_bloomAmt'), p.bloom * 0.35);
    gl.uniform1f(fp.u('u_exposure'), p.exposure);
    gl.uniform1f(fp.u('u_chroma'), p.chroma);
    gl.uniform1f(fp.u('u_grain'), p.grain);
    gl.uniform1f(fp.u('u_vignette'), p.vignette);
    gl.uniform1f(fp.u('u_time'), this.time);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
