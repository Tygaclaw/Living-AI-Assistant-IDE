import { app, BrowserWindow, screen } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const check = process.argv.includes('--check');
const rigCheck = process.argv.includes('--poses-check') || process.argv.includes('--rig-check');
const targetLabel = process.argv.find((arg) => arg.startsWith('--display='))?.slice('--display='.length);
let requiredDisplay;

function selectedDisplay() {
  if (!targetLabel) return screen.getPrimaryDisplay();
  const displays = screen.getAllDisplays();
  const matches = displays.filter((display) => display.label.toLowerCase() === targetLabel.toLowerCase());
  if (matches.length !== 1) {
    throw new Error(`Expected one display named exactly "${targetLabel}". Available displays: ${displays.map(({ label }) => label || '(unlabeled)').join(', ')}.`);
  }
  return matches[0];
}
const html = fileURLToPath(new URL('../dist/face-lab/face-lab.html', import.meta.url));
const report = fileURLToPath(new URL('../reports/face-lab/', import.meta.url));
const poseReport = join(report, 'poses');
const downloads = new Map();

async function until(win, expression, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await win.webContents.executeJavaScript(expression);
    if (result) return result;
    await delay(75);
  }
  throw new Error(`Face Lab did not respond in time: ${expression}`);
}

async function screenshot(win, file) {
  if (requiredDisplay && screen.getDisplayMatching(win.getBounds()).id !== requiredDisplay.id) {
    throw new Error(`Cannot capture Face Lab: it is not on "${requiredDisplay.label}".`);
  }
  await win.webContents.executeJavaScript(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))`);
  const { width, height } = await win.webContents.executeJavaScript(`({
    width: document.documentElement.clientWidth,
    height: Math.ceil(document.querySelector('main').getBoundingClientRect().bottom + window.scrollY)
  })`);
  const devtools = win.webContents.debugger;
  devtools.attach('1.3');
  try {
    const { data } = await devtools.sendCommand('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 },
    });
    await writeFile(join(report, file), Buffer.from(data, 'base64'));
  } finally {
    devtools.detach();
  }
}

async function runCheck(win) {
  const ready = await until(win, `document.querySelector('#check').dataset.portrait || document.querySelector('#check').dataset.error`);
  if (ready.startsWith('Could not')) throw new Error(ready);
  await win.webContents.executeJavaScript(`document.querySelector('#check').click(); true`);
  const result = JSON.parse(await until(win, `document.querySelector('#check').dataset.result`));
  const portrait = JSON.parse(ready);
  const spans = portrait.featureCoverage;
  const coveragePassed = spans.leftEye >= 30 && spans.rightEye >= 30 && spans.leftIris >= 10 && spans.rightIris >= 10 && spans.mouth >= 45;
  const passed = result.passed && coveragePassed && portrait.columns >= 200 && portrait.strengthLevels >= 16;
  await mkdir(report, { recursive: true });
  await screenshot(win, 'portrait.png');
  await win.webContents.executeJavaScript(`document.querySelector('#detail').click(); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))`);
  await screenshot(win, 'details.png');
  const summary = { passed, ...portrait, coveragePassed, stillness: result };
  await writeFile(join(report, 'checks.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(summary, null, 2));
  console.log(`Screenshots and measurements: ${report}`);
  return passed;
}

async function runRigCheck(win) {
  const ready = await until(win, `document.querySelector('#check').dataset.error || !document.querySelector('#pose-qa').disabled`);
  if (typeof ready === 'string') throw new Error(ready);
  await win.webContents.executeJavaScript(`document.querySelector('#pose-qa').click(); true`);
  const final = await until(win, `(() => {
    const status = document.querySelector('#pose-qa-status');
    return status.dataset.result || (status.dataset.state === 'failed' && status.textContent);
  })()`, 120_000);
  if (!final.startsWith('{')) throw new Error(final);
  const result = JSON.parse(final);
  const expectedDownloads = 2 + Object.values(result.reports).reduce((count, item) => count + item.files, 0);
  for (let i = 0; i < 60 && downloads.size < expectedDownloads; i++) await delay(100);
  const saved = downloads.size === expectedDownloads && [...downloads.values()].every((state) => state === 'completed');
  const summary = { ...result, passed: result.passed && saved, display: requiredDisplay?.label ?? screen.getDisplayMatching(win.getBounds()).label,
    downloads: Object.fromEntries(downloads) };
  await writeFile(join(poseReport, 'runtime-checks.json'), `${JSON.stringify(summary, null, 2)}\n`);
  await win.webContents.executeJavaScript(`document.querySelector('#detail').click(); true`);
  await screenshot(win, 'photo-qa-results.png');
  console.log(`Face Lab button ${summary.passed ? 'passed' : 'failed'}: ${Object.keys(result.cases).length} control poses, ${result.checkedReportFrames} report frames, ${result.skipped.length} skipped rows on ${summary.display}. Reports: ${poseReport}`);
  return summary.passed;
}

app.on('window-all-closed', () => app.quit());
app.whenReady().then(async () => {
  const display = selectedDisplay();
  if (targetLabel) requiredDisplay = display;
  const area = display.workArea;
  const width = Math.min(1190, area.width - 24), height = Math.min(1000, area.height - 24);
  const win = new BrowserWindow({
    x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height,
    backgroundColor: '#1b232d', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: !(check || rigCheck) },
  });
  const actual = screen.getDisplayMatching(win.getBounds());
  if (requiredDisplay && actual.id !== requiredDisplay.id) throw new Error(`Could not open the Face Lab on "${requiredDisplay.label}".`);
  console.log(`Face Lab display: ${actual.label || actual.id}.`);
  await mkdir(poseReport, { recursive: true });
  win.webContents.session.on('will-download', (event, item, source) => {
    const filename = item.getFilename();
    const allowed = filename === 'face-lab-automated-test.json' || /^face-lab-(match|midpoint|combo|stillness)-test(?:-\d+-of-\d+)?\.png$/.test(filename);
    if (source !== win.webContents || !allowed) {
      event.preventDefault();
      return;
    }
    item.setSavePath(join(poseReport, filename));
    item.once('done', (_event, state) => downloads.set(filename, state));
  });
  await win.loadFile(html);
  if (check || rigCheck) {
    const stillPassed = !check || await runCheck(win);
    const rigPassed = !rigCheck || await runRigCheck(win);
    app.exit(stillPassed && rigPassed ? 0 : 1);
  }
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
