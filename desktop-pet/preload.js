const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  setInteractive: (on) => ipcRenderer.send('pet:setInteractive', !!on),
  /* 当前可点区域：主进程用它判断「窗口还开着鼠标事件，但光标早就不在上面」 */
  petHitRect: (r) => ipcRenderer.send('pet:hit-rect', r),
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

  // 联机
  peerCommand: (action, arg) => ipcRenderer.invoke('peer:command', action, arg),
  /* 文本信箱：只有状态/收件箱/同意/发送申请/名片这几个动作，白名单在主进程 */
  peerMail: (action, arg) => ipcRenderer.invoke('peer:mail', action, arg),
  /* 自己发出去的话在本机桌宠头顶冒一次泡（对面由对方那边负责） */
  sayLocal: (text, ms) => ipcRenderer.invoke('peer:say-local', { text: text, ms: ms }),
  /* 点「拍摄」时申请 60 秒摄像头许可；不调用就永远拿不到摄像头 */
  peerCameraAllow: () => ipcRenderer.invoke('peer:camera-allow'),
  /* 撤回时把还挂着的那句泡收掉 */
  clearSay: () => ipcRenderer.send('peer:clear-say'),
  /* 当前前台软件：进房时补一次，不然要等用户切换软件才有活动 */
  appNow: () => ipcRenderer.invoke('pet:app-now'),
  /* 聊天照片：缩略图按需取，原图只在点开大图时取一次 */
  peerImageThumb: (id) => ipcRenderer.invoke('peer:image-thumb', id),
  peerImageFull: (id) => ipcRenderer.invoke('peer:image-full', id),
  /* 右键照片 →「下载照片」：弹系统保存框，存的是原图 */
  peerImageSave: (id) => ipcRenderer.invoke('peer:image-save', id),
  /* 亲密关系合影：面板画好 PNG dataURL，主进程弹保存框写盘 */
  peerImageDataSave: (q) => ipcRenderer.invoke('peer:image-data-save', q),
  /* 语音播放：按 id 取 dataURL（只在点播放时取一次） */
  peerVoiceSrc: (id) => ipcRenderer.invoke('peer:voice-src', id),
  /* 聊天背景：上传的自定义图落盘在 userData/chat-bg，按 id 取回 dataURL */
  chatBgSave: (q) => ipcRenderer.invoke('peer:chat-bg-save', q),
  chatBgGet: (id) => ipcRenderer.invoke('peer:chat-bg-get', id),
  chatBgDel: (id) => ipcRenderer.invoke('peer:chat-bg-del', id),
  /* 每个聊天各自的背景：房间一份、每个好友一份 */
  chatLookGet: () => ipcRenderer.invoke('peer:chat-look-get'),
  chatLookSet: (key, patch) => ipcRenderer.invoke('peer:chat-look-set', key, patch),
  chatLookReset: (key, only) => ipcRenderer.invoke('peer:chat-look-reset', key, only),
  /* 系统麦克风权限被关时，打开 Windows 的麦克风隐私设置页 */
  openMicSettings: () => ipcRenderer.invoke('mic:settings'),
  sendPeerFrame: (snap) => ipcRenderer.send('peer:frame', snap),
  /* 渲染层真正 connect 完把结果报回主进程，面板才知道「指令发出去了」≠「连上了」 */
  sendPeerConnectResult: (r) => ipcRenderer.send('peer:connect-result', r),
  /* 渲染层脚本和 pet:cmd 订阅都就位了：主进程据此发开机进房，避免竞态 */
  peerReady: () => ipcRenderer.send('peer:ready'),
  sendPeerLog: (line) => ipcRenderer.send('peer:log', line),
  peerMouse: (active) => ipcRenderer.send('peer:mouse', active === true),
  /* 访客命中盒（窗口内 CSS 坐标），主进程据此轮询系统光标 */
  peerHitRects: (rects, input) => ipcRenderer.send('peer:hit-rects', rects, { dragging: !!(input && input.dragging) }),
  peerDrag: (on) => ipcRenderer.send('peer:drag', on === true),
  onPeerData: (cb) => ipcRenderer.on('peer:data', (_e, d) => cb(d)),
  onPeerCmd: (cb) => ipcRenderer.on('peer:cmd', (_e, c) => cb(c)),
  onAnchor: (cb) => ipcRenderer.on('pet:anchor', (_e, a) => cb(a)),
  /* 「我自己把桌宠收起来了」：渲染层据此把 hid 随 state 心跳发给房间，
     对面就会看到半透明的「隐身中」 */
  onPetHidden: (cb) => ipcRenderer.on('pet:peer-hidden', (_e, d) => cb(d)),
  openPeerPanel: () => ipcRenderer.invoke('peer-panel:open'),
  closePeerPanel: () => ipcRenderer.send('peer-panel:close'),
  peerPanelResize: (w, h) => ipcRenderer.send('peer-panel:resize', { width: w, height: h }),
  peerPanelResizeEnd: () => ipcRenderer.send('peer-panel:resize-end'),
  peerContext: (fp) => ipcRenderer.send('peer:context', fp),
  onPeerPanelFocus: (cb) => ipcRenderer.on('peer:focus-note', () => cb()),

  // 更新
  updateStatus: () => ipcRenderer.invoke('update:status'),
  updateCheck: (force) => ipcRenderer.invoke('update:check', !!force),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  updateApply: () => ipcRenderer.invoke('update:apply'),
  updateRollback: () => ipcRenderer.invoke('update:rollback'),
  onUpdate: (cb) => ipcRenderer.on('update:state', (_e, s) => cb(s)),

  // 聊天 / 设置
  chatSend: (messages) => ipcRenderer.invoke('chat:send', messages),
  focusWindow: () => ipcRenderer.send('pet:focus'),
  getConfig: () => ipcRenderer.invoke('settings:get'),
  saveConfig: (cfg) => ipcRenderer.invoke('settings:save', cfg),
  getAppearance: () => ipcRenderer.invoke('appearance:get'),
  onAppearance: (cb) => ipcRenderer.on('appearance:changed', (_e, a) => cb(a)),
  closeSettings: () => ipcRenderer.send('settings:close'),
  /* 首次运行向导：设置页和托盘都能再打开一次 */
  openWelcome: () => ipcRenderer.send('welcome:open'),
  closeWelcome: () => ipcRenderer.send('welcome:close'),
  welcomeDone: (p) => ipcRenderer.invoke('welcome:done', p),
  dragWelcomeStart: () => ipcRenderer.send('welcome:dragStart'),
  dragWelcomeEnd: () => ipcRenderer.send('welcome:dragEnd'),
  dragWardrobeStart: () => ipcRenderer.send('wardrobe:dragStart'),
  dragWardrobeEnd: () => ipcRenderer.send('wardrobe:dragEnd'),
  wardrobeReady: () => ipcRenderer.send('wardrobe:ready'),
  dragSettingsStart: () => ipcRenderer.send('settings:dragStart'),
  dragSettingsEnd: () => ipcRenderer.send('settings:dragEnd'),
  resizeSettings: (h) => ipcRenderer.send('settings:resize', h)
});
