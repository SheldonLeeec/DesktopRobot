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
  autoFill: true,
  autoPage: false,
  pageLimit: 30,
  hideWithBridge: true,
  answerHotkey: 'CommandOrControl+Alt+A'
};

window.__saved = null;
window.__closed = 0;
window.__dietSaved = [];

const diet = {
  profile: { sex: 'male', birthYear: 2000, heightCm: 175, weightKg: 70, targetWeightKg: 65, activity: 1.375, deficit: 500, allergies: '' },
  settings: { remindWater: true, remindFruit: true, remindVeg: true, remindProtein: true, remindLog: true, quietFrom: '22:30', quietTo: '07:30' }
};

window.petAPI = {
  getConfig: async () => Object.assign({}, cfg),
  bridgeStatus: async () => ({ connected: false, page: null }),
  dietCommand: async (action, arg) => {
    if (action === 'profile') {
      Object.assign(diet.profile, arg || {});
      window.__dietSaved.push(['profile', Object.assign({}, arg)]);
    } else if (action === 'settings') {
      Object.assign(diet.settings, arg || {});
      window.__dietSaved.push(['settings', Object.assign({}, arg)]);
    }
    return { profile: diet.profile, settings: diet.settings, targets: { kcal: 1795, warnings: [] }, weights: [], trend: {} };
  },
  saveConfig: async (next) => {
    window.__saved = next;
    return { ok: true, hotkey: { ok: true, accel: next.answerHotkey }, pushed: true };
  },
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
