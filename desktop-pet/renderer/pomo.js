/* ============================================================
 * 番茄钟窗口宿主
 * ------------------------------------------------------------
 * 界面完全是扩展里那套（89-pomowin.js），这里只做三件事：
 *   1. 进入「只显示不结算」模式，避免和桌宠各记一次账
 *   2. 关闭按钮 → 关掉这个窗口，而不是只从 DOM 里摘掉
 *   3. 监听共享存储，桌宠那边开始/停止时这里跟着变
 * ============================================================ */
(function () {
  const Q = window.__QC;
  const api = window.petAPI || null;

  if (!Q || !Q.pomo || !Q.pomoWin) {
    console.error('[pomo] 番茄钟模块没加载');
    return;
  }

  Q.pomoPassive = true;      // 结算交给桌宠窗口，这里只负责显示

  Q.pomo.init();
  Q.pomoWin.open();

  const shadow = Q.S && Q.S.shadow;

  // 原版给页面顶部留了 76px，窗口里不需要
  const card = shadow ? shadow.querySelector('.qc-pw') : null;
  if (card) {
    card.style.top = '12px';
    card.style.right = '12px';
    // 窗口高度跟着卡片走，别再用可视区百分比限制
    card.style.maxHeight = 'none';
  }

  /* 卡片多高，窗口就多高：不然下面那片透明区域会挡住鼠标点击 */
  let lastH = 0;
  function fit() {
    const c = shadow ? shadow.querySelector('.qc-pw') : null;
    if (!c || !api || !api.resizePomo) return;
    const h = Math.ceil(c.getBoundingClientRect().height) + 24;
    if (Math.abs(h - lastH) < 2) return;
    lastH = h;
    api.resizePomo(h);
  }

  setTimeout(fit, 60);
  setTimeout(fit, 400);
  setInterval(fit, 600);

  // 卡片上的 × 只从 DOM 摘掉，不会关窗口
  if (shadow) {
    shadow.addEventListener('click', function (e) {
      const t = e.target;
      if (t && t.closest && t.closest('.qc-pw-x')) {
        setTimeout(function () { if (api) api.closePomo(); }, 0);
      }
    }, true);
  }

  // 桌宠那边开始/停止 → 这里跟着刷新
  if (Q.watchStore) {
    Q.watchStore(function () {
      const before = Q.S.pomo ? Q.S.pomo.end : 0;
      Q.pomo.init();
      const after = Q.S.pomo ? Q.S.pomo.end : 0;
      if (before !== after) Q.pomoWin.refresh();
    });
  }

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && api) api.closePomo();
  });
})();
