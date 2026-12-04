// ==UserScript==
// @name         WebState Probe - 网页可写性诊断
// @namespace    quiz-copilot/probe
// @version      1.0.0
// @description  读取当前页面结构，诊断「能读到题目但写不进去」的原因：跨域 iframe / Shadow DOM / 富文本编辑器 / 受控组件 / canvas 渲染 / 只读锁定
// @match        *://*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/* ============================================================
 * WebState Probe v1.0.0
 * ------------------------------------------------------------
 * 做什么：扫描当前页面，列出所有「理论上可以输入的地方」，标记它们的
 *        可写性障碍，并给出一份结论清单（哪一条最可能是你写不进去的原因）。
 *
 * 不做什么：不提交任何表单、不点击任何按钮、不改页面内容。
 *          唯一的写操作在你手动点「试写测试」时发生，且 300ms 后还原。
 *
 * 用法 A（推荐）：Tampermonkey 安装本文件 -> 页面右下角出现 WSP 按钮 -> 点一下
 * 用法 B：F12 -> Console -> 粘贴本文件全部内容 -> 回车（头部注释不影响执行）
 *
 * 控制台入口：
 *   __wsp.scan()       重新扫描
 *   __wsp.json()       导出完整报告
 *   __wsp.test(n)      对第 n 个目标做试写测试（从 0 开始）
 * ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var KEY = '__wsp';
  var UI_ATTR = 'data-wsp-ui';

  if (window[KEY] && window[KEY].version) {
    try { window[KEY].open(); } catch (e) { }
    return;
  }

  // 真正的「早期」= DOM 还没解析完，且页面里还没有脚本跑过。
  // 只看 readyState 会误判：脚本放在 body 末尾时 readyState 仍是 loading，
  // 但页面的内联脚本其实早就执行完了。
  var EARLY_HOOK = document.readyState === 'loading' && document.scripts.length === 0;

  /* =========================================================
   * 0. 早期监听器记录
   * 只在 document-start 注入时有效，用来判断页面在键盘/输入事件上
   * 挂了多少 handler —— 这是「合成事件被吃掉」的强信号。
   * ========================================================= */
  var LISTENERS = [];
  var WATCH = /^(keydown|keypress|keyup|beforeinput|input|paste|copy|cut|drop|dragstart|compositionstart|compositionupdate|compositionend|mousedown|pointerdown|focusin|focus|blur|selectstart|contextmenu)$/;

  function trackTarget(t) {
    try {
      if (t === document) return 'document';
      if (t === window) return 'window';
      if (t && t.nodeType === 1) {
        var s = t.tagName.toLowerCase();
        if (t.id) return s + '#' + t.id;
        var c = typeof t.className === 'string' ? t.className.trim().split(/\s+/)[0] : '';
        return c ? s + '.' + c : s;
      }
      if (t && t.constructor) return t.constructor.name;
    } catch (e) { }
    return '?';
  }

  try {
    var _add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, fn, opts) {
      try {
        if (WATCH.test(type)) {
          LISTENERS.push({
            type: type,
            on: trackTarget(this),
            capture: opts === true || !!(opts && opts.capture),
            passive: !!(opts && opts.passive)
          });
          if (LISTENERS.length > 400) LISTENERS.shift();
        }
      } catch (e) { }
      return _add.apply(this, arguments);
    };
  } catch (e) { }

  /* =========================================================
   * 1. 基础设施
   * ========================================================= */
  function uniq(arr) {
    var seen = {}, out = [];
    for (var i = 0; i < arr.length; i++) {
      if (!seen[arr[i]]) { seen[arr[i]] = 1; out.push(arr[i]); }
    }
    return out;
  }

  function cssEsc(s) {
    return String(s).replace(/[^a-zA-Z0-9_\u00a0-\uffff-]/g, '\\$&');
  }

  function h(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return '';
    try {
      if (el.id) return '#' + cssEsc(el.id);

      var tag = el.nodeName.toLowerCase();
      var doc = el.ownerDocument || document;

      // name 唯一
      var nm = el.getAttribute && el.getAttribute('name');
      if (nm) {
        var byName = tag + '[name="' + String(nm).replace(/"/g, '\\"') + '"]';
        try { if (doc.querySelectorAll(byName).length === 1) return byName; } catch (e) { }
      }

      // 单个 class 唯一
      var cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/)[0] : '';
      if (cls) {
        var byCls = tag + '.' + cssEsc(cls);
        try { if (doc.querySelectorAll(byCls).length === 1) return byCls; } catch (e) { }
      }

      // 兜底：逐级上溯，跳过 html / body
      var parts = [], cur = el, guard = 0;
      while (cur && cur.nodeType === 1 && guard++ < 6) {
        var name = cur.nodeName.toLowerCase();
        if (cur.id) { parts.unshift('#' + cssEsc(cur.id)); break; }
        if (name === 'html' || name === 'body') break;
        var parent = cur.parentElement;
        if (parent) {
          var same = 0, idx = 0;
          for (var i = 0; i < parent.children.length; i++) {
            if (parent.children[i].nodeName === cur.nodeName) {
              same++;
              if (parent.children[i] === cur) idx = same;
            }
          }
          if (same > 1) name += ':nth-of-type(' + idx + ')';
        }
        parts.unshift(name);
        cur = parent;
      }
      return parts.join(' > ') || tag;
    } catch (e) { return el.tagName ? String(el.tagName).toLowerCase() : '?'; }
  }

  function isOurs(el) {
    try {
      if (el.closest && el.closest('[' + UI_ATTR + ']')) return true;
      var root = el.getRootNode && el.getRootNode();
      if (root && root.host && root.host.hasAttribute && root.host.hasAttribute(UI_ATTR)) return true;
    } catch (e) { }
    return false;
  }

  function qsa(root, sel) {
    var out = [];
    try {
      var list = root.querySelectorAll(sel);
      for (var i = 0; i < list.length; i++) {
        if (!isOurs(list[i])) out.push(list[i]);
      }
    } catch (e) { }
    return out;
  }

  function inShadow(el) {
    try { var r = el.getRootNode(); return !!(r && r.host); } catch (e) { return false; }
  }

  function rect(el) {
    try {
      var r = el.getBoundingClientRect();
      return {
        x: Math.round(r.left), y: Math.round(r.top),
        w: Math.round(r.width), h: Math.round(r.height)
      };
    } catch (e) { return { x: 0, y: 0, w: 0, h: 0 }; }
  }

  function isRendered(el, box) {
    if (!box.w || !box.h) return false;
    try {
      var view = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      var s = view.getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden') return false;
      if (parseFloat(s.opacity) === 0) return false;
      return true;
    } catch (e) { return true; }
  }

  function styleFlags(el) {
    try {
      var view = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      var s = view.getComputedStyle(el);
      return {
        display: s.display,
        visibility: s.visibility,
        opacity: s.opacity,
        pointerEvents: s.pointerEvents,
        userSelect: s.userSelect || s.webkitUserSelect
      };
    } catch (e) { return null; }
  }

  /* =========================================================
   * 2. 编辑器 / 框架识别
   * ========================================================= */
  var EDITOR_MAP = [
    ['.ProseMirror', 'ProseMirror'],
    ['.ql-editor', 'Quill'],
    ['.ck-editor__editable, .ck-content', 'CKEditor 5'],
    ['.mce-content-body, .tox-edit-area', 'TinyMCE'],
    ['.cm-editor', 'CodeMirror 6'],
    ['.CodeMirror', 'CodeMirror 5'],
    ['.monaco-editor', 'Monaco'],
    ['[data-slate-editor]', 'Slate'],
    ['[data-lexical-editor]', 'Lexical'],
    ['.edui-body-container, .edui-editor', 'UEditor'],
    ['.note-editable', 'Summernote'],
    ['.fr-element', 'Froala']
  ];

  function detectEditor(el) {
    for (var i = 0; i < EDITOR_MAP.length; i++) {
      try {
        if (el.matches(EDITOR_MAP[i][0])) return EDITOR_MAP[i][1];
        if (el.closest && el.closest(EDITOR_MAP[i][0])) return EDITOR_MAP[i][1];
      } catch (e) { }
    }
    if (el.tagName === 'IFRAME') {
      try {
        var d = el.contentDocument;
        if (d && (d.designMode === 'on' || (d.body && d.body.isContentEditable))) {
          return 'iframe 富文本 (designMode)';
        }
      } catch (e) { }
    }
    return null;
  }

  function detectFrameworks(doc, win) {
    var out = [];
    try {
      if (win.React || win.__REACT_DEVTOOLS_GLOBAL_HOOK__) out.push('React');
      if (win.Vue || win.__VUE__) out.push('Vue');
      if (win.ng || doc.querySelector('[ng-version]')) out.push('Angular');
      if (win.__svelte__ || doc.querySelector('[data-svelte-h]')) out.push('Svelte');

      // 挂载痕迹：框架会在根节点塞 __reactFiber$ / __reactProps$ / __vue__
      var sample = doc.querySelector('#root, #app, #__next, [data-reactroot], body > div');
      if (sample) {
        var keys = Object.keys(sample);
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactProps$') === 0) {
            if (out.indexOf('React') < 0) out.push('React');
            out.push('React 受控组件风险');
            break;
          }
          if (k === '__vue__' || k.indexOf('__vueParentComponent') === 0) {
            if (out.indexOf('Vue') < 0) out.push('Vue');
            break;
          }
        }
      }
    } catch (e) { }
    return uniq(out);
  }

  /* =========================================================
   * 3. iframe 树
   * ========================================================= */
  function scanFrames(doc, label, depth, out, onDoc) {
    if (depth > 4 || out.length > 40) return;
    var frames;
    try { frames = doc.querySelectorAll('iframe, frame'); } catch (e) { return; }
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i];
      var b = rect(f);
      var info = {
        frame: label + ' > iframe[' + i + ']',
        name: f.name || '',
        id: f.id || '',
        src: String(f.src || f.getAttribute('src') || '').slice(0, 220),
        sandbox: f.getAttribute('sandbox'),
        box: b,
        crossOrigin: null,
        accessible: false,
        index: out.length
      };
      try {
        var d = f.contentDocument || (f.contentWindow && f.contentWindow.document);
        if (d) {
          info.accessible = true;
          info.crossOrigin = false;
          out.push(info);
          // 元素引用挂在不可枚举属性上，JSON 序列化时不会被带出去
          try { Object.defineProperty(info, '__el', { value: f, enumerable: false }); } catch (e) { }
          if (onDoc) onDoc(d, info);
          scanFrames(d, info.frame, depth + 1, out, onDoc);
        }
      } catch (e) {
        info.crossOrigin = true;
        out.push(info);
      }
    }
  }

  /* =========================================================
   * 4. 可编辑目标收集
   * ========================================================= */
  var TARGET_SEL = 'input, textarea, [contenteditable], [role="textbox"], [role="combobox"], select';
  var SKIP_TYPES = { hidden: 1, submit: 1, button: 1, reset: 1, image: 1, file: 1 };

  function labelText(el) {
    try {
      if (el.labels && el.labels.length) return String(el.labels[0].innerText || '').trim().slice(0, 70);
      var p = el.closest && el.closest('label');
      if (p) return String(p.innerText || '').trim().slice(0, 70);
    } catch (e) { }
    return '';
  }

  function collectTargets(root, frameLabel, frameIndex, ctx) {
    var els = qsa(root, TARGET_SEL);
    for (var i = 0; i < els.length && ctx.targets.length < 300; i++) {
      var el = els[i];
      var tag = el.tagName.toLowerCase();
      var type = tag === 'input' ? String(el.type || 'text').toLowerCase() : null;

      if (tag === 'input' && SKIP_TYPES[type]) continue;

      var box = rect(el);
      var rendered = isRendered(el, box);

      // 选项类：不是「写入文本」的目标，但是「点哪个」的目标，单独统计
      if (tag === 'select' || (tag === 'input' && (type === 'radio' || type === 'checkbox'))) {
        ctx.choices.push({
          frame: frameLabel,
          frameIndex: frameIndex,
          sel: cssPath(el),
          kind: tag === 'select' ? 'select' : type,
          name: el.getAttribute('name') || '',
          value: el.value == null ? '' : String(el.value).slice(0, 40),
          checked: !!el.checked,
          disabled: !!el.disabled,
          rendered: rendered,
          label: labelText(el),
          box: box
        });
        continue;
      }

      var ce = el.getAttribute('contenteditable');
      if (ce === 'false' && !el.isContentEditable) continue;

      ctx.targets.push({
        frame: frameLabel,
        frameIndex: frameIndex,
        sel: cssPath(el),
        tag: tag,
        type: type,
        id: el.id || '',
        name: el.getAttribute('name') || '',
        cls: String(el.className || '').slice(0, 90),
        placeholder: el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || '',
        ariaLabel: el.getAttribute('aria-label') || '',
        role: el.getAttribute('role') || '',
        disabled: !!el.disabled,
        readOnly: !!el.readOnly,
        ariaDisabled: el.getAttribute('aria-disabled'),
        ariaReadOnly: el.getAttribute('aria-readonly'),
        contentEditable: ce,
        ceEffective: !!el.isContentEditable,
        maxLength: typeof el.maxLength === 'number' && el.maxLength > 0 ? el.maxLength : null,
        valueLen: String(el.value != null ? el.value : (el.textContent || '')).length,
        box: box,
        rendered: rendered,
        shadow: inShadow(el),
        editor: detectEditor(el),
        style: styleFlags(el)
      });
    }
  }

  function eachRoot(doc, cb) {
    var budget = 6000;
    function walk(root, depth) {
      if (depth > 3 || budget <= 0) return;
      cb(root);
      var all;
      try { all = root.querySelectorAll('*'); } catch (e) { return; }
      budget -= all.length;
      for (var i = 0; i < all.length; i++) {
        if (all[i].shadowRoot) walk(all[i].shadowRoot, depth + 1);
      }
    }
    walk(doc, 0);
  }

  function countShadowHosts(doc) {
    var n = 0;
    try {
      var all = doc.querySelectorAll('*');
      for (var i = 0; i < all.length && i < 8000; i++) {
        if (all[i].shadowRoot && !isOurs(all[i])) n++;
      }
    } catch (e) { }
    return n;
  }

  /* =========================================================
   * 5. 主扫描
   * ========================================================= */
  function scan() {
    var doc = document;
    var r = {
      version: VERSION,
      at: new Date().toISOString(),
      page: {
        url: location.href,
        title: document.title,
        readyState: document.readyState,
        protocol: location.protocol,
        inFrame: window.top !== window.self,
        viewport: { w: window.innerWidth, h: window.innerHeight },
        dpr: window.devicePixelRatio || 1
      },
      frameworks: detectFrameworks(doc, window),
      frames: [],
      targets: [],
      choices: [],
      editors: [],
      shadowHosts: 0,
      canvas: { count: 0, areaRatio: 0 },
      policy: {},
      listeners: LISTENERS.slice(0, 150),
      listenerHookEarly: EARLY_HOOK,
      findings: []
    };

    // 目标：主文档 + 每个可访问 iframe 内部，各自的 shadow root 也一并递归
    var ctx = { targets: r.targets, choices: r.choices };
    eachRoot(doc, function (root) {
      collectTargets(root, root === doc ? 'top' : 'shadow:' + cssPath(root.host), -1, ctx);
    });

    // iframe 树；顺带把每个可访问 frame 里的目标收进来
    scanFrames(doc, 'top', 0, r.frames, function (fdoc, finfo) {
      eachRoot(fdoc, function (root) {
        var lbl = root === fdoc ? finfo.frame : 'shadow:' + cssPath(root.host);
        collectTargets(root, lbl, finfo.index, ctx);
      });
    });

    // 编辑器汇总
    var edMap = {};
    for (var i = 0; i < r.targets.length; i++) {
      if (r.targets[i].editor) edMap[r.targets[i].editor] = (edMap[r.targets[i].editor] || 0) + 1;
    }
    for (var k in edMap) {
      var n = 0;
      for (var j = 0; j < r.targets.length; j++) {
        if (r.targets[j].editor === k && r.targets[j].rendered) n++;
      }
      r.editors.push({ name: k, count: edMap[k], visible: n });
    }

    // shadow
    r.shadowHosts = countShadowHosts(doc);

    // canvas 覆盖率
    var cvs = qsa(doc, 'canvas');
    var area = 0;
    for (var c = 0; c < cvs.length; c++) {
      var b = rect(cvs[c]);
      if (b.w > 4 && b.h > 4) area += b.w * b.h;
    }
    r.canvas = {
      count: cvs.length,
      areaRatio: +Math.min(1, area / Math.max(1, window.innerWidth * window.innerHeight)).toFixed(3)
    };

    // 安全策略
    try {
      var meta = doc.querySelector('meta[http-equiv="Content-Security-Policy" i]');
      r.policy.cspMeta = meta ? String(meta.getAttribute('content')).slice(0, 500) : null;
    } catch (e) { r.policy.cspMeta = null; }
    r.policy.trustedTypesApi = !!(window.trustedTypes && window.trustedTypes.createPolicy);
    // innerHTML 是否真的被 Trusted Types 拦了 —— 这直接决定面板能不能渲染
    r.policy.innerHTMLBlocked = false;
    try {
      var probeDiv = doc.createElement('div');
      probeDiv.innerHTML = '<b>x</b>';
    } catch (e) {
      r.policy.innerHTMLBlocked = /trusted/i.test(String(e));
    }
    try {
      r.policy.frameSandbox = window.frameElement ? window.frameElement.getAttribute('sandbox') : null;
    } catch (e) {
      r.policy.frameSandbox = 'cross-origin';
    }

    r.findings = analyze(r);
    return r;
  }

  /* =========================================================
   * 6. 结论引擎
   * ========================================================= */
  function analyze(r) {
    var f = [];
    var visible = r.targets.filter(function (t) { return t.rendered; });
    var editable = visible.filter(function (t) {
      return !t.disabled && !t.readOnly && t.ariaDisabled !== 'true' && t.ariaReadOnly !== 'true';
    });

    // 跨域 iframe
    var xo = r.frames.filter(function (x) { return x.crossOrigin; });
    if (xo.length) {
      f.push({
        level: 'blocker',
        code: 'CROSS_ORIGIN_FRAME',
        title: '存在 ' + xo.length + ' 个跨域 iframe',
        detail: '父页面的 JS 拿不到这些 iframe 内部的 DOM。如果作答区在里面，你在 Console/父页面里执行任何脚本都碰不到它。',
        fix: '浏览器扩展：manifest 里配 "all_frames": true，并让 content script 自己判断是否在 iframe 内运行。自动化框架：用 frameLocator / frame 切换。'
      });
    }

    // 没有文本输入框
    var choiceVisible = (r.choices || []).filter(function (c) { return c.rendered; });
    var groupMap = {};
    for (var ci = 0; ci < choiceVisible.length; ci++) {
      var gk = choiceVisible[ci].frame + '|' + choiceVisible[ci].name;
      groupMap[gk] = 1;
    }
    var groupCount = Object.keys(groupMap).length;

    if (editable.length === 0) {
      if (choiceVisible.length > 0) {
        f.push({
          level: 'warn',
          code: 'CHOICE_ONLY',
          title: '没有文本输入框，但有 ' + choiceVisible.length + ' 个选项控件（' + groupCount + ' 组）',
          detail: '这一页是选择题，不是填空题。对选择题来说，「写入」等于点中正确的 radio/checkbox，和给 value 赋值是两条完全不同的路径——用填文本的办法点不上选项。',
          fix: '看下面「选项控件」表：同一 name 下的 radio 互斥，label 文本在最后一列。判断能不能点，看 disabled 和 rendered 两列。'
        });
      } else {
        f.push({
          level: 'blocker',
          code: 'NO_EDITABLE',
          title: '主页面和所有可访问的 iframe 里都没有可写区域',
          detail: '扫了 ' + (r.frames.length + 1) + ' 个文档（主页面 + ' + r.frames.length + ' 个 iframe），共 ' + r.targets.length + ' 个候选、' + (r.choices ? r.choices.length : 0) + ' 个选项控件，可用 0 个。可能是题目还没渲染，或者这本来就是只读页。',
          fix: '先把题目/作答状态点出来再扫一次。如果 iframe 列表里有「跨域」，那个帧内部扫不到，需要在它自己的上下文里跑。'
        });
      }
    }

    // canvas 渲染
    // 两种情况都算：canvas 占了半屏以上，或者 canvas 有块头但页面几乎没文字
    var textLen = 0;
    if (r.canvas.count > 0) {
      try { textLen = document.body ? (document.body.innerText || '').length : 0; } catch (e) { }
    }
    if (r.canvas.areaRatio >= 0.35 || (r.canvas.count > 0 && r.canvas.areaRatio >= 0.15 && textLen < 400)) {
      var hasEdit = editable.length > 0;
      f.push({
        level: hasEdit ? 'warn' : 'blocker',
        code: 'CANVAS_RENDERED',
        title: '可视区域有 ' + Math.round(r.canvas.areaRatio * 100) + '% 被 canvas 覆盖（页面可见文字仅 ' + textLen + ' 字）',
        detail: hasEdit
          ? '写不进去这件事跟 canvas 无关——页面里确实有可写输入框。但如果题干是画在 canvas 上的，就取不到文字，翻译自然也做不了，这才是你另一个问题的根源。'
          : 'canvas 里的内容是像素，DOM 里没有对应节点。读不到文字、也写不进去——不是选择器写错了，是根本没有节点。',
        fix: 'canvas 内容只能靠坐标点击 + 浏览器进程级键盘事件，或者去调平台自己的数据接口。DOM 注入这条路走不通。'
      });
    }

    // 富文本编辑器
    if (r.editors.length) {
      f.push({
        level: 'warn',
        code: 'RICH_TEXT_EDITOR',
        title: '检测到富文本编辑器：' + r.editors.map(function (e) { return e.name + '×' + e.count; }).join('、'),
        detail: '这类编辑器的 DOM 只是渲染结果，真正的文本在它内部的数据模型里。直接改 innerHTML 或 textContent，下一次重渲染就还原。',
        fix: '优先拿编辑器实例（Quill 的 quill.setText / ProseMirror 的 view.dispatch）。拿不到实例时，用 beforeinput + input 事件序列，别直接改 DOM。'
      });
    }

    // Shadow DOM
    if (r.shadowHosts > 0) {
      var inShadowTargets = r.targets.filter(function (t) { return t.shadow; }).length;
      f.push({
        level: inShadowTargets ? 'warn' : 'info',
        code: 'SHADOW_DOM',
        title: '页面有 ' + r.shadowHosts + ' 个 Shadow DOM 宿主' + (inShadowTargets ? '，其中 ' + inShadowTargets + ' 个作答目标在影子树内' : ''),
        detail: 'document.querySelector 穿不透 shadow boundary。closed 模式的影子树连脚本也拿不到。',
        fix: 'open 模式：el.shadowRoot.querySelector(...)。closed 模式：只能从宿主元素的事件或框架内部拿引用。'
      });
    }

    // 受控组件
    if (r.frameworks.join(' ').indexOf('React') >= 0 || r.frameworks.join(' ').indexOf('Vue') >= 0) {
      f.push({
        level: 'warn',
        code: 'CONTROLLED_COMPONENT',
        title: '框架：' + r.frameworks.join(' / ') + '，大概率是受控组件',
        detail: '受控输入框的 value 由组件 state 决定。直接写 el.value = x 只改了 DOM，没改 state，下一次 setState 就把它冲掉——表现就是「填进去了，一眨眼又空了」。',
        fix: '用原型上的原生 setter 赋值，再派发冒泡的 input 事件，让框架自己同步 state。具体写法点「试写测试」会告诉你这一页吃不吃这套。'
      });
    }

    // 只读 / 禁用
    if (visible.length > 0 && editable.length === 0) {
      var locked = visible.filter(function (t) {
        return t.disabled || t.readOnly || t.ariaDisabled === 'true' || t.ariaReadOnly === 'true';
      });
      if (locked.length) {
        f.push({
          level: 'blocker',
          code: 'LOCKED',
          title: '有 ' + locked.length + ' 个可见输入框被锁定（disabled / readonly）',
          detail: '元素本身拒绝输入，任何事件模拟都不会有值。',
          fix: '这不是注入问题。要么等页面把锁解开（例如「开始作答」之后），要么这个位置本来就不该写。'
        });
      }
    }

    // pointer-events 被挡
    var pe = visible.filter(function (t) { return t.style && (t.style.pointerEvents === 'none' || t.style.userSelect === 'none'); });
    if (pe.length) {
      f.push({
        level: 'warn',
        code: 'POINTER_BLOCKED',
        title: '有 ' + pe.length + ' 个目标被 pointer-events / user-select 拦住了',
        detail: '元素看得见，但鼠标事件穿不过去，通常是上面盖了一层遮罩。',
        fix: '先看有没有覆盖层；如果是刻意的防选中，那就不是 bug。'
      });
    }

    // 监听器密度
    var keyDown = r.listeners.filter(function (l) { return l.type === 'keydown'; }).length;
    var beforeInput = r.listeners.filter(function (l) { return l.type === 'beforeinput'; }).length;
    if (keyDown + beforeInput >= 8) {
      f.push({
        level: 'warn',
        code: 'LISTENER_DENSE',
        title: '页面在 keydown / beforeinput 上挂了 ' + (keyDown + beforeInput) + ' 个监听器',
        detail: '输入链路上拦截点很多。合成事件 defaultPrevented 的概率高，或者事件到不了目标。',
        fix: '看下面监听器列表里挂在 document / window 上的那些，优先怀疑它们。'
      });
    }

    // 早期 hook 没抓到
    if (!r.listenerHookEarly) {
      f.push({
        level: 'info',
        code: 'LATE_INJECTION',
        title: '脚本是页面加载完之后才注入的',
        detail: '页面在加载阶段注册的监听器抓不到，所以「监听器」列表可能不全。',
        fix: '想拿完整数据，用 Tampermonkey（document-start）而不是 Console 粘贴。'
      });
    }

    // 结构上没问题
    if (!f.some(function (x) { return x.level === 'blocker'; }) && editable.length > 0) {
      f.push({
        level: 'ok',
        code: 'STRUCT_OK',
        title: '结构层面可写：' + editable.length + ' 个可用输入框',
        detail: 'DOM 层没有硬障碍。如果还是写不进去，问题在事件链（合成事件被忽略）、时序（元素被重建）或提交前的校验。',
        fix: '对一个目标点「测」：值能进去但马上回滚 = 受控组件；值根本进不去 = 事件被拦或元素被替换。'
      });
      f.push({
        level: 'info',
        code: 'TRUSTED_EVENT',
        title: '结构没问题却还是写不进去？下一个怀疑对象是 isTrusted',
        detail: '页面内 JS 派发的任何事件，isTrusted 永远是 false。只要页面检查这个字段，Console、扩展、任何 DOM 注入都无效——这通常是平台有意设计的，不是 bug。',
        fix: '验证：在 Console 里给 keydown 挂个监听打印 e.isTrusted，然后用真键盘敲一下对比。两者不一致，就说明这条输入通道被卡在浏览器进程层了。'
      });
    }

    return f;
  }

  /* =========================================================
   * 7. 试写测试（显式触发，300ms 后还原）
   * ========================================================= */
  function publishTest(res) {
    try { if (window[KEY]) window[KEY].__lastTest = res; } catch (e) { }
  }

  // 按 input 类型造一个合法的测试值，否则 number/date 会被浏览器直接清空，误判成「写不进去」
  function probeValueFor(el) {
    var t = String(el.type || 'text').toLowerCase();
    var stamp = Date.now().toString(36);
    if (t === 'number' || t === 'range') return '123';
    if (t === 'date') return '2024-01-01';
    if (t === 'datetime-local') return '2024-01-01T12:00';
    if (t === 'time') return '12:00';
    if (t === 'month') return '2024-01';
    if (t === 'week') return '2024-W01';
    if (t === 'email') return 'a@b.co';
    if (t === 'url') return 'https://a.co';
    if (t === 'tel') return '123456';
    if (t === 'color') return '#000000';
    return '__WSP_TEST_' + stamp;
  }

  function fireInput(el, data) {
    var win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
    var ev = null;
    try {
      ev = new win.InputEvent('input', {
        bubbles: true, composed: true, inputType: 'insertText', data: data
      });
    } catch (e) {
      ev = null;
    }
    if (!ev) {
      try {
        ev = win.document.createEvent('Event');
        ev.initEvent('input', true, true);
      } catch (e2) { }
    }
    if (ev) el.dispatchEvent(ev);
  }

  function fireEvent(el, type) {
    var win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
    var ev = null;
    try { ev = new win.Event(type, { bubbles: true }); } catch (e) { }
    if (!ev) {
      try { ev = win.document.createEvent('Event'); ev.initEvent(type, true, true); } catch (e2) { }
    }
    if (ev) el.dispatchEvent(ev);
  }

  // 目标可能住在 iframe 里，得去它自己的 document 找
  function docOfTarget(r, t) {
    var d = document;
    if (!r || !t || typeof t.frameIndex !== 'number' || t.frameIndex < 0) return d;
    var fr = r.frames[t.frameIndex];
    if (!fr || !fr.__el) return d;
    try {
      return fr.__el.contentDocument || fr.__el.contentWindow.document || d;
    } catch (e) { return d; }
  }

  function writeTest(target) {
    var r = CURRENT || doScan();
    var t, el = null, doc = document;

    if (typeof target === 'number') {
      t = r && r.targets[target];
      if (!t) { console.warn('[WSP] 目标序号不存在，先 __wsp.scan()'); return null; }
      doc = docOfTarget(r, t);
      try { el = doc.querySelector(t.sel); } catch (e) { }
    } else if (typeof target === 'string') {
      try { el = doc.querySelector(target); } catch (e) { }
      t = { sel: target, frame: 'top', frameIndex: -1 };
    } else {
      console.warn('[WSP] 用法：__wsp.test(0) 或 __wsp.test("#selector")');
      return null;
    }

    if (!el) {
      console.warn('[WSP] 找不到元素：' + (t && t.sel) + '（可能已重渲染，重新扫描）');
      return null;
    }

    var res = {
      target: t.sel,
      frame: t.frame,
      before: null,
      afterSet: null,
      accepted: false,
      reverted: null,
      verdict: null
    };

    var tag = el.tagName.toLowerCase();

    if (tag === 'input' || tag === 'textarea') {
      // 元素可能在 iframe 里，必须用那个窗口自己的构造器，否则拿不到正确的原生 setter
      var win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      var proto = tag === 'textarea' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
      var desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (!desc || !desc.set) { console.warn('[WSP] 拿不到原生 setter'); return null; }

      res.before = el.value;
      var probe = probeValueFor(el);
      if (typeof el.maxLength === 'number' && el.maxLength > 0 && probe.length > el.maxLength) {
        probe = probe.slice(0, el.maxLength);
      }
      try {
        el.focus();
        desc.set.call(el, probe);
        fireInput(el, probe);
        fireEvent(el, 'change');
        res.afterSet = el.value;
        res.accepted = String(el.value) === String(probe);
      } catch (e) {
        res.error = String(e);
      }

      setTimeout(function () {
        var now = el.value;
        res.reverted = res.accepted && now !== probe;
        if (!res.accepted) {
          res.verdict = '写不进去：原生 setter 赋值后被立即覆盖或拒绝。大概率是元素被替换 / 被 readonly 锁 / 有拦截 input 的守卫。';
        } else if (res.reverted) {
          res.verdict = '能写但被回滚：典型受控组件。值进了 DOM，state 没收到，重渲染把它冲掉了。';
        } else {
          res.verdict = '写入成功且保持稳定：这一页吃「原生 setter + input 事件」这套。';
        }
        try {
          desc.set.call(el, res.before);
          fireEvent(el, 'input');
        } catch (e) { }
        console.log('%c[WSP] 试写结果', 'font-weight:bold', res);
        if (PANEL) renderTestResult(res);
        publishTest(res);
      }, 300);

      return res;
    }

    if (el.isContentEditable) {
      res.before = el.textContent;
      var txt = '__WSP_TEST_' + Date.now().toString(36);
      try {
        var cwin = (el.ownerDocument && el.ownerDocument.defaultView) || window;
        el.focus();
        var sel = cwin.getSelection();
        var range = el.ownerDocument.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
        var ok = el.ownerDocument.execCommand('insertText', false, txt);
        res.afterSet = el.textContent;
        res.accepted = ok && el.textContent.indexOf(txt) >= 0;
      } catch (e) {
        res.error = String(e);
      }
      setTimeout(function () {
        res.reverted = res.accepted && el.textContent.indexOf(txt) < 0;
        res.verdict = res.accepted
          ? (res.reverted ? '能写但被回滚：编辑器模型不认 DOM 变更。' : 'execCommand 写入成功：这是经典 contenteditable，吃 execCommand。')
          : 'execCommand 无效：富文本编辑器接管了输入，得走它自己的 API。';
        try { el.textContent = res.before; } catch (e) { }
        console.log('%c[WSP] 试写结果', 'font-weight:bold', res);
        if (PANEL) renderTestResult(res);
        publishTest(res);
      }, 300);
      return res;
    }

    console.warn('[WSP] 这个目标既不是 input/textarea，也不是 contenteditable');
    return null;
  }

  /* =========================================================
   * 8. UI
   * ========================================================= */
  var PANEL = null;
  var CURRENT = null;

  var CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '.btn{width:46px;height:46px;border-radius:14px;border:1px solid #333d52;background:#171c26;color:#8ab4ff;',
    'font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.5px;cursor:pointer;',
    'box-shadow:0 8px 24px rgba(0,0,0,.38);display:flex;align-items:center;justify-content:center;',
    'transition:transform .15s ease,background .15s ease}',
    '.btn:hover{background:#1e2637;transform:translateY(-1px)}',
    '.btn:active{transform:translateY(0)}',
    '.panel{position:absolute;right:0;bottom:58px;width:min(440px,calc(100vw - 32px));',
    'max-height:min(74vh,760px);background:#131720;color:#dde4f0;',
    'border:1px solid #2a3242;border-radius:16px;box-shadow:0 20px 52px rgba(0,0,0,.55);',
    'font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;',
    'display:flex;flex-direction:column;overflow:hidden;padding:0}',
    '.hd{display:flex;align-items:center;justify-content:space-between;padding:15px 16px 11px;flex:0 0 auto}',
    '.body{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:0 16px 6px}',
    '.ttl{font-size:13px;font-weight:650;color:#eef3ff;letter-spacing:.2px}',
    '.tag{font:500 10px/1 ui-monospace,monospace;color:#6f7f9c;border:1px solid #2a3242;',
    'border-radius:5px;padding:3px 6px;margin-left:6px}',
    '.x{border:0;background:transparent;color:#6f7f9c;font-size:18px;cursor:pointer;padding:0 2px;line-height:1}',
    '.x:hover{color:#dde4f0}',
    '.meta{font:11px/1.7 ui-monospace,monospace;color:#7d8ba6;background:#0d1117;border:1px solid #232b3a;',
    'border-radius:9px;padding:9px 11px;margin-bottom:12px;word-break:break-all}',
    '.meta b{color:#a8b8d4;font-weight:600}',
    '.row{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}',
    '.chip{font:11px/1 ui-monospace,monospace;background:#1b2230;border:1px solid #2a3242;color:#9fb0cc;',
    'border-radius:6px;padding:5px 8px}',
    '.chip.s0{color:#8ab4ff;border-color:#2f4a7a}',
    '.f{border-left:3px solid #333d52;background:#171c26;border-radius:0 9px 9px 0;padding:10px 12px;margin-bottom:9px}',
    '.f.blocker{border-color:#ff6b6b}.f.warn{border-color:#ffb454}.f.ok{border-color:#3ecf8e}.f.info{border-color:#5b8def}',
    '.f-t{font-size:12.5px;font-weight:640;color:#eef3ff;margin-bottom:4px}',
    '.f-d{font-size:11.5px;color:#96a3ba;line-height:1.62}',
    '.f-x{font-size:11.5px;color:#7f8ea8;line-height:1.62;margin-top:5px;padding-top:5px;border-top:1px dashed #262e3d}',
    '.f-x em{color:#8ab4ff;font-style:normal;font-weight:600}',
    '.sec{font:600 10px/1 ui-monospace,monospace;letter-spacing:1.2px;color:#5d6b85;',
    'text-transform:uppercase;margin:14px 0 8px}',
    'table{width:100%;border-collapse:collapse;font:11px/1.5 ui-monospace,monospace}',
    'th{text-align:left;color:#5d6b85;font-weight:500;padding:4px 6px;border-bottom:1px solid #262e3d}',
    'td{padding:5px 6px;border-bottom:1px solid #1d2532;color:#93a1b8;vertical-align:top;word-break:break-all}',
    'td.k{color:#c3cfe4}',
    '.ok{color:#3ecf8e}.bad{color:#ff6b6b}.mid{color:#ffb454}',
    '.ft{flex:0 0 auto;display:flex;gap:8px;padding:11px 16px 13px;border-top:1px solid #232b3a;background:#131720}',
    '.b2{flex:1;padding:8px 10px;border-radius:8px;border:1px solid #2a3242;background:#1b2230;color:#b9c6dd;',
    'font:500 11.5px/1 inherit;cursor:pointer}',
    '.b2:hover{background:#222b3c}',
    '.b2.p{background:#274690;border-color:#3a5cb8;color:#eaf0ff}',
    '.b2.p:hover{background:#2e53a6}',
    '.test{margin-top:10px;background:#0d1117;border:1px solid #2a3242;border-radius:9px;padding:10px 12px;',
    'font:11.5px/1.6 ui-monospace,monospace;color:#9fb0cc}',
    '.empty{color:#6f7f9c;font-size:11.5px;padding:8px 0}'
  ].join('');

  function render(r) {
    var host = PANEL.host;
    var sr = host.shadowRoot;
    var box = sr.querySelector('.body');
    if (!box) return;

    var vis = r.targets.filter(function (t) { return t.rendered; });
    var okCount = vis.filter(function (t) {
      return !t.disabled && !t.readOnly && t.ariaDisabled !== 'true';
    }).length;

    var parts = [];

    parts.push('<div class="meta">');
    parts.push('<div><b>URL</b> ' + h(r.page.url.slice(0, 160)) + '</div>');
    parts.push('<div><b>标题</b> ' + h(r.page.title.slice(0, 80)) + '</div>');
    parts.push('<div><b>视口</b> ' + r.page.viewport.w + '×' + r.page.viewport.h + ' @' + r.page.dpr + 'x');
    if (r.page.inFrame) parts.push(' <span class="mid">· 本页在 iframe 内</span>');
    parts.push('</div></div>');

    parts.push('<div class="row">');
    parts.push('<span class="chip s0">可写 ' + okCount + ' / 可见 ' + vis.length + '</span>');
    parts.push('<span class="chip">选项 ' + (r.choices ? r.choices.length : 0) + '</span>');
    parts.push('<span class="chip">iframe ' + r.frames.length + '</span>');
    parts.push('<span class="chip">shadow ' + r.shadowHosts + '</span>');
    parts.push('<span class="chip">canvas ' + Math.round(r.canvas.areaRatio * 100) + '%</span>');
    if (r.frameworks.length) parts.push('<span class="chip s0">' + h(r.frameworks.join(' · ')) + '</span>');
    parts.push('</div>');

    parts.push('<div class="sec">结论</div>');
    for (var i = 0; i < r.findings.length; i++) {
      var f = r.findings[i];
      parts.push('<div class="f ' + f.level + '">');
      parts.push('<div class="f-t">' + h(f.title) + '</div>');
      parts.push('<div class="f-d">' + h(f.detail) + '</div>');
      if (f.fix) parts.push('<div class="f-x"><em>怎么处理</em> ' + h(f.fix) + '</div>');
      parts.push('</div>');
    }

    // iframe 表
    if (r.frames.length) {
      parts.push('<div class="sec">iframe</div><table><tr><th>位置</th><th>状态</th><th>里面的目标</th></tr>');
      for (var fi = 0; fi < r.frames.length && fi < 12; fi++) {
        var fr = r.frames[fi];
        var tCount = 0, cCount = 0;
        for (var tj = 0; tj < r.targets.length; tj++) if (r.targets[tj].frameIndex === fi) tCount++;
        for (var cj = 0; cj < (r.choices || []).length; cj++) if (r.choices[cj].frameIndex === fi) cCount++;
        var label = fr.name || fr.id || ('#' + fi);
        parts.push('<tr><td class="k">' + h(label) + '<br><span style="color:#4a5a78">' + h(fr.frame) + '</span></td>');
        parts.push('<td class="' + (fr.crossOrigin ? 'bad' : 'ok') + '">' + (fr.crossOrigin ? '跨域' : '可访问') + '</td>');
        parts.push('<td>' + (tCount || cCount
          ? (tCount ? tCount + ' 输入' : '') + (tCount && cCount ? ' / ' : '') + (cCount ? cCount + ' 选项' : '')
          : '<span style="color:#4a5a78">空</span>') + '</td></tr>');
      }
      parts.push('</table>');
    }

    // 目标表
    parts.push('<div class="sec">可写目标 · 前 14 个</div>');
    parts.push('<div class="empty" style="padding:0 0 7px">「测」= 写入临时值并派发 input/change，300ms 后还原。介意的话只看静态结论。</div>');
    if (!vis.length) {
      parts.push('<div class="empty">没有扫到可见的输入区域</div>');
    } else {
      parts.push('<table><tr><th>#</th><th>元素</th><th>状态</th><th>试写</th></tr>');
      var shown = 0;
      for (var ti = 0; ti < r.targets.length && shown < 14; ti++) {
        var t = r.targets[ti];
        if (!t.rendered) continue;
        shown++;
        var flags = [];
        if (t.disabled) flags.push('disabled');
        if (t.readOnly) flags.push('readonly');
        if (t.editor) flags.push(t.editor);
        if (t.shadow) flags.push('shadow');
        if (t.style && t.style.pointerEvents === 'none') flags.push('pe:none');
        var frName = (typeof t.frameIndex === 'number' && t.frameIndex >= 0 && r.frames[t.frameIndex])
          ? (r.frames[t.frameIndex].name || ('#' + t.frameIndex)) : '';
        parts.push('<tr>');
        parts.push('<td class="k">' + ti + '</td>');
        parts.push('<td class="k">' + h(t.tag + (t.type ? '[' + t.type + ']' : '')) +
          (t.placeholder ? '<br><span style="color:#5d6b85">' + h(t.placeholder.slice(0, 28)) + '</span>' : '') +
          (frName ? '<br><span style="color:#4a5a78">@' + h(frName) + '</span>' : '') + '</td>');
        parts.push('<td class="' + (flags.some(function (x) { return x === 'disabled' || x === 'readonly'; }) ? 'bad' : 'ok') + '">' +
          h(flags.join(',') || '可写') + '</td>');
        parts.push('<td><button class="b2" style="padding:3px 7px" data-act="test" data-i="' + ti + '">测</button></td>');
        parts.push('</tr>');
      }
      parts.push('</table>');
    }

    // 选项控件（radio / checkbox / select）
    var chs = (r.choices || []).filter(function (c) { return c.rendered; });
    if (chs.length) {
      parts.push('<div class="sec">选项控件 · ' + chs.length + ' 个</div>');
      parts.push('<table><tr><th>类型</th><th>组</th><th>选项文字</th></tr>');
      for (var chi = 0; chi < chs.length && chi < 18; chi++) {
        var c = chs[chi];
        var cfr = (c.frameIndex >= 0 && r.frames[c.frameIndex])
          ? (r.frames[c.frameIndex].name || ('#' + c.frameIndex)) : '';
        parts.push('<tr>');
        parts.push('<td class="k">' + h(c.kind) + (c.checked ? ' <span class="ok">&#10003;</span>' : '') +
          (cfr ? '<br><span style="color:#4a5a78">@' + h(cfr) + '</span>' : '') + '</td>');
        parts.push('<td class="k">' + h(c.name.slice(0, 20)) + '</td>');
        parts.push('<td>' + h(c.label.slice(0, 46) || c.value) +
          (c.disabled ? ' <span class="bad">禁用</span>' : '') + '</td>');
        parts.push('</tr>');
      }
      parts.push('</table>');
    }

    // 监听器
    if (r.listeners.length) {
      var byType = {};
      for (var li = 0; li < r.listeners.length; li++) {
        byType[r.listeners[li].type] = (byType[r.listeners[li].type] || 0) + 1;
      }
      var pairs = [];
      for (var ty in byType) pairs.push(ty + '×' + byType[ty]);
      parts.push('<div class="sec">事件监听器</div>');
      parts.push('<div class="meta" style="margin-bottom:0">' + h(pairs.join('  ')) +
        (r.listenerHookEarly ? '' : '<br><span class="mid">（注入较晚，数据可能不全）</span>') + '</div>');
    }

    box.innerHTML = parts.join('');
  }

  function renderTestResult(res) {
    if (!PANEL) return;
    var sr = PANEL.host.shadowRoot;
    var box = sr.querySelector('#wsp-test');
    if (!box) return;
    var cls = res.accepted && !res.reverted ? 'ok' : 'bad';
    box.innerHTML = '<div class="test" style="margin:0 16px 6px">' +
      '<b class="' + cls + '">' + h(res.verdict || '') + '</b>' +
      '<br>目标 ' + h(res.target) +
      (res.error ? '<br>错误 ' + h(res.error) : '') + '</div>';
  }

  function buildUI() {
    var host = document.createElement('div');
    host.setAttribute(UI_ATTR, '');
    host.style.cssText = 'all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483647;';
    var sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML =
      '<style>' + CSS + '</style>' +
      '<button class="btn" data-act="toggle">WSP</button>' +
      '<div class="panel" style="display:none">' +
      '<div class="hd"><div class="ttl">页面状态诊断<span class="tag">v' + VERSION + '</span></div>' +
      '<button class="x" data-act="close">&times;</button></div>' +
      '<div class="body" id="wsp-body"></div>' +
      '<div id="wsp-test"></div>' +
      '<div class="ft">' +
      '<button class="b2 p" data-act="copy">复制 JSON</button>' +
      '<button class="b2" data-act="download">下载</button>' +
      '<button class="b2" data-act="rescan">重扫</button>' +
      '</div>' +
      '</div>';
    (document.body || document.documentElement).appendChild(host);

    PANEL = { host: host, open: false };

    sr.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-act]') : null;
      if (!btn) return;
      var act = btn.getAttribute('data-act');

      if (act === 'toggle' || act === 'close') {
        var p = sr.querySelector('.panel');
        PANEL.open = !PANEL.open;
        p.style.display = PANEL.open ? 'flex' : 'none';
        if (PANEL.open) doScan();
        return;
      }
      if (act === 'rescan') { doScan(); return; }
      if (act === 'test') { writeTest(+btn.getAttribute('data-i')); return; }
      if (act === 'copy' || act === 'download') {
        var s = JSON.stringify(CURRENT, null, 2);
        if (act === 'download') {
          try {
            var blob = new Blob([s], { type: 'application/json' });
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'wsp-' + location.hostname + '-' + Date.now() + '.json';
            document.body.appendChild(a);
            a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
          } catch (e) { console.warn(e); }
        } else {
          copyText(s).then(function () {
            btn.textContent = '已复制';
            setTimeout(function () { btn.textContent = '复制 JSON'; }, 1200);
          });
        }
      }
    });
  }

  function copyText(s) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(s).catch(function () { return legacyCopy(s); });
    }
    return Promise.resolve(legacyCopy(s));
  }

  function legacyCopy(s) {
    try {
      var ta = document.createElement('textarea');
      ta.value = s;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch (e) { console.warn('[WSP] 复制失败', e); }
  }

  function doScan() {
    CURRENT = scan();
    try { render(CURRENT); } catch (e) { console.error('[WSP] 渲染失败', e); }
    // 控制台也给一份精简表格
    try {
      console.groupCollapsed('%c[WSP] ' + CURRENT.findings.length + ' 条结论 / ' + CURRENT.targets.length + ' 个目标',
        'color:#8ab4ff;font-weight:bold');
      console.table(CURRENT.findings.map(function (f) {
        return { 级别: f.level, 代码: f.code, 结论: f.title };
      }));
      console.groupEnd();
    } catch (e) { }
    return CURRENT;
  }

  /* =========================================================
   * 9. 启动
   * ========================================================= */
  function boot() {
    try { buildUI(); } catch (e) { console.warn('[WSP] UI 构建失败', e); }
    // Console 场景下直接扫一次，用户不用点
    if (!EARLY_HOOK) doScan();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  // 对外入口
  window[KEY] = {
    version: VERSION,
    scan: doScan,
    json: function () { return CURRENT || doScan(); },
    test: writeTest,
    open: function () {
      if (!PANEL) return;
      var p = PANEL.host.shadowRoot.querySelector('.panel');
      PANEL.open = true;
      p.style.display = 'flex';
      doScan();
    }
  };

  console.log('%c[WSP] v' + VERSION + ' 已就绪 —— 点右下角 WSP 按钮，或 __wsp.scan() / __wsp.json()',
    'color:#8ab4ff;font-weight:bold');
})();
