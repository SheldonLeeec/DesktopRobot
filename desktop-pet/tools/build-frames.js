/* 生成桌面窗口用的九宫格边框材质（SVG）。
 *
 * 规格：画布 480×480，按 2 倍图绘制，落到界面是 24px 上下。
 * 中间区域会被 border-image 丢弃，只保留四边和四角。
 * 边条用 stretch：金属/木纹/藤蔓都不需要平铺，拉伸不会产生接缝，
 * 也不会出现「一段一段」的明暗块。 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'renderer', 'frames');
const S = 480;

const n = (v) => Math.round(v * 100) / 100;
const head = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" shape-rendering="geometricPrecision">${body}</svg>`;

// 一片叶子：两段贝塞尔，比椭圆更像叶子
function leaf(cx, cy, len, wid, rot, fill, op = 1, vein = null) {
  const d = `M0 0 C${n(len * 0.45)} ${n(-wid)} ${n(len)} ${n(-wid * 0.55)} ${n(len)} 0 C${n(len)} ${n(wid * 0.55)} ${n(len * 0.45)} ${n(wid)} 0 0 Z`;
  const mid = vein ? `<path d="M0 0 L${n(len * 0.86)} 0" stroke="${vein}" stroke-width="${n(wid * 0.22)}" opacity=".5"/>` : '';
  return `<g transform="translate(${n(cx)} ${n(cy)}) rotate(${rot})" opacity="${op}"><path d="${d}" fill="${fill}"/>${mid}</g>`;
}

function spray(x, y, dir, s, c) {
  // dir: 0 朝右、90 朝下、180 朝左、270 朝上
  const r = (a) => a + dir;
  return [
    leaf(x, y, 11 * s, 4.6 * s, r(-26), c.light, 0.95, c.dark),
    leaf(x, y, 12 * s, 5 * s, r(14), c.mid, 1, c.dark),
    leaf(x + Math.cos(dir * Math.PI / 180) * 3, y + Math.sin(dir * Math.PI / 180) * 3, 9 * s, 3.8 * s, r(-58), c.deep, 0.92, c.dark)
  ].join('');
}

/* ---------------- 藤蔓大树 ---------------- */
function tree() {
  // 明度层级：木板=中间调，树干=最亮，枝/藤/根=最深，叶=亮绿。
  // 叶子的朝向跟着边条走（上边横着长、右边竖着长），缩到 1x 才看得清。
  const barkHi = '#c99257', bark = '#9a6938', barkLo = '#5f3b1c', barkLine = '#33200f';
  const leafHi = '#a9d46b', leafMid = '#82b24c', leafLo = '#5c8336', leafEdge = '#2f4419';
  const woodDark = '#3a2410';

  let grain = '';
  for (let i = 0; i < 7; i++) {
    const x = 4 + i * 8;
    grain += `<path d="M${n(x)} 0 C${n(x + (i % 2 ? 7 : -6))} 130 ${n(x + (i % 2 ? -8 : 6))} 330 ${n(x + (i % 2 ? 2 : -4))} 480"
      stroke="${i % 2 ? barkHi : barkLine}" stroke-width="${i % 2 ? 2.2 : 4.4}" fill="none" opacity="${i % 2 ? 0.42 : 0.5}"/>`;
  }

  const trunk = `<path d="M0 0 H56 C49 62 58 118 51 176 C44 236 56 292 50 350 C45 404 54 446 58 480 H0 Z" fill="url(#bark)"/>`;
  const treeKnot = (cx, cy, rx, ry) => `<g opacity=".9" transform="rotate(8 ${cx} ${cy})">
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${bark}"/>
      <ellipse cx="${cx}" cy="${cy}" rx="${n(rx * 0.72)}" ry="${n(ry * 0.72)}" fill="${barkLo}"/>
      <ellipse cx="${cx}" cy="${cy}" rx="${n(rx * 0.42)}" ry="${n(ry * 0.42)}" fill="${bark}"/>
      <ellipse cx="${cx}" cy="${cy}" rx="${n(rx * 0.18)}" ry="${n(ry * 0.2)}" fill="${barkLine}"/>
    </g>`;
  const knots = treeKnot(27, 152, 10, 15) + treeKnot(31, 352, 8.6, 12);

  // 主枝：贴着上边条中间走，粗 11
  const branch = `<path d="M34 46 C110 20 190 26 268 18 C340 10 412 16 480 22" stroke="url(#branch)" stroke-width="12" fill="none" stroke-linecap="round"/>`;
  const twigs = [
    `<path d="M110 24 C104 12 96 6 86 2" stroke="${woodDark}" stroke-width="4.4" fill="none" stroke-linecap="round"/>`,
    `<path d="M232 21 C232 10 238 4 244 0" stroke="${woodDark}" stroke-width="4" fill="none" stroke-linecap="round"/>`,
    `<path d="M356 15 C356 6 362 2 368 0" stroke="${woodDark}" stroke-width="3.8" fill="none" stroke-linecap="round"/>`
  ].join('');

  // 上边：叶簇顺着枝条左右伸，叶长 24~28
  let leaves = '';
  [74, 132, 190, 250, 308, 366, 424, 466].forEach((x, i) => {
    const y = 14 + (i % 2 ? 10 : 0);
    leaves += leaf(x, y, 26, 8.4, i % 2 ? 8 : -6, leafHi, 0.97, leafEdge);
    leaves += leaf(x, y + 12, 23, 7.6, i % 2 ? 152 : 172, leafMid, 0.96, leafEdge);
    leaves += leaf(x + 2, y + 24, 18, 6.2, i % 2 ? 24 : 158, leafLo, 0.9, leafEdge);
  });
  // 枝下向面板里探出的两簇
  [300, 392].forEach((x) => {
    leaves += leaf(x, 40, 19, 6.6, 96, leafMid, 0.95, leafEdge);
    leaves += leaf(x + 14, 41, 16, 5.8, 78, leafHi, 0.9, leafEdge);
  });

  // 右边：垂藤 + 沿边竖着长的叶子
  const vine = `<path d="M458 44 C448 104 468 158 454 214 C444 268 466 322 456 376 C452 412 460 448 458 480" stroke="${woodDark}" stroke-width="9" fill="none" stroke-linecap="round"/>
    <path d="M458 44 C448 104 468 158 454 214 C444 268 466 322 456 376 C452 412 460 448 458 480" stroke="${barkHi}" stroke-width="1.8" fill="none" opacity=".35"/>`;
  let vineLeaves = '';
  for (let y = 66, i = 0; y < 464; y += 48, i++) {
    vineLeaves += leaf(460, y, 21, 7, i % 2 ? 84 : 264, leafMid, 0.96, leafEdge);
    vineLeaves += leaf(450, y + 20, 17, 5.8, i % 2 ? 118 : 232, leafHi, 0.9, leafEdge);
  }

  // 底边：盘根 + 草
  const roots = `<path d="M0 444 C80 434 140 458 226 448 C312 438 380 462 480 448 L480 480 H0 Z" fill="url(#root)"/>
    <path d="M58 450 C118 470 178 456 238 470" stroke="${woodDark}" stroke-width="8" fill="none" opacity=".9" stroke-linecap="round"/>
    <path d="M250 448 C312 464 372 454 434 466" stroke="${woodDark}" stroke-width="7" fill="none" opacity=".8" stroke-linecap="round"/>`;
  let grass = '';
  for (let x = 24; x < 478; x += 20) {
    const h = 15 + ((x * 5) % 12);
    grass += `<path d="M${x} 480 C${x - 4} ${480 - h * 0.55} ${x + 1} ${480 - h} ${x + 7} ${480 - h}" stroke="${x % 40 ? leafMid : leafHi}" stroke-width="3.2" fill="none" stroke-linecap="round" opacity=".92"/>`;
    grass += `<path d="M${x + 4} 480 C${x + 9} ${480 - h * 0.5} ${x + 13} ${480 - h * 0.88} ${x + 18} ${480 - h * 0.8}" stroke="${leafLo}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".82"/>`;
  }

  // 角件
  const cornerKnot = `<ellipse cx="28" cy="24" rx="14" ry="16" fill="${barkLine}"/>
    <ellipse cx="28" cy="24" rx="8.4" ry="10.4" fill="${bark}"/>
    <ellipse cx="28" cy="24" rx="3.6" ry="5" fill="${barkLine}"/>`;
  const tip = leaf(452, 22, 24, 8, -18, leafHi, 1, leafEdge) + leaf(466, 34, 21, 7, 46, leafMid, 1, leafEdge) + leaf(440, 34, 17, 6, -70, leafLo, 0.95, leafEdge);
  const rootFlare = `<path d="M0 462 C26 438 48 444 60 480" fill="${woodDark}" opacity=".92"/>`;

  return head(`
  <defs>
    <linearGradient id="board" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#6b4826"/><stop offset=".5" stop-color="#5a3a1d"/><stop offset="1" stop-color="#482c14"/>
    </linearGradient>
    <linearGradient id="bark" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${barkLo}"/><stop offset=".2" stop-color="${bark}"/><stop offset=".52" stop-color="${barkHi}"/><stop offset=".8" stop-color="${bark}"/><stop offset="1" stop-color="${barkLo}"/>
    </linearGradient>
    <linearGradient id="branch" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#523415"/><stop offset=".5" stop-color="${woodDark}"/><stop offset="1" stop-color="#241405"/>
    </linearGradient>
    <linearGradient id="root" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#4a2e17"/><stop offset="1" stop-color="#2c1a0b"/>
    </linearGradient>
  </defs>
  <rect width="${S}" height="${S}" fill="url(#board)"/>
  ${Array.from({ length: 14 }, (_, i) => `<path d="M0 ${6 + i * 34} C150 ${2 + i * 34} 330 ${10 + i * 34} ${S} ${5 + i * 34}" stroke="#3f2715" stroke-width="1.6" fill="none" opacity=".14"/>`).join('')}
  ${trunk}${grain}${knots}
  ${branch}${twigs}${leaves}
  ${vine}${vineLeaves}
  ${roots}${grass}
  ${cornerKnot}${tip}${rootFlare}
  <path d="M56 44 H436 V432 H56 Z" fill="none" stroke="#2a1a0d" stroke-width="3.4" opacity=".72"/>
  <path d="M59 47 H433 V429 H59 Z" fill="none" stroke="#e0bb87" stroke-width="1.6" opacity=".3"/>
`);
}

