import { app, BrowserWindow, nativeImage } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

interface CropBox { x: number; y: number; width: number; height: number }
interface ReferenceSpec { label: string; file: string; crop: CropBox }
interface ReportConfig { outDir: string; references: ReferenceSpec[]; eyeReferences: ReferenceSpec[] }
interface GateResult { name: string; pass: boolean | null; words: string }

function loadReference(root: string, spec: ReferenceSpec): { label: string; dataUrl: string } | null {
  const file = resolve(root, spec.file);
  if (!existsSync(file)) return null;
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) return null;
  return { label: spec.label, dataUrl: image.crop(spec.crop).toDataURL() };
}

/**
 * Runs the hidden face report page, saves the contact sheet and prints the
 * checks in plain words. Used only by `npm run face:report`.
 */
export async function runFaceReport(configPath: string): Promise<void> {
  const root = app.getAppPath();
  const config = JSON.parse(await readFile(configPath, 'utf8')) as ReportConfig;
  const references = config.references.map((spec) => loadReference(root, spec));
  const eyeReferences = config.eyeReferences.map((spec) => loadReference(root, spec));
  const missing = [...config.references, ...config.eyeReferences].filter((_, index) => ![...references, ...eyeReferences][index]);
  for (const spec of missing) console.log(`Note: reference picture ${spec.file} was not found, so it is left out of the sheet. Extract the reference frames first.`);

  const window = new BrowserWindow({
    show: false,
    width: 800,
    height: 600,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) await window.loadURL(`${devUrl}#face-report`);
  else await window.loadFile(join(root, 'dist', 'renderer', 'index.html'), { hash: 'face-report' });

  const input = { references: references.filter(Boolean), eyeReferences: eyeReferences.filter(Boolean) };
  const result = await window.webContents.executeJavaScript(`window.__faceReport.run(${JSON.stringify(input)})`, true) as {
    png: string; gates: GateResult[]; renderer: string;
  };

  const outDir = resolve(root, config.outDir);
  await mkdir(outDir, { recursive: true });
  const pngPath = join(outDir, 'index.png');
  await writeFile(pngPath, Buffer.from(result.png.replace(/^data:image\/png;base64,/, ''), 'base64'));
  await writeFile(join(outDir, 'checks.json'), `${JSON.stringify(result.gates, null, 2)}\n`, 'utf8');

  console.log(`Face report saved: ${pngPath}`);
  console.log(`Drawing method: ${result.renderer}`);
  for (const gate of result.gates) {
    const mark = gate.pass === null ? 'WAIT' : gate.pass ? 'PASS' : 'FAIL';
    console.log(`${mark}  ${gate.words}`);
  }
  window.destroy();
}
