import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import {
  bayerMatrix,
  bayerThreshold,
  bootLevel,
  ditherGrid,
  flipFraction,
  gridRows,
  quantizeLevel,
  reduceToGrid,
  scanPosition,
  smoothingAlpha,
  snapPitch,
  toneCurve,
  valueNoise3,
} from '../src/shared/face-dots.ts';
import { evaluateGates, FACE_GATES, measureRegions } from '../src/shared/face-gates.ts';
import { SETTINGS_REGISTRY } from '../src/main/settings/registry.ts';

const projectRoot = process.cwd();

test('Bayer matrices are valid permutations', () => {
  for (const size of [2, 4, 8]) {
    const matrix = bayerMatrix(size);
    assert.equal(matrix.length, size * size);
    assert.deepEqual([...matrix].sort((a, b) => a - b), Array.from({ length: size * size }, (_, i) => i));
  }
  assert.deepEqual(bayerMatrix(4).slice(0, 4), [0, 8, 2, 10]);
  assert.throws(() => bayerMatrix(6));
});

test('dither thresholds are tied to the grid and stable across frames', () => {
  const matrix = bayerMatrix(4);
  assert.equal(bayerThreshold(matrix, 4, 0, 0), 0.5 / 16);
  assert.equal(bayerThreshold(matrix, 4, 5, 9), bayerThreshold(matrix, 4, 1, 1));
  const values = new Float32Array(64).fill(0.4);
  const a = ditherGrid(values, 8, 8, matrix, 4, 2, 1);
  const b = ditherGrid(values, 8, 8, matrix, 4, 2, 1);
  assert.equal(flipFraction(a, b), 0, 'the same picture must give the same dots every frame');
});

test('a known gradient maps to the expected dot density', () => {
  const matrix = bayerMatrix(8);
  for (const level of [0, 0.25, 0.5, 0.75, 1]) {
    const values = new Float32Array(64 * 64).fill(level);
    const dots = ditherGrid(values, 64, 64, matrix, 8, 2, 1);
    const density = dots.reduce((sum, v) => sum + (v > 0 ? 1 : 0), 0) / dots.length;
    assert.ok(Math.abs(density - level) < 1 / 64 + 1e-9, `level ${level} gave density ${density}`);
  }
});

test('three-level quantising stays in range and is monotonic', () => {
  let previous = -1;
  for (let v = 0; v <= 1; v += 0.01) {
    const q = quantizeLevel(v, 0.5, 3);
    assert.ok(q >= 0 && q <= 1);
    assert.ok(q >= previous);
    previous = q;
  }
});

test('tone curve crushes blacks and keeps highlights', () => {
  const tone = { blackPoint: 0.1, whitePoint: 0.8, gamma: 1, contrast: 1 };
  assert.equal(toneCurve(0.05, tone), 0);
  assert.equal(toneCurve(0.9, tone), 1);
  assert.ok(toneCurve(0.45, tone) > 0.4 && toneCurve(0.45, tone) < 0.6);
});

test('dot pitch is a whole number of device pixels, never below the minimum', () => {
  assert.equal(snapPitch(4, 1, 3), 4);
  assert.equal(snapPitch(4, 1.25, 3), 5);
  assert.equal(snapPitch(4, 2, 3), 8);
  assert.equal(snapPitch(2, 1, 3), 3);
  assert.equal(gridRows(64, { x: 0, y: 0, width: 320, height: 400 }), 80);
});

test('reducing averages each cell', () => {
  const lum = new Float32Array(16).fill(0);
  lum.fill(1, 0, 8);
  const grid = reduceToGrid(lum, 4, 4, { x: 0, y: 0, width: 4, height: 4 }, 2, 2, 2);
  assert.deepEqual([...grid], [1, 1, 0, 0]);
});

test('time smoothing, fade-in and sweep behave', () => {
  assert.equal(smoothingAlpha(16, 0), 1);
  assert.ok(smoothingAlpha(16, 120) > 0 && smoothingAlpha(16, 120) < 0.2);
  assert.equal(bootLevel(0, 1000), 0);
  assert.equal(bootLevel(1000, 1000), 1);
  assert.equal(bootLevel(0, 0), 1);
  assert.equal(scanPosition(-1, 1000, 0.1), null);
  assert.equal(scanPosition(1001, 1000, 0.1), null);
  assert.ok(scanPosition(500, 1000, 0.1) > 0.4 && scanPosition(500, 1000, 0.1) < 0.6);
});

