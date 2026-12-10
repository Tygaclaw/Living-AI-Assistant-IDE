/**
 * Moves the character's OWN pixels to make expressions. Nothing is drawn.
 * Given a destination pixel, returns which picture pixel to show there.
 * Mirrored exactly by src/renderer/face/shaders/reduce.frag.glsl.
 *
 * - Blink / widen: the upper-lid skin and lash line slide down over the eye
 *   (the eye content is squeezed under them). Negative closure lifts the lid.
 * - Gaze: the iris and pupil pixels shift inside the eye opening.
 * - Mouth: the lip seam stretches open and the lower lip and jaw slide down.
 * - Smile: the mouth corners lift and widen.
 * - Brows: each brow lifts or drops; "inner" lifts the inner ends (worry).
 */

export interface EyeShape { cx: number; cy: number; hw: number; hh: number }

export interface RigGeometry {
  eyeL: EyeShape;
  eyeR: EyeShape;
  brows: EyeShape;
  mouth: EyeShape;
  chinY: number;
  /** Point the head turns and tilts around (picture pixels). */
  pivotX: number;
  pivotY: number;
  /** Fractions, from settings. */
  lidSkin: number;      // lid skin height above the lash line, as a share of eye half-height
  lashBand: number;     // height of the upper lash line, as a share of eye half-height
  mouthShade: number;   // how dark the inside of the open mouth becomes (0..1)
  gazeShiftX: number;   // max iris shift, share of eye half-width
  gazeShiftY: number;   // max iris shift, share of eye half-height
  mouthDrop: number;    // max jaw drop, share of mouth half-height
  smileLift: number;    // corner lift, share of mouth half-height
  browLift: number;     // brow lift, share of brow half-height
}

export interface FacePose {
  lidL: number;   // 0 open, 1 closed, negative = wider
  lidR: number;
  gazeX: number;  // -1 left .. 1 right (screen)
  gazeY: number;  // -1 up .. 1 down
  browL: number;  // -1 down .. 1 up (screen-left brow)
  browR: number;
  browInner: number; // 0..1 inner ends up
  mouthOpen: number; // 0..1
  smile: number;     // -1 frown .. 1 smile
  headRoll: number;  // degrees
  headScale: number; // 1 = normal
  headDx: number;    // picture pixels
  headDy: number;    // picture pixels
}

export const NEUTRAL_POSE: FacePose = {
  lidL: 0, lidR: 0, gazeX: 0, gazeY: 0, browL: 0, browR: 0, browInner: 0, mouthOpen: 0, smile: 0,
  headRoll: 0, headScale: 1, headDx: 0, headDy: 0,
};

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function warpEye(x: number, y: number, eye: EyeShape, closure: number, g: RigGeometry, gazeX: number, gazeY: number): [number, number] {
  const dx = (x - eye.cx) / eye.hw;
  if (Math.abs(dx) >= 1) return [x, y];
  const profile = Math.sqrt(1 - dx * dx);
  const yT = eye.cy - eye.hh;
  const yB = eye.cy + eye.hh;
  const top0 = yT - eye.hh * g.lidSkin;
  // Lid edge position for this column.
  const travel = closure >= 0 ? closure * (yB - yT) : closure * eye.hh * 0.6;
  const pos = yT + travel * profile;
  let sy = y;
  const lashBand = eye.hh * g.lashBand;
  if (closure > 0) {
    // Closing: the lash line slides down with the lid edge; the space it
    // leaves above is filled with bright skin from just under the eye, so a
    // closed eye reads as a lit lid with lashes along its lower edge.
    const shift = pos - yT;
    const lidTop = yT - lashBand;
    if (y >= lidTop && y < lidTop + shift) sy = yB + eye.hh * 0.6 + (y - lidTop) * 0.5;
    else if (y >= lidTop + shift && y <= pos) sy = y - shift;
    else if (y > pos && y <= yB) sy = yT + (y - pos) * (yB - yT) / Math.max(0.5, yB - pos);
  } else if (y >= top0 && y <= yB) {
    if (y <= pos) sy = top0 + (y - top0) * (yT - top0) / Math.max(0.5, pos - top0);
    else sy = yT + (y - pos) * (yB - yT) / Math.max(0.5, yB - pos);
  }  let sx = x;
  // Gaze: shift the content inside the opening (not the lash line or corners).
  const dy = (sy - eye.cy) / eye.hh;
  const w = (1 - smoothstep(0.55, 0.95, Math.abs(dx))) * (1 - smoothstep(0.6, 1.0, Math.abs(dy)));
  if (sy > yT && w > 0) {
    sx -= gazeX * g.gazeShiftX * eye.hw * w;
    sy -= gazeY * g.gazeShiftY * eye.hh * w;
  }
  return [sx, sy];
}

