import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, mkdtemp, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { SETTINGS_REGISTRY, getDefaultSettings, validateSettingValue } from '../src/main/settings/registry.ts';
import { SettingsStore } from '../src/main/settings/settings-store.ts';

const projectRoot = process.cwd();
const featureRoots = [
  'src/main/agent', 'src/main/harness', 'src/main/models', 'src/main/accounts',
  'src/main/voice', 'src/main/tasks', 'src/main/memory', 'src/main/storage',
  'src/renderer/shell', 'src/renderer/face', 'src/renderer/chat',
  'src/renderer/calm', 'src/renderer/workspace',
];

async function filesBelow(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const fullPath = join(folder, entry.name);
    if (entry.isDirectory()) return filesBelow(fullPath);
    return /\.(ts|tsx)$/.test(entry.name) ? [fullPath] : [];
  }));
  return nested.flat();
}

test('registry IDs are unique and every setting has a valid default', () => {
  const ids = SETTINGS_REGISTRY.map((setting) => setting.id);
  assert.equal(new Set(ids).size, ids.length, 'setting IDs must be unique');
  for (const setting of SETTINGS_REGISTRY) {
    assert.ok(setting.name.trim(), `${setting.id} needs a plain-words name`);
    assert.ok(setting.description.trim(), `${setting.id} needs an explanation`);
    assert.ok(validateSettingValue(setting, setting.defaultValue), `${setting.id} has an invalid default`);
    if (setting.type === 'number') {
      assert.ok(Number.isFinite(setting.min) && Number.isFinite(setting.max), `${setting.id} needs a numeric range`);
      assert.ok(setting.min <= setting.defaultValue && setting.defaultValue <= setting.max, `${setting.id} default is outside its range`);
    }
    if (setting.type === 'choice') assert.ok(setting.choices.includes(setting.defaultValue), `${setting.id} default must be an allowed choice`);
  }
});

test('every feature module with code has at least one matching registry entry', async () => {
  for (const root of featureRoots) {
    const featureName = root.split('/').at(-1);
    const files = await filesBelow(join(projectRoot, root));
    if (files.length === 0) continue;
    assert.ok(SETTINGS_REGISTRY.some((setting) => setting.feature === featureName), `${root} has code but no settings`);
  }
});

test('feature modules do not contain hard-coded numeric limits', async () => {
  const limitPatterns = [
    /(?:>=|<=|===|!==|>|<)\s*\d+(?:\.\d+)?/,
    /\b(?:slice|splice)\(\s*\d+\s*,\s*\d+/,
    /\bsetTimeout\([^,]+,\s*\d+\s*\)/,
    /\bsetInterval\([^,]+,\s*\d+\s*\)/,
  ];
  for (const root of featureRoots) {
    for (const file of await filesBelow(join(projectRoot, root))) {
      const source = (await readFile(file, 'utf8')).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      for (const pattern of limitPatterns) {
        assert.doesNotMatch(source, pattern, `${relative(projectRoot, file)} contains a hard-coded limit; add a registry setting instead`);
      }
    }
  }
});

test('changed settings survive a fresh store instance', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'studio-settings-'));
  const filePath = join(directory, 'settings.json');
  try {
    const firstRun = new SettingsStore(filePath);
    await firstRun.load();
    await firstRun.set('harness.loopBreaker.nudgeAt', 5);
    const afterRestart = new SettingsStore(filePath);
    const restored = await afterRestart.load();
    assert.equal(restored.values['harness.loopBreaker.nudgeAt'], 5);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('invalid values are rejected and defaults are present', () => {
  const defaults = getDefaultSettings();
  assert.equal(defaults['harness.loopBreaker.nudgeAt'], 3);
  const definition = SETTINGS_REGISTRY.find((setting) => setting.id === 'harness.loopBreaker.nudgeAt');
  assert.equal(validateSettingValue(definition, 1000), false);
});


test('character stays circular and does not shrink when chat messages appear', async () => {
  const css = await readFile(join(projectRoot, 'src/renderer/styles.css'), 'utf8');
  const source = await readFile(join(projectRoot, 'src/renderer/main.tsx'), 'utf8');
  assert.match(css, /\.face-orb\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1/s);
  assert.match(css, /\.chat-content \.face-stage\s*\{[^}]*transform:\s*none/s);
  assert.doesNotMatch(css, /\.chat-content \.face-stage\s*\{[^}]*scale\(/s);
  assert.match(source, /'--face-responsive-size':\s*theme\.size\.faceResponsive/);
});


test('living face includes all eight states, ordered dithering and test-tone mouth analysis', async () => {
  const source = await readFile(join(projectRoot, 'src/renderer/face/FaceCharacter.tsx'), 'utf8');
  const styles = await readFile(join(projectRoot, 'src/renderer/face/face.css'), 'utf8');
  assert.match(source, /'idle', 'listening', 'thinking', 'working', 'talking', 'needs-you', 'happy', 'confused'/);
  assert.match(source, /MATRIX = \[/);
  assert.match(source, /getByteTimeDomainData/);
  assert.match(source, /event\.altKey && event\.shiftKey && event\.code === 'KeyD'/);
  assert.match(source, /requestAnimationFrame/);
  assert.match(styles, /state-listening/);
  assert.match(styles, /state-needs-you/);
});
