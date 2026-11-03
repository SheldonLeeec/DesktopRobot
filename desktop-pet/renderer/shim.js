/* ============================================================
 * 兼容层：让 content/80-mascot.js 以为自己还在浏览器扩展里
 * ------------------------------------------------------------
 * 它对外只依赖三样东西：
 *   1. chrome.storage.sync.get / set
 *   2. Q.S （宿主元素、影子根、皮肤、穿戴）
 *   3. Q.lines.pick （台词语料，由 81-lines.js 提供）
 * 所以这里补上这三样就够了，机器人本体一行都不用改。
 * ============================================================ */
(function () {
  const KEY = 'qc.pet.store';

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  function write(obj) {
    try { localStorage.setItem(KEY, JSON.stringify(obj)); } catch (e) {}
  }

  /* ---------- 1. chrome.storage.sync ---------- */
  const sync = {
    get(defaults, cb) {
      const all = read();
      const out = {};
      if (defaults && typeof defaults === 'object') {
        for (const k in defaults) out[k] = (k in all) ? all[k] : defaults[k];
      } else {
        Object.assign(out, all);
      }
      if (typeof cb === 'function') cb(out);
      return out;
    },
    set(obj, cb) {
      write(Object.assign(read(), obj || {}));
      if (typeof cb === 'function') cb();
    },
    remove(keys, cb) {
      const all = read();
      (Array.isArray(keys) ? keys : [keys]).forEach((k) => { delete all[k]; });
      write(all);
      if (typeof cb === 'function') cb();
    }
  };

  window.chrome = window.chrome || {};
  window.chrome.storage = { sync, local: sync };

  /* ---------- 2. Q.S 与宿主 ---------- */
  const Q = (window.__QC = window.__QC || {});

  Q.S = Q.S || {
    hostEl: null,
    shadow: null,
    showFab: true,
    botSkin: 'blue',
    botWear: { hat: 'none', ears: 'none', neck: 'none' },
    botPos: null
  };

  // 扩展里这个函数在 70-panel.js，桌宠里只需要造宿主 + 影子根
  Q.ensureHost = function () {
    const S = Q.S;
    if (S.hostEl && S.hostEl.isConnected) return;
    const host = document.createElement('div');
    host.id = 'qc-pet-host';
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
    document.documentElement.appendChild(host);
    S.hostEl = host;
    S.shadow = host.attachShadow({ mode: 'open' });
  };
})();
