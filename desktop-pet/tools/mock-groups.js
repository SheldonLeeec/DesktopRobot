/* ============================================================
 * 多群聊 UI 模拟页生成器
 * ------------------------------------------------------------
 * 这个脚本不参与打包，只负责把 peer-panel.html 的 <style> 抽出来，
 * 拼一个可交互的 mock 页面到 renderer/groups-mock.local.html。
 *
 * 为什么这么做：mock 必须和真实面板同一套材质、字号、间距，
 * 否则评审时看到的「效果」没有参考价值。复制一份 CSS 又会立刻过期。
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PANEL = path.join(ROOT, 'renderer', 'peer-panel.html');
const OUT = path.join(ROOT, 'renderer', 'groups-mock.local.html');

const panel = fs.readFileSync(PANEL, 'utf8');
const m = panel.match(/<style>([\s\S]*?)<\/style>/);
if (!m) throw new Error('peer-panel.html 里找不到 <style>');
const baseStyle = m[1];

/* ---------------- mock 追加样式 ---------------- */
const mockStyle = `
  /* ================= 多群聊 mock 追加 ================= */
  .app { position: relative; }
  .side { width: 200px; flex-basis: 200px; }
  /* 真实面板默认只有 560 宽：竖栏吃掉 56px 后，聊天区只剩 240。
     窄窗口把侧栏收到 176，还给聊天区；宽窗口保持 200。 */
  @media (max-width: 620px) {
    .side { width: 176px; flex-basis: 176px; }
  }
  /* 两行式的行（好友/群/成员）把行高压到 1.3：
     默认 1.55 时 840 高放不下「留言 + 2 好友 + 3 群 + 5 成员」。 */
  .friends-mini .fmini, .members .mrow, .glist .gitem { line-height: 1.3; }
  .members .mrow { padding-top: 3px; padding-bottom: 3px; }
  .glist .gitem { padding-top: 4px; padding-bottom: 4px; }
  .glist { padding: 2px 8px 4px; }
  .gitem {
    display: flex; align-items: center; gap: 8px;
    padding: 5px 8px; border-radius: 9px; cursor: pointer;
    position: relative; user-select: none;
  }
  .gitem:hover { background: color-mix(in srgb, var(--qc-accent, #c77955) 9%, transparent); }
  .gitem.on {
    background: color-mix(in srgb, var(--qc-accent, #c77955) 15%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--qc-accent, #c77955) 34%, transparent);
  }
  .gicon {
    position: relative;
    flex: 0 0 28px; width: 28px; height: 28px; padding: 7px; box-sizing: border-box;
    border-radius: 9px; display: grid; grid-template-columns: 1fr 1fr; gap: 2px;
    background: linear-gradient(160deg,
      hsl(var(--gh, 220) 34% 60%), hsl(var(--gh, 220) 32% 46%));
  }
  .gicon i { display: block; background: rgba(255, 255, 255, .86); border-radius: 1.5px; }
  .gicon .gdot-on {
    position: absolute; right: -2px; bottom: -2px;
    width: 8px; height: 8px; border-radius: 50%;
    background: #3f9d6b;
    box-shadow: 0 0 0 2px var(--qc-bg-1, #f7efe2);
  }
  .gbody { flex: 1; min-width: 0; }
  .gbody b {
    display: block; font-size: 12.5px; font-weight: 500;
    color: var(--qc-text, #dfe5ef) !important;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .gbody small {
    display: block; font-size: 10.5px;
    color: var(--qc-sub, #748092) !important;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .gbody small.gjoined { color: #3f9d6b !important; }
  .gbadge {
    flex: 0 0 auto; min-width: 16px; height: 16px; padding: 0 5px;
    border-radius: 999px; background: rgba(186, 62, 54, .9);
    color: #fff !important; font-size: 10px; display: grid; place-items: center;
  }
  .gdot {
    flex: 0 0 auto; width: 8px; height: 8px; border-radius: 50%;
    background: color-mix(in srgb, var(--qc-sub, #748092) 60%, transparent);
  }
  .gmute { flex: 0 0 auto; font-size: 10px; color: var(--qc-sub, #748092) !important; opacity: .8; }
  .gnew {
    margin-left: auto; width: 20px; height: 20px; padding: 0;
    border: 1px solid var(--qc-line, rgba(110, 75, 45, .2)) !important;
    background: transparent !important; color: var(--qc-sub, #748092) !important;
    border-radius: 6px; font-size: 12px; line-height: 1; cursor: pointer;
  }
  .gnew:hover { color: var(--qc-accent, #c77955) !important; }

  /* 群聊头：群名 + 状态 + ⋯ */
  .ghead {
    display: flex; align-items: center; gap: 8px;
    padding: 8px 12px 7px;
    border-bottom: 1px solid var(--qc-line, rgba(110, 75, 45, .18));
    background: color-mix(in srgb, var(--qc-soft, rgba(255,255,255,.5)) 46%, transparent);
  }
  .gh-body { flex: 1; min-width: 0; }
  .gh-body b {
    display: block; font-size: 13.5px; font-weight: 600;
    color: var(--qc-text, #dfe5ef) !important;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .gh-body small {
    display: block; font-size: 10.5px; color: var(--qc-sub, #748092) !important;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .gh-join { height: 26px; font-size: 11.5px; padding: 0 10px; }
  .gh-mute { font-size: 12px; color: var(--qc-sub, #748092) !important; }

  /* 浏览态：输入框换成一条加入提示 */
  .join-hint {
    margin: 0 12px 12px; height: 38px;
    border: 1px dashed var(--qc-line, rgba(110, 75, 45, .28));
    border-radius: 9px;
    display: flex; align-items: center; justify-content: center; gap: 6px;
    color: var(--qc-sub, #748092) !important; font-size: 11.5px;
    cursor: pointer; user-select: none;
    background: color-mix(in srgb, var(--qc-soft, rgba(255,255,255,.5)) 30%, transparent);
  }
  .join-hint:hover { border-color: var(--qc-accent, #c77955); color: var(--qc-accent, #c77955) !important; }

  /* ---------------- 群信息抽屉 ---------------- */
  .drawer-mask {
    position: absolute; top: 46px; left: 0; right: 0; bottom: 0; z-index: 30;
    background: rgba(46, 32, 18, .20);
  }
  .drawer {
    position: absolute; top: 46px; right: 0; bottom: 0; z-index: 31;
    width: 322px; max-width: 86%;
    display: flex; flex-direction: column;
    background: var(--qc-bg-2, #f7efe2);
    border-left: 1px solid var(--qc-line, rgba(110, 75, 45, .22));
    box-shadow: -14px 0 34px rgba(0, 0, 0, .16);
  }
  .dhd {
    display: flex; align-items: center; gap: 6px;
    padding: 7px 10px; border-bottom: 1px solid var(--qc-line, rgba(110, 75, 45, .18));
  }
  .dhd b { font-size: 13px; color: var(--qc-text, #dfe5ef) !important; }
  .dbody { flex: 1; overflow: auto; padding: 10px 12px 18px; scrollbar-width: thin; }
  /* 抽屉内容正好贴边时会出现一条亚像素滚动条，默认样式是白底，
     在米色抽屉上像贴了张胶带。压细、去掉轨道。 */
  .dbody::-webkit-scrollbar { width: 6px; }
  .dbody::-webkit-scrollbar-track { background: transparent; }
  .dbody::-webkit-scrollbar-thumb {
    border-radius: 3px;
    background: color-mix(in srgb, var(--qc-text, #6b7383) 20%, transparent);
  }
  .dgroup { display: flex; align-items: center; gap: 10px; padding: 4px 2px 12px; }
  .davatar {
    width: 52px; height: 52px; padding: 13px; box-sizing: border-box;
    border-radius: 14px; display: grid; grid-template-columns: 1fr 1fr; gap: 3px;
    background: linear-gradient(160deg,
      hsl(var(--gh, 220) 34% 60%), hsl(var(--gh, 220) 32% 46%));
  }
  .davatar i { display: block; background: rgba(255, 255, 255, .88); border-radius: 2px; }
  .dgroup b { font-size: 14px; font-weight: 600; color: var(--qc-text, #dfe5ef) !important; }
  .dgroup small { display: block; margin-top: 2px; font-size: 11px; color: var(--qc-sub, #748092) !important; }
  .dmembers {
    display: grid; grid-template-columns: repeat(6, 1fr);
    gap: 12px 4px; padding: 4px 0 12px;
  }
  .dm { display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; }
  .dava {
    width: 38px; height: 38px; border-radius: 10px;
    display: grid; place-items: center;
    color: #fff !important; font-size: 13px; font-weight: 600;
    background: linear-gradient(160deg,
      hsl(var(--ah, 220) 34% 58%), hsl(var(--ah, 220) 32% 44%));
  }
  .dm small {
    max-width: 48px; font-size: 10px; color: var(--qc-sub, #748092) !important;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .dplus {
    width: 38px; height: 38px; border-radius: 50%;
    border: 1px dashed var(--qc-line, rgba(110, 75, 45, .3));
    display: grid; place-items: center;
    color: var(--qc-sub, #748092) !important; font-size: 18px;
  }
  .dsec {
    margin: 0 0 12px; border-radius: 12px; overflow: hidden;
    border: 1px solid var(--qc-line, rgba(110, 75, 45, .18));
    background: color-mix(in srgb, var(--qc-soft, rgba(255,255,255,.55)) 58%, #fff);
  }
  .drow {
    display: flex; align-items: center; gap: 10px;
    padding: 11px 12px; font-size: 12.5px; cursor: pointer;
    border-bottom: 1px solid var(--qc-line, rgba(110, 75, 45, .14));
  }
  .drow:last-child { border-bottom: 0; }
  .drow:hover { background: color-mix(in srgb, var(--qc-accent, #c77955) 6%, transparent); }
  .drow .dl { flex: 1; color: var(--qc-text, #dfe5ef) !important; }
  .drow .dv {
    max-width: 132px; font-weight: 500;
    color: var(--qc-sub, #748092) !important;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .drow .chev { color: var(--qc-dim, #9b826e) !important; font-size: 14px; }
  .dcode {
    font-family: ui-monospace, Consolas, monospace; font-size: 9.5px !important;
    white-space: normal !important; overflow-wrap: anywhere; line-height: 1.4;
    max-width: 138px;
  }
  .dcopy {
    height: 24px; padding: 0 8px; border-radius: 7px; font-size: 11px;
    border: 1px solid var(--qc-line, rgba(110, 75, 45, .25)) !important;
    background: var(--qc-soft, rgba(255,255,255,.5)) !important;
    color: var(--qc-text, #dfe5ef) !important; cursor: pointer;
  }
  .dinput {
    width: 132px; height: 26px; padding: 0 8px; font-size: 12px;
    border-radius: 7px; outline: none;
    border: 1px solid var(--qc-accent, #c77955) !important;
    background: #fff !important; color: #47382d !important;
  }
  .dnote {
    margin: 2px 2px 10px; font-size: 10.5px; line-height: 1.6;
    color: var(--qc-sub, #748092) !important;
  }
  .danger {
    display: block; width: 100%; height: 38px; margin-top: 8px;
    border-radius: 10px; font-size: 12.5px; cursor: pointer;
    border: 1px solid color-mix(in srgb, #b23b2e 32%, transparent) !important;
    background: color-mix(in srgb, #b23b2e 6%, transparent) !important;
    color: #b23b2e !important;
  }
  .danger:hover { background: color-mix(in srgb, #b23b2e 11%, transparent) !important; }
  .djoin {
    display: block; width: 100%; height: 38px; margin-top: 8px;
    border-radius: 10px; font-size: 12.5px; cursor: pointer;
    border: 0 !important; color: #fff !important;
    background: var(--qc-accent, #c77955) !important;
  }
  .djoin:hover { filter: brightness(1.06); }
  .drawer[hidden], .drawer-mask[hidden] { display: none; }

  /* ================= v2：竖向图标栏 + 圆头像 ================= */

  /* 页签原来横在右侧内容区上方：只盖住 2/3 宽度，和左侧栏错位，
     还和下面的群聊头连成两层标题。微信 / QQ / 企业微信 / Discord
     都是竖向图标栏 —— 导航占满整个高度，侧栏和内容区才对得齐。 */
  .rail {
    flex: 0 0 56px; width: 56px;
    display: flex; flex-direction: column; align-items: center;
    padding: 9px 0 8px; gap: 2px;
    background: color-mix(in srgb, var(--qc-soft, rgba(255, 255, 255, .5)) 58%, transparent);
    border-right: 1px solid var(--qc-line, rgba(110, 75, 45, .18));
  }
  .me-btn {
    width: 40px; height: 40px; padding: 0; border: 0; background: transparent;
    border-radius: 50%; cursor: pointer; display: grid; place-items: center;
    margin-bottom: 9px; flex: 0 0 auto;
  }
  .app .rail .me-btn { background: transparent; }
  .app .rail .me-btn:hover { background: color-mix(in srgb, var(--qc-accent, #c77955) 9%, transparent); }
  .me-btn .ava { box-shadow: 0 0 0 2px color-mix(in srgb, var(--qc-accent, #c77955) 34%, transparent); }
  .app .rail .rbtn {
    position: relative;
    width: 40px; height: 36px; padding: 0; border: 0; border-radius: 10px;
    background: transparent; color: var(--qc-sub, #748092) !important;
    display: grid; place-items: center; cursor: pointer;
  }
  .rbtn svg { width: 19px; height: 19px; display: block; }
  .app .rail .rbtn:hover {
    background: color-mix(in srgb, var(--qc-accent, #c77955) 8%, transparent);
    color: var(--qc-text, #dfe5ef) !important;
  }
  .app .rail .rbtn.on {
    background: color-mix(in srgb, var(--qc-accent, #c77955) 14%, transparent);
    color: var(--qc-accent, #c77955) !important;
  }
  .rbtn .rbadge {
    position: absolute; top: 0; right: -2px; min-width: 12px; height: 12px;
    padding: 0 3px; box-sizing: border-box; border-radius: 999px;
    background: #c0483c; color: #fff !important;
    font-size: 8.5px; line-height: 12px; text-align: center; font-weight: 500;
    box-shadow: 0 0 0 2px var(--qc-bg-2, #f7efe2);
  }
  .rbtn.rset { margin-top: auto; }

  /* ---- 圆头像：预设 / 上传照片 / 首字兜底 ---- */
  .ava {
    --av-s: 26px;
    width: var(--av-s); height: var(--av-s); flex: 0 0 auto;
    border-radius: 50%; display: grid; place-items: center; overflow: hidden;
    background: var(--av-bg, #eadfcd);
    font-size: calc(var(--av-s) * .56); line-height: 1;
    box-shadow: inset 0 0 0 1px rgba(90, 60, 35, .10);
    user-select: none;
  }
  .ava.sm { --av-s: 24px; }
  .ava.xs { --av-s: 20px; }
  .ava.md { --av-s: 38px; }
  .ava.lg { --av-s: 68px; }
  .ava img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .ava.init {
    color: #fff !important; font-weight: 600;
    font-size: calc(var(--av-s) * .42);
    background: linear-gradient(160deg,
      hsl(var(--av-h, 220) 34% 58%),
      hsl(var(--av-h, 220) 32% 44%));
  }
  .avawrap { position: relative; display: inline-grid; flex: 0 0 auto; }
  .avawrap .dot {
    position: absolute; right: -1px; bottom: -1px;
    width: 8px; height: 8px;
    box-shadow: 0 0 0 1.5px var(--qc-bg-2, #f7efe2);
  }

  /* ---- 我的留言：现在是侧栏第一行，和左下角头像同一高度读作名片 ---- */
  .my-note { margin: 1px 8px 2px; min-height: 40px; }
  .my-note .mn-edit {
    margin-left: auto; font-size: 10px; letter-spacing: .4px;
    color: var(--qc-dim, #9b826e) !important; opacity: 0;
    transition: opacity .15s;
  }
  .my-note:hover .mn-edit, .my-note:focus-visible .mn-edit { opacity: 1; }

  /* ---- 消息带头像：群里认人先认脸 ---- */
  .log .msg:not(.sys) { flex-direction: row; align-items: flex-start; gap: 8px; max-width: 94%; }
  .log .msg .mcol {
    display: flex; flex-direction: column; gap: 2px;
    min-width: 0; align-items: flex-start;
  }
  .log .msg.self { flex-direction: row; align-items: flex-start; }
  .log .msg.self .mcol { align-items: flex-end; }
  .log .msg .cava { flex: 0 0 auto; margin-top: 2px; }
  .log .msg .who .at { color: var(--qc-dim, #9b826e); margin-left: 4px; }

  /* ---- 我的名片：头像网格 ---- */
  .meprofile {
    display: flex; flex-direction: column; align-items: center; gap: 3px;
    padding: 4px 0 14px;
  }
  .meprofile b { font-size: 14px; font-weight: 600; color: var(--qc-text, #dfe5ef) !important; }
  .meprofile small { font-size: 11px; color: var(--qc-sub, #748092) !important; }
  .meAvaWrap { position: relative; margin-bottom: 4px; }
  .meAvaWrap .cam {
    position: absolute; right: -2px; bottom: -2px; width: 22px; height: 22px;
    border-radius: 50%; display: grid; place-items: center; font-size: 11px;
    border: 2px solid var(--qc-bg-2, #f7efe2); cursor: pointer;
  }
  #meCam { background: var(--qc-accent, #c77955) !important; color: #fff !important; }
  .dsec-hd { padding: 10px 12px 2px; font-size: 10.5px; color: var(--qc-sub, #748092) !important; }
  .avgrid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 9px 4px; padding: 8px 12px 10px; justify-items: center; }
  .app .avgrid .avopt {
    width: 34px; height: 34px; padding: 0; border: 0; border-radius: 50%;
    cursor: pointer; display: grid; place-items: center;
    background: var(--av-bg, #eadfcd); font-size: 19px; line-height: 1;
    box-shadow: inset 0 0 0 1px rgba(90, 60, 35, .10);
  }
  .avopt.on { box-shadow: 0 0 0 2px var(--qc-bg-2, #f7efe2), 0 0 0 4px var(--qc-accent, #c77955); }
  .upbtn { width: calc(100% - 24px); margin: 0 12px 10px; height: 30px; }
  .dsec .dnote { margin: 0 12px 12px; }

  /* ---- 其余三页：明确写「沿用现有面板」，不假装已经重排 ---- */
  .ph { margin: auto; padding: 0 30px 46px; text-align: center; }
  .ph-ic { font-size: 26px; opacity: .55; }
  .ph b { display: block; margin-top: 7px; font-size: 14px; color: var(--qc-text, #dfe5ef) !important; }
  .ph p { margin: 6px 0 0; font-size: 11.5px; line-height: 1.65; color: var(--qc-sub, #748092) !important; }

  /* ================= 个人资料卡 / 好友动作 / 标签 ================= */

  /* 成员行右侧：默认藏起来，悬停才出现。不是好友才多一个「＋」，
     好友之间再加就是重复动作。 */
  .members .mrow:hover { background: color-mix(in srgb, var(--qc-accent, #c77955) 7%, transparent); }
  .mrow .macts {
    display: flex; gap: 2px; flex: 0 0 auto;
    opacity: 0; transition: opacity .12s;
  }
  .mrow:hover .macts, .mrow:focus-within .macts { opacity: 1; }
  .app .mrow .mact {
    width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px;
    background: transparent !important; cursor: pointer;
    color: var(--qc-sub, #748092) !important;
    display: grid; place-items: center;
  }
  .app .mrow .mact svg { width: 13px; height: 13px; display: block; }
  .app .mrow .mact:hover {
    background: color-mix(in srgb, var(--qc-accent, #c77955) 12%, transparent) !important;
    color: var(--qc-accent, #c77955) !important;
  }
  .app .mrow .mact.add {
    color: var(--qc-accent, #c77955) !important;
    background: color-mix(in srgb, var(--qc-accent, #c77955) 13%, transparent) !important;
  }
  .app .mrow .mact.add:hover { background: color-mix(in srgb, var(--qc-accent, #c77955) 22%, transparent) !important; }

  /* 私聊头：头像+名字整块可点，点开资料 */
  .dm-head { gap: 8px; }
  .app .dm-who {
    display: flex; align-items: center; gap: 8px; min-width: 0;
    padding: 2px 8px 2px 2px; border: 0; border-radius: 9px;
    background: transparent !important; cursor: pointer; text-align: left;
  }
  .app .dm-who:hover {
    background: color-mix(in srgb, var(--qc-accent, #c77955) 8%, transparent) !important;
  }
  .dm-who-txt { display: flex; flex-direction: column; min-width: 0; }
  .dm-who-txt b {
    font-size: 13.5px; font-weight: 600; color: var(--qc-text, #dfe5ef) !important;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .dm-who-txt small { font-size: 10.5px; color: var(--qc-sub, #748092) !important; }
  .dm-head .icon { margin-left: auto; }

  /* 当前正在私聊的好友行 */
  .fmini.on {
    background: color-mix(in srgb, var(--qc-accent, #c77955) 12%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--qc-accent, #c77955) 30%, transparent);
  }

  /* 置顶：好友行右侧一个小标签，排序也在最前 */
  .fmini .fpin {
    margin-left: auto; flex: 0 0 auto;
    height: 14px; padding: 0 4px; border-radius: 4px;
    font-size: 9px; line-height: 14px;
    color: var(--qc-accent, #c77955) !important;
    background: color-mix(in srgb, var(--qc-accent, #c77955) 10%, transparent);
  }

  /* ---- 资料卡：居中，比抽屉更「一张名片」 ---- */
  .pf-mask {
    position: absolute; top: 46px; left: 0; right: 0; bottom: 0;
    z-index: 40; background: rgba(46, 32, 18, .26);
  }
  .pf {
    position: absolute; z-index: 41;
    left: 50%; top: 50%; transform: translate(-50%, -51%);
    width: 300px; max-width: 86%;
    padding: 8px 16px 16px;
    border-radius: 16px;
    background: var(--qc-bg-2, #f7efe2);
    border: 1px solid var(--qc-line, rgba(110, 75, 45, .22));
    box-shadow: 0 24px 60px rgba(40, 24, 10, .28);
    display: flex; flex-direction: column; align-items: center;
    /* 不能 auto：菜单挂在卡片外侧，会把它裁掉并长出一条横向滚动条 */
    overflow: visible;
  }
  .pf[hidden], .pf-mask[hidden] { display: none; }
  .pf-top {
    width: 100%; height: 28px; flex: 0 0 auto;
    display: flex; align-items: center; justify-content: flex-end; gap: 2px;
  }
  .app .pf-top .icon {
    width: 26px; height: 26px; border-radius: 7px; font-size: 15px;
    background: transparent !important; color: var(--qc-sub, #748092) !important;
  }
  .app .pf-top .icon:hover { background: color-mix(in srgb, var(--qc-accent, #c77955) 10%, transparent) !important; }
  .pf-top .icon[hidden] { display: none; }
  .pf::-webkit-scrollbar { width: 6px; }
  .pf::-webkit-scrollbar-track { background: transparent; }
  .pf::-webkit-scrollbar-thumb {
    border-radius: 3px;
    background: color-mix(in srgb, var(--qc-text, #6b7383) 20%, transparent);
  }
  .pf-ava { margin-top: -2px; flex: 0 0 auto; }
  .pf-name {
    margin-top: 9px; font-size: 15px; font-weight: 600;
    color: var(--qc-text, #dfe5ef) !important;
    max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .pf-sub { margin-top: 3px; font-size: 10.5px; color: var(--qc-sub, #748092) !important; }
  .pf-bio {
    margin-top: 11px; width: 100%; box-sizing: border-box; text-align: center;
    min-height: 40px; padding: 8px 10px; border-radius: 10px;
    font-size: 12px; line-height: 1.6; color: var(--qc-text, #dfe5ef) !important;
    background: color-mix(in srgb, var(--qc-soft, rgba(255,255,255,.5)) 62%, transparent);
  }
  .pf-bio.empty { color: var(--qc-sub, #748092) !important; }
  .pf-tags { display: flex; flex-wrap: wrap; gap: 5px; justify-content: center; margin-top: 9px; }
  .pf-tag {
    padding: 2px 8px; border-radius: 999px; font-size: 10.5px; line-height: 16px;
    color: var(--qc-accent, #c77955) !important;
    background: color-mix(in srgb, var(--qc-accent, #c77955) 9%, transparent);
    border: 1px solid color-mix(in srgb, var(--qc-accent, #c77955) 26%, transparent);
  }
  .pf-tag.empty {
    color: var(--qc-sub, #748092) !important;
    background: transparent; border-style: dashed;
    border-color: var(--qc-line, rgba(110, 75, 45, .24));
  }
  .pf-same {
    margin-top: 8px; padding: 3px 9px; border-radius: 999px;
    font-size: 10.5px; line-height: 1.5;
    color: #3f7d5c !important;
    background: color-mix(in srgb, #3f9d6b 10%, transparent);
    border: 1px dashed color-mix(in srgb, #3f9d6b 36%, transparent);
  }
  .pf-same[hidden] { display: none; }
  .pf-meta { margin-top: 10px; font-size: 10px; color: var(--qc-dim, #9b826e) !important; text-align: center; }
  .pf-actions { display: flex; gap: 8px; width: 100%; margin-top: 14px; flex: 0 0 auto; }
  .app .pf-actions .pf-btn {
    flex: 1; height: 36px; border-radius: 10px; font-size: 12.5px; cursor: pointer;
  }
  .app .pf-actions .pf-btn.ghost {
    border: 1px solid var(--qc-line, rgba(110, 75, 45, .26)) !important;
    background: color-mix(in srgb, var(--qc-soft, rgba(255,255,255,.5)) 70%, transparent) !important;
    color: var(--qc-text, #dfe5ef) !important;
  }
  .app .pf-actions .pf-btn.ghost:hover { border-color: var(--qc-accent, #c77955) !important; }
  .app .pf-actions .pf-btn.primary {
    border: 0 !important; color: #fff !important;
    background: var(--qc-accent, #c77955) !important;
  }
  .app .pf-actions .pf-btn.primary:hover { filter: brightness(1.06); }
  .app .pf-actions .pf-btn[disabled] { opacity: .5; cursor: not-allowed; }

  /* 卡片右上角的「⋯」菜单 */
  .pf-menu {
    position: absolute; z-index: 42; top: 40px; left: calc(100% + 6px);
    width: 154px; padding: 5px;
    border-radius: 11px;
    background: #fffaf1;
    border: 1px solid var(--qc-line, rgba(110, 75, 45, .22));
    box-shadow: 0 14px 34px rgba(40, 24, 10, .22);
  }
  .pf-menu[hidden] { display: none; }
  .app .pf-menu button {
    display: block; width: 100%; height: 30px; padding: 0 9px;
    text-align: left; border: 0; border-radius: 7px;
    background: transparent !important;
    font-size: 11.5px; color: var(--qc-text, #dfe5ef) !important; cursor: pointer;
  }
  .app .pf-menu button:hover {
    background: color-mix(in srgb, var(--qc-accent, #c77955) 9%, transparent) !important;
  }
  .app .pf-menu button.pm-del { color: #b23b2e !important; }
  .pf-menu .pm-sep { height: 1px; margin: 4px 6px; background: var(--qc-line, rgba(110, 75, 45, .16)); }
  /* 面板窄的时候卡片两边没地方放菜单，落回卡片右上角盖住内容，
     总比飞出窗口好。 */
  @media (max-width: 620px) {
    .pf-menu { left: auto; right: 10px; }
  }

  /* ---- 小弹层：备注 / 推荐 / 标签 / 删除确认 ---- */
  .sheet-mask { position: absolute; inset: 0; z-index: 50; background: rgba(46, 32, 18, .3); }
  .sheet {
    position: absolute; z-index: 51; left: 50%; top: 50%;
    transform: translate(-50%, -50%);
    width: 286px; max-width: 86%;
    padding: 13px 14px 14px;
    border-radius: 14px;
    background: var(--qc-bg-2, #f7efe2);
    border: 1px solid var(--qc-line, rgba(110, 75, 45, .22));
    box-shadow: 0 22px 54px rgba(40, 24, 10, .3);
  }
  .sheet[hidden], .sheet-mask[hidden] { display: none; }
  .sheet-hd b { font-size: 13px; color: var(--qc-text, #dfe5ef) !important; }
  .sheet-hd small {
    display: block; margin-top: 4px;
    font-size: 10.5px; line-height: 1.6; color: var(--qc-sub, #748092) !important;
  }
  .sheet-body { margin-top: 11px; }
  .sheet-input {
    width: 100%; height: 34px; padding: 0 10px; box-sizing: border-box;
    border-radius: 9px; font-size: 12.5px; outline: none;
    border: 1px solid var(--qc-accent, #c77955) !important;
    background: #fff !important; color: #47382d !important;
  }
  .sheet-ft { display: flex; gap: 8px; margin-top: 13px; }
  .app .sheet-ft button {
    flex: 1; height: 33px; border-radius: 9px; font-size: 12px; cursor: pointer;
  }
  .app .sheet-ft .s-cancel {
    border: 1px solid var(--qc-line, rgba(110, 75, 45, .26)) !important;
    background: transparent !important; color: var(--qc-sub, #748092) !important;
  }
  .app .sheet-ft .s-ok {
    border: 0 !important; color: #fff !important;
    background: var(--qc-accent, #c77955) !important;
  }
  .app .sheet-ft .s-ok.danger { background: #b23b2e !important; }

  /* 标签选择 */
  .tagpick { display: flex; flex-wrap: wrap; gap: 6px; }
  .app .tagpick .tag {
    padding: 4px 9px; border-radius: 999px; font-size: 11px; cursor: pointer;
    border: 1px solid var(--qc-line, rgba(110, 75, 45, .26)) !important;
    background: transparent !important;
    color: var(--qc-sub, #748092) !important;
  }
  .app .tagpick .tag.on {
    border-color: var(--qc-accent, #c77955) !important;
    background: color-mix(in srgb, var(--qc-accent, #c77955) 12%, transparent) !important;
    color: var(--qc-accent, #c77955) !important;
  }
  .tagrow { display: flex; gap: 6px; margin-top: 9px; align-items: center; }
  /* 输入框默认 width:100%，会和「添加」抢宽度把两个字挤成两行 */
  .tagrow .sheet-input { flex: 1 1 auto; width: auto; min-width: 0; }
  .app .tagrow .dcopy { flex: 0 0 auto; width: 46px; padding: 0; height: 34px; }

  /* 推荐给朋友：好友列表 */
  .recolist { display: flex; flex-direction: column; gap: 3px; max-height: 190px; overflow: auto; }
  .app .recolist button {
    display: flex; align-items: center; gap: 8px; width: 100%;
    padding: 5px 7px; border: 0; border-radius: 8px;
    background: transparent !important; text-align: left; cursor: pointer;
    font-size: 12px; color: var(--qc-text, #dfe5ef) !important;
  }
  .app .recolist button:hover { background: color-mix(in srgb, var(--qc-accent, #c77955) 9%, transparent) !important; }
`;

