/* ============================================================
 * 答题助手 QuizCopilot — 启动、快捷键、一键解题、消息路由
 * 文件：content/90-main.js
 * ============================================================ */
(() => {
  const Q = (window.__QC = window.__QC || {});
  if (Q.__booted) return;
  Q.__booted = true;

  const { S, extractAll, openPanel, togglePanel, render, solve, fillAll, noQuestionHint, diagnose } = Q;

  let flowBusy = false;
  let flowTimer = null;

  /* 卡死保险：页面可能被别的脚本抢走事件、模型也可能一直不回。
     超过 2 分钟没有任何进展，就明确告诉桌宠「这轮没走完」，
     而不是让它一直转圈。 */
  function armFlowWatch() {
    if (flowTimer) clearTimeout(flowTimer);
    flowTimer = setTimeout(() => {
      flowTimer = null;
      if (!flowBusy) return;
      flowBusy = false;
      reportResult({ ok: false, reason: 'timeout' });
    }, 120000);
  }

  function clearFlowWatch() {
    if (flowTimer) {
      clearTimeout(flowTimer);
      flowTimer = null;
    }
  }

  /* 结果回传：网页里的小机器人被桌宠接管后会藏起来，
     完成情况只能靠这条消息告诉桌宠，别让用户干等 */
  function reportResult(r) {
    try {
      chrome.runtime.sendMessage(
        {
          type: 'QC_RESULT',
          result: Object.assign(
            { url: location.href, title: document.title, at: Date.now() },
            r || {}
          )
        },
        () => {
          // 后台可能没醒 / 扩展刚重载，读一下 lastError 免得控制台报红
          try { void chrome.runtime.lastError; } catch (e) {}
        }
      );
    } catch (e) {}
    // 有进展就把卡死保险往后推
    if (flowBusy) armFlowWatch();
  }
  Q.reportResult = reportResult;

  /* 编程题没有「下一页」，autoPage 对它无效。
     以前这里直接进 chain，chain 又提前 return，结果既不做题也不回报，
     桌宠就一直停在「做题中」。 */
  function shouldChain() {
    if (!S.autoPage || !Q.chain) return false;
    return !(Q.pageKind && Q.pageKind() === 'code-judge');
  }
  Q.shouldChain = shouldChain;

  /* ---------- 一键解题：读题 → 作答 →（自动填开着时）填入 ---------- */
  /* 「自动填」开着：点完直接把答案写进页面。
     关着：只算出答案，弹个气泡提示可以看详情。 */
  async function oneKeyFlow(opts) {
    const bot = Q.mascot;
    if (!bot) return;
    const fromChain = !!(opts && opts.from === 'chain');
    const forceSingle = !!(opts && opts.single);

    // 连续模式跑着的时候再点机器人 = 停下，别又叠一层
    if (!fromChain && Q.chain && Q.chain.isOn()) {
      Q.chain.stop();
      return;
    }

    // 「自动翻页」开着：点一下就走连续流程（chain 内部会再调回来，别递归）
    if (!fromChain && !forceSingle && S.autoPage && Q.chain) {
      if (shouldChain()) {
        Q.chain.start();
        return;
      }
      // 编程题没有「下一页」这回事，别让 chain 把整页吞掉：
      // 这里直接落回单页流程，先把当前题做完
      bot.say('编程题不翻页，先做这页', 2400, false);
    }

    // 已经答完时，再点机器人 = 打开面板看答案
    const st = bot.getState();
    if ((st === 'done' || st === 'warn') && S.questions.length && !(opts && opts.redo)) {
      openPanel();
      render();
      // 桌宠那边还在等消息，别让它空等
      reportResult({
        ok: true,
        answered: S.questions.filter((q) => q.answer).length,
        filled: 0,
        total: S.questions.length,
        already: true,
        fromChain: fromChain
      });
      return;
    }
    if (flowBusy || S.busy) {
      reportResult({ ok: false, reason: 'busy', fromChain: fromChain });
      return;
    }

    flowBusy = true;
    armFlowWatch();
    S.diag = '';
    S.shotAnswer = '';
    S.error = '';
    try {
      bot.setState('thinking');
      bot.say('正在读题…', 0);
      render();

      const qs = extractAll();
      if (!qs.length) {
        bot.setState('error');
        // 气泡只说结论，具体原因放在面板里，别把一整段诊断塞进气泡
        const kind = Q.pageKind ? Q.pageKind() : 'generic';
        const brief = Q.noQuestionBrief ? Q.noQuestionBrief() : '这页没认出题目';
        bot.say(brief + '，点这里看原因', 9000, true);
        bot.settleAfter(10000);
        reportResult({ ok: false, reason: 'no-question', note: brief, kind: kind, fromChain: fromChain });
        return;
      }

      S.questions = qs;
      render();
      bot.say(`读到 ${qs.length} 题，作答中…`, 0);
      // 把提示挂在 read 阶段上，不要发明新 stage：旧版桌宠会把它当成最终结果
      const note =
        S.autoPage && Q.pageKind && Q.pageKind() === 'code-judge'
          ? '编程题没有下一页，只做当前题'
          : '';
      /* 不在读题成功后提示「有内嵌页读不到」：广告、嵌入视频都是跨域 iframe，
         这几乎等于每页都报警。真的读不到题时，noQuestionBrief 会说明。 */
      reportResult({ stage: 'read', count: qs.length, fromChain: fromChain, note: note });

      // 作答阶段先别自动填，把「填」留成独立一步，节奏才看得见
      await solve({ autoFill: false });

      if (S.error) {
        bot.setState('error');
        bot.say('作答失败：' + String(S.error).slice(0, 22), 6000, true);
        bot.settleAfter(7000);
        reportResult({ ok: false, reason: 'error', error: String(S.error).slice(0, 80), fromChain: fromChain });
        return;
      }

      const answered = S.questions.filter((q) => q.answer).length;
      const conflict = S.questions.filter((q) => q.conflict).length;
      if (!answered) {
        bot.setState('error');
        bot.say('没拿到答案', 6000, true);
        bot.settleAfter(7000);
        reportResult({ ok: false, reason: 'no-answer', fromChain: fromChain });
        return;
      }

      // 自动填开着 → 直接写进页面
      if (!S.autoFill) {
        bot.setState(conflict ? 'warn' : 'done');
        if (conflict) bot.setMood('confused', 1900);
        bot.say(conflict ? `答完 ${answered} 题，${conflict} 题与解析对不上` : `答完 ${answered} 题，点这里看答案`, 0, true);
        bot.settleAfter(4200);
        reportResult({ ok: true, answered: answered, conflict: conflict, filled: 0, total: answered, fromChain: fromChain });
        return;
      }

      bot.say(`正在填入 ${answered} 题…`, 0);
      reportResult({ stage: 'filling', count: answered, fromChain: fromChain });
      const st2 = fillAll() || { ok: 0, total: answered, fail: 0 };
      const total = st2.total || answered;

      if (st2.fail || conflict) {
        bot.setState('warn');
        if (conflict) bot.setMood('confused', 1900);
        bot.say(
          conflict
            ? `已填 ${st2.ok}/${total}，${conflict} 题与解析对不上`
            : `已填 ${st2.ok}/${total}，${st2.fail} 题需手动`,
          0,
          true
        );
        bot.settleAfter(4200);
      } else {
        bot.setState('done');
        bot.say(
          S.questions.some((q) => q.type === 'code') ? '代码写进去了，先跑一遍' : `已填 ${st2.ok} 题，点这里核对`,
          0,
          true
        );
        bot.settleAfter(4200);
      }
      reportResult({
        ok: true,
        answered: answered,
        conflict: conflict,
        filled: st2.ok,
        failed: st2.fail,
        total: total,
        code: S.questions.some((q) => q.type === 'code'),
        fromChain: fromChain
      });
    } catch (e) {
      bot.setState('error');
      bot.say(String((e && e.message) || e).slice(0, 30), 6000, true);
      bot.settleAfter(7000);
      reportResult({ ok: false, reason: 'exception', error: String((e && e.message) || e).slice(0, 80), fromChain: fromChain });
    } finally {
      flowBusy = false;
      clearFlowWatch();
    }
  }

  Q.oneKeyFlow = oneKeyFlow;
  Q.isBusy = () => flowBusy || S.busy;

  /* ---------- 两个开关的联动 ---------- */
  /* 连做必须把答案写进页面，否则翻页没有意义；所以不允许「翻页开、自动填关」这种组合 */
  Q.setAutoFill = (on) => {
    S.autoFill = !!on;
    if (!S.autoFill) S.autoPage = false;
    try {
      chrome.storage.sync.set({ autoFill: S.autoFill, autoPage: S.autoPage });
    } catch (e) {}
  };

  Q.setAutoPage = (on) => {
    S.autoPage = !!on;
    if (S.autoPage) S.autoFill = true;
    try {
      chrome.storage.sync.set({ autoFill: S.autoFill, autoPage: S.autoPage });
    } catch (e) {}
  };

  Q.setPageLimit = (n) => {
    const v = Math.max(1, Math.min(200, Math.round(Number(n) || 30)));
    S.pageLimit = v;
    try {
      chrome.storage.sync.set({ pageLimit: v });
    } catch (e) {}
  };

  /* ---------- 网页里的小机器人：桌宠在时让位 ---------- */
  /* 只藏不销毁：桌宠一断线，原样回来。设置里也能强行让它一直显示。 */
  function mascotWanted() {
    if (S.showFab === false) return false;
    if (S.hideWithBridge !== false && S.bridgeOn) return false;
    return true;
  }

  function applyMascot() {
    if (!Q.mascot) return;
    if (!mascotWanted()) {
      // 藏之前把气泡收掉，免得下次露面还挂着上一轮的结果
      try { Q.mascot.say('', 0, false); } catch (e) {}
      if (Q.mascot.getEl && Q.mascot.getEl()) Q.mascot.show(false);
      return;
    }
    Q.mascot.mount();
    if (Q.mascot.show) Q.mascot.show(true);
    // 重新挂载后计时牌是新的，把当前剩余时间补画上去
    if (Q.pomo && Q.pomo.repaint) Q.pomo.repaint();
  }
  Q.applyMascot = applyMascot;

  /* 页面刚加载时桥可能还没广播过来，主动问一次，避免先闪一下再消失 */
  function askBridge() {
    try {
      chrome.runtime.sendMessage({ type: 'QC_BRIDGE_STATE' }, (r) => {
        try { void chrome.runtime.lastError; } catch (e) {}
        S.bridgeOn = !!(r && r.on);
        applyMascot();
      });
    } catch (e) {
      applyMascot();
    }
  }
  /* 只在「以为桌宠还在」的时候复查：service worker 被系统回收时，
     断开广播可能发不出来，靠这个兜底把机器人放回来 */
  let bridgeWatchTimer = null;
  function watchBridge() {
    if (bridgeWatchTimer) return;
    bridgeWatchTimer = setInterval(() => {
      if (!S.bridgeOn) return;
      askBridge();
    }, 15000);
  }
  Q.watchBridge = watchBridge;
  Q.askBridge = askBridge;

  /* 气泡上那个「详情」：没读到题就把完整诊断摊开，读完题就直接看答案 */
  Q.bubbleAction = () => {
    if (!S.questions.length && !S.diag && diagnose) S.diag = diagnose();
    openPanel();
    render();
  };

  /* ---------- 来自后台 / 弹窗的消息 ---------- */
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'QC_TOGGLE_PANEL') {
      togglePanel();
      sendResponse({ ok: true, open: !!(S.panelEl && S.panelEl.isConnected) });
      return true;
    }

    /* 桌宠点「详情」用：只开不合，避免第二次点反而把面板关掉 */
    if (msg.type === 'QC_OPEN_PANEL') {
      openPanel();
      render();
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === 'QC_ONEKEY') {
      /* 先把应答发出去，再开始干活。
         顺序反过来会出竞态：抽不到题时 oneKeyFlow 是同步跑完的，
         结果消息会比应答更早到桌宠，随后被桌宠的「正在读题…」覆盖，
         界面就永远停在读题状态。 */
      sendResponse({ ok: true });
      setTimeout(() => { oneKeyFlow(); }, 0);
      return true;
    }

    if (msg.type === 'QC_PING') {
      sendResponse({ ok: true, hasPanel: !!(S.panelEl && S.panelEl.isConnected) });
      return true;
    }

    /* 桥用来判断这一帧有没有题：题目可能整个在跨域 iframe 里，
       顶层永远是 0，得靠各 frame 自己报数。 */
    if (msg.type === 'QC_COUNT') {
      let n = 0;
      try { n = extractAll().length; } catch (e) {}
      sendResponse({ n: n, top: window.top === window });
      return true;
    }

    /* 桌宠连上 / 断开：网页里的小机器人跟着让位或回来 */
    if (msg.type === 'QC_BRIDGE') {
      S.bridgeOn = !!msg.on;
      applyMascot();
      sendResponse({ ok: true, hidden: !mascotWanted() });
      return true;
    }

    /* 给桌宠桥用：报一下现在这一页是什么、有几道题 */
    if (msg.type === 'QC_PAGE_INFO') {
      const qs = S.questions || [];
      sendResponse({
        url: location.href,
        title: document.title,
        v: Q.VER,
        quiz: qs.length
          ? {
              count: qs.length,
              done: qs.filter((q) => String(q.answer || '').trim()).length,
              kind: qs.some((q) => q.type === 'code') ? 'code' : 'quiz'
            }
          : null,
        // 让桌宠设置页能显示「浏览器里现在是什么状态」，而不是只看本地缓存
        cfg: {
          autoFill: !!S.autoFill,
          autoPage: !!S.autoPage,
          pageLimit: Number(S.pageLimit) || 30,
          hideWithBridge: S.hideWithBridge !== false,
          showFab: S.showFab !== false
        },
        bridge: !!S.bridgeOn,
        busy: !!S.busy
      });
      return true;
    }

    if (msg.type === 'QC_START') {
      S.questions = extractAll();
      const n = S.questions.length;
      // 同样先应答再干活动，避免结果比应答先到
      sendResponse({ ok: true, count: n });
      setTimeout(() => {
        openPanel();
        render();
        if (S.questions.length) solve();
      }, 0);
      return true;
    }
  });

  /* ---------- 启动 ---------- */
  function boot() {
    try {
      chrome.storage.sync.get(
        { autoFill: true, showFab: true, botSkin: 'blue', selExplain: true, autoPage: false, pageLimit: 30, hideWithBridge: true, pomoCustom: 25, chatLevel: 2, botWear: null, copyFormat: 'plain' },
        (cfg) => {
        S.autoFill = !!cfg.autoFill;
        S.autoPage = !!cfg.autoPage;
        // 兼容老配置：出现「翻页开、填关」就按联动规则修正
        if (S.autoPage) S.autoFill = true;
        S.pageLimit = Number(cfg.pageLimit) || 30;
        S.hideWithBridge = cfg.hideWithBridge !== false;
        S.pomoCustom = Number(cfg.pomoCustom) || 25;
        S.chatLevel = cfg.chatLevel == null ? 2 : Number(cfg.chatLevel);
        S.copyFormat = cfg.copyFormat || 'plain';
        S.showFab = cfg.showFab !== false;
        S.selExplain = cfg.selExplain !== false;
        S.skin = cfg.botSkin || 'blue';
        // 换装要在 mount 之前塞进 S，mount 时会照着它把 data-* 写上去
        if (cfg.botWear && typeof cfg.botWear === 'object') S.botWear = cfg.botWear;

        /* 子框架里只干活、不摆 UI。
           题目在跨域 iframe 里时，桥会往所有 frame 注入脚本，靠这一行
           避免广告框里也长出一个机器人。真有题目的框照常挂。 */
        if (window.top !== window) {
          let n = 0;
          try { n = extractAll().length; } catch (e) {}
          if (!n) return;
        }

        if (Q.mascot && Q.mascot.setSkin) Q.mascot.setSkin(S.skin);
        if (Q.menu && Q.menu.mount) Q.menu.mount();
        if (Q.pomo && Q.pomo.init) Q.pomo.init();
        if (Q.sel && Q.sel.init) Q.sel.init();
        if (Q.chat && Q.chat.init) Q.chat.init();
        // 先问桌宠在不在，再决定挂不挂机器人，避免先闪一下再消失
        askBridge();
        watchBridge();
        // 上一页刚点过「下一页」的话，这里接着做
        if (Q.chain && Q.chain.resume) setTimeout(() => Q.chain.resume(), 500);
      });
    } catch (e) {}

    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') return;
        if (changes.autoFill || changes.autoPage) {
          if (changes.autoFill) S.autoFill = !!changes.autoFill.newValue;
          if (changes.autoPage) S.autoPage = !!changes.autoPage.newValue;
          // 无论从哪个入口改，最后都收敛到「翻页开 → 填一定开」
          if (S.autoPage) S.autoFill = true;
          if (!S.autoFill) S.autoPage = false;
        }
        if (changes.pageLimit) S.pageLimit = Number(changes.pageLimit.newValue) || 30;
        if (changes.hideWithBridge) {
          S.hideWithBridge = changes.hideWithBridge.newValue !== false;
          applyMascot();
        }
        if (changes.pomoCustom) S.pomoCustom = Number(changes.pomoCustom.newValue) || 25;
        if (changes.chatLevel) S.chatLevel = changes.chatLevel.newValue == null ? 2 : Number(changes.chatLevel.newValue);
        if (changes.copyFormat) S.copyFormat = changes.copyFormat.newValue || 'plain';
        if (changes.selExplain) S.selExplain = changes.selExplain.newValue !== false;
        if (changes.botSkin) {
          S.skin = changes.botSkin.newValue || 'blue';
          if (Q.mascot && Q.mascot.setSkin) Q.mascot.setSkin(S.skin);
        }
        if (changes.showFab) {
          S.showFab = changes.showFab.newValue !== false;
          applyMascot();
          // 重新挂载后计时牌是新的，把当前剩余时间补画上去
          if (Q.pomo && Q.pomo.repaint) Q.pomo.repaint();
        }
      });
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
