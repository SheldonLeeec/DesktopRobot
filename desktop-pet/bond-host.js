/* ============================================================
 * 亲密关系 · 启动胶水
 * ------------------------------------------------------------
 * 和 spark-host 一样：把文件路径 / safeStorage / 好友 / 配置 / 穿搭
 * 收在工厂里，main.js 只留 getBond() 一行别名。
 *
 * peer-bond.js 不认识 Electron，这里也不做业务判断。
 * ============================================================ */
'use strict';

const path = require('path');
const { BondService } = require('./peer-bond');

function createBondHost(opts) {
  const o = opts || {};
  let svc = null;

  function get() {
    if (svc) return svc;
    let identity = null;
    try { identity = o.getIdentity ? o.getIdentity() : null; } catch (e) { identity = null; }
    if (!identity) return null;
    const dir = o.app.getPath('userData');
    svc = new BondService({
      file: path.join(dir, 'bonds.json'),
      safe: o.safeStorage,
      identity: identity,
      getFriends: o.getFriends,
      getConfig: o.getConfig,
      saveConfig: o.saveConfig,
      clock: o.clock || (() => Date.now()),
      notify: o.notify || (() => {}),
      getWear: o.getWear || (() => null),
      log: o.log || (() => {})
    });
    return svc;
  }

  /* 火花和关系订阅同一种「已验签的互动事实」，互不调用。
     sourceId 由业务源生成，重试不会重复加亲密度。 */
  function note(kind, fps, sourceId) {
    try {
      const s = get();
      if (s) s.note(kind, fps, sourceId);
    } catch (e) {}
  }

  return { get, note };
}

module.exports = { createBondHost };
