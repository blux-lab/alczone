const { app, BrowserWindow, ipcMain, session } = require('electron');
const fs = require('fs');
const path = require('path');

const ICON_PATH = path.join(
  __dirname,
  '..',
  'public',
  'assets',
  'aistudio',
  'Neon_Alcatraz_Zone_Gaming_Amblemi_38b97112.png'
);

let mainWindow = null;
let splashWindow = null;
let isClosingConfirmed = false;

function getConfigPath() {
  return path.join(app.getPath('userData'), 'server-config.json');
}

function getConfiguredServerUrl() {
  if (process.env.ALCATRAZ_SERVER_URL) {
    return process.env.ALCATRAZ_SERVER_URL;
  }
  const bundledConfigPath = path.join(__dirname, 'server-config.json');
  if (fs.existsSync(bundledConfigPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(bundledConfigPath, 'utf8'));
      if (parsed && typeof parsed.serverUrl === 'string' && parsed.serverUrl) {
        return parsed.serverUrl;
      }
    } catch {}
  }
  const userConfigPath = getConfigPath();
  if (fs.existsSync(userConfigPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(userConfigPath, 'utf8'));
      if (parsed && typeof parsed.serverUrl === 'string' && parsed.serverUrl) {
        return parsed.serverUrl;
      }
    } catch {}
  }
  return null;
}

function saveServerUrl(url) {
  fs.writeFileSync(getConfigPath(), JSON.stringify({ serverUrl: url }, null, 2), 'utf8');
}

function createSplash() {
  splashWindow = new BrowserWindow({
    width: 460,
    height: 320,
    frame: false,
    transparent: false,
    resizable: false,
    backgroundColor: '#070911',
    icon: ICON_PATH,
    alwaysOnTop: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    resizable: true,
    title: 'ALCATRAZ ZONE',
    backgroundColor: '#070911',
    icon: ICON_PATH,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const targetUrl = getConfiguredServerUrl();
  if (targetUrl) {
    mainWindow.loadURL(targetUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, 'connect.html'));
  }

  mainWindow.webContents.on('did-fail-load', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadFile(path.join(__dirname, 'connect.html'));
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    if (isClosingConfirmed) return;
    event.preventDefault();
    let finished = false;
    const finishClose = () => {
      if (finished) return;
      finished = true;
      isClosingConfirmed = true;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.close();
      }
    };

    ipcMain.once('az:ready-to-close', finishClose);
    mainWindow.webContents.send('az:app-closing');
    setTimeout(finishClose, 1500);
  });
}

ipcMain.handle('az:get-server-url', () => {
  return getConfiguredServerUrl() || '';
});

ipcMain.handle('az:set-server-url', (_event, rawUrl) => {
  const parsed = new URL(String(rawUrl));
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Invalid protocol');
  }
  const cleanUrl = parsed.origin;
  saveServerUrl(cleanUrl);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(cleanUrl);
  }
  return cleanUrl;
});

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture') {
      callback(true);
      return;
    }
    callback(false);
  });

  createSplash();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
