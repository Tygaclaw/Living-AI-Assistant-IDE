import { clamp } from '../../shared/face-dots.ts';

export const FACE_STATES = ['idle', 'listening', 'thinking', 'working', 'talking', 'needs-you', 'happy', 'confused'] as const;
export type FaceState = typeof FACE_STATES[number];

/** Katana-style labels: short and in sentence case. */
export const FACE_LABELS: Record<FaceState, string> = {
  idle: 'Ready',
  listening: 'Listening',
  thinking: 'Thinking',
  working: 'Working',
  talking: 'Speaking',
  'needs-you': 'Needs you',
  happy: 'Done',
  confused: 'Hit a problem',
};

export interface MouthPoseBlend {
  lowerPose: 0 | 1 | 2 | 3;
  upperPose: 0 | 1 | 2 | 3;
  blend: number;
}

export function mapRmsToMouthLevel(rms: number, noiseFloor: number, gain: number, openThreshold: number): number {
  const level = clamp((rms - noiseFloor) * gain, 0, 1);
  return level < openThreshold ? 0 : level;
}

export function approachMouthLevel(current: number, target: number, elapsedMs: number, attackMs: number, releaseMs: number): number {
  const safeCurrent = clamp(current, 0, 1);
  const safeTarget = clamp(target, 0, 1);
  const elapsed = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  if (safeTarget >= safeCurrent) {
    if (!(attackMs > Number.EPSILON)) return safeTarget;
    return Math.min(safeTarget, safeCurrent + elapsed / attackMs);
  }
  if (!(releaseMs > Number.EPSILON)) return safeTarget;
  const next = safeCurrent - elapsed / releaseMs;
  return next - safeTarget <= Number.EPSILON ? safeTarget : Math.max(safeTarget, next);
}

export function getMouthPoseBlend(level: number, smallLevel: number, mediumLevel: number, wideLevel: number): MouthPoseBlend {
  const amount = clamp(level, 0, 1);
  if (!amount) return { lowerPose: 0, upperPose: 0, blend: 0 };

  const thresholds = [smallLevel, mediumLevel, wideLevel]
    .map((threshold) => clamp(threshold, 0, 1))
    .sort((left, right) => left - right);
  const ordered = thresholds.map((threshold, index) => Math.max(threshold, index ? thresholds[index - 1] + 0.001 : 0.001));
  let previous = 0;
  for (let pose = 0; pose < ordered.length; pose += 1) {
    const next = ordered[pose];
    if (amount <= next) {
      const span = Math.max(next - previous, 0.001);
      return {
        lowerPose: pose as 0 | 1 | 2,
        upperPose: (pose + 1) as 1 | 2 | 3,
        blend: clamp((amount - previous) / span, 0, 1),
      };
    }
    previous = next;
  }
  return { lowerPose: 3, upperPose: 3, blend: 0 };
}
