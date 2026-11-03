/* ============================================================
 * 装扮面板
 * ------------------------------------------------------------
 * 扩展里那个衣橱是 400px 宽的独立窗口，桌宠窗口只有 349 CSS 宽，
 * 塞不进去。这里做一个同样数据源（WEAR_ITEMS / WEAR_CN）的紧凑版：
 * 三行 chip，点一下立刻穿上，改完写回 storage。
 * ============================================================ */
(function () {
  const Q = window.__QC;
  if (!Q || !Q.S || !Q.mascot) return;

  const ROWS = [
    { key: 'hat', label: '帽子' },
    { key: 'ears', label: '耳朵' },
    { key: 'neck', label: '颈部' }
  ];

  let panel = null;
  let bodyEl = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function current() {
    try { return Q.mascot.getWear() || {}; } catch (e) { return {}; }
  }

  function build() {
    if (panel) return;

    const st = document.createElement('style');
    st.textContent = `
      .qc-wd2 {
        position: absolute; left: 10px; top: 8px;
        width: 258px; height: 248px;
        display: none; flex-direction: column;
        background: #15171e; color: #e8eaef;
        border: 1px solid rgba(255,255,255,.09);
        border-radius: 12px;
        box-shadow: 0 16px 40px rgba(0,0,0,.55);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        font-size: 12px;
        overflow: hidden;
      }
      .qc-wd2.on { display: flex; }
      .qc-wd2-hd {
        display: flex; align-items: center; gap: 8px;
        padding: 7px 9px 6px; border-bottom: 1px solid rgba(255,255,255,.07);
        font-size: 11.5px; color: #9aa3b4; flex: 0 0 auto;
      }
      .qc-wd2-hd .grow { flex: 1 1 auto; }
      /* 实时预览：把机器人的 DOM 原样搬一份，缩到 72% */
      .qc-wd2-prev {
        position: relative !important; left: auto !important; top: auto !important;
        right: auto !important; bottom: auto !important;
        width: 50px; height: 52px; flex: 0 0 auto;
        transform: scale(.72); transform-origin: center;
        margin: -10px -6px;
        pointer-events: none;
      }
      .qc-wd2-prev * { animation: none !important; }
      .qc-wd2-hd button {
        border: none; background: transparent; color: #7b8394;
        font-size: 14px; line-height: 1; cursor: pointer; padding: 0 2px;
      }
      .qc-wd2-hd button:hover { color: #e8eaef; }
      .qc-wd2-body { flex: 1 1 auto; overflow-y: auto; padding: 8px 9px; }
      .qc-wd2-body::-webkit-scrollbar { width: 5px; }
      .qc-wd2-body::-webkit-scrollbar-thumb { background: rgba(255,255,255,.14); border-radius: 3px; }
      .qc-wd2-row { margin-bottom: 9px; }
      .qc-wd2-row:last-child { margin-bottom: 0; }
      .qc-wd2-lb { font-size: 10.5px; color: #6f7787; margin-bottom: 4px; }
      .qc-wd2-chips { display: flex; flex-wrap: wrap; gap: 5px; }
      .qc-wd2-chip {
        border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.04);
        color: #c3cad6; border-radius: 999px; padding: 2px 9px;
        font-size: 11px; line-height: 17px; cursor: pointer; font-family: inherit;
      }
      .qc-wd2-chip:hover { background: rgba(255,255,255,.1); color: #e8eaef; }
      .qc-wd2-chip.on { background: #3b7bff; border-color: #3b7bff; color: #fff; }
    `;
    Q.S.shadow.appendChild(st);

    panel = document.createElement('div');
    panel.className = 'qc-wd2';
    panel.innerHTML =
      '<div class="qc-wd2-hd"><span class="title">今日穿搭<span class="subtitle">点一下换装，自动保存</span></span><span class="grow"></span>' +
      '<span class="qc-bot qc-wd2-prev" data-state="idle"></span>' +
      '<button data-x="1" title="关闭">×</button></div>' +
      '<div class="qc-wd2-body"></div>';
    Q.S.shadow.appendChild(panel);

    bodyEl = panel.querySelector('.qc-wd2-body');

    panel.querySelector('[data-x]').addEventListener('click', function (e) {
      e.stopPropagation();
      close();
    });

    panel.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    panel.addEventListener('click', function (e) { e.stopPropagation(); });

    render();
  }

  function render() {
    const items = Q.mascot.WEAR_ITEMS || {};
    const names = Q.mascot.WEAR_CN || {};
    const cur = current();

    // 实时预览：把机器人的 DOM 原样搬一份进来，改哪件立刻能看到
    const prev = panel.querySelector('.qc-wd2-prev');
    if (prev) {
      if (!prev.dataset.ready) {
        prev.innerHTML = Q.mascot.BOT_INNER || '';
        prev.dataset.ready = '1';
      }
      prev.dataset.hat = cur.hat || 'none';
      prev.dataset.ears = cur.ears || 'none';
      prev.dataset.neck = cur.neck || 'none';
    }

    bodyEl.innerHTML = ROWS.map(function (row) {
      const list = items[row.key] || ['none'];
      const now = cur[row.key] || 'none';
      const chips = list.map(function (id) {
        const label = (names[row.key] && names[row.key][id]) || id;
        return '<button class="qc-wd2-chip' + (id === now ? ' on' : '') +
          '" data-k="' + esc(row.key) + '" data-v="' + esc(id) + '">' + esc(label) + '</button>';
      }).join('');
      return '<div class="qc-wd2-row"><div class="qc-wd2-lb">' + row.label + '</div>' +
        '<div class="qc-wd2-chips">' + chips + '</div></div>';
    }).join('');

    bodyEl.querySelectorAll('[data-k]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        const k = b.getAttribute('data-k');
        const v = b.getAttribute('data-v');
        const next = Object.assign({}, current());
        next[k] = v;
        Q.mascot.setWear(next);
        render();
        if (Q.mascot.hop) Q.mascot.hop();
      });
    });
  }

  function open() {
    build();
    if (Q.chatPanel && Q.chatPanel.isOpen && Q.chatPanel.isOpen()) Q.chatPanel.close();
    render();
    panel.classList.add('on');
    if (window.petAPI && window.petAPI.focusWindow) window.petAPI.focusWindow();
  }

  function close() {
    if (!panel) return;
    panel.classList.remove('on');
  }

  function isOpen() {
    return !!(panel && panel.classList.contains('on'));
  }

  Q.wardrobePanel = { open: open, close: close, isOpen: isOpen, el: function () { return panel; } };

  // 89-pomowin 打开番茄窗时会调用 Q.wardrobe.close()，接到这里
  Q.wardrobe = { close: close };

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isOpen()) close();
  });
})();
