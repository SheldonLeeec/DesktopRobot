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
     990×520 的窗口 ÷ 1.5 = 660×346.67 的视口；
     机器人放在偏右的 300 处，左右两侧都留得下气泡。
     BOT_X 必须 > 260，否则机器人会自己把气泡翻到右边去。

     纵向用 bottom 定位：表演要飞出屏幕时，主进程会把窗口向上长高，
     底边不动 ⇒ 机器人屏幕位置不动，不需要任何 JS 补偿。 */
  const BOT_X = 300;
  const BOT_BOTTOM = 127 / 1.5;   // 127 DIP（520 - 393），÷1.5 得 CSS px
  const BOT_H = 52;

  // Restore all clothing slots before mounting (including newly added outfits).
  chrome.storage.sync.get({botWear:null}, cfg => { if(cfg.botWear) Q.S.botWear=cfg.botWear; });
  const el = Q.mascot.mount();
  if (!el) {
    console.error('[pet] 挂载失败：Q.mascot.mount() 返回空');
    return;
  }
  let ghostTimer = 0;   // 替身接触期间隐藏本体的兜底计时器

  // 扩展样式里是 right/bottom 定位，这里改成坐标定位。
  // 气泡左右两侧现在都放得下，翻边交给扩展原本的 [data-bubble] 规则
  const override = document.createElement('style');
  override.textContent =
    '.qc-bot:not(.qc-wd2-prev) {' +
    '  right: auto !important; top: auto !important;' +
    '  left: ' + BOT_X + 'px !important;' +
    '  bottom: ' + BOT_BOTTOM.toFixed(4) + 'px !important;' +
    // 表演舞台的可用高度：视口高度 - 底边留白 - 机器人高度。
    // 窗口向上长高时 100vh 自动变大，CSS 不需要读 JS。
    '  --bot-h: ' + BOT_H + 'px;' +
    '  --bot-bottom: ' + BOT_BOTTOM.toFixed(4) + 'px;' +
    '  --stage-h: calc(100vh - var(--bot-bottom) - var(--bot-h));' +
    '  --stage-l: ' + BOT_X + 'px;' +
    '  --stage-r: 310px;' +
    '}' +
    // 便签停在左边时，把气泡翻到右边，别让纸压住话
    '.qc-bot[data-note-side="right"] .qc-bot-bubble {' +
    '  left: 54px !important; right: auto !important; transform-origin: 0 100% !important; }' +
    '.qc-bot[data-note-side="right"] .qc-bot-bubble::after {' +
    '  right: auto !important; left: -5px !important; transform: rotate(225deg) !important; }';
  Q.S.shadow.appendChild(override);

  /* 木牌 / 提示音的样式也挂在同一个影子根里，和访客层共用一份实现 */
  try { if (Q.peerExtra) Q.peerExtra.mount(); } catch (e) {}

  /* ---------------- 气泡朝哪边 ---------------- */
  let bubbleSide = 'left';

  function applySide() {
    if (!el) return;
    if (bubbleSide === 'right') el.dataset.bubble = 'right';
    else delete el.dataset.bubble;
  }

  // 所有 say（包括模块内部触发的）最后都会把 data-show 设成 1，
  // 盯这个属性比包 Q.mascot.say 更稳——内部调用不经过导出函数
  const bubEl = el.querySelector('.qc-bot-bubble');
  if (bubEl && window.MutationObserver) {
    new MutationObserver(function () {
      if (bubEl.dataset.show === '1') applySide();
    }).observe(bubEl, { attributes: true, attributeFilter: ['data-show'] });
  }

  if (api && api.onSide) {
    api.onSide(function (side) {
      bubbleSide = side === 'right' ? 'right' : 'left';
      if (bubEl && bubEl.dataset.show === '1') applySide();
    });
  }

  el.style.left = BOT_X + 'px';
  // 纵向交给 CSS 的 bottom（见上面的 override），这里不再写 top

  // 清掉可能残留的歪头状态（旧版本会挂上 lookmenu 且没人摘）
  delete el.dataset.lookmenu;

  /* ---------------- 未读消息红点 ----------------
   * 面板没开、或者停在别的页签时，对面发来的消息在这里累计。
   * 贴在机器人右上角，数量跟微信一样是「小圆 + 白字」。
   * 不单独接点击：桌宠本体已经是可点区域，再开一个热区会和
   * 拖动 / 单击判定抢事件；有未读时单击桌宠直接打开聊天面板。 */
  const unreadBadge = document.createElement('span');
  unreadBadge.className = 'qc-unread';
  unreadBadge.hidden = true;
  unreadBadge.setAttribute('aria-hidden', 'true');
  el.appendChild(unreadBadge);

  const unreadStyle = document.createElement('style');
  unreadStyle.textContent =
    '.qc-unread{' +
    '  position:absolute; top:-2px; right:-9px; z-index:7;' +
    '  min-width:16px; height:16px; padding:0 4px; border-radius:999px;' +
    /* 半透明的砖红 + 一圈极淡高光：16px 是 Material 3 的计数徽标高度，
       Telegram 也是 18pt 的胶囊。纯亮红太像报错，压暗一点更像「有新消息」。 */
    '  background:rgba(186,62,54,.88);' +
    '  color:#fff; font:600 9.5px/16px "Segoe UI","Microsoft YaHei",system-ui,sans-serif;' +
    '  text-align:center; letter-spacing:.2px; font-variant-numeric:tabular-nums;' +
    '  box-shadow:inset 0 1px 0 rgba(255,255,255,.28), 0 0 0 1px rgba(255,255,255,.12), 0 2px 7px rgba(120,30,25,.35);' +
    '  backdrop-filter:blur(4px);' +
    '  pointer-events:none; user-select:none;' +
    '}' +
    '.qc-unread[hidden]{display:none}' +
    '.qc-unread[data-pop="1"]{animation:qc-unread-pop .32s cubic-bezier(.2,.8,.3,1)}' +
    '@keyframes qc-unread-pop{0%{opacity:0;transform:scale(.7)}100%{opacity:1;transform:scale(1)}}';
  Q.S.shadow.appendChild(unreadStyle);

  let unreadCount = 0;
  let roomUnread = 0;
  let dmUnread = 0;
  function setUnread(n) {
    const v = Math.max(0, Math.min(999, Math.round(Number(n) || 0)));
    if (v === unreadCount) return;
    const grew = v > unreadCount;
    unreadCount = v;
    unreadBadge.textContent = v > 99 ? '99+' : String(v);
    unreadBadge.hidden = v <= 0;
    if (v > 0) {
      if (grew) {
        unreadBadge.dataset.pop = '1';
        setTimeout(function () { delete unreadBadge.dataset.pop; }, 320);
      }
      el.setAttribute('aria-label',
        '房间 ' + roomUnread + ' 条 · 私聊 ' + dmUnread + ' 条未读，点一下打开聊天');
    } else {
      el.removeAttribute('aria-label');
    }
  }
  function applyUnread() {
    roomUnread = Math.max(0, Math.min(999, Math.round(Number(roomUnread) || 0)));
    dmUnread = Math.max(0, Math.min(999, Math.round(Number(dmUnread) || 0)));
    setUnread(roomUnread + dmUnread);
  }
  /* peer-net 比 pet.js 后加载：等它挂上 Q.peer 再订阅，避免改脚本顺序 */
  (function bindUnread(tries) {
    if (Q.peer && Q.peer.onUnread) {
      Q.peer.onUnread(function (n) { roomUnread = n; applyUnread(); });
      return;
    }
    if ((tries || 0) < 20) setTimeout(function () { bindUnread((tries || 0) + 1); }, 150);
  })();
  /* 调试 / UI 测试用：直接改红点数字，不用真的拉一个房间 */
  Q.petBadge = {
    set: function (n) { roomUnread = n; applyUnread(); },   // 兼容旧测试：set 仍代表房间
    setRoom: function (n) { roomUnread = n; applyUnread(); },
    setDm: function (n) { dmUnread = n; applyUnread(); },
    count: function () { return unreadCount; },
    split: function () { return { room: roomUnread, dm: dmUnread }; }
  };
  /* 主进程在 makeDm 时也会推一次；这里再拉一次，防止启动时那帧丢了。 */
  setTimeout(function () {
    if (!api || !api.peerCommand) return;
    api.peerCommand('dm-status').then(function (r) {
      if (r && r.ok) { dmUnread = Math.max(0, Number(r.unread) || 0); applyUnread(); }
    }).catch(function () {});
  }, 2500);

  /* ---------------- 右键菜单交给主进程 ---------------- */
  Q.menu = {
    // 原生菜单不经过页面，探头动画在这里没有「关掉」的时机，
    // 一歪就是永久的（动画 fill 是 both），索性不要
    open: function () { if (api) api.ctxmenu(); }
  };

  /* 单击：有未读时先看消息，否则打开原来的对话面板（双击还是蹦一下） */
  Q.oneKeyFlow = function () {
    if (unreadCount > 0 && api && api.openPeerPanel) {
      try { api.openPeerPanel(); } catch (e) {}
      return;
    }
    if (Q.chatPanel) Q.chatPanel.open();
    else Q.mascot.say('我还不会说话', 1800, false);
  };

  /* 双击：让浏览器答题（这是原来「点一下就开始答题」的位置） */
  Q.onDoubleTap = function () {
    runBrowserSolve();
    return true;   // 接管了，就别再只说一句「嘿嘿」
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

      // 计时牌是机器人的后代，指针事件会冒泡到 .qc-bot 上，
      // 那边一整套 tap 判定会顺手把聊天面板也打开（两个窗口抢焦点）。
      // 在 capture 阶段截住，机器人就当这次点击没发生。
      ['pointerdown', 'pointerup', 'pointercancel'].forEach(function (t) {
        badge.addEventListener(t, function (e) { e.stopPropagation(); }, true);
      });
    }

    if (api && api.onCmd) {
      api.onCmd(function (cmd) {
        if (!cmd) return;
        if (cmd.type === 'scale') {
          applyPetSize(cmd.value);
          return;
        }
        if (cmd.type === 'badge') {
          dmUnread = Math.max(0, Math.min(999, Math.round(Number(cmd.dm) || 0)));
          applyUnread();
          return;
        }
        if (cmd.type === 'perform') {
          const played = Q.motion.perform(cmd.id);
          if (!played) Q.mascot.say('等我忙完，再给你表演。',2400,false);
          // 用户主动点的表演才上行；origin=remote 是别人触发的，回传会形成镜像环
          if (played && cmd.origin !== 'remote' && Q.peer) {
            // 「随便来一个」没带 id，实际播了什么要看节点上记的 performance
            const el = Q.mascot.getEl && Q.mascot.getEl();
            const id = cmd.id || (el && el.dataset.performance);
            if (id) Q.peer.command({ action: 'act', id: id });
          }
          return;
        }
        if (cmd.type === 'solve') {
          runBrowserSolve();
          return;
        }
        if (cmd.type === 'chatCfg') {
          applyChatCfg(cmd);
          return;
        }
        if (cmd.type === 'mood') {
          if (!Q.mascot) return;
          if (cmd.name) Q.mascot.setMood(cmd.name, cmd.ms || 0);
          else if (Q.mascot.clearMood) Q.mascot.clearMood();
          return;
        }
        if (cmd.type === 'pull') {
          const node = Q.mascot && Q.mascot.getEl && Q.mascot.getEl();
          if (node) {
            if (cmd.dir) node.dataset.pull = cmd.dir;
            else delete node.dataset.pull;
          }
          return;
        }
        if (cmd.type === 'bubbleSide') {
          const node = Q.mascot && Q.mascot.getEl && Q.mascot.getEl();
          if (node) {
            if (cmd.dir) node.dataset.noteSide = cmd.dir;
            else delete node.dataset.noteSide;
          }
          return;
        }
        if (cmd.type === 'say') {
          const say = Q.mascot && (Q.mascot.sayRaw || Q.mascot.say);
          if (say) say.call(Q.mascot, cmd.text, cmd.ms || 6000, false);
          return;
        }
        /* 撤回：把还挂着的那句泡收掉，别让「已撤回」的话继续挂在头顶 */
        if (cmd.type === 'bubbleClear') {
          const b = el.querySelector('.qc-bot-bubble');
          if (b) delete b.dataset.show;
          return;
        }
        /* 我的木牌：设置里改完 / 托盘菜单点完，主进程推过来 */
        if (cmd.type === 'note') {
          applyNote(cmd.text);
          return;
        }
        if (cmd.type === 'hop') {
          if (Q.mascot) Q.mascot.hop();
          return;
        }
        if (cmd.type === 'prepWalk') {
          Q.motion?.cancel(Q.mascot.getEl());
          // 走过去之前把面板收起来，不然它会压着便签
          if (Q.chatPanel && Q.chatPanel.isOpen && Q.chatPanel.isOpen()) Q.chatPanel.close();
          if (Q.wardrobePanel && Q.wardrobePanel.isOpen && Q.wardrobePanel.isOpen()) Q.wardrobePanel.close();
          return;
        }
        if (cmd.type === 'ghost') {
          /* 访客层要在覆盖层里放「我的替身」做击掌，本体得先让位。
             万一对面崩了没发恢复命令，ms 到点自动回来。 */
          clearTimeout(ghostTimer);
          el.style.opacity = cmd.on ? '0' : '';
          el.style.pointerEvents = cmd.on ? 'none' : '';
          if (cmd.on) {
            ghostTimer = setTimeout(function () {
              el.style.opacity = '';
              el.style.pointerEvents = '';
            }, Number(cmd.ms) || 3600);
          }
          return;
        }
        if (cmd.type === 'wardrobe') {
          if (Q.wardrobePanel) Q.wardrobePanel.open();
          return;
        }
        if (cmd.type === 'peer') {
          if (Q.peer) Q.peer.command(cmd);
          return;
        }
        if (cmd.type !== 'pomo') return;
        if (cmd.action === 'stop') { Q.pomo.stop(); return; }
        Q.pomo.start(cmd.min || 25, cmd.action === 'break');
      });
    }

  }

  /* ---------------- 闲聊 ---------------- */
  if (Q.chat) Q.chat.init();

  /* 桌宠大小：只缩放机器人本体（气泡、计时牌跟着它一起缩），
     主进程会按同一比例重算贴边边界和拖拽命中框。 */
  function applyPetSize(scale, sync) {
    const v = Math.max(0.7, Math.min(1, Number(scale) || 1));
    if (Q.S) Q.S.petScale = v;
    const node = Q.mascot && Q.mascot.getEl ? Q.mascot.getEl() : null;
    if (node) {
      node.style.transform = v === 1 ? '' : 'scale(' + v + ')';
      node.style.transformOrigin = '50% 100%';
    }
    if (sync !== false && api && api.setPetScale) api.setPetScale(v);
    return v;
  }
  Q.applyPetSize = applyPetSize;

  /* 说话频率由设置页决定：启动读一次，改完主进程会推过来 */
  function applyChatCfg(cfg) {
    if (!cfg) return;
    if (cfg.chatLevel != null) Q.S.chatLevel = Number(cfg.chatLevel);
    if (cfg.appLevel != null && Q.chat && Q.chat.setAppLevel) Q.chat.setAppLevel(Number(cfg.appLevel));
    if (cfg.answerHotkey != null) Q.S.answerHotkey = String(cfg.answerHotkey);
    if (cfg.petScale != null) applyPetSize(cfg.petScale);
    if (cfg.peerNote != null) applyNote(cfg.peerNote);
  }

  /* 自己桌宠旁边的木牌：写的是「我」的留言，让别人知道我去干嘛了。 */
  function applyNote(text) {
    if (!Q.peerExtra) return;
    Q.peerExtra.setSign(el, text);
  }
  if (api && api.getConfig) api.getConfig().then(applyChatCfg).catch(function () {});

  /* 把 Accelerator 写得像人话，气泡里带一句「按 Ctrl+Alt+A」 */
  function keyText() {
    const a = String((Q.S && Q.S.answerHotkey) || '');
    if (!a) return '';
    return a.replace('CommandOrControl', 'Ctrl').replace('Command', 'Cmd').replace(/\+/g, '+');
  }

  /* 前台换了软件：主进程推过来，这里只负责转给话术调度 */
  if (api && api.onApp) {
    api.onApp(function (info) {
      if (!info || !info.key) return;
      if (Q.chat && Q.chat.appSay) Q.chat.appSay(info.key);
    });
  }

  /* ---------------- 浏览器桥 ---------------- */
  let bridgeOn = false;
  let page = null;
  let lastQuizAsk = 0;
  /* 每收到一条结果就 +1。用来判断「等应答的这段时间里有没有结果先到」：
     失败时页面脚本是同步跑完的，结果可能比应答还早，不能被后面的
     「正在读题…」覆盖掉，否则界面就永远停在读题状态。 */
  let resultSeq = 0;

  function say(text, ms) {
    if (Q.mascot && Q.mascot.say) Q.mascot.say(text, ms || 5000, false);
  }

  /* 和网页里那套一模一样的「收工」：绿头 + 对勾 + 盖章 + 可点的详情气泡 */
  function setBot(state) {
    if (Q.mascot && Q.mascot.setState) Q.mascot.setState(state);
  }
  function settle(ms) {
    if (Q.mascot && Q.mascot.settleAfter) Q.mascot.settleAfter(ms);
  }
  function sayClick(text, ms) {
    if (Q.mascot && Q.mascot.say) Q.mascot.say(text, ms == null ? 0 : ms, true);
  }

  /* 页面刷新/脚本被卸载时不会有人回结果，别让它一直卡在「思考」 */
  let solveTimer = null;
  function touchSolveWatch() {
    if (solveTimer) clearTimeout(solveTimer);
    // 旧版页面脚本没有结果通道，等短一点，早点告诉用户去刷新
    const oldExt = page && page.quiz && !page.v;
    solveTimer = setTimeout(function () {
      solveTimer = null;
      if (!Q.mascot || !Q.mascot.getState || Q.mascot.getState() !== 'thinking') return;
      setBot('warn');
      say(oldExt ? '没收到完成消息：扩展还是旧版，去扩展页点 ↻ 再刷新这页' : '这页太久没回消息，可能刷新了，再按一次', 7200);
      settle(9000);
    }, oldExt ? 100000 : 180000);
  }
  function endSolveWatch() {
    if (solveTimer) clearTimeout(solveTimer);
    solveTimer = null;
  }

  /* 结果消息偶尔会丢（扩展没刷新 / service worker 刚醒）。
     页面快照里有「这页做了几题」，拿它当第二个信号，别一直卡在思考态。 */
  let solveMark = null;

  function markSolveStart() {
    const q = page && page.quiz;
    solveMark = {
      at: Date.now(),
      url: (page && page.url) || '',
      done: q ? Number(q.done) || 0 : 0,
      count: q ? Number(q.count) || 0 : 0
    };
  }

  function clearSolveMark() {
    solveMark = null;
  }

  function finishFromPage(n) {
    solveMark = null;
    endSolveWatch();
    setBot('done');
    sayClick('这页 ' + n + ' 题好了，点这里核对', 0);
    if (Q.mascot && Q.mascot.hop) Q.mascot.hop();
    settle(7000);
  }

  /* 翻页就按新页重新算；同一页要看到 done 从少变多，避免把旧答案当成刚做完 */
  function maybeFinishFromPage(p) {
    if (!solveMark || !p || !p.quiz) return;

    if (p.url !== solveMark.url) {
      solveMark.url = p.url;
      solveMark.at = Date.now();
      solveMark.done = 0;
      solveMark.count = Number(p.quiz.count) || 0;
      return;
    }

    const count = Number(p.quiz.count) || 0;
    const done = Number(p.quiz.done) || 0;
    if (!count || done < count) return;
    // 页面重载 / 重新作答会把 done 打回 0，重新起算，别拿旧进度当完成
    if (done < solveMark.done) {
      solveMark.done = done;
      solveMark.at = Date.now();
      return;
    }
    if (done <= solveMark.done && solveMark.done >= count) return;
    if (Date.now() - solveMark.at < 2500) return;
    if (Q.mascot && Q.mascot.getState && Q.mascot.getState() !== 'thinking') {
      solveMark = null;
      return;
    }

    finishFromPage(count);
  }

  /* 点详情：真正的答案在浏览器面板里，把浏览器叫到前台再打开它 */
  Q.bubbleAction = function () {
    if (Q.mascot && Q.mascot.say) Q.mascot.say('', 0, false);
    if (!bridgeOn || !api || !api.bridgeCmd) {
      say('浏览器没连上，看不到详情', 3200);
      return;
    }
    say('详情在浏览器面板里，我把它叫到前面', 2400);
    try {
      const p = api.bridgeCmd('panel-open');
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  };

  /* 让扩展去答题：这里只说一句，活是扩展干的 */
  async function runBrowserSolve() {
    if (!api || !api.bridgeSolve) return false;

    if (!bridgeOn) {
      setBot('error');
      say('浏览器还没连上，先把扩展装上', 4200);
      settle(6000);
      return false;
    }

    setBot('thinking');
    say('这就去看看这页', 1800);
    markSolveStart();

    const seqBefore = resultSeq;
    let r;
    try {
      r = await api.bridgeSolve();
    } catch (e) {
      r = { ok: false, error: String((e && e.message) || e) };
    }

    // 等待期间已经有结果了（可能早就答完/报错了），别用「正在读题」把它盖掉
    if (resultSeq !== seqBefore) return true;

    if (r && r.ok) {
      setBot('thinking');
      // 截图模式：桥先回 ok，真正结果要等截完 + 视觉模型
      if (r.data && r.data.shot) {
        say('正在截图，等我看看这页', 0);
      } else {
        say('正在读题…', 0);
      }
      touchSolveWatch();
      return true;
    }

    setBot('error');
    clearSolveMark();
    const why = String((r && r.error) || '');
    if (why === 'offline') say('浏览器那边断了，等一下再按', 4000);
    else if (why === 'no-content-script') say('这页装不上脚本，刷新一下页面再叫我', 5200);
    else if (why === 'timeout') say('题目有点多，我还在想', 4200);
    else say('没办成，扩展可能没加载好', 4200);
    settle(7000);
    return false;
  }
  Q.runBrowserSolve = runBrowserSolve;

  if (api && api.onBridge) {
    api.onBridge(function (s) {
      const was = bridgeOn;
      bridgeOn = !!(s && s.connected);
      if (bridgeOn && !was) {
        // 连上了别吵，等它自己发现页面
        page = s.page || page;
      }
    });
  }

  if (api && api.onPage) {
    api.onPage(function (p) {
      page = p || page;
      maybeFinishFromPage(page);
      // 发现这页有题，问一句「要不要我答」，同一个页面三分钟内不重复问
      const q = page && page.quiz;
      if (!q || !q.count) return;
      // 正在答题时别插一句「要不要我答」，会把「正在填入」顶掉
      if (Q.mascot && Q.mascot.getState && Q.mascot.getState() === 'thinking') return;
      const now = Date.now();
      if (now - lastQuizAsk < 180000) return;
      if (!bridgeOn || (Q.isBusy && Q.isBusy())) return;
      lastQuizAsk = now;
      setTimeout(function () {
        if (!Q.mascot || !Q.mascot.say) return;
        Q.mascot.setMood && Q.mascot.setMood('peek', 1600);
        const k = keyText();
        say('这页有 ' + q.count + ' 道题，' + (k ? '按 ' + k + ' 或 ' : '') + '双击我', 6500);
      }, 900);
    });
  }

  /* 答题结果：网页机器人让位之后，这里就是那个机器人——
     进度、绿勾、盖章、可点的详情，一样不少 */
  if (api && api.onResult) {
    api.onResult(function (r) {
      if (!r) return;
      resultSeq++;

      // 过程播报：读到几题 / 正在填
      if (r.stage === 'read') {
        touchSolveWatch();
        setBot('thinking');
        say(r.note || ('读到 ' + r.count + ' 题，作答中…'), 0);
        return;
      }
      if (r.stage === 'filling') {
        touchSolveWatch();
        setBot('thinking');
        say('正在填入 ' + r.count + ' 题…', 0);
        return;
      }

      // 有最终结果了，拆掉超时保险和页面兜底
      endSolveWatch();
      clearSolveMark();

      /* 截图答题：答案是一段文字，没法自动填，全文在浏览器面板里 */
      if (r.shot) {
        if (r.ok) {
          setBot('done');
          sayClick('截图答案好了，点这里看', 0);
          if (Q.mascot && Q.mascot.hop) Q.mascot.hop();
          settle(12000);
        } else {
          setBot('error');
          say('截图没成功：' + String(r.error || '').slice(0, 18), 8000);
          settle(9000);
        }
        return;
      }

      // 整卷的收尾（连续做题自己的结算）
      if (r.chain === 'done') {
        setBot('done');
        sayClick(r.message || '全部做完，点这里核对', 0);
        if (Q.mascot && Q.mascot.hop) Q.mascot.hop();
        settle(7000);
        return;
      }
      if (r.chain === 'stopped') {
        setBot('idle');
        say(r.message || '好，先停在这儿', 4200);
        return;
      }
      if (r.chain === 'warn' || r.chain === 'error') {
        setBot(r.chain === 'warn' ? 'warn' : 'error');
        say(r.message || '先停在这儿了', 7000);
        settle(8000);
        return;
      }

      if (r.ok) {
        const n = Number(r.filled != null ? r.filled : r.answered) || 0;
        const conflict = Number(r.conflict) || 0;

        if (r.already) {
          setBot('done');
          sayClick('这页已经答过了，点这里看答案', 0);
        } else if (r.code) {
          setBot(r.filled ? 'done' : 'warn');
          sayClick(
            r.filled ? '代码写进去了，点这里核对' : '代码算好了，但没写进编辑器，点这里看',
            0
          );
        } else if (r.fromChain) {
          setBot('done');
          say('这页 ' + n + ' 题好了，接着翻', 3800);
        } else if (r.failed) {
          setBot('warn');
          sayClick('已填 ' + n + '/' + (r.total || n) + '，' + r.failed + ' 题需手动', 0);
        } else if (r.filled) {
          setBot(conflict ? 'warn' : 'done');
          if (conflict && Q.mascot.setMood) Q.mascot.setMood('confused', 1900);
          sayClick(
            conflict
              ? '已填 ' + n + '/' + (r.total || n) + '，' + conflict + ' 题对不上，点这里核对'
              : '已填 ' + n + ' 题，点这里核对',
            0
          );
        } else {
          setBot(conflict ? 'warn' : 'done');
          if (conflict && Q.mascot.setMood) Q.mascot.setMood('confused', 1900);
          sayClick(
            conflict
              ? '答完 ' + n + ' 题，' + conflict + ' 题对不上，点这里看'
              : '答完 ' + n + ' 题，点这里看答案',
            0
          );
        }

        if (Q.mascot && Q.mascot.hop) Q.mascot.hop();
        settle(6000);
        return;
      }

      setBot('error');
      if (r.reason === 'no-question') {
        // 具体原因由页面给出（跨域框 / 没有答题框 / 只读…），点气泡看完整诊断
        sayClick((r.note || '这页没认出题目') + '，点这里看诊断', 0);
        settle(12000);
      } else if (r.reason === 'no-answer') {
        say('这次没拿到答案，再试一下', 6000);
        settle(7000);
      } else if (r.reason === 'busy') {
        setBot('thinking');
        say('上一轮还在忙，等它做完再按', 5000);
        touchSolveWatch();
      } else if (r.reason === 'timeout') {
        setBot('warn');
        say('这轮太久没走完，可能被页面拦住了，再按一次试试', 7000);
        settle(8000);
      } else {
        say('答题出错了：' + String(r.error || '').slice(0, 16), 6000);
        settle(8000);
      }
    });
  }

  if (api && api.bridgeStatus) {
    api.bridgeStatus().then(function (s) {
      bridgeOn = !!(s && s.connected);
      page = (s && s.page) || null;
    }).catch(function () {});
  }

  /* ---------------- 拖拽 ---------------- */
  let dragging = false;
  let moved = false;
  let downX = 0;
  let downY = 0;
  let suppressClick = false;

  if (api && api.onDragFinished) api.onDragFinished(function () {
    dragging = false;
    delete el.dataset.dragging;
    interactive = false;
    api.setInteractive(false);
  });

  // 甩得太快会晕：跟扩展里 feedDrag 的判定一个量级
  let lastX = 0;
  let lastY = 0;
  let lastT = 0;
  let lastDizzy = 0;
  let dizzyTimer = null;

  Q.petDrag = function (e, phase) {
    if (phase === 'down') {
      if (e.button != null && e.button !== 0) return;
      dragging = true;
      moved = false;
      downX = e.screenX;
      downY = e.screenY;
      lastX = e.screenX;
      lastY = e.screenY;
      lastT = Date.now();
      // 注意：这里不要再调 setInteractive(true)。
      // 悬停时它已经是可交互状态，按下时再改窗口样式会打断指针捕获
      if (api) api.dragStart(e.screenX, e.screenY);
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }

    if (phase === 'move') {
      if (!dragging) return;
      if (!moved && Math.hypot(e.screenX - downX, e.screenY - downY) < 4) return;
      moved = true;
      el.dataset.dragging = '1';
      if (api) api.dragMove(e.screenX, e.screenY);

      // 甩得越快越容易晕
      const now = Date.now();
      const dt = now - lastT;
      if (dt > 0 && dt < 140) {
        const v = Math.hypot(e.screenX - lastX, e.screenY - lastY) / dt;
        if (v > 2.2 && now - lastDizzy > 1600) {
          lastDizzy = now;
          if (Q.mascot.setMood) {
            // 先晕：自己接管收场，别用 setMood 的定时清除——
            // 那样会直接回正常脸，跳过「闭眼甩头」那一段
            Q.mascot.setMood('dizzy', 0);
            if (dizzyTimer) clearTimeout(dizzyTimer);
            dizzyTimer = setTimeout(function () {
              dizzyTimer = null;
              if (Q.mascot.dizzyOut) Q.mascot.dizzyOut();
              else if (Q.mascot.clearMood) Q.mascot.clearMood();
            }, 1400);
          }
        }
      }
      lastX = e.screenX;
      lastY = e.screenY;
      lastT = now;
      return;
    }

    if (phase === 'up') {
      if (!dragging) return;

      // pointercancel 不等于松手：窗口被系统挪动时会发这个事件。
      // 真的松手一定会跟一个 pointerup，所以这里先不结束，交给主进程超时兜底
      if (e.type === 'pointercancel') {
        if (api) api.dragCancel();
        return;
      }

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

  /* 把可点区域同步给主进程。窗口的穿透开关在主进程，它看不到 DOM，
     一旦 mouseleave 丢了就会一直以为「鼠标还在桌宠上」，
     整块 1008×450 的透明窗于是持续吃点击 —— 别的窗口就点不到了。
     主进程拿这个矩形 + 系统光标就能自己纠正。 */
  let petRectAt = 0;
  function reportHitRect(r) {
    const now = Date.now();
    if (now - petRectAt < 400) return;
    petRectAt = now;
    try { if (api.petHitRect) api.petHitRect({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }); } catch (e) {}
  }

  function syncHover(x, y) {
    const r = hitRect();
    reportHitRect(r);
    const on = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    if (on === interactive) return;
    interactive = on;
    if (api) api.setInteractive(on);
  }

  /* 可交互期间定期重报一次：气泡/面板的开关不会触发 mousemove，
     主进程手里的矩形要能跟着更新。 */
  setInterval(function () {
    if (interactive !== true) return;
    try { petRectAt = 0; reportHitRect(hitRect()); } catch (e) {}
  }, 700);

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

  // 衣橱与桌宠共享穿搭；只在用户换装时播放动作和台词。
  let lastDressLine = 0;
  function syncOutfit(data, feedback) {
    if (!data) return;
    const changed = (data.wear && JSON.stringify(data.wear)!==JSON.stringify(Q.mascot.getWear())) || (data.skin && data.skin!==Q.mascot.getEl()?.dataset.skin);
    if(changed) Q.motion?.cancel(Q.mascot.getEl());
    if (data.wear) Q.mascot.setWear(data.wear, {save:false});
    if (data.skin) Q.mascot.setSkin(data.skin);
    api?.outfitBounds?.(Q.mascot.getWear());
    if (feedback && Date.now()-lastDressLine>1200) {
      lastDressLine=Date.now();
      const lines=data.wear?.outfit==='sailor'?['船长，今天去哪里？','准备出发，风向刚刚好。']:data.wear?.hat==='crown'?['今天也是闪闪发光的一天。','小皇冠戴好啦！']:['这一套，我喜欢。','换个心情，继续陪你。','整理一下衣角，出发！','今天的穿搭由你决定。'];
      const themed = {
        chef: ['今天的菜单：开心加倍。','小厨师准备开工啦！'],
        pirate: ['船员集合，向快乐出发！','今天的宝藏，就是陪着你。'],
        frog: ['下雨也有好心情。','呱，雨天出门记得带伞。'],
        sleepcap: ['晚安模式，轻轻陪着你。','星星和我，都准备好啦。'],
        pumpkin: ['不给糖，就卖个萌。','南瓜灯亮起来啦！'],
        cowboy: ['帽檐压低，冒险开始。','西部小机器人，报到！'],
        leaf: ['今天也要长高一点点。','头上发芽，心情开花。'],
        captain: ['航向已定，陪你出发。','新的旅程，新的好心情。']
      }[data.wear?.hat] || lines;
      if (!Q.motion?.perform()) {
        if(Q.mascot.getState()==='idle' && Q.mascot.getEl().dataset.focus!=='1')Q.mascot.say(themed[Math.floor(Math.random()*themed.length)],3500,false);
      }
    }
  }
  api?.outfitBounds?.(Q.mascot.getWear());
  Q.motion?.start();
  if (api?.onWardrobeChanged) api.onWardrobeChanged(data=>syncOutfit(data,true));
  window.addEventListener('storage', e=>{
    if(e.key!=='qc.pet.store')return;
    try {const s=JSON.parse(e.newValue||'{}');syncOutfit({wear:s.botWear,skin:s.botSkin},false);}catch(_){}
  });

  /* ---------------- 打个招呼，确认它活着 ---------------- */
  setTimeout(function () {
    // 第一次启动才说话；之后交给 82-chat 的闲时调度，免得每次开都喊一句
    if (localStorage.getItem('qc.pet.greeted')) return;
    localStorage.setItem('qc.pet.greeted', '1');
    Q.mascot.say('我到桌面上了', 2600, false);
  }, 500);
})();
