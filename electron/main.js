const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_ROOT = path.resolve(__dirname, '..');
const APP_SCHEME = 'app';
const APP_HOST = 'scriptsolo';

// Custom privileged scheme so ES modules (<script type="module">) and localStorage
// work cleanly with a stable origin instead of file:// CORS restrictions.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function getDialogFilters(ext) {
  const filtersByExt = {
    json: [{ name: 'ScriptSolo Document', extensions: ['script.json', 'json'] }],
    fountain: [{ name: 'Fountain Screenplay', extensions: ['fountain'] }],
    fdx: [{ name: 'Final Draft XML', extensions: ['fdx'] }],
    txt: [{ name: 'Plain Text', extensions: ['txt'] }],
  };
  return [
    ...(filtersByExt[ext] || filtersByExt.json),
    { name: 'All Files', extensions: ['*'] },
  ];
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, (request) => {
    const url = new URL(request.url);
    const decodedPath = decodeURIComponent(url.pathname || '/');
    const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const targetPath = path.resolve(APP_ROOT, relativePath);

    // Prevent path traversal outside the packaged application root
    if (targetPath !== APP_ROOT && !targetPath.startsWith(APP_ROOT + path.sep)) {
      return new Response('Forbidden', { status: 403 });
    }

    return net.fetch(pathToFileURL(targetPath).toString());
  });
}

function setupApplicationMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }

  // Keep Undo/Redo unbound in the native macOS menu so ScriptSolo's customizable
  // shortcut handler in src/app.js retains full control over Cmd+Z / Cmd+Shift+Z.
  const template = [
    { role: 'appMenu' },
    {
      label: 'Edit',
      submenu: [
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' },
      ],
    },
    { role: 'windowMenu' },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpcHandlers() {
  ipcMain.handle('dialog:openFile', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(win, {
      title: 'Import / Open Screenplay',
      properties: ['openFile'],
      filters: [
        {
          name: 'Screenplay Files',
          extensions: ['json', 'fountain', 'fdx', 'txt', 'spmd'],
        },
        { name: 'All Files', extensions: ['*'] },
      ],
    });

    if (result.canceled || !result.filePaths.length) {
      return { canceled: true };
    }

    const filePath = result.filePaths[0];
    const content = await fs.readFile(filePath, 'utf8');
    return {
      canceled: false,
      filePath,
      fileName: path.basename(filePath),
      content,
    };
  });

  ipcMain.handle('dialog:saveFile', async (event, payload) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const { filePath: existingPath, suggestedName, content, ext } = payload || {};

    let targetPath = existingPath;
    if (!targetPath) {
      const result = await dialog.showSaveDialog(win, {
        title: 'Save Screenplay',
        defaultPath: suggestedName || 'script.script.json',
        filters: getDialogFilters(ext),
      });
      if (result.canceled || !result.filePath) {
        return { canceled: true };
      }
      targetPath = result.filePath;
    }

    await fs.writeFile(targetPath, String(content ?? ''), 'utf8');
    return {
      canceled: false,
      filePath: targetPath,
      fileName: path.basename(targetPath),
    };
  });
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 820,
    minHeight: 600,
    title: 'ScriptSolo — Screenwriting Studio',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.loadURL(`${APP_SCHEME}://${APP_HOST}/index.html`);
}

app.whenReady().then(() => {
  registerAppProtocol();
  setupApplicationMenu();
  registerIpcHandlers();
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
