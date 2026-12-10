// Dev-only: connects to the running app (STUDIO_DEBUG_PORT), clicks through
// every face state and measures, inside the page, how many dots change from
// one frame to the next. Big numbers outside blinks mean warping or flicker.
// Usage: node scripts/face-motion-check.mjs 9333
const port = process.argv[2] ?? '9333';
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.includes('devtools'));
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
let nextId = 1;
const pending = new Map();
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
});
const send = (method, params = {}) => new Promise((resolve) => { const id = nextId++; pending.set(id, resolve); socket.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (reply.result?.exceptionDetails) throw new Error(JSON.stringify(reply.result.exceptionDetails));
  return reply.result?.result?.value;
};

const result = await evaluate(`(async () => {
  if (!document.querySelector('.face-debug')) window.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'KeyD' }));
  await new Promise(r => setTimeout(r, 300));
  const canvas = document.querySelector('.face-canvas');
  const scratch = document.createElement('canvas');
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  const click = (label) => [...document.querySelectorAll('.face-debug-states button')].find(b => b.textContent === label).click();
  const read = () => {
    scratch.width = canvas.width; scratch.height = canvas.height;
    ctx.drawImage(canvas, 0, 0);
    const d = ctx.getImageData(0, 0, scratch.width, scratch.height).data;
    const on = new Uint8Array(Math.floor(d.length / 4 / 9));
    for (let i = 0, k = 0; k < on.length; i += 36, k += 1) on[k] = d[i + 3] > 128 ? 1 : 0;
    return on;
  };
  const states = ['Ready', 'Listening', 'Thinking', 'Working', 'Needs you', 'Done', 'Hit a problem', 'Ready'];
  const report = [];
  let prev = read();
  for (const label of states) {
    click(label);
    const changes = [];
    const end = performance.now() + 1500;
    while (performance.now() < end) {
      await new Promise(r => requestAnimationFrame(r));
      const next = read();
      let flips = 0, lit = 0;
      for (let i = 0; i < next.length; i += 1) { if (next[i] !== prev[i]) flips += 1; lit += prev[i]; }
      changes.push(lit ? flips / lit : 0);
      prev = next;
    }
    changes.sort((a, b) => a - b);
    report.push({ state: label, frames: changes.length, median: +(changes[changes.length >> 1] * 100).toFixed(2), max: +(changes[changes.length - 1] * 100).toFixed(2) });
  }
  click('Ready');
  return report;
})()`);
console.table(result);
socket.close();
