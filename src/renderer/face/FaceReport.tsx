/**
 * Hidden report page used by `npm run face:report`. It renders the face with
 * simulated time, measures it, and draws one contact sheet next to the
 * reference crops. The main process saves the sheet as a PNG.
 */
import { buildEngineConfig, buildRigSettings, faceFrameAt, FACE_MANIFEST, FACE_PICTURE_URL, FACE_SETTINGS } from './face-config';
import { FaceRig, seededRandom as seeded, type RigOutput } from '../../shared/face-rig';
import { NEUTRAL_POSE, type FacePose } from '../../shared/face-warp';
import { fillInBox as fillIn } from '../../shared/face-gates';
import { createDotRenderer, type DotRenderer } from './dot-engine';
import { FACE_LABELS, FACE_STATES } from './face-rendering';
import { evaluateGates, fillInBox, measureRegions, meanOnBrightness, type GateResult } from '../../shared/face-gates';
import { flipFraction, flipShareOfDots } from '../../shared/face-dots';
import { theme } from '../theme';

interface ReferenceImage { label: string; dataUrl: string }
interface ReportInput { references: ReferenceImage[]; eyeReferences: ReferenceImage[] }
interface ReportOutput { png: string; gates: GateResult[]; renderer: string }

declare global {
  interface Window { __faceReport?: { run: (input: ReportInput) => Promise<ReportOutput> } }
}

const SIM_STEP_MS = 1000 / 60;
const SETTLE_MS = 4500;
const IDLE_FRAMES = 120;
const BOOT_SAMPLES = [0, 200, 400, 600, 800, 1000];
const ZOOM = 3;
const PAD = 24;
const LABEL_GAP = 20;
const BASE_PITCH = 3;
const STATE_SETTLE_MS = 2200;

/** Share of cells inside a picture box that differ between two dot frames. */
function changeInBox(a: Float32Array, b: Float32Array, box: { x: number; y: number; width: number; height: number }, config: { crop: { x: number; y: number; width: number; height: number }; columns: number; rows: number }) {
  const pick = (dots: Float32Array) => {
    const out: number[] = [];
    const { crop, columns, rows } = config;
    const x0 = Math.floor((box.x - crop.x) / crop.width * columns);
    const x1 = Math.ceil((box.x + box.width - crop.x) / crop.width * columns);
    const y0 = Math.floor((box.y - crop.y) / crop.height * rows);
    const y1 = Math.ceil((box.y + box.height - crop.y) / crop.height * rows);
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) out.push(dots[y * columns + x]);
    return out;
  };
  return flipFraction(pick(a), pick(b));
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load a report picture.'));
    image.src = src;
  });
}

function snapshot(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement('canvas');
  copy.width = source.width;
  copy.height = source.height;
  copy.getContext('2d')?.drawImage(source, 0, 0);
  return copy;
}


class Simulator {
  time = 0;
  rig = new FaceRig(buildRigSettings(FACE_SETTINGS), seeded(42));
  constructor(private renderer: DotRenderer) {}
  run(untilMs: number, stepMs: number, onFrame?: (out: RigOutput) => void) {
    let first = !this.time;
    while (this.time <= untilMs) {
      const out = this.rig.step(stepMs);
      const frame = faceFrameAt(FACE_SETTINGS, this.time, stepMs, false);
      this.renderer.render({ ...frame, pose: out.pose, snap: first });
      first = false;
      onFrame?.(out);
      this.time += stepMs;
    }
  }
}

function still(renderer: DotRenderer, pose: FacePose) {
  renderer.render({ timeMs: SETTLE_MS, elapsedMs: 0, brightness: 1, scan: null, pose, snap: true });
  return { image: snapshot(renderer.canvas), dots: renderer.readDots() };
}

