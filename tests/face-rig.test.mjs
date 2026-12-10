import test from 'node:test';
import assert from 'node:assert/strict';
import { blinkCurve, FaceRig, RIG_STATES, Spring, stateTargets } from '../src/shared/face-rig.ts';
import { NEUTRAL_POSE, warpSource, mouthShade } from '../src/shared/face-warp.ts';

const SETTINGS = {
  springSpeed: 10.4, saccadeMinMs: 60, saccadeMaxMs: 100, holdMinMs: 800, holdMaxMs: 3000,
  blinkMinMs: 3000, blinkMaxMs: 6000, blinkCloseMs: 80, blinkHoldMs: 40, blinkOpenMs: 160,
  doubleBlinkPercent: 15, headSwayDegrees: 0.6, breathAmount: 0.006, breathPeriodMs: 7000,
  needsYouTiltDegrees: 3.5, listenLean: 0.02, happyHoldMs: 4000, faceHeightPx: 810,
};

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

const GEOMETRY = {
  eyeL: { cx: 406, cy: 572, hw: 56, hh: 20 }, eyeR: { cx: 633, cy: 556, hw: 57, hh: 19 },
  brows: { cx: 515, cy: 512, hw: 190, hh: 28 }, mouth: { cx: 535, cy: 792, hw: 100, hh: 32 }, chinY: 945, pivotX: 520, pivotY: 1000,
  lidSkin: 1.3, lashBand: 0.9, mouthShade: 0.85, gazeShiftX: 0.38, gazeShiftY: 0.3, mouthDrop: 1.1, smileLift: 0.35, browLift: 0.45,
};

test('blink curve closes fast, holds, then opens more slowly', () => {
  assert.equal(blinkCurve(0, 80, 40, 160), 0);
  assert.ok(blinkCurve(40, 80, 40, 160) < 0.5, 'closing starts slowly (eased)');
  assert.equal(blinkCurve(100, 80, 40, 160), 1);
  assert.ok(blinkCurve(200, 80, 40, 160) > 0 && blinkCurve(200, 80, 40, 160) < 1);
  assert.equal(blinkCurve(300, 80, 40, 160), 0);
  let previous = 1;
  for (let t = 120; t <= 280; t += 5) { const v = blinkCurve(t, 80, 40, 160); assert.ok(v <= previous + 1e-9); previous = v; }
});

test('springs settle without big overshoot and never snap', () => {
  const spring = new Spring(0);
  let max = 0;
  let last = 0;
  for (let i = 0; i < 120; i += 1) {
    const v = spring.step(1, 10.4, 1 / 60);
    max = Math.max(max, v);
    assert.ok(Math.abs(v - last) < 0.2, 'no snap between frames');
    last = v;
  }
  assert.ok(max <= 1.02, `overshoot ${max}`);
  assert.ok(Math.abs(last - 1) < 0.01, 'settles on the target');
});

test('blinks happen at the configured gaps and about 15% are double', () => {
  const rig = new FaceRig(SETTINGS, seeded(1));
  for (let t = 0; t < 30 * 60 * 1000; t += 16) rig.step(16);
  const singles = rig.stats.blinks - rig.stats.doubleBlinks * 2;
  const events = singles + rig.stats.doubleBlinks;
  const rate = rig.stats.doubleBlinks / events;
  assert.ok(events > 250 && events < 700, `blink events ${events}`);
  assert.ok(rate > 0.08 && rate < 0.24, `double-blink share ${rate}`);
});

test('gaze jumps quickly then holds still', () => {
  const rig = new FaceRig(SETTINGS, seeded(3));
  const samples = [];
  for (let t = 0; t < 20000; t += 16) samples.push(rig.step(16).pose.gazeX);
  let bigMoves = 0;
  for (let i = 1; i < samples.length; i += 1) if (Math.abs(samples[i] - samples[i - 1]) > 0.03) bigMoves += 1;
  assert.ok(bigMoves > 3, 'the eyes do move');
  assert.ok(bigMoves / samples.length < 0.08, 'most of the time the eyes hold');
});

test('every state gives the face a different target and all values stay in range', () => {
  const signatures = new Set(RIG_STATES.map((state) => JSON.stringify(stateTargets(state, 0))));
  assert.equal(signatures.size, RIG_STATES.length);
  for (const state of RIG_STATES) {
    const rig = new FaceRig(SETTINGS, seeded(5));
    rig.setState(state);
    for (let t = 0; t < 3000; t += 16) {
      const { pose } = rig.step(16);
      assert.ok(Math.abs(pose.headRoll) <= 4.5 && Math.abs(pose.headScale - 1) < 0.05, `${state} head out of range`);
      for (const [key, value] of Object.entries(pose).filter(([name]) => !name.startsWith('head'))) {
        assert.ok(Number.isFinite(value) && value >= -1.5 && value <= 1.5, `${state} ${key}=${value}`);
      }
    }
  }
});

test('the mouth follows the sound and closes when it stops', () => {
  const rig = new FaceRig(SETTINGS, seeded(9));
  rig.setMouth(0.8);
  assert.equal(rig.step(16).pose.mouthOpen, 0.8);
  rig.setMouth(0);
  assert.equal(rig.step(16).pose.mouthOpen, 0);
});

test('the warp only moves the face where it should', () => {
  const far = warpSource(100, 100, GEOMETRY, { ...NEUTRAL_POSE, lidL: 1, lidR: 1, mouthOpen: 1, smile: 1, browL: 1 });
  assert.deepEqual(far, [100, 100], 'pixels far from the features never move');
  assert.deepEqual(warpSource(406, 572, GEOMETRY, NEUTRAL_POSE), [406, 572], 'neutral pose shows the photo as it is');
  const closed = warpSource(406, 572, GEOMETRY, { ...NEUTRAL_POSE, lidL: 1 });
  assert.notDeepEqual(closed, [406, 572], 'a closed eye shows different pixels at the eye centre');
  const looking = warpSource(406, 572, GEOMETRY, { ...NEUTRAL_POSE, gazeX: 1 });
  assert.ok(looking[0] < 406, 'looking right pulls iris pixels from the left');
  assert.equal(mouthShade(535, 800, GEOMETRY, NEUTRAL_POSE), 0);
  assert.ok(mouthShade(535, 800, GEOMETRY, { ...NEUTRAL_POSE, mouthOpen: 1 }) > 0.3, 'the open mouth is dark inside');
});

test('state changes move the face smoothly, with no sudden jumps in head position', () => {
  const rig = new FaceRig({ ...SETTINGS, blinkMinMs: 1e9, blinkMaxMs: 1e9 }, seeded(11));
  let last = rig.step(16).pose;
  for (const state of ['listening', 'needs-you', 'happy', 'confused', 'working', 'idle']) {
    rig.setState(state);
    for (let t = 0; t < 1500; t += 16) {
      const pose = rig.step(16).pose;
      assert.ok(Math.abs(pose.headRoll - last.headRoll) < 0.4, `${state}: tilt jumped`);
      assert.ok(Math.abs(pose.headScale - last.headScale) < 0.004, `${state}: size jumped`);
      assert.ok(Math.abs(pose.headDx - last.headDx) < 2 && Math.abs(pose.headDy - last.headDy) < 2, `${state}: position jumped`);
      last = pose;
    }
  }
});