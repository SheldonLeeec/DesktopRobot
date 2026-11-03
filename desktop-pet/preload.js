const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  setInteractive: (on) => ipcRenderer.send('pet:setInteractive', !!on),
  dragStart: (x, y) => ipcRenderer.send('pet:dragStart', x, y),
  dragMove: (x, y) => ipcRenderer.send('pet:dragMove', x, y),
  dragEnd: () => ipcRenderer.send('pet:dragEnd'),
  dragCancel: () => ipcRenderer.send('pet:dragCancel'),
  ctxmenu: () => ipcRenderer.send('pet:ctxmenu'),
  quit: () => ipcRenderer.send('pet:quit'),
  onCmd: (cb) => ipcRenderer.on('pet:cmd', (_e, cmd) => cb(cmd)),
  onSide: (cb) => ipcRenderer.on('pet:side', (_e, side) => cb(side)),
  openPomo: () => ipcRenderer.send('pomo:open'),
  closePomo: () => ipcRenderer.send('pomo:close'),
  dragPomoStart: () => ipcRenderer.send('pomo:dragStart'),
  dragPomoEnd: () => ipcRenderer.send('pomo:dragEnd'),
  resizePomo: (h) => ipcRenderer.send('pomo:resize', h),

  // 聊天 / 设置
  chatSend: (messages) => ipcRenderer.invoke('chat:send', messages),
  focusWindow: () => ipcRenderer.send('pet:focus'),
  getConfig: () => ipcRenderer.invoke('settings:get'),
  saveConfig: (cfg) => ipcRenderer.invoke('settings:save', cfg),
  closeSettings: () => ipcRenderer.send('settings:close'),
  dragSettingsStart: () => ipcRenderer.send('settings:dragStart'),
  dragSettingsEnd: () => ipcRenderer.send('settings:dragEnd')
});
