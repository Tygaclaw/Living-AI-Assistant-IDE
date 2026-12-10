// Phase 1 asset coordinates. The supplied photo is never cropped or stretched.
export const PORTRAIT = {
  width: 896, height: 1344, padX: 20, padY: 30,
  columns: 336, rows: 504, pitch: 4,
} as const;

// Manually measured on the reference. These are coverage measurements, not rig landmarks.
export const FEATURE_SPANS = {
  leftEye: [302, 398], rightEye: [506, 603],
  leftIris: [341, 379], rightIris: [532, 571], mouth: [378, 553],
} as const;

export function featureCoverage(columns = PORTRAIT.columns) {
  const scale = columns / (PORTRAIT.width + PORTRAIT.padX * 2);
  const [leftEye, rightEye, leftIris, rightIris, mouth] = Object.values(FEATURE_SPANS)
    .map(([left, right]) => Math.floor((right - left) * scale));
  return { leftEye, rightEye, leftIris, rightIris, mouth };
}

const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function smooth(lo: number, hi: number, x: number) {
  const t = clamp((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}

/** Contrast-limited local histogram equalization with bilinear tile blending. */
export function localContrast(source: Float32Array, w: number, h: number): Float32Array {
  const tileW = 42, tileH = 42, bins = 64;
  const nx = Math.ceil(w / tileW), ny = Math.ceil(h / tileH);
  const curves = new Float32Array(nx * ny * bins);
  const histogram = new Float32Array(bins);
  const bin = (value: number) => Math.min(bins - 1, Math.floor(value * bins));
  for (let ty = 0; ty < ny; ty++) {
    for (let tx = 0; tx < nx; tx++) {
      const x0 = tx * tileW, y0 = ty * tileH;
      const x1 = Math.min(x0 + tileW, w), y1 = Math.min(y0 + tileH, h);
      const count = (x1 - x0) * (y1 - y0), limit = 2.2 * count / bins;
      histogram.fill(0);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) histogram[bin(source[y * w + x])]++;
      let excess = 0;
      for (let b = 0; b < bins; b++) {
        excess += Math.max(0, histogram[b] - limit);
        histogram[b] = Math.min(limit, histogram[b]);
      }
      let total = 0;
      const offset = (ty * nx + tx) * bins;
      for (let b = 0; b < bins; b++) {
        const frequency = histogram[b] + excess / bins;
        curves[offset + b] = (total + frequency * 0.5) / count;
        total += frequency;
      }
    }
  }
  const result = new Float32Array(source.length);
  for (let y = 0; y < h; y++) {
    const v = clamp((y + 0.5) / tileH - 0.5, 0, ny - 1);
    const ya = Math.floor(v), yb = Math.min(ya + 1, ny - 1);
    for (let x = 0; x < w; x++) {
      const u = clamp((x + 0.5) / tileW - 0.5, 0, nx - 1);
      const xa = Math.floor(u), xb = Math.min(xa + 1, nx - 1);
      const i = y * w + x;
      const value = clamp(source[i] * bins - 0.5, 0, bins - 1);
      const a = Math.floor(value), b = Math.min(a + 1, bins - 1);
      const at = (tx: number, ty: number) => {
        const start = (ty * nx + tx) * bins;
        return mix(curves[start + a], curves[start + b], value - a);
      };
      result[i] = mix(mix(at(xa, ya), at(xb, ya), u - xa), mix(at(xa, yb), at(xb, yb), u - xa), v - ya);
    }
  }
  return result;
}

// This feathered boundary only selects a tone treatment. All marks, including
// the outer hair edge, flyaways, lids and catchlights, come from the photograph.
const SKIN = [
  [252, 567], [265, 503], [295, 409], [306, 359], [336, 322], [376, 299],
  [430, 288], [478, 269], [526, 273], [570, 310], [628, 347], [660, 418],
  [683, 530], [696, 571], [671, 602], [652, 661], [631, 726], [629, 798],
  [622, 890], [633, 984], [654, 1031], [612, 1074], [535, 1127], [438, 1135],
  [361, 1102], [315, 1052], [350, 1007], [360, 942], [346, 879], [331, 802],
  [303, 741], [280, 662], [249, 626],
];

function hairWeight(x: number, y: number) {
  let inside = false, distanceSq = Infinity;
  for (let i = 0, j = SKIN.length - 1; i < SKIN.length; j = i++) {
    const [ax, ay] = SKIN[j], [bx, by] = SKIN[i];
    const dx = bx - ax, dy = by - ay;
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * dx / dy) inside = !inside;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
    distanceSq = Math.min(distanceSq, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
  }
  const signed = Math.sqrt(distanceSq) * (inside ? -1 : 1);
  return smooth(-12, 16, signed) * (1 - smooth(1030, 1145, y));
}

/** Convert full-frame photo samples to a fixed size-and-brightness field. */
export function portraitTone(raw: Float32Array, columns: number, rows: number): Float32Array {
  const equalized = localContrast(raw, columns, rows);
  const tone = new Float32Array(raw.length);
  const at = (x: number, y: number) => raw[clamp(y, 0, rows - 1) * columns + clamp(x, 0, columns - 1)];
  const sample = (x: number, y: number) => {
    const a = Math.floor(x), b = Math.floor(y);
    return mix(mix(at(a, b), at(a + 1, b), x - a), mix(at(a, b + 1), at(a + 1, b + 1), x - a), y - b);
  };
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const i = y * columns + x, value = raw[i];
    // Keep source black (and near-black compression noise) empty, before CLAHE.
    const matte = smooth(0.025, 0.069, value);
    if (matte === 0) continue;
    const sx = (x + 0.5) / columns * (PORTRAIT.width + 2 * PORTRAIT.padX) - PORTRAIT.padX;
    const sy = (y + 0.5) / rows * (PORTRAIT.height + 2 * PORTRAIT.padY) - PORTRAIT.padY;
    const hair = hairWeight(sx, sy);
    const detail = value - (at(x-1, y) + at(x+1, y) + at(x, y-1) + at(x, y+1)) * 0.25;
    const features = smooth(276, 319, sx) * (1 - smooth(608, 647, sx))
      * Math.max(smooth(396, 427, sy) * (1 - smooth(531, 563, sy)), smooth(645, 672, sy) * (1 - smooth(736, 765, sy)));
    const skinTone = Math.pow(clamp((mix(value, equalized[i], 0.23) + detail * (0.13 + 0.38 * features) - 0.027) / 0.973), 0.87);
    if (hair < 0.001) {
      tone[i] = matte * skinTone;
      continue;
    }
    // The structure tensor gives the strongest gradient normal: sharpening
    // across it defines the original strands without moving any dot centers.
    let xx = 0, xy = 0, yy = 0;
    for (let by = -1; by <= 1; by++) for (let bx = -1; bx <= 1; bx++) {
      const dx = at(x + bx + 1, y + by) - at(x + bx - 1, y + by);
      const dy = at(x + bx, y + by + 1) - at(x + bx, y + by - 1);
      const weight = (2 - Math.abs(bx)) * (2 - Math.abs(by));
      xx += weight * dx * dx; xy += weight * dx * dy; yy += weight * dy * dy;
    }
    const angle = Math.atan2(2 * xy, xx - yy) * 0.5;
    const dx = Math.cos(angle) * 1.3, dy = Math.sin(angle) * 1.3;
    const across = (sample(x + dx, y + dy) + sample(x - dx, y - dy)) * 0.5;
    const coherence = Math.hypot(xx - yy, 2 * xy) / (xx + yy + 0.0001);
    const hairTone = Math.pow(clamp(mix(value, equalized[i], 0.14) + (value - across) * coherence * 0.46 - 0.02), 0.87) * 0.92;
    // Fade only the shirt where the original photo ends at the side edges.
    const edge = Math.min(sx, PORTRAIT.width - sx);
    const shirtFeather = 1 - smooth(930, 1010, sy) * (1 - smooth(0, 38, edge));
    tone[i] = matte * mix(skinTone, hairTone, hair) * shirtFeather;
  }
  return tone;
}

