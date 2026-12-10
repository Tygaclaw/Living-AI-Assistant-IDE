import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEUTRAL_FACE } from '../src/shared/face-mesh.ts';
import { BLINK_KEYS, JAW_KEYS, JAW_LEVELS, PHOTO_GAZES, PhotoMesh, interpolateTrack, irisForState, selectPhotoPatches } from '../src/shared/face-photo-state.ts';

const file = (name) => readFileSync(new URL(`../assets/${name}`, import.meta.url));
const json = (name) => JSON.parse(file(name).toString('utf8'));
const manifest = json('poses/poses.json');
const prepared = json('poses/pose-runtime.json');
const registrations = json('poses/landmarks.json').images;
const asset = json('face/face-lab-rig.json');
const frames = new Map(prepared.frames.map((pose) => [pose.id, pose]));
const neutral = { ...NEUTRAL_FACE };
const area = (p, [a,b,c]) => (p[2*b]-p[2*a])*(p[2*c+1]-p[2*a+1]) - (p[2*c]-p[2*a])*(p[2*b+1]-p[2*a+1]);

test('all 84 library images are native-size non-overlapping crops with offline registration records', () => {
  assert.equal(manifest.poses.length, 84);
  assert.equal(new Set(manifest.poses.map((item) => item.id)).size, 84);
  assert.deepEqual(registrations.map(({ id }) => id), manifest.poses.map(({ id }) => id));
  for (const pose of manifest.poses) {
    const bytes = file(`poses/${pose.file}`), [x0,y0,x1,y1] = pose.crop;
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [x1-x0,y1-y0]);
    const other = manifest.poses.filter((item) => item.id !== pose.id && item.sheet === pose.sheet);
    for (const item of other) {
      const [a,b,c,d] = item.crop;
      assert.ok(x1 <= a || c <= x0 || y1 <= b || d <= y0, `${item.id} overlaps ${pose.id}`);
    }
  }
  assert.match(manifest.missing.join(' '), /head-angle sheet/i);
});

test('blink and jaw tracks use the actual supported photos and clamp instead of extrapolating', () => {
  for (const id of [...BLINK_KEYS, ...JAW_KEYS].filter(Boolean)) assert.ok(frames.has(id));
  assert.deepEqual(interpolateTrack(JAW_KEYS,JAW_LEVELS,-5), { first:null,next:'mouth-open-25',t:0 });
  assert.deepEqual(interpolateTrack(JAW_KEYS,JAW_LEVELS,5), { first:'mouth-open-50',next:'mouth-ah',t:1 });
  const leftBlink = selectPhotoPatches({ ...neutral, blinkL:1 },frames);
  assert.deepEqual(leftBlink.map(({ region,b,t }) => [region,b.id,t]), [['eyeL','blink-full',1]]);
  assert.equal(selectPhotoPatches({ ...neutral, headYaw:12, breath:1 },frames).length,0, 'missing head and shoulder photos must never fall back to rubber motion');
});

test('gaze uses one calibrated iris displacement per eye, and a fully closed lid hides it', () => {
  assert.ok(PHOTO_GAZES.every((id) => frames.get(id)?.irisShift.length === 2));
  const right = irisForState({ ...neutral, gazeX:1 }, frames);
  const mid = irisForState({ ...neutral, gazeX:.5 }, frames);
  const shut = irisForState({ ...neutral, gazeX:1, blinkR:1 }, frames);
  assert.ok(right.every(([x]) => x > 0));
  assert.deepEqual(mid.map(([x]) => x), right.map(([x]) => x * .5));
  assert.equal(shut[1][2],0);
  assert.equal(shut[0][2],1);
  assert.equal(selectPhotoPatches({ ...neutral, gazeX:1 },frames).length,0,'do not fade over a second whole-eye texture');
});

test('mixed photo patches share a pinned positive mesh and neutral restores the exact grid', () => {
  const mesh = new PhotoMesh(asset);
  const initial = asset.vertices.flat();
  for (const f of [.25,.5,.75,1]) {
    const state = { ...neutral, gazeY:f, gazeX:-f, blinkL:f, browInnerUp:f, jawOpen:f };
    const patches = selectPhotoPatches(state, frames);
    assert.ok(patches.some((it)=>it.region==='mouth') && patches.some((it)=>it.region==='browR'));
    const { positions } = mesh.build(patches);
    for (const i of asset.boundary) assert.deepEqual([...positions.slice(i*2,i*2+2)],asset.vertices[i]);
    for (const tri of asset.triangles) assert.ok(area(positions,tri) > area(initial,tri)*.15);
  }
  assert.deepEqual([...mesh.build([]).positions],initial);
});
