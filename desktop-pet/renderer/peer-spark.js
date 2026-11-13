/* ============================================================
 * 火花系统 · 面板 UI（M4）
 * ------------------------------------------------------------
 * 独立脚本：好友行徽章、私聊头徽章、火花详情抽屉。
 * 不改 peer-panel.js 的渲染逻辑；好友行是它重画的，
 * 这里用 MutationObserver 在每次重画后补徽章。
 * ============================================================ */
(function () {
  'use strict';

  const api = window.petAPI;
  if (!api || typeof api.peerCommand !== 'function') return;

  const $ = (id) => document.getElementById(id);
  let last = null;
  let pairs = new Map();
  let selected = '';
  let timer = 0;
  let mini = null;
  let mask = null;
  let dmBadge = null;
  let badgeTimer = 0;
  let observer = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function css() {
    const st = document.createElement('style');
    st.textContent = `
      .spk-mini {
        display: flex; align-items: center; gap: 7px;
        margin: 2px 8px 7px; padding: 6px 8px; border-radius: 8px; cursor: pointer;
        border: 1px solid var(--qc-line, rgba(255,255,255,.10));
        background: color-mix(in srgb, var(--qc-accent, #c77955) 7%, transparent);
        -webkit-app-region: no-drag;
      }
      .spk-mini:hover { background: color-mix(in srgb, var(--qc-accent, #c77955) 13%, transparent); }
      .spk-mini .sf { font-size: 13px; line-height: 1; }
      .spk-mini .st { font-size: 11.5px; font-weight: 600; color: var(--qc-text, #dfe5ef); }
      .spk-mini .sn { margin-left: auto; font-size: 11px; color: var(--qc-sub, #8b95a7); font-variant-numeric: tabular-nums; }
      .spk-badge {
        flex: 0 0 auto; margin-left: auto; padding: 1px 5px; border-radius: 6px;
        font-size: 10px; font-weight: 600; color: #b5502f; cursor: pointer;
        background: color-mix(in srgb, #e8895f 16%, transparent);
        border: 1px solid color-mix(in srgb, #e8895f 32%, transparent);
        white-space: nowrap;
      }
      .spk-dm {
        display: inline-block; margin-top: 1px; padding: 0 5px; border-radius: 5px;
        font-size: 10px; font-weight: 600; color: #b5502f; cursor: pointer;
        background: color-mix(in srgb, #e8895f 16%, transparent);
      }
      .spk-mask { position: absolute; inset: 0; z-index: 63; display: flex; align-items: flex-end; justify-content: center; background: rgba(8,10,14,.46); backdrop-filter: blur(2px); }
      .spk-card {
        width: min(360px, calc(100% - 24px)); margin: 0 0 12px; max-height: calc(100% - 20px);
        display: flex; flex-direction: column; overflow: hidden;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12)); border-radius: 14px;
        background: var(--qc-bg-2, #1b202b); color: var(--qc-text, #e8ecf4);
        box-shadow: 0 16px 40px rgba(0,0,0,.42);
      }
      .spk-hd { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--qc-line, rgba(255,255,255,.08)); }
      .spk-hd b { flex: 1 1 auto; font-size: 14px; }
      .spk-x { width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--qc-sub, #8b95a7); font-size: 17px; cursor: pointer; }
      .spk-x:hover { background: var(--qc-soft, rgba(255,255,255,.06)); }
      .spk-bd { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 10px 12px 12px; }
      .spk-empty { padding: 14px 6px; font-size: 12px; color: var(--qc-sub, #8b95a7); line-height: 1.6; }
      .spk-tasks { margin: 2px 0 10px; padding: 8px 9px; border-radius: 9px; background: var(--qc-soft, rgba(255,255,255,.04)); }
      .spk-tasks h5 { margin: 0 0 5px; font-size: 10.5px; color: var(--qc-sub, #8b95a7); font-weight: 600; }
      .spk-task { display: flex; align-items: center; gap: 6px; padding: 3px 0; font-size: 11px; }
      .spk-task .tn { flex: 1 1 auto; color: var(--qc-text, #dfe5ef); }
      .spk-task .tp { font-size: 10px; color: var(--qc-sub, #8b95a7); font-variant-numeric: tabular-nums; }
      .spk-task .tr { font-size: 10px; color: #b5502f; }
      .spk-task.ok .tn { color: #5f8a55; }
      .spk-task.ok .tp { color: #5f8a55; }
      .spk-list { display: flex; flex-direction: column; gap: 6px; }
      .spk-row {
        display: flex; align-items: center; gap: 8px; padding: 8px 9px; border-radius: 9px; cursor: pointer;
        border: 1px solid transparent; background: var(--qc-soft, rgba(255,255,255,.04));
      }
      .spk-row.on { border-color: color-mix(in srgb, var(--qc-accent, #c77955) 42%, transparent); background: color-mix(in srgb, var(--qc-accent, #c77955) 10%, transparent); }
      .spk-row .sname { flex: 1 1 auto; min-width: 0; font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .spk-row .sstreak { font-size: 11px; color: #b5502f; font-weight: 600; }
      .spk-row .sval { font-size: 10.5px; color: var(--qc-sub, #8b95a7); }
      .spk-detail { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--qc-line, rgba(255,255,255,.08)); }
      .spk-big { text-align: center; font-size: 30px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2; }
      .spk-cap { text-align: center; font-size: 11.5px; color: var(--qc-sub, #8b95a7); margin: 2px 0 8px; }
      .spk-meta { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin-bottom: 10px; }
      .spk-pill { font-size: 10.5px; padding: 2px 7px; border-radius: 999px; background: var(--qc-soft, rgba(255,255,255,.06)); color: var(--qc-sub, #8b95a7); }
      /* minmax(0,1fr)：格子里的数字不能把 7 列撑宽，否则窄窗会横向溢出 */
      .spk-cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; margin: 8px 0 10px; }
      .spk-cell {
        aspect-ratio: 1; min-width: 0; overflow: hidden; border-radius: 4px; display: grid; place-items: center;
        font-size: 8.5px; color: var(--qc-sub, #7d8798); background: var(--qc-soft, rgba(255,255,255,.04));
      }
      .spk-cell.active { background: color-mix(in srgb, #e8895f 58%, transparent); color: #fff; }
      .spk-cell.protected { background: repeating-linear-gradient(135deg, color-mix(in srgb, #e8895f 32%, transparent) 0 3px, transparent 3px 6px); color: #b5502f; }
      .spk-cell.frozen { border: 1px dashed color-mix(in srgb, #7aa8c9 55%, transparent); background: transparent; }
      .spk-row2 { display: flex; gap: 6px; margin-top: 8px; }
      .spk-btn {
        flex: 1 1 auto; height: 32px; border-radius: 8px; border: 1px solid var(--qc-line, rgba(255,255,255,.12));
        background: transparent; color: var(--qc-text, #e8ecf4); font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer;
      }
      .spk-btn.primary { border-color: transparent; background: var(--qc-accent, #c77955); color: #fff; }
      .spk-btn:disabled { opacity: .5; cursor: default; }
      .spk-ft { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 9px 14px; border-top: 1px solid var(--qc-line, rgba(255,255,255,.08)); font-size: 11px; color: var(--qc-sub, #8b95a7); }
      .spk-sw { margin-left: auto; width: 34px; height: 19px; border-radius: 12px; border: 0; position: relative; cursor: pointer; background: color-mix(in srgb, var(--qc-text, #2f3542) 30%, transparent) !important; }
      .spk-sw::after { content: ''; position: absolute; top: 2px; left: 2px; width: 15px; height: 15px; border-radius: 50%; background: #fff !important; box-shadow: 0 1px 3px rgba(0,0,0,.25); }
      .spk-sw.on { background: var(--qc-accent, #c77955) !important; }
      .spk-sw.on::after { left: 17px; }
      .spk-tip { margin-top: 8px; font-size: 10px; color: var(--qc-sub, #7d8798); line-height: 1.5; text-align: center; }
      @media (max-width: 620px) {
        .spk-cal { gap: 2px; }
        .spk-cell { font-size: 7px; border-radius: 3px; }
      }
    `;
    document.head.appendChild(st);
  }

  function build() {
    const side = $('sideFriends');
    const tab = $('tab-chat');
    if (!side || !tab) return false;

    mini = document.createElement('div');
    mini.className = 'spk-mini';
    mini.id = 'sparkMini';
    mini.hidden = true;
    mini.setAttribute('role', 'button');
    mini.tabIndex = 0;
    mini.innerHTML = '<span class="sf">🔥</span><span class="st">火花</span><span class="sn" id="sparkMiniN"></span>';
    side.insertAdjacentElement('afterend', mini);
    mini.addEventListener('click', () => openSheet(''));
    mini.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSheet(''); }
    });

    mask = document.createElement('div');
    mask.className = 'spk-mask';
    mask.id = 'sparkMask';
    mask.hidden = true;
    mask.innerHTML = '<div class="spk-card" role="dialog" aria-modal="true" aria-label="火花">' +
      '<div class="spk-hd"><b>火花</b><button class="spk-x" id="sparkClose" type="button" aria-label="关闭">×</button></div>' +
      '<div class="spk-bd"><div id="sparkTasks"></div><div id="sparkList"></div><div id="sparkDetail"></div></div>' +
      '<div class="spk-ft"><span>每天 21:00 提醒续火花</span><button class="spk-sw" id="sparkRemind" type="button" role="switch" aria-checked="true"></button></div>' +
      '</div>';
    tab.appendChild(mask);
    $('sparkClose').addEventListener('click', closeSheet);
    mask.addEventListener('click', (e) => { if (e.target === mask) closeSheet(); });
    $('sparkRemind').addEventListener('click', toggleRemind);

    observer = new MutationObserver(() => {
      clearTimeout(badgeTimer);
      badgeTimer = setTimeout(paintBadges, 0);
    });
    observer.observe(side, { childList: true, subtree: true });

    return true;
  }

  function openSheet(fp) {
    if (!mask) return;
    selected = String(fp || selected || '');
    mask.hidden = false;
    renderSheet();
    if (selected) loadDetail(selected);
  }

  function closeSheet() {
    if (mask) mask.hidden = true;
  }

  function pair(fp) { return pairs.get(String(fp || '')) || null; }

  function badgeText(p) {
    if (!p || p.streak < 3) return '';
    return '🔥' + p.streak;
  }

  /* peer-panel 每 900ms 重画好友行；这里只补缺失的徽章，不重写整行。 */
  function paintBadges() {
    const list = $('sideFriends');
    if (!list) return;
    const rows = list.querySelectorAll('.fmini[data-dm-fp]');
    for (const row of rows) {
      const fp = row.dataset.dmFp;
      const p = pair(fp);
      let b = row.querySelector('.spk-badge');
      const txt = badgeText(p);
      if (!txt) {
        if (b) b.remove();
        continue;
      }
      if (!b) {
        b = document.createElement('span');
        b.className = 'spk-badge';
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          openSheet(fp);
        });
        row.appendChild(b);
      }
      if (b.textContent !== txt) {
        b.textContent = txt;
        b.title = '连续 ' + p.streak + ' 天 · 火花值 ' + p.value;
      }
    }
    paintDmBadge();
  }

  function paintDmBadge() {
    const name = $('dmName');
    if (!name) return;
    const fp = name.dataset.fp || '';
    const p = pair(fp);
    const txt = badgeText(p);
    if (!txt) {
      if (dmBadge) { dmBadge.remove(); dmBadge = null; }
      return;
    }
    if (!dmBadge) {
      dmBadge = document.createElement('span');
      dmBadge.className = 'spk-dm';
      dmBadge.addEventListener('click', (e) => { e.stopPropagation(); openSheet(fp); });
      name.insertAdjacentElement('afterend', dmBadge);
    }
    if (dmBadge.textContent !== txt) {
      dmBadge.textContent = txt;
      dmBadge.title = '连续 ' + p.streak + ' 天';
    }
  }

  function renderMini() {
    if (!mini) return;
    const list = [...pairs.values()];
    if (!list.length) {
      mini.hidden = true;
      return;
    }
    mini.hidden = false;
    const confirmed = list.filter((p) => p.today).length;
    $('sparkMiniN').textContent = list.length + ' 位 · 已续 ' + confirmed;
  }

  function renderSheet() {
    if (!mask || mask.hidden) return;
    const list = $('sparkList');
    const detail = $('sparkDetail');
    if (!list || !detail) return;
    renderTasks();
    const all = [...pairs.values()];
    if (!all.length) {
      list.innerHTML = '<div class="spk-empty">还没有可以养火花的好友。<br>加好友之后，每天发一条消息、一起专注或玩一局，就会开始记。</div>';
      detail.innerHTML = '';
      return;
    }
    if (!selected || !pair(selected)) selected = all[0].fp;
    list.innerHTML = '<div class="spk-list">' + all.map((p) => (
      '<div class="spk-row' + (p.fp === selected ? ' on' : '') + '" data-spk-fp="' + esc(p.fp) + '" role="button" tabindex="0">' +
      '<span class="sname">' + esc(p.display || p.nick) + '</span>' +
      '<span class="sstreak">' + (p.streak ? '🔥' + p.streak : '还没开始') + '</span>' +
      '<span class="sval">Lv' + p.level + '</span></div>'
    )).join('') + '</div>';
    /* 详情单独放 #sparkDetail：和列表塞进同一个 innerHTML 会画两遍。 */
    detail.innerHTML = renderDetail(pair(selected));

    const remind = $('sparkRemind');
    if (remind) {
      const on = !last || last.remind !== false;
      remind.classList.toggle('on', on);
      remind.setAttribute('aria-checked', on ? 'true' : 'false');
    }
  }

  function renderDetail(p) {
    if (!p) return '';
    const status = p.frozen ? '冻结中' : (p.today ? '今天已续' : (p.streak ? '今天还没续' : '还没开始'));
    const cells = (p.calendar || []).map((c) => {
      const d = Number(c.day.slice(8, 10));
      return '<div class="spk-cell ' + c.state + '" title="' + esc(c.day) + ' · ' + stateName(c.state) + '">' + d + '</div>';
    }).join('');
    return '<div class="spk-detail" data-spk-detail="' + esc(p.fp) + '">' +
      '<div class="spk-big">🔥 ' + p.streak + '</div>' +
      '<div class="spk-cap">' + esc(status) + (p.pending && !p.frozen ? ' · 待续' : '') + '</div>' +
      '<div class="spk-meta">' +
      '<span class="spk-pill">火花值 ' + p.value + ' · Lv' + p.level + ' ' + esc(p.levelName) + '</span>' +
      '<span class="spk-pill">最长 ' + p.best + ' 天</span>' +
      '<span class="spk-pill">保护卡 ' + p.cards + '</span>' +
      '<span class="spk-pill">已确认 ' + (p.confirmedDays != null ? p.confirmedDays : p.dayCount) + ' 天</span>' +
      '</div>' +
      '<div class="spk-cal">' + (cells || '<div class="spk-empty">还没有记录</div>') + '</div>' +
      '<div class="spk-row2">' +
      (p.frozen
        ? '<button class="spk-btn" data-spk-act="unfreeze" type="button">解冻</button>'
        : '<button class="spk-btn" data-spk-act="freeze" type="button">冻结 7 天</button>') +
      '<button class="spk-btn" data-spk-act="sync" type="button">同步</button>' +
      '</div>' +
      '<div class="spk-tip">每天北京时间 08:00 换日；火花天数取双方都记过的日子的交集。</div>' +
      '</div>';
  }

  function tasksHtml(t) {
    if (!t) return '';
    const row = (x) => '<div class="spk-task' + (x.done ? ' ok' : '') + '">' +
      '<span class="tn">' + esc(x.label) + '</span>' +
      '<span class="tp">' + Math.min(x.progress, x.target) + '/' + x.target + (x.claimed ? ' · 已完成' : '') + '</span>' +
      '<span class="tr">+' + x.reward + (x.card ? ' +卡' : '') + '</span></div>';
    return '<div class="spk-tasks"><h5>今日任务</h5>' + (t.daily || []).map(row).join('') +
      '<h5 style="margin-top:7px">本周任务</h5>' + (t.weekly || []).map(row).join('') + '</div>';
  }

  function renderTasks() {
    const el = $('sparkTasks');
    if (!el) return;
    el.innerHTML = tasksHtml(last && last.tasks);
  }

  function stateName(s) {
    return { active: '已续', protected: '保护卡补签', frozen: '冻结中', empty: '未互动' }[s] || '';
  }

  async function loadDetail(fp) {
    let r;
    try { r = await api.peerCommand('spark-detail', { fp: fp }); } catch (e) { return; }
    if (!r || !r.ok || !mask || mask.hidden) return;
    const p = pair(r.fp);
    if (p) {
      p.calendar = r.calendar || [];
      p.countsToday = r.countsToday || {};
      p.confirmedDays = r.confirmedDays;
      if (r.summary) Object.assign(p, r.summary);
    }
    const detail = $('sparkDetail');
    if (detail) detail.innerHTML = renderDetail(p);
  }

  async function toggleRemind() {
    const on = !($('sparkRemind') || {}).classList.contains('on');
    try { await api.peerCommand('spark-remind', { on: on }); } catch (e) {}
    if (last) last.remind = on;
    renderSheet();
  }

  document.addEventListener('click', (e) => {
    const row = e.target.closest('[data-spk-fp]');
    if (row) {
      selected = row.dataset.spkFp;
      renderSheet();
      loadDetail(selected);
      return;
    }
    const act = e.target.closest('[data-spk-act]');
    if (act) {
      const fp = selected;
      const a = act.dataset.spkAct;
      const p = pair(fp);
      const run = a === 'freeze'
        ? api.peerCommand('spark-freeze', { fp: fp, days: 7 })
        : (a === 'unfreeze'
          ? api.peerCommand('spark-unfreeze', { fp: fp })
          : api.peerCommand('spark-sync', { fp: fp }));
      Promise.resolve(run).then((r) => {
        if (r && r.ok && p) {
          if (a === 'freeze') p.frozen = true;
          if (a === 'unfreeze') p.frozen = false;
        }
        poll();
        loadDetail(fp);
      }).catch(() => {});
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mask && !mask.hidden) closeSheet();
  });

  async function poll() {
    let r;
    try { r = await api.peerCommand('spark-status'); } catch (e) { return; }
    if (!r || !r.ok) return;
    last = r;
    pairs = new Map((r.pairs || []).map((p) => {
      const old = pairs.get(p.fp);
      return [p.fp, Object.assign({ calendar: (old && old.calendar) || [] }, p)];
    }));
    renderMini();
    paintBadges();
    paintDmBadge();
    renderSheet();
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!document.hidden) await poll();
      schedule(mask && !mask.hidden ? 2500 : 6000);
    }, ms);
  }

  function start() {
    if (!build()) return;
    css();
    poll();
    schedule(1200);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
