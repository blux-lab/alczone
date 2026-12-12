const { app, BrowserWindow, ipcMain, safeStorage, session } = require('electron');
const { readFile, rename, rm, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const entry = join(__dirname, 'index.html');
const origin = pathToFileURL(entry).href;

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  const sessionFile = join(app.getPath('userData'), 'session.enc');
  const allowed = (permission, url, types) =>
    permission === 'media' && url === origin && types?.length === 1 && types[0] === 'audio';

  function authorized(event) {
    return event.senderFrame?.parent === null && event.senderFrame.url === origin;
  }

  let pendingWrite = Promise.resolve();
  function queueWrite(operation) {
    const current = pendingWrite.then(operation);
    pendingWrite = current.catch(() => {});
    return current;
  }

  ipcMain.handle('session:get', async event => {
    if (!authorized(event) || !safeStorage.isEncryptionAvailable()) return null;
    await pendingWrite;
    try { return safeStorage.decryptString(await readFile(sessionFile)); }
    catch { return null; }
  });
  ipcMain.handle('session:set', (event, value) => {
    if (!authorized(event) || !safeStorage.isEncryptionAvailable() ||
        typeof value !== 'string' || value.length > 32000) return;
    return queueWrite(async () => {
      const temporary = sessionFile + '.tmp';
      await writeFile(temporary, safeStorage.encryptString(value));
      await rename(temporary, sessionFile);
    });
  });
  ipcMain.handle('session:clear', event => {
    if (authorized(event)) return queueWrite(() => rm(sessionFile, { force: true }));
  });

  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(details.isMainFrame && allowed(permission, contents.getURL(), details.mediaTypes));
  });
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => {
    return Boolean(contents && details.isMainFrame && allowed(permission, contents.getURL(), [details.mediaType]));
  });
  const window = new BrowserWindow({
    title: 'ALCATRAZ ZONE',
    autoHideMenuBar: true,
    icon: join(__dirname, 'icon.ico'),
    width: 1440,
    height: 900,
    minWidth: 850,
    minHeight: 520,
    backgroundColor: '#080914',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  void window.loadFile(entry);
});
app.on('window-all-closed', () => app.quit());
