/** Numeric checks for `npm run face:report`, written so they print in plain words. */
import { boxInCells, type Box } from './face-dots.ts';

export const FACE_GATES = {
  onBrightnessMin: 0.9,
  highlightFillMin: 0.7,
  eyeWidthMin: 9,
  eyeHeightMin: 4,
  mouthWidthMin: 10,
  idleFlipMin: 0.0005,
  idleFlipMax: 0.015,
  jumpMax: 0.08,
  blinkChangeMin: 0.6,
  mouthChangeMin: 0.25,
} as const;

export interface GateResult { name: string; pass: boolean | null; words: string }

export interface FaceMeasurements {
  onBrightness: number;
  highlightFill: Record<string, number>;
  eyeCells: Record<string, { width: number; height: number }>;
  mouthCells: { width: number; height: number } | null;
  idleFlips: number[];
  blinkChange?: number;
  mouthChange?: number;
}

const pct = (value: number, digits = 0) => `${(value * 100).toFixed(digits)}%`;

export function cellRect(box: Box, crop: Box, columns: number, rows: number) {
  const x0 = Math.max(0, Math.floor((box.x - crop.x) / crop.width * columns));
  const y0 = Math.max(0, Math.floor((box.y - crop.y) / crop.height * rows));
  const x1 = Math.min(columns, Math.ceil((box.x + box.width - crop.x) / crop.width * columns));
  const y1 = Math.min(rows, Math.ceil((box.y + box.height - crop.y) / crop.height * rows));
  return { x0, y0, x1, y1 };
}

/** Share of cells inside a picture box that have a dot. */
export function fillInBox(dots: ArrayLike<number>, box: Box, crop: Box, columns: number, rows: number): number {
  const r = cellRect(box, crop, columns, rows);
  let on = 0;
  let total = 0;
  for (let y = r.y0; y < r.y1; y += 1) for (let x = r.x0; x < r.x1; x += 1) { total += 1; if (dots[y * columns + x] > 0) on += 1; }
  return total ? on / total : 0;
}

export function meanOnBrightness(dots: ArrayLike<number>): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < dots.length; i += 1) if (dots[i] > 0) { sum += dots[i]; count += 1; }
  return count ? sum / count : 0;
}

export function measureRegions(regions: Record<string, Box>, crop: Box, columns: number, rows: number) {
  const eyeCells: Record<string, { width: number; height: number }> = {};
  for (const name of ['eyeL', 'eyeR']) if (regions[name]) eyeCells[name] = boxInCells(regions[name], crop, columns, rows);
  const mouthCells = regions.mouth ? boxInCells(regions.mouth, crop, columns, rows) : null;
  return { eyeCells, mouthCells };
}

export function evaluateGates(m: FaceMeasurements): GateResult[] {
  const g = FACE_GATES;
  const results: GateResult[] = [];
  results.push({
    name: 'Dot brightness',
    pass: m.onBrightness >= g.onBrightnessMin,
    words: `Lit dots average ${pct(m.onBrightness)} of full off-white (needs ${pct(g.onBrightnessMin)} or more).`,
  });
  for (const [name, fill] of Object.entries(m.highlightFill)) {
    results.push({
      name: `Highlight ${name}`,
      pass: fill >= g.highlightFillMin,
      words: `The ${name} highlight has dots in ${pct(fill)} of its cells (needs ${pct(g.highlightFillMin)} or more).`,
    });
  }
  for (const [name, size] of Object.entries(m.eyeCells)) {
    results.push({
      name: `Eye size ${name}`,
      pass: size.width >= g.eyeWidthMin && size.height >= g.eyeHeightMin,
      words: `The ${name === 'eyeL' ? 'left' : 'right'} eye is ${size.width.toFixed(1)} dots wide and ${size.height.toFixed(1)} tall (needs ${g.eyeWidthMin} by ${g.eyeHeightMin}).`,
    });
  }
  if (m.mouthCells) {
    results.push({
      name: 'Mouth size',
      pass: m.mouthCells.width >= g.mouthWidthMin,
      words: `The mouth is ${m.mouthCells.width.toFixed(1)} dots wide (needs ${g.mouthWidthMin}).`,
    });
  }
  if (m.idleFlips.length) {
    const mean = m.idleFlips.reduce((a, b) => a + b, 0) / m.idleFlips.length;
    const max = Math.max(...m.idleFlips);
    results.push({
      name: 'Idle stability',
      pass: mean >= g.idleFlipMin && mean <= g.idleFlipMax,
      words: `At rest, ${pct(mean, 3)} of lit dots change per frame (alive but calm is ${pct(g.idleFlipMin, 2)} to ${pct(g.idleFlipMax, 1)}).`,
    });
    results.push({
      name: 'No sudden jumps',
      pass: max <= g.jumpMax,
      words: `The biggest single-frame change at rest is ${pct(max, 2)} of dots (must stay under ${pct(g.jumpMax)}).`,
    });
  }
  results.push(m.blinkChange === undefined
    ? { name: 'Blink change', pass: null, words: 'Blink check: not measured.' }
    : { name: 'Blink change', pass: m.blinkChange > g.blinkChangeMin, words: `A blink changes ${pct(m.blinkChange)} of the dots in each eye area (needs more than ${pct(g.blinkChangeMin)}).` });
  results.push(m.mouthChange === undefined
    ? { name: 'Mouth change', pass: null, words: 'Mouth check: not measured.' }
    : { name: 'Mouth change', pass: m.mouthChange >= g.mouthChangeMin, words: `Opening the mouth wide changes ${pct(m.mouthChange)} of the dots in the mouth area (needs ${pct(g.mouthChangeMin)} or more).` });
  return results;
}
