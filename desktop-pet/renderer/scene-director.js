/* ============================================================
 * 动画导演
 * ------------------------------------------------------------
 * 一个演员（一个远端桌宠）同一时刻只归一个场景管。
 * 职责只有四件：
 *   1. 占演员锁、按优先级决定能否打断
 *   2. 建 WAAPI 动画、挂道具、到点或出错时收尾
 *   3. 保证 cancel 幂等，重复调用不抛错
 *   4. 把「完成/被取消」统一成 Promise 结果，调用方不用 try/catch
 *
 * 这里不画任何东西：道具和关键帧都由 peer-scenes.js 提供。
 * ============================================================ */
(function () {
  const Q = (window.__QC = window.__QC || {});
  const REG = Q.sceneRegistry || {};
  let token = 0;
  let reduced = false;
  const active = new Map();   // fp -> record
  const stats = { played: 0, settled: 0, cancelled: 0, skipped: 0 };

  try {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduced = !!mq.matches;
    mq.addEventListener('change', (e) => { reduced = !!e.matches; if (reduced) cancelAll('reduced-motion'); });
  } catch (e) {}

  function settle(rec, status, reason) {
    if (rec.done) return;
    rec.done = true;
    stats.settled += 1;
    if (status === 'cancelled') stats.cancelled += 1;
    clearTimeout(rec.timer);
    try { rec.anim && rec.anim.cancel(); } catch (e) {}
    try { rec.prop && rec.prop.remove(); } catch (e) {}
    try { rec.cleanup && rec.cleanup(); } catch (e) {}
    if (active.get(rec.fp) === rec) active.delete(rec.fp);
    rec.resolve({ status: status, reason: reason || '' });
  }

  /**
   * 播放一个场景。
   * @param {string} fp     演员标识（成员指纹）
   * @param {string} name   场景名，必须在 sceneRegistry 里
   * @param {object} ctx    { actor, bot, layer, x, y, scale, from, seed }
   *                        actor 是被动画的元素（缩放外壳），bot 是 .qc-bot 本体
   * @returns {Promise<{status:'done'|'cancelled'|'skipped', reason:string}>}
   */
  function play(fp, name, ctx) {
    const spec = REG[name];
    if (!spec || !Q.peerScenes || !Q.peerScenes.build) {
      return Promise.resolve({ status: 'skipped', reason: 'no-scene' });
    }
    if (!ctx || !ctx.actor) {
      return Promise.resolve({ status: 'skipped', reason: 'no-actor' });
    }

    const cur = active.get(fp);
    if (cur) {
      if (cur.priority > spec.priority) {
        stats.skipped += 1;
        return Promise.resolve({ status: 'skipped', reason: 'busy' });
      }
      settle(cur, 'cancelled', 'preempted');
    }

    stats.played += 1;

    let built;
    try {
      built = Q.peerScenes.build(name, ctx);
    } catch (e) {
      return Promise.resolve({ status: 'skipped', reason: 'build-error' });
    }
    if (!built) return Promise.resolve({ status: 'skipped', reason: 'no-build' });

    const rec = {
      fp: fp, token: ++token, name: name, priority: spec.priority, done: false,
      anim: null, prop: null, timer: null, cleanup: built.cleanup || null,
      resolve: null
    };
    const p = new Promise((res) => { rec.resolve = res; });
    active.set(fp, rec);

    if (reduced && built.reducedKeyframes) {
      // 减少动态效果：只保留最终帧，不播过程
      try {
        ctx.actor.style.transform = built.reducedKeyframes;
      } catch (e) {}
      settle(rec, 'done', 'reduced');
      return p;
    }

    try {
      if (built.prop) {
        built.prop.classList.add('qc-prop');
        ctx.layer.appendChild(built.prop);
        rec.prop = built.prop;
      }
      const ms = Math.max(1, built.duration || spec.ms);
      rec.anim = ctx.actor.animate(built.keyframes, {
        duration: ms,
        easing: built.easing || 'cubic-bezier(.2,.9,.2,1)',
        fill: 'both'
      });
      rec.anim.onfinish = () => settle(rec, 'done', '');
      rec.anim.oncancel = () => settle(rec, 'cancelled', 'user');
      // 硬超时：动画被系统挂起时也不会永久占着演员
      rec.timer = setTimeout(() => settle(rec, 'done', 'timeout'), ms + 120);
    } catch (e) {
      settle(rec, 'skipped', 'animate-error');
    }

    return p;
  }

  function cancel(fp, reason) {
    const rec = active.get(fp);
    if (!rec) return false;
    settle(rec, 'cancelled', reason || 'manual');
    return true;
  }

  function cancelAll(reason) {
    for (const fp of Array.from(active.keys())) cancel(fp, reason || 'cancel-all');
  }

  function isBusy(fp) { return active.has(fp); }
  function current(fp) {
    const r = active.get(fp);
    return r ? { name: r.name, priority: r.priority, token: r.token } : null;
  }

  Q.director = {
    play: play,
    cancel: cancel,
    cancelAll: cancelAll,
    isBusy: isBusy,
    current: current,
    setReduced: (v) => { reduced = !!v; if (reduced) cancelAll('reduced-motion'); },
    stats: stats,
    get reduced() { return reduced; }
  };
})();
