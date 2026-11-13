/* 桌面专属番茄面板；复用本项目原界面，计时通过 focus-client 交给主进程。 */
(() => {
  const Q = (window.__QC = window.__QC || {});
  const S = Q.S;

  const esc = (s) => (Q.esc ? Q.esc(s) : String(s == null ? '' : s));
  const RING_R = 58;
  const RING_C = 2 * Math.PI * RING_R;   // ≈ 364.4

  let win = null;
  let tab = 'focus';       // focus | tasks | stats
  let range = 'today';     // today | week | month
  let mode = 'pomo';       // pomo | flow —— 空闲时用户选的计时方式
  let detailOpen = false;  // 圆环明细：按小任务拆分今天学了多久
  let newTopicOpen = false; // 空闲时点「＋」展开的小任务输入框
  let editing = null;      // 分类页里正在改名的那一项：{kind:'cat'|'topic', id}
  try { if (localStorage.getItem('qc.pet.pomoMode') === 'flow') mode = 'flow'; } catch (e) {}
  let lastSig = '';
  let ticker = null;

  // 引擎侧标记：这一轮是正计时
  const countUpNow = (st) => !!(st && st.countUp);

  const CSS = `
  .qc-pw {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
    font-size: 13px; line-height: 1.5; color: #e8eaef;
    width: 400px; max-width: calc(100vw - 40px);
    max-height: calc(100vh - 120px);
    display: flex; flex-direction: column;
    background: #15171e;
    border: 1px solid rgba(255,255,255,.09);
    border-radius: 14px;
    box-shadow: 0 20px 56px rgba(0,0,0,.6), 0 2px 10px rgba(0,0,0,.4);
    overflow: hidden;
  }
  .qc-pw-hd {
    display: flex; align-items: center; gap: 8px;
    cursor: grab;
    padding: 11px 12px 9px;
    border-bottom: 1px solid rgba(255,255,255,.07);
    flex: 0 0 auto;
  }
  .qc-pw-hd b { font-size: 13px; font-weight: 600; }
  .qc-pw-hd .sub { font-size: 11px; color: #6f7787; }
  .qc-pw-x {
    margin-left: auto; width: 22px; height: 22px; flex: 0 0 auto;
    border: none; border-radius: 6px; background: transparent;
    color: #8b93a3; font-size: 16px; line-height: 1; cursor: pointer;
  }
  .qc-pw-x:hover { background: rgba(255,255,255,.08); color: #e8eaef; }

  .qc-pw-tabs { display: flex; gap: 2px; padding: 8px 10px 0; flex: 0 0 auto; }
  .qc-pw-tab {
    flex: 1 1 0; padding: 6px 0; border: none; border-radius: 7px 7px 0 0;
    background: transparent; color: #8b93a3; font: inherit; font-size: 12px;
    cursor: pointer; border-bottom: 2px solid transparent;
  }
  .qc-pw-tab:hover { color: #cfd6e2; background: rgba(255,255,255,.04); }
  .qc-pw-tab.on { color: #9dc0ff; border-bottom-color: #4f8cff; font-weight: 600; }

  .qc-pw[data-dragging="1"] { user-select: none; }
  .qc-pw-body { padding: 12px 14px 14px; overflow: auto; flex: 1 1 auto; }

  /* ---- 专注 ---- */

  /* 模式选择：两个并排的卡片按钮，选中的有边框和勾。
     之前「正计时」只是底部一行小字链接，几乎看不见，这里提成一等公民。 */
  .qc-pw-modes { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; }
  .qc-pw-mode {
    position: relative;
    display: flex; flex-direction: column; align-items: flex-start; gap: 3px;
    padding: 9px 11px 10px; border-radius: 11px; cursor: pointer; text-align: left;
    font: inherit; color: #c3cee4;
    background: rgba(255,255,255,.035);
    border: 1px solid rgba(255,255,255,.09);
    transition: background .16s, border-color .16s, color .16s, transform .16s cubic-bezier(.34,1.4,.64,1);
  }
  .qc-pw-mode:hover { background: rgba(255,255,255,.07); border-color: rgba(140,160,220,.35); }
  .qc-pw-mode:active { transform: scale(.985); }
  .qc-pw-mode b { font-size: 12.5px; font-weight: 650; letter-spacing: .2px; display: flex; align-items: center; gap: 6px; }
  .qc-pw-mode b i {
    width: 7px; height: 7px; border-radius: 50%; flex: 0 0 auto;
    background: currentColor; opacity: .4;
  }
  .qc-pw-mode span { font-size: 10px; line-height: 1.45; color: #8895ad; padding-left: 13px; }
  .qc-pw-mode.on {
    background: linear-gradient(135deg, rgba(107,141,244,.18), rgba(121,113,232,.14));
    border-color: rgba(165,180,252,.55);
    color: #ecf1ff;
    box-shadow: inset 0 0 0 1px rgba(165,180,252,.14), 0 2px 10px rgba(80,110,220,.16);
  }
  .qc-pw-mode.on b i { opacity: 1; background: #a9c0ff; box-shadow: 0 0 8px #a9c0ff88; }
  .qc-pw-mode.on span { color: #a7b6d6; }
  .qc-pw-mode.on::after {
    content: '✓'; position: absolute; top: 7px; right: 9px;
    font-size: 10px; line-height: 1; color: #b9c9ff;
  }

  /* 今日进度：两块小卡片，不用一行灰字 */
  .qc-pw-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; }
  .qc-pw-stat {
    padding: 7px 10px 8px; border-radius: 10px;
    background: rgba(255,255,255,.032); border: 1px solid rgba(255,255,255,.07);
  }
  .qc-pw-stat b { display: block; font-size: 17px; font-weight: 700; color: #eaf0ff; letter-spacing: -.3px; }
  .qc-pw-stat b em { font-style: normal; font-size: 11px; font-weight: 500; color: #7f8da6; margin-left: 3px; }
  .qc-pw-stat span { font-size: 10px; color: #8593ab; }

  .qc-pw-ring { position: relative; width: 176px; height: 176px; margin: 2px auto 2px; }
  .qc-pw-ring svg { width: 100%; height: 100%; transform: rotate(-90deg); }
  .qc-pw-ring circle { fill: none; stroke-width: 9; stroke-linecap: round; }
  .qc-pw-ring .bg { stroke: rgba(255,255,255,.07); }
  .qc-pw-ring .fg { stroke: #4f8cff; transition: stroke-dashoffset .5s linear, stroke .2s; }
  .qc-pw-ring.break .fg { stroke: #34d399; }
  .qc-pw-ring.done .fg { stroke: #fbbf24; }
  .qc-pw-mid {
    position: absolute; inset: 0; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 3px;
  }
  .qc-pw-time {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 33px; font-weight: 700; letter-spacing: 1px; color: #f2f6ff;
  }
  .qc-pw-sub { font-size: 11.5px; color: #7f8a9c; max-width: 134px; text-align: center;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* 正计时：没有目标，所以不画「快满了」的进度，
     换成一颗绕圈跑的光点（节奏恒定，不代表完成度） */
  .qc-pw[data-mode="flow"] .qc-pw-ring .bg { stroke-dasharray: 3 6; }
  .qc-pw[data-mode="flow"] .qc-pw-ring .fg {
    stroke: #a9bcff; stroke-width: 7; stroke-linecap: round;
    stroke-dasharray: 20 344;
    animation: qc-pw-orbit 3.2s linear infinite;
  }
  @keyframes qc-pw-orbit { to { stroke-dashoffset: -364; } }
  .qc-pw[data-mode="flow"] .qc-pw-time { color: #dbe5ff; }

  /* 圆环可点：点开就是「今天的时间花在哪」 */
  .qc-pw-ring[data-act] { cursor: pointer; }
  .qc-pw-ring[data-act] .qc-pw-time { transition: color .15s; }
  .qc-pw-ring[data-act]:hover .qc-pw-time { color: #fff; }
  .qc-pw-stat[data-act] { cursor: pointer; transition: background .15s, border-color .15s; }
  .qc-pw-stat[data-act]:hover { background: rgba(255,255,255,.06); border-color: rgba(160,180,240,.3); }

  .qc-pw-detail {
    margin-top: 10px; padding: 9px 10px 8px; border-radius: 10px;
    background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.08);
  }
  .qc-pw-detail-hd { display: flex; align-items: center; justify-content: space-between; margin-bottom: 5px; }
  .qc-pw-detail-hd b { font-size: 11.5px; font-weight: 600; color: #c7d4ea; }
  .qc-pw-detail-hd button {
    border: none; background: transparent; color: #7b8aa3;
    font-size: 14px; line-height: 1; cursor: pointer; padding: 0 2px;
  }
  .qc-pw-detail-hd button:hover { color: #e8eaef; }
  .qc-pw-drow { display: flex; align-items: center; gap: 7px; padding: 3px 0; font-size: 11.5px; }
  .qc-pw-drow i { width: 7px; height: 7px; border-radius: 2px; flex: 0 0 auto; }
  .qc-pw-drow .n { flex: 1 1 auto; min-width: 0; color: #d6dff0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .qc-pw-drow .c { flex: 0 0 auto; font-size: 10px; color: #7f8da6; }
  .qc-pw-drow .v { flex: 0 0 auto; color: #9fb0cc; font-variant-numeric: tabular-nums; }
  .qc-pw-dempty { font-size: 10.5px; color: #7f8da6; line-height: 1.7; padding: 2px 0 4px; }
  .qc-pw-dfoot {
    margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,.07);
    font-size: 10.5px; color: #8794ab;
  }

  /* 正计时模式下的说明条（取代时长胶囊） */
  .qc-pw-note {
    margin: 12px 0 0; padding: 8px 10px; border-radius: 9px;
    font-size: 10.5px; line-height: 1.6; color: #93a4c4;
    background: rgba(255,255,255,.03); border: 1px dashed rgba(160,180,230,.22);
  }

  /* 运行中：模式卡片收成一行标签 */
  .qc-pw-running-mode {
    display: flex; align-items: center; gap: 6px;
    font-size: 10.5px; color: #98a7c4; margin: -2px 0 4px;
  }
  .qc-pw-running-mode i {
    width: 6px; height: 6px; border-radius: 50%; background: #a9c0ff; flex: 0 0 auto;
    box-shadow: 0 0 7px #a9c0ff99;
    animation: qc-pw-blink 2.4s ease-in-out infinite;
  }
  @keyframes qc-pw-blink { 0%,100% { opacity: 1; } 50% { opacity: .35; } }

  /* 本组进度的小圆点，塞进「今日番茄」卡片里 */
  .qc-pw-dots { display: flex; gap: 3px; margin-top: 5px; }
  .qc-pw-dots i { width: 5px; height: 5px; border-radius: 50%; background: rgba(255,255,255,.16); }
  .qc-pw-dots i.on { background: #a3b4ff; box-shadow: 0 0 6px rgba(163,180,255,.5); }

  .qc-pw-field { margin-top: 12px; }
  .qc-pw-lab { font-size: 11px; color: #7f8a9c; margin-bottom: 5px; }
  .qc-pw-sel {
    width: 100%; padding: 7px 9px; border-radius: 8px;
    background: #1a1d25; border: 1px solid rgba(255,255,255,.11);
    color: #e6e8eb; font: inherit; font-size: 12.5px; outline: none;
  }
  .qc-pw-sel:focus { border-color: rgba(79,140,255,.6); }

  /* 大类 + 小任务并排，右边一个「＋」加小任务 */
  .qc-pw-picks { display: flex; gap: 6px; align-items: center; }
  .qc-pw-picks .qc-pw-sel { flex: 1 1 0; min-width: 0; }
  .qc-pw-picks [data-role="cat"] { flex: 0 0 38%; }
  .qc-pw-plus {
    flex: 0 0 auto; width: 30px; height: 30px; border-radius: 8px; cursor: pointer;
    background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.12);
    color: #b9c6dd; font-size: 15px; line-height: 1;
  }
  .qc-pw-plus:hover { background: rgba(79,140,255,.22); border-color: rgba(79,140,255,.5); color: #fff; }
  .qc-pw-newtopic { display: flex; gap: 6px; margin-top: 7px; }
  .qc-pw-newtopic input {
    flex: 1 1 auto; min-width: 0; padding: 6px 9px; border-radius: 8px;
    background: #1a1d25; border: 1px solid rgba(255,255,255,.11);
    color: #e6e8eb; font: inherit; font-size: 12.5px; outline: none;
  }
  .qc-pw-newtopic input:focus { border-color: rgba(79,140,255,.6); }
  .qc-pw-newtopic button {
    flex: 0 0 auto; padding: 6px 12px; border-radius: 8px; cursor: pointer;
    background: rgba(79,140,255,.24); border: 1px solid rgba(120,165,255,.5);
    color: #eaf1ff; font: inherit; font-size: 12.5px;
  }
  .qc-pw-newtopic button:hover { background: rgba(79,140,255,.36); }

  .qc-pw-chips { display: flex; align-items: center; gap: 5px; margin-top: 12px; }
  .qc-pw-chip {
    flex: 1 1 0; padding: 5px 0; border-radius: 7px; cursor: pointer;
    font: inherit; font-size: 12px; color: #cfd6e2;
    background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.1);
  }
  .qc-pw-chip:hover { background: rgba(79,140,255,.22); border-color: rgba(79,140,255,.5); color: #fff; }
  .qc-pw-chip.on { background: rgba(79,140,255,.28); border-color: rgba(120,165,255,.65); color: #fff; }
  .qc-pw-num {
    width: 48px; flex: 0 0 auto; padding: 5px 4px; text-align: center;
    border-radius: 7px; background: #1a1d25;
    border: 1px solid rgba(255,255,255,.12);
    color: #e8ecf3; font: inherit; font-size: 12px; outline: none;
  }
  .qc-pw-num:focus { border-color: rgba(79,140,255,.6); }
  .qc-pw-unit { font-size: 11px; color: #7f8a9c; flex: 0 0 auto; }

  .qc-pw-actions { display: flex; gap: 8px; margin-top: 14px; }
  .qc-pw-go {
    flex: 1 1 auto; padding: 10px 0; border-radius: 9px; border: none;
    background: linear-gradient(135deg,#3b7bff,#5b5bf0); color: #fff;
    font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .qc-pw-go:hover { filter: brightness(1.1); }
  .qc-pw-go.stop { background: linear-gradient(135deg,#f87171,#c02a2a); }
  .qc-pw-break {
    flex: 0 0 86px; padding: 10px 0; border-radius: 9px;
    background: rgba(52,211,153,.14); color: #6ee7a8;
    border: 1px solid rgba(52,211,153,.32);
    font: inherit; font-size: 12.5px; cursor: pointer;
  }
  .qc-pw-break:hover { background: rgba(52,211,153,.24); }
  .qc-pw-break:disabled { opacity: .5; cursor: default; }
  /* 结束本轮是中性的「收工」，别用绿色——那是「去休息」的颜色 */
  .qc-pw-break.stop {
    background: rgba(255,255,255,.055);
    border-color: rgba(255,255,255,.14);
    color: #c6d1e6;
  }
  .qc-pw-break.stop:hover { background: rgba(255,255,255,.1); }
  /* 休止时环不是「已完成」，压暗一档 */
  .qc-pw[data-running="0"] .qc-pw-ring .fg { opacity: .45; }
  /* 正计时那颗光点不是进度条，别跟着压暗 */
  .qc-pw[data-mode="flow"] .qc-pw-ring .fg { opacity: 1; }
  @media (prefers-reduced-motion: reduce) {
    .qc-pw[data-mode="flow"] .qc-pw-ring .fg { animation: none; stroke-dasharray: 364; opacity: .5; }
    .qc-pw-running-mode i { animation: none; }
  }

  /* ---- 任务 ---- */
  .qc-pw-add { display: flex; gap: 6px; margin-bottom: 10px; }
  .qc-pw-add input {
    flex: 1 1 auto; min-width: 0; padding: 7px 9px; border-radius: 8px;
    background: #1a1d25; border: 1px solid rgba(255,255,255,.11);
    color: #e6e8eb; font: inherit; font-size: 12.5px; outline: none;
  }
  .qc-pw-add input:focus { border-color: rgba(79,140,255,.6); }
  .qc-pw-add select {
    flex: 0 0 76px; padding: 7px 6px; border-radius: 8px;
    background: #1a1d25; border: 1px solid rgba(255,255,255,.11);
    color: #e6e8eb; font: inherit; font-size: 12px; outline: none;
  }
  .qc-pw-add button {
    flex: 0 0 auto; white-space: nowrap;
    flex: 0 0 42px; border-radius: 8px; cursor: pointer;
    background: rgba(79,140,255,.18); border: 1px solid rgba(79,140,255,.4);
    color: #9dc0ff; font: inherit; font-size: 12.5px;
  }
  .qc-pw-add button:hover { background: rgba(79,140,255,.3); color: #fff; }

  .qc-pw-list { list-style: none; margin: 0; padding: 0; }
  .qc-pw-item {
    display: flex; align-items: center; gap: 8px;
    padding: 8px 8px; border-radius: 8px; cursor: pointer;
    border: 1px solid transparent;
  }
  .qc-pw-item:hover { background: rgba(255,255,255,.05); }
  .qc-pw-item.on { background: rgba(79,140,255,.12); border-color: rgba(79,140,255,.35); }
  .qc-pw-dot { width: 8px; height: 8px; border-radius: 50%; flex: 0 0 auto; }
  .qc-pw-t { flex: 1 1 auto; min-width: 0; font-size: 12.5px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .qc-pw-em { flex: 0 0 auto; font-size: 11px; color: #7f8a9c; font-style: normal; }
  .qc-pw-del {
    flex: 0 0 auto; width: 20px; height: 20px; border: none; border-radius: 5px;
    background: transparent; color: #6f7787; cursor: pointer; font-size: 14px; line-height: 1;
  }
  .qc-pw-del:hover { background: rgba(248,113,113,.18); color: #fca5a5; }
  .qc-pw-empty {
    text-align: center; color: #6f7787; font-size: 12px; padding: 28px 10px; line-height: 1.8;
  }

  /* ---- 分类管理（大类 → 小任务） ---- */
  .qc-pw-cat { margin-bottom: 12px; }
  .qc-pw-cat-hd {
    display: flex; align-items: center; gap: 7px;
    padding: 5px 4px 6px; border-bottom: 1px solid rgba(255,255,255,.07);
  }
  .qc-pw-cat-hd .n { flex: 1 1 auto; font-size: 12.5px; font-weight: 600; color: #dbe3f2; cursor: text; }
  .qc-pw-cat-hd .qc-pw-dot { width: 9px; height: 9px; }
  .qc-pw-rename {
    flex: 1 1 auto; min-width: 0; padding: 3px 7px; border-radius: 6px;
    background: #1a1d25; border: 1px solid rgba(79,140,255,.6);
    color: #e6e8eb; font: inherit; font-size: 12.5px; outline: none;
  }
  .qc-pw-add-sub { margin: 6px 0 0; }
  .qc-pw-add-sub input { font-size: 11.5px; }
  .qc-pw-add-sub button { font-size: 11.5px; padding: 4px 9px; }
  .qc-pw-item-empty { cursor: default; opacity: .55; }
  .qc-pw-item-empty:hover { background: transparent; }

  /* ---- 统计 ---- */
  .qc-pw-range { display: flex; gap: 4px; margin-bottom: 12px; }
  .qc-pw-range button {
    flex: 1 1 0; padding: 5px 0; border-radius: 7px; cursor: pointer;
    font: inherit; font-size: 12px; color: #9aa3b2;
    background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.09);
  }
  .qc-pw-range button.on { background: rgba(79,140,255,.24); border-color: rgba(120,165,255,.55); color: #fff; }

  .qc-pw-sum { display: flex; align-items: baseline; gap: 6px; margin-bottom: 12px; }
  .qc-pw-sum b { font-size: 26px; font-weight: 700; color: #f2f6ff; letter-spacing: -.5px; }
  .qc-pw-sum span { font-size: 12px; color: #7f8a9c; }
  .qc-pw-brk {
    display: block; font-style: normal; font-size: 10.5px;
    color: #8a7f66; margin-top: 2px;
  }

  /* 没数据时的空状态：一句话 + 一个淡淡的表盘，别画空图表 */
  .qc-pw-blank {
    display: flex; flex-direction: column; align-items: center; gap: 7px;
    padding: 34px 20px 40px; text-align: center;
  }
  .qc-pw-blank svg { width: 54px; height: 54px; margin-bottom: 2px; }
  .qc-pw-blank b { font-size: 12.5px; font-weight: 600; color: #b9c6de; }
  .qc-pw-blank span { font-size: 11px; line-height: 1.7; color: #7f8da6; max-width: 240px; }

  .qc-pw-pie { display: flex; align-items: center; gap: 14px; }
  .qc-pw-donut {
    position: relative; width: 118px; height: 118px; flex: 0 0 auto;
    border-radius: 50%;
  }
  .qc-pw-hole {
    position: absolute; inset: 24px; border-radius: 50%;
    background: #15171e; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 1px;
  }
  .qc-pw-hole b { font-size: 17px; color: #f2f6ff; }
  .qc-pw-hole span { font-size: 10px; color: #7f8a9c; }
  .qc-pw-legend { list-style: none; margin: 0; padding: 0; flex: 1 1 auto; min-width: 0; }
  .qc-pw-legend li { display: flex; align-items: center; gap: 6px; padding: 3px 0; font-size: 12px; }
  .qc-pw-legend i { width: 8px; height: 8px; border-radius: 2px; flex: 0 0 auto; }
  .qc-pw-legend .n { flex: 1 1 auto; min-width: 0; color: #cfd6e2;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .qc-pw-legend .v { flex: 0 0 auto; color: #7f8a9c; font-size: 11px; }

  .qc-pw-bars { display: flex; align-items: flex-end; gap: 6px; height: 72px; margin-top: 16px; }  .qc-pw-bar { flex: 1 1 0; display: flex; flex-direction: column; justify-content: flex-end;
    align-items: center; gap: 4px; height: 100%; }
  .qc-pw-bar i { display: block; width: 100%; border-radius: 4px 4px 2px 2px;
    background: linear-gradient(180deg,#5b96ff,#3b6df0); min-height: 3px; }
  .qc-pw-bar em { font-size: 9.5px; color: #6f7787; font-style: normal; }
  `;

  function ensureStyle() {
    if (!S.shadow) return;
    if (S.shadow.querySelector('style[data-qc-style="pomowin"]')) return;
    const st = document.createElement('style');
    st.setAttribute('data-qc-style', 'pomowin');
    st.textContent = CSS;
    S.shadow.appendChild(st);
  }

  function open() {
    if (Q.ensureHost) Q.ensureHost();
    if (!S.shadow) return;
    if (win && win.isConnected) { refresh(); return; }
    ensureStyle();
    if (Q.closePanel) Q.closePanel();   // 一个位置只放一个窗口
    if (Q.wardrobe) Q.wardrobe.close();

    const el = document.createElement('div');
    el.className = 'qc-pw';
    el.style.cssText = 'position:fixed;right:20px;top:76px;z-index:2147483647;';
    S.shadow.appendChild(el);
    win = el;
    refresh();
    if (Q.applySavedPos) Q.applySavedPos(win, 'qcPomoPos');

    if (ticker) clearInterval(ticker);
    ticker = setInterval(() => {
      if (!win) return;
      const st = Q.pomo ? Q.pomo.state() : null;
      if (!st || tab !== 'focus') return;
      const sig = (st.paused ? 'p' : st.running ? 'r' : 'i') + '|' + (st.isBreak ? 'b' : 'f') + '|' + mode;
      if (sig !== lastSig) { lastSig = sig; refresh(); return; }
      paintRing(st);
    }, 500);
  }

  function close() {
    if (ticker) { clearInterval(ticker); ticker = null; }
    if (win) { win.remove(); win = null; }
  }

  function toggle() {
    if (win && win.isConnected) close();
    else open();
  }

  /* 只更新环和时间，不重建 DOM（否则输入框会掉焦点） */
  function paintRing(st) {
    if (!win) return;
    const time = win.querySelector('.qc-pw-time');
    const fg = win.querySelector('.qc-pw-ring .fg');
    const ring = win.querySelector('.qc-pw-ring');
    if (!time || !fg || !ring) return;

    fg.style.strokeDashoffset = String(RING_C * (1 - (st.ratio == null ? 1 : st.ratio)));
    ring.classList.toggle('break', !!st.isBreak && st.running);
    ring.classList.toggle('done', !!st.done);
    win.dataset.running = st.running ? '1' : '0';

    if (st.done) time.textContent = '完成';
    else if (st.running) time.textContent = st.left;
    else if (win.dataset.mode === 'flow') time.textContent = '00:00';
    else {
      const v = Number(win.dataset.mins || 25);
      time.textContent = String(v).padStart(2, '0') + ':00';
    }
  }

  /* ---------- 分类配色：同一个大类下的小任务，色相按顺序错开 ---------- */
  function hexToHsl(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || ''));
    if (!m) return { h: 250, s: 70, l: 60 };
    const r = parseInt(m[1], 16) / 255;
    const g = parseInt(m[2], 16) / 255;
    const b = parseInt(m[3], 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return { h: h * 360, s: s * 100, l: l * 100 };
  }

  /* 第 0 个小任务沿用大类的颜色，往后每个错开 47° 色相，饼图里能一眼分开 */
  function topicColor(catColor, idx) {
    const { h, s, l } = hexToHsl(catColor);
    const hue = (h + idx * 47) % 360;
    const l2 = Math.min(72, Math.max(44, l + ((idx % 3) - 1) * 8));
    const s2 = Math.min(88, Math.max(54, s - (idx % 2) * 10));
    return `hsl(${Math.round(hue)}, ${Math.round(s2)}%, ${Math.round(l2)}%)`;
  }

  /* 一条统计记录该用什么颜色：小任务按它在同类里的位置取色，老记录退回大类色 */
  function colorOfRow(pomo, row) {
    const tp = row.topicId && pomo.topicOf ? pomo.topicOf(row.topicId) : null;
    if (!tp) return pomo.catOf(row.catId).color;
    const sibs = (pomo.topics() || []).filter((t) => t.catId === tp.catId);
    const idx = Math.max(0, sibs.findIndex((t) => t.id === tp.id));
    return topicColor(pomo.catOf(tp.catId).color, idx);
  }

  function catOptions(pomo, selCat) {
    return (pomo.cats() || [])
      .map((c) => `<option value="${esc(c.id)}"${c.id === selCat ? ' selected' : ''}>${esc(c.name)}</option>`)
      .join('');
  }

  function topicOptions(pomo, selCat, selTopic) {
    const list = (pomo.topics() || []).filter((t) => t.catId === selCat);
    if (!list.length) return `<option value="">（这个大类下还没有小任务）</option>`;
    return (
      `<option value=""${!selTopic ? ' selected' : ''}>不限小任务</option>` +
      list
        .map((t) => `<option value="${esc(t.id)}"${t.id === selTopic ? ' selected' : ''}>${esc(t.name)}</option>`)
        .join('')
    );
  }

  function focusHTML() {
    const pomo = Q.pomo || {};
    const st = pomo.state ? pomo.state() : { running: false, ratio: 1 };
    const selCat = st.catId || (pomo.selCat ? pomo.selCat() : '');
    const selTopic = st.topicId || (pomo.selTopic ? pomo.selTopic() : '');
    const mins = Number(S.pomoCustom) || 25;
    const running = !!st.running;
    // 运行中听引擎的（正在跑的就是那个模式），空闲时听用户选的
    const flow = running ? !!st.countUp : mode === 'flow';
    const ctxName = st.topic ? st.cat.name + ' · ' + st.topic.name : st.cat ? st.cat.name : '未分类';

    const ringCls = 'qc-pw-ring' + (running && st.isBreak ? ' break' : '') + (st.done ? ' done' : '');
    const ringVal = running ? st.left : flow ? '00:00' : String(mins).padStart(2, '0') + ':00';

    const sub = st.paused ? '已暂停 · 放心处理别的事'
      : st.done ? '下一轮，由你开始'
      : countUpNow(st) ? '正计时中 · 你说了算'
      : running ? (st.isBreak ? '离开屏幕，放松一下' : ctxName)
      : flow ? '不设结束，随时可停'
      : '准备开始';

    const cfg = pomo.settings();
    const progress = pomo.progress();
    const today = pomo.stats('today');
    const rounds = cfg.rounds || 4;
    /* 亮点 = 今天做完的番茄数在本组里的位置，满 rounds 个就归零重来。
       原来用的是 progress.completed（累计计数，跨天不清零），
       所以「今天 0 个」的时候也会亮好几个点。 */
    const todayCount = Math.max(0, Number(today.count) || 0);
    const filled = todayCount === 0 ? 0 : (todayCount % rounds || rounds);

    /* 圆环明细：按小任务拆今天的时间（物理 / 数学各算各的，颜色也分开） */
    const byTopic = today.byTopic || {};
    const rows = Object.keys(byTopic)
      .map((k) => byTopic[k])
      .filter((r) => r.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes);
    const detail = detailOpen
      ? `<div class="qc-pw-detail">
          <div class="qc-pw-detail-hd">
            <b>今天的时间花在哪</b>
            <button data-close-detail="1" title="收起">×</button>
          </div>
          ${
            rows.length
              ? rows
                  .map((r) => {
                    const c = pomo.catOf(r.catId);
                    return `<div class="qc-pw-drow">
                      <i style="background:${esc(colorOfRow(pomo, r))}"></i>
                      <span class="n">${esc(r.name)}</span>
                      <span class="c">${esc(c.name)}</span>
                      <span class="v">${r.minutes} 分${r.count ? ` · ${r.count} 个` : ''}</span>
                    </div>`;
                  })
                  .join('')
              : '<div class="qc-pw-dempty">今天还没有记录。开一轮番茄，这里就会按小任务分开算。</div>'
          }
          <div class="qc-pw-dfoot">合计 ${today.total} 分钟 · ${today.count} 个番茄</div>
        </div>`
      : '';

    /* 空闲时：两个明确的模式卡片（点一下就切过去）；
       运行中：卡片收起来，只留一行当前模式，把空间还给计时 */
    const modeBlock = running
      ? `<div class="qc-pw-running-mode"><i></i>${countUpNow(st) ? '正计时' : (st.isBreak ? '休息' : '番茄钟')}${
          countUpNow(st) ? ' · 不设结束' : st.total ? ' · ' + Math.round(st.total / 60000) + ' 分钟' : ''
        }</div>`
      : `<div class="qc-pw-modes">
          <button class="qc-pw-mode${flow ? '' : ' on'}" data-pick-mode="pomo">
            <b><i></i>番茄钟</b>
            <span>${mins} 分钟，到点提醒你</span>
          </button>
          <button class="qc-pw-mode${flow ? ' on' : ''}" data-pick-mode="flow">
            <b><i></i>正计时</b>
            <span>往上数，你随时能停</span>
          </button>
        </div>`;

    return `
      ${modeBlock}

      <div class="${ringCls}${detailOpen ? ' open' : ''}" data-act="ring" role="button" tabindex="0"
           title="点一下看今天的时间明细">
        <svg viewBox="0 0 132 132">
          <circle class="bg" cx="66" cy="66" r="${RING_R}"></circle>
          <circle class="fg" cx="66" cy="66" r="${RING_R}"
            stroke-dasharray="${RING_C.toFixed(2)}"
            stroke-dashoffset="${(RING_C * (1 - (st.ratio == null ? 1 : st.ratio))).toFixed(2)}"></circle>
        </svg>
        <div class="qc-pw-mid">
          <b class="qc-pw-time">${esc(ringVal)}</b>
          <span class="qc-pw-sub">${esc(sub)}</span>
        </div>
      </div>

      <div class="qc-pw-stats">
        <div class="qc-pw-stat">
          <b>${today.count}<em>/ ${cfg.goal || 4}</em></b>
          <span>今日番茄</span>
          <div class="qc-pw-dots" title="本组 ${filled} / ${rounds} · 每 ${rounds} 个番茄后长休息" aria-label="本组进度">${Array.from(
            { length: rounds },
            (_, i) => `<i class="${i < filled ? 'on' : ''}"></i>`
          ).join('')}</div>
        </div>
        <div class="qc-pw-stat" data-act="ring" role="button" tabindex="0" title="点一下看今天的时间明细">
          <b>${today.total}<em>分</em></b>
          <span>今日专注</span>
        </div>
      </div>

      ${detail}

      <div class="qc-pw-field">
        <div class="qc-pw-lab">这一轮做什么</div>
        <div class="qc-pw-picks">
          <select class="qc-pw-sel" data-role="cat" ${running ? 'disabled' : ''} aria-label="大类">
            ${catOptions(pomo, selCat)}
          </select>
          <select class="qc-pw-sel" data-role="topic" ${running ? 'disabled' : ''} aria-label="小任务">
            ${topicOptions(pomo, selCat, selTopic)}
          </select>
          ${
            running
              ? ''
              : `<button class="qc-pw-plus" data-act="new-topic" title="在当前大类下新建小任务" aria-label="新建小任务">＋</button>`
          }
        </div>
        ${
          newTopicOpen && !running
            ? `<div class="qc-pw-newtopic">
                 <input data-role="topic-name" type="text" maxlength="24" placeholder="小任务名字，如「物理」">
                 <button data-act="add-topic">添加</button>
               </div>`
            : ''
        }
      </div>

      ${
        running
          ? ''
          : flow
          ? `<p class="qc-pw-note">不设结束时间，你专注到自然停为止；点「结束本轮」才记账，不足一分钟不算。</p>`
          : `<div class="qc-pw-chips" data-role="chips">
              ${(pomo.FOCUS_MIN || [15, 25, 45, 60])
                .map((m) => `<button class="qc-pw-chip${m === mins ? ' on' : ''}" data-mins="${m}">${m}</button>`)
                .join('')}
              <input class="qc-pw-num" data-role="mins" type="text" inputmode="numeric" maxlength="3" value="${mins}">
              <span class="qc-pw-unit">分</span>
            </div>`
      }

      <div class="qc-pw-actions">
        ${
          running
            ? `<button class="qc-pw-go" data-act="${st.paused ? 'resume' : 'pause'}">${st.paused ? '继续' : '暂停'}${esc(st.label)}</button>
               <button class="qc-pw-break stop" data-act="stop">结束本轮</button>`
            : flow
            ? `<button class="qc-pw-go" data-act="stopwatch">开始正计时</button>`
            : `<button class="qc-pw-go" data-act="start">开始专注</button>
               <button class="qc-pw-break" data-act="break">${progress.next === 'long' ? '长休息 · ' + cfg.long : '短休息 · ' + cfg.short} 分</button>`
        }
      </div>

      <p class="focus-hint">${
        running
          ? countUpNow(st)
            ? '正计时不会自动结束，点「结束本轮」才记账。'
            : '结束会保留已专注的分钟；暂停不计时。'
          : flow
          ? '适合不想被打断的深活；番茄钟适合需要固定节律的活。'
          : '完成后提醒你，下一轮不会自行开始。'
      }</p>
      <details class="focus-settings"><summary>节奏设置 · ${cfg.focus || 25} / ${cfg.short || 5} / ${cfg.long || 15} 分钟</summary>
      <form data-role="rhythm"><div class="focus-grid">${[['focus','专注分钟'],['short','短休息'],['long','长休息'],['rounds','几轮长休息'],['goal','每日目标']].map(([k,label])=>`<label>${label}<input name="${k}" type="number" min="1" max="${k==='rounds'?12:k==='goal'?30:180}" value="${cfg[k]}" required></label>`).join('')}</div>
      <label class="focus-quiet"><input name="quietFocus" type="checkbox" ${cfg.quietFocus?'checked':''}>专注时暂停桌宠闲聊</label>
      <button type="submit" class="qc-pw-chip">保存节奏</button><span data-role="rhythm-status" role="status"></span></form></details>
    `;
  }

  /* 分类管理：大类 → 小任务。和「待办」是两套东西，互不影响。 */
  function catsHTML() {
    const pomo = Q.pomo || {};
    const cats = pomo.cats ? pomo.cats() : [];
    const topics = pomo.topics ? pomo.topics() : [];
    const selCat = pomo.selCat ? pomo.selCat() : '';

    const addCat = `
      <div class="qc-pw-add">
        <input data-role="new-cat" type="text" maxlength="12" placeholder="新建大类，如「娱乐」">
        <button data-act="add-cat">加大类</button>
      </div>`;

    const body = cats
      .map((c) => {
        const mine = topics.filter((t) => t.catId === c.id);
        const editingThis = editing && editing.kind === 'cat' && editing.id === c.id;
        const head = editingThis
          ? `<input class="qc-pw-rename" data-edit-cat="${esc(c.id)}" type="text" maxlength="12" value="${esc(c.name)}">`
          : `<span class="n" data-rename-cat="${esc(c.id)}" title="双击改名">${esc(c.name)}</span>`;

        const rows = mine.length
          ? mine
              .map((t) => {
                const idx = mine.findIndex((x) => x.id === t.id);
                const col = topicColor(c.color, Math.max(0, idx));
                const editingRow = editing && editing.kind === 'topic' && editing.id === t.id;
                const name = editingRow
                  ? `<input class="qc-pw-rename" data-edit-topic="${esc(t.id)}" type="text" maxlength="24" value="${esc(t.name)}">`
                  : `<span class="n" data-rename-topic="${esc(t.id)}" title="双击改名">${esc(t.name)}</span>`;
                return `<li class="qc-pw-item" data-topic-row="${esc(t.id)}">
                  <i class="qc-pw-dot" style="background:${esc(col)}"></i>
                  ${name}
                  <em class="qc-pw-em">${t.count || 0} 番茄</em>
                  <button class="qc-pw-del" data-del-topic="${esc(t.id)}" title="删除">×</button>
                </li>`;
              })
              .join('')
          : `<li class="qc-pw-item qc-pw-item-empty"><span class="n">还没有小任务</span></li>`;

        return `<div class="qc-pw-cat" data-cat="${esc(c.id)}">
          <div class="qc-pw-cat-hd">
            <i class="qc-pw-dot" style="background:${esc(c.color)}"></i>
            ${head}
            <button class="qc-pw-del" data-del-cat="${esc(c.id)}" title="删除大类（小任务会并入其它大类）">×</button>
          </div>
          <ul class="qc-pw-list">${rows}</ul>
          <div class="qc-pw-add qc-pw-add-sub">
            <input data-role="new-topic" data-cat="${esc(c.id)}" type="text" maxlength="24" placeholder="在「${esc(c.name)}」下加小任务，如「物理」">
            <button data-act="add-topic-cat" data-cat="${esc(c.id)}">加</button>
          </div>
        </div>`;
      })
      .join('');

    const hint = topics.length
      ? ''
      : `<div class="qc-pw-empty">还没有小任务。<br>先在上面加一个「物理」，开番茄时就能选它，统计也会单独算。</div>`;

    return addCat + body + hint + (selCat ? '' : '');
  }

  function statsHTML() {
    const pomo = Q.pomo || {};
    const st = pomo.stats ? pomo.stats(range) : { total: 0, count: 0, partial: 0, byCat: {}, byTopic: {}, byDay: [] };

    /* 饼图按「小任务」切，每个小任务一个颜色；老记录没有小任务就退回大类色 */
    const segs = Object.keys(st.byTopic || {})
      .map((k) => st.byTopic[k])
      .filter((r) => r.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes)
      .map((r) => Object.assign({}, r, { color: colorOfRow(pomo, r), catName: pomo.catOf(r.catId).name }));

    let acc = 0;
    const stops = segs.map((s) => {
      const from = (acc / st.total) * 100;
      acc += s.minutes;
      const to = (acc / st.total) * 100;
      return `${s.color} ${from.toFixed(2)}% ${to.toFixed(2)}%`;
    });
    /* 没数据时那圈灰饼也别写死深色：浅色配色下会像一块墨 */
    const bg = st.total
      ? `conic-gradient(${stops.join(',')})`
      : 'conic-gradient(color-mix(in srgb, var(--qc-text, #dfe5f0) 12%, transparent) 0 100%)';

    const legend = segs.length
      ? `<ul class="qc-pw-legend">${segs
          .map(
            (s) =>
              `<li title="${esc(s.catName)}"><i style="background:${esc(s.color)}"></i>` +
              `<span class="n">${esc(s.name)}</span>` +
              `<span class="v">${s.minutes} 分 · ${Math.round((s.minutes / st.total) * 100)}%</span></li>`
          )
          .join('')}</ul>`
      : `<ul class="qc-pw-legend"><li><span class="n" style="color:var(--qc-sub, #6f7787)">这个时间段还没有记录</span></li></ul>`;

    const maxDay = Math.max(1, ...st.byDay.map((d) => d.minutes));
    const WD = ['日', '一', '二', '三', '四', '五', '六'];
    const bars = st.byDay
      .map((d) => {
        const h = d.minutes ? Math.max(6, Math.round((d.minutes / maxDay) * 56)) : 3;
        return `<div class="qc-pw-bar" title="${d.minutes} 分钟">
          <i style="height:${h}px;${d.minutes ? '' : 'background:color-mix(in srgb, var(--qc-text, #dfe5f0) 12%, transparent)'}"></i>
          <em>${WD[d.date.getDay()]}</em>
        </div>`;
      })
      .join('');

    const ranges = `
      <div class="qc-pw-range">
        <button data-range="today" class="${range === 'today' ? 'on' : ''}">今日</button>
        <button data-range="week" class="${range === 'week' ? 'on' : ''}">本周</button>
        <button data-range="month" class="${range === 'month' ? 'on' : ''}">本月</button>
      </div>`;

    // 一条记录都没有时，别画一个空圆环 + 一排贴地的柱子，看着像坏了
    if (!st.total) {
      return `${ranges}
        <div class="qc-pw-blank">
          <svg viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="18" fill="none" stroke="rgba(255,255,255,.13)" stroke-width="3" stroke-dasharray="4 7" stroke-linecap="round"/>
            <path d="M24 15v9l6 4" fill="none" stroke="rgba(170,190,255,.42)" stroke-width="3" stroke-linecap="round"/>
          </svg>
          <b>这段时间还没有记录</b>
          <span>开一轮番茄，或者用正计时专注一会儿，这里就会有数据。</span>
        </div>`;
    }

    return `
      ${ranges}

      <div class="qc-pw-sum"><b>${st.total}</b><span>分钟 · ${st.count} 个番茄${
        st.partial ? `<em class="qc-pw-brk">另 ${st.partial} 段中断（已计入分钟）</em>` : ''
      }</span></div>

      <div class="qc-pw-pie">
        <div class="qc-pw-donut" style="background:${bg}">
          <div class="qc-pw-hole"><b>${st.count}</b><span>番茄</span></div>
        </div>
        ${legend}
      </div>

      <div class="qc-pw-bars">${bars}</div>
    `;
  }

  function refresh() {
    if (!win) return;
    const st = Q.pomo ? Q.pomo.state() : { running: false };
    // 运行中的模式由引擎决定，避免「正在跑正计时但界面显示番茄钟」
    if (st.running) mode = st.countUp ? 'flow' : 'pomo';
    lastSig = (st.paused ? 'p' : st.running ? 'r' : 'i') + '|' + (st.isBreak ? 'b' : 'f') + '|' + mode;

    const body = tab === 'focus' ? focusHTML() : tab === 'tasks' ? catsHTML() : statsHTML();
    win.dataset.mode = mode;
    win.dataset.running = st.running ? '1' : '0';
    /* 云端来信这类「按真实尺寸画一层底」的皮肤，底图是 .qc-pw 的子节点。
       整块重写 innerHTML 会把它一起清掉，面板就只剩半透明——
       先把底图摘出来，写完再塞回去。 */
    const art = win.querySelector(':scope > .qc-cloud-art');
    win.innerHTML = `
      <div class="qc-pw-hd">
        <b>番茄钟</b>
        <span class="sub">${tab === 'focus' ? (mode === 'flow' ? '正计时 · 不设结束' : '专注一件事') : tab === 'tasks' ? '大类与小任务' : '时间花在哪'}</span>
        <button class="qc-pw-x" data-act="close" title="关闭">×</button>
      </div>
      <div class="qc-pw-tabs">
        <button class="qc-pw-tab${tab === 'focus' ? ' on' : ''}" data-tab="focus">专注</button>
        <button class="qc-pw-tab${tab === 'tasks' ? ' on' : ''}" data-tab="tasks">分类</button>
        <button class="qc-pw-tab${tab === 'stats' ? ' on' : ''}" data-tab="stats">统计</button>
      </div>
      <div class="qc-pw-body">${body}</div>
    `;
    if (art) win.prepend(art);

    const mins = Number(S.pomoCustom) || 25;
    win.dataset.mins = String(mins);
    bind();

    if (Q.makeDraggable) {
      const hd = win.querySelector('.qc-pw-hd');
      if (hd) Q.makeDraggable(win, hd, 'qcPomoPos');
    }

    // 内容变了就把窗口高度跟上，别等轮询
    if (Q.pomoWin && Q.pomoWin.fitNow) Q.pomoWin.fitNow();
  }

  function setMins(v) {
    const n = Math.max(1, Math.min(180, Math.round(Number(v)) || 25));
    S.pomoCustom = n;
    try { chrome.storage.sync.set({ pomoCustom: n }); } catch (e) {}
    win.dataset.mins = String(n);
    const time = win.querySelector('.qc-pw-time');
    if (time && !(Q.pomo && Q.pomo.state().running)) time.textContent = String(n).padStart(2, '0') + ':00';
    win.querySelectorAll('[data-mins]').forEach((b) => {
      b.classList.toggle('on', Number(b.getAttribute('data-mins')) === n);
    });
    Q.pomo.configure({focus:n});
    return n;
  }

  function bind() {
    const el = win;
    if (!el) return;

    el.querySelectorAll('[data-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        tab = b.getAttribute('data-tab');
        refresh();
      });
    });

    // 模式卡片：番茄钟 / 正计时，点一下切过去（只影响空闲态）
    el.querySelectorAll('[data-pick-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        const next = b.getAttribute('data-pick-mode');
        if (next === mode) return;
        mode = next;
        try { localStorage.setItem('qc.pet.pomoMode', mode); } catch (e) {}
        refresh();
      });
    });

    // 圆环 / 「今日专注」卡片：点开按任务拆的明细
    el.querySelectorAll('[data-act="ring"]').forEach((b) => {
      const toggle = (e) => {
        if (e) e.stopPropagation();
        detailOpen = !detailOpen;
        refresh();
      };
      b.addEventListener('click', toggle);
      b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e); }
      });
    });
    const closeDetail = el.querySelector('[data-close-detail]');
    if (closeDetail) {
      closeDetail.addEventListener('click', (e) => {
        e.stopPropagation();
        detailOpen = false;
        refresh();
      });
    }

    el.querySelectorAll('[data-complete]').forEach(b => b.addEventListener('click', e => {e.stopPropagation();Q.pomo.completeTask(b.dataset.complete);}));
    const rhythm = el.querySelector('[data-role="rhythm"]');
    if (rhythm) rhythm.addEventListener('submit', async e => {
      e.preventDefault();const next=Object.fromEntries(new FormData(rhythm));
      next.quietFocus=rhythm.elements.quietFocus.checked;
      await Q.pomo.configure(next);
    });
    const closeBtn = el.querySelector('[data-act="close"]');
    if (closeBtn) closeBtn.addEventListener('click', close);

    el.querySelectorAll('[data-range]').forEach((b) => {
      b.addEventListener('click', () => {
        range = b.getAttribute('data-range');
        refresh();
      });
    });

    el.querySelectorAll('[data-mins]').forEach((b) => {
      b.addEventListener('click', () => {
        const n = setMins(b.getAttribute('data-mins'));
        const inp = el.querySelector('[data-role="mins"]');
        if (inp) inp.value = String(n);
      });
    });

    const numInp = el.querySelector('[data-role="mins"]');
    if (numInp) {
      numInp.addEventListener('input', () => {
        numInp.value = numInp.value.replace(/[^\d]/g, '').slice(0, 3);
      });
      numInp.addEventListener('change', () => {
        setMins(numInp.value);
        numInp.value = String(S.pomoCustom);
      });
    }

    /* 大类 / 小任务：只改「下一轮做什么」，不影响正在跑的这轮 */
    const catSel = el.querySelector('[data-role="cat"]');
    const topicSel = el.querySelector('[data-role="topic"]');
    if (catSel) {
      catSel.addEventListener('change', () => {
        Q.pomo.pickCat(catSel.value);
        Q.pomo.pickTopic('');
        refresh();
      });
    }
    if (topicSel) {
      topicSel.addEventListener('change', () => {
        Q.pomo.pickTopic(topicSel.value);
        refresh();
      });
    }

    const newTopicBtn = el.querySelector('[data-act="new-topic"]');
    if (newTopicBtn) {
      newTopicBtn.addEventListener('click', () => {
        newTopicOpen = !newTopicOpen;
        refresh();
      });
    }

    function addTopicInline() {
      const inp = win.querySelector('[data-role="topic-name"]');
      const v = inp ? inp.value.trim() : '';
      if (!v) return;
      Q.pomo.addTopic(v, catSel ? catSel.value : '');
      newTopicOpen = false;
      refresh();
    }
    const addTopicBtn = el.querySelector('[data-act="add-topic"]');
    if (addTopicBtn) addTopicBtn.addEventListener('click', addTopicInline);
    const topicNameInp = el.querySelector('[data-role="topic-name"]');
    if (topicNameInp) {
      topicNameInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          addTopicInline();
        }
      });
    }

    el.querySelectorAll('[data-act="start"], [data-act="break"], [data-act="stop"], [data-act="pause"], [data-act="resume"], [data-act="stopwatch"]').forEach((b) => {
      b.addEventListener('click', () => {
        const act = b.getAttribute('data-act');
        if (act === 'pause' || act === 'resume') { Q.pomo[act](); return; }
        if (act === 'stopwatch') {
          Q.pomo.startCountUp({ catId: catSel ? catSel.value : '', topicId: topicSel ? topicSel.value : '' });
          refresh();
          return;
        }
        if (act === 'stop') {
          Q.pomo.stop();
          refresh();
          return;
        }
        const inp = el.querySelector('[data-role="mins"]');
        const mins = Math.max(1, Math.min(180, Number(inp ? inp.value : S.pomoCustom) || 25));
        S.pomoCustom = mins;
        try { chrome.storage.sync.set({ pomoCustom: mins }); } catch (e) {}
        const sel = act === 'break' ? null : { catId: catSel ? catSel.value : '', topicId: topicSel ? topicSel.value : '' };
        const cfg = Q.pomo.settings();
        Q.pomo.start(act === 'break' ? (Q.pomo.progress().next==='long'?cfg.long:cfg.short) : mins, act === 'break', sel);
        refresh();
      });
    });

    /* ---------- 分类页：大类与小任务 ---------- */
    function addCat() {
      const inp = win.querySelector('[data-role="new-cat"]');
      const v = inp ? inp.value.trim() : '';
      if (!v) return;
      Q.pomo.addCat(v);
      refresh();
    }
    const addCatBtn = el.querySelector('[data-act="add-cat"]');
    if (addCatBtn) addCatBtn.addEventListener('click', addCat);
    const newCatInp = el.querySelector('[data-role="new-cat"]');
    if (newCatInp) {
      newCatInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          addCat();
        }
      });
    }

    el.querySelectorAll('[data-act="add-topic-cat"]').forEach((b) => {
      b.addEventListener('click', () => {
        const catId = b.getAttribute('data-cat');
        const inp = el.querySelector('[data-role="new-topic"][data-cat="' + catId + '"]');
        const v = inp ? inp.value.trim() : '';
        if (!v) return;
        Q.pomo.addTopic(v, catId);
        refresh();
      });
    });
    el.querySelectorAll('[data-role="new-topic"]').forEach((inp) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          const v = inp.value.trim();
          if (!v) return;
          Q.pomo.addTopic(v, inp.getAttribute('data-cat'));
          refresh();
        }
      });
    });

    el.querySelectorAll('[data-del-cat]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        Q.pomo.delCat(b.getAttribute('data-del-cat'));
        refresh();
      });
    });
    el.querySelectorAll('[data-del-topic]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        Q.pomo.delTopic(b.getAttribute('data-del-topic'));
        refresh();
      });
    });

    /* 双击名字改名：换成输入框，回车保存，Esc 取消 */
    el.querySelectorAll('[data-rename-cat]').forEach((s) => {
      s.addEventListener('dblclick', () => {
        editing = { kind: 'cat', id: s.getAttribute('data-rename-cat') };
        refresh();
      });
    });
    el.querySelectorAll('[data-rename-topic]').forEach((s) => {
      s.addEventListener('dblclick', () => {
        editing = { kind: 'topic', id: s.getAttribute('data-rename-topic') };
        refresh();
      });
    });

    async function commitEdit(inp, kind, id) {
      const v = inp ? inp.value.trim() : '';
      editing = null;
      if (v) {
        if (kind === 'cat') await Q.pomo.renameCat(id, v);
        else await Q.pomo.renameTopic(id, v);
      }
      refresh();
    }

    const editCat = el.querySelector('[data-edit-cat]');
    if (editCat) {
      const id = editCat.getAttribute('data-edit-cat');
      editCat.focus();
      editCat.select();
      editCat.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitEdit(editCat, 'cat', id); }
        if (e.key === 'Escape') { editing = null; refresh(); }
      });
      editCat.addEventListener('blur', () => { if (editing) commitEdit(editCat, 'cat', id); });
    }
    const editTopic = el.querySelector('[data-edit-topic]');
    if (editTopic) {
      const id = editTopic.getAttribute('data-edit-topic');
      editTopic.focus();
      editTopic.select();
      editTopic.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitEdit(editTopic, 'topic', id); }
        if (e.key === 'Escape') { editing = null; refresh(); }
      });
      editTopic.addEventListener('blur', () => { if (editing) commitEdit(editTopic, 'topic', id); });
    }
  }

  Q.pomoWin = {
    open,
    close,
    toggle,
    refresh,
    tick: () => {
      if (!win) return;
      paintRing(Q.pomo.state());
    },
    isOpen: () => !!(win && win.isConnected),
    setTab: (t) => {
      tab = t;
      if (!win) return;
      refresh();
      // 切标签后内容高度会变，立刻把窗口调到新高度。
      // 否则要等 pomo.js 那个 600ms 的轮询，视觉上就是「先显示一半，再补出下半边」。
      if (Q.pomoWin && Q.pomoWin.fitNow) Q.pomoWin.fitNow();
    }
  };
})();
