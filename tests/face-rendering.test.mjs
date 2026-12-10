import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approachMouthLevel,
  FACE_LABELS,
  FACE_STATES,
  getMouthPoseBlend,
  mapRmsToMouthLevel,
} from '../src/renderer/face/face-rendering.ts';

test('all eight face states exist with short sentence-case labels', () => {
  assert.deepEqual([...FACE_STATES], ['idle', 'listening', 'thinking', 'working', 'talking', 'needs-you', 'happy', 'confused']);
  for (const state of FACE_STATES) {
    const label = FACE_LABELS[state];
    assert.ok(label, `${state} needs a label`);
    assert.equal(label[0], label[0].toUpperCase());
    assert.notEqual(label, label.toUpperCase(), `${state} label must not be all capitals`);
  }
});

test('audio loudness ignores quiet noise and maps voiced sound to an opening level', () => {
  assert.equal(mapRmsToMouthLevel(0.01, 0.02, 12, 0.08), 0);
  assert.ok(Math.abs(mapRmsToMouthLevel(0.06, 0.02, 12, 0.08) - 0.48) < Number.EPSILON);
  assert.equal(mapRmsToMouthLevel(0.2, 0.02, 12, 0.08), 1);
});

test('mouth blends through closed, small, medium and wide shapes', () => {
  assert.deepEqual(getMouthPoseBlend(0, 0.25, 0.5, 0.75), { lowerPose: 0, upperPose: 0, blend: 0 });
  assert.deepEqual(getMouthPoseBlend(0.125, 0.25, 0.5, 0.75), { lowerPose: 0, upperPose: 1, blend: 0.5 });
  assert.deepEqual(getMouthPoseBlend(0.375, 0.25, 0.5, 0.75), { lowerPose: 1, upperPose: 2, blend: 0.5 });
  assert.deepEqual(getMouthPoseBlend(0.625, 0.25, 0.5, 0.75), { lowerPose: 2, upperPose: 3, blend: 0.5 });
  assert.deepEqual(getMouthPoseBlend(1, 0.25, 0.5, 0.75), { lowerPose: 3, upperPose: 3, blend: 0 });
});

test('mouth release reaches closed within its configured window', () => {
  let level = 1;
  for (let frame = 0; frame < 5; frame += 1) {
    level = approachMouthLevel(level, 0, 16, 45, 80);
  }
  assert.equal(level, 0);
  assert.equal(approachMouthLevel(0, 1, 45, 45, 80), 1);
});
