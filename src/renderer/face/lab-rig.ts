import assetData from '../../../assets/face/face-lab-rig.json';
import libraryData from '../../../assets/poses/poses.json';
import preparation from '../../../assets/poses/pose-runtime.json';
import atlasUrl from '../../../assets/poses/pose-deltas.png?url';
import irisPlateUrl from '../../../assets/poses/pose-eye-plate.png?url';
import referenceUrl from '../../../assets/face/face-lab-reference.webp?url';
import { localContrast, rasterHalftone } from '../../shared/face-halftone';
import { FACE_CONTROLS, NEUTRAL_FACE, type FaceState, type MeshAsset } from '../../shared/face-mesh';
import { BLINK_KEYS, JAW_KEYS, PHOTO_BOXES, PHOTO_GAZES, PHOTO_SUPPORTED, PHOTO_VISEMES, PhotoMesh, irisForState, selectPhotoPatches, type PoseFrame } from '../../shared/face-photo-state';
import { LabMeshRenderer, type PhotoAtlas } from './lab-mesh-renderer';
import { buildLocalPoseReports } from './lab-pose-reports';

const asset = assetData as unknown as MeshAsset;
const library = [{ id: 'base', label: 'Base · approved portrait', sheet: 0, file: '' }, ...libraryData.poses];
const urls = import.meta.glob('../../../assets/poses/*.png', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;
const frames = new Map((preparation.frames as unknown as PoseFrame[]).map((frame) => [frame.id, frame]));
const el = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const canvas = el<HTMLCanvasElement>('#rig-portrait'), toggle = el<HTMLButtonElement>('#rig-toggle');
const section = el('.rig-lab'), comparison = el('.comparison'), status = el('#status'), heading = el('.intro');
const check = el<HTMLButtonElement>('#rig-check'), result = el('#rig-result'), mainStillCheck = el<HTMLButtonElement>('#check');
const controls = el('#rig-controls');
const from = (values: Partial<FaceState> = {}): FaceState => ({ ...NEUTRAL_FACE, ...values });
const MESH_WIDTH = 336;
const SMALL = 0.001;
const NONE = 0;
const QA_WAIT_MS = 8000;
const QA_MINIMUM = { columns: 200, strengthLevels: 16, eye: 30, iris: 10, mouth: 45 };
const TIMER_MS = 1000;
const BLINK_SETTLE = 320;
const STILL_MS = 5000;
const MIN_SAMPLES = 30;
const MAX_STILL_GAP = 300;

function load(url: string) {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}
function source(id: string) {
  const item = library.find((entry) => entry.id === id);
  const url = id === 'base' ? referenceUrl : item && urls[`../../../assets/poses/${item.file}`];
  if (!url) return Promise.reject(new Error(`No source photo for ${id}.`));
  return load(url).then((image) => {
    if (item && 'size' in item && (image.naturalWidth !== item.size[0] || image.naturalHeight !== item.size[1])) {
      throw new Error(`Source crop dimensions do not match the library: ${id}.`);
    }
    return image;
  });
}

function fixedDots(image: HTMLImageElement, columns = MESH_WIDTH) {
  const rows = Math.round(columns * image.naturalHeight / image.naturalWidth);
  const target = document.createElement('canvas');
  target.width = columns; target.height = rows;
  const ctx = target.getContext('2d', { alpha: false })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, columns, rows);
  const raw = ctx.getImageData(0, 0, columns, rows).data;
  const luma = Float32Array.from({ length: columns * rows }, (_, i) => (raw[i * 4] * .2126 + raw[i * 4 + 1] * .7152 + raw[i * 4 + 2] * .0722) / 255);
  const equalized = localContrast(luma, columns, rows);
  const toned = luma.map((v, i) => {
    const keep = Math.min(1, Math.max(0, (v - .026) / .044));
    return keep * Math.pow(Math.max(0, (v * .80 + equalized[i] * .20 - .022) / .978), .88);
  });
  const raster = rasterHalftone(toned, columns, rows, 3);
  target.width = raster.width; target.height = raster.height;
  // Switch to a transparent surface; the sampler above needed black padding.
  const output = document.createElement('canvas');
  output.width = raster.width; output.height = raster.height;
  output.getContext('2d')!.putImageData(new ImageData(raster.data, raster.width, raster.height), 0, 0);
  return output;
}

