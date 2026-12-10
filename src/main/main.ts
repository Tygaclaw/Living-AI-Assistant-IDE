import { app, BrowserWindow, ipcMain, type Rectangle } from 'electron';
import { appendFile, copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SettingsStore } from './settings/settings-store';
import { runFaceReport } from './face-report';

const WINDOW_DEFAULTS = { width: 1180, height: 780, minWidth: 760, minHeight: 560 } as const;
let mainWindow: BrowserWindow | null = null;
let settingsStore: SettingsStore;
let logFile = '';
let windowStateFile = '';
let saveBoundsTimer: ReturnType<typeof setTimeout> | undefined;

async function log(message: string): Promise<void> {
  const line = `${new Date().toISOString()} ${message}\n`;
  try {
    await mkdir(join(app.getPath('userData'), 'logs'), { recursive: true });
    await appendFile(logFile, line, 'utf8');
  } catch { /* Logging must never prevent the app from opening. */ }
}

async function prepareSettings(): Promise<void> {
  const userSettingsPath = join(app.getPath('userData'), 'settings.json');
  try { await readFile(userSettingsPath, 'utf8'); }
  catch {
    await mkdir(app.getPath('userData'), { recursive: true });
    await copyFile(join(app.getAppPath(), 'settings.json'), userSettingsPath);
  }
  settingsStore = new SettingsStore(userSettingsPath, 'Studio', 'CHARACTER_NAME', (message) => { void log(message); });
  await settingsStore.load();
}

async function readWindowBounds(): Promise<(Partial<Pick<Rectangle, 'x' | 'y'>> & Pick<Rectangle, 'width' | 'height'>) | undefined> {
  try {
    const saved = JSON.parse(await readFile(windowStateFile, 'utf8')) as Partial<Rectangle>;
    if (typeof saved.width !== 'number' || typeof saved.height !== 'number') return undefined;
    return {
      ...(typeof saved.x === 'number' ? { x: saved.x } : {}),
      ...(typeof saved.y === 'number' ? { y: saved.y } : {}),
      width: Math.max(WINDOW_DEFAULTS.minWidth, Math.round(saved.width)),
      height: Math.max(WINDOW_DEFAULTS.minHeight, Math.round(saved.height)),
    };
  } catch { return undefined; }
}

function scheduleBoundsSave(): void {
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => { void saveWindowBounds(); }, 350);
}

async function saveWindowBounds(): Promise<void> {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMaximized() || mainWindow.isMinimized()) return;
  const bounds = mainWindow.getBounds();
  const temporaryPath = `${windowStateFile}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(bounds, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, windowStateFile);
  } catch (error) { await log(`Could not save window size: ${String(error)}`); }
}

function registerWindowControls(): void {
  ipcMain.on('studio:window:minimize', () => mainWindow?.minimize());
  ipcMain.on('studio:window:toggle-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('studio:window:close', () => mainWindow?.close());
  ipcMain.handle('studio:window:is-maximized', () => mainWindow?.isMaximized() ?? false);
}

async function createWindow(): Promise<void> {
  const settings = settingsStore.getAll();
  const savedBounds = await readWindowBounds();
  mainWindow = new BrowserWindow({
    ...WINDOW_DEFAULTS,
    ...savedBounds,
    title: settings.APP_NAME,
    frame: false,
    backgroundColor: '#1b232d',
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('resize', scheduleBoundsSave);
  mainWindow.on('move', scheduleBoundsSave);
  mainWindow.on('maximize', () => mainWindow?.webContents.send('studio:window:maximized-changed', true));
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('studio:window:maximized-changed', false);
    scheduleBoundsSave();
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) await mainWindow.loadURL(devUrl);
  else await mainWindow.loadFile(join(app.getAppPath(), 'dist', 'renderer', 'index.html'));
  await log(`Window opened: ${settings.APP_NAME}`);
}

app.whenReady().then(async () => {
  const reportConfig = process.env.STUDIO_FACE_REPORT;
  if (reportConfig) {
    try { await runFaceReport(reportConfig); app.exit(0); }
    catch (error) { console.error(`Face report failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`); app.exit(1); }
    return;
  }
  logFile = join(app.getPath('userData'), 'logs', 'studio.log');
  windowStateFile = join(app.getPath('userData'), 'window-state.json');
  registerWindowControls();
  try { await prepareSettings(); await createWindow(); }
  catch (error) {
    await log(`Startup error: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    app.quit();
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('before-quit', () => {
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
  void saveWindowBounds();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
