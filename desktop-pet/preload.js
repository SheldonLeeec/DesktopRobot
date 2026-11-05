const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  setInteractive: (on) => ipcRenderer.send('pet:setInteractive', !!on),
  dragStart: (x, y) => ipcRenderer.send('pet:dragStart', x, y),
  dragMove: (x, y) => ipcRenderer.send('pet:dragMove', x, y),
  dragEnd: () => ipcRenderer.send('pet:dragEnd'),
  onDragFinished: (cb) => ipcRenderer.on('pet:dragFinished', () => cb()),
  dragCancel: () => ipcRenderer.send('pet:dragCancel'),
  ctxmenu: () => ipcRenderer.send('pet:ctxmenu'),
  quit: () => ipcRenderer.send('pet:quit'),
  onCmd: (cb) => ipcRenderer.on('pet:cmd', (_e, cmd) => cb(cmd)),
  onSide: (cb) => ipcRenderer.on('pet:side', (_e, side) => cb(side)),
  onApp: (cb) => ipcRenderer.on('pet:app', (_e, info) => cb(info)),

  // 浏览器桥
  onBridge: (cb) => ipcRenderer.on('pet:bridge', (_e, s) => cb(s)),
  onPage: (cb) => ipcRenderer.on('pet:page', (_e, p) => cb(p)),
  onResult: (cb) => ipcRenderer.on('pet:result', (_e, r) => cb(r)),
  bridgeStatus: () => ipcRenderer.invoke('bridge:status'),
  bridgeSolve: () => ipcRenderer.invoke('bridge:solve'),
  bridgeCmd: (action) => ipcRenderer.invoke('bridge:cmd', action),
  focusCommand: (action, arg) => ipcRenderer.invoke('focus:command', action, arg),
  onFocusState: (cb) => ipcRenderer.on('focus:state', (_e, data) => cb(data)),
  outfitBounds: (wear) => ipcRenderer.send('pet:outfitBounds', wear),
  setPetScale: (scale) => ipcRenderer.send('pet:scale', scale),

  // 表演舞台：史诗动画要飞出屏幕时，请主进程把窗口临时向上加高
  stageRequest: (req) => ipcRenderer.invoke('pet:stage', req),
  stageEnd: () => ipcRenderer.send('pet:stage-end'),
  onStageReset: (cb) => ipcRenderer.on('pet:stage-reset', (_e, r) => cb(r)),
  openWardrobe: () => ipcRenderer.send('wardrobe:open'),
  closeWardrobe: () => ipcRenderer.send('wardrobe:close'),
  perform: (id) => ipcRenderer.send('wardrobe:perform', id),
  wardrobeChanged: (data) => ipcRenderer.send('wardrobe:changed', data),
  onWardrobeChanged: (cb) => ipcRenderer.on('wardrobe:changed', (_e, data) => cb(data)),
  openPomo: () => ipcRenderer.send('pomo:open'),
  closePomo: () => ipcRenderer.send('pomo:close'),
  dragPomoStart: () => ipcRenderer.send('pomo:dragStart'),
  dragPomoEnd: () => ipcRenderer.send('pomo:dragEnd'),
  resizePomo: (h) => ipcRenderer.send('pomo:resize', h),
  openTodo: () => ipcRenderer.send('todo:open'),
  closeTodo: () => ipcRenderer.send('todo:close'),
  dragTodoStart: () => ipcRenderer.send('todo:dragStart'),
  dragTodoEnd: () => ipcRenderer.send('todo:dragEnd'),

  // 饮食助手
  dietCommand: (action, arg) => ipcRenderer.invoke('diet:command', action, arg),
  dietAnalyze: (payload) => ipcRenderer.invoke('diet:analyze', payload),
  onDietState: (cb) => ipcRenderer.on('diet:state', (_e, data) => cb(data)),
  openDiet: () => ipcRenderer.send('diet:open'),
  closeDiet: () => ipcRenderer.send('diet:close'),
  dragDietStart: () => ipcRenderer.send('diet:dragStart'),
  dragDietEnd: () => ipcRenderer.send('diet:dragEnd'),

  // 桌面便签
  onNoteData: (cb) => ipcRenderer.on('note:data', (_e, r) => cb(r)),
  noteDone: (id) => ipcRenderer.send('note:done', id),
  noteClose: (id) => ipcRenderer.send('note:close', id),
  noteSnooze: (id, min) => ipcRenderer.send('note:snooze', id, min),
  noteDragStart: () => ipcRenderer.send('note:dragStart'),
  noteDragEnd: () => ipcRenderer.send('note:dragEnd'),

  // 聊天 / 设置
  chatSend: (messages) => ipcRenderer.invoke('chat:send', messages),
  focusWindow: () => ipcRenderer.send('pet:focus'),
  getConfig: () => ipcRenderer.invoke('settings:get'),
  saveConfig: (cfg) => ipcRenderer.invoke('settings:save', cfg),
  closeSettings: () => ipcRenderer.send('settings:close'),
  dragSettingsStart: () => ipcRenderer.send('settings:dragStart'),
  dragSettingsEnd: () => ipcRenderer.send('settings:dragEnd'),
  resizeSettings: (h) => ipcRenderer.send('settings:resize', h)
});
