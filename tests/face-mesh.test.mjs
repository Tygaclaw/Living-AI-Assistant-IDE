import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { FACE_CONTROLS, FACE_REGIONS, NEUTRAL_FACE, PortraitMesh, VISEMES, easeFacePose, resolveFaceState } from '../src/shared/face-mesh.ts';

const file = (path) => readFileSync(new URL(`../assets/face/${path}`, import.meta.url));
const asset = JSON.parse(file('face-lab-rig.json').toString('utf8'));
const base = asset.vertices.flat();
const neutral = resolveFaceState({ ...NEUTRAL_FACE });
const area = (p, [a, b, c]) => (p[2*b] - p[2*a]) * (p[2*c+1] - p[2*a+1]) - (p[2*c] - p[2*a]) * (p[2*b+1] - p[2*a+1]);
const areas = asset.triangles.map((triangle) => area(base, triangle));

function checkPose(mesh, value) {
  const { positions, applied } = mesh.deform(value);
  assert.ok(applied >= 0 && applied <= 1);
  for (const i of asset.boundary) assert.deepEqual([positions[i * 2], positions[i * 2 + 1]], asset.vertices[i]);
  for (let i = 0; i < areas.length; i++) assert.ok(area(positions, asset.triangles[i]) >= areas[i] * 0.159, `triangle ${i} folded`);
  return { positions, applied };
}

test('saved detections belong to the exact photo, and all nine named regions exist', () => {
  assert.equal(asset.sourceSha256, createHash('sha256').update(file('face-lab-reference.webp')).digest('hex'));
  assert.equal(asset.detector, 'portrait-guided-gradient-fit-v1');
  const regionNames = ['hair', 'forehead', 'brows', 'eyes', 'nose', 'cheeks', 'mouth', 'jaw', 'neckShoulders'];
  assert.deepEqual(Object.keys(asset.regions).sort(), regionNames.sort());
  for (const ids of [...Object.values(asset.landmarks), ...Object.values(asset.regions)]) {
    assert.ok(ids.length > 1);
    for (const i of ids) assert.ok(asset.vertices[i]);
  }
});

test('mesh edges are shared and the pinned outline covers the complete portrait', () => {
  const [x0, y0, x1, y1] = asset.bounds;
  assert.ok(areas.every((n) => n > 0));
  assert.equal(areas.reduce((a, b) => a + b, 0), 2 * (x1-x0) * (y1-y0));
  const edges = new Map();
  const boundary = new Set(asset.boundary);
  for (const [a,b,c] of asset.triangles) for (const [l,r] of [[a,b],[b,c],[c,a]]) {
    const key = `${Math.min(l,r)}:${Math.max(l,r)}`;
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  let outerEdges = 0;
  for (const [key, count] of edges) {
    assert.ok(count === 1 || count === 2);
    if (count === 1) {
      const [a, b] = key.split(':').map(Number);
      assert.ok(boundary.has(a) && boundary.has(b));
      outerEdges++;
    }
  }
  assert.equal(outerEdges, boundary.size);
});

test('every slider deforms the mesh across its range without folding, and Reset restores exact neutral', () => {
  const mesh = new PortraitMesh(asset);
  for (const { id, min, max } of FACE_CONTROLS) {
    for (const end of [min, max].filter(Boolean)) for (const fraction of [0.25, 0.5, 0.75, 1]) {
      const { positions, applied } = checkPose(mesh, { ...neutral, [id]: end * fraction });
      assert.ok(positions.some((n, i) => n !== base[i]), `${id} did not move`);
      assert.ok(applied > 0.8, `${id} is substantially limited in isolation`);
    }
  }
  for (const viseme of VISEMES.slice(1)) {
    const { positions } = checkPose(mesh, resolveFaceState({ ...NEUTRAL_FACE, viseme }));
    assert.ok(positions.some((n, i) => n !== base[i]), `${viseme} did not move`);
  }
  assert.deepEqual(Array.from(checkPose(mesh, neutral).positions), base);
});

test('a left lid test does not distort the other eye, and a jaw test leaves the brows still', () => {
  const mesh = new PortraitMesh(asset);
  const lidPoint = asset.landmarks.leftUpperLid[3];
  const blink = mesh.deform({ ...neutral, blinkL: 1 }).positions;
  assert.ok(blink[lidPoint * 2 + 1] > base[lidPoint * 2 + 1]);
  for (const i of asset.landmarks.rightIris) assert.deepEqual(Array.from(blink.slice(i*2, i*2+2)), asset.vertices[i]);
  const jaw = mesh.deform({ ...neutral, jawOpen: 1 }).positions;
  const lip = asset.landmarks.lowerLip[4];
  assert.ok(jaw[lip * 2 + 1] > base[lip * 2 + 1]);
  for (const i of asset.regions.brows) assert.deepEqual(Array.from(jaw.slice(i*2, i*2+2)), asset.vertices[i]);
});

test('each named region can be moved on its own with positive triangle areas', () => {
  const mesh = new PortraitMesh(asset);
  for (const region of FACE_REGIONS) {
    const { positions } = checkPose(mesh, resolveFaceState({ ...NEUTRAL_FACE, regionProbe: { region, lift: 1 } }));
    for (const i of asset.regions[region]) assert.ok(positions[i * 2 + 1] < base[i * 2 + 1], `${region} did not lift its anchor`);
  }
  const { positions } = mesh.deform(resolveFaceState({ ...NEUTRAL_FACE, regionProbe: { region: 'nose', lift: 1 } }));
  for (const i of asset.landmarks.leftIris) assert.deepEqual(Array.from(positions.slice(i*2, i*2+2)), asset.vertices[i]);
});

test('mixed extremes keep triangles positive and screen-target changes ease before they settle', () => {
  const mesh = new PortraitMesh(asset);
  for (const sign of [-1, 1]) for (const blinkL of [0.25, 0.7, 1]) for (const jawOpen of [0, 0.5, 1]) {
    checkPose(mesh, { ...neutral, headRoll: sign * 4, headYaw: sign * 12, headPitch: sign * 8, gazeX: sign, gazeY: sign,
      blinkL, blinkR: 1, browInnerUp: 1, browDown: 1, jawOpen, mouthPucker: 1, mouthWide: 1, cheekRaise: 1, breath: 1 });
  }
  const target = resolveFaceState({ ...NEUTRAL_FACE, lookAtTarget: { x: 1200, y: 400 } }, ({ x, y }) => ({ x: x / 1200, y: -y / 400 }));
  assert.equal(target.gazeX, 1);
  assert.equal(target.gazeY, -1);
  const current = { ...neutral };
  assert.equal(easeFacePose(current, target, 16), true);
  assert.ok(current.gazeX > 0 && current.gazeX < 1);
  for (let i = 0; i < 40; i++) easeFacePose(current, target, 16);
  assert.deepEqual(current, target);
});
