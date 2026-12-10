/**
 * Pure math for the dot face. No graphics and no browser APIs, so it can be
 * unit-tested in Node and reused by both the GPU engine and the 2D fallback.
 * The GLSL shaders in src/renderer/face/shaders mirror these functions.
 */

export interface Box { x: number; y: number; width: number; height: number }

export interface ToneSettings {
  blackPoint: number;
  whitePoint: number;
  gamma: number;
  contrast: number;
}

export interface DetailSettings {
  localSharpen: number;
  eyeDetailBoost: number;
  detailRegionSoftness: number;
}

export function clamp(value: number, min = 0, max = 1): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 === edge0) return value < edge0 ? 0 : 1;
  const t = clamp((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Classic recursive Bayer matrix. Returns size*size values, a permutation of 0..size*size-1. */
export function bayerMatrix(size: number): number[] {
  if (size < 2 || (size & (size - 1)) !== 0) throw new Error('Bayer size must be a power of two, 2 or larger.');
  let matrix = [0, 2, 3, 1];
  let current = 2;
  while (current < size) {
    const next = current * 2;
    const grown = new Array<number>(next * next);
    for (let y = 0; y < next; y += 1) {
      for (let x = 0; x < next; x += 1) {
        const base = matrix[(y % current) * current + (x % current)] * 4;
        const quadrant = (y < current ? 0 : 2) + (x < current ? 0 : 1);
        const offset = [0, 2, 3, 1][quadrant];
        grown[y * next + x] = base + offset;
      }
    }
    matrix = grown;
    current = next;
  }
  return matrix;
}

/** Threshold in (0, 1) for one grid cell. Tied to the cell, never to time. */
export function bayerThreshold(matrix: readonly number[], size: number, column: number, row: number): number {
  const x = ((column % size) + size) % size;
  const y = ((row % size) + size) % size;
  return (matrix[y * size + x] + 0.5) / (size * size);
}

/** Dot pitch in real device pixels: a whole number, never below the minimum. */
export function snapPitch(cssPitch: number, devicePixelRatio: number, minPitch: number): number {
  const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.max(Math.ceil(minPitch), Math.round(cssPitch * ratio));
}

export function gridRows(columns: number, crop: Box): number {
  return Math.max(1, Math.round(columns * crop.height / crop.width));
}

export function toneCurve(value: number, tone: ToneSettings): number {
  const span = Math.max(1e-4, tone.whitePoint - tone.blackPoint);
  let v = clamp((value - tone.blackPoint) / span);
  v = clamp((v - 0.5) * tone.contrast + 0.5);
  return Math.pow(v, tone.gamma);
}

/** Ordered dither to a few brightness levels. Returns the level as 0..1. */
export function quantizeLevel(value: number, threshold: number, levels: number): number {
  const steps = Math.max(1, Math.round(levels) - 1);
  const scaled = clamp(value) * steps;
  const base = Math.floor(scaled);
  const level = Math.min(steps, base + (scaled - base > threshold ? 1 : 0));
  return level / steps;
}

/** How bright a dot of a given level looks. Level 1 is full off-white. */
export function levelBrightness(level: number, midCurve: number): number {
  return level <= 0 ? 0 : Math.pow(clamp(level), midCurve);
}

/** Share of the change applied this frame for a low-pass with time constant tauMs. */
export function smoothingAlpha(elapsedMs: number, tauMs: number): number {
  if (!(tauMs > 0)) return 1;
  return 1 - Math.exp(-Math.max(0, elapsedMs) / tauMs);
}

export function bootLevel(elapsedMs: number, bootInMs: number): number {
  if (!(bootInMs > 0)) return 1;
  return smoothstep(0, 1, elapsedMs / bootInMs);
}

/**
 * A soft diagonal band of light. position is where the band centre is along
 * the top-left to bottom-right diagonal (0..1 crosses the face). Returns the
 * brightness added at the cell with normalised coordinates (u, v).
 */
export function scanBand(u: number, v: number, position: number, width: number, strength: number): number {
  const along = (u + v) * 0.5;
  const distance = (along - position) / Math.max(1e-3, width);
  return strength * Math.exp(-distance * distance);
}

/** Band centre for a sweep that started sinceStartMs ago, or null when no sweep is visible. */
export function scanPosition(sinceStartMs: number, durationMs: number, width: number): number | null {
  if (sinceStartMs < 0 || !(durationMs > 0)) return null;
  const progress = sinceStartMs / durationMs;
  if (progress > 1) return null;
  return -width * 2 + progress * (1 + width * 4);
}

/** Weight 0..1 for extra detail inside soft boxes given in normalised crop coordinates. */
export function detailWeight(u: number, v: number, boxes: readonly Box[], softness: number): number {
  let weight = 0;
  for (const box of boxes) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const dx = Math.abs(u - cx) / Math.max(1e-4, box.width / 2);
    const dy = Math.abs(v - cy) / Math.max(1e-4, box.height / 2);
    const d = Math.max(dx, dy);
    const edge = 1 + Math.max(0, softness);
    weight = Math.max(weight, 1 - smoothstep(1, edge, d));
  }
  return weight;
}

/** Smooth, deterministic value noise. Used for the slow shimmer field. */
export function valueNoise3(x: number, y: number, z: number): number {
  const hash = (ix: number, iy: number, iz: number) => {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const x0 = Math.floor(x); const y0 = Math.floor(y); const z0 = Math.floor(z);
  const fx = x - x0; const fy = y - y0; const fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx); const sy = fy * fy * (3 - 2 * fy); const sz = fz * fz * (3 - 2 * fz);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const plane = (iz: number) => lerp(
    lerp(hash(x0, y0, iz), hash(x0 + 1, y0, iz), sx),
    lerp(hash(x0, y0 + 1, iz), hash(x0 + 1, y0 + 1, iz), sx),
    sy,
  );
  return lerp(plane(z0), plane(z0 + 1), sz);
}

export function luminance(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Average a grayscale picture down to the dot grid with taps x taps samples per cell. */
export function reduceToGrid(
  lum: Float32Array, width: number, height: number, crop: Box,
  columns: number, rows: number, taps: number,
): Float32Array {
  const out = new Float32Array(columns * rows);
  const cellW = crop.width / columns;
  const cellH = crop.height / rows;
  const n = Math.max(1, Math.round(taps));
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      let total = 0;
      for (let ty = 0; ty < n; ty += 1) {
        const sy = Math.min(height - 1, Math.max(0, Math.floor(crop.y + (row + (ty + 0.5) / n) * cellH)));
        for (let tx = 0; tx < n; tx += 1) {
          const sx = Math.min(width - 1, Math.max(0, Math.floor(crop.x + (column + (tx + 0.5) / n) * cellW)));
          total += lum[sy * width + sx];
        }
      }
      out[row * columns + column] = total / (n * n);
    }
  }
  return out;
}

