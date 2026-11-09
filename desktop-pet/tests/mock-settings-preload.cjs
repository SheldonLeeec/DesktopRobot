/* 设置页 UI 测试用的 petAPI 替身：不碰真配置、不碰真快捷键 */
const { ipcRenderer } = require('electron');

const cfg = {
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  apiKey: '',
  temperature: 0.7,
  chatLevel: 3,
  appLevel: 3,
  petScale: 1,
  appearancePalette: 'cream',
  appearanceSkin: 'cabin',
  appearanceFont: 'system',
  appearanceFontWeight: 400,
  autoFill: true,
  autoPage: false,
  pageLimit: 30,
  hideWithBridge: true,
  answerHotkey: 'CommandOrControl+Alt+A',
  /* 启动与更新：这些是桌宠级设置，入口在主设置里 */
  peerAutoStart: false,
  peerAutoJoin: true,
  peerUpdateMode: 'notify',
  peerUpdateEvery: 60,
  peerUpdateBase: ''
};

window.__saved = null;
window.__closed = 0;
window.__dietSaved = [];
window.__updChecks = 0;
window.__updInstalls = 0;

const diet = {
  profile: { sex: 'male', birthYear: 2000, heightCm: 175, weightKg: 70, targetWeightKg: 65, activity: 1.375, deficit: 500, allergies: '' },
  settings: { remindWater: true, remindFruit: true, remindVeg: true, remindProtein: true, remindLog: true, quietFrom: '22:30', quietTo: '07:30', fastPlan: 'off' }
};

window.__mockFocus = {
  current: { kind: 'focus', total: 1500000, remaining: 900000, end: Date.now() + 900000, startedAt: Date.now() - 600000, paused: false },
  settings: { quietFocus: false, focus: 25, break: 5, long: 15, rounds: 4, autoNext: true },
  sessions: [], notice: null, next: 'focus'
};

window.petAPI = {
  wardrobeReady: () => { window.__wdReadyAt = Date.now(); },
  getConfig: async () => Object.assign({}, cfg),
  /* 番茄钟窗口要用到的几个最小桩，设置页测试不触发，但截图/UI 验收需要 */
  /* 一份“正在专注”的假状态，足够把番茄窗画出来 */
  onFocusState: (cb) => setTimeout(() => cb(window.__mockFocus), 30),
  focusCommand: async () => window.__mockFocus,
  closePomo: () => {},
  resizePomo: () => {},
  bridgeStatus: async () => ({ connected: false, page: null }),
  dietCommand: async (action, arg) => {
    if (action === 'profile') {
      Object.assign(diet.profile, arg || {});
      window.__dietSaved.push(['profile', Object.assign({}, arg)]);
    } else if (action === 'settings') {
      Object.assign(diet.settings, arg || {});
      window.__dietSaved.push(['settings', Object.assign({}, arg)]);
    }
    return { profile: diet.profile, settings: diet.settings, targets: { kcal: 1795, water: 1700, warnings: [] }, weights: [], trend: {},
      summary: { date: '2026-11-09', meals: [], energy: { delta: 1795, intake: 0, target: 1795, pct: 0, status: 'under' }, nutrition: { water: 0, rows: {}, missing: [] } } };
  },
  saveConfig: async (next) => {
    window.__saved = next;
    /* 主进程会把登录项的真实结果回填；测试里按请求值原样返回 */
    return { ok: true, hotkey: { ok: true, accel: next.answerHotkey }, pushed: true, autoStart: next.peerAutoStart === true };
  },
  updateStatus: async () => ({ ok: true, status: { version: '0.23.1', source: 'https://example.com/pet/', staged: '', writable: true } }),
  updateCheck: async () => { window.__updChecks += 1; return { ok: true, state: 'latest' }; },
  updateInstall: async () => { window.__updInstalls += 1; return { ok: true, state: 'latest' }; },
  updateRollback: async () => ({ ok: true, state: 'rolling' }),
  onUpdate: () => {},
  closeSettings: () => { window.__closed += 1; },
  dragSettingsStart: () => {},
  dragSettingsEnd: () => {},
  resizeSettings: (h) => { window.__fit = h; ipcRenderer.send('test:resize', h); }
};

// 第二个场景：快捷键被占用
ipcRenderer.on('test:hotkey-fail', () => {
  window.petAPI.saveConfig = async (next) => {
    window.__saved = next;
    return {
      ok: true,
      hotkey: { ok: false, accel: 'CommandOrControl+Alt+S', kept: 'CommandOrControl+Alt+A' },
      pushed: true
    };
  };
});

// 第三个场景：浏览器扩展没连上
ipcRenderer.on('test:offline', () => {
  window.petAPI.saveConfig = async (next) => {
    window.__saved = next;
    return {
      ok: true,
      hotkey: { ok: true, accel: next.answerHotkey },
      pushed: false,
      autoStart: next.peerAutoStart === true
    };
  };
});
