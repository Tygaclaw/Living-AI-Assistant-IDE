/**
 * The dot engine. It turns one character picture into ordered off-white dots.
 * Pipeline (one dither stage, at the very end):
 *   picture -> average to grid -> sharpen + tone + fade/sweep -> smooth over time
 *   -> Bayer dither with slow shimmer -> draw rounded dots.
 * Nothing is ever drawn on top of the dots.
 */
import {
  bayerMatrix,
  ditherGrid,
  luminance,
  reduceToGrid,
  smoothingAlpha,
  toneGrid,
  valueNoise3,
  type Box,
  type DetailSettings,
  type ToneSettings,
} from '../../shared/face-dots';
import { mouthShade, warpSource, NEUTRAL_POSE, type FacePose, type RigGeometry } from '../../shared/face-warp';
import vertexSource from './shaders/fullscreen.vert.glsl?raw';
import reduceSource from './shaders/reduce.frag.glsl?raw';
import toneSource from './shaders/tone.frag.glsl?raw';
import ditherSource from './shaders/dither.frag.glsl?raw';
import dotsSource from './shaders/dots.frag.glsl?raw';

export interface DotEngineConfig {
  columns: number;
  rows: number;
  pitch: number;
  crop: Box;
  taps: number;
  tone: ToneSettings;
  detail: DetailSettings;
  detailBoxes: Box[];
  levels: number;
  midCurve: number;
  ditherSize: number;
  fill: number;
  roundness: number;
  color: [number, number, number];
  shimmerAmount: number;
  shimmerSpeed: number;
  shimmerScale: number;
  smoothingMs: number;
  rig: RigGeometry;
}

export interface DotFrame {
  timeMs: number;
  elapsedMs: number;
  brightness: number;
  scan: { position: number; width: number; strength: number } | null;
  /** Expression: real pixels of the picture are moved by this pose. */
  pose?: FacePose;
  /** Skip the time smoothing (used for the very first frame and for still captures). */
  snap?: boolean;
}

export interface DotRenderer {
  readonly kind: 'WebGL' | 'Canvas';
  readonly canvas: HTMLCanvasElement;
  configure(config: DotEngineConfig): void;
  setPicture(picture: HTMLImageElement): void;
  render(frame: DotFrame): void;
  /** Dot brightness per cell (row 0 = top), for checks and the report. */
  readDots(): Float32Array;
  dispose(): void;
}

const MAX_DETAIL_BOXES = 4;
const MS_PER_SECOND = 1000;

function shimmerPhase(config: DotEngineConfig, timeMs: number): number {
  // The noise field drifts at shimmerSpeed waves per second.
  return timeMs / MS_PER_SECOND * config.shimmerSpeed;
}

/* ------------------------------------------------------------------ WebGL2 */

interface Target { texture: WebGLTexture; framebuffer: WebGLFramebuffer }

