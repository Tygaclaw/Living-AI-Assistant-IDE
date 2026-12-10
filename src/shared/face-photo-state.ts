import type { FaceState, MeshAsset } from './face-mesh.ts';

export type PhotoRegion = 'eyeL' | 'eyeR' | 'browL' | 'browR' | 'mouth';
export type PoseFrame = { id: string; layer: number; region: string; delta: readonly (readonly [number, number, number])[];
  irisShift?: readonly (readonly [number, number])[] };
export type IrisMotion = readonly [dx: number, dy: number, visibility: number];
export type PhotoPatch = { region: PhotoRegion; a: PoseFrame | null; b: PoseFrame | null; t: number; strength: number };
export const PHOTO_BOXES: Record<PhotoRegion, readonly [number, number, number, number]> = {
  eyeL: [350, 506, 78, 56], eyeR: [553, 491, 79, 54],
  browL: [350, 444, 86, 47], browR: [552, 423, 91, 47], mouth: [466, 706, 158, 123],
};
export const BLINK_KEYS = [null, 'blink-25', 'blink-50', 'blink-75', 'blink-full'] as const;
export const JAW_KEYS = [null, 'mouth-open-25', 'mouth-open-50', 'mouth-ah'] as const;
export const JAW_LEVELS = [0, .25, .5, 1] as const;
const BLINK_LEVELS = [0, .25, .5, .75, 1] as const;
export const PHOTO_VISEMES = ['neutral', 'MBP', 'A', 'E', 'O', 'U', 'FV'] as const;
const VISEME_KEYS: Partial<Record<FaceState['viseme'], string>> = {
  MBP: 'mouth-mbp', A: 'mouth-ah', E: 'mouth-ee', O: 'mouth-oh', U: 'mouth-oo', FV: 'mouth-fv',
};
const GAZE_DIRECTIONS = ['gaze-right', 'gaze-down-right', 'gaze-down', 'gaze-down-left', 'gaze-left', 'gaze-up-left', 'gaze-up', 'gaze-up-right'] as const;
export const PHOTO_GAZES = GAZE_DIRECTIONS;
const BROW_KEYS = [['browInnerUp', 'brow-inner-up'], ['browOuterUp', 'brow-outer-up'], ['browDown', 'brow-down']] as const;
const MOUTH_KEYS = [['mouthSmile', 'mouth-smile'], ['mouthFrown', 'mouth-frown'], ['mouthPucker', 'mouth-oo'], ['mouthWide', 'mouth-ee'], ['lipPress', 'mouth-mbp']] as const;
export const PHOTO_SUPPORTED = new Set<string>(['blinkL','blinkR','gazeX','gazeY','cheekRaise','jawOpen','viseme',
  ...BROW_KEYS.map(([control]) => control), ...MOUTH_KEYS.map(([control]) => control)]);
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function interpolateTrack(keys: readonly (string | null)[], levels: readonly number[], amount: number) {
  const value = clamp(amount);
  let i = 1;
  while (i < levels.length - 1 && value > levels[i]) i++;
  return { first: keys[i - 1], next: keys[i], t: (value - levels[i - 1]) / (levels[i] - levels[i - 1]) };
}

type PoseOverride = { region: PhotoRegion; id: string; level: number };

export function irisForState(state: FaceState, frames: ReadonlyMap<string, PoseFrame>, amount = 1): readonly IrisMotion[] {
  const angle = ((Math.atan2(state.gazeY, state.gazeX) / (Math.PI / 4)) + 8) % 8;
  const index = Math.floor(angle);
  const strength = clamp(Math.max(Math.abs(state.gazeX), Math.abs(state.gazeY)) * amount);
  const a = frames.get(GAZE_DIRECTIONS[index])?.irisShift;
  const b = frames.get(GAZE_DIRECTIONS[(index + 1) % GAZE_DIRECTIONS.length])?.irisShift;
  const part = angle - index;
  return [state.blinkL, state.blinkR].map((blink, i) => {
    const first = a?.[i] ?? [0, 0], next = b?.[i] ?? first;
    const delta = (j: number) => (first[j] + (next[j] - first[j]) * part) * strength;
    return [delta(0), delta(1), strength ? (1 - clamp(blink * amount)) ** 3 : 0];
  });
}

