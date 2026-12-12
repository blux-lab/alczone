const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('azDesktop', {
  getSession: () => ipcRenderer.invoke('session:get'),
  setSession: value => ipcRenderer.invoke('session:set', value),
  clearSession: () => ipcRenderer.invoke('session:clear')
});