/** Cell-scale local-contrast sharpen, extra detail in boxes, then the tone curve. */
export function toneGrid(
  raw: Float32Array, columns: number, rows: number,
  tone: ToneSettings, detail: DetailSettings, detailBoxes: readonly Box[], brightness = 1,
): Float32Array {
  const out = new Float32Array(raw.length);
  const at = (c: number, r: number) => raw[Math.min(rows - 1, Math.max(0, r)) * columns + Math.min(columns - 1, Math.max(0, c))];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      let blur = 0;
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) blur += at(column + dx, row + dy);
      blur /= 9;
      const centre = at(column, row);
      const u = (column + 0.5) / columns;
      const v = (row + 0.5) / rows;
      const amount = detail.localSharpen + detail.eyeDetailBoost * detailWeight(u, v, detailBoxes, detail.detailRegionSoftness);
      const sharpened = centre + (centre - blur) * amount;
      out[row * columns + column] = toneCurve(sharpened, tone) * brightness;
    }
  }
  return out;
}

/** Turn toned brightness into dot brightness (0 = no dot). */
export function ditherGrid(
  toned: Float32Array, columns: number, rows: number,
  matrix: readonly number[], matrixSize: number, levels: number, midCurve: number,
  thresholdOffset?: (column: number, row: number) => number,
): Float32Array {
  const out = new Float32Array(toned.length);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const threshold = clamp(bayerThreshold(matrix, matrixSize, column, row) + (thresholdOffset ? thresholdOffset(column, row) : 0), 0.001, 0.999);
      const level = quantizeLevel(toned[row * columns + column], threshold, levels);
      out[row * columns + column] = levelBrightness(level, midCurve);
    }
  }
  return out;
}

/** Share of cells whose dot changed between two frames. */
export function flipFraction(previous: ArrayLike<number>, next: ArrayLike<number>, tolerance = 0.02): number {
  const length = Math.min(previous.length, next.length);
  if (!length) return 0;
  let flips = 0;
  for (let i = 0; i < length; i += 1) if (Math.abs(previous[i] - next[i]) > tolerance) flips += 1;
  return flips / length;
}

/** Changed cells as a share of the lit dots (what a viewer sees changing). */
export function flipShareOfDots(previous: ArrayLike<number>, next: ArrayLike<number>, tolerance = 0.02): number {
  let lit = 0;
  for (let i = 0; i < previous.length; i += 1) if (previous[i] > 0) lit += 1;
  return lit ? flipFraction(previous, next, tolerance) * previous.length / lit : 0;
}

/** Converts a manifest box in picture pixels to normalised coordinates inside the crop. */
export function boxInCrop(box: Box, crop: Box): Box {
  return {
    x: (box.x - crop.x) / crop.width,
    y: (box.y - crop.y) / crop.height,
    width: box.width / crop.width,
    height: box.height / crop.height,
  };
}

/** How many dot cells wide and tall a picture box is at the given grid. */
export function boxInCells(box: Box, crop: Box, columns: number, rows: number): { width: number; height: number } {
  return { width: box.width / crop.width * columns, height: box.height / crop.height * rows };
}
