/* ============================================================
 * 火花系统的启动胶水
 * ------------------------------------------------------------
 * 把「文件路径 / safeStorage / 好友 / 配置 / 气泡通知」这些主进程依赖
 * 收在一个工厂里，main.js 只留 getSpark() 一行别名。
 *
 * 这样 main.js 不会因为火花再长 100 行；peer-spark.js 仍然不认识 Electron。
 * ============================================================ */
'use strict';

const path = require('path');
const { SparkService } = require('./peer-spark');

function createSparkHost(opts) {
  const o = opts || {};
  let svc = null;

  function get() {
    if (svc) return svc;
    let identity = null;
    try { identity = o.getIdentity ? o.getIdentity() : null; } catch (e) { identity = null; }
    if (!identity) return null;
    const dir = o.app.getPath('userData');
    svc = new SparkService({
      file: path.join(dir, 'sparks-v2.json'),
      ledgerFile: path.join(dir, 'spark-ledger-v2.json'),
      safe: o.safeStorage,
      identity: identity,
      getFriends: o.getFriends,
      getConfig: o.getConfig,
      clock: o.clock || (() => Date.now()),
      notify: o.notify || (() => {}),
      log: o.log || (() => {})
    });
    /* onMsg 由 main.js 统一分发（spark-* 和 bond-* 都走好友通道）。
       这里不再覆盖，否则后建的服务会把前一个的处理器顶掉。 */
    return svc;
  }

  /* 私聊成功发出后记一次；id 是消息的稳定 ID，重试不会重复记账。 */
  function noteDm(fp, id) {
    try {
      if (!id) return;
      const s = get();
      if (s) s.record({ kind: 'msg', peerFp: fp, sourceId: 'dm:' + id });
    } catch (e) {}
  }

  return { get, noteDm };
}

module.exports = { createSparkHost };