function warpMouth(x: number, y: number, m: EyeShape, chinY: number, g: RigGeometry, open: number, smile: number): [number, number] {
  let sx = x;
  let sy = y;
  const dx = (x - m.cx) / (m.hw * 1.15);
  if (Math.abs(dx) < 1 && open > 0) {
    const profile = 1 - dx * dx;
    const gap = open * g.mouthDrop * m.hh * profile;
    if (y >= m.cy && y <= m.cy + gap) {
      // The opening: stretch the dark lip seam.
      sy = m.cy + (y - m.cy) * 0.12;
    } else if (y > m.cy + gap && y < chinY + m.hh) {
      const fall = 1 - smoothstep(m.cy + gap, chinY + m.hh, y);
      sy = y - gap * fall;
    } else if (y < m.cy && y > m.cy - m.hh * 1.2) {
      // Upper lip lifts a little.
      const lift = gap * 0.18 * smoothstep(m.cy - m.hh * 1.2, m.cy, y);
      sy = y + lift;
    }
  }
  if (smile !== 0) {
    for (const side of [-1, 1]) {
      const cornerX = m.cx + side * m.hw * 0.9;
      const r = m.hw * 0.45;
      const d2 = ((x - cornerX) ** 2 + (y - m.cy) ** 2) / (r * r);
      const weight = Math.exp(-d2 * 1.5);
      sy += smile * g.smileLift * m.hh * weight;
      sx -= side * smile * g.smileLift * m.hh * 0.6 * weight;
    }
  }
  return [sx, sy];
}

function warpBrows(x: number, y: number, b: EyeShape, g: RigGeometry, left: number, right: number, inner: number): [number, number] {
  const dx = (x - b.cx) / b.hw;
  const dy = (y - b.cy) / (b.hh * 1.6);
  if (Math.abs(dx) >= 1.1 || Math.abs(dy) >= 1) return [x, y];
  const vertical = 1 - smoothstep(0.35, 1, Math.abs(dy));
  const side = dx < 0 ? left : right;
  const ax = Math.abs(dx);
  const sideWeight = smoothstep(0.1, 0.3, ax) * (1 - smoothstep(0.95, 1.1, ax));
  const innerWeight = Math.exp(-(((ax - 0.25) / 0.15) ** 2));
  const lift = (side * sideWeight + inner * innerWeight) * g.browLift * b.hh * vertical;
  return [x, y + lift];
}

/** Destination picture pixel -> source picture pixel. */
/** Undo the whole-head tilt, lean and shift, so features move with the head. */
export function headSource(x: number, y: number, g: RigGeometry, p: FacePose): [number, number] {
  const a = -p.headRoll * Math.PI / 180;
  const ux = (x - g.pivotX - p.headDx) / p.headScale;
  const uy = (y - g.pivotY - p.headDy) / p.headScale;
  return [g.pivotX + ux * Math.cos(a) - uy * Math.sin(a), g.pivotY + ux * Math.sin(a) + uy * Math.cos(a)];
}

export function warpSource(x: number, y: number, g: RigGeometry, p: FacePose): [number, number] {
  const [hx, hy] = headSource(x, y, g, p);
  let [sx, sy] = warpBrows(hx, hy, g.brows, g, p.browL, p.browR, p.browInner);
  [sx, sy] = warpEye(sx, sy, g.eyeL, p.lidL, g, p.gazeX, p.gazeY);
  [sx, sy] = warpEye(sx, sy, g.eyeR, p.lidR, g, p.gazeX, p.gazeY);
  [sx, sy] = warpMouth(sx, sy, g.mouth, g.chinY, g, p.mouthOpen, p.smile);
  return [sx, sy];
}

/** How much darker a destination pixel is because it is inside the open mouth (0..1). */
export function mouthShade(x: number, y: number, g: RigGeometry, p: FacePose): number {
  const m = g.mouth;
  const dx = (x - m.cx) / (m.hw * 1.15);
  if (Math.abs(dx) >= 1 || p.mouthOpen <= 0) return 0;
  const gap = p.mouthOpen * g.mouthDrop * m.hh * (1 - dx * dx);
  if (y < m.cy || y > m.cy + gap) return 0;
  const depth = Math.min(1, Math.min(y - m.cy, m.cy + gap - y) / Math.max(1, gap * 0.25));
  return g.mouthShade * depth * smoothstep(0.75, 0.3, Math.abs(dx));
}