/* ---------------- mock 页面 ---------------- */
const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>多群聊模拟 · 桌宠</title>
<style>${baseStyle}${mockStyle}</style>
</head>
<body>
<div class="app">
  <header class="hd">
    <div class="ttl">好友与联机</div>
    <div class="pill on"><i></i><span>3 个群 · 群一已加入</span></div>
    <div class="grow"></div>
    <button class="icon" title="关闭">×</button>
  </header>

  <div class="main">
    <!-- 导航改成竖向图标栏：头像在最上面，设置沉到底部。
         微信、QQ、企业微信、Discord 都是这个结构，窗口再窄也不会挤成一排字。 -->
    <nav class="rail" aria-label="主导航">
      <button class="me-btn" id="meBtn" title="我的名片：头像、昵称、留言">
        <span id="meAvaBox"></span>
      </button>
      <button class="rbtn on" data-page="chat" title="聊天" aria-label="聊天">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.6a8.4 8.4 0 0 1-8.6 8.4 9.9 9.9 0 0 1-3.9-.8L4 21l1.3-4A8.4 8.4 0 1 1 21 11.6Z"/></svg>
        <span class="rbadge" id="railBadge" hidden></span>
      </button>
      <button class="rbtn" data-page="friends" title="好友" aria-label="好友">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.6 19.2c0-3 2.4-5 5.4-5s5.4 2 5.4 5"/><circle cx="16.8" cy="9.2" r="2.5"/><path d="M15.9 14.4c2.5.3 4.3 2.2 4.3 4.6"/></svg>
      </button>
      <button class="rbtn" data-page="play" title="互动" aria-label="互动">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 3.6 12 8.3l4.7 1.5-4.7 1.5-1.5 4.7-1.5-4.7L4.3 9.8 9 8.3l1.5-4.7Z"/><path d="M17.8 14.2l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7.7-2.1Z"/></svg>
      </button>
      <button class="rbtn rset" data-page="set" title="设置" aria-label="设置">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.1 14.6a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5v.2a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1h.2a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/></svg>
      </button>
    </nav>

    <aside class="side">
      <div class="side-scroll">
        <!-- 我的留言放最上面：先回答「我现在什么状态」，再回答「我认识谁」。
             左边图标栏顶部的头像和它同一行，读起来就是一张名片。 -->
        <div class="my-note" id="myNote" role="button" tabindex="0" title="点一下：换头像、改昵称、立块牌子">
          <span class="mn-ico">🪧</span>
          <span class="mn-body">
            <span class="mn-label">我的留言</span>
            <span class="mn-text empty" id="myNoteText">还没立牌子</span>
          </span>
          <span class="mn-edit">编辑</span>
        </div>

        <!-- 好友在上 -->
        <div class="side-hd">好友 <b>2</b></div>
        <div class="friends-mini" id="flist"></div>

        <!-- 群聊在好友下面 -->
        <div class="side-hd">群聊 <b>3</b><button class="gnew" id="gNew" title="新建群聊">＋</button></div>
        <div class="glist" id="glist"></div>

        <!-- 只有双击加入后才显示成员身份 -->
        <div class="side-hd" id="memberHd">群成员 <b>5</b></div>
        <div class="members" id="gmembers"></div>
      </div>
      <div class="side-ft">
        <button class="btn primary wide" id="btnInvite">邀请朋友</button>
        <button class="btn ghost wide" id="btnLeave">退出群聊</button>
      </div>
    </aside>

    <section class="pane">
      <div class="body" id="chatView">
        <div class="ghead">
          <div class="gh-body">
            <b id="gTitle">群一</b>
            <small id="gSub">已加入 · 5 人在线</small>
          </div>
          <button class="btn primary gh-join" id="gJoin" hidden>加入群聊</button>
          <button class="icon" id="gMore" title="聊天信息">⋯</button>
        </div>

        <div class="logwrap">
          <div class="log" id="gLog" aria-label="群聊记录"></div>
        </div>

        <div class="composer">
          <div class="join-hint" id="joinHint">双击左侧群聊加入，加入后才能发言</div>
          <div class="inputrow" id="gInput">
            <button class="photo" title="按住说话">🎤</button>
            <button class="photo" title="发送照片">🖼</button>
            <textarea id="gText" rows="1" placeholder="在群里说点什么…" title="回车发送，Shift+回车换行"></textarea>
            <button class="photo" title="表情">😊</button>
            <button class="btn primary" id="gSend" style="height:34px">发送</button>
          </div>
        </div>
      </div>

      <!-- 私聊：点好友直接进来（和真实面板的 openDm 一致），
           资料卡从头像或右上角 ⋯ 再进 -->
      <div class="body" id="dmView" hidden>
        <div class="ghead dm-head">
          <button class="dm-who" id="dmWho" type="button" title="查看资料">
            <span id="dmAvaBox"></span>
            <span class="dm-who-txt"><b id="dmName">阿满</b><small id="dmSub">在线</small></span>
          </button>
        </div>
        <div class="logwrap">
          <div class="log" id="dmLog" aria-label="私聊记录"></div>
        </div>
        <div class="composer">
          <div class="inputrow">
            <button class="photo" title="发送照片">🖼</button>
            <textarea id="dmText" rows="1" placeholder="发消息…" title="回车发送，Shift+回车换行"></textarea>
            <button class="btn primary" id="dmSend" style="height:34px">发送</button>
          </div>
        </div>
      </div>

      <!-- 好友 / 互动 / 设置：本轮的导航位置改了，页面内容沿用现有面板 -->
      <div class="body" id="phView" hidden>
        <div class="ph">
          <span class="ph-ic" id="phIc">👥</span>
          <b id="phTitle">好友</b>
          <p id="phText">这一页沿用现有面板，本轮只重排了聊天页。</p>
        </div>
      </div>
    </section>
  </div>

  <!-- 群信息：微信式抽屉 -->
  <div class="drawer-mask" id="mask" hidden></div>
  <aside class="drawer" id="drawer" hidden>
    <header class="dhd">
      <button class="icon" id="dBack" title="返回">‹</button>
      <b>聊天信息</b>
    </header>
    <div class="dbody">
      <div class="dgroup">
        <span class="davatar" id="dIcon"><i></i><i></i><i></i><i></i></span>
        <div>
          <b id="dName">群一</b>
          <small id="dMeta">5 位成员 · 你已加入</small>
        </div>
      </div>

      <div class="dmembers" id="dMembers"></div>

      <div class="dsec">
        <div class="drow" id="dNameRow"><span class="dl">群聊名称</span><span class="dv" id="dNameV">群一</span><span class="chev">›</span></div>
        <div class="drow"><span class="dl">群邀请码</span><span class="dv dcode" id="dCode">QC2.xxxx</span><button class="dcopy" id="dCopy">复制</button></div>
        <div class="drow"><span class="dl">消息免打扰</span><button class="sw" id="dMute" role="switch" aria-checked="false"></button></div>
        <div class="drow"><span class="dl">保存聊天记录</span><button class="sw" id="dPersist" role="switch" aria-checked="false"></button></div>
        <div class="drow" id="dNickRow"><span class="dl">我在本群的昵称</span><span class="dv" id="dNick">阿寻</span><span class="chev">›</span></div>
        <div class="drow" id="dBgRow"><span class="dl">聊天背景</span><span class="dv" id="dBg">默认</span><span class="chev">›</span></div>
        <div class="drow" id="dSkinRow"><span class="dl">气泡样式</span><span class="dv" id="dSkin">默认</span><span class="chev">›</span></div>
      </div>

      <p class="dnote" id="dNote">背景、气泡、昵称只影响这一个群；免打扰后新消息只在群列表留一个灰点，不再让桌宠冒泡。</p>

      <button class="danger" id="dClear">清空聊天记录</button>
      <button class="danger" id="dLeave">退出群聊</button>
      <button class="djoin" id="dJoin" hidden>加入群聊</button>
    </div>
  </aside>

  <!-- 我的名片：头像、昵称、留言都在这里改。放同一个抽屉组件，切换成本低。 -->
  <aside class="drawer" id="meDrawer" hidden>
    <header class="dhd">
      <button class="icon" id="mBack" title="返回">‹</button>
      <b>我的名片</b>
    </header>
    <div class="dbody">
      <div class="meprofile">
        <span class="meAvaWrap">
          <span id="meBigBox"></span>
          <button class="cam" id="meCam" title="换头像"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h2.4l1.4-1.8h4.4L13.6 8H16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z"/><circle cx="10" cy="13.4" r="2.6"/></svg></button>
        </span>
        <b id="meNick">阿寻</b>
        <small id="meSub">还没立牌子</small>
      </div>

      <div class="dsec">
        <div class="dsec-hd">头像</div>
        <div class="avgrid" id="avGrid"></div>
        <button class="dcopy upbtn" id="meUpload">从照片选择…</button>
        <p class="dnote">头像是圆的。没设置的人显示昵称首字；照片只发给同房间的人，不上传服务器。</p>
      </div>

      <div class="dsec">
        <div class="drow" id="meNickRow"><span class="dl">昵称</span><span class="dv" id="meNickV">阿寻</span><span class="chev">›</span></div>
        <div class="drow" id="meBioRow"><span class="dl">个性签名</span><span class="dv" id="meBioV">还没写签名</span><span class="chev">›</span></div>
        <div class="drow" id="meNoteRow"><span class="dl">我的留言</span><span class="dv" id="meNoteV">还没立牌子</span><span class="chev">›</span></div>
        <div class="drow" id="meTagsRow"><span class="dl">我的标签</span><span class="dv" id="meTagsV">还没贴标签</span><span class="chev">›</span></div>
      </div>
      <input type="file" id="meFile" accept="image/png,image/jpeg,image/webp" hidden>
    </div>
  </aside>

  <!-- 个人资料卡：点头像、点成员行、点群资料里的头像都打开它 -->
  <div class="pf-mask" id="pfMask" hidden></div>
  <aside class="pf" id="pf" hidden aria-label="个人资料">
    <div class="pf-top">
      <button class="icon" id="pfMore" title="更多">⋯</button>
      <button class="icon" id="pfClose" title="关闭">×</button>
    </div>
    <div class="pf-ava" id="pfAva"></div>
    <div class="pf-name" id="pfName">小星</div>
    <div class="pf-sub" id="pfSub">群主 · 在线</div>
    <div class="pf-bio" id="pfBio"></div>
    <div class="pf-tags" id="pfTags"></div>
    <div class="pf-same" id="pfSame" hidden></div>
    <div class="pf-meta" id="pfMeta"></div>
    <div class="pf-actions">
      <button class="pf-btn ghost" id="pfPat">互动</button>
      <button class="pf-btn primary" id="pfMain">发消息</button>
    </div>
    <div class="pf-menu" id="pfMenu" hidden>
      <button type="button" data-pm="alias">设置朋友备注</button>
      <button type="button" data-pm="reco">推荐给朋友</button>
      <button type="button" data-pm="pin">置顶好友</button>
      <div class="pm-sep"></div>
      <button type="button" data-pm="del" class="pm-del">删除好友</button>
    </div>
  </aside>

  <!-- 备注 / 推荐 / 标签 / 删除确认共用的小弹层 -->
  <div class="sheet-mask" id="sheetMask" hidden></div>
  <div class="sheet" id="sheet" hidden>
    <div class="sheet-hd">
      <b id="sheetTitle">设置朋友备注</b>
      <small id="sheetSub"></small>
    </div>
    <div class="sheet-body" id="sheetBody"></div>
    <div class="sheet-ft" id="sheetFt"></div>
  </div>

  <div class="mini-toast" id="toast" hidden></div>
