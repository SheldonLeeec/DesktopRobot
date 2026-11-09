/* 「云端来信」的云形外壳。
 *
 * 云不是一个圆角矩形加几个半圆。卡通云朵的做法是：
 * **一堆大小、高矮都不一样的团挤在一起，取它们的并集轮廓**。
 * 这里的团是**椭圆**（宽是高的 1.3 倍）：同宽度的正圆会把冠顶顶得很高，
 * 窗口一矮，正文就被云吃掉——衣橱、待办这类方窗口尤其明显。
 *
 * 轮廓按椭圆交点走弧线：
 *   · 顶上一排椭圆（3~7 个），宽高比一致；大小走「中间最高、两头收小」的弧
 *     再叠一点抖动，小的中心还更低，形成「大团之间夹着小团」；
 *   · 相邻两个团求上方交点，用 A 命令沿各自椭圆走到交点，
 *     交界处自然形成向下的折痕；
 *   · 侧壁从最左/最右两个团的赤道往下，微微外鼓，底部压平、四角大圆角；
 *   · 整块一条闭合路径 → 一条渐变填满，没有任何接缝；
 *     顶部逐个团的白色柔光、底部渐暗、四周轻压暗，云才有体积。
 *
 * 尺寸按 k = min(w,h)/460 缩放，聊天面板那种小窗不会被云沿吃掉半个面板。
 */