test('shimmer noise is smooth over time, never random per frame', () => {
  const step = 0.15 / 30;
  for (let i = 0; i < 50; i += 1) {
    const a = valueNoise3(i * 0.37, i * 0.11, i * step);
    const b = valueNoise3(i * 0.37, i * 0.11, (i + 1) * step);
    assert.ok(Math.abs(a - b) < 0.02, 'one frame of shimmer must change very little');
  }
});

test('gates report in plain words and flag a dead or noisy idle', () => {
  const base = { onBrightness: 0.95, highlightFill: { cheek: 0.8 }, eyeCells: { eyeL: { width: 10, height: 5 } }, mouthCells: { width: 11, height: 4 } };
  const calm = evaluateGates({ ...base, idleFlips: [0.002, 0.003] });
  assert.ok(calm.every((gate) => gate.pass !== false), JSON.stringify(calm));
  const dead = evaluateGates({ ...base, idleFlips: [0, 0] });
  assert.equal(dead.find((gate) => gate.name === 'Idle stability').pass, false);
  const small = measureRegions({ eyeL: { x: 0, y: 0, width: 20, height: 10 } }, { x: 0, y: 0, width: 320, height: 400 }, 64, 80);
  assert.ok(small.eyeCells.eyeL.width < FACE_GATES.eyeWidthMin);
});

test('the Face Pack manifest is valid and its boxes stay inside the picture', async () => {
  const manifest = JSON.parse(await readFile(join(projectRoot, 'assets/face/pack/manifest.json'), 'utf8'));
  assert.ok((await stat(join(projectRoot, 'assets/face/pack', manifest.base))).size > 1000, 'base picture must exist');
  const inside = (box) => box.x >= 0 && box.y >= 0 && box.x + box.width <= manifest.size.width && box.y + box.height <= manifest.size.height;
  assert.ok(inside(manifest.crop), 'crop must be inside the picture');
  for (const [name, box] of Object.entries(manifest.regions)) assert.ok(inside(box), `${name} must be inside the picture`);
  for (const name of [...manifest.detailRegions, ...manifest.highlightRegions]) assert.ok(manifest.regions[name], `${name} must be a known region`);
});

test('every dot engine setting is registered with a name, explanation, default and range', () => {
  const needed = ['face.dotColumns', 'face.dotFill', 'face.toneLevels', 'face.ditherSize', 'face.blackPoint', 'face.whitePoint',
    'face.gamma', 'face.contrast', 'face.localSharpen', 'face.eyeDetailBoost', 'face.dotSmoothing', 'face.shimmerAmount',
    'face.shimmerSpeed', 'face.idleFps', 'face.bootInMs', 'face.packFolder', 'face.fallbackRenderer'];
  for (const id of needed) {
    const setting = SETTINGS_REGISTRY.find((entry) => entry.id === id);
    assert.ok(setting, `${id} must be in the registry`);
    assert.ok(setting.name && setting.description);
    if (setting.type === 'number') assert.ok(Number.isFinite(setting.min) && Number.isFinite(setting.max));
  }
  const shimmer = SETTINGS_REGISTRY.find((entry) => entry.id === 'face.shimmerSpeed');
  assert.ok(shimmer.max <= 0.15, 'shimmer must stay under 0.15 waves per second');
});

async function sourceFiles(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const full = join(folder, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|glsl)$/.test(entry.name) ? [full] : [];
  }));
  return nested.flat();
}

test('no shapes are drawn on the face: every feature comes from picture data', async () => {
  const banned = /\b(?:arc|ellipse|lineTo|quadraticCurveTo|bezierCurveTo)\(/;
  for (const file of await sourceFiles(join(projectRoot, 'src/renderer/face'))) {
    const source = (await readFile(file, 'utf8')).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.doesNotMatch(source, banned, `${relative(projectRoot, file)} draws a shape on the face`);
  }
});

test('the face dithers once at the end and never sleeps', async () => {
  const component = await readFile(join(projectRoot, 'src/renderer/face/FaceCharacter.tsx'), 'utf8');
  const engine = await readFile(join(projectRoot, 'src/renderer/face/dot-engine.ts'), 'utf8');
  assert.match(component, /face\.idleFps/, 'the loop must keep running at the resting frame rate');
  assert.match(component, /raf = requestAnimationFrame\(tick\);\s*\n\s*if \(!ready/, 'every frame schedules the next one before anything else');
  assert.match(engine, /dots\.frag\.glsl\?raw/);
  assert.doesNotMatch(component, /getImageData|disableHardwareAcceleration/);
});
