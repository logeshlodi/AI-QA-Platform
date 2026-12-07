// The only bridge between the page and the main process: three calls and one event, nothing else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('notes', {
  add: (text) => ipcRenderer.invoke('notes:add', text),
  list: () => ipcRenderer.invoke('notes:list'),
  info: () => ipcRenderer.invoke('app:info'),
  onCleared: (fn) => ipcRenderer.on('notes:cleared', () => fn()),
});
