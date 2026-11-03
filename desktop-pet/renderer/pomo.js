/* 桌面番茄窗：主进程负责计时，宿主负责窗口布局与关闭。 */
(function () {
  const Q = window.__QC;
  const api = window.petAPI || null;

  if (!Q || !Q.pomo || !Q.pomoWin) {
    console.error('[pomo] 番茄钟模块没加载');
    return;
  }

  // 计时与结算由主进程统一负责。

  Q.pomo.init();
  Q.pomoWin.open();

  const shadow = Q.S && Q.S.shadow;

  // 原版给页面顶部留了 76px，窗口里不需要
  const card = shadow ? shadow.querySelector('.qc-pw') : null;
  if (card) {
    card.style.top = '12px';
    card.style.right = '12px';
    // 内容超出工作区时允许滚动，窗口尺寸由 fit 请求主进程调整。
    card.style.maxHeight = 'calc(100vh - 24px)';
  }

  /* 卡片多高，窗口就多高：不然下面那片透明区域会挡住鼠标点击 */
  let lastH = 0;
  function fit() {
    const c = shadow ? shadow.querySelector('.qc-pw') : null;
    if (!c || !api || !api.resizePomo) return;
    const body = c.querySelector('.qc-pw-body');
    const natural = c.getBoundingClientRect().height + (body ? body.scrollHeight - body.clientHeight : 0);
    const h = Math.ceil(natural) + 24;
    if (Math.abs(h - lastH) < 2) return;
    lastH = h;
    api.resizePomo(h);
  }

  setTimeout(fit, 60);
  setTimeout(fit, 400);
  setInterval(fit, 1000);

  // 面板自己知道内容变了，让它立刻调一次，别等这里轮询
  if (Q.pomoWin) Q.pomoWin.fitNow = fit;

  // 卡片上的 × 只从 DOM 摘掉，不会关窗口
  if (shadow) {
    shadow.addEventListener('click', function (e) {
      const t = e.target;
      if (t && t.closest && t.closest('.qc-pw-x')) {
        setTimeout(function () { if (api) api.closePomo(); }, 0);
      }
    }, true);
  }

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && api) api.closePomo();
  });
})();
