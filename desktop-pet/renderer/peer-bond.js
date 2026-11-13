/* ============================================================
 * 亲密关系 · 面板 UI（M5）
 * ------------------------------------------------------------
 * 独立脚本：侧栏入口、好友行类型标、私聊头称呼、关系卡与邀请。
 * 不改 peer-panel.js 的渲染逻辑；好友行由它每 900ms 重画，
 * 这里用 MutationObserver 在重画后补标记。
 *
 * 关系默认私密：这个文件不会把关系写进房间、群聊或名片。
 * ============================================================ */
(function () {
  'use strict';

  const api = window.petAPI;
  if (!api || typeof api.peerCommand !== 'function') return;

  const $ = (id) => document.getElementById(id);
  const TYPES = ['cp', 'best', 'bro', 'family'];
  const TYPE_NAME = { cp: '情侣', best: '闺蜜 / 死党', bro: '兄弟 / 搭子', family: '家人' };
  const TYPE_COLOR = { cp: '#d96a8b', best: '#9a7bd1', bro: '#6b93c9', family: '#c79a55' };
  const TYPE_ICON = { cp: '💞', best: '🌿', bro: '🤝', family: '🏠' };

  let last = null;
  let bonds = new Map();
  let incoming = [];
  let outgoing = [];
  let limits = {};
  let friends = [];
  let sparkMap = new Map();
  let selected = '';
  let inviteType = 'cp';
  let inviteFp = '';
  let mask = null;
  let mini = null;
  let observer = null;
  let badgeTimer = 0;
  let timer = 0;
  let busy = false;
  let toastEl = null;
  let toastTimer = 0;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function firstGrapheme(s) {
    const str = String(s || '');
    if (!str) return '';
    try {
      if (Intl && Intl.Segmenter) {
        const it = new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(str);
        const first = it[Symbol.iterator]().next();
        return first && first.value ? first.value.segment : str.slice(0, 1);
      }
    } catch (e) {}
    return Array.from(str)[0] || '';
  }

  function num(n) {
    return Number(n || 0).toLocaleString('zh-CN');
  }

  function call(action, arg) {
    return api.peerCommand(action, arg).catch(() => ({ ok: false, reason: '网络忙，稍后再试' }));
  }

  function toast(text, bad) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'bnd-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = String(text || '');
    toastEl.classList.toggle('bad', !!bad);
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2600);
  }

  /* ---------------- 样式 ---------------- */

  function css() {
    const st = document.createElement('style');
    st.textContent = `
      .bnd-mini {
        display: flex; align-items: center; gap: 7px;
        margin: 2px 8px 7px; padding: 6px 8px; border-radius: 8px; cursor: pointer;
        border: 1px solid var(--qc-line, rgba(255,255,255,.10));
        background: color-mix(in srgb, #d96a8b 7%, transparent);
        -webkit-app-region: no-drag;
      }
      .bnd-mini:hover { background: color-mix(in srgb, #d96a8b 14%, transparent); }
      .bnd-mini .bi { font-size: 13px; line-height: 1; }
      .bnd-mini .bt { font-size: 11.5px; font-weight: 600; color: var(--qc-text, #dfe5ef); }
      .bnd-mini .bn { margin-left: auto; font-size: 10.5px; color: var(--qc-sub, #8b95a7); white-space: nowrap; }
      .fmini.bnd-pair { box-shadow: inset 0 0 0 1px color-mix(in srgb, #d96a8b 55%, transparent); }
      .bnd-dm {
        display: inline-block; margin-left: 5px; padding: 0 5px; border-radius: 5px;
        font-size: 10px; font-weight: 600; color: #b5506f; vertical-align: 1px;
        background: color-mix(in srgb, #d96a8b 15%, transparent);
      }
      .bnd-mask { position: absolute; inset: 0; z-index: 64; display: flex; align-items: flex-end; justify-content: center; background: rgba(8,10,14,.46); backdrop-filter: blur(2px); }
      .bnd-card {
        width: min(380px, calc(100% - 22px)); margin: 0 0 12px; max-height: calc(100% - 18px);
        display: flex; flex-direction: column; overflow: hidden;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12)); border-radius: 15px;
        background: var(--qc-bg-2, #1b202b); color: var(--qc-text, #e8ecf4);
        box-shadow: 0 18px 44px rgba(0,0,0,.46);
      }
      .bnd-hd { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--qc-line, rgba(255,255,255,.08)); }
      .bnd-hd b { font-size: 14px; }
      .bnd-hd .sub { flex: 1 1 auto; font-size: 10.5px; color: var(--qc-sub, #8b95a7); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bnd-x { width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--qc-sub, #8b95a7); font-size: 17px; cursor: pointer; }
      .bnd-x:hover { background: var(--qc-soft, rgba(255,255,255,.06)); }
      .bnd-bd { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 10px 12px 12px; }
      .bnd-sec { margin: 4px 0 12px; }
      .bnd-sec > h4 { margin: 0 0 7px; font-size: 11px; font-weight: 600; color: var(--qc-sub, #8b95a7); letter-spacing: .04em; }
      .bnd-empty { padding: 12px 6px; font-size: 12px; color: var(--qc-sub, #8b95a7); line-height: 1.7; }
      .bnd-offer {
        padding: 10px; border-radius: 11px; margin-bottom: 8px;
        border: 1px solid color-mix(in srgb, #d96a8b 34%, transparent);
        background: color-mix(in srgb, #d96a8b 8%, transparent);
      }
      .bnd-offer-top { display: flex; align-items: center; gap: 8px; }
      .bnd-duo { display: flex; flex: 0 0 auto; }
      .bnd-duo .bnd-ava + .bnd-ava { margin-left: -9px; }
      .bnd-duo .bnd-ava { box-shadow: 0 0 0 2px var(--qc-bg-2, #1b202b); }
      .bnd-offer-main { flex: 1 1 auto; min-width: 0; }
      .bnd-offer-main b { display: block; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bnd-offer-main span { display: block; margin-top: 2px; font-size: 11px; color: var(--qc-sub, #8b95a7); }
      .bnd-offer-note { margin: 8px 0 8px; font-size: 10.5px; line-height: 1.55; color: var(--qc-sub, #7d8798); }
      .bnd-row2 { display: flex; gap: 6px; }
      .bnd-btn {
        flex: 1 1 auto; height: 31px; border-radius: 8px; border: 1px solid var(--qc-line, rgba(255,255,255,.12));
        background: transparent; color: var(--qc-text, #e8ecf4); font: inherit; font-size: 11.5px;
        font-weight: 600; cursor: pointer;
      }
      .bnd-btn.primary { border-color: transparent; background: #c05b7c; color: #fff; }
      .bnd-btn:disabled { opacity: .45; cursor: default; }
      .bnd-list { display: flex; flex-direction: column; gap: 6px; }
      .bnd-row {
        display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 9px; cursor: pointer;
        border: 1px solid transparent; background: var(--qc-soft, rgba(255,255,255,.04));
      }
      .bnd-row.on { border-color: color-mix(in srgb, #d96a8b 44%, transparent); background: color-mix(in srgb, #d96a8b 9%, transparent); }
      .bnd-row .nm { flex: 1 1 auto; min-width: 0; font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bnd-row .tp { font-size: 10px; color: #b5506f; background: color-mix(in srgb, #d96a8b 14%, transparent); border-radius: 5px; padding: 1px 5px; }
      .bnd-row .dy { font-size: 10.5px; color: var(--qc-sub, #8b95a7); font-variant-numeric: tabular-nums; }
      .bnd-ava {
        flex: 0 0 28px; width: 28px; height: 28px; border-radius: 50%; overflow: hidden;
        display: grid; place-items: center; background: var(--qc-soft, rgba(255,255,255,.07));
        font-size: 11px; font-weight: 600;
      }
      .bnd-ava.big { flex-basis: 46px; width: 46px; height: 46px; font-size: 16px; }
      .bnd-ava img { width: 100%; height: 100%; object-fit: cover; }
      .bnd-ava .dot { display: none; }
      .bnd-detail { margin-top: 9px; padding-top: 11px; border-top: 1px solid var(--qc-line, rgba(255,255,255,.08)); }
      .bnd-frame {
        border-radius: 13px; padding: 11px; text-align: center;
        border: 2px solid var(--bnd-c, #d96a8b);
        background: linear-gradient(180deg, color-mix(in srgb, var(--bnd-c, #d96a8b) 12%, transparent), transparent);
      }
      .bnd-frame .pair { display: flex; align-items: center; justify-content: center; gap: 12px; }
      .bnd-frame .hrt { font-size: 15px; color: var(--bnd-c, #d96a8b); }
      .bnd-frame .fl { margin-top: 7px; font-size: 10px; color: var(--qc-sub, #8b95a7); letter-spacing: .03em; }
      .bnd-title { text-align: center; margin: 9px 0 1px; font-size: 13.5px; font-weight: 600; }
      .bnd-since { text-align: center; font-size: 11px; color: var(--qc-sub, #8b95a7); }
      /* minmax(0,1fr)：窄窗里数字不能把 4 列顶出卡片 */
      .bnd-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; margin: 10px 0 7px; }
      .bnd-stats > div { min-width: 0; overflow: hidden; padding: 6px 2px; border-radius: 8px; text-align: center; background: var(--qc-soft, rgba(255,255,255,.04)); }
      .bnd-stats b { display: block; font-size: 13px; font-variant-numeric: tabular-nums; }
      .bnd-stats span { display: block; margin-top: 1px; font-size: 9px; color: var(--qc-sub, #7d8798); }
      .bnd-lv { text-align: center; font-size: 10.5px; color: var(--qc-sub, #8b95a7); margin-bottom: 9px; }
      .bnd-field { display: flex; align-items: center; gap: 7px; margin: 7px 0; }
      .bnd-field label { flex: 0 0 92px; font-size: 11px; color: var(--qc-sub, #8b95a7); }
      .bnd-field input {
        flex: 1 1 auto; min-width: 0; height: 29px; padding: 0 8px; border-radius: 7px;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12));
        background: var(--qc-bg, #161a22); color: var(--qc-text, #e8ecf4); font: inherit; font-size: 11.5px;
      }
      .bnd-field .bnd-btn { flex: 0 0 44px; height: 29px; }
      .bnd-sw {
        margin-left: auto; width: 34px; height: 19px; border-radius: 12px; border: 0; position: relative; cursor: pointer;
        background: color-mix(in srgb, var(--qc-text, #2f3542) 30%, transparent) !important;
      }
      .bnd-sw::after { content: ''; position: absolute; top: 2px; left: 2px; width: 15px; height: 15px; border-radius: 50%; background: #fff !important; box-shadow: 0 1px 3px rgba(0,0,0,.25); }
      .bnd-sw.on { background: #c05b7c !important; }
      .bnd-sw.on::after { left: 17px; }
      .bnd-tip { margin: 4px 0 10px; font-size: 10px; line-height: 1.5; color: var(--qc-sub, #7d8798); }
      @media (max-width: 620px) {
        .bnd-stats { gap: 3px; }
        .bnd-stats b { font-size: 11px; }
        .bnd-stats span { font-size: 8px; }
        .bnd-bd { padding: 8px 8px 10px; }
        .bnd-card { width: calc(100% - 12px); }
        /* 窄窗里 92px 的标签会把输入框挤到 0：标签、输入、保存各占一行 */
        .bnd-field { flex-wrap: wrap; }
        .bnd-field label { flex: 1 1 100%; }
        .bnd-field input { flex: 1 1 100%; }
        .bnd-field .bnd-btn { flex: 1 1 100%; margin-top: 2px; }
      }
      .bnd-end {
        display: block; width: 100%; margin-top: 4px; padding: 7px 0;
        border: 0 !important; background: transparent !important; color: var(--qc-sub, #8b95a7) !important;
        font: inherit; font-size: 10.5px; text-decoration: underline; cursor: pointer; box-shadow: none !important;
      }
      .bnd-end:hover { color: #c05b7c; }
      .bnd-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }
      .bnd-chip {
        padding: 5px 8px; border-radius: 8px; cursor: pointer; font: inherit; font-size: 10.5px;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12)); background: transparent; color: var(--qc-text, #e8ecf4);
      }
      .bnd-chip.on { border-color: #c05b7c; background: color-mix(in srgb, #d96a8b 14%, transparent); color: #b5506f; font-weight: 600; }
      .bnd-chip:disabled { opacity: .38; cursor: default; }
      .bnd-invite select {
        width: 100%; height: 30px; margin-bottom: 7px; padding: 0 7px; border-radius: 7px;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12));
        background: var(--qc-bg, #161a22); color: var(--qc-text, #e8ecf4); font: inherit; font-size: 11.5px;
      }
      .bnd-ft { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 9px 14px; border-top: 1px solid var(--qc-line, rgba(255,255,255,.08)); font-size: 11px; color: var(--qc-sub, #8b95a7); }
      .bnd-toast {
        position: fixed; left: 50%; bottom: 22px; transform: translate(-50%, 10px); z-index: 90;
        max-width: 76vw; padding: 7px 12px; border-radius: 9px; opacity: 0; pointer-events: none;
        background: rgba(24,28,36,.94); color: #f2f5fa; font-size: 11.5px; line-height: 1.45;
        box-shadow: 0 8px 22px rgba(0,0,0,.35); transition: opacity .16s ease, transform .16s ease;
      }
      .bnd-toast.on { opacity: 1; transform: translate(-50%, 0); }
      .bnd-toast.bad { background: rgba(120,42,56,.96); }
    `;
    document.head.appendChild(st);
  }

  /* ---------------- 骨架 ---------------- */

  function build() {
    const side = $('sideFriends');
    const tab = $('tab-chat');
    if (!side || !tab) return false;

    mini = document.createElement('div');
    mini.className = 'bnd-mini';
    mini.id = 'bondMini';
    mini.setAttribute('role', 'button');
    mini.tabIndex = 0;
    mini.innerHTML = '<span class="bi">💞</span><span class="bt">亲密关系</span><span class="bn" id="bondMiniN"></span>';
    const anchor = $('sparkMini') || side;
    anchor.insertAdjacentElement('afterend', mini);
    mini.addEventListener('click', () => openSheet());
    mini.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSheet(); }
    });

    mask = document.createElement('div');
    mask.className = 'bnd-mask';
    mask.id = 'bondMask';
    mask.hidden = true;
    mask.innerHTML = '<div class="bnd-card" role="dialog" aria-modal="true" aria-label="亲密关系">' +
      '<div class="bnd-hd"><b>亲密关系</b><span class="sub" id="bondSub">只有你们两个人看得到</span>' +
      '<button class="bnd-x" id="bondClose" type="button" aria-label="关闭">×</button></div>' +
      '<div class="bnd-bd" id="bondBody"></div>' +
      '<div class="bnd-ft"><span>纪念日前 3 天提醒</span><button class="bnd-sw" id="bondRemind" type="button" role="switch" aria-checked="true"></button></div>' +
      '</div>';
    tab.appendChild(mask);
    $('bondClose').addEventListener('click', closeSheet);
    mask.addEventListener('click', (e) => { if (e.target === mask) closeSheet(); });
    $('bondRemind').addEventListener('click', toggleRemind);

    $('bondBody').addEventListener('click', onBodyClick);
    $('bondBody').addEventListener('change', onBodyChange);
    $('bondBody').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeSheet();
      if (e.key === 'Enter' && (e.target.id === 'bndNick' || e.target.id === 'bndDay' || e.target.id === 'bndInviteNick')) {
        e.preventDefault();
        if (e.target.id === 'bndNick') saveNick();
        else if (e.target.id === 'bndDay') saveDay();
        else sendOffer();
      }
    });

    observer = new MutationObserver(() => {
      clearTimeout(badgeTimer);
      badgeTimer = setTimeout(paintBadges, 0);
    });
    observer.observe(side, { childList: true, subtree: true });

    return true;
  }

  function openSheet() {
    if (!mask) return;
    mask.hidden = false;
    renderSheet();
  }

  function closeSheet() {
    if (mask) mask.hidden = true;
  }

  /* ---------------- 数据 ---------------- */

  async function poll() {
    const [r, sr, fr] = await Promise.all([
      call('bond-status'), call('spark-status'), call('friends-status')
    ]);
    if (r && r.ok) {
      last = r;
      bonds = new Map((r.bonds || []).map((b) => [b.bondId, b]));
      incoming = r.incoming || [];
      outgoing = r.outgoing || [];
      limits = r.limits || {};
      if (selected && !bonds.has(selected)) selected = '';
      if (!selected && bonds.size) selected = [...bonds.keys()][0];
    }
    if (sr && sr.ok) sparkMap = new Map((sr.pairs || []).map((p) => [p.fp, p]));
    if (fr && Array.isArray(fr.friends)) friends = fr.friends.filter((f) => f.state === 'accepted');
    renderMini();
    paintBadges();
    if (mask && !mask.hidden) renderSheet();
  }

  function pair(bondId) { return bonds.get(String(bondId || '')) || null; }

  function sparkOf(fp) {
    const s = sparkMap.get(fp);
    if (!s) return { streak: 0, today: false, value: 0 };
    return s;
  }

  function renderMini() {
    if (!mini) return;
    const total = bonds.size;
    const inc = incoming.length;
    mini.hidden = !(total || inc || friends.length);
    if (mini.hidden) return;
    let txt = '';
    if (inc) txt = inc + ' 个邀请';
    else if (total) txt = total + ' 段关系';
    else txt = '可以绑定';
    $('bondMiniN').textContent = txt;
  }

  function pickAvaInner(fp) {
    const row = document.querySelector('.fmini[data-dm-fp="' + String(fp).replace(/["\\]/g, '') + '"] .mava');
    if (row && row.innerHTML) return row.innerHTML.replace(/<span class="dot[^>]*><\/span>/g, '');
    return '';
  }

  function avaHtml(fp, nick, cls) {
    let inner = pickAvaInner(fp);
    if (!inner) {
      const self = $('railAva');
      inner = self && self.innerHTML ? self.innerHTML : '<b>' + esc(firstGrapheme(nick) || '友') + '</b>';
    }
    return '<span class="bnd-ava ' + (cls || '') + '">' + inner + '</span>';
  }

  /* ---------------- 徽章 ---------------- */

  function byFp(fp) {
    for (const b of bonds.values()) if (b.fp === fp) return b;
    return null;
  }

  function paintBadges() {
    const list = $('sideFriends');
    if (!list) return;
    const rows = list.querySelectorAll('.fmini[data-dm-fp]');
    for (const row of rows) {
      const b = byFp(row.dataset.dmFp);
      row.classList.toggle('bnd-pair', !!(b && b.sameOutfit));
    }
    paintDmBadge();
  }

  function paintDmBadge() {
    const name = $('dmName');
    if (!name) return;
    const fp = name.dataset.fp || '';
    const b = byFp(fp);
    let el = name.parentElement ? name.parentElement.querySelector('.bnd-dm') : null;
    if (!b) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('span');
      el.className = 'bnd-dm';
      name.insertAdjacentElement('afterend', el);
    }
    const txt = (b.nickname || TYPE_NAME[b.type] || '关系');
    if (el.textContent !== txt) {
      el.textContent = txt;
      el.title = '在一起 ' + b.days + ' 天 · ' + (b.typeLabel || '关系');
    }
  }

  /* ---------------- 面板 ---------------- */

  function section(title, inner) {
    return '<div class="bnd-sec"><h4>' + esc(title) + '</h4>' + inner + '</div>';
  }

  function offerHtml(b) {
    return '<div class="bnd-offer" data-bid="' + esc(b.bondId) + '">' +
      '<div class="bnd-offer-top">' +
      '<span class="bnd-duo"><span class="bnd-ava">' + (($('railAva') && $('railAva').innerHTML) || '我') + '</span>' +
      avaHtml(b.fp, b.display) + '</span>' +
      '<div class="bnd-offer-main"><b>' + esc(b.display) + '</b>' +
      '<span>想和你成为「' + esc(TYPE_NAME[b.type] || '关系') + '」</span></div></div>' +
      '<div class="bnd-offer-note">' + esc(b.typeNote || '') + ' · 只有你们两个人看得到</div>' +
      '<div class="bnd-row2"><button class="bnd-btn primary" data-bnd="accept" data-bid="' + esc(b.bondId) + '" type="button">同意</button>' +
      '<button class="bnd-btn" data-bnd="decline" data-bid="' + esc(b.bondId) + '" type="button">暂不接受</button></div></div>';
  }

  function listHtml() {
    const all = [...bonds.values()];
    return '<div class="bnd-list">' + all.map((b) => (
      '<div class="bnd-row' + (b.bondId === selected ? ' on' : '') + '" data-bnd="select" data-bid="' + esc(b.bondId) + '" role="button" tabindex="0">' +
      avaHtml(b.fp, b.display) +
      '<span class="nm">' + esc(b.nickname || b.display) + '</span>' +
      '<span class="tp">' + esc(TYPE_NAME[b.type] || '关系') + '</span>' +
      '<span class="dy">' + b.days + ' 天</span></div>'
    )).join('') + '</div>';
  }

  function detailHtml(b) {
    if (!b) return '';
    const c = TYPE_COLOR[b.type] || '#d96a8b';
    const sp = sparkOf(b.fp);
    const ann = b.anniversary || {};
    const annTxt = ann.isToday ? '今天' : (Number(ann.daysLeft) + ' 天');
    const next = Number(b.levelNext) || 0;
    const left = next ? Math.max(0, next - b.intimacy) : 0;
    return '<div class="bnd-detail">' +
      '<div class="bnd-frame" style="--bnd-c:' + c + '">' +
      '<div class="pair"><span class="bnd-ava big" id="bndSelfAva">' + (($('railAva') && $('railAva').innerHTML) || '我') + '</span>' +
      '<span class="hrt">♥</span>' +
      avaHtml(b.fp, b.display, 'big') + '</div>' +
      '<div class="fl">' + esc(b.frame || '合照框') + ' · ' + esc(b.typeLabel || '') + '</div></div>' +
      '<div class="bnd-title">' + esc(b.nickname || b.display) + ' · ' + esc(TYPE_NAME[b.type] || '关系') + '</div>' +
      '<div class="bnd-since">在一起 ' + b.days + ' 天 · ' + (b.recovered ? '从旧记录恢复' : '已绑定') + '</div>' +
      '<div class="bnd-stats">' +
      '<div><b>' + b.days + '</b><span>在一起</span></div>' +
      '<div><b>' + (sp.streak ? sp.streak : '—') + '</b><span>火花天数</span></div>' +
      '<div><b>' + num(b.intimacy) + '</b><span>亲密度</span></div>' +
      '<div><b>' + esc(annTxt) + '</b><span>纪念日</span></div></div>' +
      '<div class="bnd-lv">Lv' + b.level + ' · ' + esc(b.title || '') +
      (next ? ' · 距离下一级还差 ' + num(left) : ' · 已满级') + '</div>' +
      '<div class="bnd-field"><label>我对 TA 的称呼</label>' +
      '<input id="bndNick" maxlength="6" value="' + esc(b.nickname || '') + '" placeholder="最多 6 个字">' +
      '<button class="bnd-btn" data-bnd="save-nick" data-bid="' + esc(b.bondId) + '" type="button">改</button></div>' +
      '<div class="bnd-field"><label>纪念日</label>' +
      '<input id="bndDay" maxlength="5" value="' + esc(b.anniversaryMd || '') + '" placeholder="月-日，如 11-14">' +
      '<button class="bnd-btn" data-bnd="save-day" data-bid="' + esc(b.bondId) + '" type="button">改</button></div>' +
      '<div class="bnd-field"><label>比对同款</label>' +
      '<button class="bnd-sw' + (b.shareWear ? ' on' : '') + '" data-bnd="wear" data-bid="' + esc(b.bondId) + '" type="button" role="switch" aria-checked="' + (b.shareWear ? 'true' : 'false') + '"></button></div>' +
      '<div class="bnd-tip">' + (b.shareWear
        ? (b.sameOutfit ? '你们穿着同款，好友列表里会有一圈配对边框。' : '已允许比对穿搭；两边穿同一件时才会显示同款标记。')
        : '默认不比对穿搭。只有双方都打开，才会比较 outfit / hat 的同一件单品。') +
      ' 不会把关系广播到房间或群里。</div>' +
      '<button class="bnd-btn" data-bnd="photo" data-bid="' + esc(b.bondId) + '" type="button" style="margin-top:2px;width:100%">保存合影</button>' +
      '<button class="bnd-end" data-bnd="end" data-bid="' + esc(b.bondId) + '" type="button">解除关系</button>' +
      '</div>';
  }

  function inviteHtml() {
    /* 待回应的邀请也算「正在处理」，不要再给同一个人发第二条。 */
    const taken = new Set([...bonds.values()].map((b) => b.fp)
      .concat(outgoing.map((b) => b.fp))
      .concat(incoming.map((b) => b.fp)));
    const cand = friends.filter((f) => !taken.has(f.fp));
    /* 默认 cp 可能已经满了：自动落到第一个还有名额的类型，
       否则用户看到的是一个灰掉的选中项和一个永远点不了的按钮。 */
    const room = TYPES.filter((t) => {
      const l = limits[t] || { used: 0, limit: 4 };
      return Number(l.used) < Number(l.limit);
    });
    if (room.length && room.indexOf(inviteType) < 0) inviteType = room[0];
    if (!room.length) {
      return section('绑定新的关系', '<div class="bnd-empty">每种关系都已经到上限了。解除一段之后才能再绑定。</div>');
    }
    if (!friends.length) {
      return section('绑定新的关系', '<div class="bnd-empty">先加好友，才能绑定关系。关系不会发给群或房间。</div>');
    }
    if (!cand.length) {
      return section('绑定新的关系', '<div class="bnd-empty">现在的好友都已经有关系，或者正在等回应。</div>');
    }
    if (!cand.some((f) => f.fp === inviteFp)) inviteFp = cand[0].fp;
    const chips = TYPES.map((t) => {
      const lim = limits[t] || { used: 0, limit: 4 };
      const full = Number(lim.used) >= Number(lim.limit);
      return '<button class="bnd-chip' + (inviteType === t ? ' on' : '') + '" data-bnd="type" data-type="' + t + '" type="button"' +
        (full ? ' disabled' : '') + '>' + TYPE_ICON[t] + ' ' + esc(TYPE_NAME[t]) +
        ' ' + lim.used + '/' + lim.limit + '</button>';
    }).join('');
    const opts = cand.map((f) => '<option value="' + esc(f.fp) + '"' + (f.fp === inviteFp ? ' selected' : '') + '>' +
      esc(f.display || f.nick || '好友') + '</option>').join('');
    const lim = limits[inviteType] || { used: 0, limit: 4 };
    const full = Number(lim.used) >= Number(lim.limit);
    return section('绑定新的关系',
      '<div class="bnd-invite">' +
      '<div class="bnd-chips">' + chips + '</div>' +
      '<select id="bndFriend">' + opts + '</select>' +
      '<div class="bnd-field"><label>称呼（可选）</label>' +
      '<input id="bndInviteNick" maxlength="6" placeholder="只有你看得到"></div>' +
      '<button class="bnd-btn primary" data-bnd="invite" type="button"' + (full ? ' disabled' : '') + '>' +
      (full ? '这个类型已经满了' : '发出邀请') + '</button>' +
      '<div class="bnd-tip">邀请 7 天内有效。对方同意之前，不会创建关系。</div></div>');
  }

  function dirtyInput() {
    const b = pair(selected);
    const n = $('bndNick');
    const d = $('bndDay');
    const inv = $('bndInviteNick');
    if (n && b && n.value !== (b.nickname || '')) return true;
    if (d && b && d.value !== (b.anniversaryMd || '')) return true;
    if (inv && inv.value) return true;
    return false;
  }

  function renderSheet(force) {
    if (!mask || mask.hidden) return;
    /* 有没保存的内容时不要重画；只是聚焦但没改动可以重画（按回车保存后要立刻看到新值）。
       下拉框展开时也不重画，否则选择会被打断。 */
    const ae = document.activeElement;
    if (!force && ae && ae.tagName === 'SELECT' && mask.contains(ae)) return;

    const body = $('bondBody');
    if (!body) return;
    const switched = body.dataset.bondId !== selected;
    if (!force && !switched && dirtyInput()) return;
    const keepScroll = body.scrollTop;
    const r = last || {};
    const sub = $('bondSub');
    if (sub) sub.textContent = incoming.length ? (incoming.length + ' 个邀请等你回应') : '只有你们两个人看得到';
    const sw = $('bondRemind');
    if (sw) {
      const on = r.remind !== false;
      sw.classList.toggle('on', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
    }

    let html = '';
    if (incoming.length) html += section('等你回应', incoming.map(offerHtml).join(''));
    html += section('我的关系', bonds.size
      ? listHtml() + detailHtml(pair(selected))
      : '<div class="bnd-empty">还没有绑定关系。<br>选一个好友和一种关系，邀请对方同意后才会生效。</div>');
    html += inviteHtml();
    body.innerHTML = html;
    body.dataset.bondId = selected;
    body.scrollTop = keepScroll;
  }

  /* ---------------- 动作 ---------------- */

  async function act(label, fn) {
    if (busy) return null;
    busy = true;
    try {
      const r = await fn();
      if (!r || !r.ok) toast((r && r.reason) || (label + '失败'), true);
      else if (label) toast(label, false);
      await poll();
      return r;
    } finally {
      busy = false;
    }
  }

  function onBodyChange(e) {
    if (e.target && e.target.id === 'bndFriend') {
      inviteFp = e.target.value;
      renderSheet(true);
    }
  }

  function onBodyClick(e) {
    const hit = e.target.closest('[data-bnd]');
    if (!hit) return;
    const what = hit.dataset.bnd;
    const bid = hit.dataset.bid || '';
    if (what === 'select') {
      selected = bid;
      renderSheet();
      return;
    }
    if (what === 'accept') {
      act('已同意，等对方确认', () => call('bond-accept', { bondId: bid }));
      return;
    }
    if (what === 'decline') {
      act('已回复', () => call('bond-decline', { bondId: bid, reason: '暂不接受' }));
      return;
    }
    if (what === 'end') {
      const b = pair(bid);
      const name = b ? b.display : '对方';
      const ok = window.confirm('解除和 ' + name + ' 的关系？\n\n解除后：专属称呼、同款标记、合照框立即消失；火花和聊天记录保留，不会删除。');
      if (!ok) return;
      act('', () => call('bond-end', { bondId: bid, reason: '用户解除' })).then((r) => {
        if (r && r.ok) toast(r.delivered === false ? '已解除，通知待送达' : '已解除', false);
      });
      return;
    }
    if (what === 'save-nick') { saveNick(); return; }
    if (what === 'save-day') { saveDay(); return; }
    if (what === 'photo') { savePhoto(bid); return; }
    if (what === 'wear') {
      const b = pair(bid);
      act(b && b.shareWear ? '已关闭同款比对' : '已开启同款比对',
        () => call('bond-wear-share', { bondId: bid, on: !(b && b.shareWear) }));
      return;
    }
    if (what === 'type') {
      inviteType = hit.dataset.type || 'cp';
      renderSheet();
      return;
    }
    if (what === 'invite') { sendOffer(); return; }
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function loadImg(src) {
    return new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function avatarOf(fp) {
    const inner = fp ? pickAvaInner(fp) : ((($('railAva') || {}).innerHTML) || '');
    const m = /<img[^>]+src="([^"]+)"/i.exec(inner || '');
    return { src: m ? m[1] : '', text: firstGrapheme((inner || '').replace(/<[^>]*>/g, '')) || '' };
  }

  async function drawPerson(ctx, x, y, r, fp, nick) {
    const a = avatarOf(fp);
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.closePath();
    ctx.fillStyle = '#f4ece1'; ctx.fill();
    ctx.clip();
    if (a.src) {
      const img = await loadImg(a.src);
      if (img) ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
      else {
        ctx.fillStyle = '#b98a72'; ctx.font = '600 ' + Math.round(r * 1.1) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(a.text || firstGrapheme(nick) || '友', x, y + 2);
      }
    } else {
      ctx.fillStyle = '#b98a72'; ctx.font = '600 ' + Math.round(r * 1.1) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(a.text || firstGrapheme(nick) || '友', x, y + 2);
    }
    ctx.restore();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#e4d3c2'; ctx.lineWidth = 3; ctx.stroke();
  }

  async function savePhoto(bondId) {
    const b = pair(bondId);
    if (!b) return;
    if (!api.peerImageDataSave) { toast('当前版本不支持保存合影', true); return; }
    const W = 720, H = 420;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const color = TYPE_COLOR[b.type] || '#d96a8b';
    ctx.fillStyle = '#fffaf4'; ctx.fillRect(0, 0, W, H);
    roundRect(ctx, 18, 18, W - 36, H - 36, 22);
    ctx.fillStyle = '#fffdf9'; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 6; ctx.stroke();
    roundRect(ctx, 32, 32, W - 64, H - 64, 16);
    ctx.strokeStyle = color; ctx.globalAlpha = 0.35; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;

    await drawPerson(ctx, W / 2 - 96, 150, 58, b.fp, b.display);
    await drawPerson(ctx, W / 2 + 96, 150, 58, '', '我');
    ctx.fillStyle = color; ctx.font = '600 30px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('♥', W / 2, 152);

    const sp = sparkOf(b.fp);
    ctx.fillStyle = '#3a3029';
    ctx.font = '600 22px system-ui, sans-serif';
    ctx.fillText((b.nickname || b.display) + ' · ' + (TYPE_NAME[b.type] || '关系'), W / 2, 236);
    ctx.fillStyle = '#8a7668';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('在一起 ' + b.days + ' 天 · 火花 ' + (sp.streak || 0) + ' 天 · 亲密度 ' + num(b.intimacy) + ' · Lv' + b.level + ' ' + (b.title || ''), W / 2, 268);
    const ann = b.anniversary || {};
    ctx.fillText('纪念日 ' + (b.anniversaryMd || '') + ' · ' + (ann.isToday ? '就是今天' : '还有 ' + (ann.daysLeft || 0) + ' 天'), W / 2, 294);
    ctx.fillStyle = color;
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText([b.frame || '合照框', b.sameOutfit ? '同款' : ''].filter(Boolean).join(' · ') + ' · 只有你们两个人看得到', W / 2, 340);

    const dataUrl = c.toDataURL('image/png');
    const r = await api.peerImageDataSave({ dataUrl: dataUrl, name: '合影-' + (b.display || '') + '.png' });
    if (r && r.ok) toast('合影已保存', false);
    else if (r && r.reason === 'cancel') return;
    else toast((r && r.reason) || '保存失败', true);
  }

  function saveNick() {
    const id = selected;
    const input = $('bndNick');
    if (!id || !input) return;
    act('称呼已改', () => call('bond-nick', { bondId: id, nickname: input.value }));
  }

  function saveDay() {
    const id = selected;
    const input = $('bndDay');
    if (!id || !input) return;
    act('纪念日已改', () => call('bond-anniversary', { bondId: id, day: input.value }));
  }

  async function sendOffer() {
    if (!inviteFp) return;
    const input = $('bndInviteNick');
    const nick = input ? input.value : '';
    const r = await act('邀请已发出', () => call('bond-offer', {
      fp: inviteFp, type: inviteType, nickname: nick
    }));
    /* 发出去之后清空称呼输入，否则下一轮 poll 会以为还有没保存的内容。 */
    if (r && r.ok) {
      const i = $('bndInviteNick');
      if (i) i.value = '';
      renderSheet(true);
    }
  }

  async function toggleRemind() {
    const sw = $('bondRemind');
    const on = !(sw && sw.classList.contains('on'));
    const r = await call('bond-remind', { on: on });
    if (!r || !r.ok) { toast((r && r.reason) || '设置失败', true); return; }
    if (sw) {
      sw.classList.toggle('on', r.on);
      sw.setAttribute('aria-checked', r.on ? 'true' : 'false');
    }
    last = Object.assign({}, last, { remind: r.on });
  }

  /* ---------------- 启动 ---------------- */

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!document.hidden) await poll();
      schedule(mask && !mask.hidden ? 4000 : 7000);
    }, ms);
  }

  function start() {
    if (!build()) return;
    css();
    poll();
    schedule(1500);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && mask && !mask.hidden) closeSheet();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
