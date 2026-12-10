export const VISEMES = ['neutral', 'MBP', 'A', 'E', 'I', 'O', 'U', 'FV'] as const;
export type Viseme = typeof VISEMES[number];
export type Point = readonly [number, number];
export type Triangle = readonly [number, number, number];
export type ScreenTarget = { x: number; y: number };
export const FACE_REGIONS = ['hair', 'forehead', 'brows', 'eyes', 'nose', 'cheeks', 'mouth', 'jaw', 'neckShoulders'] as const;
export type FaceRegion = typeof FACE_REGIONS[number];

/** Shared animation input for the new portrait. Screen targets use desktop pixels. */
export interface FaceState {
  headYaw: number;
  headPitch: number;
  headRoll: number;
  gazeX: number;
  gazeY: number;
  blinkL: number;
  blinkR: number;
  browInnerUp: number;
  browOuterUp: number;
  browDown: number;
  jawOpen: number;
  mouthSmile: number;
  mouthFrown: number;
  mouthPucker: number;
  mouthWide: number;
  lipPress: number;
  viseme: Viseme;
  cheekRaise: number;
  breath: number;
  lookAtTarget: ScreenTarget | null;
  /** Optional developer control for checking a single named mesh region. */
  regionProbe?: { region: FaceRegion; lift: number };
}

export type NumericFaceState = Omit<FaceState, 'viseme' | 'lookAtTarget' | 'regionProbe'>;
type ResolvedFacePose = NumericFaceState & { regionLift: Partial<Record<FaceRegion, number>> };
export type FaceControlId = keyof NumericFaceState;
export type ControlGroup = 'Head' | 'Eyes and brows' | 'Mouth and cheeks' | 'Body';
export type FaceControl = { id: FaceControlId; label: string; group: ControlGroup; min: number; max: number; step: number; unit?: string };
const degree = (id: FaceControlId, label: string, max: number): FaceControl => ({ id, label, group: 'Head', min: -max, max, step: 0.1, unit: '°' });
const amount = (id: FaceControlId, label: string, group: ControlGroup, min = 0): FaceControl => ({ id, label, group, min, max: 1, step: 0.01 });
export const FACE_CONTROLS = [
  degree('headYaw', 'Head yaw (left / right)', 12), degree('headPitch', 'Head pitch (up / down)', 8), degree('headRoll', 'Head roll (tilt)', 4),
  amount('gazeX', 'Gaze left / right', 'Eyes and brows', -1), amount('gazeY', 'Gaze up / down', 'Eyes and brows', -1),
  amount('blinkL', 'Left eyelid', 'Eyes and brows'), amount('blinkR', 'Right eyelid', 'Eyes and brows'),
  amount('browInnerUp', 'Raise inner brows', 'Eyes and brows'), amount('browOuterUp', 'Raise outer brows', 'Eyes and brows'),
  amount('browDown', 'Lower brows', 'Eyes and brows'),
  amount('jawOpen', 'Drop jaw', 'Mouth and cheeks'), amount('mouthSmile', 'Lift mouth corners', 'Mouth and cheeks'),
  amount('mouthFrown', 'Lower mouth corners', 'Mouth and cheeks'), amount('mouthPucker', 'Pucker lips', 'Mouth and cheeks'),
  amount('mouthWide', 'Spread lips', 'Mouth and cheeks'), amount('lipPress', 'Press lips together', 'Mouth and cheeks'),
  amount('cheekRaise', 'Raise cheeks', 'Mouth and cheeks'), amount('breath', 'Lift shoulders', 'Body'),
] as const;

export const NEUTRAL_FACE: Readonly<FaceState> = {
  headYaw: 0, headPitch: 0, headRoll: 0, gazeX: 0, gazeY: 0, blinkL: 0, blinkR: 0,
  browInnerUp: 0, browOuterUp: 0, browDown: 0, jawOpen: 0, mouthSmile: 0,
  mouthFrown: 0, mouthPucker: 0, mouthWide: 0, lipPress: 0,
  viseme: 'neutral', cheekRaise: 0, breath: 0, lookAtTarget: null,
};

