(() => {
  const PALETTES = {
    cream: { name: '奶油拿铁', note: '暖白、燕麦与焦糖', colors: ['#fffaf0', '#f1dfc3', '#c77955'], scheme: 'light', bg1: '#fffaf0', bg2: '#f4e7d2', bg3: '#ead4b5', text: '#302219', sub: '#493426', dim: '#624936', accent: '#8b3e25', accent2: '#a95a2c', line: 'rgba(73,48,31,.32)', soft: 'rgba(255,255,255,.72)', input: 'rgba(255,253,246,.92)', shadow: 'rgba(84,55,31,.28)' },
    apricot: { name: '杏桃黄油', note: '黄油、杏桃与珊瑚', colors: ['#fff2d6', '#ffcfa3', '#e66f51'], scheme: 'light', bg1: '#fff5df', bg2: '#ffdfbd', bg3: '#f6b78e', text: '#351c19', sub: '#512924', dim: '#71382e', accent: '#a63028', accent2: '#b95c16', line: 'rgba(91,39,28,.32)', soft: 'rgba(255,255,255,.70)', input: 'rgba(255,250,238,.92)', shadow: 'rgba(104,49,31,.28)' },
    moss: { name: '森野苔绿', note: '苔藓、鼠尾草与蘑菇', colors: ['#edf0d9', '#9ead7b', '#526846'], scheme: 'light', bg1: '#f0f1df', bg2: '#cbd3ae', bg3: '#9aaa7a', text: '#20291b', sub: '#303d29', dim: '#45563a', accent: '#3e5d2d', accent2: '#80552c', line: 'rgba(39,57,31,.34)', soft: 'rgba(255,255,245,.72)', input: 'rgba(249,250,236,.94)', shadow: 'rgba(40,57,35,.29)' },
    mint: { name: '海盐薄荷', note: '泡沫、薄荷与浅海', colors: ['#ecfbf6', '#a7ded1', '#3f9d94'], scheme: 'light', bg1: '#effcf8', bg2: '#c7ebe2', bg3: '#93d1c7', text: '#17312d', sub: '#23433e', dim: '#345d56', accent: '#17685f', accent2: '#286f83', line: 'rgba(28,72,67,.32)', soft: 'rgba(255,255,255,.74)', input: 'rgba(247,255,252,.94)', shadow: 'rgba(27,83,77,.27)' },
    moon: { name: '月光蓝', note: '雾蓝、银灰与夜空', colors: ['#e9f1ff', '#91abd2', '#405d91'], scheme: 'light', bg1: '#eef4ff', bg2: '#c8d8ef', bg3: '#91abd2', text: '#1d2b43', sub: '#2d405d', dim: '#405878', accent: '#31578e', accent2: '#5c4f9a', line: 'rgba(35,57,89,.34)', soft: 'rgba(255,255,255,.75)', input: 'rgba(246,249,255,.94)', shadow: 'rgba(35,55,89,.28)' },
    grape: { name: '暮紫葡萄', note: '葡萄、薰衣草与莓果', colors: ['#332b49', '#6e5c91', '#d4a0d9'], scheme: 'dark', bg1: '#39304e', bg2: '#282238', bg3: '#1f1a2c', text: '#f5efff', sub: '#c6b9d7', dim: '#9d8db3', accent: '#c48bd2', accent2: '#8c7bd6', line: 'rgba(222,199,255,.20)', soft: 'rgba(255,255,255,.055)', input: 'rgba(14,10,23,.34)', shadow: 'rgba(9,5,17,.48)' },
    cherry: { name: '樱桃汽水', note: '樱桃、奶霜与气泡', colors: ['#fff1f3', '#f3a3ad', '#c9475d'], scheme: 'light', bg1: '#fff3f3', bg2: '#f8ccd0', bg3: '#ed9aa7', text: '#35171e', sub: '#51252e', dim: '#71313e', accent: '#a3203b', accent2: '#b34448', line: 'rgba(86,30,42,.32)', soft: 'rgba(255,255,255,.72)', input: 'rgba(255,250,250,.94)', shadow: 'rgba(101,37,49,.28)' },
    amber: { name: '琥珀焦糖', note: '蜂蜜、焦糖与烤栗', colors: ['#3b2a22', '#9a6238', '#e7b95e'], scheme: 'dark', bg1: '#493328', bg2: '#32241e', bg3: '#241a17', text: '#fff1d1', sub: '#d9c09e', dim: '#a98d70', accent: '#e0a64f', accent2: '#bf7440', line: 'rgba(255,219,157,.19)', soft: 'rgba(255,245,220,.055)', input: 'rgba(20,12,8,.34)', shadow: 'rgba(12,7,4,.52)' },
    pixel: { name: '像素汽水', note: '青柠、蓝莓与街机霓虹', colors: ['#152143', '#2e79c7', '#f0d34f'], scheme: 'dark', bg1: '#1d2c55', bg2: '#151f3d', bg3: '#10172d', text: '#f8f5d7', sub: '#b9c8e7', dim: '#8296bd', accent: '#f0d34f', accent2: '#48c7bd', line: 'rgba(129,190,255,.24)', soft: 'rgba(255,255,255,.06)', input: 'rgba(5,12,29,.38)', shadow: 'rgba(4,8,22,.55)' },
    noir: { name: '黑巧金箔', note: '黑巧、香槟与墨绿', colors: ['#27231f', '#665747', '#d2b878'], scheme: 'dark', bg1: '#2d2924', bg2: '#201e1b', bg3: '#171614', text: '#f5ecd8', sub: '#c8bca5', dim: '#958a77', accent: '#d2b878', accent2: '#6f9881', line: 'rgba(226,207,163,.18)', soft: 'rgba(255,255,255,.045)', input: 'rgba(8,8,7,.34)', shadow: 'rgba(0,0,0,.58)' }
  };

  /* frame = 九宫格材质边框：src 是 480×480 的 2 倍图，
     t/r/b/l 是落到界面上的边宽（px），st/sr/sb/sl 是原图切片的像素值。
     角件固定、边条 stretch，所以窗口怎么拉伸都不会错位。 */
  const SKINS = {
    cloud: { name: '云端来信', note: '不规则蓬松云沿、晴空微光与柔软的白色内页', deco: '☁', mark: '☁',
      frame: { src: './frames/cloud-preview.svg', t: 26, r: 26, b: 26, l: 26, st: 48, sr: 48, sb: 48, sl: 48 } },
    box: { name: '纸箱猫窝', note: '瓦楞纸的切割边、透明胶带和一枚易碎章', deco: '📦', mark: '▤',
      frame: { src: './frames/box.svg', t: 24, r: 24, b: 24, l: 24, st: 48, sr: 48, sb: 48, sl: 48 } },
    cabin: { name: '木屋来信', note: '厚木板、黄铜角钉和一只停在檐上的小鸟', deco: '🐦', mark: '◆',
      frame: { src: './frames/wood.svg', t: 24, r: 24, b: 24, l: 24, st: 48, sr: 48, sb: 48, sl: 48 } },
    cosmos: { name: '星际漫游', note: '不锈钢舷窗、拉丝环面和角螺栓', deco: '🪐', mark: '✦',
      frame: { src: './frames/porthole-steel.svg', rivet: './frames/rivet-steel.svg', t: 24, r: 24, b: 24, l: 24, st: 48, sr: 48, sb: 48, sl: 48 } },
    garden: { name: '藤蔓大树', note: '左边树干、顶上主枝、右边垂藤、底下盘根', deco: '🌿', mark: '❦',
      frame: { src: './frames/tree.svg', t: 22, r: 22, b: 24, l: 28, st: 44, sr: 44, sb: 48, sl: 56 } },
    arcade: { name: '糖果街机', note: '像素切角、霓虹内条和四角指示灯', deco: '★', mark: '▣',
      frame: { src: './frames/arcade.svg', t: 22, r: 22, b: 22, l: 22, st: 48, sr: 48, sb: 48, sl: 48 } },
    scroll: { name: '云墨手札', note: '宣纸纤维、四边墨色和一枚朱砂印', deco: '印', mark: '〆',
      frame: { src: './frames/scroll.svg', t: 22, r: 22, b: 22, l: 22, st: 44, sr: 44, sb: 44, sl: 44 } },
    ocean: { name: '深海舷窗', note: '黄铜舷窗、拉丝环面和角螺栓', deco: '⚓', mark: '◉',
      frame: { src: './frames/porthole-brass.svg', rivet: './frames/rivet.svg', t: 24, r: 24, b: 24, l: 24, st: 48, sr: 48, sb: 48, sl: 48 } }
  };

  const FRAME_V = '20261108p'; // 材质改版时递增，避免 Chromium 缓存旧 SVG
  /* 字体：只放真实存在的字体，每个都给完整回退栈。
     probe 里同时写中英文别名——Windows 注册的字体名有时只有其中一个。
     启动时用 canvas 量一遍，没装的字体不会出现在列表里，选了也不会掉字。 */
  const FONTS = {
    /* 注意：不能写成 'inherit' —— 自定义属性里的 inherit 是 CSS 全局关键字，
       不会存成字面值，等于把变量清空。这里直接用和窗口一致的默认栈。 */
    system: { name: '系统默认', note: '跟随窗口原本的界面字', probe: [], stack: '"Segoe UI","Microsoft YaHei","微软雅黑",system-ui,sans-serif' },
    yahei: { name: '微软雅黑', note: '清晰现代的界面字', probe: ['Microsoft YaHei', '微软雅黑'], stack: '"Microsoft YaHei UI","Microsoft YaHei","微软雅黑","PingFang SC","Noto Sans SC",sans-serif' },
    dengxian: { name: '等线', note: '细挺清秀，像印刷体', probe: ['DengXian', '等线'], stack: '"DengXian","等线","Microsoft YaHei","微软雅黑",sans-serif' },
    kaiti: { name: '楷体', note: '手写楷书，笔锋清楚', probe: ['KaiTi', '楷体', 'STKaiti'], stack: '"KaiTi","楷体","STKaiti","Kaiti SC",serif' },
    xingkai: { name: '华文行楷', note: '行云流水，最像题字', probe: ['STXingkai', '华文行楷'], stack: '"STXingkai","华文行楷","KaiTi","楷体",serif' },
    liti: { name: '华文隶书', note: '汉隶扁方，古朴', probe: ['STLiti', '华文隶书'], stack: '"STLiti","华文隶书","LiSu","隶书","KaiTi",serif' },
    xinwei: { name: '华文新魏', note: '魏碑刀刻感', probe: ['STXinwei', '华文新魏'], stack: '"STXinwei","华文新魏","KaiTi","楷体",serif' },
    shuti: { name: '方正舒体', note: '圆润舒展，有点软', probe: ['FZShuTi', '方正舒体'], stack: '"FZShuTi","方正舒体","KaiTi","楷体",cursive' },
    youyuan: { name: '幼圆', note: '圆头笔画，可爱', probe: ['YouYuan', '幼圆'], stack: '"YouYuan","幼圆","Microsoft YaHei","微软雅黑",sans-serif' },
    hupo: { name: '华文琥珀', note: '粗壮标题字，别拿它写正文', probe: ['STHupo', '华文琥珀'], stack: '"STHupo","华文琥珀","Microsoft YaHei","微软雅黑",sans-serif' }
  };
  const WEIGHTS = [
    { v: 300, name: '细' }, { v: 400, name: '常规' }, { v: 500, name: '中粗' }, { v: 600, name: '加粗' }
  ];

  /* 字体是否真的装了：拿同一段字在「候选字体 + 兜底字体」和「纯兜底字体」下各量一次，
     宽度不同才说明候选字体真的参与排版。比 document.fonts.check 可靠。 */
  let fontCtx = null;
  try { fontCtx = document.createElement('canvas').getContext('2d'); } catch (e) { fontCtx = null; }
  function installed(def) {
    if (!def || !def.probe || !def.probe.length) return true;
    if (!fontCtx) return true;
    const text = '汉字字体样本 mmmmmmmmmmlli 12345';
    return def.probe.some((name) => ['monospace', 'serif', 'sans-serif'].some((fam) => {
      fontCtx.font = '48px ' + fam;
      const base = fontCtx.measureText(text).width;
      fontCtx.font = '48px "' + name + '", ' + fam;
      const test = fontCtx.measureText(text).width;
      return Math.abs(test - base) > 0.5;
    }));
  }
  const FONT_READY = {};
  Object.keys(FONTS).forEach((id) => { FONT_READY[id] = installed(FONTS[id]); });

  const DEFAULT = { palette: 'cream', skin: 'cabin', font: 'system', fontWeight: 400 };
  const clean = (value, source, fallback) => Object.prototype.hasOwnProperty.call(source, value) ? value : fallback;
  let current = { ...DEFAULT };

  /* 首屏防闪：主题还没算完之前先别画。
     之前是「先按默认米色画一帧 → 读到配置再换成用户配色」，看起来就是闪一下。 */
  const bootEl = document.documentElement;
  bootEl.classList.add('qc-booting');
  try {
    const bootStyle = document.createElement('style');
    bootStyle.textContent = 'html.qc-booting body{visibility:hidden!important}';
    document.head.appendChild(bootStyle);
  } catch (e) {}
  let revealed = false;
  function reveal() {
    if (revealed) return;
    revealed = true;
    bootEl.classList.remove('qc-booting');
    try { document.dispatchEvent(new CustomEvent('qc-theme-ready', { detail: { ...current } })); } catch (e) {}
  }

  /* 返回一个 Promise：theme.css 真正加载完才 resolve（不是插进去就算） */
  function ensureCss() {
    const shadow = window.__QC && window.__QC.S && window.__QC.S.shadow;
    const root = shadow || document.head;
    const done = Promise.resolve();
    if (!root) return done;
    const exist = root.querySelector('link[data-qc-theme], link[href$="theme.css"]');
    if (exist) {
      const cs = exist.sheet;
      if (cs) return done;
      return new Promise((res) => {
        exist.addEventListener('load', () => res(), { once: true });
        exist.addEventListener('error', () => res(), { once: true });
        setTimeout(res, 800);
      });
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.dataset.qcTheme = '1';
    link.href = new URL('./theme.css', location.href).href;
    root.appendChild(link);
    return new Promise((res) => {
      link.addEventListener('load', () => res(), { once: true });
      link.addEventListener('error', () => res(), { once: true });
      setTimeout(res, 800);
    });
  }

  function apply(next) {
    const weight = Number(next && next.fontWeight);
    current = {
      palette: clean(next && next.palette, PALETTES, DEFAULT.palette),
      skin: clean(next && next.skin, SKINS, DEFAULT.skin),
      font: clean(next && next.font, FONTS, DEFAULT.font),
      fontWeight: WEIGHTS.some((w) => w.v === weight) ? weight : DEFAULT.fontWeight
    };
    const p = current.skin === 'cloud' ? { ...PALETTES.moon, bg1: '#fafdff', bg2: '#eef5fc', bg3: '#deebf8', text: '#243c57', sub: '#435e79', dim: '#526c85', accent: '#38628f', accent2: '#655a95', line: '#b7ccdf', soft: '#ffffffc9', input: '#ffffff', shadow: '#567ca52e' } : PALETTES[current.palette];
    const s = SKINS[current.skin];
    const shadow = window.__QC && window.__QC.S && window.__QC.S.shadow;
    const targets = [document.documentElement, shadow && shadow.host].filter(Boolean);
    targets.forEach((el) => {
      el.dataset.qcPalette = current.palette;
      el.dataset.qcSkin = current.skin;
      const v = el.style;
      v.setProperty('--qc-bg-1', p.bg1); v.setProperty('--qc-bg-2', p.bg2); v.setProperty('--qc-bg-3', p.bg3);
      v.setProperty('--qc-text', p.text); v.setProperty('--qc-sub', p.sub); v.setProperty('--qc-dim', p.dim);
      v.setProperty('--qc-accent', p.accent); v.setProperty('--qc-accent-2', p.accent2);
      v.setProperty('--qc-line', p.line); v.setProperty('--qc-soft', p.soft); v.setProperty('--qc-input', p.input);
      v.setProperty('--qc-shadow', p.shadow); v.setProperty('--qc-color-scheme', p.scheme);
      /* 九宫格边框：只换材质和边宽，几何由 border-image 保证，四边永远对齐。 */
      const fr = s.frame;
      v.setProperty('--qcf-src', 'url("' + new URL(fr.src, location.href).href + '?v=' + FRAME_V + '")');
      v.setProperty('--qcf-t', fr.t + 'px'); v.setProperty('--qcf-r', fr.r + 'px');
      v.setProperty('--qcf-b', fr.b + 'px'); v.setProperty('--qcf-l', fr.l + 'px');
      v.setProperty('--qcf-st', String(fr.st)); v.setProperty('--qcf-sr', String(fr.sr));
      v.setProperty('--qcf-sb', String(fr.sb)); v.setProperty('--qcf-sl', String(fr.sl));
      v.setProperty('--qcf-rivet', fr.rivet ? 'url("' + new URL(fr.rivet, location.href).href + '?v=' + FRAME_V + '")' : 'none');
      v.setProperty('--qc-radius', '3px'); v.setProperty('--qc-border', '0');
      v.setProperty('--qc-frame', p.accent);
      v.setProperty('--qc-texture', 'linear-gradient(transparent,transparent)');
      v.setProperty('--qc-frame-shadow', '0 12px 28px ' + p.shadow);
      v.setProperty('--qc-title-bg', 'linear-gradient(180deg, color-mix(in srgb, ' + p.accent + ' 14%, transparent), transparent)');
      const f = FONTS[current.font] || FONTS.system;
      v.setProperty('--qc-display-font', f.stack);
      v.setProperty('--qc-font-weight', String(current.fontWeight));
      v.setProperty('--qc-deco', JSON.stringify(s.deco)); v.setProperty('--qc-mark', JSON.stringify(s.mark));
      /* todo / diet 等旧窗口原本用短变量名；在根上做兼容映射，浅色主题不会残留白字。 */
      v.setProperty('--bg1', p.bg1); v.setProperty('--bg2', p.bg2); v.setProperty('--bg3', p.bg3);
      v.setProperty('--txt', p.text); v.setProperty('--sub', p.sub); v.setProperty('--dim', p.dim);
      v.setProperty('--line', p.line); v.setProperty('--acc', p.accent);
    });
    document.dispatchEvent(new CustomEvent('qc-theme-change', { detail: { ...current } }));
    return { ...current };
  }

  window.QCTheme = { palettes: PALETTES, skins: SKINS, fonts: FONTS, weights: WEIGHTS, fontReady: FONT_READY, defaults: DEFAULT, frameVersion: FRAME_V, apply, get: () => ({ ...current }), ready: null };
  const cssReady = ensureCss();
  const cloudScript = document.createElement('script');
  const cloudReady = new Promise(resolve => {
    cloudScript.onload = resolve;
    cloudScript.onerror = resolve;
  });
  cloudScript.src = new URL('./cloud-theme.js', location.href).href;
  document.head.appendChild(cloudScript);
  apply(DEFAULT);
  /* 验收用：窗口地址加 ?qcp=cream&qcs=tree 可以直接看某套配色/皮肤。 */
  const dev = new URLSearchParams(location.search);
  if (dev.get('qcp') || dev.get('qcs')) {
    apply({ palette: dev.get('qcp') || current.palette, skin: dev.get('qcs') || current.skin });
  }
  const api = window.petAPI;
  const first = (api && api.getAppearance)
    ? Promise.resolve().then(() => api.getAppearance()).then((a) => apply(a || DEFAULT)).catch(() => {})
    : Promise.resolve();
  /* ready：样式表加载完 + 第一份配色应用完。衣橱等窗口靠它决定什么时候才绘制 / 显示。
     兜底 900ms：万一把 getAppearance 挂住了，也不能让窗口一直隐身。 */
  window.QCTheme.ready = Promise.all([cssReady, first, cloudReady]).then(
    () => { reveal(); return { ...current }; },
    () => { reveal(); return { ...current }; }
  );
  setTimeout(reveal, 900);
  if (api && api.onAppearance) api.onAppearance((a) => { apply(a || DEFAULT); reveal(); });
})();
