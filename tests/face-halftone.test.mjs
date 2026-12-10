import test from 'node:test';
import assert from 'node:assert/strict';
import { PORTRAIT, featureCoverage, portraitTone, rasterHalftone } from '../src/shared/face-halftone.ts';

test('full portrait grid keeps its aspect ratio and meets feature sampling floors', () => {
  const { columns, rows, width, height, padX, padY } = PORTRAIT;
  assert.ok(columns >= 200);
  assert.equal(columns * (height + 2 * padY), rows * (width + 2 * padX));
  const { leftEye, rightEye, leftIris, rightIris, mouth } = featureCoverage();
  assert.ok(leftEye >= 30 && rightEye >= 30);
  assert.ok(leftIris >= 10 && rightIris >= 10);
  assert.ok(mouth >= 45);
});

test('black and near-black stay empty after local contrast and hair processing', () => {
  const source = new Float32Array(32 * 48).fill(0.01);
  source[800] = 0.6;
  const field = portraitTone(source, 32, 48);
  assert.equal(field.filter(Boolean).length, 1);
  assert.ok(field[800] > 0.25);
});

test('all dots stay inside their own cell and output is byte-for-byte deterministic', () => {
  const strength = Float32Array.from({ length: 100 }, (_, i) => i / 99);
  const first = rasterHalftone(strength, 100, 1, 4);
  assert.deepEqual(first, rasterHalftone(strength, 100, 1, 4));
  assert.ok(first.strengthLevels >= 16);
  const single = rasterHalftone(new Float32Array([0, 1, 0]), 3, 1, 4);
  const xs = [];
  for (let i = 3; i < single.data.length; i += 4) if (single.data[i]) xs.push(Math.floor(i / 4) % 12);
  assert.equal(Math.min(...xs), 4);
  assert.equal(Math.max(...xs), 7);
  assert.ok(xs.every((x, i) => x + xs[xs.length - 1 - i] === 11));
});

test('a brighter dot gains edge pixels as well as opacity', () => {
  const pitch = 8;
  const draw = (level) => rasterHalftone(new Float32Array([level]), 1, 1, pitch).data;
  const dim = draw(0.15), bright = draw(0.85);
  const painted = (rgba) => rgba.filter((value, i) => i % 4 === 3 && value > 0).length;
  const center = ((pitch / 2) * pitch + pitch / 2) * 4 + 3;
  assert.ok(painted(bright) > painted(dim));
  assert.ok(bright[center] > dim[center]);
});