/* ---------------- 木屋窗框 ---------------- */
function wood() {
  return head(`
  <defs>
    <linearGradient id="plank" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#9b6f43"/><stop offset=".18" stop-color="#8a6039"/><stop offset=".8" stop-color="#6d4828"/><stop offset="1" stop-color="#54351c"/>
    </linearGradient>
    <linearGradient id="plankv" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#96693f"/><stop offset=".2" stop-color="#855a34"/><stop offset=".82" stop-color="#6a4626"/><stop offset="1" stop-color="#503219"/>
    </linearGradient>
    <radialGradient id="nail" cx=".35" cy=".3" r=".8">
      <stop offset="0" stop-color="#ffe9bd"/><stop offset=".6" stop-color="#c9a367"/><stop offset="1" stop-color="#6d4a24"/>
    </radialGradient>
  </defs>
  <rect width="${S}" height="${S}" fill="url(#plank)"/>
  <rect width="${S}" height="48" fill="url(#plank)"/>
  <rect y="${S - 48}" width="${S}" height="48" fill="url(#plank)"/>
  <rect width="48" height="${S}" fill="url(#plankv)"/>
  <rect x="${S - 48}" width="48" height="${S}" fill="url(#plankv)"/>
  <!-- 板缝 -->
  <path d="M0 24 H${S} M0 ${S - 24} H${S} M24 0 V${S} M${S - 24} 0 V${S}" stroke="#3d2614" stroke-width="2" opacity=".55"/>
  <path d="M0 20 H${S} M0 ${S - 28} H${S} M20 0 V${S} M${S - 28} 0 V${S}" stroke="#c79a68" stroke-width="1.4" opacity=".28"/>
  <!-- 木纹 -->
  ${Array.from({ length: 9 }, (_, i) => `<path d="M0 ${8 + i * 5.4} C120 ${4 + i * 5.4} 320 ${12 + i * 5.4} ${S} ${7 + i * 5.4}" stroke="#3a2311" stroke-width="1.1" fill="none" opacity=".13"/>`).join('')}
  <!-- 四角斜接 -->
  ${[[0, 0, 1, 1], [S, 0, -1, 1], [0, S, 1, -1], [S, S, -1, -1]].map(([x, y, dx, dy]) =>
    `<path d="M${x + 48 * dx} ${y} L${x} ${y} L${x} ${y + 48 * dy}" stroke="#2c1a0c" stroke-width="3" fill="none" opacity=".7"/>`).join('')}
  <!-- 角钉 -->
  ${[[24, 24], [S - 24, 24], [24, S - 24], [S - 24, S - 24]].map(([x, y]) =>
    `<circle cx="${x}" cy="${y}" r="6.4" fill="url(#nail)" stroke="#4a2f16" stroke-width="1.2"/><circle cx="${x - 2}" cy="${y - 2}" r="1.7" fill="#fff6de" opacity=".65"/>`).join('')}
  <!-- 内沿 -->
  <path d="M48 48 H${S - 48} V${S - 48} H48 Z" fill="none" stroke="#2a1809" stroke-width="5" opacity=".8"/>
  <path d="M51 51 H${S - 51} V${S - 51} H51 Z" fill="none" stroke="#e0b989" stroke-width="1.3" opacity=".3"/>
`);
}

