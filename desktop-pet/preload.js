const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  setInteractive: (on) => ipcRenderer.send('pet:setInteractive', !!on),
  dragStart: (x, y) => ipcRenderer.send('pet:dragStart', x, y),
  dragMove: (x, y) => ipcRenderer.send('pet:dragMove', x, y),
  dragEnd: () => ipcRenderer.send('pet:dragEnd'),
  ctxmenu: () => ipcRenderer.send('pet:ctxmenu'),
  quit: () => ipcRenderer.send('pet:quit'),
  onCmd: (cb) => ipcRenderer.on('pet:cmd', (_e, cmd) => cb(cmd)),
  openPomo: () => ipcRenderer.send('pomo:open'),
  closePomo: () => ipcRenderer.send('pomo:close'),
  dragPomoStart: () => ipcRenderer.send('pomo:dragStart'),
  dragPomoEnd: () => ipcRenderer.send('pomo:dragEnd'),
  resizePomo: (h) => ipcRenderer.send('pomo:resize', h)
});