</div>

<script src="./theme.js"></script>
<script>
(function () {
  /* 头像预设：用 emoji 当「内置头像」，不依赖任何图片文件；
     真实用户可以从照片里选一张，走同一条圆形容器。 */
  var PRESETS = [
    { id: 'cat', ch: '🐱', bg: '#f7ddc6' },
    { id: 'fox', ch: '🦊', bg: '#f9d3bd' },
    { id: 'bear', ch: '🐻', bg: '#e6d4bf' },
    { id: 'rabbit', ch: '🐰', bg: '#f4dee2' },
    { id: 'panda', ch: '🐼', bg: '#e3e7e1' },
    { id: 'penguin', ch: '🐧', bg: '#dbe4ee' },
    { id: 'frog', ch: '🐸', bg: '#daead4' },
    { id: 'owl', ch: '🦉', bg: '#eadfd0' },
    { id: 'chick', ch: '🐤', bg: '#f8eac2' },
    { id: 'whale', ch: '🐳', bg: '#d9e8f2' },
    { id: 'leaf', ch: '🍀', bg: '#dfeedd' },
    { id: 'moon', ch: '🌙', bg: '#e6e1f0' }
  ];
  /* 每个人的头像挂在名字上：换昵称不换脸，和真实实现里按指纹缓存一致 */
  var AVATARS = {
    '阿寻': 'cat', '小星': 'fox', '阿满': 'bear',
    '豆豆': 'rabbit', '老陈': '', 'Zacky': 'penguin'
  };
  var ME = { n: '阿寻', av: 'cat', note: '', bio: '拍星星的人，偶尔写代码。', tags: ['天文摄影', '夜猫子', '咖啡续命'] };

  /* 别人的签名和标签：真实现里随 hello / appearance 广播，这里先写死。
     标签库照 QQ 的做法：分类预设 + 自定义，最多 5 个。 */
  var PROFILES = {
    '小星': { bio: '今晚的星星很好，谁来看？', tags: ['天文摄影', '夜猫子', '手冲咖啡'] },
    '阿满': { bio: '代码写完了就去跑步，跑完再写。', tags: ['跑步', '代码', '早睡失败'] },
    '豆豆': { bio: '作业写完之前不聊天（真的）', tags: ['学生党', '猫奴'] },
    '老陈': { bio: '拍日落，顺便钓鱼。', tags: ['摄影', '钓鱼', '慢热'] },
    'Zacky': { bio: '十点以后才上线。', tags: ['夜猫子', '游戏'] }
  };
  var TAGS = ['天文摄影', '夜猫子', '咖啡续命', '手冲咖啡', '摄影', '跑步', '代码', '游戏',
    '猫奴', '学生党', '社恐', '话痨', '慢热', '电影', '露营', '钓鱼', '音乐', '早睡失败'];

  var GROUPS = [
    {
      name: '群一', hue: 18, invite: 'QC2.K7M2QX9P.a8F3d.9Zx4Qw', owner: '小星',
      unread: 0, muted: false, myNick: '阿寻', bg: 'none', bubble: 'plain',
      members: [
        { n: '阿寻', me: 1, sub: '在线' },
        { n: '小星', owner: 1, sub: '在写代码' },
        { n: '阿满', sub: '正在哔哩哔哩' },
        { n: '豆豆', sub: '在线' },
        { n: '老陈', sub: '暂时没响应', away: 1 }
      ],
      chat: [
        { who: '小星', at: '19:02', t: '今晚七点老地方？' },
        { who: '阿满', at: '19:03', t: '可以，我把这道题写完就来' },
        { who: '阿寻', me: 1, at: '19:05', t: '我带咖啡' },
        { who: '豆豆', at: '19:06', t: '那我把投影仪也带上' },
        { who: '小星', at: '19:08', t: '好，谁先到谁占靠窗那桌' }
      ]
    },
    {
      name: '群二', hue: 205, invite: 'QC2.R4T8YU2E.p3Lx9.5Kd1Nv', owner: '豆豆',
      unread: 8, muted: true, myNick: '阿寻', bg: 'none', bubble: 'plain',
      members: [
        { n: '豆豆', owner: 1, sub: '在线' },
        { n: '阿满', sub: '正在看视频' },
        { n: '老陈', sub: '在线' },
        { n: '小星', sub: '在线' }
      ],
      chat: [
        { who: '豆豆', at: '昨天', t: '周末去拍日落吗？' },
        { who: '老陈', at: '昨天', t: '我带三脚架' },
        { who: '阿满', at: '昨天', t: '看天气，可能有云' }
      ]
    },
    {
      name: '群三', hue: 285, invite: 'QC2.M2N6VB4C.t7Qw3.8Hp5Js', owner: '老陈',
      unread: 12, muted: false, myNick: '阿寻', bg: 'none', bubble: 'plain',
      members: [
        { n: '老陈', owner: 1, sub: '在线' },
        { n: '阿满', sub: '在线' },
        { n: 'Zacky', sub: '离线' }
      ],
      chat: [
        { who: '老陈', at: '周一', t: '开黑缺一个，来不来' },
        { who: 'Zacky', at: '周一', t: '我十点后才能上' }
      ]
    }
  ];

  var view = 0;        // 正在看哪个群
  var joined = 0;      // 真正连着的群（-1 = 都没连）
  var BGS = [
    { id: 'none', label: '默认' },
    { id: 'dusk', label: '黄昏' },
    { id: 'mint', label: '薄荷' },
    { id: 'sakura', label: '樱粉' }
  ];
  var SKINS = [
    { id: 'plain', label: '默认' },
    { id: 'cat', label: '猫爪' },
    { id: 'cloud', label: '云朵' },
    { id: 'pixel', label: '像素' }
  ];
  var FRIENDS = [
    { n: '阿满', av: 'bear', on: 1, sub: '在线 · 可以私聊', alias: '满哥', pin: 1,
      chat: [
        { who: '阿满', at: '21:40', t: '明天还去拍星星吗？' },
        { me: 1, at: '21:41', t: '去，月亮十一点才落' },
        { who: '阿满', at: '21:42', t: '那我把赤道仪带上' }
      ] },
    { n: 'Zacky', av: 'penguin', on: 0, sub: '离线 · 12 分钟前在线', alias: '', pin: 0,
      chat: [{ who: 'Zacky', at: '周一', t: '十点以后才上线，别等我' }] }
  ];
  function friendOf(name) {
    for (var i = 0; i < FRIENDS.length; i++) if (FRIENDS[i].n === name) return FRIENDS[i];
    return null;
  }
  function isFriend(name) { return !!friendOf(name); }
  /* 显示名：备注优先，没备注就用对方昵称。成员列表、聊天、名片都走这里。 */
  function displayName(name) {
    var f = friendOf(name);
    return (f && f.alias) || name;
  }

  var IC_BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
  var IC_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };
  var toastTimer = 0;
  function toast(text, cls) {
    var el = $('toast');
    el.textContent = text;
    el.className = 'mini-toast' + (cls ? ' ' + cls : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2200);
  }
  function hue(name) {
    var h = 2166136261;
    for (var i = 0; i < name.length; i++) {
      h ^= name.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 13;
    h = Math.imul(h, 2246822507);
    h ^= h >>> 16;
    return Math.round(((h >>> 0) * 137.508) % 360);
  }
  function first(s) {
    try {
      return Array.from(new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(String(s)))[0].segment;
    } catch (e) { return String(s || '')[0] || ''; }
  }

  /* 头像只有三种：预设、上传的照片、昵称首字兜底。
     三种都是同一个 .ava 圆形容器，换来源不改布局。 */
  function avaHtml(name, av, cls) {
    var p = null;
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === av) p = PRESETS[i];
    if (av && String(av).indexOf('data:image/') === 0) {
      return '<span class="ava ' + (cls || '') + '"><img src="' + av + '" alt=""></span>';
    }
    if (p) {
      return '<span class="ava ' + (cls || '') + '" style="--av-bg:' + p.bg + '">' + p.ch + '</span>';
    }
    return '<span class="ava ' + (cls || '') + ' init" style="--av-h:' + hue(name) + '">' +
      esc(first(name)) + '</span>';
  }
  function memberAv(name) {
    var v = AVATARS[name];
    return v == null ? '' : v;
  }

  /* 就地改一行：群名、群昵称、我的昵称、我的留言都用它 */
  function inlineEdit(cell, old, allowEmpty, done, max) {
    var input = document.createElement('input');
    input.className = 'dinput';
    input.maxLength = max || 24;
    input.value = old;
    cell.textContent = '';
    cell.appendChild(input);
    input.focus();
    input.select();
    var finished = false;
    function commit() {
      if (finished) return;
      finished = true;
      var v = input.value.trim();
      done(v || (allowEmpty ? '' : old));
    }
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') { input.value = old; input.blur(); }
    });
  }

  /* ---------------- 侧栏群列表 ---------------- */
  function renderGroups() {
    var html = '';
    GROUPS.forEach(function (g, i) {
      var isJoined = i === joined;
      var sub = g.members.length + ' 人在线' + (g.muted ? ' · 免打扰' : '');
      var right = '';
      if (g.unread > 0) {
        right += g.muted
          ? '<span class="gdot" title="免打扰：只留一个灰点"></span>'
          : '<span class="gbadge">' + (g.unread > 99 ? '99+' : g.unread) + '</span>';
      }
      html += '<div class="gitem' + (i === view && PAGE === 'chat' && !DM ? ' on' : '') + '" data-g="' + i + '" tabindex="0"' +
        ' title="单击查看 · 双击加入">' +
        '<span class="gicon" style="--gh:' + g.hue + '"><i></i><i></i><i></i><i></i>' +
        (isJoined ? '<b class="gdot-on" title="已加入"></b>' : '') + '</span>' +
        '<span class="gbody"><b>' + esc(g.name) + '</b>' +
        '<small>' + esc(sub) + '</small></span>' +
        right + '</div>';
    });
    $('glist').innerHTML = html;

    /* 图标栏上的总未读：当前正在看的群已经清零，这里只算别的群 */
    var unread = 0;
    GROUPS.forEach(function (g, i) { if (i !== view && g.unread > 0) unread += g.unread; });
    var rb = $('railBadge');
    rb.hidden = !unread;
    rb.textContent = unread > 99 ? '99+' : String(unread);
  }

  /* ---------------- 好友 ---------------- */
  function renderFriends() {
    var rows = FRIENDS.slice().sort(function (a, b) {
      if (!!a.pin !== !!b.pin) return a.pin ? -1 : 1;
      return 0;
    });
    $('flist').innerHTML = rows.map(function (f) {
      var disp = f.alias || f.n;
      return '<div class="fmini' + (DM === f.n ? ' on' : '') + '" data-online="' + (f.on ? 1 : 0) + '" tabindex="0" data-name="' + esc(f.n) + '" title="' +
        esc('点一下私聊 · ' + disp + ' · ' + f.sub) + '">' +
        '<span class="avawrap">' + avaHtml(f.n, f.av, 'sm') +
        '<span class="dot ' + (f.on ? 'on' : '') + '"></span></span>' +
        '<span class="fbody"><b>' + esc(disp) + '</b><small>' + esc(f.sub) + '</small></span>' +
        (f.pin ? '<span class="fpin">置顶</span>' : '') + '</div>';
    }).join('');
  }

  /* ---------------- 聊天头 ---------------- */
  function renderHeader() {
    var g = GROUPS[view];
    var isJoined = view === joined;
    $('gTitle').textContent = g.name;
    $('gSub').textContent = (isJoined ? '已加入 · ' : '未加入 · ') +
      g.members.length + ' 人在线' + (isJoined ? ' · 你是「' + (g.myNick || '阿寻') + '」' : '');
    $('gJoin').hidden = isJoined;
    $('btnInvite').disabled = !isJoined;
    $('btnLeave').disabled = !isJoined;
    $('gInput').hidden = !isJoined;
    $('joinHint').hidden = isJoined;
    $('joinHint').textContent = '双击左侧「' + g.name + '」加入群聊，加入后才能发言';
  }

  /* ---------------- 聊天记录 ---------------- */
  function renderChat() {
    var g = GROUPS[view];
    var html = '';
    if (view !== joined) {
      html += '<div class="msg sys"><div class="bubble">你还没加入这个群，下面是本机保存的记录</div></div>';
    }
    g.chat.forEach(function (m) {
      /* 备注只改「你看到的名字」，不改消息里的原文 */
      var real = m.me ? ME.n : m.who;
      var who = m.me ? ME.n : displayName(m.who);
      var av = m.me ? ME.av : memberAv(m.who);
      if (m.me) {
        html += '<div class="msg self">' +
          '<div class="mcol">' +
          '<div class="who"><span class="at">' + esc(m.at) + '</span></div>' +
          '<div class="bubble">' + esc(m.t) + '</div></div>' +
          '<span class="cava">' + avaHtml(who, av, 'sm') + '</span></div>';
      } else {
        html += '<div class="msg">' +
          '<span class="cava" data-name="' + esc(m.who) + '" title="' + esc(real) + '">' +
          avaHtml(who, av, 'sm') + '</span>' +
          '<div class="mcol">' +
          '<div class="who" title="' + esc(real) + '">' + esc(who) + '<span class="at">' + esc(m.at) + '</span></div>' +
          '<div class="bubble">' + esc(m.t) + '</div></div></div>';
      }
    });
    if (!g.chat.length) {
      html += '<div class="msg sys"><div class="bubble">还没有聊天记录</div></div>';
    }
    var log = $('gLog');
    log.innerHTML = html;
    log.scrollTop = log.scrollHeight;
  }

  /* ---------------- 成员 ---------------- */
  function renderMembers() {
    var g = GROUPS[view];
    var isJoined = view === joined;
    $('memberHd').innerHTML = '群成员 <b>' + g.members.length + '</b>';
    if (!isJoined) {
      $('gmembers').innerHTML = '<div class="m-empty">双击加入 ' + esc(g.name) + ' 后可见成员</div>';
      return;
    }
    $('gmembers').innerHTML = g.members.map(function (m) {
      var name = m.me ? ME.n : m.n;
      var disp = displayName(name);
      var av = m.me ? ME.av : memberAv(m.n);
      var friend = isFriend(name);
      /* 叮一下人人都有；「＋」只给还不是好友的人。 */
      var acts = m.me ? '' : '<span class="macts">' +
        '<button class="mact" type="button" data-ding="' + esc(name) + '" title="叮一下" aria-label="叮一下">' + IC_BELL + '</button>' +
        (!friend && !PEND[name] ? '<button class="mact add" type="button" data-add="' + esc(name) + '" title="加为好友" aria-label="加为好友">' + IC_PLUS + '</button>' : '') +
        '</span>';
      return '<div class="mrow" data-name="' + esc(name) + '" tabindex="0" title="' +
        esc(disp + ' · ' + m.sub + '（点一下看资料）') + '">' +
        '<span class="avawrap">' + avaHtml(name, av, 'sm') +
        '<span class="dot ' + (m.away ? 'away' : 'on') + '"></span></span>' +
        '<div class="mbody"><div class="mname">' +
        '<span class="mnick' + (m.me ? ' me' : '') + '">' + esc(disp) + '</span>' +
        (m.me ? '<span class="mrole me">你</span>' : '') +
        (m.owner ? '<span class="mrole">群主</span>' : '') +
        '</div><div class="msub">' + esc(m.sub) + '</div></div>' + acts + '</div>';
    }).join('');
  }

  /* ---------------- 群信息抽屉 ---------------- */
  function renderDrawer() {
    var g = GROUPS[view];
    var isJoined = view === joined;
    $('dIcon').style.setProperty('--gh', g.hue);
    $('dName').textContent = g.name;
    $('dNameV').textContent = g.name;
    $('dMeta').textContent = g.members.length + ' 位成员 · ' + (isJoined ? '你已加入' : '未加入');
    $('dCode').textContent = g.invite;
    $('dMute').className = 'sw' + (g.muted ? ' on' : '');
    $('dMute').setAttribute('aria-checked', g.muted ? 'true' : 'false');
    $('dPersist').className = 'sw' + (g.persist ? ' on' : '');
    $('dPersist').setAttribute('aria-checked', g.persist ? 'true' : 'false');
    $('dNick').textContent = g.myNick || '阿寻';
    $('dNickRow').hidden = !isJoined;
    $('dLeave').hidden = !isJoined;
    $('dClear').hidden = !isJoined;
    $('dJoin').hidden = isJoined;
    $('dBg').textContent = (BGS.filter(function (x) { return x.id === (g.bg || 'none'); })[0] || BGS[0]).label;
    $('dSkin').textContent = (SKINS.filter(function (x) { return x.id === (g.bubble || 'plain'); })[0] || SKINS[0]).label;
    $('dMembers').innerHTML = g.members.map(function (m) {
      var name = m.me ? ME.n : m.n;
      var av = m.me ? ME.av : memberAv(m.n);
      return '<div class="dm" data-name="' + esc(name) + '" title="' + esc(name) + '">' +
        avaHtml(name, av, 'md') + '<small>' + esc(name) + '</small></div>';
    }).join('') + (isJoined ? '<div class="dm"><span class="dplus">＋</span><small>邀请</small></div>' : '');
  }

  function applyLook() {
    var g = GROUPS[view];
    if (g.bg && g.bg !== 'none') {
      document.body.dataset.chatbg = g.bg;
      document.body.dataset.chatbgOn = '1';
      document.body.style.setProperty('--chat-bg-on', '1');
    } else {
      document.body.dataset.chatbg = '';
      document.body.dataset.chatbgOn = '';
      document.body.style.setProperty('--chat-bg-on', '0');
    }
    document.body.dataset.bubble = g.bubble || 'plain';
  }

  /* ---------------- 我的名片 ---------------- */
  function renderNote() {
    var t = $('myNoteText');
    var full = ME.note || '还没立牌子';
    t.textContent = full;
    t.className = 'mn-text' + (ME.note ? '' : ' empty');
    $('myNote').title = ME.note ? '我的留言：' + ME.note : '点一下：换头像、改昵称、立块牌子';
  }
  function renderMe() {
    $('meAvaBox').innerHTML = avaHtml(ME.n, ME.av, '');
    $('meBigBox').innerHTML = avaHtml(ME.n, ME.av, 'lg');
    $('meNick').textContent = ME.n;
    $('meSub').textContent = ME.bio || '还没写签名';
    $('meNickV').textContent = ME.n;
    $('meBioV').textContent = ME.bio || '还没写签名';
    $('meNoteV').textContent = ME.note || '还没立牌子';
    $('meTagsV').textContent = ME.tags.length ? ME.tags.map(function (t) { return '#' + t; }).join(' ') : '还没贴标签';
    $('avGrid').innerHTML = PRESETS.map(function (p) {
      return '<button class="avopt' + (ME.av === p.id ? ' on' : '') + '" data-av="' + p.id +
        '" style="--av-bg:' + p.bg + '" title="' + p.id + '">' + p.ch + '</button>';
    }).join('');
    renderNote();
  }

  /* ---------------- 导航：聊天 / 好友 / 互动 / 设置 ---------------- */
  var PAGE = 'chat';
  var PAGE_META = {
    friends: { ic: '👥', t: '好友', d: '这一页沿用现有面板（加好友、待处理申请、备注），本轮只重排了聊天页。' },
    play: { ic: '✨', t: '互动', d: '这一页沿用现有面板（叮一下、摸摸头、恶作剧），本轮只重排了聊天页。' },
    set: { ic: '⚙', t: '设置', d: '这一页沿用现有面板（昵称、人数上限、开机自启），本轮只重排了聊天页。' }
  };
  function setPage(page) {
    PAGE = page;
    var chat = page === 'chat';
    syncViews();
    $('phView').hidden = chat;
    Array.prototype.forEach.call(document.querySelectorAll('.rbtn'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-page') === page);
    });
    if (!chat) {
      var m = PAGE_META[page];
      $('phIc').textContent = m.ic;
      $('phTitle').textContent = m.t;
      $('phText').textContent = m.d;
    }
    renderGroups();
    renderFriends();
  }

  function renderAll() {
    syncViews();
    renderGroups();
    renderFriends();
    renderHeader();
    renderChat();
    renderMembers();
    renderDrawer();
    renderMe();
    if (DM) renderDm();
    applyLook();
  }

  /* ---------------- 私聊 ---------------- */
  var DM = '';

  /* 三块内容区（群聊 / 私聊 / 其它页）只能亮一块；
     成员列表和底部两个按钮只在「群聊」时出现。 */
  function syncViews() {
    var chat = PAGE === 'chat';
    var dm = chat && !!DM;
    $('chatView').hidden = !chat || dm;
    $('dmView').hidden = !dm;
    $('memberHd').hidden = !chat || dm;
    $('gmembers').hidden = !chat || dm;
    document.querySelector('.side-ft').hidden = !chat || dm;
  }

  function openDm(name) {
    if (!friendOf(name)) return;
    DM = name;
    setPage('chat');
    renderDm();
  }
  function closeDm() {
    if (!DM) return;
    DM = '';
    setPage('chat');
  }

  function renderDm() {
    if (!DM) return;
    var f = friendOf(DM);
    if (!f) { closeDm(); return; }
    var disp = f.alias || f.n;
    $('dmAvaBox').innerHTML = avaHtml(f.n, f.av, 'sm');
    $('dmName').textContent = disp;
    $('dmSub').textContent = f.sub;

    var list = f.chat || [];
    var html = '';
    list.forEach(function (m) {
      var who = m.me ? ME.n : disp;
      var av = m.me ? ME.av : f.av;
      if (m.me) {
        html += '<div class="msg self"><div class="mcol">' +
          '<div class="who"><span class="at">' + esc(m.at) + '</span></div>' +
          '<div class="bubble">' + esc(m.t) + '</div></div>' +
          '<span class="cava">' + avaHtml(who, av, 'sm') + '</span></div>';
      } else {
        html += '<div class="msg"><span class="cava" data-name="' + esc(f.n) + '">' +
          avaHtml(who, av, 'sm') + '</span>' +
          '<div class="mcol"><div class="who">' + esc(who) +
          '<span class="at">' + esc(m.at) + '</span></div>' +
          '<div class="bubble">' + esc(m.t) + '</div></div></div>';
      }
    });
    if (!list.length) {
      html = '<div class="msg sys"><div class="bubble">还没有聊过，打个招呼吧</div></div>';
    }
    var log = $('dmLog');
    log.innerHTML = html;
    log.scrollTop = log.scrollHeight;
  }

  /* ---------------- 个人资料卡 ---------------- */
  var PROFILE = '';
  var PEND = {};                 // 已经发出好友申请的人：等对方同意

  function tagChips(tags, emptyText) {
    if (!tags || !tags.length) return '<span class="pf-tag empty">' + esc(emptyText || '还没贴标签') + '</span>';
    return tags.map(function (t) { return '<span class="pf-tag">#' + esc(t) + '</span>'; }).join('');
  }

  /* 头像、成员行、群资料里的头像、聊天头像都走这里。
     点自己直接开「我的名片」，别做成只能看的资料卡。 */
  function openProfile(name) {
    if (!name) return;
    if (name === ME.n) { openMe(); return; }
    PROFILE = name;
    $('pfMenu').hidden = true;
    $('pfMask').hidden = false;
    $('pf').hidden = false;
    renderProfile();
  }
  function closeProfile() {
    $('pf').hidden = true;
    $('pfMask').hidden = true;
    $('pfMenu').hidden = true;
    PROFILE = '';
  }

  function renderProfile() {
    var name = PROFILE;
    if (!name) return;
    var f = friendOf(name);
    var p = PROFILES[name] || { bio: '', tags: [] };
    var m = null;
    for (var i = 0; i < GROUPS[view].members.length; i++) {
      if (GROUPS[view].members[i].n === name) m = GROUPS[view].members[i];
    }
    var alias = f ? (f.alias || '') : '';

    $('pfAva').innerHTML = avaHtml(name, (f && f.av) || memberAv(name), 'lg');
    $('pfName').textContent = alias || name;
    var bits = [];
    if (m && m.owner) bits.push('群主');
    if (m) bits.push(m.away ? '暂时没响应' : '在线');
    else bits.push(f && f.on ? '在线' : '离线');
    if (alias) bits.push('昵称：' + name);
    $('pfSub').textContent = bits.join(' · ');

    $('pfBio').textContent = p.bio || '这个人很懒，还没写签名';
    $('pfBio').className = 'pf-bio' + (p.bio ? '' : ' empty');
    $('pfTags').innerHTML = tagChips(p.tags, '还没贴标签');

    /* 共同标签：陌生人破冰最省事的一步。
       只显示前两个，多了会喧宾夺主。 */
    var same = (p.tags || []).filter(function (t) { return ME.tags.indexOf(t) >= 0; });
    var sameEl = $('pfSame');
    if (same.length) {
      sameEl.hidden = false;
      sameEl.textContent = '你们都喜欢 ' + same.slice(0, 2).map(function (t) { return '#' + t; }).join(' ');
    } else {
      sameEl.hidden = true;
    }

    $('pfMeta').textContent = f
      ? '好友' + (f.pin ? ' · 已置顶' : '') + ' · 在「' + GROUPS[view].name + '」认识'
      : '还不是好友 · 在「' + GROUPS[view].name + '」遇到';

    var main = $('pfMain');
    if (f) {
      main.textContent = '发消息';
      main.disabled = false;
      $('pfMore').hidden = false;
      var pin = $('pfMenu').querySelector('[data-pm="pin"]');
      if (pin) pin.textContent = f.pin ? '取消置顶' : '置顶好友';
    } else if (PEND[name]) {
      main.textContent = PEND[name] === 'queued' ? '已暂存 · 等他上线' : '等待对方同意';
      main.disabled = true;
      $('pfMore').hidden = true;
    } else {
      main.textContent = '添加好友';
      main.disabled = false;
      $('pfMore').hidden = true;
    }
  }

  /* ---------------- 小弹层：备注 / 推荐 / 标签 / 删除 ---------------- */
  var sheetOk = null;
  function openSheet(o) {
    $('sheetTitle').textContent = o.title || '';
    $('sheetSub').textContent = o.sub || '';
    $('sheetBody').innerHTML = o.body || '';
    $('sheetFt').innerHTML =
      '<button class="s-cancel" id="sheetCancel" type="button">取消</button>' +
      (o.ok ? '<button class="s-ok' + (o.danger ? ' danger' : '') + '" id="sheetOk" type="button">' + o.ok + '</button>' : '');
    sheetOk = o.onOk || null;
    $('sheetMask').hidden = false;
    $('sheet').hidden = false;
    if (o.onMount) o.onMount();
    var input = $('sheetBody').querySelector('input');
    if (input) { input.focus(); input.select(); }
  }
  function closeSheet() {
    $('sheetMask').hidden = true;
    $('sheet').hidden = true;
    sheetOk = null;
  }

  function openAlias() {
    var f = friendOf(PROFILE);
    if (!f) return;
    $('pfMenu').hidden = true;
    openSheet({
      title: '设置朋友备注',
      sub: '只改你这边看到的名字。留空就显示他自己的昵称「' + PROFILE + '」。',
      body: '<input class="sheet-input" id="aliasInput" maxlength="12" value="' +
        esc(f.alias || '') + '" placeholder="' + esc(PROFILE) + '">',
      ok: '保存',
      onOk: function () {
        var v = $('aliasInput').value.trim();
        f.alias = v;
        closeSheet();
        renderFriends();
        renderMembers();
        renderChat();
        renderProfile();
        toast(v ? '备注已改为「' + v + '」' : '已恢复显示对方昵称');
      }
    });
  }

  function togglePin() {
    var f = friendOf(PROFILE);
    if (!f) return;
    f.pin = !f.pin;
    $('pfMenu').hidden = true;
    renderFriends();
    renderProfile();
    toast(f.pin ? '已置顶「' + (f.alias || f.n) + '」' : '已取消置顶');
  }

  function askDelete() {
    if (!friendOf(PROFILE)) return;
    $('pfMenu').hidden = true;
    var name = PROFILE;
    openSheet({
      title: '删除好友',
      sub: '删除后不再互相同步在线状态和私聊；你们在同一个房间时还能再遇到。',
      body: '',
      ok: '删除',
      danger: true,
      onOk: function () {
        FRIENDS = FRIENDS.filter(function (x) { return x.n !== name; });
        if (DM === name) closeDm();
        closeSheet();
        renderFriends();
        renderMembers();
        renderChat();
        renderProfile();
        toast('已删除好友 ' + name);
      }
    });
  }

  function openReco() {
    var others = FRIENDS.filter(function (f) { return f.n !== PROFILE; });
    $('pfMenu').hidden = true;
    if (!others.length) { toast('还没有其他好友可以推荐', 'bad'); return; }
    openSheet({
      title: '推荐给朋友',
      sub: '把「' + displayName(PROFILE) + '」的名片发给他。对方收到后，等你们在同一个房间时就能加。',
      body: '<div class="recolist" id="recoList">' + others.map(function (f) {
        return '<button type="button" data-reco="' + esc(f.n) + '">' + avaHtml(f.n, f.av, 'xs') +
          '<span>' + esc(f.alias || f.n) + '</span></button>';
      }).join('') + '</div>',
      ok: '',
      onMount: function () {
        $('recoList').addEventListener('click', function (e) {
          var b = e.target.closest('[data-reco]');
          if (!b) return;
          var to = b.getAttribute('data-reco');
          closeSheet();
          toast('已把「' + displayName(PROFILE) + '」推荐给 ' + displayName(to), 'ok');
        });
      }
    });
  }

  function openTags() {
    var sel = ME.tags.slice();
    function pickerHtml() {
      return '<div class="tagpick" id="tagPick">' + TAGS.map(function (t) {
        return '<button type="button" class="tag' + (sel.indexOf(t) >= 0 ? ' on' : '') +
          '" data-tag="' + esc(t) + '">#' + esc(t) + '</button>';
      }).join('') + '</div>' +
        '<div class="tagrow"><input class="sheet-input" id="tagInput" maxlength="8" placeholder="自定义（≤8 字）">' +
        '<button type="button" class="dcopy" id="tagAdd">添加</button></div>';
    }
    openSheet({
      title: '我的标签',
      sub: '最多 5 个，会显示在名片上。点一下选中，再点取消。',
      body: pickerHtml(),
      ok: '保存',
      onMount: function () {
        $('tagPick').addEventListener('click', function (e) {
          var b = e.target.closest('[data-tag]');
          if (!b) return;
          var t = b.getAttribute('data-tag');
          var i = sel.indexOf(t);
          if (i >= 0) sel.splice(i, 1);
          else {
            if (sel.length >= 5) { toast('最多 5 个标签', 'bad'); return; }
            sel.push(t);
          }
          b.classList.toggle('on', sel.indexOf(t) >= 0);
        });
        $('tagAdd').addEventListener('click', function () {
          var inp = $('tagInput');
          var v = inp.value.trim().slice(0, 8);
          if (!v) return;
          if (sel.length >= 5) { toast('最多 5 个标签', 'bad'); return; }
          if (sel.indexOf(v) < 0) {
            sel.push(v);
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'tag on';
            b.setAttribute('data-tag', v);
            b.textContent = '#' + v;
            $('tagPick').appendChild(b);
          }
          inp.value = '';
        });
      },
      onOk: function () {
        ME.tags = sel.slice(0, 5);
        closeSheet();
        renderMe();
        toast('标签已更新');
      }
    });
  }

  function addFriend(name) {
    if (!name || isFriend(name) || PEND[name]) return;
    var m = null;
    for (var i = 0; i < GROUPS[view].members.length; i++) {
      if (GROUPS[view].members[i].n === name) m = GROUPS[view].members[i];
    }
    var queued = !!(m && m.away);
    PEND[name] = queued ? 'queued' : 'sent';
    /* 现在的实现里，好友申请走房间定向发送：必须同房且在线。
       离线的人只能把申请暂存，等下次同房再送 —— 文案不能假装已经送到。 */
    if (queued) toast('申请已暂存：等你们下次在同一个房间时送达', '');
    else toast('好友申请已提交，等 ' + displayName(name) + ' 同意', 'ok');
    renderMembers();
    if (PROFILE === name) renderProfile();
  }

  /* ---------------- 交互 ---------------- */
  function join(i) {
    var old = joined;
    joined = i;
    view = i;
    DM = '';
    GROUPS[i].unread = 0;
    renderAll();
    if (old >= 0 && old !== i) toast('已退出 ' + GROUPS[old].name + '，加入 ' + GROUPS[i].name, 'ok');
    else toast('已加入 ' + GROUPS[i].name, 'ok');
  }
  function leave() {
    /* 只对「正在看的这个群且已加入」生效；退出 = 从列表里删掉（微信的
       「删除并退出」）。真实现要先弹确认，mock 里只给结果。 */
    if (joined < 0 || view !== joined) return;
    var name = GROUPS[view].name;
    GROUPS.splice(view, 1);
    joined = -1;
    view = Math.max(0, Math.min(view, GROUPS.length - 1));
    closeDrawer();
    renderAll();
    toast('已退出并删除 ' + name);
  }

  $('glist').addEventListener('click', function (e) {
    var row = e.target.closest('.gitem');
    if (!row) return;
    var i = Number(row.dataset.g);
    if (i === view && !DM) return;
    view = i;
    DM = '';
    GROUPS[i].unread = 0;
    renderAll();
  });
  $('glist').addEventListener('dblclick', function (e) {
    var row = e.target.closest('.gitem');
    if (!row) return;
    join(Number(row.dataset.g));
  });
  $('gJoin').addEventListener('click', function () { join(view); });
  $('joinHint').addEventListener('click', function () { join(view); });
  $('btnLeave').addEventListener('click', leave);
  $('gMore').addEventListener('click', function () {
    $('meDrawer').hidden = true;
    $('drawer').hidden = false;
    $('mask').hidden = false;
    renderDrawer();
  });
  function closeDrawer() {
    $('drawer').hidden = true;
    $('meDrawer').hidden = true;
    $('mask').hidden = true;
  }
  function openMe() {
    $('drawer').hidden = true;
    $('meDrawer').hidden = false;
    $('mask').hidden = false;
    renderMe();
  }
  $('dBack').addEventListener('click', closeDrawer);
  $('mask').addEventListener('click', closeDrawer);

  $('dMute').addEventListener('click', function () {
    var g = GROUPS[view];
    g.muted = !g.muted;
    renderGroups();
    renderHeader();
    renderDrawer();
    toast(g.muted ? '已开启免打扰：新消息只在群列表留灰点' : '已关闭免打扰：新消息会提醒', g.muted ? '' : 'ok');
  });
  $('dPersist').addEventListener('click', function () {
    var g = GROUPS[view];
    g.persist = !g.persist;
    renderDrawer();
    toast(g.persist
      ? '已开启：这个群的记录会加密存到本机（最多 200 条）'
      : '已关闭：不再写盘，已有记录保留；要删点「清空聊天记录」', g.persist ? 'ok' : '');
  });

  $('dCopy').addEventListener('click', function () {
    var code = GROUPS[view].invite;
    function ok() { toast('邀请码已复制', 'ok'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(ok, function () { toast('复制失败，请手动选中', 'bad'); });
    } else {
      try {
        var ta = document.createElement('textarea');
        ta.value = code;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        ok();
      } catch (e) { toast('复制失败，请手动选中', 'bad'); }
    }
  });
  $('dBgRow').addEventListener('click', function () {
    var g = GROUPS[view];
    var i = BGS.map(function (x) { return x.id; }).indexOf(g.bg || 'none');
    g.bg = BGS[(i + 1) % BGS.length].id;
    applyLook();
    renderDrawer();
    toast('聊天背景：' + $('dBg').textContent);
  });
  $('dSkinRow').addEventListener('click', function () {
    var g = GROUPS[view];
    var i = SKINS.map(function (x) { return x.id; }).indexOf(g.bubble || 'plain');
    g.bubble = SKINS[(i + 1) % SKINS.length].id;
    applyLook();
    renderDrawer();
    toast('气泡样式：' + $('dSkin').textContent);
  });
  $('dNameRow').addEventListener('click', function () {
    var g = GROUPS[view];
    var cell = $('dNameV');
    var old = g.name;
    var input = document.createElement('input');
    input.className = 'dinput';
    input.maxLength = 24;
    input.value = old;
    cell.textContent = '';
    cell.appendChild(input);
    input.focus();
    input.select();
    var done = function () {
      g.name = input.value.trim() || old;
      renderAll();
    };
    input.addEventListener('blur', done);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') { input.value = old; input.blur(); }
    });
  });

  $('dNickRow').addEventListener('click', function () {
    if (view !== joined) return;
    var g = GROUPS[view];
    var cell = $('dNick');
    var old = g.myNick || '阿寻';
    var input = document.createElement('input');
    input.className = 'dinput';
    input.maxLength = 24;
    input.value = old;
    cell.textContent = '';
    cell.appendChild(input);
    input.focus();
    input.select();
    var done = function () {
      g.myNick = input.value.trim() || old;
      renderAll();
    };
    input.addEventListener('blur', done);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') { input.value = old; input.blur(); }
    });
  });
  $('dClear').addEventListener('click', function () {
    GROUPS[view].chat = [];
    renderChat();
    toast('已清空这个群的本地记录');
  });
  $('dLeave').addEventListener('click', leave);
  $('dJoin').addEventListener('click', function () { join(view); });
  $('gNew').addEventListener('click', function () { toast('新建群聊：输入名称和邀请码（mock 未接）', 'ok'); });

  /* ---- 图标栏 ---- */
  $('meBtn').addEventListener('click', openMe);
  $('myNote').addEventListener('click', openMe);
  $('myNote').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMe(); }
  });
  Array.prototype.forEach.call(document.querySelectorAll('.rbtn'), function (b) {
    b.addEventListener('click', function () {
      var page = b.getAttribute('data-page');
      if (page === 'chat') DM = '';
      setPage(page);
    });
  });

  /* ---- 我的名片 ---- */
  $('mBack').addEventListener('click', closeDrawer);
  $('meCam').addEventListener('click', function () { $('meFile').click(); });
  $('meUpload').addEventListener('click', function () { $('meFile').click(); });
  $('avGrid').addEventListener('click', function (e) {
    var b = e.target.closest('.avopt');
    if (!b) return;
    ME.av = b.getAttribute('data-av');
    renderAll();
    toast('头像已换：只有房间里的人看得到（mock 内即时生效）', 'ok');
  });
  $('meFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    if (String(f.type).indexOf('image/') !== 0) { toast('请选择图片文件', 'bad'); return; }
    /* 真实现会先裁成正方形、压到 96px WebP 再随 hello 发；mock 里直接读原图 */
    if (f.size > 4 * 1024 * 1024) { toast('照片太大，换一张 4MB 以内的', 'bad'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      ME.av = String(reader.result);
      renderAll();
      toast('头像已换成这张照片', 'ok');
    };
    reader.onerror = function () { toast('读取失败，换一张试试', 'bad'); };
    reader.readAsDataURL(f);
    this.value = '';
  });
  $('meNickRow').addEventListener('click', function () {
    inlineEdit($('meNickV'), ME.n, false, function (v) {
      ME.n = v;
      renderAll();
    });
  });
  $('meNoteRow').addEventListener('click', function () {
    inlineEdit($('meNoteV'), ME.note, true, function (v) {
      ME.note = v;
      renderAll();
      toast(v ? '牌子立好了：' + v : '牌子收回去了');
    });
  });
  $('meBioRow').addEventListener('click', function () {
    inlineEdit($('meBioV'), ME.bio, true, function (v) {
      ME.bio = v.slice(0, 40);
      renderAll();
      toast(ME.bio ? '签名已更新' : '签名已清空');
    }, 40);
  });
  $('meTagsRow').addEventListener('click', openTags);

  /* ---- 资料卡 ---- */
  $('pfClose').addEventListener('click', closeProfile);
  $('pfMask').addEventListener('click', closeProfile);
  $('pfMore').addEventListener('click', function (e) {
    e.stopPropagation();
    $('pfMenu').hidden = !$('pfMenu').hidden;
  });
  $('pfMenu').addEventListener('click', function (e) {
    var b = e.target.closest('[data-pm]');
    if (!b) return;
    var act = b.getAttribute('data-pm');
    if (act === 'alias') openAlias();
    else if (act === 'reco') openReco();
    else if (act === 'pin') togglePin();
    else if (act === 'del') askDelete();
  });
  $('pfPat').addEventListener('click', function () {
    toast('互动沿用现有面板：摸摸头 / 叮一下 / 恶作剧');
  });
  $('pfMain').addEventListener('click', function () {
    if (isFriend(PROFILE)) toast('打开与 ' + displayName(PROFILE) + ' 的私聊（mock 未接）', 'ok');
    else addFriend(PROFILE);
  });

  /* ---- 弹层按钮 ---- */
  $('sheetMask').addEventListener('click', closeSheet);
  $('sheetFt').addEventListener('click', function (e) {
    if (e.target.closest('#sheetCancel')) { closeSheet(); return; }
    if (e.target.closest('#sheetOk') && sheetOk) sheetOk();
  });

  /* ---- 私聊 ---- */
  $('dmWho').addEventListener('click', function () { openProfile(DM); });
  $('dmSend').addEventListener('click', sendDm);
  $('dmText').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendDm(); }
  });
  function sendDm() {
    var f = friendOf(DM);
    if (!f) return;
    var el = $('dmText');
    var t = el.value.trim();
    if (!t) return;
    (f.chat = f.chat || []).push({ me: 1, at: '刚刚', t: t });
    el.value = '';
    renderDm();
  }
  $('dmLog').addEventListener('click', function (e) {
    var a = e.target.closest('.cava[data-name]');
    if (a) openProfile(a.getAttribute('data-name'));
  });

  /* ---- 从成员行、好友行、群资料、聊天头像打开资料卡 ---- */
  $('gmembers').addEventListener('click', function (e) {
    var act = e.target.closest('[data-ding],[data-add]');
    if (act) {
      e.stopPropagation();
      if (act.hasAttribute('data-add')) addFriend(act.getAttribute('data-add'));
      else toast('叮了 ' + displayName(act.getAttribute('data-ding')) + ' 一下');
      return;
    }
    var row = e.target.closest('.mrow[data-name]');
    if (row) openProfile(row.getAttribute('data-name'));
  });
  $('flist').addEventListener('click', function (e) {
    var row = e.target.closest('.fmini[data-name]');
    if (row) openDm(row.getAttribute('data-name'));
  });
  $('dMembers').addEventListener('click', function (e) {
    var d = e.target.closest('.dm[data-name]');
    if (!d) return;
    closeDrawer();
    openProfile(d.getAttribute('data-name'));
  });
  $('gLog').addEventListener('click', function (e) {
    var a = e.target.closest('.cava[data-name]');
    if (a) openProfile(a.getAttribute('data-name'));
  });

  $('gSend').addEventListener('click', send);
  $('gText').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  function send() {
    if (view !== joined) return;
    var el = $('gText');
    var t = el.value.trim();
    if (!t) return;
    GROUPS[view].chat.push({ who: '我', me: 1, at: '刚刚', t: t });
    el.value = '';
    renderChat();
  }

  /* 截图脚本用：模拟一条新消息进来。
     免打扰的群只加灰点，不冒泡、不 toast；没开的群才提醒。 */
  window.__mockIncoming = function (i, text) {
    var g = GROUPS[i];
    if (!g) return;
    g.chat.push({ who: '小星', at: '刚刚', t: text });
    g.unread = (g.unread || 0) + 1;
    if (i === view) renderChat();
    renderGroups();
    if (!g.muted) toast('新消息：' + text, 'ok');
  };

  /* 首屏：默认停在「群一 · 已加入」，能看到完整成员列表 */
  setPage('chat');
  renderAll();
})();
</script>
</body>
</html>
`;

fs.writeFileSync(OUT, html, 'utf8');
console.log('mock ->', path.relative(ROOT, OUT), Math.round(html.length / 1024) + 'KB');