/* ---------------- 舷窗：黄铜 / 不锈钢 ---------------- */
function porthole({ brass = true } = {}) {
  const c = brass
    ? { g: ['#ffeec6', '#d8ae6c', '#a3763f', '#6d4723', '#4a2f14', '#2c1a0a'], dark: '#1d1106', light: '#fff6d8',
        rivet: ['#fff4d0', '#cfa663', '#6b4823'], tint: '#6b3f19', patina: '#4c6b52' }
    : { g: ['#ffffff', '#cfe0ee', '#9fb4c7', '#6c8399', '#4b6076', '#2b3a4a'], dark: '#0b1219', light: '#ffffff',
        rivet: ['#ffffff', '#c2d3e2', '#48596b'], tint: '#33465c', patina: '#5d6f80' };

  const B = 48, inset = 24;
  const [hi, lip, mid, groove, rim] = [c.g[0], c.g[1], c.g[2], c.g[4], c.g[5]];

  // 每条边单独一条“横截面”渐变：外沿暗边 → 高光 → 中间调 → 沟槽阴影 → 内沿亮唇。
  // 这样边条本身有起伏，不是一整片颜色。
  const strip = (id, x1, y1, x2, y2) => `
    <linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${rim}"/>
      <stop offset=".07" stop-color="${hi}"/>
      <stop offset=".19" stop-color="${lip}"/>
      <stop offset=".55" stop-color="${mid}"/>
      <stop offset=".74" stop-color="${groove}"/>
      <stop offset=".86" stop-color="${lip}"/>
      <stop offset="1" stop-color="${hi}"/>
    </linearGradient>`;

  const corner = (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="13" fill="${rim}" opacity=".5"/>
    <circle cx="${cx}" cy="${cy}" r="11" fill="url(#riv)" stroke="${rim}" stroke-width="1.6"/>
    <path d="M${cx - 7.6} ${cy}h15.2" stroke="${rim}" stroke-width="2.8" stroke-linecap="round" opacity=".9"/>
    <circle cx="${cx - 3.2}" cy="${cy - 3.6}" r="2.8" fill="#fff" opacity=".38"/>`;

  let brush = '';
  for (let x = 0.6; x < S; x += 2.1) {
    const o = 0.03 + ((Math.round(x * 7) % 5) * 0.012);
    brush += `<line x1="${n(x)}" y1="0" x2="${n(x)}" y2="${S}" stroke="${hi}" stroke-width=".7" opacity="${o}"/>`;
  }

  return head(`
  <defs>
    ${strip('edge-t', 0, 0, 0, B)}
    ${strip('edge-b', 0, S, 0, S - B)}
    ${strip('edge-l', 0, 0, B, 0)}
    ${strip('edge-r', S, 0, S - B, 0)}
    ${['tl', 'tr', 'br', 'bl'].map((k) => {
      const cxy = { tl: [44, 44], tr: [S - 44, 44], br: [S - 44, S - 44], bl: [44, S - 44] }[k];
      return `<radialGradient id="corner-${k}" cx="${cxy[0]}" cy="${cxy[1]}" r="44" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="${hi}"/><stop offset=".08" stop-color="${lip}"/><stop offset=".2" stop-color="${groove}"/>
        <stop offset=".45" stop-color="${mid}"/><stop offset=".8" stop-color="${lip}"/><stop offset=".93" stop-color="${hi}"/>
        <stop offset="1" stop-color="${rim}"/>
      </radialGradient>`;
    }).join('')}
    <radialGradient id="riv" cx=".34" cy=".28" r=".8">
      <stop offset="0" stop-color="${c.rivet[0]}"/><stop offset=".52" stop-color="${c.rivet[1]}"/><stop offset="1" stop-color="${c.rivet[2]}"/>
    </radialGradient>
    <filter id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".62" numOctaves="4" seed="9" result="n"/>
      <feColorMatrix in="n" type="saturate" values="0"/>
      <feComponentTransfer><feFuncA type="linear" slope=".22"/></feComponentTransfer>
    </filter>
  </defs>

  <!-- 底：环的基色 -->
  <rect x="${inset}" y="${inset}" width="${S - inset * 2}" height="${S - inset * 2}" rx="22" fill="none" stroke="${mid}" stroke-width="${B}"/>
  <!-- 四条直边各自的横截面明暗（只铺直段，四角留给角件） -->
  <rect x="${B}" y="0" width="${S - B * 2}" height="${B}" fill="url(#edge-t)"/>
  <rect x="${B}" y="${S - B}" width="${S - B * 2}" height="${B}" fill="url(#edge-b)"/>
  <rect x="0" y="${B}" width="${B}" height="${S - B * 2}" fill="url(#edge-l)"/>
  <rect x="${S - B}" y="${B}" width="${B}" height="${S - B * 2}" fill="url(#edge-r)"/>
  <!-- 四个圆角：沿半径方向的明暗，和直边接得上 -->
  <path d="M0 44 A44 44 0 0 1 44 0 L48 0 L48 48 L0 48 Z" fill="url(#corner-tl)"/>
  <path d="M${S - 44} 0 A44 44 0 0 1 ${S} 44 L${S} 48 L${S - 48} 48 L${S - 48} 0 Z" fill="url(#corner-tr)"/>
  <path d="M${S} ${S - 44} A44 44 0 0 1 ${S - 44} ${S} L${S - 48} ${S} L${S - 48} ${S - 48} L${S} ${S - 48} Z" fill="url(#corner-br)"/>
  <path d="M44 ${S} A44 44 0 0 1 0 ${S - 44} L0 ${S - 48} L48 ${S - 48} L48 ${S} Z" fill="url(#corner-bl)"/>
  <!-- 拉丝 -->
  ${brush}
  <!-- 机加工沟槽：暗线 + 亮边 -->
  <rect x="17" y="17" width="${S - 34}" height="${S - 34}" rx="30" fill="none" stroke="${rim}" stroke-width="2.6" opacity=".5"/>
  <rect x="19.4" y="19.4" width="${S - 38.8}" height="${S - 38.8}" rx="28" fill="none" stroke="${hi}" stroke-width="1.4" opacity=".4"/>
  <!-- 外沿硬边 -->
  <rect x="2" y="2" width="${S - 4}" height="${S - 4}" rx="43" fill="none" stroke="${rim}" stroke-width="3.4" opacity=".92"/>
  <rect x="5.4" y="5.4" width="${S - 10.8}" height="${S - 10.8}" rx="40" fill="none" stroke="${hi}" stroke-width="1.3" opacity=".5"/>
  <!-- 内沿：深槽 + 亮唇 + 往玻璃里的一点过渡 -->
  <rect x="${B - 1.6}" y="${B - 1.6}" width="${S - (B - 1.6) * 2}" height="${S - (B - 1.6) * 2}" fill="none" stroke="${rim}" stroke-width="6" opacity=".85"/>
  <rect x="${B + 2.2}" y="${B + 2.2}" width="${S - (B + 2.2) * 2}" height="${S - (B + 2.2) * 2}" fill="none" stroke="${hi}" stroke-width="2" opacity=".62"/>
  <rect x="${B + 6}" y="${B + 6}" width="${S - (B + 6) * 2}" height="${S - (B + 6) * 2}" fill="none" stroke="${c.tint}" stroke-width="6" opacity=".14"/>
  <!-- 氧化斑：只放在角件里，不会跨切片 -->
  <ellipse cx="34" cy="440" rx="14" ry="8" fill="${c.patina}" opacity="${brass ? 0.2 : 0.14}"/>
  <ellipse cx="452" cy="60" rx="11" ry="6" fill="${c.patina}" opacity="${brass ? 0.16 : 0.12}"/>
  <!-- 细划痕：只在角件范围内 -->
  <g stroke="${hi}" stroke-width="1.1" opacity=".2">
    <path d="M10 40 L34 16"/><path d="M444 40 L468 16"/><path d="M14 444 L38 468"/>
  </g>
  <!-- 金属噪点 -->
  <rect width="${S}" height="${S}" filter="url(#grain)" opacity=".55"/>
  ${corner(44, 44)}${corner(S - 44, 44)}${corner(44, S - 44)}${corner(S - 44, S - 44)}
`);
}

/* 单颗铆钉平铺片：给 ::before 用 background-repeat 铺满四条边，
   这样间距均匀，也不会像边条那样被拉伸。黄铜和不锈钢各一份。 */
function rivetTile({ steel = false } = {}) {
  const c = steel
    ? { hi: '#ffffff', mid: '#c2d3e2', lo: '#48596b', dark: '#16222e' }
    : { hi: '#fff6da', mid: '#d3aa66', lo: '#6b4823', dark: '#3d2611' };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <defs><radialGradient id="r" cx=".34" cy=".28" r=".8">
    <stop offset="0" stop-color="${c.hi}"/><stop offset=".52" stop-color="${c.mid}"/><stop offset="1" stop-color="${c.lo}"/>
  </radialGradient></defs>
  <circle cx="16" cy="16" r="4.6" fill="${c.dark}" opacity=".45"/>
  <circle cx="16" cy="16" r="3.8" fill="url(#r)" stroke="${c.lo}" stroke-width=".9"/>
  <circle cx="14.7" cy="14.4" r="1.2" fill="#fff" opacity=".6"/>
</svg>`;
}

/* ---------------- 街机机箱 ---------------- */
function arcade() {
  const deep = '#0a0e18', base = '#2b3category';
  return head(`
  <defs>
    <linearGradient id="bezel" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3d4c70"/><stop offset=".35" stop-color="#2a3550"/><stop offset="1" stop-color="#161d2e"/>
    </linearGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7ff0e4"/><stop offset="1" stop-color="#2b8f88"/>
    </linearGradient>
  </defs>
  <rect width="${S}" height="${S}" fill="url(#bezel)"/>
  <!-- 扫描线 -->
  ${Array.from({ length: 60 }, (_, i) => `<rect y="${i * 8}" width="${S}" height="3" fill="#0d1220" opacity=".08"/>`).join('')}
  <!-- 外沿 -->
  <rect x="2" y="2" width="${S - 4}" height="${S - 4}" fill="none" stroke="${deep}" stroke-width="4"/>
  <!-- 青色霓虹内条 + 黄线 -->
  <rect x="12" y="12" width="${S - 24}" height="${S - 24}" fill="none" stroke="url(#edge)" stroke-width="5"/>
  <rect x="20" y="20" width="${S - 40}" height="${S - 40}" fill="none" stroke="#f0d34f" stroke-width="2.4" opacity=".7"/>
  <!-- 四角指示灯块 -->
  ${[[44, 44], [S - 44, 44], [44, S - 44], [S - 44, S - 44]].map(([x, y]) =>
    `<rect x="${x - 15}" y="${y - 15}" width="30" height="30" rx="3" fill="#151d2e" stroke="${deep}" stroke-width="3"/>
     <rect x="${x - 9}" y="${y - 9}" width="18" height="18" rx="2" fill="#48c7bd"/>
     <rect x="${x - 9}" y="${y - 9}" width="18" height="7" rx="2" fill="#9ff7ee" opacity=".7"/>`).join('')}
  <!-- 内沿 -->
  <rect x="46" y="46" width="${S - 92}" height="${S - 92}" fill="none" stroke="${deep}" stroke-width="5"/>
  <rect x="50" y="50" width="${S - 100}" height="${S - 100}" fill="none" stroke="#6b7ba8" stroke-width="1.6" opacity=".55"/>
`);
}

/* ---------------- 云墨手札：宣纸 + 墨边 + 朱砂印 ---------------- */
function scroll() {
  const ink = '#241d16', paper = '#f1e8d4';
  return head(`
  <defs>
    <linearGradient id="inkTop" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${ink}" stop-opacity="0"/><stop offset=".55" stop-color="${ink}" stop-opacity=".18"/><stop offset="1" stop-color="${ink}" stop-opacity=".72"/>
    </linearGradient>
    <linearGradient id="inkBottom" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="${ink}" stop-opacity="0"/><stop offset=".55" stop-color="${ink}" stop-opacity=".18"/><stop offset="1" stop-color="${ink}" stop-opacity=".72"/>
    </linearGradient>
    <linearGradient id="inkLeft" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${ink}" stop-opacity="0"/><stop offset=".55" stop-color="${ink}" stop-opacity=".18"/><stop offset="1" stop-color="${ink}" stop-opacity=".72"/>
    </linearGradient>
    <linearGradient id="inkRight" x1="1" y1="0" x2="0" y2="0">
      <stop offset="0" stop-color="${ink}" stop-opacity="0"/><stop offset=".55" stop-color="${ink}" stop-opacity=".18"/><stop offset="1" stop-color="${ink}" stop-opacity=".72"/>
    </linearGradient>
  </defs>
  <rect width="${S}" height="${S}" fill="${paper}"/>
  ${Array.from({ length: 30 }, (_, i) => `<path d="M0 ${n(3 + i * 16.2)} C150 ${n(1 + i * 16.2)} 330 ${n(6 + i * 16.2)} ${S} ${n(2 + i * 16.2)}" stroke="#c9b795" stroke-width=".9" fill="none" opacity=".28"/>`).join('')}
  <!-- 四边墨色，越靠内越深 -->
  <rect width="${S}" height="48" fill="url(#inkTop)"/>
  <rect y="${S - 48}" width="${S}" height="48" fill="url(#inkBottom)"/>
  <rect width="48" height="${S}" fill="url(#inkLeft)"/>
  <rect x="${S - 48}" width="48" height="${S}" fill="url(#inkRight)"/>
  <!-- 墨点飞白 -->
  ${[[86, 30, 9, 4], [210, 20, 6, 3], [330, 34, 8, 3.4], [60, 300, 5, 6], [452, 210, 4.6, 7], [150, 456, 8, 3.6], [392, 448, 6, 3]].map(([x, y, rx, ry]) =>
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${ink}" opacity=".22"/>`).join('')}
  <!-- 外沿与内沿 -->
  <rect x="1" y="1" width="${S - 2}" height="${S - 2}" fill="none" stroke="#b7a17c" stroke-width="2"/>
  <rect x="44" y="44" width="${S - 88}" height="${S - 88}" fill="none" stroke="${ink}" stroke-width="3.4" opacity=".8"/>
  <!-- 朱砂印（右上角） -->
  <g transform="translate(440 6) rotate(3)">
    <rect width="36" height="36" rx="3" fill="#a83b31"/>
    <rect x="3.4" y="3.4" width="29.2" height="29.2" rx="1.6" fill="none" stroke="#f4d9cf" stroke-width="1.8" opacity=".9"/>
    <path d="M11 14 H25 M11 20 H25 M11 26 H25 M16 9.6 V30 M21 9.6 V30" stroke="#f4d9cf" stroke-width="1.6" opacity=".85"/>
  </g>
`);
}

/* ---------------- 纸箱猫窝：瓦楞纸 + 透明胶带 + 易碎章 ---------------- */
function box() {
  const kraft = '#c08f57', kraftHi = '#dcb27b', kraftLo = '#96693a', core = '#f0dcb8', ink = '#4d3419';
  const B = 48;

  /* 瓦楞：竖向细条纹理，缩到 1x 也能看出是纸板 */
  let flute = '';
  for (let x = 6; x < S - 6; x += 6.5) {
    flute += `<rect x="${n(x)}" y="6" width="2.4" height="${S - 12}" fill="${kraftLo}" opacity=".13"/>`;
    flute += `<rect x="${n(x + 2.8)}" y="6" width="1.4" height="${S - 12}" fill="${kraftHi}" opacity=".2"/>`;
  }
  /* 切割边：纸芯是浅色，外面一圈短竖线就是瓦楞的断面 */
  /* 瓦楞断面：每条长短、深浅都不同，才不会看起来像一条虚线框 */
  let teeth = '';
  const tv = [3.2, 5.4, 4.2, 6.2, 3.6, 5.8, 4.8];
  let ti = 0;
  for (let x = 1.5; x < S - 1.5; x += 4.6) {
    const len = tv[ti % tv.length], op = .24 + (ti % 3) * .09;
    teeth += `<line x1="${n(x)}" y1="0" x2="${n(x)}" y2="${n(len)}" stroke="${kraftLo}" stroke-width="1.1" opacity="${op}"/>`;
    teeth += `<line x1="${n(x)}" y1="${S - 7}" x2="${n(x)}" y2="${n(S - 7 + len)}" stroke="${kraftLo}" stroke-width="1.1" opacity="${op}"/>`;
    ti++;
  }
  for (let y = 1.5; y < S - 1.5; y += 4.6) {
    const len = tv[ti % tv.length], op = .22 + (ti % 3) * .08;
    teeth += `<line x1="0" y1="${n(y)}" x2="${n(len)}" y2="${n(y)}" stroke="${kraftLo}" stroke-width="1.1" opacity="${op}"/>`;
    teeth += `<line x1="${S - 7}" y1="${n(y)}" x2="${n(S - 7 + len)}" y2="${n(y)}" stroke="${kraftLo}" stroke-width="1.1" opacity="${op}"/>`;
    ti++;
  }

  const label = `<g transform="translate(12 12) rotate(-3)">
    <rect width="34" height="24" rx="2.5" fill="#fbf7ee" stroke="#d8cbb4" stroke-width="1"/>
    <rect x="3" y="4" width="28" height="1.6" fill="#8b8274"/>
    <rect x="3" y="8" width="20" height="1.4" fill="#b3aa99"/>
    <g fill="#2f2a22">
      <rect x="3" y="13" width="1.5" height="8"/><rect x="6" y="13" width="2.6" height="8"/>
      <rect x="10" y="13" width="1.2" height="8"/><rect x="13" y="13" width="2.2" height="8"/>
      <rect x="17" y="13" width="1.6" height="8"/><rect x="20" y="13" width="2.8" height="8"/>
      <rect x="24" y="13" width="1.2" height="8"/><rect x="27" y="13" width="2" height="8"/>
    </g>
  </g>`;

  const stamp = `<g transform="translate(${S - 40} 26) rotate(-8)">
    <rect x="-2" y="-12" width="38" height="24" rx="3" fill="none" stroke="#b23a2e" stroke-width="2.4" opacity=".85"/>
    <path d="M2 0 H34" stroke="#b23a2e" stroke-width="1.2" opacity=".6"/>
    <text x="17" y="1" font-family="'Microsoft YaHei',sans-serif" font-size="11" font-weight="700"
      fill="#b23a2e" text-anchor="middle" opacity=".9">易碎</text>
    <path d="M6 -8 L6 -4 M6 -4 L4.4 -6 M6 -4 L7.6 -6" stroke="#b23a2e" stroke-width="1.6" fill="none" opacity=".9"/>
    <path d="M28 -8 L28 -4 M28 -4 L26.4 -6 M28 -4 L29.6 -6" stroke="#b23a2e" stroke-width="1.6" fill="none" opacity=".9"/>
  </g>`;

  /* 胶带：横过顶部的一条，带两道高光；两端在角件里收口 */
  const tape = `<g opacity=".9">
    <rect x="8" y="4" width="${S - 16}" height="26" fill="#ffffff" opacity=".27"/>
    <rect x="8" y="4" width="${S - 16}" height="3.2" fill="#ffffff" opacity=".52"/>
    <rect x="8" y="27" width="${S - 16}" height="2.4" fill="#ffffff" opacity=".34"/>
    <rect x="8" y="9" width="${S - 16}" height="1.4" fill="#ffffff" opacity=".3"/>
    <rect x="8" y="29.4" width="${S - 16}" height="1" fill="#7a5527" opacity=".25"/>
  </g>`;
  const tapeL = `<path d="M0 6 L26 6 L20 30 L0 30 Z" fill="#ffffff" opacity=".22"/>
    <path d="M0 6 L26 6 L24 10 L0 10 Z" fill="#ffffff" opacity=".35"/>`;
  const tapeR = `<path d="M${S} 6 L${S - 26} 6 L${S - 20} 30 L${S} 30 Z" fill="#ffffff" opacity=".22"/>
    <path d="M${S} 6 L${S - 26} 6 L${S - 24} 10 L${S} 10 Z" fill="#ffffff" opacity=".35"/>`;

  const notch = (x, y) => `<path d="M${x - 9} ${y} q9 -7 18 0 q-9 7 -18 0 Z" fill="${ink}" opacity=".22"/>`;

  return head(`
  <defs>
    <linearGradient id="kraft" x1="0" y1="0" x2=".2" y2="1">
      <stop offset="0" stop-color="${kraftHi}"/><stop offset=".42" stop-color="${kraft}"/>
      <stop offset="1" stop-color="#a87b46"/>
    </linearGradient>
    <linearGradient id="core" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f6e7c9"/><stop offset="1" stop-color="${core}"/>
    </linearGradient>
    <radialGradient id="corner" cx="0" cy="0" r="1">
      <stop offset="0" stop-color="#5b3d1c" stop-opacity=".28"/>
      <stop offset="1" stop-color="#5b3d1c" stop-opacity="0"/>
    </radialGradient>
    <filter id="fiber" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="3" seed="4" result="n"/>
      <feColorMatrix in="n" type="saturate" values="0"/>
      <feComponentTransfer><feFuncA type="linear" slope=".12"/></feComponentTransfer>
    </filter>
  </defs>

  <!-- 纸板本体 -->
  <rect width="${S}" height="${S}" fill="url(#kraft)"/>
  ${flute}

  <!-- 切割边：浅色纸芯 + 瓦楞断面 -->
  <rect x="0" y="0" width="${S}" height="7" fill="url(#core)" opacity=".92"/>
  <rect x="0" y="${S - 7}" width="${S}" height="7" fill="url(#core)" opacity=".92"/>
  <rect x="0" y="0" width="7" height="${S}" fill="url(#core)" opacity=".92"/>
  <rect x="${S - 7}" y="0" width="7" height="${S}" fill="url(#core)" opacity=".92"/>
  ${teeth}

  <!-- 箱盖折缝：上下各一条，横着拉伸也不会变形 -->
  <rect x="7" y="34" width="${S - 14}" height="2" fill="${kraftLo}" opacity=".16"/>
  <rect x="7" y="36" width="${S - 14}" height="1" fill="${kraftHi}" opacity=".2"/>
  <rect x="7" y="${S - 36}" width="${S - 14}" height="2" fill="${kraftLo}" opacity=".14"/>

  <!-- 纸纤维噪点 -->
  <rect width="${S}" height="${S}" filter="url(#fiber)" opacity=".55"/>

  <!-- 胶带 -->
  ${tape}${tapeL}${tapeR}

  <!-- 内壁：折进去的暗边 + 一条浅色纸口 -->
  <rect x="${B - 5}" y="${B - 5}" width="${S - (B - 5) * 2}" height="${S - (B - 5) * 2}" fill="none" stroke="${ink}" stroke-width="10" opacity=".2"/>
  <rect x="${B - 1.2}" y="${B - 1.2}" width="${S - (B - 1.2) * 2}" height="${S - (B - 1.2) * 2}" fill="none" stroke="${ink}" stroke-width="3" opacity=".42"/>
  <rect x="${B + 2}" y="${B + 2}" width="${S - (B + 2) * 2}" height="${S - (B + 2) * 2}" fill="none" stroke="#f4e4c6" stroke-width="2.4" opacity=".5"/>
  <rect x="8" y="8" width="${S - 16}" height="${S - 16}" fill="none" stroke="${kraftLo}" stroke-width="1.2" opacity=".35"/>

  <!-- 四角压暗，纸箱才有厚度 -->
  <g opacity=".5">
    <rect width="52" height="52" fill="url(#corner)"/>
    <rect x="${S - 52}" width="52" height="52" fill="url(#corner)" transform="translate(${S} 0) scale(-1 1)"/>
    <rect y="${S - 52}" width="52" height="52" fill="url(#corner)" transform="translate(0 ${S}) scale(1 -1)"/>
    <rect x="${S - 52}" y="${S - 52}" width="52" height="52" fill="url(#corner)" transform="translate(${S} ${S}) scale(-1 -1)"/>
  </g>
  ${label}${stamp}${notch(30, S - 22)}${notch(S - 26, S - 22)}
`);
}


/* ---------------- 输出 ---------------- */
fs.mkdirSync(OUT, { recursive: true });
const files = {
  'tree.svg': tree(),
  'wood.svg': wood(),
  'porthole-brass.svg': porthole({ brass: true }),
  'porthole-steel.svg': porthole({ brass: false }),
  'rivet.svg': rivetTile(),
  'rivet-steel.svg': rivetTile({ steel: true }),
  'arcade.svg': arcade(),
  'scroll.svg': scroll(),
  'box.svg': box()
};
for (const [name, svg] of Object.entries(files)) {
  fs.writeFileSync(path.join(OUT, name), svg, 'utf8');
  console.log('wrote', name, (svg.length / 1024).toFixed(1) + 'KB');
}
