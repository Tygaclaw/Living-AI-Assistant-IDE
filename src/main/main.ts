import { app, BrowserWindow } from 'electron';
import { appendFile, copyFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SettingsStore } from './settings/settings-store';

let mainWindow: BrowserWindow | null = null;
let settingsStore: SettingsStore;
let logFile = '';

async function log(message: string): Promise<void> {
  const line = `${new Date().toISOString()} ${message}\n`;
  try {
    await mkdir(join(app.getPath('userData'), 'logs'), { recursive: true });
    await appendFile(logFile, line, 'utf8');
  } catch {
    // Logging must never prevent the app from opening.
  }
}

async function prepareSettings(): Promise<void> {
  const userSettingsPath = join(app.getPath('userData'), 'settings.json');
  try {
    await readFile(userSettingsPath, 'utf8');
  } catch {
    await mkdir(app.getPath('userData'), { recursive: true });
    await copyFile(join(app.getAppPath(), 'settings.json'), userSettingsPath);
  }
  settingsStore = new SettingsStore(userSettingsPath);
  await settingsStore.load();
}

async function createWindow(): Promise<void> {
  const settings = settingsStore.getAll();
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#202833',
    title: settings.APP_NAME,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) await mainWindow.loadURL(devUrl);
  else await mainWindow.loadFile(join(app.getAppPath(), 'dist', 'renderer', 'index.html'));
  await log(`Window opened: ${settings.APP_NAME}`);
}

app.whenReady().then(async () => {
  logFile = join(app.getPath('userData'), 'logs', 'studio.log');
  try {
    await prepareSettings();
    await createWindow();
  } catch (error) {
    await log(`Startup error: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
