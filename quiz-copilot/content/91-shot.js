/* ============================================================
 * 答题助手 QuizCopilot — 截图答题
 * 文件：content/91-shot.js
 * 说明：网页读不出字（跨域框 / 画布 / 自定义组件）时，桥会改成截图 + 视觉模型。
 *       这里只负责三件事：量页面能滚多远、按指令滚、把答案显示到面板里。
 * ============================================================ */
(() => {
  const Q = (window.__QC = window.__QC || {});
  const S = Q.S;
  if (!S) return;

  const scrollEl = () => document.scrollingElement || document.documentElement;
  let savedY = 0;

  function hideOwnUi(hide) {
    try {
      const host = document.getElementById(Q.HOST_ID);
      // 用 visibility 而不是 display：不改变布局，滚动位置不会跳
      if (host) host.style.visibility = hide ? 'hidden' : '';
    } catch (e) {}
  }

  function scrollTopNow() {
    try {
      return window.scrollY || scrollEl().scrollTop || 0;
    } catch (e) {
      return 0;
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'QC_SHOT_PREP') {
      savedY = scrollTopNow();
      hideOwnUi(true);
      const se = scrollEl();
      sendResponse({
        y: savedY,
        vh: window.innerHeight,
        max: Math.max(0, (se.scrollHeight || 0) - window.innerHeight)
      });
      return true;
    }

    if (msg.type === 'QC_SHOT_SCROLL') {
      const y = Math.max(0, Number(msg.y) || 0);
      try {
        window.scrollTo(0, y);
      } catch (e) {
        try { scrollEl().scrollTop = y; } catch (e2) {}
      }
      // 等一帧，别拍到滚动中间态
      setTimeout(() => sendResponse({ y: scrollTopNow() }), 90);
      return true;
    }

    if (msg.type === 'QC_SHOT_DONE') {
      try {
        window.scrollTo(0, savedY);
      } catch (e) {}
      hideOwnUi(false);
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === 'QC_SHOT_ANSWER') {
      S.shotAnswer = String(msg.text || '');
      S.questions = [];
      S.diag = '';
      try {
        if (Q.openPanel) Q.openPanel();
        if (Q.render) Q.render();
      } catch (e) {}
      sendResponse({ ok: true });
      return true;
    }
  });
})();
