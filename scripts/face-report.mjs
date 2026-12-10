// `npm run face:report`: build the app, then render the face in a hidden
// Electron window and save reports/face/index.png with plain-words checks.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const shell = process.platform === 'win32';

function run(args, env = process.env) {
  return new Promise((done) => {
    const child = spawn(npmCommand, args, { stdio: 'inherit', shell, env });
    child.once('exit', (code) => done(code ?? 1));
  });
}

const skipBuild = process.argv.includes('--no-build');
if (!skipBuild && (await run(['run', 'build'])) !== 0) {
  process.stderr.write('The app build failed, so no report was made.\n');
  process.exit(1);
}
const env = { ...process.env, STUDIO_FACE_REPORT: resolve('scripts/face-report.config.json') };
delete env.VITE_DEV_SERVER_URL;
process.exit(await run(['exec', '--', 'electron', '.'], env));
