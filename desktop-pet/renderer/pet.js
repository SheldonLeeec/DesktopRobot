/* ============================================================
 * 桌宠宿主：定位、拖拽、点击穿透
 * ------------------------------------------------------------
 * 机器人本体（80-mascot.js）在扩展里是自己用 left/top 在页面里挪。
 * 桌宠里它不能这么干——那样它只会在窗口内部滑动，窗口不动。
 * 所以这里通过 Q.petDrag 接管拖拽：元素不动，整窗移动。
 * ============================================================ */
(function () {
  const Q = window.__QC;
  const api = window.petAPI || null;

  if (!Q || !Q.mascot) {
    console.error('[pet] 机器人模块没加载');
    return;
  }

  /* 页面被整页放大 1.5 倍，所以这里的坐标是「放大后的 CSS 像素」。
     520×420 的窗口 ÷ 1.5 ≈ 347×280 的视口；
     机器人钉在右下角，左上留白给气泡（气泡最长 240，向左展开）。
     BOT_X 必须 > 260，否则机器人会自己把气泡翻到右边去。 */
  const BOT_X = 285;
  const BOT_Y = 210;

  const el = Q.mascot.mount();
  if (!el) {
    console.error('[pet] 挂载失败：Q.mascot.mount() 返回空');
    return;
  }

  // 扩展样式里是 right/bottom 定位，这里改成坐标定位
  const override = document.createElement('style');
  override.textContent =
    '.qc-bot { right: auto !important; bottom: auto !important; }' +
    // 窗口里机器人右边没有空间，气泡永远朝左，不跟着 placeBubble 翻边
    '.qc-bot[data-bubble="right"] .qc-bot-bubble {' +
    '  left: auto !important; right: 54px !important; transform-origin: 100% 100% !important; }' +
    // 关键：尾巴也要跟着钉回右侧，否则气泡在左边、尖却朝着屏幕外
    '.qc-bot[data-bubble="right"] .qc-bot-bubble::after {' +
    '  left: auto !important; right: -5px !important; transform: rotate(45deg) !important; }' +
    '.qc-bot[data-v="down"][data-bubble="right"] .qc-bot-bubble::after {' +
    '  left: auto !important; right: 14px !important; }';
  Q.S.shadow.appendChild(override);

  el.style.left = BOT_X + 'px';
  el.style.top = BOT_Y + 'px';

  // 清掉可能残留的歪头状态（旧版本会挂上 lookmenu 且没人摘）
  delete el.dataset.lookmenu;

  /* ---------------- 右键菜单交给主进程 ---------------- */
  Q.menu = {
    // 原生菜单不经过页面，探头动画在这里没有「关掉」的时机，
    // 一歪就是永久的（动画 fill 是 both），索性不要
    open: function () { if (api) api.ctxmenu(); }
  };

  /* 单击：打开聊天面板（双击还是蹦一下，三连戳还是嫌烦） */
  Q.oneKeyFlow = function () {
    if (Q.chatPanel) Q.chatPanel.open();
    else Q.mascot.say('我还不会说话', 1800, false);
  };

  /* ---------------- 番茄钟 ---------------- */
  if (Q.pomo) {
    Q.pomo.init();

    // 倒计时牌可以点：打开番茄钟面板
    const badge = el.querySelector('.qc-pomo');
    if (badge) {
      const bs = document.createElement('style');
      bs.textContent = '.qc-pomo{pointer-events:none}.qc-pomo[data-on="1"]{pointer-events:auto;cursor:pointer}';
      Q.S.shadow.appendChild(bs);

      badge.addEventListener('click', function (e) {
        e.stopPropagation();
        e.preventDefault();
        if (api) api.openPomo();
      });
    }

    if (api && api.onCmd) {
      api.onCmd(function (cmd) {
        if (!cmd) return;
        if (cmd.type === 'wardrobe') {
          if (Q.wardrobePanel) Q.wardrobePanel.open();
          return;
        }
        if (cmd.type !== 'pomo') return;
        if (cmd.action === 'stop') { Q.pomo.stop(); return; }
        Q.pomo.start(cmd.min || 25, cmd.action === 'break');
      });
    }

    // 番茄窗里开始/停止 → 这边跟着变（两个窗口共享 localStorage）
    if (Q.watchStore) {
      Q.watchStore(function () { Q.pomo.init(); });
    }

    // 结束的一刻弹一条系统通知：它的气泡可能正被别的窗口挡着
    let lastDone = false;
    setInterval(function () {
      const st = Q.pomo.state();
      const done = !!(st && st.done);
      if (done && !lastDone) {
        try {
          new Notification(st.isBreak ? '休息结束' : '番茄钟完成', {
            body: st.isBreak ? '回来继续吧' : '起来走走，喝口水'
          });
        } catch (e) {}
      }
      lastDone = done;
    }, 1000);
  }

  /* ---------------- 闲聊 ---------------- */
  if (Q.chat) Q.chat.init();

  /* ---------------- 拖拽 ---------------- */
  let dragging = false;
  let moved = false;
  let downX = 0;
  let downY = 0;
  let suppressClick = false;

  Q.petDrag = function (e, phase) {
    if (phase === 'down') {
      if (e.button != null && e.button !== 0) return;
      dragging = true;
      moved = false;
      downX = e.screenX;
      downY = e.screenY;
      if (api) {
        api.setInteractive(true);          // 拖动期间别让鼠标穿透掉
        api.dragStart(e.screenX, e.screenY);
      }
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }

    if (phase === 'move') {
      if (!dragging) return;
      if (!moved && Math.hypot(e.screenX - downX, e.screenY - downY) < 4) return;
      moved = true;
      el.dataset.dragging = '1';
      if (api) api.dragMove(e.screenX, e.screenY);
      return;
    }

    if (phase === 'up') {
      if (!dragging) return;
      dragging = false;
      delete el.dataset.dragging;
      if (api) api.dragEnd();
      try { el.releasePointerCapture(e.pointerId); } catch (err) {}

      if (moved) {
        // 拖完会跟一个 click，别让它触发「解题」
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 120);
      }
    }
  };

  window.addEventListener('click', function (e) {
    if (!suppressClick) return;
    e.stopPropagation();
    e.preventDefault();
  }, true);

  /* ---------------- 点击穿透 ---------------- */
  let interactive = null;

  function hitRect() {
    const b = el.getBoundingClientRect();
    const r = { left: b.left - 8, top: b.top - 8, right: b.right + 8, bottom: b.bottom + 8 };

    const bub = el.querySelector('.qc-bot-bubble');
    if (bub) {
      const cs = getComputedStyle(bub);
      const visible = parseFloat(cs.opacity) > 0.05 && cs.visibility !== 'hidden' && cs.display !== 'none';
      if (visible) {
        const bb = bub.getBoundingClientRect();
        r.left = Math.min(r.left, bb.left - 6);
        r.top = Math.min(r.top, bb.top - 6);
        r.right = Math.max(r.right, bb.right + 6);
        r.bottom = Math.max(r.bottom, bb.bottom + 6);
      }
    }

    // 倒计时牌在头顶，也要能点
    const pomo = el.querySelector('.qc-pomo');
    if (pomo && pomo.dataset.on === '1') {
      const pb = pomo.getBoundingClientRect();
      r.left = Math.min(r.left, pb.left - 4);
      r.top = Math.min(r.top, pb.top - 4);
      r.right = Math.max(r.right, pb.right + 4);
      r.bottom = Math.max(r.bottom, pb.bottom + 4);
    }

    // 聊天 / 装扮面板打开时，整块区域都得可点
    [Q.chatPanel, Q.wardrobePanel].forEach(function (m) {
      if (!m || !m.isOpen || !m.isOpen()) return;
      const ce = m.el && m.el();
      if (!ce) return;
      const cb = ce.getBoundingClientRect();
      if (!cb.width || !cb.height) return;
      r.left = Math.min(r.left, cb.left - 4);
      r.top = Math.min(r.top, cb.top - 4);
      r.right = Math.max(r.right, cb.right + 4);
      r.bottom = Math.max(r.bottom, cb.bottom + 4);
    });

    return r;
  }

  function syncHover(x, y) {
    const r = hitRect();
    const on = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    if (on === interactive) return;
    interactive = on;
    if (api) api.setInteractive(on);
  }

  window.addEventListener('mousemove', function (e) {
    if (dragging) return;
    syncHover(e.clientX, e.clientY);
  }, { passive: true });

  // 鼠标离开窗口：一定要把穿透打开，否则会继续挡住底下的窗口
  document.addEventListener('mouseleave', function () {
    if (dragging) return;
    if (interactive !== false) {
      interactive = false;
      if (api) api.setInteractive(false);
    }
  });

  /* ---------------- 打个招呼，确认它活着 ---------------- */
  setTimeout(function () {
    // 第一次启动才说话；之后交给 82-chat 的闲时调度，免得每次开都喊一句
    if (localStorage.getItem('qc.pet.greeted')) return;
    localStorage.setItem('qc.pet.greeted', '1');
    Q.mascot.say('我到桌面上了', 2600, false);
  }, 500);
})();
