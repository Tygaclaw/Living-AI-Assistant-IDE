// Dev-only: drives the running app through its debug port (STUDIO_DEBUG_PORT)
// and saves copies of the face canvas (read inside the page, no screen capture) of the face in each state and a short
// motion sequence. It never captures the rest of the screen.
// Usage: node scripts/face-live-check.mjs 9333 reports/face/live
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const port = process.argv[2] ?? '9333';
const outDir = process.argv[3] ?? 'reports/face/live';
await mkdir(outDir, { recursive: true });

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.includes('devtools'));
if (!page) throw new Error('No app page found.');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
let nextId = 1;
const pending = new Map();
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
});
const send = (method, params = {}) => new Promise((resolve) => { const id = nextId++; pending.set(id, resolve); socket.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function shotOfFace(name) {
  // Read the face canvas from inside the page. No window screenshot, so the
  // window is never resized or repainted by this check.
  const data = await evaluate(`document.querySelector('.face-canvas').toDataURL('image/png')`);
  await writeFile(join(outDir, `${name}.png`), Buffer.from(data.replace(/^data:image\/png;base64,/, ''), 'base64'));
}

// Open the debug panel if needed.
const open = await evaluate(`Boolean(document.querySelector('.face-debug'))`);
if (!open) await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'KeyD' })); true`);
await wait(300);

const info = await evaluate(`(() => { const c = document.querySelector('.face-canvas'); return { css: c.clientWidth + 'x' + c.clientHeight, pixels: c.width + 'x' + c.height, dpr: devicePixelRatio }; })()`);
console.log('face canvas', JSON.stringify(info));

// Motion: 12 frames, 250 ms apart, in Ready.
await evaluate(`[...document.querySelectorAll('.face-debug-states button')].find(b => b.textContent === 'Ready').click(); true`);
await wait(1500);
for (let i = 0; i < 12; i += 1) { await shotOfFace(`motion-${String(i).padStart(2, '0')}`); await wait(250); }

for (const label of ['Listening', 'Thinking', 'Working', 'Needs you', 'Done', 'Hit a problem']) {
  await evaluate(`[...document.querySelectorAll('.face-debug-states button')].find(b => b.textContent === ${JSON.stringify(label)}).click(); true`);
  await wait(1800);
  await shotOfFace(`state-${label.replace(/\s+/g, '-').toLowerCase()}`);
}
await evaluate(`document.querySelector('.face-tone-button').click(); true`);
for (let i = 0; i < 6; i += 1) { await wait(110); await shotOfFace(`speaking-${i}`); }
await evaluate(`document.querySelector('.face-tone-button').click(); true`);
await wait(200);
await shotOfFace('after-sound');
console.log('saved to', outDir);
socket.close();
