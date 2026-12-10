import referenceUrl from '../../../assets/face/face-lab-reference.webp?url';
import { PORTRAIT, featureCoverage, portraitTone, rasterHalftone } from '../../shared/face-halftone';
import { prepareRig } from './lab-rig';
import './lab.css';

const reference = document.querySelector<HTMLImageElement>('#reference')!;
const canvas = document.querySelector<HTMLCanvasElement>('#portrait')!;
const full = document.querySelector<HTMLButtonElement>('#full')!;
const detail = document.querySelector<HTMLButtonElement>('#detail')!;
const check = document.querySelector<HTMLButtonElement>('#check')!;
const rigToggle = document.querySelector<HTMLButtonElement>('#rig-toggle')!;
const status = document.querySelector<HTMLElement>('#status')!;
const grid = document.querySelector<HTMLElement>('#grid')!;
const { columns, rows, pitch, padX, padY, width, height } = PORTRAIT;
const quality = document.createElement('canvas');
canvas.width = columns * pitch;
canvas.height = rows * pitch;
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const STILLNESS_TEST = { durationMs: 5000, minSamples: 50, maxFrameGapMs: 250, changedPixelBudget: 0 } as const;

function setView(view: 'full' | 'detail') {
  document.body.dataset.view = view;
  full.setAttribute('aria-pressed', String(view === 'full'));
  detail.setAttribute('aria-pressed', String(view === 'detail'));
}
full.addEventListener('click', () => setView('full'));
detail.addEventListener('click', () => setView('detail'));

async function draw() {
  if (!ctx) throw new Error('Canvas is not available.');
  reference.src = referenceUrl;
  await reference.decode();
  if (reference.naturalWidth !== width || reference.naturalHeight !== height) {
    throw new Error('The reference dimensions do not match the documented feature measurements.');
  }
  quality.width = width + 2 * padX;
  quality.height = height + 2 * padY;
  const source = quality.getContext('2d', { alpha: false })!;
  source.drawImage(reference, padX, padY);
  const samples = document.createElement('canvas');
  samples.width = columns;
  samples.height = rows;
  const reduction = samples.getContext('2d', { alpha: false })!;
  reduction.imageSmoothingQuality = 'high';
  reduction.drawImage(quality, 0, 0, columns, rows);
  const rgba = reduction.getImageData(0, 0, columns, rows).data;
  // Grayscale image, so its three channels are equal.
  const raw = Float32Array.from({ length: columns * rows }, (_, i) => rgba[i * 4] / 255);
  const field = portraitTone(raw, columns, rows);
  const sprite = rasterHalftone(field, columns, rows, pitch);
  ctx.putImageData(new ImageData(sprite.data, sprite.width, sprite.height), 0, 0);
  prepareRig(field);
  quality.width = quality.height = 0;
  grid.textContent = `${columns} × ${rows} grid · ${sprite.visibleDots.toLocaleString('en-US')} lit dots`;
  check.dataset.portrait = JSON.stringify({
    columns, rows, slots: columns * rows, visibleDots: sprite.visibleDots,
    strengthLevels: sprite.strengthLevels, featureCoverage: featureCoverage(),
  });
  status.textContent = 'Still portrait ready. Compare the hair and shading, then zoom in to check the eyes and lips.';
  check.disabled = false;
}

check.addEventListener('click', () => {
  if (!ctx) return;
  check.disabled = true;
  rigToggle.disabled = true;
  delete check.dataset.result;
  status.textContent = 'Checking every frame for five seconds. Keep this window visible.';
  const pixels = () => new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
  let start: number | undefined;
  let previous = 0;
  let samples = 0;
  let maxFrameGap = 0;
  let maxChangedPixels = 0;
  let baseline: Uint32Array;
  const sample = (now: number) => {
    const frame = pixels();
    if (start === undefined) {
      start = now;
      baseline = frame;
    } else {
      maxFrameGap = Math.max(maxFrameGap, now - previous);
      let changed = 0;
      for (let i = 0; i < frame.length; i++) if (frame[i] !== baseline[i]) changed++;
      maxChangedPixels = Math.max(maxChangedPixels, changed);
      samples++;
    }
    previous = now;
    const durationMs = now - start;
    if (durationMs < STILLNESS_TEST.durationMs) {
      requestAnimationFrame(sample);
      return;
    }
    const valid = samples >= STILLNESS_TEST.minSamples && maxFrameGap <= STILLNESS_TEST.maxFrameGapMs;
    const passed = valid && maxChangedPixels === STILLNESS_TEST.changedPixelBudget;
    check.dataset.result = JSON.stringify({ passed, maxChangedPixels, samples, durationMs, maxFrameGap, width: canvas.width, height: canvas.height });
    status.textContent = !valid ? 'The test was interrupted. Keep Face Lab visible and run it again.'
      : passed ? `Passed: 0 changed portrait pixels across ${samples} frames over 5 seconds.`
        : `Failed: up to ${maxChangedPixels.toLocaleString('en-US')} portrait pixels changed in one frame.`;
    check.disabled = false;
    rigToggle.disabled = false;
  };
  requestAnimationFrame(sample);
});

void draw().catch((error: unknown) => {
  status.textContent = `Could not prepare the portrait: ${error instanceof Error ? error.message : String(error)}`;
  check.dataset.error = status.textContent;
});
