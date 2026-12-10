/**
 * The Rig: decides how the face moves. Pure math, no graphics, unit-tested.
 * Every parameter follows its target with a critically damped spring, so
 * nothing snaps. Blinks follow a real curve; gaze uses saccades (quick jumps,
 * then crisp holds with tiny micro-movements).
 */
import { NEUTRAL_POSE, type FacePose } from './face-warp.ts';

export const RIG_STATES = ['idle', 'listening', 'thinking', 'working', 'talking', 'needs-you', 'happy', 'confused'] as const;
export type RigState = typeof RIG_STATES[number];

export interface RigSettings {
  springSpeed: number;        // spring stiffness (radians per second)
  saccadeMinMs: number;
  saccadeMaxMs: number;
  holdMinMs: number;
  holdMaxMs: number;
  blinkMinMs: number;
  blinkMaxMs: number;
  blinkCloseMs: number;
  blinkHoldMs: number;
  blinkOpenMs: number;
  doubleBlinkPercent: number;
  headSwayDegrees: number;
  breathAmount: number;       // share of size, e.g. 0.006
  breathPeriodMs: number;
  needsYouTiltDegrees: number;
  listenLean: number;         // share of size, e.g. 0.02
  happyHoldMs: number;        // 0 = stay happy
  faceHeightPx: number;       // picture pixels the face crop spans (for lean and nod distances)
}

interface Targets {
  lid: number; gazeX: number; gazeY: number; gazeRange: number;
  browL: number; browR: number; browInner: number; smile: number;
  roll: number; lean: number; turn: number; blinkScale: number; holdScale: number;
}

const BASE: Targets = {
  lid: 0, gazeX: 0, gazeY: 0, gazeRange: 0.35, browL: 0, browR: 0, browInner: 0, smile: 0,
  roll: 0, lean: 0, turn: 0, blinkScale: 1, holdScale: 1,
};

/** What each state asks of the face. Roll is in units of needsYouTiltDegrees. */
export function stateTargets(state: RigState, sinceMs: number): Targets {
  switch (state) {
    case 'listening': return { ...BASE, lid: -0.35, browL: 0.25, browR: 0.25, gazeRange: 0.08, lean: 1, holdScale: 2 };
    case 'thinking': return { ...BASE, gazeX: 0.55, gazeY: -0.75, gazeRange: 0.2, browL: -0.15, browR: -0.15, browInner: 0.15 };
    case 'working': return { ...BASE, gazeX: 0.7, gazeY: 0.45, gazeRange: 0.12, browL: -0.3, browR: -0.3, turn: 1, blinkScale: 1.6, holdScale: 1.3 };
    case 'talking': return { ...BASE, gazeRange: 0.12, browL: 0.1, browR: 0.1 };
    case 'needs-you': return { ...BASE, lid: -0.25, browInner: 0.9, browL: 0.15, browR: 0.15, gazeRange: 0.05, roll: 1, blinkScale: 1.4 };
    case 'happy': return { ...BASE, lid: 0.3, smile: 1, browL: 0.35, browR: 0.35, gazeRange: 0.15 };
    case 'confused': {
      const glancing = sinceMs < 1400;
      return { ...BASE, browL: 0.85, browR: -0.6, smile: -0.5, roll: -0.7, gazeX: glancing ? -0.6 : 0, gazeY: glancing ? 0.6 : 0, gazeRange: 0.1 };
    }
    default: return { ...BASE };
  }
}

/** Blink closure 0..1 at time t into a blink: fast close, short hold, slower open. */
export function blinkCurve(t: number, closeMs: number, holdMs: number, openMs: number): number {
  if (t <= 0) return 0;
  if (t < closeMs) { const u = t / closeMs; return u * u; }
  if (t < closeMs + holdMs) return 1;
  const u = (t - closeMs - holdMs) / openMs;
  if (u >= 1) return 0;
  const inv = 1 - u;
  return inv * inv * (3 - 2 * inv) ;
}