function slider(parent: HTMLElement, id: string, label: string, min: number, max: number, step: number, format: (n: number) => string, update: (n: number) => void) {
  const wrapper = document.createElement('label'), name = document.createElement('span');
  const value = document.createElement('output'), input = document.createElement('input');
  wrapper.className = 'rig-slider';
  name.textContent = label;
  name.id = `label-${id}`;
  input.id = id; input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step);
  input.setAttribute('aria-labelledby', name.id);
  const set = (n: number) => {
    input.value = String(n);
    value.value = format(input.valueAsNumber);
    input.setAttribute('aria-valuetext', value.value);
  };
  set(0);
  input.addEventListener('input', () => { const n = input.valueAsNumber; set(n); update(n); });
  wrapper.append(name, value, input); parent.append(wrapper);
  return { input, set, wrapper };
}

const gazeSample = [[1,0], [1,1], [0,1], [-1,1], [-1,0], [-1,-1], [0,-1], [1,-1]] as const;
const testMouth = ['mouth-open-25', 'mouth-open-50','mouth-ah','mouth-ee','mouth-oh','mouth-oo','mouth-fv','mouth-mbp','mouth-open-smile','mouth-frown','mouth-aside','mouth-th','mouth-lt'];
const combos: readonly [string, Partial<FaceState>][] = [
  ['Smile + look left', { mouthSmile: .8, gazeX: -.8 }],
  ['Shut eyelids + open mouth', { blinkL: 1, blinkR: 1, jawOpen: .9 }],
  ['Inner brows up + look up-right', { browInnerUp: .75, gazeX: .8, gazeY: -.8 }],
  ['Half closure + looking down', { blinkL: .5, blinkR: .5, gazeY: .7 }],
  ['Pucker + left eyelid', { mouthPucker: .8, blinkL: 1 }],
  ['Lip press + glance right', { lipPress: .85, gazeX: .7 }],
  ['Toothy smile + squint', { mouthSmile: .25, viseme: 'E', cheekRaise: .8 }],
  ['Brow lower + frown', { browDown: .8, mouthFrown: .8 }],
  ['Round mouth + up-left gaze', { viseme: 'O', gazeX: -.6, gazeY: -.6 }],
  ['Right eyelid + inner brow + part lips', { blinkR: .82, browInnerUp: .65, jawOpen: .5 }],
];

function requestLocalSave(blob: Blob, name: string) {
  const link = document.createElement('a'), url = URL.createObjectURL(blob);
  link.href = url; link.download = name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), TIMER_MS * 60);
}

function saveCanvas(image: HTMLCanvasElement, name: string) {
  return new Promise<void>((resolve, reject) => image.toBlob((blob) => {
    if (!blob) { reject(new Error('Could not encode the screenshot.')); return; }
    requestLocalSave(blob, name);
    resolve();
  }));
}
const copy = (original: HTMLCanvasElement, willReadFrequently = false) => {
  const cloned = document.createElement('canvas');
  cloned.width = original.width; cloned.height = original.height;
  const ctx = cloned.getContext('2d', { willReadFrequently })!;
  ctx.drawImage(original, 0, 0);
  return cloned;
};

