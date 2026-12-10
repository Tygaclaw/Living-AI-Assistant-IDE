import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import net from 'node:net';

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const vite = spawn(npmCommand, ['exec', '--', 'vite', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'inherit', shell: process.platform === 'win32' });
let electron;

function portReady(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => { socket.destroy(); resolve(false); });
  });
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (vite.exitCode !== null) throw new Error('Vite stopped before it was ready.');
    if (await portReady(5173)) { ready = true; break; }
    await delay(200);
  }
  if (!ready) throw new Error('Vite did not become ready in time.');

  const build = spawn(npmCommand, ['run', 'build'], { stdio: 'inherit', shell: process.platform === 'win32' });
  const buildCode = await new Promise((resolve) => build.once('exit', resolve));
  if (buildCode !== 0) throw new Error('The app build failed.');

  const debugArgs = process.env.STUDIO_DEBUG_PORT ? [`--remote-debugging-port=${process.env.STUDIO_DEBUG_PORT}`] : [];
  electron = spawn(npmCommand, ['exec', '--', 'electron', '.', ...debugArgs], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173' },
  });
  await new Promise((resolve) => electron.once('exit', resolve));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  vite.kill();
  electron?.kill();
}