export class Spring {
  value: number;
  velocity = 0;
  constructor(value = 0) { this.value = value; }
  step(target: number, omega: number, dtSec: number): number {
    // Critically damped; sub-step for stability at low frame rates.
    const steps = Math.max(1, Math.ceil(dtSec * omega / 0.25));
    const h = dtSec / steps;
    for (let i = 0; i < steps; i += 1) {
      const accel = omega * omega * (target - this.value) - 2 * omega * this.velocity;
      this.velocity += accel * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}

export interface RigOutput {
  /** Everything, including head tilt, lean and breathing, is applied to the picture BEFORE the dots, so the dot grid never rotates or scales. */
  pose: FacePose;
  blinking: boolean;
  moving: boolean;
}

export class FaceRig {
  private s: RigSettings;
  private rng: () => number;
  private time = 0;
  private state: RigState = 'idle';
  private stateStart = 0;
  private springs: Record<'lid' | 'browL' | 'browR' | 'browInner' | 'smile' | 'roll' | 'lean' | 'turn' | 'nod', Spring>;
  private gaze = { x: 0, y: 0 };
  private saccade: { fromX: number; fromY: number; toX: number; toY: number; start: number; duration: number } | null = null;
  private holdUntil = 0;
  private blinkStart = -1;
  private blinkQueue: number[] = [];
  private nextBlink = 0;
  private mouth = 0;
  private lastPeak = 0;
  stats = { blinks: 0, doubleBlinks: 0, saccades: 0 };

  constructor(settings: RigSettings, rng: () => number = Math.random) {
    this.s = settings;
    this.rng = rng;
    this.springs = {
      lid: new Spring(), browL: new Spring(), browR: new Spring(), browInner: new Spring(), smile: new Spring(),
      roll: new Spring(), lean: new Spring(), turn: new Spring(), nod: new Spring(),
    };
    this.nextBlink = this.randomBetween(settings.blinkMinMs, settings.blinkMaxMs);
    this.holdUntil = this.randomBetween(settings.holdMinMs, settings.holdMaxMs);
  }

  private randomBetween(a: number, b: number) { return a + (b - a) * this.rng(); }

  get currentState() { return this.state; }

  setState(state: RigState) {
    if (state === this.state) return;
    this.state = state;
    this.stateStart = this.time;
    this.holdUntil = this.time; // look somewhere new soon
    if (state === 'happy') this.springs.nod.velocity += 0.06; // small nod
  }

  /** Mouth opening 0..1 from the sound (already smoothed). */
  setMouth(level: number) {
    if (level > 0.6 && this.mouth <= 0.6 && this.time - this.lastPeak > 400) {
      this.lastPeak = this.time;
      this.springs.nod.velocity += 0.02;
      this.springs.browL.velocity += 0.8;
      this.springs.browR.velocity += 0.8;
    }
    this.mouth = Math.min(1, Math.max(0, level));
  }

  /** Start a blink now (or soon). */
  blink(double = false) {
    if (this.blinkStart >= 0) return;
    this.blinkStart = this.time;
    this.stats.blinks += 1;
    const total = this.s.blinkCloseMs + this.s.blinkHoldMs + this.s.blinkOpenMs;
    if (double) {
      this.stats.doubleBlinks += 1;
      this.blinkQueue.push(this.time + total + 60);
    }
  }

  step(dtMs: number): RigOutput {
    const s = this.s;
    this.time += dtMs;
    const t = this.time;
    const dt = dtMs / 1000;
    const since = t - this.stateStart;
    let target = stateTargets(this.state, since);
    if (this.state === 'happy' && s.happyHoldMs > 0 && since > s.happyHoldMs) {
      this.state = 'idle';
      this.stateStart = t;
      target = stateTargets('idle', 0);
    }

    // Springs toward state targets.
    const w = s.springSpeed;
    const lidBase = this.springs.lid.step(target.lid, w, dt);
    const browL = this.springs.browL.step(target.browL, w, dt);
    const browR = this.springs.browR.step(target.browR, w, dt);
    const browInner = this.springs.browInner.step(target.browInner, w, dt);
    const smile = this.springs.smile.step(target.smile, w, dt);
    const roll = this.springs.roll.step(target.roll, w * 0.6, dt);
    const lean = this.springs.lean.step(target.lean, w * 0.6, dt);
    const turn = this.springs.turn.step(target.turn, w * 0.6, dt);
    const nod = this.springs.nod.step(0, w * 0.8, dt);

    // Saccades: hold crisply, then jump.
    if (!this.saccade && t >= this.holdUntil) {
      const toX = Math.max(-1, Math.min(1, target.gazeX + (this.rng() * 2 - 1) * target.gazeRange));
      const toY = Math.max(-1, Math.min(1, target.gazeY + (this.rng() * 2 - 1) * target.gazeRange * 0.5));
      this.saccade = { fromX: this.gaze.x, fromY: this.gaze.y, toX, toY, start: t, duration: this.randomBetween(s.saccadeMinMs, s.saccadeMaxMs) };
      this.stats.saccades += 1;
      if (this.rng() < 0.15) this.blink(false);
    }
    if (this.saccade) {
      const u = Math.min(1, (t - this.saccade.start) / this.saccade.duration);
      const e = 1 - (1 - u) * (1 - u) * (1 - u);
      this.gaze.x = this.saccade.fromX + (this.saccade.toX - this.saccade.fromX) * e;
      this.gaze.y = this.saccade.fromY + (this.saccade.toY - this.saccade.fromY) * e;
      if (u >= 1) {
        this.saccade = null;
        this.holdUntil = t + this.randomBetween(s.holdMinMs, s.holdMaxMs) * target.holdScale;
      }
    }
    // Tiny micro-movements while holding (smooth, very small).
    const microX = 0.015 * Math.sin(t * 0.0031) + 0.01 * Math.sin(t * 0.0077);
    const microY = 0.012 * Math.sin(t * 0.0043 + 1.3);

    // Blinks.
    if (this.blinkStart < 0 && this.blinkQueue.length && t >= this.blinkQueue[0]) {
      this.blinkQueue.shift();
      this.blinkStart = t;
      this.stats.blinks += 1;
    }
    if (this.blinkStart < 0 && t >= this.nextBlink) {
      this.blink(this.rng() * 100 < s.doubleBlinkPercent);
      this.nextBlink = t + this.randomBetween(s.blinkMinMs, s.blinkMaxMs) * target.blinkScale;
    }
    let blink = 0;
    if (this.blinkStart >= 0) {
      blink = blinkCurve(t - this.blinkStart, s.blinkCloseMs, s.blinkHoldMs, s.blinkOpenMs);
      if (t - this.blinkStart >= s.blinkCloseMs + s.blinkHoldMs + s.blinkOpenMs) this.blinkStart = -1;
    }

    const gazeX = this.gaze.x + microX;
    const gazeY = this.gaze.y + microY;
    // Upper lid follows vertical gaze.
    const lidOpen = lidBase + gazeY * 0.22;
    const lid = lidOpen + blink * (1 - lidOpen);

    // Rigid motion of the finished dots: sway, breathing, lean, tilt, nod.
    const sway = s.headSwayDegrees * (0.6 * Math.sin(t * 0.00041) + 0.4 * Math.sin(t * 0.00113 + 2.1));
    const breath = Math.sin((t / s.breathPeriodMs) * Math.PI * 2);
    const pose: FacePose = {
      ...NEUTRAL_POSE,
      lidL: lid, lidR: lid, gazeX, gazeY,
      browL: browL + this.mouth * 0.15, browR: browR + this.mouth * 0.15, browInner,
      mouthOpen: this.mouth, smile,
      headRoll: roll * s.needsYouTiltDegrees + sway,
      headScale: 1 + s.breathAmount * (breath * 0.5 + 0.5) + lean * s.listenLean,
      headDx: turn * 0.012 * s.faceHeightPx,
      headDy: (-s.breathAmount * 0.4 * breath + nod) * s.faceHeightPx,
    };
    return {
      pose,
      blinking: blink > 0,
      moving: blink > 0 || Boolean(this.saccade) || this.mouth > 0,
    };
  }
}

/** Repeatable random numbers so the report is the same every run. */
export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
