/* ============================================================
 * 答题助手 QuizCopilot — 基础工具：常量、DOM 小工具、共享状态
 * 文件：content/00-core.js
 * 说明：挂在 window.__QC 上，与其它模块共享；content script 的隔离环境，页面看不到
 * ============================================================ */
(() => {
  const Q = (window.__QC = window.__QC || {});

  const HOST_ID = 'quiz-copilot-host';
  const LETTERS = 'ABCDEFGHIJ';

  /* 运行时版本号：直接读 manifest，不会和打包版本脱节 */
  let VER = '?';
  try {
    VER = chrome.runtime.getManifest().version;
  } catch (e) {}
  try {
    console.info('[答题助手] 已加载 v' + VER);
  } catch (e) {}

  const S = {
    questions: [],
    result: [],
    hostEl: null,
    shadow: null,
    panelEl: null,
    fabEl: null,
    busy: false,
    status: '',
    error: '',
    autoFill: false,
    autoPage: false,
    pageLimit: 30,
    hideWithBridge: true,   // 桌宠连着时不再显示网页里的小机器人
    bridgeOn: false,        // 桌宠的浏览器桥是否连着
    pomoCustom: 25,
    chatLevel: 2,
    botWear: { hat: 'none', ears: 'none', neck: 'none' },
    showFab: true,
    diag: '',
    shotAnswer: '',   // 截图答题的答案全文（面板里显示）
    lastUsage: null,
    skin: 'blue',
    selExplain: true,
    explain: null,   // 划词解释的结果：{ src, body, loading, error }
    copyFormat: 'plain', // 复制答案的格式：plain / reason / md
    pomo: null       // 番茄钟：{ end, total, timer }
  };

  /* ============================================================
   * 一、基础工具
   * ============================================================ */

  const norm = (s) => (s == null ? '' : String(s)).replace(/\u00a0/g, ' ').replace(/\r/g, '');
  const squash = (s) =>
    norm(s)
      .replace(/[ \t\u3000]+/g, ' ')
      .replace(/\n[ \t]*/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  const oneLine = (s) => squash(s).replace(/\n+/g, ' ').trim();

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    return true;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ============================================================
   * 文本读取：兼容「正文不在 DOM 里」的页面
   * D2L Brightspace 把题干和选项放在 <d2l-html-block html="..."> 的属性里，
   * 内容渲染在 shadow DOM 中，innerText / textContent 读出来是空的。
   * 这类页面上直接取文本会得到 0 道题，所以统一走 textOf()。
   * ============================================================ */
  function htmlToText(raw) {
    const s = String(raw == null ? '' : raw);
    if (!s) return '';
    try {
      const doc = new DOMParser().parseFromString(s, 'text/html');
      return (doc.body && doc.body.textContent) || '';
    } catch (e) {
      return s.replace(/<[^>]*>/g, ' ');
    }
  }

  /* 把子树里所有 d2l-html-block 的属性正文取出来（按 DOM 顺序） */
  function attrTextOf(el) {
    if (!el || !el.querySelectorAll) return '';
    const parts = [];
    let self = '';
    try {
      if (el.tagName === 'D2L-HTML-BLOCK' && el.hasAttribute('html')) {
        self = htmlToText(el.getAttribute('html'));
      }
    } catch (e) {}
    if (self) parts.push(self);

    const base = squash((() => {
      try { return el.innerText || el.textContent || ''; } catch (e) { return ''; }
    })());

    let blocks = [];
    try {
      blocks = el.querySelectorAll('d2l-html-block[html]');
    } catch (e) {}
    for (const b of blocks) {
      let t = '';
      try { t = htmlToText(b.getAttribute('html')); } catch (e) {}
      const tn = squash(t);
      // 已经出现在 innerText 里的就别重复拼一遍
      if (tn && base.indexOf(tn) === -1) parts.push(t);
    }
    return parts.join('\n');
  }

  function textOf(el) {
    if (!el) return '';
    /* ShadowRoot 没有 innerText：用子节点的可见文字拼一份，
       这样「题干 + 选项」还是按行分开的，扣选项时才不会粘成一坨。 */
    if (el.nodeType === 11) {
      let out = '';
      try {
        for (const c of el.childNodes) {
          if (c.nodeType !== 1) continue;
          out += (c.innerText || c.textContent || '') + '\n';
        }
      } catch (e) {}
      return out;
    }
    let base = '';
    try {
      base = el.innerText || '';
    } catch (e) {}
    if (!base) {
      try { base = el.textContent || ''; } catch (e) {}
    }
    const extra = attrTextOf(el);
    if (!extra) return base;
    return base ? base + '\n' + extra : extra;
  }

  /* 往上一层：普通元素走 parentElement；ShadowRoot 直接子节点回到 shadow root；
     shadow root 再往上回到它的宿主元素（这样还能继续读到宿主外面的题干） */
  function upNode(node) {
    if (!node) return null;
    if (node.nodeType === 11) return node.host || null;
    if (node.parentElement) return node.parentElement;
    const p = node.parentNode;
    if (p && p.nodeType === 11) return p;
    return null;
  }

  /* 主文档 + 同源 iframe 文档 + 开放的 shadow root（Web Component 里的题目） */
  function allDocs() {
    const docs = [];
    const seen = new Set();
    /* 嵌套深度放到 8 是为了兼容 LMS 的「课程页 → 工具页 → 题目页」多层框，
       但要设个总数上限：广告位那种几十个框的页面不能每次都遍历一遍。 */
    const MAX_DOCS = 24;

    const walk = (node, depth) => {
      if (!node || seen.has(node) || depth > 8 || docs.length >= MAX_DOCS) return;
      seen.add(node);
      docs.push(node);

      let frames = [];
      try {
        frames = node.querySelectorAll('iframe, frame');
      } catch (e) {}
      for (const f of frames) {
        let d = null;
        try {
          d = f.contentDocument;
        } catch (e) {
          d = null;
        }
        if (d) walk(d, depth + 1);
      }

      /* shadow root 里的内容 querySelectorAll 穿不过去，得自己走一遍。
         自己面板/机器人的 shadow 要跳过，否则会把 UI 当成题目。 */
      let all = [];
      try {
        all = node.querySelectorAll('*');
      } catch (e) {}
      for (const el of all) {
        if (docs.length >= MAX_DOCS) break;
        let sr = null;
        try { sr = el.shadowRoot; } catch (e) { sr = null; }
        if (!sr || seen.has(sr)) continue;
        try {
          if (el.id === HOST_ID || el.closest('#' + HOST_ID)) continue;
        } catch (e) {}
        walk(sr, depth + 1);
      }
    };
    walk(document, 0);
    return docs;
  }

  function countFrames() {
    let total = 0;
    let readable = 0;
    for (const doc of allDocs()) {
      try {
        const fs = doc.querySelectorAll('iframe, frame');
        total += fs.length;
        for (const f of fs) {
          try {
            if (f.contentDocument) readable++;
          } catch (e) {}
        }
      } catch (e) {}
    }
    return { total, readable };
  }

  function commonAncestor(nodes) {    if (!nodes || !nodes.length) return null;
    let path = [];
    let p = nodes[0].parentElement;
    while (p) {
      path.push(p);
      p = p.parentElement;
    }
    for (let i = 1; i < nodes.length; i++) {
      const set = new Set();
      let q = nodes[i].parentElement;
      while (q) {
        set.add(q);
        q = q.parentElement;
      }
      path = path.filter((el) => set.has(el));
      if (!path.length) return null;
    }
    return path[0] || null;
  }

  const OPT_CTRL_SEL = 'input[type="radio"],input[type="checkbox"]';

  /* 就近的"选项箱"：从这个控件往上，第一个包含 >= 2 个同类控件的容器。
     Moodle 给每个选项单独起名，靠它把散落的选项并回同一题。 */
  function nearestOptionBox(el) {
    const doc = el.ownerDocument || document;
    let p = el.parentElement;
    let tooBig = null;
    for (let i = 0; i < 6 && p; i++) {
      if (p === doc.body || p === doc.documentElement) break;
      const n = p.querySelectorAll(OPT_CTRL_SEL).length;
      if (n >= 2) {
        const t = squash(p.innerText || '');
        // 容器文本太长说明已经跨到整份试卷了，不要合并
        if (t.length <= 2000) return p;
        if (!tooBig) tooBig = p;
        break;
      }
      p = p.parentElement;
    }
    return tooBig || el.parentElement || el;
  }

  /* ============================================================
   * 二、题目识别 —— 方案 A：表单控件（radio / checkbox）
   * ============================================================ */


  // 从别的模块挪过来的两个常量：多个模块都要用，放这里最省事
  const BLANK_MARK = /(_{2,}|＿{2,}|（\s{0,4}）|\(\s{0,4}\))/;
  const TYPE_CN = { single: '单选', multi: '多选', judge: '判断', blank: '填空', match: '匹配', matrix: '表格', essay: '论述', code: '编程' };

  Object.assign(Q, { HOST_ID, LETTERS, VER, S, norm, squash, oneLine, isVisible, esc, allDocs, countFrames, commonAncestor, OPT_CTRL_SEL, nearestOptionBox, BLANK_MARK, TYPE_CN, textOf, htmlToText, upNode });
})();