const VISEME_PREVIEW: Record<Viseme, Partial<NumericFaceState>> = {
  neutral: {}, MBP: { lipPress: 0.75 }, A: { jawOpen: 0.9, mouthWide: 0.13 },
  E: { jawOpen: 0.28, mouthWide: 0.72, mouthSmile: 0.23 }, I: { jawOpen: 0.14, mouthPucker: 0.17 },
  O: { jawOpen: 0.52, mouthPucker: 0.62 }, U: { jawOpen: 0.21, mouthPucker: 0.85 },
  FV: { jawOpen: 0.10, lipPress: 0.48, mouthWide: 0.25 },
};

const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const lerp = (a: number, b: number, t: number) => a + t * (b - a);
function smooth(lo: number, hi: number, value: number) {
  const t = clamp((value - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}
function influence(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
  return 1 - smooth(0, 1, Math.hypot((x - cx) / rx, (y - cy) / ry));
}

/** Convert the debug target and discrete viseme to continuous amounts before easing them. */
export function resolveFaceState(state: FaceState, project?: (screen: ScreenTarget) => ScreenTarget): ResolvedFacePose {
  const { lookAtTarget, viseme, regionProbe, ...pose } = state;
  const shape = VISEME_PREVIEW[viseme];
  for (const { id, min, max } of FACE_CONTROLS) pose[id] = clamp(pose[id] + (shape[id] ?? 0), min, max);
  if (lookAtTarget && project) {
    const target = project(lookAtTarget);
    pose.gazeX = clamp(pose.gazeX + target.x, -1, 1);
    pose.gazeY = clamp(pose.gazeY + target.y, -1, 1);
  }
  const regionLift = regionProbe && regionProbe.lift ? { [regionProbe.region]: clamp(regionProbe.lift, -1, 1) } : {};
  return { ...pose, regionLift };
}

const EASE_MS = 46;
const REST_EPSILON = 0.001;
export function easeFacePose(current: ResolvedFacePose, target: ResolvedFacePose, dt: number) {
  const alpha = 1 - Math.exp(-clamp(dt, 0, 50) / EASE_MS);
  let moving = false;
  const approach = (from: number, to: number) => {
    const next = lerp(from, to, alpha);
    if (Math.abs(next - to) > REST_EPSILON) { moving = true; return next; }
    return to;
  };
  for (const { id } of FACE_CONTROLS) current[id] = approach(current[id], target[id]);
  for (const region of FACE_REGIONS) {
    const value = approach(current.regionLift[region] ?? 0, target.regionLift[region] ?? 0);
    if (value) current.regionLift[region] = value;
    else delete current.regionLift[region];
  }
  return moving;
}

export interface MeshAsset {
  version: number;
  bounds: readonly [number, number, number, number];
  vertices: readonly Point[];
  triangles: readonly Triangle[];
  boundary: readonly number[];
  landmarks: Readonly<Record<string, readonly number[]>>;
  regions: Readonly<Record<string, readonly number[]>>;
}

type Lid = { upper: Point[]; lower: Point[]; centre: Point; halfWidth: number };

function heightAt(points: readonly Point[], x: number) {
  for (let i = 1; i < points.length; i += 1) {
    if (x <= points[i][0]) {
      const [a, b] = [points[i - 1], points[i]];
      return lerp(a[1], b[1], clamp((x - a[0]) / Math.max(1, b[0] - a[0])));
    }
  }
  return points[points.length - 1][1];
}

interface LandmarkGeometry { left: Lid; right: Lid; seam: Point[]; lipsX: number; lipHalfWidth: number; brow: [Point[], Point[]]; }
function geometry(asset: MeshAsset): LandmarkGeometry {
  const points = (key: string) => asset.landmarks[key].map((i) => asset.vertices[i]);
  const curve = (key: string) => points(key).sort((a, b) => a[0] - b[0]);
  const lid = (side: string) => {
    const upper = curve(`${side}UpperLid`);
    return { upper, lower: curve(`${side}LowerLid`), centre: points(`${side}Iris`)[0], halfWidth: (upper[upper.length - 1][0] - upper[0][0]) / 2 };
  };
  const seam = curve('lipSeam'), firstX = seam[0][0], lastX = seam[seam.length - 1][0];
  return { left: lid('left'), right: lid('right'), seam, lipsX: (firstX + lastX) / 2, lipHalfWidth: (lastX - firstX) / 2,
    brow: [curve('leftBrowTop'), curve('rightBrowTop')] };
}

function eyelidDelta(x: number, y: number, lid: Lid, closure: number) {
  const horizontal = 1 - smooth(0.68, 1.2, Math.abs(x - lid.centre[0]) / lid.halfWidth);
  if (!closure || !horizontal) return 0;
  const top = heightAt(lid.upper, x);
  const bottom = Math.max(top, heightAt(lid.lower, x));
  const meeting = lerp(top, bottom, 0.68);
  const strip = clamp(y, top, bottom);
  return (meeting - strip) * (1 - smooth(0, 30, Math.abs(y - strip))) * horizontal * closure * 0.84;
}

function expressionDelta(x: number, y: number, p: NumericFaceState, g: LandmarkGeometry): Point {
  let dx = 0, dy = 0;
  dy += eyelidDelta(x, y, g.left, clamp(p.blinkL + p.cheekRaise * 0.12));
  dy += eyelidDelta(x, y, g.right, clamp(p.blinkR + p.cheekRaise * 0.12));
  for (const lid of [g.left, g.right]) {
    const gaze = influence(x, y, lid.centre[0], lid.centre[1], 42, 25);
    dx += p.gazeX * gaze * 10;
    dy += p.gazeY * gaze * 6;
  }
  for (const [side, brow] of g.brow.entries()) {
    const ends = [brow[0], brow[brow.length - 1]];
    const inner = ends[side === 0 ? 1 : 0], outer = ends[side === 0 ? 0 : 1];
    const inside = influence(x, y, inner[0], inner[1], 77, 44);
    const outside = influence(x, y, outer[0], outer[1], 87, 46);
    dy += -p.browInnerUp * inside * 14 - p.browOuterUp * outside * 13;
    dy += p.browDown * Math.max(inside, outside) * 10;
    dx += (side === 0 ? 1 : -1) * p.browDown * inside * 3;
  }
  const seamY = heightAt(g.seam, x), lipX = (x - g.lipsX) / g.lipHalfWidth;
  const lip = influence(x, y, g.lipsX, seamY, 138, 58);
  const jaw = influence(x, y, g.lipsX, 778, 240, 156) * smooth(seamY - 4, seamY + 29, y);
  const upper = influence(x, y, g.lipsX, seamY - 11, 118, 30);
  dy += p.jawOpen * (28 * jaw - 5 * upper);
  dx += lipX * lip * (26 * p.mouthWide - 38 * p.mouthPucker);
  dy += (y - seamY) * lip * (0.65 * p.mouthPucker - 0.65 * p.lipPress);
  for (const [side, [cx, cy]] of [g.seam[0], g.seam[g.seam.length - 1]].entries()) {
    const corner = influence(x, y, cx, cy, 78, 72);
    dx += (side === 0 ? -1 : 1) * (p.mouthSmile * 9 - p.mouthFrown * 4) * corner;
    dy += (p.mouthFrown * 15 - p.mouthSmile * 18) * corner;
  }
  dy -= p.cheekRaise * 11 * (influence(x, y, 342, 587, 104, 93) + influence(x, y, 593, 566, 115, 94));
  return [dx, dy];
}

const MIN_AREA_RATIO = 0.16;
const GUARD_STEPS = 15;
const REGION_RADIUS: Record<FaceRegion, number> = {
  hair: 106, forehead: 65, brows: 37, eyes: 37, nose: 54, cheeks: 61, mouth: 44, jaw: 62, neckShoulders: 119,
};
const REGION_TEST_LIFT = 9;

/** A single watertight triangle mesh: shared vertices cannot pull seams apart. */
export class PortraitMesh {
  private readonly g: LandmarkGeometry;
  private readonly boundary: Set<number>;
  private readonly initial: Float64Array;
  private readonly displaced: Float64Array;
  private readonly areas: Float64Array;
  private readonly probeWeights: Float32Array;
  private readonly output: Float32Array;
  readonly asset: MeshAsset;

  constructor(asset: MeshAsset) {
    this.asset = asset;
    this.g = geometry(asset);
    this.boundary = new Set(asset.boundary);
    this.initial = Float64Array.from(asset.vertices.flat());
    this.displaced = new Float64Array(this.initial.length);
    this.output = new Float32Array(this.initial.length);
    this.areas = Float64Array.from(asset.triangles, ([a, b, c]) => this.areaAt(a, b, c, 0));
    this.probeWeights = new Float32Array(FACE_REGIONS.length * asset.vertices.length);
    FACE_REGIONS.forEach((region, row) => {
      const anchors = asset.regions[region].map((i) => asset.vertices[i]);
      asset.vertices.forEach(([x, y], i) => {
        const nearest = Math.min(...anchors.map(([ax, ay]) => Math.hypot(x - ax, y - ay)));
        this.probeWeights[row * asset.vertices.length + i] = 1 - smooth(0, REGION_RADIUS[region], nearest);
      });
    });
  }

  private areaAt(a: number, b: number, c: number, t: number) {
    const v = (i: number) => this.initial[i] + this.displaced[i] * t;
    const ax = v(a * 2), ay = v(a * 2 + 1);
    return (v(b * 2) - ax) * (v(c * 2 + 1) - ay) - (v(c * 2) - ax) * (v(b * 2 + 1) - ay);
  }

  deform(pose: NumericFaceState & Partial<Pick<ResolvedFacePose, 'regionLift'>>) {
    const { vertices, triangles } = this.asset;
    const probes = FACE_REGIONS.map((region, i) => ({ row: i * vertices.length, amount: pose.regionLift?.[region] ?? 0 }))
      .filter(({ amount }) => amount !== 0);
    const rad = pose.headRoll * Math.PI / 180;
    const sine = Math.sin(rad), cosine = Math.cos(rad);
    for (let i = 0; i < vertices.length; i++) {
      if (this.boundary.has(i)) continue;
      const [x, y] = vertices[i];
      const [ex, expressionY] = expressionDelta(x, y, pose, this.g);
      let ey = expressionY;
      for (const { row, amount } of probes) ey -= REGION_TEST_LIFT * amount * this.probeWeights[row + i];
      const head = 1 - smooth(0.56, 1.12, Math.hypot((x - 448) / 460, (y - 525) / 640));
      const depth = influence(x, y, 461, 582, 255, 360);
      const X = x + ex - 448, Y = y + ey - 680;
      this.displaced[i * 2] = ex + head * (X * (cosine - 1) - Y * sine + pose.headYaw * 1.6) + depth * pose.headYaw * 0.54;
      const breath = smooth(830, 1100, y) * (1 - smooth(1140, 1374, y)) * (1 - smooth(320, 461, Math.abs(x - 448)));
      this.displaced[i * 2 + 1] = ey + head * (X * sine + Y * (cosine - 1) + pose.headPitch * 1.34) + depth * pose.headPitch * 0.45 - breath * pose.breath * 12;
    }
    const safeAt = (t: number) => triangles.every(([a, b, c], i) => this.areaAt(a, b, c, t) >= MIN_AREA_RATIO * this.areas[i]);
    let amount = 1;
    if (!safeAt(amount)) {
      let low = 0, high = 1;
      for (let i = 0; i < GUARD_STEPS; i++) {
        const middle = (low + high) / 2;
        if (safeAt(middle)) low = middle;
        else high = middle;
      }
      amount = low;
    }
    for (let i = 0; i < this.output.length; i++) this.output[i] = this.initial[i] + this.displaced[i] * amount;
    return { positions: this.output, applied: amount };
  }
}
