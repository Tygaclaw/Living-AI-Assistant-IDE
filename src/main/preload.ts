import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioWindow', {
  minimize: () => ipcRenderer.send('studio:window:minimize'),
  toggleMaximize: () => ipcRenderer.send('studio:window:toggle-maximize'),
  close: () => ipcRenderer.send('studio:window:close'),
  isMaximized: () => ipcRenderer.invoke('studio:window:is-maximized') as Promise<boolean>,
  onMaximizedChanged: (callback: (maximized: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(maximized);
    ipcRenderer.on('studio:window:maximized-changed', listener);
    return () => ipcRenderer.removeListener('studio:window:maximized-changed', listener);
  },
});
