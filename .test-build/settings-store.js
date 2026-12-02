"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SettingsStore = void 0;
const promises_1 = require("node:fs/promises");
const node_path_1 = require("node:path");
const registry_ts_1 = require("./registry.js");
class SettingsStore {
    current = null;
    filePath;
    appName;
    characterName;
    constructor(filePath, appName = 'Studio', characterName = 'CHARACTER_NAME') {
        this.filePath = filePath;
        this.appName = appName;
        this.characterName = characterName;
    }
    async load() {
        try {
            const raw = await (0, promises_1.readFile)(this.filePath, 'utf8');
            const parsed = JSON.parse(raw);
            const defaults = (0, registry_ts_1.getDefaultSettings)();
            const savedValues = parsed.values && typeof parsed.values === 'object' ? parsed.values : {};
            const values = { ...defaults };
            for (const [id, value] of Object.entries(savedValues)) {
                const definition = registry_ts_1.SETTINGS_BY_ID.get(id);
                if (definition && (0, registry_ts_1.validateSettingValue)(definition, value))
                    values[id] = value;
            }
            this.current = {
                APP_NAME: typeof parsed.APP_NAME === 'string' ? parsed.APP_NAME : this.appName,
                CHARACTER_NAME: typeof parsed.CHARACTER_NAME === 'string' ? parsed.CHARACTER_NAME : this.characterName,
                values,
            };
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
            this.current = { APP_NAME: this.appName, CHARACTER_NAME: this.characterName, values: (0, registry_ts_1.getDefaultSettings)() };
            await this.persist();
        }
        return structuredClone(this.current);
    }
    getAll() {
        if (!this.current)
            throw new Error('Settings have not been loaded yet.');
        return structuredClone(this.current);
    }
    async set(id, value) {
        if (!this.current)
            await this.load();
        const definition = registry_ts_1.SETTINGS_BY_ID.get(id);
        if (!definition)
            throw new Error(`Unknown setting: ${id}`);
        if (!(0, registry_ts_1.validateSettingValue)(definition, value))
            throw new Error(`Invalid value for setting: ${id}`);
        this.current.values[id] = value;
        await this.persist();
        return this.getAll();
    }
    async persist() {
        if (!this.current)
            return;
        await (0, promises_1.mkdir)((0, node_path_1.dirname)(this.filePath), { recursive: true });
        const temporaryPath = `${this.filePath}.tmp`;
        await (0, promises_1.writeFile)(temporaryPath, `${JSON.stringify(this.current, null, 2)}\n`, 'utf8');
        await (0, promises_1.rename)(temporaryPath, this.filePath);
    }
}
exports.SettingsStore = SettingsStore;