/** Continuous radius and opacity, rendered once; the only quantization is pixel output. */
export function rasterHalftone(tone: Float32Array, columns: number, rows: number, pitch: number) {
  const width = columns * pitch, height = rows * pitch;
  const data = new Uint8ClampedArray(width * height * 4);
  const radial = new Float32Array(pitch * pitch);
  for (let y = 0; y < pitch; y++) for (let x = 0; x < pitch; x++) {
    radial[y * pitch + x] = Math.hypot(x + 0.5 - pitch / 2, y + 0.5 - pitch / 2);
  }
  const strengths = new Set<number>();
  let visibleDots = 0;
  for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
    const value = clamp(tone[row * columns + col]);
    if (!value) continue;
    const radius = pitch * 0.50 * Math.pow(value, 0.28);
    const opacity = 255 * Math.pow(value, 0.57);
    let peak = 0;
    for (let y = 0; y < pitch; y++) for (let x = 0; x < pitch; x++) {
      const alpha = Math.round(opacity * clamp(radius + 0.5 - radial[y * pitch + x]));
      if (!alpha) continue;
      const i = ((row * pitch + y) * width + col * pitch + x) * 4;
      data[i] = 238; data[i + 1] = 242; data[i + 2] = 240; data[i + 3] = alpha;
      peak = Math.max(peak, alpha);
    }
    if (peak) { visibleDots++; strengths.add(peak); }
  }
  return { data, width, height, visibleDots, strengthLevels: strengths.size };
}