(() => {
  const SHELL = 'body > .card,body > .wrap,body > .app,.studio,.qc-pw,.qc-chat';
  const SVGNS = 'http://www.w3.org/2000/svg';
  const shells = new Map(), guards = new WeakMap(), watched = new WeakSet();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const n1 = (v) => Number(v).toFixed(1);

  /* 云团宽高比。宽 > 高 是卡通云的命门：
     正圆团铺满同样宽度时，冠顶高度会翻 1.4 倍，矮窗里正文直接被挤没。 */
  const AR = 1.32;

  /* 两个圆的上方交点（云团之间的折痕就落在这里） */
  function cross(c1, r1, c2, r2) {
    const dx = c2.x - c1.x, dy = c2.y - c1.y;
    const d = Math.hypot(dx, dy) || 1;
    const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
    const h2 = r1 * r1 - a * a;
    if (h2 <= 0) return { x: (c1.x + c2.x) / 2, y: Math.min(c1.y, c2.y) - Math.min(r1, r2) * 0.8 };
    const h = Math.sqrt(h2);
    const mx = c1.x + (dx * a) / d, my = c1.y + (dy * a) / d;
    const p1 = { x: mx + (dy / d) * h, y: my - (dx / d) * h };
    const p2 = { x: mx - (dy / d) * h, y: my + (dx / d) * h };
    return p1.y < p2.y ? p1 : p2;
  }

  function geometry(w, h, k) {
    const MX = 12 * k, MB = 11 * k, MT = 6 * k;
    const span = w - MX * 2;
    const ov = 0.74;
    /* 团的大小走一条「中间最高、两头收小」的弧，再叠一点不规则抖动。
       两头不收的话，最外侧那团会顶到边角上，轮廓看起来像被切平了。 */
    const jit = [1, .93, 1.06, .97, 1.03, .95];
    const pat = (n, i) => (0.74 + 0.42 * Math.sin(Math.PI * (i + 0.5) / n)) * jit[i % jit.length];

    /* 一排放几个团：先按宽度估，再按「冠顶不能超过窗口高度三成」往上加。
       加团 = 团变小 = 冠更矮，但轮廓还是云。 */
    const build = (n) => {
      let rx = Array.from({ length: n }, (_, i) => pat(n, i) * Math.min(span / 4.6, 92 * k));
      const fit = () => {
        let t = rx[0] + rx[n - 1];
        for (let i = 0; i < n - 1; i++) t += ov * (rx[i] + rx[i + 1]);
        return t;
      };
      const f = span / fit();
      rx = rx.map((r) => r * f);
      const ry = rx.map((r) => r / AR);
      const rMax = Math.max(...ry);
      const baseY = MT + 2.4 * k + rMax;
      const circles = [];
      let x = MX + rx[0];
      circles.push({ x, y: baseY + (rMax - ry[0]) * .18, rx: rx[0], ry: ry[0] });
      for (let i = 1; i < n; i++) {
        x += ov * (rx[i - 1] + rx[i]);
        circles.push({ x, y: baseY + (rMax - ry[i]) * .18, rx: rx[i], ry: ry[i] });
      }
      return { n, circles, rMax, baseY };
    };

    let n = clamp(Math.round((span - 54 * k) / (118 * k)), 3, 7);
    let g = build(n);
    while (g.baseY > h * .30 && g.n < 10) { g = build(++n); }

    const circles = g.circles, rMax = g.rMax, baseY = g.baseY;
    const by1 = h - MB;
    const bx0 = circles[0].x - circles[0].rx;
    const bx1 = circles[g.n - 1].x + circles[g.n - 1].rx;
    const R = Math.min(32 * k, (bx1 - bx0) / 3);
    const bow = 3.2 * k;

    /* 椭圆求交太麻烦：把 y 按 AR 拉一下，椭圆 (rx,ry) 就变成半径 rx 的圆
       （因为 rx = AR·ry），交点可以用圆与圆那套算，算完再按原比例压回去。
       参数角在「拉过」的圆和原椭圆上是同一个值，所以端点可以直接用。 */
    const SY = (y) => baseY + (y - baseY) * AR;
    const UY = (Y) => baseY + (Y - baseY) / AR;

    const TAU = Math.PI * 2;
    const at = (c, a) => ({ x: c.x + c.rx * Math.cos(a), y: c.y + c.ry * Math.sin(a) });
    const arcTo = (c, from, to, pt) => {
      const s = (((to - from) % TAU) + TAU) % TAU;
      return ` A ${n1(c.rx)} ${n1(c.ry)} 0 ${s > Math.PI ? 1 : 0} 1 ${n1(pt.x)} ${n1(pt.y)}`;
    };
    const fillet = 0.11;                    // 圆角占的弧度
    let d = `M ${n1(bx0)} ${n1(circles[0].y)}`;
    let curAng = Math.PI;                   // 最左边那点
    for (let i = 0; i < g.n; i++) {
      const c = circles[i];
      if (i < g.n - 1) {
        const nx = circles[i + 1];
        const p = cross(
          { x: c.x, y: SY(c.y) }, c.rx,
          { x: nx.x, y: SY(nx.y) }, nx.rx
        );
        const px = p.x, py = UY(p.y);
        const aEnd = Math.atan2(p.y - SY(c.y), p.x - c.x) - fillet;
        const q1 = at(c, aEnd);
        d += arcTo(c, curAng, aEnd, q1);
        const aStart = Math.atan2(p.y - SY(nx.y), p.x - nx.x) + fillet;
        const q2 = at(nx, aStart);
        d += ` Q ${n1(px)} ${n1(py)} ${n1(q2.x)} ${n1(q2.y)}`;
        curAng = aStart;
      } else {
        d += arcTo(c, curAng, 0, { x: c.x + c.rx, y: c.y });
      }
    }
    d += ` C ${n1(bx1 + bow)} ${n1(circles[g.n - 1].y + (by1 - circles[g.n - 1].y) * .3)} ${n1(bx1 + bow)} ${n1(by1 - R - (by1 - circles[g.n - 1].y) * .2)} ${n1(bx1)} ${n1(by1 - R)}`;
    d += ` A ${n1(R)} ${n1(R)} 0 0 1 ${n1(bx1 - R)} ${n1(by1)}`;
    d += ` L ${n1(bx0 + R)} ${n1(by1)}`;
    d += ` A ${n1(R)} ${n1(R)} 0 0 1 ${n1(bx0)} ${n1(by1 - R)}`;
    d += ` C ${n1(bx0 - bow)} ${n1(by1 - R - (by1 - circles[0].y) * .2)} ${n1(bx0 - bow)} ${n1(circles[0].y + (by1 - circles[0].y) * .3)} ${n1(bx0)} ${n1(circles[0].y)}`;
    d += ' Z';

    return { MX, MB, MT, body: d, circles, baseY, by1, bx0, bx1, rMax, R };
  }

  function star(cx, cy, r, o) {
    const q = r * 0.15;
    return `<path d="M ${n1(cx)} ${n1(cy - r)} Q ${n1(cx + q)} ${n1(cy - q)} ${n1(cx + r)} ${n1(cy)} Q ${n1(cx + q)} ${n1(cy + q)} ${n1(cx)} ${n1(cy + r)} Q ${n1(cx - q)} ${n1(cy + q)} ${n1(cx - r)} ${n1(cy)} Q ${n1(cx - q)} ${n1(cy - q)} ${n1(cx)} ${n1(cy - r)} Z" fill="#ffffff" opacity="${o}"/>`;
  }

  function draw(el, svg) {
    const w = el.offsetWidth, h = el.offsetHeight;
    if (!w || !h) return;
    const k = clamp(Math.min(w, h) / 460, .5, 1);
    const g = geometry(w, h, k);

    /* 内容内缩：顶边让开云团，左右/底部让开侧壁和底沿。
       侧边只留 24（原 34）：衣橱这种密排界面，两边各多 10px 就是
       「标签换行 / 卡片变窄」的差别。 */
    el.style.setProperty('--cloud-t', Math.round(g.baseY + 6 * k) + 'px');
    el.style.setProperty('--cloud-l', Math.round(Math.max(16, 24 * k)) + 'px');
    el.style.setProperty('--cloud-r', Math.round(Math.max(16, 24 * k)) + 'px');
    el.style.setProperty('--cloud-b', Math.round(Math.max(14, 22 * k)) + 'px');

    /* 折痕不单独画：椭圆团压扁之后凹口本来就很浅，
       再往上压一块阴影只会像蹭脏的灰点。体积交给下面那层白色柔光。 */

    /* 每个云团单独一块白色柔光：底是淡蓝，云团是白的，才看得出是一团一团鼓起来的 */
    const topLight = g.circles.map((c) => {
      return `<ellipse cx="${n1(c.x)}" cy="${n1(c.y - c.ry * .42)}" rx="${n1(c.rx * .72)}" ry="${n1(c.ry * .52)}" fill="#ffffff" opacity=".58"/>`;
    }).join('');

    const band = 32 * k;
    const spark = `
      ${star(band * .46, g.baseY + 96 * k, 4.2 * k, .85)}
      ${star(w - band * .42, h * .52, 3.2 * k, .72)}
      ${star(band * .56, h * .74, 2.7 * k, .58)}`;

    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.innerHTML = `
      <defs>
        <linearGradient id="qcBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fbfdff"/>
          <stop offset=".24" stop-color="#f5fafe"/>
          <stop offset=".52" stop-color="#e8f3fc"/>
          <stop offset=".78" stop-color="#d9e9f8"/>
          <stop offset="1" stop-color="#c6ddf2"/>
        </linearGradient>
        <linearGradient id="qcUnder" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#79a2c6" stop-opacity="0"/>
          <stop offset=".5" stop-color="#79a2c6" stop-opacity=".08"/>
          <stop offset="1" stop-color="#5f8ab0" stop-opacity=".3"/>
        </linearGradient>
        <radialGradient id="qcSun" cx=".5" cy=".5" r=".5">
          <stop offset="0" stop-color="#ffe6b8" stop-opacity=".45"/>
          <stop offset="1" stop-color="#ffe6b8" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="qcVolume" cx=".5" cy=".44" r=".62">
          <stop offset=".5" stop-color="#8fb3d2" stop-opacity="0"/>
          <stop offset="1" stop-color="#8fb3d2" stop-opacity=".13"/>
        </radialGradient>
        <clipPath id="qcClip"><path d="${g.body}"/></clipPath>
        <filter id="qcDrop" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="${(4 * k).toFixed(1)}" stdDeviation="${(6.5 * k).toFixed(1)}" flood-color="#4e7398" flood-opacity=".16"/>
        </filter>
        <filter id="qcSoft" x="-70%" y="-70%" width="240%" height="240%">
          <feGaussianBlur stdDeviation="${(10 * k).toFixed(1)}"/>
        </filter>
      </defs>

      <g filter="url(#qcDrop)">
        <path d="${g.body}" fill="url(#qcBody)" stroke="#b7d0e5" stroke-width="${(1.3 * Math.max(.78, k)).toFixed(2)}"/>
      </g>

      <g clip-path="url(#qcClip)">
        <!-- 整片顶部柔光 -->
        <g filter="url(#qcSoft)">${topLight}</g>
        <!-- 底部渐暗 -->
        <rect x="0" y="${n1(g.baseY)}" width="${w}" height="${n1(h - g.baseY)}" fill="url(#qcUnder)"/>
        <!-- 右上一点午后暖光 -->
        <ellipse cx="${n1(w * .84)}" cy="${n1(g.baseY - g.rMax * .35)}" rx="${n1(w * .26)}" ry="${n1(g.rMax * .7)}" fill="url(#qcSun)"/>
        <!-- 四周轻压，做出体积 -->
        <rect width="${w}" height="${h}" fill="url(#qcVolume)"/>
      </g>

      ${spark}
    `;
  }

  /* 云面只画一次，之后靠 ResizeObserver 跟着窗口尺寸重画。
     svg 必须始终是 shell 的第一个子节点，否则会被正文盖住。 */
  function art(el) {
    let svg = el.querySelector(':scope > .qc-cloud-art');
    if (svg) return svg;
    svg = document.createElementNS(SVGNS, 'svg');
    svg.classList.add('qc-cloud-art');
    svg.setAttribute('aria-hidden', 'true');
    el.prepend(svg);
    return svg;
  }

  /* 有的窗口（番茄钟）每次刷新都重写整块 innerHTML，注入的云会被一起清掉，
     界面就只剩一层半透明。这里守着 shell：云不见了就立刻补回去并重画。 */
  function guard(el, svg) {
    if (guards.has(el)) return;
    const mo = new MutationObserver(() => {
      if (svg.parentNode === el && svg.isConnected) return;
      el.prepend(svg);
      draw(el, svg);
    });
    mo.observe(el, { childList: true });
    guards.set(el, mo);
  }

  function watch(root) {
    if (watched.has(root)) return;
    watched.add(root);
    new MutationObserver((records) => {
      const hit = records.some((r) => [...r.addedNodes].some((n) =>
        n.nodeType === 1 && !n.closest?.('.qc-cloud-art') &&
        (n.matches?.(SHELL) || n.querySelector?.(SHELL))));
      if (hit) sync();
    }).observe(root, { childList: true, subtree: true });
  }

  function sync() {
    const shadow = window.__QC?.S?.shadow;
    const roots = [document, ...(shadow ? [shadow] : [])];
    const active = window.QCTheme.get().skin === 'cloud';
    roots.forEach((root) => {
      watch(root === document ? document.body : root);
      root.querySelectorAll(SHELL).forEach((el) => {
        el.classList.toggle('qc-cloud-shell', active);
        if (!active) return;
        const svg = art(el);
        guard(el, svg);
        if (shells.has(el)) return;
        const observer = new ResizeObserver(() => draw(el, svg));
        observer.observe(el);
        shells.set(el, observer);
        draw(el, svg);
      });
    });
    shells.forEach((observer, el) => {
      if (el.isConnected) return;
      observer.disconnect(); shells.delete(el);
      const g = guards.get(el); if (g) { g.disconnect(); guards.delete(el); }
    });
  }
  document.addEventListener('qc-theme-change', sync);
  document.addEventListener('DOMContentLoaded', sync);
  sync();
})();