async function runReport(input: ReportInput): Promise<ReportOutput> {
  const picture = await loadImage(FACE_PICTURE_URL);
  const canvas = document.createElement('canvas');
  const { renderer } = createDotRenderer(canvas, String(FACE_SETTINGS['face.fallbackRenderer']));
  renderer.setPicture(picture);

  // 1. Boot sequence and settled face at the default size (4 px per dot at 100% scale).
  const config = buildEngineConfig(FACE_SETTINGS, 1, undefined, BASE_PITCH);
  renderer.configure(config);
  const sim = new Simulator(renderer);
  const boot: { label: string; image: HTMLCanvasElement }[] = [];
  for (const at of BOOT_SAMPLES) {
    sim.run(at, SIM_STEP_MS);
    boot.push({ label: `${at} ms`, image: snapshot(renderer.canvas) });
  }
  const bootInMs = Number(FACE_SETTINGS['face.bootInMs']);
  const scanMid = bootInMs + Number(FACE_SETTINGS['face.scanDurationMs']) / 2;
  sim.run(scanMid, SIM_STEP_MS);
  boot.push({ label: `sweep ${Math.round(scanMid)} ms`, image: snapshot(renderer.canvas) });
  sim.run(SETTLE_MS, SIM_STEP_MS);
  const settled = snapshot(renderer.canvas);
  const settledDots = renderer.readDots();

  // 2. Idle stability at the resting frame rate.
  const idleStep = 1000 / Number(FACE_SETTINGS['face.idleFps']);
  const flips: number[] = [];
  let previous = renderer.readDots();
  let jumpOk = true;
  sim.run(SETTLE_MS + idleStep * IDLE_FRAMES, idleStep, (out) => {
    const next = renderer.readDots();
    const share = flipShareOfDots(previous, next);
    if (!out.blinking) flips.push(share);
    previous = next;
  });
  flips.shift();
  void jumpOk;

  // 3. The same face at 2x (twice the pixels per dot, same dot grid).
  const config2x = buildEngineConfig(FACE_SETTINGS, 1, undefined, BASE_PITCH * 2);
  renderer.configure(config2x);
  const sim2 = new Simulator(renderer);
  sim2.run(SETTLE_MS, SIM_STEP_MS);
  const settled2x = snapshot(renderer.canvas);

  const regions = FACE_MANIFEST.regions;
  // 3b. Eye and mouth stills at 1x, and every state from the real rig.
  renderer.configure(config);
  const neutral = still(renderer, NEUTRAL_POSE);
  const eyePoses: [string, Partial<FacePose>][] = [
    ['open', {}], ['half', { lidL: 0.5, lidR: 0.5 }], ['closed', { lidL: 1, lidR: 1 }],
    ['look left', { gazeX: -0.9 }], ['look right', { gazeX: 0.9 }], ['look up', { gazeY: -0.9, lidL: -0.2, lidR: -0.2 }], ['look down', { gazeY: 0.9, lidL: 0.2, lidR: 0.2 }],
  ];
  const eyeStills = eyePoses.map(([name, p]) => ({ name, ...still(renderer, { ...NEUTRAL_POSE, ...p }) }));
  const mouthPoses: [string, Partial<FacePose>][] = [
    ['closed', {}], ['small', { mouthOpen: 0.33 }], ['medium', { mouthOpen: 0.66 }], ['wide', { mouthOpen: 1 }], ['smile', { smile: 1 }], ['frown', { smile: -0.6 }],
  ];
  const mouthStills = mouthPoses.map(([name, p]) => ({ name, ...still(renderer, { ...NEUTRAL_POSE, ...p }) }));
  const stateStills = FACE_STATES.map((state) => {
    const rig = new FaceRig(buildRigSettings(FACE_SETTINGS), seeded(7));
    rig.setState(state);
    if (state === 'talking') rig.setMouth(0.7);
    let out = rig.step(SIM_STEP_MS);
    for (let t = 0; t < STATE_SETTLE_MS || out.blinking; t += SIM_STEP_MS) out = rig.step(SIM_STEP_MS);
    return { state, out, ...still(renderer, out.pose) };
  });
  const eyeChange = Math.min(...['eyeL', 'eyeR'].map((name) => changeInBox(eyeStills[0].dots, eyeStills[2].dots, regions[name], config)));
  const mouthChange = changeInBox(mouthStills[0].dots, mouthStills[3].dots, regions.mouth, config);
  void neutral; void fillIn;
  // 4. Measurements.
  const highlightFill: Record<string, number> = {};
  for (const name of FACE_MANIFEST.highlightRegions) {
    if (regions[name]) highlightFill[name] = fillInBox(settledDots, regions[name], config.crop, config.columns, config.rows);
  }
  const sizes = measureRegions(regions, config.crop, config.columns, config.rows);
  const gates = evaluateGates({ onBrightness: meanOnBrightness(settledDots), highlightFill, ...sizes, idleFlips: flips, blinkChange: eyeChange, mouthChange });

  // 5. Contact sheet.
  const references = await Promise.all(input.references.map(async (ref) => ({ ...ref, image: await loadImage(ref.dataUrl) })));
  const eyeRefs = await Promise.all(input.eyeReferences.map(async (ref) => ({ ...ref, image: await loadImage(ref.dataUrl) })));
  const faceW = settled.width;
  const faceH = settled.height;
  const sheet = document.createElement('canvas');
  sheet.width = 1800;
  sheet.height = 3600;
  const ctx = sheet.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas for the report.');
  ctx.fillStyle = theme.color.canvas;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.font = '15px Segoe UI, sans-serif';
  const label = (text: string, x: number, y: number, color: string = theme.color.muted) => { ctx.fillStyle = color; ctx.fillText(text, x, y); };

  let y = PAD + LABEL_GAP;
  label(`Face report - ${new Date().toLocaleString()} - renderer: ${renderer.kind} - picture: ${FACE_MANIFEST.name}${FACE_MANIFEST.standIn ? ' (stand-in)' : ''} - grid ${config.columns} x ${config.rows}`, PAD, y, theme.color.text);
  y += LABEL_GAP;

  // Row A: references and ours at the same size, then ours at 2x.
  let x = PAD;
  const rowTop = y + LABEL_GAP;
  for (const ref of references) {
    label(ref.label, x, y + LABEL_GAP / 2);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(ref.image, x, rowTop, faceW, faceH);
    x += faceW + PAD;
  }
  label('Ours, 1x (default chat size)', x, y + LABEL_GAP / 2);
  ctx.drawImage(settled, x, rowTop);
  x += faceW + PAD;
  label('Ours, 2x', x, y + LABEL_GAP / 2);
  ctx.drawImage(settled2x, x, rowTop);
  y = rowTop + settled2x.height + PAD + LABEL_GAP;

  // Row B: eyes at 3x, ours vs reference.
  const eyeL = regions.eyeL;
  const eyeR = regions.eyeR;
  if (eyeL && eyeR) {
    const left = Math.min(eyeL.x, eyeR.x) - eyeL.width * 0.3;
    const right = Math.max(eyeL.x + eyeL.width, eyeR.x + eyeR.width) + eyeR.width * 0.3;
    const top = Math.min(eyeL.y, eyeR.y) - eyeL.height * 0.6;
    const bottom = Math.max(eyeL.y + eyeL.height, eyeR.y + eyeR.height) + eyeL.height * 0.4;
    const scale = faceW / config.crop.width;
    const sx = (left - config.crop.x) * scale;
    const sy = (top - config.crop.y) * scale;
    const sw = (right - left) * scale;
    const sh = (bottom - top) * scale;
    label('Ours: eyes at 3x', PAD, y);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(settled, sx, sy, sw, sh, PAD, y + LABEL_GAP / 2, sw * ZOOM, sh * ZOOM);
    let ex = PAD + sw * ZOOM + PAD;
    for (const ref of eyeRefs) {
      label(ref.label, ex, y);
      ctx.imageSmoothingEnabled = true;
      const h = sh * ZOOM;
      const w = h * ref.image.width / ref.image.height;
      ctx.drawImage(ref.image, ex, y + LABEL_GAP / 2, w, h);
      ex += w + PAD;
    }
    y += sh * ZOOM + PAD + LABEL_GAP;
    // Eye strip: the photo's own eyelids and irises moved by the rig.
    label("Eyes, made by moving the photo's own pixels (2x): open, half, closed, look left, right, up, down", PAD, y);
    let strip = PAD;
    for (const eye of eyeStills) {
      label(eye.name, strip, y + LABEL_GAP);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(eye.image, sx, sy, sw, sh, strip, y + LABEL_GAP * 1.5, sw * 2, sh * 2);
      strip += sw * 2 + PAD / 2;
    }
    y += LABEL_GAP * 1.5 + sh * 2 + PAD + LABEL_GAP;
    // Mouth strip.
    const m = regions.mouth;
    const mx = (m.x - m.width * 0.25 - config.crop.x) * scale;
    const my = (m.y - m.height * 0.5 - config.crop.y) * scale;
    const mw = m.width * 1.5 * scale;
    const mh = m.height * 2.6 * scale;
    label("Mouth, made by moving the photo's own pixels (3x): closed, small, medium, wide, smile, frown", PAD, y);
    strip = PAD;
    for (const mouth of mouthStills) {
      label(mouth.name, strip, y + LABEL_GAP);
      ctx.drawImage(mouth.image, mx, my, mw, mh, strip, y + LABEL_GAP * 1.5, mw * ZOOM, mh * ZOOM);
      strip += mw * ZOOM + PAD / 2;
    }
    y += LABEL_GAP * 1.5 + mh * ZOOM + PAD + LABEL_GAP;
  }

  // Row C: boot-in and sweep.
  label('Start-up: fade in from black, then one soft light sweep', PAD, y);
  const thumb = 0.6;
  x = PAD;
  for (const frame of boot) {
    label(frame.label, x, y + LABEL_GAP);
    ctx.drawImage(frame.image, x, y + LABEL_GAP * 1.5, faceW * thumb, faceH * thumb);
    x += faceW * thumb + PAD / 2;
  }
  y += LABEL_GAP * 1.5 + faceH * thumb + PAD + LABEL_GAP;

  // Row D: the eight states, straight from the rig (including tilt, lean and breathing).
  label('The eight states from the real rig, about 2 seconds in (head tilt and lean included)', PAD, y);
  x = PAD;
  const small = 0.8;
  for (const item of stateStills) {
    label(FACE_LABELS[item.state], x, y + LABEL_GAP);
    const tw = faceW * small;
    const th = faceH * small;
    ctx.drawImage(item.image, x, y + LABEL_GAP * 1.5, tw, th);
    x += tw + PAD / 2;
  }
  y += LABEL_GAP * 1.5 + faceH * small + PAD + LABEL_GAP;

  // Row E: gates in plain words.
  label('Checks', PAD, y, theme.color.text);
  y += LABEL_GAP;
  for (const gate of gates) {
    const mark = gate.pass === null ? 'WAIT' : gate.pass ? 'PASS' : 'FAIL';
    const color = gate.pass === null ? theme.color.subtle : gate.pass ? theme.color.teal : theme.color.danger;
    label(`${mark}  ${gate.words}`, PAD, y, color);
    y += LABEL_GAP;
  }

  // Crop the sheet to what was used.
  const used = document.createElement('canvas');
  used.width = sheet.width;
  used.height = Math.ceil(y + PAD);
  used.getContext('2d')?.drawImage(sheet, 0, 0);
  renderer.dispose();
  return { png: used.toDataURL('image/png'), gates, renderer: renderer.kind };
}

export function installFaceReport() {
  window.__faceReport = { run: runReport };
  document.title = 'Face report';
}
