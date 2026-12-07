// A small Electron app for the desktop specs (tests/desktop): one window with a notes list, a preload
// bridge, an IPC call to the main process and an application menu. Kept tiny on purpose: the specs are
// about driving Electron with Playwright, not about the app.
const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('node:path');

const notes = [];

function createWindow() {
  const win = new BrowserWindow({
    width: 900,
    height: 640,
    title: 'AIQA Notes',
    show: process.env.AIQA_ELECTRON_HIDDEN !== '1',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}

ipcMain.handle('notes:add', (_event, text) => {
  const note = String(text).trim().slice(0, 200);
  if (!note) return { ok: false, error: 'A note needs some text.' };
  notes.push(note);
  return { ok: true, count: notes.length };
});
ipcMain.handle('notes:list', () => [...notes]);
ipcMain.handle('app:info', () => ({
  name: app.getName(),
  version: app.getVersion(),
  electron: process.versions.electron,
}));

app.whenReady().then(() => {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Notes',
        submenu: [
          {
            label: 'Clear all',
            id: 'clear',
            click: () => {
              notes.length = 0;
              for (const w of BrowserWindow.getAllWindows()) w.webContents.send('notes:cleared');
            },
          },
          { role: 'quit' },
        ],
      },
    ]),
  );
  createWindow();
});

app.on('window-all-closed', () => app.quit());