export function selectPhotoPatches(state: FaceState, frames: ReadonlyMap<string, PoseFrame>, opts: { amount?: number; visemeLevel?: number; override?: readonly PoseOverride[] } = {}) {
  const motion = clamp(opts.amount ?? 1);
  const patches: PhotoPatch[] = [];
  const add = (region: PhotoRegion, first: string | null | undefined, next: string | null | undefined, t: number, gain = 1) => {
    if ((first && !frames.has(first)) || (next && !frames.has(next))) return;
    const a = first ? frames.get(first)! : null, b = next ? frames.get(next)! : null;
    if ((!a && !b) || gain <= 0 || (!a && t <= 0) || (!b && t >= 1)) return;
    patches.push({ region, a, b, t: clamp(t), strength: clamp(gain) });
  };
  if (opts.override) {
    for (const { region, id, level } of opts.override) add(region, null, id, level);
    return patches;
  }

  const gazeLevel = clamp(Math.max(Math.abs(state.gazeX), Math.abs(state.gazeY)) * motion);
  for (const [region, lid] of [['eyeL', state.blinkL], ['eyeR', state.blinkR]] as const) {
    const blink = clamp((lid + Math.max(0, state.gazeY) * (1 - lid) * .12) * motion);
    const closed = interpolateTrack(BLINK_KEYS, BLINK_LEVELS, blink);
    add(region, closed.first, closed.next, closed.t);
    // Use the real squint photo only when this eye isn't already closing.
    if (blink < .25 && gazeLevel < .20) add(region, null, 'eye-squint', state.cheekRaise * motion * (1 - blink));
  }
  const strongest = <K extends keyof FaceState>(keys: readonly (readonly [K, string])[]) => keys.reduce<{ id?: string; amount: number }>((best, [control, id]) => {
    const amount = Number(state[control]) * motion;
    return amount > best.amount && frames.has(id) ? { id, amount } : best;
  }, { amount: 0 });
  const brow = strongest(BROW_KEYS);
  for (const side of ['browL', 'browR'] as const) add(side, null, brow.id, brow.amount);

  const jaw = state.jawOpen * motion;
  const viseme = VISEME_KEYS[state.viseme];
  const mouth = strongest(MOUTH_KEYS);
  if (viseme && frames.has(viseme)) {
    add('mouth', null, viseme, clamp(opts.visemeLevel ?? 1) * motion);
  } else if (jaw >= mouth.amount && jaw > 0) {
    const open = interpolateTrack(JAW_KEYS, JAW_LEVELS, jaw);
    add('mouth', open.first, open.next, open.t);
  } else add('mouth', null, mouth.id, mouth.amount);
  return patches;
}

/** Per-eye and per-brow cuts prevent a region keyframe from supplying the other side. */
export function patchOwns(region: PhotoRegion, x: number, y: number) {
  const [cx, cy, rx, ry] = PHOTO_BOXES[region];
  return Math.hypot((x - cx) / (rx + 22), (y - cy) / (ry + 18)) < 1;
}

export class PhotoMesh {
  private readonly base: Float32Array;
  private readonly positions: Float32Array;
  private readonly displacement: Float64Array;
  private readonly pinned: ReadonlySet<number>;
  private readonly triangleAreas: Float64Array;
  private readonly asset: MeshAsset;

  constructor(asset: MeshAsset) {
    this.asset = asset;
    this.base = Float32Array.from(asset.vertices.flat());
    this.positions = this.base.slice();
    this.displacement = new Float64Array(this.base.length);
    this.pinned = new Set(asset.boundary);
    this.triangleAreas = Float64Array.from(asset.triangles, (triangle) => this.area(triangle, 0));
  }

  private area([a, b, c]: MeshAsset['triangles'][number], scale: number) {
    const at = (i: number) => this.base[i] + this.displacement[i] * scale;
    const x = at(a * 2), y = at(a * 2 + 1);
    return (at(b * 2) - x) * (at(c * 2 + 1) - y) - (at(c * 2) - x) * (at(b * 2 + 1) - y);
  }

  build(patches: readonly PhotoPatch[]) {
    this.displacement.fill(0);
    for (const { a, b, t, region, strength } of patches) {
      for (const [source, part] of [[a, 1 - t], [b, t]] as const) {
        if (!source || !part || !strength) continue;
        for (const [index, dx, dy] of source.delta) {
          const [x, y] = this.asset.vertices[index];
          if (this.pinned.has(index) || !patchOwns(region, x, y)) continue;
          this.displacement[index * 2] += dx * part * strength;
          this.displacement[index * 2 + 1] += dy * part * strength;
        }
      }
    }
    const safe = (s: number) => this.asset.triangles.every((triangle, i) => this.area(triangle, s) >= this.triangleAreas[i] * .16);
    let scale = 1;
    if (!safe(scale)) {
      let low = 0, high = 1;
      for (let i = 0; i < 14; i++) {
        const middle = (low + high) / 2;
        if (safe(middle)) low = middle;
        else high = middle;
      }
      scale = low;
    }
    for (let i = 0; i < this.base.length; i++) this.positions[i] = this.base[i] + this.displacement[i] * scale;
    return { positions: this.positions, scale };
  }
}