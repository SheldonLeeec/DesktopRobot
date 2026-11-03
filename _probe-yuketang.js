/* ============================================================
 * 雨课堂结构探测（只读）
 * ------------------------------------------------------------
 * 它不点任何按钮、不提交任何答案、不改页面。
 * 只做一件事：把页面「自己发出去的」接口响应和 WebSocket 消息记下来，
 * 从里面把题目对象挑出来，最后导出成一个 probe.json 给你。
 *
 * 用法：
 *   1. 浏览器登录 changjiang.yuketang.cn，停在首页
 *   2. F12 → Console → 粘贴本文件全部内容 → 回车
 *   3. 在站内点进任意一节「已经结束」的课堂 → 课件 / 回放（用站内链接，别整页刷新）
 *   4. 翻几页，让课件加载出来
 *   5. 回控制台敲：__qcProbeReport()   看摘要
 *                  __qcProbeDump()      下载 probe.json
 *
 * 如果站内跳转导致整页刷新、脚本没了，回第 2 步再粘一次即可。
 * ============================================================ */
(function () {
  if (window.__qcProbe) {
    console.log('[探测] 已经在运行了。用 __qcProbeReport() 看摘要，__qcProbeDump() 导出。');
    return;
  }

  var P = { apis: [], problems: [], ws: [], iframes: [] };
  window.__qcProbe = P;

  // 只关心这几类接口，别的响应不看，避免抓一堆没用的
  var KEY = /problem|slide|presentation|lesson|exam|course/i;

  function pickProblem(node, from) {
    var pr = node.problem && typeof node.problem === 'object' ? node.problem : node;
    if (!pr || typeof pr !== 'object') return null;
    var id = pr.problemId || pr.problemid || pr.problem_id;
    if (!id) return null;

    var ans = pr.answers || pr.answer;
    var ansCount = 0;
    if (Array.isArray(ans)) ansCount = ans.length;
    else if (ans && typeof ans === 'object') ansCount = Object.keys(ans).length;
    else if (typeof ans === 'string') ansCount = ans ? 1 : 0;

    // 字符串字段里挑长的，通常就是题干/选项文字
    var texts = {};
    for (var k in pr) {
      if (typeof pr[k] === 'string' && pr[k].length > 6 && k !== 'cover' && k !== 'thumbnail') {
        texts[k] = pr[k].slice(0, 100);
      }
    }

    return {
      from: from,
      problemId: id,
      sid: pr.sid,
      problemType: pr.problemType || pr.problemtype || pr.type,
      index: pr.index,
      answerCount: ansCount,
      answersSample: ans ? JSON.stringify(ans).slice(0, 120) : null,
      cover: (pr.cover || node.cover || null),
      blankCount: Array.isArray(pr.blanks) ? pr.blanks.length : (pr.blanks ? 1 : 0),
      texts: texts
    };
  }

  function parseJsonDeep(node, from, depth, bag) {
    if (!node || typeof node !== 'object' || depth > 9) return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length && i < 300; i++) parseJsonDeep(node[i], from, depth + 1, bag);
      return;
    }
    var hit = pickProblem(node, from);
    if (hit) bag.push(hit);
    for (var k in node) parseJsonDeep(node[k], from, depth + 1, bag);
  }

  function record(url, json) {
    if (!json || typeof json !== 'object') return;
    var u = String(url).split('?')[0].slice(0, 200);
    var seen = null;
    for (var i = 0; i < P.apis.length; i++) if (P.apis[i].url === u) { seen = P.apis[i]; break; }
    if (seen) seen.n++;
    else P.apis.push({ url: u, n: 1, keys: Object.keys(json).slice(0, 12) });

    var bag = [];
    parseJsonDeep(json, u, 0, bag);
    for (var j = 0; j < bag.length; j++) P.problems.push(bag[j]);
  }

  /* ---------- fetch ---------- */
  var of = window.fetch;
  if (of) {
    window.fetch = function () {
      var args = arguments;
      var url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
      return of.apply(this, args).then(function (res) {
        try {
          if (KEY.test(url)) {
            res.clone().json().then(function (j) { record(url, j); }).catch(function () {});
          }
        } catch (e) {}
        return res;
      });
    };
  }

  /* ---------- XHR（axios 走这条） ---------- */
  var XO = XMLHttpRequest.prototype.open;
  var XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) {
    try { this.__qcUrl = String(u || ''); } catch (e) {}
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    var self = this;
    try {
      self.addEventListener('load', function () {
        try {
          var u = self.__qcUrl || '';
          if (!KEY.test(u)) return;
          var ct = self.getResponseHeader('content-type') || '';
          if (ct.indexOf('json') < 0) return;
          record(u, JSON.parse(self.responseText));
        } catch (e) {}
      });
    } catch (e) {}
    return XS.apply(this, arguments);
  };

  /* ---------- WebSocket（真正的推送通道） ---------- */
  var OWS = window.WebSocket;
  if (OWS) {
    var WS = function (url, protocols) {
      var ws = protocols === undefined ? new OWS(url) : new OWS(url, protocols);
      try {
        ws.addEventListener('message', function (evt) {
          var d;
          try { d = JSON.parse(evt.data); } catch (e) { return; }
          P.ws.push({
            url: String(url).slice(0, 100),
            op: (d && d.op) || null,
            keys: d && typeof d === 'object' ? Object.keys(d).slice(0, 10) : [],
            sample: JSON.stringify(d).slice(0, 500)
          });
          if (P.ws.length > 80) P.ws.shift();
          var bag = [];
          parseJsonDeep(d, 'ws:' + ((d && d.op) || '?'), 0, bag);
          for (var i = 0; i < bag.length; i++) P.problems.push(bag[i]);
        });
      } catch (e) {}
      return ws;
    };
    WS.prototype = OWS.prototype;
    WS.CONNECTING = 0; WS.OPEN = 1; WS.CLOSING = 2; WS.CLOSED = 3;
    window.WebSocket = WS;
  }

  /* ---------- 去重 ---------- */
  function uniq() {
    var map = {}, out = [];
    for (var i = 0; i < P.problems.length; i++) {
      var p = P.problems[i];
      var key = String(p.problemId);
      if (!map[key]) { map[key] = p; out.push(p); }
      else if (!map[key].cover && p.cover) map[key].cover = p.cover;
    }
    return out;
  }

  /* ---------- 主动探一下课程列表（可选，只发 GET） ---------- */
  window.__qcProbeScan = async function () {
    var H = { 'X-Client': 'web', 'university-id': '0', 'uv-id': '0', 'Xt-Agent': 'web' };
    try {
      var r = await fetch('/v2/api/web/courses/list?identity=2', { headers: H, credentials: 'include' });
      var j = await r.json();
      record('/v2/api/web/courses/list', j);
      console.log('[探测] 课程列表已抓', j);
      return j;
    } catch (e) {
      console.warn('[探测] 课程列表抓取失败', e);
    }
  };

  /* ---------- 摘要 ---------- */
  window.__qcProbeReport = function () {
    var ps = uniq();
    console.log('%c[探测] 接口 ' + P.apis.length + ' 个 / 题目 ' + ps.length + ' 道 / WS 消息 ' + P.ws.length + ' 条',
      'font-weight:bold');
    if (P.apis.length) console.table(P.apis);
    if (ps.length) console.table(ps.map(function (p) {
      return {
        id: p.problemId, type: p.problemType, page: p.index,
        '答案字段': p.answerCount ? ('有 ' + p.answerCount) : '空',
        '图片': p.cover ? '有' : '无',
        '文本字段': Object.keys(p.texts).join(',')
      };
    }));
    if (P.ws.length) console.table(P.ws.map(function (w) { return { op: w.op, keys: w.keys.join(',') }; }));
    return { apis: P.apis, problems: ps, ws: P.ws };
  };

  /* ---------- 导出 ---------- */
  window.__qcProbeDump = function () {
    var out = {
      at: new Date().toISOString(),
      page: location.href,
      iframes: [].slice.call(document.querySelectorAll('iframe')).map(function (f) { return f.src; }).slice(0, 20),
      apis: P.apis,
      problems: uniq(),
      ws: P.ws
    };
    var s = JSON.stringify(out, null, 1);
    console.log(out);
    try {
      var blob = new Blob([s], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'probe.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      console.log('[探测] probe.json 已下载');
    } catch (e) {
      console.log('%c复制下面这段给我：', 'font-weight:bold');
      console.log(s);
    }
    return out;
  };

  console.log('%c[探测] 已挂上。现在去点开一节历史课堂的课件 / 回放，翻两页，然后 __qcProbeReport() / __qcProbeDump()',
    'color:#4f8cff;font-weight:bold');
})();
