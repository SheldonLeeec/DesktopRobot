/* ============================================================
 * 房间小游戏 · 面板 UI（M2/M3）
 * ------------------------------------------------------------
 * 独立脚本，自己挂入口，不改 peer-panel.js。
 * 数据只来自 game-status；画布和按钮都在这里，规则一律回主进程。
 * ============================================================ */
(function () {
  'use strict';

  const api = window.petAPI;
  if (!api || typeof api.peerCommand !== 'function') return;

  const $ = (id) => document.getElementById(id);
  const KIND_NAME = { rps: '猜拳', gomoku: '五子棋', draw: '你画我猜' };
  const CHOICE_NAME = { 1: '布', 2: '剪刀', 3: '石头' };
  const COLORS = ['#2f3542', '#d9534f', '#e08a3c', '#3f8f5e', '#3f72af', '#8a5cb8', '#c2477a', '#8a6a4a'];

  let bar = null;
  let mask = null;
  let stage = null;
  let last = null;
  let seq = 0;
  let timer = 0;
  let busy = false;
  let toastText = '';
  let toastTimer = 0;
  let hiddenStage = false;
  let builtKey = '';
  let drawStrokes = [];
  let drawCtx = null;
  let drawCanvas = null;
  let drawStroke = null;
  let drawPending = [];
  let drawFlushAt = 0;
  let drawRaf = 0;
  let selfSkip = false;
  let boardCanvas = null;
  let boardState = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function clockText(ms) {
    const t = Math.max(0, Math.round(ms / 1000));
    return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
  }
  function leftOf(state) {
    return state && state.deadline ? Math.max(0, state.deadline - Date.now()) : 0;
  }
  function view() { return (last && last.view) || null; }
  function state() { return (view() && view().state) || {}; }
  function isDrawer() {
    const v = view();
    return !!(v && v.state && v.state.drawerFp === v.selfFp);
  }

  function css() {
    const st = document.createElement('style');
    st.textContent = `
      .qg-bar {
        flex: 0 0 auto; display: flex; align-items: center; gap: 9px;
        margin: 8px 12px 0; padding: 7px 9px 7px 10px;
        border: 1px solid var(--qc-line, rgba(255,255,255,.10));
        border-radius: 10px;
        background: color-mix(in srgb, #6aa6c9 10%, var(--qc-soft, rgba(255,255,255,.04)));
        -webkit-app-region: no-drag;
      }
      .qg-ico { font-size: 15px; line-height: 1; }
      .qg-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; }
      .qg-title { font-size: 12.5px; font-weight: 600; color: var(--qc-text, #eef2f9); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .qg-sub { font-size: 10.5px; color: var(--qc-sub, #7d8798); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .qg-act {
        flex: 0 0 auto; height: 26px; padding: 0 9px; border-radius: 7px; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--qc-accent, #c77955) 42%, transparent);
        background: color-mix(in srgb, var(--qc-accent, #c77955) 12%, transparent);
        color: var(--qc-accent, #c77955); font: inherit; font-size: 11.5px; font-weight: 600;
      }
      .qg-act.ghost { border-color: var(--qc-line, rgba(255,255,255,.12)); background: transparent; color: var(--qc-sub, #8b95a7); }

      .qg-mask { position: absolute; inset: 0; z-index: 62; display: flex; align-items: flex-end; justify-content: center; background: rgba(8,10,14,.46); backdrop-filter: blur(2px); }
      .qg-card {
        width: min(360px, calc(100% - 24px)); margin: 0 0 12px; max-height: calc(100% - 24px); overflow: auto;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12)); border-radius: 14px;
        background: var(--qc-bg-2, #1b202b); color: var(--qc-text, #e8ecf4);
        box-shadow: 0 16px 40px rgba(0,0,0,.42);
      }
      .qg-hd { display: flex; align-items: center; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--qc-line, rgba(255,255,255,.08)); }
      .qg-hd b { font-size: 14px; flex: 1 1 auto; }
      .qg-x { width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--qc-sub, #8b95a7); font-size: 17px; cursor: pointer; }
      .qg-x:hover { background: var(--qc-soft, rgba(255,255,255,.06)); }
      .qg-bd { padding: 12px 14px 14px; }
      .qg-note { min-height: 16px; margin: 2px 0 8px; font-size: 11.5px; color: var(--qc-sub, #8b95a7); line-height: 1.5; }
      .qg-note.bad { color: #e08a7a; }
      .qg-games { display: flex; flex-direction: column; gap: 8px; }
      .qg-g {
        display: flex; align-items: center; gap: 10px; padding: 10px 11px; cursor: pointer;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12)); border-radius: 10px; background: transparent;
        text-align: left; color: var(--qc-text, #e8ecf4); font: inherit;
      }
      .qg-g:hover { background: var(--qc-soft, rgba(255,255,255,.05)); }
      .qg-g i { font-size: 20px; font-style: normal; width: 26px; text-align: center; }
      .qg-g b { display: block; font-size: 13px; }
      .qg-g small { display: block; color: var(--qc-sub, #8b95a7); font-size: 10.5px; margin-top: 1px; }
      .qg-invite { padding: 12px; border-radius: 10px; border: 1px solid color-mix(in srgb, var(--qc-accent, #c77955) 38%, transparent); background: color-mix(in srgb, var(--qc-accent, #c77955) 8%, transparent); }
      .qg-invite b { font-size: 13px; }
      .qg-invite p { margin: 4px 0 10px; font-size: 11.5px; color: var(--qc-sub, #8b95a7); }
      .qg-row { display: flex; gap: 8px; }
      .qg-btn {
        flex: 1 1 auto; height: 34px; border-radius: 8px; border: 1px solid var(--qc-line, rgba(255,255,255,.12));
        background: transparent; color: var(--qc-text, #e8ecf4); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer;
      }
      .qg-btn.primary { border-color: transparent; background: var(--qc-accent, #c77955); color: #fff; }
      .qg-btn.ghost { color: var(--qc-sub, #8b95a7); }
      .qg-btn:disabled { opacity: .5; cursor: default; }

      .qg-stage { position: absolute; inset: 0; z-index: 61; display: flex; flex-direction: column; background: var(--qc-bg-2, #171c25); }
      .qg-top { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 9px 11px; border-bottom: 1px solid var(--qc-line, rgba(255,255,255,.08)); -webkit-app-region: drag; }
      .qg-top b { font-size: 13px; }
      .qg-top small { font-size: 10.5px; color: var(--qc-sub, #8b95a7); }
      .qg-top .qg-x, .qg-top .qg-btn { -webkit-app-region: no-drag; margin-left: auto; }
      .qg-top .qg-x { margin-left: 0; }
      .qg-top .qg-btn { flex: 0 0 auto; height: 28px; padding: 0 9px; font-size: 11px; width: auto; }
      .qg-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 12px; }
      .qg-center { text-align: center; }
      .qg-big { font-size: 30px; font-weight: 600; font-variant-numeric: tabular-nums; margin: 6px 0 2px; }
      .qg-cap { font-size: 11.5px; color: var(--qc-sub, #8b95a7); margin-bottom: 10px; }
      .qg-rps { display: flex; gap: 8px; margin: 12px 0; }
      .qg-rps button {
        flex: 1 1 0; height: 74px; border-radius: 12px; border: 1px solid var(--qc-line, rgba(255,255,255,.14));
        background: var(--qc-soft, rgba(255,255,255,.05)); color: var(--qc-text, #e8ecf4);
        font: inherit; font-size: 15px; font-weight: 600; cursor: pointer;
      }
      .qg-rps button span { display: block; font-size: 24px; margin-bottom: 2px; }
      .qg-rps button:disabled { opacity: .45; cursor: default; }
      .qg-scores { display: flex; flex-direction: column; gap: 5px; margin: 10px 0; }
      .qg-guesses { margin: 4px 0 6px; font-size: 10.5px; line-height: 1.6; color: var(--qc-sub, #8b95a7); word-break: break-word; }
      .qg-guesses b { color: var(--qc-text, #dfe5ef); font-weight: 600; }
      .qg-score { display: flex; align-items: center; gap: 7px; font-size: 12px; padding: 4px 0; }
      .qg-score b { flex: 1 1 auto; font-weight: 600; }
      .qg-score span { font-variant-numeric: tabular-nums; color: var(--qc-sub, #8b95a7); }
      .qg-tag { font-size: 10px; padding: 1px 5px; border-radius: 5px; background: var(--qc-soft, rgba(255,255,255,.06)); color: var(--qc-sub, #8b95a7); }
      .qg-board-wrap { display: flex; justify-content: center; }
      .qg-board { width: min(100%, 430px); height: auto; border-radius: 8px; background: #e9c98f; touch-action: none; }
      .qg-tools { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; align-items: center; }
      .qg-sw { width: 22px; height: 22px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; padding: 0; }
      .qg-sw.on { border-color: var(--qc-text, #2f3542); }
      .qg-tool { height: 26px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--qc-line, rgba(255,255,255,.14)); background: transparent; color: var(--qc-sub, #8b95a7); font: inherit; font-size: 11px; cursor: pointer; }
      .qg-tool.on { color: var(--qc-accent, #c77955); border-color: var(--qc-accent, #c77955); }
      .qg-canvas-wrap { position: relative; }
      .qg-canvas { width: 100%; aspect-ratio: 4 / 3; border-radius: 10px; background: #fffdf7; touch-action: none; display: block; }
      .qg-word { text-align: center; font-size: 15px; font-weight: 600; letter-spacing: 2px; margin: 4px 0 8px; }
      .qg-guess { display: flex; gap: 6px; margin-top: 6px; }
      .qg-guess input {
        flex: 1 1 auto; height: 34px; border-radius: 8px; padding: 0 10px; font: inherit; font-size: 13px;
        border: 1px solid var(--qc-line, rgba(255,255,255,.14)); background: var(--qc-soft, rgba(255,255,255,.04)); color: var(--qc-text, #e8ecf4);
      }
      .qg-guess button { flex: 0 0 auto; height: 34px; padding: 0 12px; border-radius: 8px; border: 0; background: var(--qc-accent, #c77955); color: #fff; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
      .qg-picked { display: flex; gap: 6px; margin: 10px 0; }
      .qg-picked button { flex: 1 1 0; height: 50px; border-radius: 10px; border: 1px solid var(--qc-line, rgba(255,255,255,.14)); background: var(--qc-soft, rgba(255,255,255,.05)); color: var(--qc-text, #e8ecf4); font: inherit; font-size: 14px; cursor: pointer; }
      .qg-foot { margin-top: 10px; font-size: 10.5px; color: var(--qc-sub, #7d8798); line-height: 1.55; text-align: center; }
    `;
    document.head.appendChild(st);
  }

  function toast(text, bad) {
    toastText = text || '';
    const el = $('qgNote');
    if (el) {
      el.textContent = toastText;
      el.className = 'qg-note' + (bad ? ' bad' : '');
      el.hidden = !toastText;
    }
    clearTimeout(toastTimer);
    if (toastText) toastTimer = setTimeout(() => { const n = $('qgNote'); if (n) n.hidden = true; }, 2800);
  }

  function build() {
    const hd = $('chatHd');
    const tab = $('tab-chat');
    if (!hd || !tab) return false;

    const open = document.createElement('button');
    open.className = 'icon';
    open.id = 'qgOpen';
    open.type = 'button';
    open.title = '房间游戏';
    open.setAttribute('aria-label', '房间游戏');
    open.textContent = '🎮';
    open.style.marginLeft = 'auto';
    open.style.webkitAppRegion = 'no-drag';
    const more = $('chatMore');
    if (more) {
      more.style.marginLeft = '0';
      hd.insertBefore(open, more);
    } else hd.appendChild(open);

    bar = document.createElement('div');
    bar.className = 'qg-bar';
    bar.id = 'qgBar';
    bar.hidden = true;
    hd.insertAdjacentElement('afterend', bar);

    mask = document.createElement('div');
    mask.className = 'qg-mask';
    mask.id = 'qgMask';
    mask.hidden = true;
    mask.innerHTML = '<div class="qg-card" role="dialog" aria-modal="true" aria-label="房间游戏">' +
      '<div class="qg-hd"><b>房间游戏</b><button class="qg-x" id="qgClose" type="button" aria-label="关闭">×</button></div>' +
      '<div class="qg-bd"><div class="qg-note" id="qgNote" hidden></div><div id="qgLobby"></div></div></div>';
    tab.appendChild(mask);

    stage = document.createElement('div');
    stage.className = 'qg-stage';
    stage.id = 'qgStage';
    stage.hidden = true;
    tab.appendChild(stage);

    $('qgClose').addEventListener('click', () => { mask.hidden = true; });
    mask.addEventListener('click', (e) => { if (e.target === mask) mask.hidden = true; });
    open.addEventListener('click', () => { hiddenStage = false; openLobby(); });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (mask && !mask.hidden) { mask.hidden = true; return; }
      if (stage && !stage.hidden) closeStage();
    });
    return true;
  }

  function openLobby() {
    mask.hidden = false;
    renderLobby();
  }

  function closeStage() {
    hiddenStage = true;
    stage.hidden = true;
    drawStroke = null;
  }

  async function call(action, arg) {
    if (busy) return { ok: false, reason: 'busy' };
    busy = true;
    try { return await api.peerCommand(action, arg); }
    catch (e) { return { ok: false, reason: 'ipc' }; }
    finally { busy = false; }
  }

  const ERR = {
    'not-in-room': '先进一个房间，再和朋友玩',
    'no-friend': '房间里还没有别人，等朋友进来',
    'no-game': '现在没有进行中的游戏',
    'no-invite': '这个邀请已经过期了',
    busy: '已经有一个游戏在进行',
    'not-host': '只有发起人能改这一局',
    'not-commit': '现在不是出拳阶段',
    'already-picked': '这一轮已经出过拳了',
    'not-drawing': '现在不是画画阶段',
    'not-drawer': '只有画画的人能落笔',
    'drawer-cannot-guess': '画画的人不能猜',
    'already-guessed': '你已经猜中了',
    'bad-choice': '出拳没被接受，再试一次',
    finished: '这一局已经结束',
    ipc: '面板和主进程没连上，重开面板再试'
  };
  const reasonText = (r) => ERR[(r && r.reason) || ''] || '没成功（' + ((r && r.reason) || '未知') + '）';

  function renderBar() {
    if (!bar) return;
    const v = view();
    const inv = last && last.invite;
    if (inv && !inv.mine) {
      bar.hidden = false;
      bar.innerHTML = '<span class="qg-ico">🎮</span><div class="qg-main">' +
        '<span class="qg-title">' + esc(inv.fromNick || '朋友') + ' 邀请你玩' + esc(KIND_NAME[inv.kind] || '游戏') + '</span>' +
        '<span class="qg-sub">30 秒内回应</span></div>' +
        '<button class="qg-act" data-qg="accept" type="button">接受</button>' +
        '<button class="qg-act ghost" data-qg="decline" type="button">忽略</button>';
      return;
    }
    if (v && v.active) {
      bar.hidden = false;
      const sub = v.kind === 'draw'
        ? ('第 ' + v.round + '/' + v.rounds + ' 轮 · ' + (v.state.drawerFp === v.selfFp ? '轮到你画' : '正在画'))
        : (v.kind === 'rps' ? ('第 ' + v.round + ' 轮 · ' + (v.state.phase === 'result' ? resultText(v) : '进行中')) : ('第 ' + v.round + ' 轮 · ' + (v.state.winner ? '已结束' : '进行中')));
      bar.innerHTML = '<span class="qg-ico">🎮</span><div class="qg-main">' +
        '<span class="qg-title">' + esc(KIND_NAME[v.kind] || '游戏') + '</span>' +
        '<span class="qg-sub">' + esc(sub) + '</span></div>' +
        (v.kind === 'draw' && !v.isPlayer
          ? '<button class="qg-act" data-qg="join" type="button">加入</button>'
          : '<button class="qg-act" data-qg="open" type="button">进入</button>');
      return;
    }
    bar.hidden = true;
  }

  function resultText(v) {
    const r = v.state && v.state.result;
    if (!r) return '结算中';
    if (r.winner === 'void') return '本轮作废';
    if (r.winner === 'draw') return '平局';
    const p = (v.players || []).find((x) => x.fp === r.winner);
    return (p ? p.nick : '胜者') + ' 胜';
  }

  function renderLobby() {
    if (!mask || mask.hidden) return;
    const box = $('qgLobby');
    if (!box) return;
    const inv = last && last.invite;
    const v = view();
    const st = last || {};
    if (inv && !inv.mine) {
      box.innerHTML = '<div class="qg-invite"><b>' + esc(inv.fromNick || '朋友') + ' 邀请你玩' + esc(KIND_NAME[inv.kind] || '游戏') + '</b>' +
        '<p>接受后由对方开局；两个人就能玩，画猜最多 8 人。</p>' +
        '<div class="qg-row"><button class="qg-btn primary" data-qg="accept" type="button">接受</button>' +
        '<button class="qg-btn ghost" data-qg="decline" type="button">暂不</button></div></div>';
      return;
    }
    if (v && v.active) {
      box.innerHTML = '<div class="qg-invite"><b>' + esc(KIND_NAME[v.kind] || '游戏') + ' 正在进行</b>' +
        '<p>第 ' + v.round + '/' + v.rounds + ' 轮 · ' + (v.players || []).length + ' 人</p>' +
        (v.kind === 'draw' && !v.isPlayer
          ? '<button class="qg-btn primary" data-qg="join" type="button">加入这一局</button>'
          : '<button class="qg-btn primary" data-qg="open" type="button">进入这一局</button>') + '</div>';
      return;
    }
    if (inv && inv.mine) {
      box.innerHTML = '<div class="qg-invite"><b>邀请已发出</b><p>等朋友点「接受」。30 秒内没人回应就自动取消。</p>' +
        '<button class="qg-btn ghost" data-qg="cancel" type="button">取消邀请</button></div>';
      return;
    }
    if (!st.canInvite) {
      box.innerHTML = '<div class="qg-note">' +
        (st.room && st.room.joined ? '房间里还没有别人。等朋友进来，或者先把邀请码发给他。' : '先进一个房间，再发起游戏。') +
        '</div>';
      return;
    }
    box.innerHTML = '<div class="qg-games">' +
      '<button class="qg-g" data-qg-game="rps" type="button"><i>✊</i><span><b>猜拳</b><small>三局两胜，先承诺后揭晓，不能后出</small></span></button>' +
      '<button class="qg-g" data-qg-game="gomoku" type="button"><i>⬛</i><span><b>五子棋</b><small>15×15，自由规则，每步 60 秒</small></span></button>' +
      '<button class="qg-g" data-qg-game="draw" type="button"><i>🎨</i><span><b>你画我猜</b><small>2–8 人，轮流出题，每轮 60 秒</small></span></button>' +
      '</div><div class="qg-foot">发起后，房间里的人会看到邀请；接受的人和你开局。</div>';
  }

  /* ---------------- 舞台 ---------------- */

  function ensureStageShell() {
    const v = view();
    if (!v || !v.active) {
      stage.hidden = true;
      return false;
    }
    if (!hiddenStage && stage.dataset.gid && stage.dataset.gid !== v.gid) hiddenStage = false;
    if (stage.hidden && hiddenStage) return false;
    stage.dataset.gid = v.gid;
    stage.hidden = false;
    const key = v.kind + ':' + v.gid + ':' + (v.kind === 'draw' ? 'draw' : 'static');
    if (stage.dataset.key !== key) {
      stage.dataset.key = key;
      builtKey = key;
      stage.innerHTML = '<div class="qg-top"><b id="qgTitle"></b><small id="qgSub"></small>' +
        '<button class="qg-btn ghost" id="qgAction" type="button"></button>' +
        '<button class="qg-x" id="qgStageClose" type="button" aria-label="关闭">×</button></div>' +
        '<div class="qg-body" id="qgBody"></div>';
      $('qgStageClose').addEventListener('click', closeStage);
      if (v.kind === 'draw') buildDrawBody();
      else if (v.kind === 'gomoku') buildBoardBody();
      else buildRpsBody();
    }
    const title = $('qgTitle');
    const sub = $('qgSub');
    const action = $('qgAction');
    if (title) title.textContent = KIND_NAME[v.kind] || '游戏';
    if (sub) {
      sub.textContent = v.phase === 'done' ? '已结束' :
        ('第 ' + v.round + '/' + v.rounds + ' 轮' + (v.isPlayer ? '' : ' · 观战'));
    }
    if (action) {
      if (v.phase === 'done') {
        if (v.kind === 'gomoku' && v.isHost) {
          action.textContent = '再来一局';
          action.onclick = () => call('game-input', { action: 'restart' }).then(poll);
        } else if (v.isPlayer || v.isHost) {
          action.textContent = '结束';
          action.onclick = () => call('game-leave').then(() => { closeStage(); poll(); });
        } else {
          action.textContent = '关闭';
          action.onclick = () => closeStage();
        }
      } else if (v.kind === 'draw' && !v.isPlayer) {
        action.textContent = '加入';
        action.onclick = () => call('game-join').then((r) => {
          if (!r.ok) toast(reasonText(r), true);
          return poll();
        });
      } else if (v.isPlayer || v.isHost) {
        action.textContent = v.isHost ? '结束' : '离开';
        action.onclick = () => {
          if (!confirm(v.isHost ? '结束这一局？房间里的人都会退出。' : '离开这一局？')) return;
          call('game-leave').then(() => { closeStage(); poll(); });
        };
      } else {
        /* 观战者关掉只影响本机，不能给 host 发 leave —— 那会把整局结束掉。 */
        action.textContent = '关闭';
        action.onclick = () => closeStage();
      }
    }
    return true;
  }

  /* 猜拳 */
  function buildRpsBody() {
    const body = $('qgBody');
    if (!body) return;
    body.innerHTML = '<div class="qg-center"><div class="qg-big" id="qgRpsClock">00:00</div>' +
      '<div class="qg-cap" id="qgRpsCap"></div></div>' +
      '<div class="qg-rps" id="qgRpsBtns">' +
      '<button type="button" data-rps="3"><span>✊</span>石头</button>' +
      '<button type="button" data-rps="2"><span>✌</span>剪刀</button>' +
      '<button type="button" data-rps="1"><span>✋</span>布</button></div>' +
      '<div class="qg-scores" id="qgRpsScores"></div>' +
      '<div class="qg-foot" id="qgRpsFoot"></div>';
    body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rps]');
      if (!b) return;
      call('game-input', { action: 'rps-choice', arg: { choice: Number(b.dataset.rps) } })
        .then((r) => { if (!r.ok) toast(reasonText(r), true); return poll(); });
    });
  }

  function renderRps() {
    const v = view();
    const s = state();
    const btns = $('qgRpsBtns');
    const cap = $('qgRpsCap');
    const foot = $('qgRpsFoot');
    const scores = $('qgRpsScores');
    const clock = $('qgRpsClock');
    if (!btns) return;
    if (clock) {
      if (s.phase === 'result') {
        const r = s.result || {};
        clock.textContent = (CHOICE_NAME[r.a] && CHOICE_NAME[r.b])
          ? (CHOICE_NAME[r.a] + ' vs ' + CHOICE_NAME[r.b])
          : '本轮作废';
      } else if (v.phase === 'done') {
        clock.textContent = '结束';
      } else {
        clock.textContent = clockText(leftOf(s));
      }
    }
    const committed = (s.commits || []).indexOf(v.selfFp) >= 0;
    const canPick = s.phase === 'commit' && v.isPlayer && !committed;
    for (const b of btns.querySelectorAll('button')) b.disabled = !canPick;
    if (cap) {
      if (s.phase === 'commit') {
        cap.textContent = committed ? '已出拳，等对方…' : (canPick ? '选一个手势，双方都出后一起揭晓' : '等对方出拳…');
      } else if (s.phase === 'reveal') {
        cap.textContent = '正在揭晓…';
      } else if (s.phase === 'result') {
        const r = s.result || {};
        cap.textContent = r.winner === 'draw' ? '平局，下一轮重出' :
          (r.winner === 'void' ? '本轮作废，下一轮重出' : resultText(v));
      } else {
        cap.textContent = v.phase === 'done' ? '这一局结束了' : '';
      }
    }
    if (scores) {
      scores.innerHTML = (v.players || []).map((p) => {
        const w = (s.wins && s.wins[p.fp]) || 0;
        let show = '';
        if (s.phase === 'result' || s.phase === 'done') {
          const c = (s.choices && s.choices[p.fp]) || 0;
          if (c) show = CHOICE_NAME[c] || '';
        }
        return '<div class="qg-score"><b>' + esc(p.nick) + '</b>' +
          (p.self ? '<span class="qg-tag">你</span>' : '') +
          '<span>' + esc(show) + '</span><span>' + w + ' 胜</span></div>';
      }).join('');
    }
    if (foot) {
      foot.textContent = s.phase === 'commit' || s.phase === 'reveal'
        ? '承诺后揭晓：双方先交 hash，收齐后才公开手势，不能后出。'
        : '先赢两轮的人获胜；平局和作废都不计分。';
    }
  }

  /* 五子棋 */
  function buildBoardBody() {
    const body = $('qgBody');
    if (!body) return;
    body.innerHTML = '<div class="qg-center"><div class="qg-big" id="qgBoardClock">00:00</div>' +
      '<div class="qg-cap" id="qgBoardCap"></div></div>' +
      '<div class="qg-board-wrap"><canvas id="qgBoard" class="qg-board"></canvas></div>' +
      '<div class="qg-row" style="margin-top:10px"><button class="qg-btn ghost" id="qgResign" type="button">认输</button></div>' +
      '<div class="qg-foot" id="qgBoardFoot"></div>';
    boardCanvas = $('qgBoard');
    if (boardCanvas) {
      boardCanvas.width = 450;
      boardCanvas.height = 450;
      boardCanvas.addEventListener('click', onBoardClick);
    }
    const resign = $('qgResign');
    if (resign) resign.addEventListener('click', () => {
      if (!confirm('认输？这一局会判对方胜。')) return;
      call('game-input', { action: 'resign' }).then(poll);
    });
  }

  function decodeBoard(s) {
    if (!s || typeof s !== 'string') return null;
    try {
      const raw = atob(s);
      if (raw.length !== 225) return null;
      const out = new Uint8Array(225);
      for (let i = 0; i < 225; i++) out[i] = raw.charCodeAt(i) & 3;
      return out;
    } catch (e) { return null; }
  }

  function onBoardClick(e) {
    const v = view();
    const s = state();
    if (!v || !v.isPlayer || v.phase === 'done' || !s || s.winner) return;
    if (s.turn !== v.selfColor) { toast('还没轮到你', true); return; }
    const c = boardCanvas;
    const r = c.getBoundingClientRect();
    /* 棋子落在交叉点上：先把点击换算到棋盘内区（去掉 18px 边距），
       再按 14 个间隔取最近的交叉点。 */
    const scale = r.width / 450;
    const pad = 18 * scale;
    const inner = r.width - pad * 2;
    const x = Math.max(0, Math.min(14, Math.round((e.clientX - r.left - pad) / inner * 14)));
    const y = Math.max(0, Math.min(14, Math.round((e.clientY - r.top - pad) / inner * 14)));
    call('game-input', { action: 'gomoku-move', arg: { x: x, y: y } }).then((res) => {
      if (!res.ok) toast(reasonText(res), true);
      return poll();
    });
  }

  function renderBoard() {
    const v = view();
    const s = state();
    const c = boardCanvas || $('qgBoard');
    if (!c || !s) return;
    boardCanvas = c;
    const ctx = c.getContext('2d');
    const n = 15;
    const pad = 18;
    const cell = (c.width - pad * 2) / (n - 1);
    ctx.fillStyle = '#e9c98f';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = 'rgba(80,55,25,.55)';
    ctx.lineWidth = 1;
    for (let i = 0; i < n; i++) {
      const p = pad + i * cell;
      ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(c.width - pad, p); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, c.height - pad); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(80,55,25,.75)';
    for (const [x, y] of [[3, 3], [11, 3], [7, 7], [3, 11], [11, 11]]) {
      ctx.beginPath();
      ctx.arc(pad + x * cell, pad + y * cell, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const board = decodeBoard(s.board);
    if (board) {
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const val = board[y * n + x];
          if (!val) continue;
          const px = pad + x * cell;
          const py = pad + y * cell;
          ctx.beginPath();
          ctx.arc(px, py, cell * 0.42, 0, Math.PI * 2);
          ctx.fillStyle = val === 1 ? '#2b2b2b' : '#f7f3ea';
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(0,0,0,.35)';
          ctx.stroke();
        }
      }
    }
    const lastPos = s.last || [];
    if (lastPos.length === 2 && lastPos[0] >= 0) {
      ctx.beginPath();
      ctx.arc(pad + lastPos[0] * cell, pad + lastPos[1] * cell, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#d9534f';
      ctx.fill();
    }
    const clock = $('qgBoardClock');
    const cap = $('qgBoardCap');
    if (clock) clock.textContent = s.winner ? '—' : clockText(leftOf(s));
    if (cap) {
      if (s.winner) {
        const win = s.winner === 3 ? '和棋' : ((v.players.find((p) => p.fp === (s.colors && Object.keys(s.colors).find((k) => s.colors[k] === s.winner))) || {}).nick || '一方') + ' 胜';
        cap.textContent = win + ' · ' + ({ five: '五连', full: '棋盘下满', resign: '认输', timeout: '超时' }[s.reason] || '结束');
      } else if (!v.isPlayer) {
        cap.textContent = '观战中 · 轮到' + ((v.players.find((p) => p.fp === (s.colors && Object.keys(s.colors).find((k) => s.colors[k] === s.turn))) || {}).nick || '一方');
      } else if (s.turn === v.selfColor) {
        cap.textContent = '轮到你了 · ' + clockText(leftOf(s));
      } else {
        cap.textContent = '对方思考中 · ' + clockText(leftOf(s));
      }
    }
    const foot = $('qgBoardFoot');
    if (foot) foot.textContent = v.isPlayer ? '黑棋先手；横、竖、斜任意方向连成五子即胜。' : '观战只读，不占玩家位。';
    const resign = $('qgResign');
    if (resign) resign.hidden = !v.isPlayer || !!s.winner || v.phase === 'done';
  }

  /* 你画我猜 */
  function buildDrawBody() {
    const body = $('qgBody');
    if (!body) return;
    body.innerHTML = '<div class="qg-word" id="qgWord"></div>' +
      '<div class="qg-tools" id="qgTools">' +
      COLORS.map((c, i) => '<button class="qg-sw' + (i === 0 ? ' on' : '') + '" data-color="' + (i + 1) + '" style="background:' + c + '" aria-label="颜色 ' + (i + 1) + '"></button>').join('') +
      '<button class="qg-tool on" data-width="2" type="button">细</button>' +
      '<button class="qg-tool" data-width="4" type="button">中</button>' +
      '<button class="qg-tool" data-width="6" type="button">粗</button>' +
      '<button class="qg-tool" id="qgEraser" type="button">橡皮</button>' +
      '<button class="qg-tool" id="qgUndo" type="button">撤销</button>' +
      '<button class="qg-tool" id="qgClear" type="button">清屏</button></div>' +
      '<div class="qg-canvas-wrap"><canvas id="qgDraw" class="qg-canvas"></canvas></div>' +
      '<div class="qg-guess" id="qgGuessWrap"><input id="qgGuess" maxlength="40" placeholder="输入你猜的词" autocomplete="off"><button id="qgGuessBtn" type="button">猜</button></div>' +
      '<div class="qg-guesses" id="qgGuesses" hidden></div>' +
      '<div class="qg-scores" id="qgDrawScores"></div>' +
      '<div class="qg-foot" id="qgDrawFoot"></div>';
    drawCanvas = $('qgDraw');
    if (drawCanvas) {
      drawCanvas.width = 800;
      drawCanvas.height = 600;
      drawCtx = drawCanvas.getContext('2d');
      drawCanvas.addEventListener('pointerdown', onDrawDown);
      drawCanvas.addEventListener('pointermove', onDrawMove);
      drawCanvas.addEventListener('pointerup', onDrawUp);
      drawCanvas.addEventListener('pointercancel', onDrawUp);
    }
    body.addEventListener('click', (e) => {
      const sw = e.target.closest('[data-color]');
      if (sw) {
        setColor(Number(sw.dataset.color));
        return;
      }
      const w = e.target.closest('[data-width]');
      if (w) {
        drawWidth = Number(w.dataset.width);
        eraser = false;
        syncTools();
        return;
      }
      if (e.target.id === 'qgEraser') { eraser = !eraser; syncTools(); return; }
      if (e.target.id === 'qgUndo') { undoStroke(); return; }
      if (e.target.id === 'qgClear') {
        if (!confirm('清空整块画布？')) return;
        drawStrokes = [];
        redrawPaper();
        api.peerCommand('game-stroke', { op: 'clear' }).catch(() => {}).then(poll);
        return;
      }
      if (e.target.id === 'qgGuessBtn') submitGuess();
    });
    scheduleRedraw();
    const input = $('qgGuess');
    if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitGuess(); });
  }

  let drawColor = 1;
  let drawWidth = 2;
  let eraser = false;

  function setColor(c) {
    drawColor = c;
    eraser = false;
    syncTools();
  }
  function syncTools() {
    for (const b of document.querySelectorAll('#qgTools [data-color]')) {
      b.classList.toggle('on', Number(b.dataset.color) === drawColor && !eraser);
    }
    for (const b of document.querySelectorAll('#qgTools [data-width]')) {
      b.classList.toggle('on', Number(b.dataset.width) === drawWidth && !eraser);
    }
    const er = $('qgEraser');
    if (er) er.classList.toggle('on', eraser);
  }

  function redrawPaper() {
    if (!drawCtx) return;
    drawCtx.fillStyle = '#fffdf7';
    drawCtx.fillRect(0, 0, 800, 600);
    for (const s of drawStrokes) {
      if (!s.pts || !s.pts.length) continue;
      drawCtx.beginPath();
      drawCtx.strokeStyle = s.c === 0 ? '#fffdf7' : (COLORS[(s.c - 1) % COLORS.length] || '#2f3542');
      drawCtx.lineWidth = Math.max(1, s.w || 2) * 2;
      drawCtx.lineJoin = 'round';
      drawCtx.lineCap = 'round';
      const p0 = s.pts[0];
      drawCtx.moveTo(p0[0] / 1000 * 800, p0[1] / 1000 * 600);
      for (let i = 1; i < s.pts.length; i++) {
        const p = s.pts[i];
        drawCtx.lineTo(p[0] / 1000 * 800, p[1] / 1000 * 600);
      }
      drawCtx.stroke();
    }
  }

  function scheduleRedraw() {
    if (drawRaf) return;
    drawRaf = requestAnimationFrame(() => { drawRaf = 0; redrawPaper(); });
  }

  function pointFromEvent(e) {
    const r = drawCanvas.getBoundingClientRect();
    return [
      Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 1000),
      Math.round(Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * 1000)
    ];
  }

  function onDrawDown(e) {
    if (!canDraw()) return;
    e.preventDefault();
    try { drawCanvas.setPointerCapture(e.pointerId); } catch (err) {}
    drawStroke = {
      sid: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      fp: view().selfFp,
      c: eraser ? 0 : drawColor,
      w: drawWidth,
      pts: [pointFromEvent(e)]
    };
    drawStrokes.push(drawStroke);
    drawPending = [drawStroke.pts[0]];
    drawFlushAt = Date.now() + 80;
    scheduleRedraw();
  }

  function onDrawMove(e) {
    if (!drawStroke) return;
    e.preventDefault();
    const p = pointFromEvent(e);
    const lastP = drawStroke.pts[drawStroke.pts.length - 1];
    if (lastP && Math.abs(lastP[0] - p[0]) + Math.abs(lastP[1] - p[1]) < 2) return;
    drawStroke.pts.push(p);
    drawPending.push(p);
    if (drawPending.length >= 8 || Date.now() >= drawFlushAt) flushStroke();
    scheduleRedraw();
  }

  function onDrawUp(e) {
    if (!drawStroke) return;
    try { drawCanvas.releasePointerCapture(e.pointerId); } catch (err) {}
    flushStroke();
    drawStroke = null;
    drawPending = [];
  }

  function flushStroke() {
    if (!drawStroke || !drawPending.length) return;
    const pts = drawPending.slice(0, 30);
    drawPending = drawPending.slice(30);
    /* 画笔 10Hz，不能跟发起/猜词抢 busy 闸；直接发 IPC，失败就算了，
       下一批还会继续，最多丢一小段线，不能让整笔消失。 */
    api.peerCommand('game-stroke', {
      op: 'add', sid: drawStroke.sid, c: drawStroke.c, w: drawStroke.w, pts: pts
    }).catch(() => {});
  }

  function canDraw() {
    const v = view();
    return !!(v && v.active && v.kind === 'draw' && v.state.phase === 'draw' &&
      v.state.drawerFp === v.selfFp && v.isPlayer);
  }

  function undoStroke() {
    if (!canDraw()) return;
    let hit = '';
    for (let i = drawStrokes.length - 1; i >= 0; i--) {
      if (drawStrokes[i].fp === view().selfFp) { hit = drawStrokes[i].sid; drawStrokes.splice(i, 1); break; }
    }
    if (!hit) return;
    redrawPaper();
    api.peerCommand('game-stroke', { op: 'undo', sid: hit }).catch(() => {}).then(poll);
  }

  function submitGuess() {
    const v = view();
    const input = $('qgGuess');
    if (!v || !input) return;
    if (v.phase === 'done' || v.state.phase !== 'draw') return;
    if (v.state.drawerFp === v.selfFp) { toast('画画的人不能猜', true); return; }
    if ((v.state.guessed || []).indexOf(v.selfFp) >= 0) { toast('你已经猜中了', true); return; }
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    call('game-input', { action: 'draw-guess', arg: { text: text } }).then((r) => {
      if (r && r.correct) toast('猜对了 +' + r.score, false);
      return poll();
    });
  }

  function renderDraw() {
    const v = view();
    const s = state();
    const word = $('qgWord');
    const tools = $('qgTools');
    const guessWrap = $('qgGuessWrap');
    const scores = $('qgDrawScores');
    const foot = $('qgDrawFoot');
    const meDraw = s.drawerFp === v.selfFp;
    if (word) {
      if (s.phase === 'pick' && meDraw) word.textContent = '选一个词开始画';
      else if (s.phase === 'pick') word.textContent = '对方正在选词…';
      else if (meDraw && v.private && v.private.word) word.textContent = '你要画：' + v.private.word;
      else if (s.phase === 'draw') word.textContent = '提示：' + (s.hint || (s.wordLen ? '_ '.repeat(s.wordLen).trim() : '等时间过半给提示'));
      else if (s.answer) word.textContent = '答案：' + s.answer;
      else word.textContent = '';
    }
    if (tools) tools.hidden = !meDraw;
    if (guessWrap) guessWrap.hidden = meDraw || !v.isPlayer;
    if (s.phase === 'pick' && meDraw && v.private && v.private.choices) {
      if (!$('qgPick')) {
        const box = document.createElement('div');
        box.className = 'qg-picked';
        box.id = 'qgPick';
        tools.insertAdjacentElement('afterend', box);
      }
      const box = $('qgPick');
      box.hidden = false;
      box.innerHTML = v.private.choices.map((w, i) => '<button type="button" data-pick="' + i + '">' + esc(w) + '</button>').join('');
      box.onclick = (e) => {
        const b = e.target.closest('[data-pick]');
        if (!b) return;
        call('game-input', { action: 'draw-pick', arg: { index: Number(b.dataset.pick) } }).then(poll);
      };
    } else if ($('qgPick')) {
      $('qgPick').hidden = true;
    }
    if (scores) {
      scores.innerHTML = (v.players || []).slice().sort((a, b) => (s.scores[b.fp] || 0) - (s.scores[a.fp] || 0)).map((p) => (
        '<div class="qg-score"><b>' + esc(p.nick) + '</b>' +
        (p.fp === s.drawerFp ? '<span class="qg-tag">画</span>' : '') +
        ((s.guessed || []).indexOf(p.fp) >= 0 ? '<span class="qg-tag">猜中</span>' : '') +
        '<span>' + (s.scores[p.fp] || 0) + '</span></div>'
      )).join('');
    }
    const guesses = $('qgGuesses');
    if (guesses) {
      /* 服务层把猜错放在 view.guesses（不属于游戏状态），这里两个都认，
         免得只跑 mock 的 UI 测试看不出真机不显示。 */
      const list = (v.guesses || s.guesses || []).slice(-6);
      guesses.hidden = !list.length;
      guesses.innerHTML = list.map((x) => {
        const who = (v.players || []).find((p) => p.fp === x.fp);
        return '<b>' + esc((who && who.nick) || '有人') + '</b>「' + esc(x.text) + '」';
      }).join(' · ');
      if (list.length) guesses.innerHTML = '猜错：' + guesses.innerHTML;
    }
    if (foot) {
      const watch = Number(v.spectators) > 0 ? ' · 观战 ' + v.spectators : '';
      foot.textContent = s.phase === 'draw'
        ? ('剩余 ' + clockText(leftOf(s)) + ' · 第 ' + (s.turn + 1) + '/' + s.total + ' 轮' + watch)
        : (s.phase === 'result' ? '本轮结束，5 秒后换下一位' : '');
    }
  }

  /* ---------------- 笔迹同步 ---------------- */

  /* 全量快照：直接替换本地画布。快照只传笔迹，不传图片。 */
  function applySnapshot(list) {
    drawStrokes = (list || []).map((x) => ({
      sid: x.sid, fp: x.fp, c: x.c, w: x.w,
      pts: (x.pts || []).map((p) => [p[0], p[1]])
    }));
    selfSkip = true;
    scheduleRedraw();
  }

  function applyStrokeEvents(list, reset) {
    if (reset) {
      drawStrokes = [];
      selfSkip = false;
    }
    for (const ev of list || []) {
      if (!ev) continue;
      if (!reset && selfSkip && ev.fp === view().selfFp) continue;
      if (ev.op === 'clear') { drawStrokes = []; continue; }
      if (ev.op === 'undo') {
        for (let i = drawStrokes.length - 1; i >= 0; i--) {
          if (ev.sid ? drawStrokes[i].sid === ev.sid : drawStrokes[i].fp === ev.fp) { drawStrokes.splice(i, 1); break; }
        }
        continue;
      }
      let s = null;
      for (let i = drawStrokes.length - 1; i >= 0; i--) if (drawStrokes[i].sid === ev.sid) { s = drawStrokes[i]; break; }
      if (!s) {
        s = { sid: ev.sid, fp: ev.fp, c: ev.c, w: ev.w, pts: [] };
        drawStrokes.push(s);
      }
      for (const p of ev.pts || []) s.pts.push(p);
    }
    if (reset) selfSkip = true;
    scheduleRedraw();
  }

  /* ---------------- 轮询 ---------------- */

  async function poll() {
    let r;
    try { r = await api.peerCommand('game-status', { after: seq }); } catch (e) { return; }
    if (!r || !r.ok) return;
    const prev = last;
    last = r;
    const v = view();
    if (v && v.active && v.kind === 'draw') {
      const prevDraw = prev && prev.view && prev.view.kind === 'draw' ? prev.view : null;
      const turnChanged = !!(prevDraw && v.kind === 'draw' &&
        (prevDraw.gid !== v.gid || (prevDraw.state && v.state && prevDraw.state.turn !== v.state.turn)));
      const reset = !!r.needsSnapshot || !prev || !prev.view || prev.view.gid !== v.gid || turnChanged;
      if (r.snapshot && r.snapshot.length) applySnapshot(r.snapshot);
      else applyStrokeEvents(r.strokes, reset);
      if (reset && v.state.phase === 'draw' && v.state.drawerFp === v.selfFp) selfSkip = true;
    }
    seq = Number(r.strokeSeq) || 0;
    renderBar();
    renderLobby();
    if (ensureStageShell()) {
      if (v.kind === 'rps') renderRps();
      else if (v.kind === 'gomoku') renderBoard();
      else renderDraw();
    }
    if (v && v.active) hiddenStage = stage.hidden;
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-qg]');
    if (a) {
      const act = a.dataset.qg;
      if (act === 'accept') {
        const inv = last && last.invite;
        call('game-accept', { gid: inv && inv.gid }).then((r) => {
          if (!r.ok) toast(reasonText(r), true);
          mask.hidden = true;
          return poll();
        });
      } else if (act === 'decline' || act === 'cancel') {
        const inv = last && last.invite;
        call('game-decline', { gid: inv && inv.gid }).then(poll);
      } else if (act === 'join') {
        call('game-join').then((r) => {
          if (!r.ok) toast(reasonText(r), true);
          hiddenStage = false;
          mask.hidden = true;
          return poll();
        });
      } else if (act === 'open') {
        hiddenStage = false;
        mask.hidden = true;
        poll();
      }
      return;
    }
    const g = e.target.closest('[data-qg-game]');
    if (g) {
      call('game-invite', { kind: g.dataset.qgGame }).then((r) => {
        if (!r.ok) toast(reasonText(r), true);
        else toast('邀请已发出，等朋友接受');
        return poll();
      });
    }
  });

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!document.hidden) await poll();
      const v = view();
      const fast = v && v.active && v.kind === 'draw' && stage && !stage.hidden;
      schedule(fast ? 260 : 800);
    }, ms);
  }

  function start() {
    if (!build()) return;
    css();
    poll();
    schedule(800);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
