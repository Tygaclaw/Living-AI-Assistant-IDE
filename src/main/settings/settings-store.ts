import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { SETTINGS_BY_ID, getDefaultSettings, validateSettingValue, type SettingValue } from './registry.ts';

export interface AppSettingsFile {
  APP_NAME: string;
  CHARACTER_NAME: string;
  values: Record<string, SettingValue>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class SettingsStore {
  private current: AppSettingsFile | null = null;
  private readonly filePath: string;
  private readonly appName: string;
  private readonly characterName: string;
  private readonly warn: (message: string) => void;

  constructor(
    filePath: string,
    appName = 'Studio',
    characterName = 'CHARACTER_NAME',
    warn: (message: string) => void = (message) => console.warn(message),
  ) {
    this.filePath = filePath;
    this.appName = appName;
    this.characterName = characterName;
    this.warn = warn;
  }

  async load(): Promise<AppSettingsFile> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) throw new SyntaxError('Settings file must contain a JSON object.');

      const defaults = getDefaultSettings();
      const savedValues = isRecord(parsed.values) ? parsed.values : {};
      const values: Record<string, SettingValue> = { ...defaults };
      for (const [id, value] of Object.entries(savedValues)) {
        const definition = SETTINGS_BY_ID.get(id);
        if (definition && validateSettingValue(definition, value)) values[id] = value;
      }
      this.current = {
        APP_NAME: typeof parsed.APP_NAME === 'string' ? parsed.APP_NAME : this.appName,
        CHARACTER_NAME: typeof parsed.CHARACTER_NAME === 'string' ? parsed.CHARACTER_NAME : this.characterName,
        values,
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;

      if (error instanceof SyntaxError) {
        const backupPath = `${this.filePath}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
        await rename(this.filePath, backupPath);
        this.warn(`Unreadable settings were preserved at ${backupPath}; default settings will be used.`);
      }

      this.current = { APP_NAME: this.appName, CHARACTER_NAME: this.characterName, values: getDefaultSettings() };
      await this.persist();
    }
    return structuredClone(this.current);
  }

  getAll(): AppSettingsFile {
    if (!this.current) throw new Error('Settings have not been loaded yet.');
    return structuredClone(this.current);
  }

  async set(id: string, value: unknown): Promise<AppSettingsFile> {
    if (!this.current) await this.load();
    const definition = SETTINGS_BY_ID.get(id);
    if (!definition) throw new Error(`Unknown setting: ${id}`);
    if (!validateSettingValue(definition, value)) throw new Error(`Invalid value for setting: ${id}`);
    this.current!.values[id] = value;
    await this.persist();
    return this.getAll();
  }

  private async persist(): Promise<void> {
    if (!this.current) return;
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(this.current, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, this.filePath);
  }
}