export function prepareRig(field: Float32Array) {
  let engine: LabMeshRenderer | undefined, atlas: PhotoAtlas | undefined;
  let reportEngine: { renderer: LabMeshRenderer; canvas: HTMLCanvasElement } | undefined;
  let state = from(), current = from(), aimViseme: FaceState['viseme'] = 'neutral', visemeLevel = 0;
  const mesh = new PhotoMesh(asset), reportMesh = new PhotoMesh(asset);
  let previous = 0, nextFrame = 0, scale = 1, stillMessage = '';
  let motion = 1, calm = false, idle = false, frozen = false, blinkSeconds = 4;
  let blinkStart = 0, blinkTimer = 0, quality: 'native' | 'light' = 'native';
  let opening = false, tested = false, qaRunning = false, catalogNonce = 0;
  let checkedReportFrames = 0;
  const qaButton = el<HTMLButtonElement>('#pose-qa'), qaStatus = el('#pose-qa-status');
  const fields = {} as Record<typeof FACE_CONTROLS[number]['group'], HTMLElement>;
  const stillSave = el<HTMLButtonElement>('#pose-stillness');

  function draw(displayState = current) {
    if (!engine) return;
    const amount = motion * (calm ? .65 : 1);
    const patches = selectPhotoPatches(displayState, frames, { amount, visemeLevel });
    const pose = mesh.build(patches);
    engine.render(pose.positions, patches, irisForState(displayState, frames, amount));
    scale = pose.scale;
  }

  function tick(now: number) {
    nextFrame = 0;
    const dt = Math.max(0, Math.min(48, now - previous)); previous = now;
    const alpha = 1 - Math.exp(-dt / (calm ? 96 : 46));
    const eyeAlpha = 1 - Math.exp(-dt / (calm ? 30 : 16));
    let moving = false;
    const ease = (a: number, b: number, blend = alpha) => {
      const n = a + (b - a) * blend;
      if (Math.abs(b - n) > SMALL) { moving = true; return n; }
      return b;
    };
    for (const { id } of FACE_CONTROLS) current[id] = ease(current[id], state[id], id === 'gazeX' || id === 'gazeY' ? eyeAlpha : alpha);
    const replacing = current.viseme !== aimViseme;
    visemeLevel = ease(visemeLevel, replacing || aimViseme === 'neutral' ? 0 : 1);
    if (replacing && visemeLevel === NONE) { current.viseme = aimViseme; moving = true; }
    const elapsed = now - blinkStart;
    if (idle && blinkStart && elapsed < BLINK_SETTLE) {
      const width = calm ? BLINK_SETTLE : 290;
      const rise = calm ? 145 : 115;
      const step = (u: number) => { const t = Math.max(0, Math.min(1, u)); return t*t*(3-2*t); };
      const blink = elapsed < rise ? step(elapsed / rise) : 1 - step((elapsed - rise) / (width - rise));
      draw({ ...current, blinkL: Math.max(blink, current.blinkL), blinkR: Math.max(blink, current.blinkR) });
      moving = true;
    } else { blinkStart = 0; draw(); }
    section.dataset.settled = String(!moving);
    check.disabled = moving;
    if (moving) nextFrame = requestAnimationFrame(tick);
  }
  function schedule() {
    if (section.hidden || frozen) return;
    delete check.dataset.result;
    result.textContent = '';
    section.dataset.settled = 'false'; check.disabled = true;
    if (!nextFrame) { previous = performance.now(); nextFrame = requestAnimationFrame(tick); }
  }
  function planBlink(double = false) {
    window.clearTimeout(blinkTimer);
    if (!idle || section.hidden || frozen) return;
    const wait = double ? 405 : Math.max(2, Math.min(6, blinkSeconds + (Math.random() - .5) * 3.6)) * TIMER_MS;
    blinkTimer = window.setTimeout(() => {
      blinkStart = performance.now(); schedule(); planBlink(!double && Math.random() < .15);
    }, wait);
  }

  for (const { group } of FACE_CONTROLS) {
    if (fields[group]) continue;
    const container = document.createElement('fieldset'), legend = document.createElement('legend');
    const grid = document.createElement('div'); grid.className = 'rig-fields';
    legend.textContent = group; container.append(legend, grid); controls.append(container); fields[group] = grid;
  }
  const resets = FACE_CONTROLS.map(({ id, label, group, min, max, step, unit }) => {
    const name = id === 'cheekRaise' ? 'Smiling squint' : label;
    const sliderControl = slider(fields[group], `rig-${id}`, name, min, max, step, (n) => `${n.toFixed(unit ? 1 : 2)}${unit ?? ''}`,
      (v) => { state[id] = v; schedule(); });
    sliderControl.input.disabled = !PHOTO_SUPPORTED.has(id);
    if (sliderControl.input.disabled) sliderControl.wrapper.title = 'Held off: no approved photograph for this control.';
    return sliderControl;
  });
  const viseme = slider(fields['Mouth and cheeks'], 'rig-viseme', 'Mouth picture', 0, PHOTO_VISEMES.length - 1, 1,
    (n) => PHOTO_VISEMES[n], (n) => { state.viseme = aimViseme = PHOTO_VISEMES[n]; schedule(); });
  el('#rig-reset').addEventListener('click', () => {
    state = from(); aimViseme = 'neutral'; for (const control of resets) control.set(0); viseme.set(0); schedule();
  });

  el<HTMLInputElement>('#pose-idle').addEventListener('change', (event) => {
    idle = (event.target as HTMLInputElement).checked; blinkStart = 0; planBlink(); schedule();
  });
  el<HTMLInputElement>('#pose-calm').addEventListener('change', (event) => { calm = (event.target as HTMLInputElement).checked; schedule(); });
  el<HTMLInputElement>('#pose-motion').addEventListener('input', (event) => { motion = (event.target as HTMLInputElement).valueAsNumber; schedule(); });
  el<HTMLInputElement>('#pose-blink-rate').addEventListener('input', (event) => { blinkSeconds = (event.target as HTMLInputElement).valueAsNumber; planBlink(); });
  el<HTMLSelectElement>('#pose-quality').addEventListener('change', (event) => {
    quality = (event.target as HTMLSelectElement).value === 'light' ? 'light' : 'native'; engine?.quality(quality); schedule();
  });

  const select = el<HTMLSelectElement>('#pose-catalog');
  for (const row of library) select.add(new Option(row.sheet ? `Sheet ${row.sheet} · ${row.label}` : row.label, row.id));
  const originalVisible = el<HTMLInputElement>('#pose-show-original');
  const catalog = el('#pose-catalog-view');
  const originalFigure = el('#pose-original-figure');
  const libraryOriginal = el<HTMLImageElement>('#pose-original');
  const libraryDots = el<HTMLCanvasElement>('#pose-matched');
  catalog.hidden = true;
  async function refreshCatalog() {
    const token = ++catalogNonce;
    catalog.hidden = false; originalFigure.hidden = !originalVisible.checked;
    const image = await source(select.value);
    if (token !== catalogNonce) return;
    libraryOriginal.src = image.src;
    const dots = select.value === 'base' ? copy(el<HTMLCanvasElement>('#portrait')) : fixedDots(image);
    libraryDots.width = dots.width; libraryDots.height = dots.height;
    libraryDots.getContext('2d')!.drawImage(dots, 0, 0);
    section.dataset.catalogReady = select.value;
  }
  const refresh = () => { void refreshCatalog().catch((e: unknown) => { status.textContent = String(e); }); };
  select.addEventListener('change', refresh);
  originalVisible.addEventListener('change', () => { originalFigure.hidden = !originalVisible.checked; if (catalog.hidden) refresh(); });
  el('#pose-compare').addEventListener('click', refresh);

  check.addEventListener('click', () => {
    if (!engine) return;
    const data = { ...engine.diagnostics(), motionScale: scale };
    check.dataset.result = JSON.stringify(data);
    result.textContent = data.uncoveredCells ? `${data.uncoveredCells} uncovered cells.` : 'No holes detected in the dot grid.';
  });

  const capturePose = async (pose: Partial<FaceState>, override?: Parameters<typeof selectPhotoPatches>[2]) => {
    if (!atlas) throw new Error('Open Photo pose controls first.');
    if (!reportEngine) {
      const target = document.createElement('canvas');
      reportEngine = { renderer: new LabMeshRenderer(target, field, asset, atlas), canvas: target };
    }
    const position = from(pose);
    const patches = selectPhotoPatches(position, frames, override);
    const geometry = reportMesh.build(patches);
    reportEngine.renderer.render(geometry.positions, patches, irisForState(position, frames));
    if (qaRunning) {
      const { uncoveredCells } = reportEngine.renderer.diagnostics();
      checkedReportFrames++;
      if (uncoveredCells) throw new Error(`The dot grid has ${uncoveredCells} uncovered cells.`);
    }
    const snapshot = copy(reportEngine.canvas);
    const focused = document.createElement('canvas');
    // Test strips show the face in detail, not mostly empty space around it.
    const sx = Math.round(snapshot.width * .247), sy = Math.round(snapshot.height * .272);
    const sw = Math.round(snapshot.width * .49), sh = Math.round(snapshot.height * .31);
    focused.width = 2 * 180; focused.height = 2 * 190;
    const c = focused.getContext('2d')!;
    c.drawImage(snapshot, sx, sy, sw, sh, 0, 0, focused.width, focused.height);
    return focused;
  };
  const has = (values: readonly (string | null)[]) => values.every((item) => !item || frames.has(item));
  const photoStrip = (label: string, id: string, region: keyof typeof PHOTO_BOXES) => ({ label, available: frames.has(id),
    capture: (level: number) => capturePose({}, { override: [{ region, id, level }] }) });
  const midpointRows = [
    { label: 'Both eyelids · actual closure stages', available: has(BLINK_KEYS), capture: (n: number) => capturePose({ blinkL: n, blinkR: n }) },
    ...PHOTO_GAZES.map((id, i) => ({ label: id, available: frames.has(id), capture: (n: number) => capturePose({ gazeX: gazeSample[i][0] * n, gazeY: gazeSample[i][1] * n }) })),
    ...([['Inner brows up','brow-inner-up','browInnerUp'], ['Outer brows up','brow-outer-up','browOuterUp'], ['Brows down','brow-down','browDown']] as const)
      .map(([label, id, field]) => ({ label, available: frames.has(id), capture: (n: number) => capturePose({ [field]: n }) })),
    { label: 'Jaw opening · real picture progression', available: has(JAW_KEYS), capture: (n: number) => capturePose({ jawOpen: n }) },
    photoStrip('Closed smile','mouth-smile','mouth'),
    ...testMouth.map((id) => photoStrip(library.find(item => item.id === id)?.label ?? id, id, 'mouth')),
    ...['Turn left','Turn right','Nod up','Nod down','Tilt left','Tilt right'].map((label) => ({ label: `${label} · awaiting usable head-angle photos`, available: false, capture: () => capturePose({}) })),
  ];
  const reporting = buildLocalPoseReports(el('#pose-reports'), {
    library, source,
    match: async (id) => {
      if (id !== 'base') return fixedDots(await source(id), 190);
      const padded = el<HTMLCanvasElement>('#portrait');
      const target = document.createElement('canvas');
      target.width = Math.round(padded.width * 896 / 936); target.height = Math.round(padded.height * 1344 / 1404);
      target.getContext('2d')!.drawImage(padded, (padded.width-target.width)/2, (padded.height-target.height)/2, target.width,target.height,0,0,target.width,target.height);
      return target;
    },
    midpoints: midpointRows,
    combos: combos.map(([label, pose]) => ({ label, available: selectPhotoPatches(from(pose), frames).length > NONE, capture: () => capturePose(pose) })),
  });
  reporting.status.id = 'pose-report-state';
  for (const [name, button] of Object.entries(reporting.buttons)) button.id = `pose-report-${name}`;

  function checkStillness() {
    const heldEngine = engine;
    if (!heldEngine || tested) throw new Error('The stillness test is not ready.');
    return new Promise<{ pass: boolean; samples: number; largest: number; baseLargest: number; maxGap: number }>((resolve, reject) => {
    tested = true; frozen = true; stillSave.disabled = true;
    delete stillSave.dataset.result;
    window.clearTimeout(blinkTimer);
    cancelAnimationFrame(nextFrame); nextFrame = 0; blinkStart = 0;
    const positions = mesh.build([]).positions;
    heldEngine.render(positions);
    const surface = copy(canvas, true), ctx = surface.getContext('2d')!;
    const pixels = () => new Uint32Array(ctx.getImageData(0, 0, surface.width, surface.height).data.buffer);
    const before = pixels();
    const base = el<HTMLCanvasElement>('#portrait'), baseCtx = base.getContext('2d')!;
    const basePixels = () => new Uint32Array(baseCtx.getImageData(0, 0, base.width, base.height).data.buffer);
    const baseBefore = basePixels();
    const countChanges = (a: Uint32Array, b: Uint32Array) => {
      if (a.length !== b.length) return Math.max(a.length, b.length);
      let changed = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) changed++;
      return changed;
    };
    let start = 0, last = 0, maxGap = 0, samples = 0, largest = 0, baseLargest = 0;
    result.textContent = 'Testing the neutral dot pose for five seconds. Keep Face Lab visible.';
    const read = (now: number) => {
      if (!start) start = now;
      else {
        maxGap = Math.max(maxGap, now - last);
        ctx.clearRect(0,0,surface.width,surface.height); ctx.drawImage(canvas,0,0);
        largest = Math.max(largest, countChanges(pixels(), before));
        baseLargest = Math.max(baseLargest, countChanges(basePixels(), baseBefore));
        samples++;
      }
      last = now;
      if (now - start < STILL_MS && !section.hidden) { requestAnimationFrame(read); return; }
      const valid = !section.hidden && samples >= MIN_SAMPLES && maxGap <= MAX_STILL_GAP;
      const pass = valid && largest === NONE && baseLargest === NONE;
      const message = `${pass ? 'Passed' : 'Failed or interrupted'} · changed pixels: portrait ${baseLargest}, rig ${largest} · ${samples} frames`;
      const report = document.createElement('canvas'); report.width = 640; report.height = 1000;
      const c = report.getContext('2d')!;
      c.fillStyle = '#1b232d'; c.fillRect(0,0,report.width,report.height);
      c.fillStyle = '#e8efef'; c.font = '24px Segoe UI'; c.fillText('Face Lab · Five-second stillness test', 24, 36);
      c.fillStyle = '#98d8d1'; c.font = '16px Segoe UI'; c.fillText(message, 24, 64);
      c.drawImage(surface, 18, 82, 604, 906);
      result.textContent = message;
      const outcome = { pass, samples, largest, baseLargest, maxGap };
      frozen = false; tested = false; stillSave.disabled = false; draw(); planBlink();
      void saveCanvas(report, 'face-lab-stillness-test.png').then(() => {
        stillSave.dataset.result = JSON.stringify(outcome);
        resolve(outcome);
      }, reject);
    };
    requestAnimationFrame(read);
    });
  }
  stillSave.addEventListener('click', () => {
    if (!qaRunning && !tested) void checkStillness().catch((error: unknown) => { result.textContent = String(error); });
  });

  async function showRig(show: boolean) {
    if (opening || frozen) throw new Error('The photo controls are busy.');
    if (show === !section.hidden) return;
    if (show && !engine) {
      opening = true; toggle.disabled = true;
      try {
        const [image, eyePlate] = await Promise.all([load(atlasUrl), load(irisPlateUrl)]);
        atlas = { image, eyePlate, columns: preparation.atlasColumns };
        engine = new LabMeshRenderer(canvas, field, asset, atlas);
        engine.quality(quality);
      } catch (e) {
        toggle.dataset.error = `Photo pose preview unavailable: ${String(e)}`;
        status.textContent = toggle.dataset.error;
        throw new Error(toggle.dataset.error);
      } finally { opening = false; toggle.disabled = false; }
    }
    section.hidden = !show; comparison.hidden = show; mainStillCheck.hidden = show;
    toggle.textContent = show ? 'Back to still comparison' : 'Photo pose controls';
    toggle.setAttribute('aria-pressed', String(show));
    heading.textContent = show ? 'Picture-driven face · manual preview' : 'Checkpoint 1 · Still portrait · No animation';
    if (show) {
      stillMessage = status.textContent ?? '';
      status.textContent = 'Photo-driven eyes, brows and mouth. Head angles are held off until the source coverage is verified.';
      schedule(); planBlink();
    } else { cancelAnimationFrame(nextFrame); nextFrame = 0; window.clearTimeout(blinkTimer); status.textContent = stillMessage; }
  }
  toggle.addEventListener('click', () => {
    if (!qaRunning && !opening && !frozen) void showRig(section.hidden).catch(() => {});
  });

  const readMesh = () => {
    if (!engine) throw new Error('The photo controls could not start.');
    return { ...engine.diagnostics(), motionScale: scale };
  };
  function waitForSettled() {
    const deadline = performance.now() + QA_WAIT_MS;
    return new Promise<void>((resolve, reject) => {
      const observe = () => {
        if (section.dataset.settled === 'true') resolve();
        else if (performance.now() >= deadline) reject(new Error('Controls did not settle. Keep Face Lab visible.'));
        else requestAnimationFrame(observe);
      };
      requestAnimationFrame(observe);
    });
  }
  const resetButton = el<HTMLButtonElement>('#rig-reset');
  type SliderMove = readonly [HTMLInputElement, 'min' | 'max' | number];
  async function testMoves(moves: readonly SliderMove[]) {
    resetButton.click();
    for (const [control, value] of moves) {
      control.value = typeof value === 'string' ? control[value] : String(value);
      control.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await waitForSettled();
    return readMesh();
  }
  qaButton.addEventListener('click', () => { void runAll(); });
  async function runAll() {
    if (qaRunning || opening || tested || mainStillCheck.disabled || reporting.status.dataset.state === 'running') return;
    const saved = { idle, calm, motion, quality, state: { ...state } };
    const blocked = [controls, el('.pose-options'), el('#pose-reports'), resetButton, check, stillSave];
    const results: string[] = [];
    qaRunning = true; qaButton.disabled = true; toggle.disabled = true;
    qaStatus.hidden = false; qaStatus.dataset.state = 'running'; delete qaStatus.dataset.result;
    const showProgress = (message: string) => { qaStatus.textContent = message; };
    for (const element of blocked) element.inert = true;
    try {
      showProgress('Step 1 of 5 · Checking the portrait and supported controls…');
      // Testing uses the current release defaults regardless of personal preview settings.
      idle = false; calm = false; motion = 1; quality = 'native'; blinkStart = 0;
      window.clearTimeout(blinkTimer);
      await showRig(true);
      toggle.disabled = true;
      engine?.quality('native');
      const portrait = JSON.parse(mainStillCheck.dataset.portrait ?? 'null');
      const spans = portrait?.featureCoverage;
      const portraitPassed = Boolean(portrait && spans && portrait.columns >= QA_MINIMUM.columns && portrait.strengthLevels >= QA_MINIMUM.strengthLevels &&
        spans.leftEye >= QA_MINIMUM.eye && spans.rightEye >= QA_MINIMUM.eye && spans.leftIris >= QA_MINIMUM.iris && spans.rightIris >= QA_MINIMUM.iris && spans.mouth >= QA_MINIMUM.mouth);
      if (!portraitPassed) results.push('The approved portrait failed its grid or feature-coverage check.');
      const cases: Record<string, ReturnType<typeof readMesh>> = {};
      for (const { input } of resets) {
        if (input.disabled) continue;
        cases[input.id] = await testMoves([[input, 'max']]);
        if (Number(input.min) < NONE) cases[`${input.id}-negative`] = await testMoves([[input, 'min']]);
      }
      for (let i = 1; i <= Number(viseme.input.max); i++) cases[`mouth-photo-${i}`] = await testMoves([[viseme.input, i]]);
      cases.mixed = await testMoves([[el<HTMLInputElement>('#rig-blinkL'), 1], [el<HTMLInputElement>('#rig-browInnerUp'), .7], [el<HTMLInputElement>('#rig-jawOpen'), .85]]);
      const neutral = await testMoves([]);
      if (neutral.changedCells || neutral.uncoveredCells) results.push('Reset did not restore the neutral grid.');
      for (const [name, data] of Object.entries(cases)) {
        if (data.uncoveredCells || !data.changedCells) results.push(`${name} did not render a changed pose with complete coverage.`);
      }
      checkedReportFrames = 0;
      const reports = {} as Record<'match' | 'midpoint' | 'combo', { state: string; files: number; unavailable: number; captureErrors: number }>;
      for (const [i, kind] of (['match', 'midpoint', 'combo'] as const).entries()) {
        showProgress(`Step ${i + 2} of 5 · Rendering the ${kind} report…`);
        await reporting.run(kind);
        const run = reporting.status.dataset;
        const report = { state: run.state ?? 'error', files: Number(run.files ?? 0), unavailable: Number(run.unavailable ?? 0), captureErrors: Number(run.captureErrors ?? 0) };
        reports[kind] = report;
        if (report.state !== 'complete' || report.captureErrors || !report.files) results.push(`The ${kind} report could not capture every supported entry.`);
      }
      showProgress('Step 5 of 5 · Comparing every pixel for five seconds. Keep Face Lab visible…');
      const stillness = await checkStillness();
      if (!stillness.pass) results.push('The stillness test detected a difference or was interrupted.');
      const skipped = midpointRows.filter((row) => !row.available).map((row) => row.label);
      const summary = { passed: !results.length, visualApproval: 'not assessed', portrait, portraitPassed, cases, neutral, reports,
        checkedReportFrames, libraryEntries: library.length, stillness, skipped, failures: results };
      requestLocalSave(new Blob([JSON.stringify(summary, null, 2) + '\n'], { type: 'application/json' }), 'face-lab-automated-test.json');
      qaStatus.dataset.result = JSON.stringify(summary);
      qaStatus.dataset.state = summary.passed ? 'passed' : 'failed';
      showProgress(summary.passed
        ? `Checks passed · ${Object.keys(cases).length} control poses · ${checkedReportFrames} report frames · 0 changed pixels · ${skipped.length} missing-source rows skipped. Visual approval is still pending.`
        : `Checks failed: ${results.join(' ')} See the local reports for details.`);
    } catch (error) {
      qaStatus.dataset.state = 'failed';
      showProgress(`Test interrupted: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      idle = saved.idle; calm = saved.calm; motion = saved.motion; quality = saved.quality;
      engine?.quality(quality);
      state = saved.state; aimViseme = state.viseme;
      FACE_CONTROLS.forEach(({ id }, i) => resets[i].set(state[id]));
      viseme.set(PHOTO_VISEMES.findIndex((key) => key === state.viseme));
      schedule(); planBlink();
      for (const element of blocked) element.inert = false;
      qaRunning = false; qaButton.disabled = false; toggle.disabled = false;
    }
  }
  toggle.disabled = false;
  qaButton.disabled = false;
}