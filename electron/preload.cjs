const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('alcatrazDesktop', {
  isElectron: true,
  onAppClosing: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('az:app-closing', listener);
    return () => ipcRenderer.removeListener('az:app-closing', listener);
  },
  notifyReadyToClose: () => {
    ipcRenderer.send('az:ready-to-close');
  },
  getSavedServerUrl: () => ipcRenderer.invoke('az:get-server-url'),
  setServerUrl: (url) => ipcRenderer.invoke('az:set-server-url', url),
});
