const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  setInteractive: (on) => ipcRenderer.send('pet:setInteractive', !!on),
  dragStart: (x, y) => ipcRenderer.send('pet:dragStart', x, y),
  dragMove: (x, y) => ipcRenderer.send('pet:dragMove', x, y),
  dragEnd: () => ipcRenderer.send('pet:dragEnd'),
  ctxmenu: () => ipcRenderer.send('pet:ctxmenu'),
  quit: () => ipcRenderer.send('pet:quit')
});