class WebGLDotRenderer implements DotRenderer {
  readonly kind = 'WebGL' as const;
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private programs: Record<'reduce' | 'tone' | 'dither' | 'dots', WebGLProgram>;
  private buffer: WebGLBuffer;
  private picture: WebGLTexture | null = null;
  private bayer: WebGLTexture | null = null;
  private raw: Target | null = null;
  private smooth: [Target, Target] | null = null;
  private dots: Target | null = null;
  private config: DotEngineConfig | null = null;
  private pictureSize = { width: 1, height: 1 };
  private current = 0;
  private floatTargets: boolean;
  private uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available.');
    this.gl = gl;
    this.floatTargets = Boolean(gl.getExtension('EXT_color_buffer_float'));
    this.programs = {
      reduce: this.program(reduceSource),
      tone: this.program(toneSource),
      dither: this.program(ditherSource),
      dots: this.program(dotsSource),
    };
    const buffer = gl.createBuffer();
    if (!buffer) throw new Error('Could not create a GPU buffer.');
    this.buffer = buffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  }

  private program(fragmentSource: string): WebGLProgram {
    const gl = this.gl;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Could not create a shader.');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader error: ${gl.getShaderInfoLog(shader)}`);
      return shader;
    };
    const program = gl.createProgram();
    if (!program) throw new Error('Could not create a GPU program.');
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
    gl.bindAttribLocation(program, 0, 'a_position');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`GPU program error: ${gl.getProgramInfoLog(program)}`);
    return program;
  }

  private uniform(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    let cache = this.uniformCache.get(program);
    if (!cache) { cache = new Map(); this.uniformCache.set(program, cache); }
    if (!cache.has(name)) cache.set(name, this.gl.getUniformLocation(program, name));
    return cache.get(name) ?? null;
  }

  private makeTarget(width: number, height: number, float: boolean): Target {
    const gl = this.gl;
    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    if (!texture || !framebuffer) throw new Error('Could not create a GPU texture.');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const parameter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, parameter, gl.NEAREST);
    for (const parameter of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, parameter, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, framebuffer };
  }

  private dropTarget(target: Target | null) {
    if (!target) return;
    this.gl.deleteTexture(target.texture);
    this.gl.deleteFramebuffer(target.framebuffer);
  }

  configure(config: DotEngineConfig): void {
    const gl = this.gl;
    const gridChanged = !this.config || this.config.columns !== config.columns || this.config.rows !== config.rows;
    const bayerChanged = !this.config || this.config.ditherSize !== config.ditherSize;
    this.config = config;
    this.canvas.width = config.columns * config.pitch;
    this.canvas.height = config.rows * config.pitch;
    if (gridChanged) {
      this.dropTarget(this.raw);
      this.smooth?.forEach((target) => this.dropTarget(target));
      this.dropTarget(this.dots);
      this.raw = this.makeTarget(config.columns, config.rows, this.floatTargets);
      this.smooth = [this.makeTarget(config.columns, config.rows, this.floatTargets), this.makeTarget(config.columns, config.rows, this.floatTargets)];
      this.dots = this.makeTarget(config.columns, config.rows, false);
    }
    if (bayerChanged) {
      if (this.bayer) gl.deleteTexture(this.bayer);
      const matrix = bayerMatrix(config.ditherSize);
      this.bayer = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.bayer);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, config.ditherSize, config.ditherSize, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(matrix));
      for (const parameter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, parameter, gl.NEAREST);
    }
  }

  setPicture(picture: HTMLImageElement): void {
    const gl = this.gl;
    if (this.picture) gl.deleteTexture(this.picture);
    this.picture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.picture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const parameter of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, parameter, gl.CLAMP_TO_EDGE);
    this.pictureSize = { width: picture.naturalWidth, height: picture.naturalHeight };
  }

  private pass(program: WebGLProgram, target: Target | null, width: number, height: number, textures: WebGLTexture[]) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    textures.forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  render(frame: DotFrame): void {
    const config = this.config;
    if (!config || !this.picture || !this.raw || !this.smooth || !this.dots || !this.bayer) return;
    const gl = this.gl;
    const { columns, rows } = config;

    {
      const program = this.programs.reduce;
      const pose = frame.pose ?? NEUTRAL_POSE;
      const rig = config.rig;
      gl.useProgram(program);
      gl.uniform1i(this.uniform(program, 'u_picture'), 0);
      gl.uniform2f(this.uniform(program, 'u_pictureSize'), this.pictureSize.width, this.pictureSize.height);
      const crop = config.crop;
      gl.uniform4f(this.uniform(program, 'u_crop'), crop.x, crop.y, crop.width, crop.height);
      gl.uniform2f(this.uniform(program, 'u_grid'), columns, rows);
      gl.uniform1i(this.uniform(program, 'u_taps'), config.taps);
      for (const [name, shape] of [['u_eyeL', rig.eyeL], ['u_eyeR', rig.eyeR], ['u_brows', rig.brows], ['u_mouth', rig.mouth]] as const) {
        gl.uniform4f(this.uniform(program, name), shape.cx, shape.cy, shape.hw, shape.hh);
      }
      gl.uniform1f(this.uniform(program, 'u_chinY'), rig.chinY);
      gl.uniform4f(this.uniform(program, 'u_shape'), rig.lidSkin, rig.gazeShiftX, rig.gazeShiftY, rig.mouthDrop);
      gl.uniform2f(this.uniform(program, 'u_shape2'), rig.smileLift, rig.browLift);
      gl.uniform2f(this.uniform(program, 'u_shape3'), rig.lashBand, rig.mouthShade);
      gl.uniform4f(this.uniform(program, 'u_pose1'), pose.lidL, pose.lidR, pose.gazeX, pose.gazeY);
      gl.uniform4f(this.uniform(program, 'u_pose2'), pose.browL, pose.browR, pose.browInner, pose.mouthOpen);
      gl.uniform1f(this.uniform(program, 'u_smile'), pose.smile);
      gl.uniform4f(this.uniform(program, 'u_head'), rig.pivotX, rig.pivotY, pose.headRoll * Math.PI / 180, pose.headScale);
      gl.uniform2f(this.uniform(program, 'u_headShift'), pose.headDx, pose.headDy);
      this.pass(program, this.raw, columns, rows, [this.picture]);
    }

    const previous = this.smooth[this.current];
    const next = this.smooth[1 - this.current];
    {
      const program = this.programs.tone;
      gl.useProgram(program);
      gl.uniform1i(this.uniform(program, 'u_raw'), 0);
      gl.uniform1i(this.uniform(program, 'u_prev'), 1);
      gl.uniform2f(this.uniform(program, 'u_grid'), columns, rows);
      gl.uniform4f(this.uniform(program, 'u_tone'), config.tone.blackPoint, config.tone.whitePoint, config.tone.gamma, config.tone.contrast);
      gl.uniform3f(this.uniform(program, 'u_detail'), config.detail.localSharpen, config.detail.eyeDetailBoost, config.detail.detailRegionSoftness);
      const boxes = new Float32Array(16);
      const used = config.detailBoxes.slice(0, MAX_DETAIL_BOXES);
      used.forEach((box, index) => boxes.set([box.x, box.y, box.width, box.height], index * 4));
      gl.uniform4fv(this.uniform(program, 'u_boxes[0]'), boxes);
      gl.uniform1i(this.uniform(program, 'u_boxCount'), used.length);
      gl.uniform1f(this.uniform(program, 'u_brightness'), frame.brightness);
      const scan = frame.scan;
      gl.uniform3f(this.uniform(program, 'u_scan'), scan ? scan.position : 0, scan ? scan.width : 1, scan ? scan.strength : 0);
      gl.uniform1f(this.uniform(program, 'u_alpha'), frame.snap ? 1 : smoothingAlpha(frame.elapsedMs, config.smoothingMs));
      this.pass(program, next, columns, rows, [this.raw.texture, previous.texture]);
      this.current = 1 - this.current;
    }
    {
      const program = this.programs.dither;
      gl.useProgram(program);
      gl.uniform1i(this.uniform(program, 'u_cells'), 0);
      gl.uniform1i(this.uniform(program, 'u_bayer'), 1);
      gl.uniform1i(this.uniform(program, 'u_bayerSize'), config.ditherSize);
      gl.uniform1f(this.uniform(program, 'u_levels'), config.levels);
      gl.uniform1f(this.uniform(program, 'u_midCurve'), config.midCurve);
      gl.uniform3f(this.uniform(program, 'u_shimmer'), config.shimmerAmount, config.shimmerScale, shimmerPhase(config, frame.timeMs));
      this.pass(program, this.dots, columns, rows, [next.texture, this.bayer]);
    }
    {
      const program = this.programs.dots;
      gl.useProgram(program);
      gl.uniform1i(this.uniform(program, 'u_dots'), 0);
      gl.uniform1f(this.uniform(program, 'u_pitch'), config.pitch);
      gl.uniform1f(this.uniform(program, 'u_canvasHeight'), this.canvas.height);
      gl.uniform1f(this.uniform(program, 'u_fill'), config.fill);
      gl.uniform1f(this.uniform(program, 'u_roundness'), config.roundness);
      gl.uniform3f(this.uniform(program, 'u_color'), ...config.color);
      gl.clearColor(0, 0, 0, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.pass(program, null, this.canvas.width, this.canvas.height, [this.dots.texture]);
    }
  }

  readDots(): Float32Array {
    const config = this.config;
    if (!config || !this.dots) return new Float32Array();
    const gl = this.gl;
    const bytes = new Uint8Array(config.columns * config.rows * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.dots.framebuffer);
    gl.readPixels(0, 0, config.columns, config.rows, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    const out = new Float32Array(config.columns * config.rows);
    for (let i = 0; i < out.length; i += 1) out[i] = bytes[i * 4] / 255;
    return out;
  }

  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/* --------------------------------------------------------- Canvas fallback */

class CanvasDotRenderer implements DotRenderer {
  readonly kind = 'Canvas' as const;
  readonly canvas: HTMLCanvasElement;
  private context: CanvasRenderingContext2D;
  private config: DotEngineConfig | null = null;
  private lum: Float32Array | null = null;
  private pictureSize = { width: 1, height: 1 };
  private raw: Float32Array | null = null;
  private smooth: Float32Array | null = null;
  private dots: Float32Array = new Float32Array();
  private matrix: number[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The 2D canvas is not available.');
    this.context = context;
  }

  configure(config: DotEngineConfig): void {
    this.config = config;
    this.canvas.width = config.columns * config.pitch;
    this.canvas.height = config.rows * config.pitch;
    this.matrix = bayerMatrix(config.ditherSize);
    this.raw = null;
    this.smooth = null;
  }

  setPicture(picture: HTMLImageElement): void {
    const scratch = document.createElement('canvas');
    scratch.width = picture.naturalWidth;
    scratch.height = picture.naturalHeight;
    const context = scratch.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.drawImage(picture, 0, 0);
    const pixels = context.getImageData(0, 0, scratch.width, scratch.height).data;
    const lum = new Float32Array(scratch.width * scratch.height);
    for (let i = 0; i < lum.length; i += 1) lum[i] = luminance(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]) * pixels[i * 4 + 3] / 255;
    this.lum = lum;
    this.pictureSize = { width: scratch.width, height: scratch.height };
    this.raw = null;
  }

  private reduceWarped(config: DotEngineConfig, pose: FacePose): Float32Array {
    const lum = this.lum as Float32Array;
    const { width, height } = this.pictureSize;
    const warped = new Float32Array(width * height);
    const { crop } = config;
    // Only the crop area is needed; warp each pixel back to its source.
    const x0 = Math.max(0, Math.floor(crop.x));
    const y0 = Math.max(0, Math.floor(crop.y));
    const x1 = Math.min(width, Math.ceil(crop.x + crop.width));
    const y1 = Math.min(height, Math.ceil(crop.y + crop.height));
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const [sx, sy] = warpSource(x + 0.5, y + 0.5, config.rig, pose);
        const ix = Math.min(width - 1, Math.max(0, Math.floor(sx)));
        const iy = Math.min(height - 1, Math.max(0, Math.floor(sy)));
        warped[y * width + x] = lum[iy * width + ix] * (1 - mouthShade(x + 0.5, y + 0.5, config.rig, pose));
      }
    }
    return reduceToGrid(warped, width, height, crop, config.columns, config.rows, config.taps);
  }

  render(frame: DotFrame): void {
    const config = this.config;
    if (!config || !this.lum) return;
    const { columns, rows } = config;
    this.raw = this.reduceWarped(config, frame.pose ?? NEUTRAL_POSE);
    let toned = toneGrid(this.raw, columns, rows, config.tone, config.detail, config.detailBoxes, frame.brightness);
    if (frame.scan) {
      const { position, width, strength } = frame.scan;
      toned = toned.map((value, index) => {
        const u = (index % columns + 0.5) / columns;
        const v = (Math.floor(index / columns) + 0.5) / rows;
        const along = (u + v) / 2;
        const d = (along - position) / width;
        return value + strength * Math.exp(-d * d) * Math.min(1, Math.max(0, value * 4));
      });
    }
    const alpha = frame.snap || !this.smooth ? 1 : smoothingAlpha(frame.elapsedMs, config.smoothingMs);
    const smooth: Float32Array = this.smooth ?? new Float32Array(toned.length);
    for (let i = 0; i < smooth.length; i += 1) smooth[i] += (toned[i] - smooth[i]) * alpha;
    this.smooth = smooth;
    const phase = shimmerPhase(config, frame.timeMs);
    const offset = config.shimmerAmount
      ? (column: number, row: number) => (valueNoise3(column / config.shimmerScale, row / config.shimmerScale, phase) - 0.5) * 2 * config.shimmerAmount
      : undefined;
    this.dots = ditherGrid(smooth, columns, rows, this.matrix, config.ditherSize, config.levels, config.midCurve, offset);

    const context = this.context;
    const pitch = config.pitch;
    const size = pitch * config.fill;
    const inset = (pitch - size) / 2;
    const radius = size / 2 * config.roundness;
    const [r, g, b] = config.color.map((channel) => Math.round(channel * 255));
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.fillStyle = `rgb(${r}, ${g}, ${b})`;
    for (let i = 0; i < this.dots.length; i += 1) {
      const brightness = this.dots[i];
      if (!brightness) continue;
      context.globalAlpha = brightness;
      context.beginPath();
      context.roundRect((i % columns) * pitch + inset, Math.floor(i / columns) * pitch + inset, size, size, radius);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  readDots(): Float32Array {
    return this.dots.slice();
  }

  dispose(): void { /* nothing to free */ }
}

/** Make the best available renderer. Never throws: falls back to the 2D canvas. */
export function createDotRenderer(canvas: HTMLCanvasElement, preference: string): { renderer: DotRenderer; problem: string | null } {
  if (preference !== 'Canvas') {
    try {
      return { renderer: new WebGLDotRenderer(canvas), problem: null };
    } catch (error) {
      const fallbackCanvas = document.createElement('canvas');
      fallbackCanvas.className = canvas.className;
      canvas.replaceWith(fallbackCanvas);
      return {
        renderer: new CanvasDotRenderer(fallbackCanvas),
        problem: `The graphics card path did not start, so the face is using a simpler drawing method. (${error instanceof Error ? error.message : String(error)})`,
      };
    }
  }
  return { renderer: new CanvasDotRenderer(canvas), problem: null };
}
