/* 多群聊 mock 截图：已加入 / 浏览未加入 / 群信息抽屉 / 免打扰 */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(process.env.TEMP || '.', 'qc-shots');
const PAGE = path.join(ROOT, 'renderer', 'groups-mock.local.html');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({
    width: 700, height: 840, show: true, frame: false,
    backgroundColor: '#141b26', hasShadow: false,
    webPreferences: { contextIsolation: false, nodeIntegration: false, backgroundThrottling: false }
  });
  await win.loadFile(PAGE);
  win.focus();
  /* 上一次调试可能把 file:// 的缩放留在会话里，截图前强制复位 */
  win.webContents.setZoomFactor(1);
  await wait(1500);

  const shot = async (name) => {
    /* 真鼠标若正好停在某个群行上，会截到 hover 底色；把合成指针挪到标题栏 */
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 });
    await wait(80);
    const img = await win.capturePage();
    fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG());
    console.log('shot', name, img.getSize());
  };

  /* 1. 已加入：侧栏显示成员与活动 */
  await shot('groups-joined');

  /* 2. 单击群二：浏览记录，但不显示成员身份 */
  await win.webContents.executeJavaScript(`document.querySelector('.gitem[data-g="1"]').click()`);
  await wait(350);
  await shot('groups-browse');

  /* 3. 回到群一，打开聊天信息抽屉 */
  await win.webContents.executeJavaScript(`document.querySelector('.gitem[data-g="0"]').click()`);
  await wait(250);
  await win.webContents.executeJavaScript(`document.getElementById('gMore').click()`);
  await wait(350);
  await shot('groups-info');

  /* 4. 未加入的群，信息页只给邀请码和加入按钮，不显示昵称/退出 */
  await win.webContents.executeJavaScript(`document.getElementById('dBack').click()`);
  await wait(200);
  await win.webContents.executeJavaScript(`document.querySelector('.gitem[data-g="1"]').click()`);
  await wait(200);
  await win.webContents.executeJavaScript(`document.getElementById('gMore').click()`);
  await wait(300);
  await shot('groups-info-browse');
  await win.webContents.executeJavaScript(`document.getElementById('dBack').click()`);
  await wait(200);

  /* 5. 回到已加入的群一，开启免打扰后关闭抽屉，再模拟一条新消息：
     免打扰的群只加灰点，不冒泡、不 toast。 */
  await win.webContents.executeJavaScript(`document.querySelector('.gitem[data-g="0"]').click()`);
  await wait(200);
  await win.webContents.executeJavaScript(`document.getElementById('gMore').click()`);
  await wait(200);
  await win.webContents.executeJavaScript(`document.getElementById('dMute').click()`);
  await wait(150);
  await win.webContents.executeJavaScript(`document.getElementById('dBack').click()`);
  /* 等开关提示自己消失，再模拟新消息：这样截图里没有 toast，
     才能说明「免打扰的新消息真的不冒泡」。 */
  await wait(2400);
  await win.webContents.executeJavaScript(`window.__mockIncoming(0, '你看到消息了吗？')`);
  await wait(350);
  await shot('groups-muted');

  /* 6. 我的名片：头像网格 + 昵称 + 留言 */
  await win.webContents.executeJavaScript(`document.getElementById('meBtn').click()`);
  await wait(400);
  await shot('groups-me');
  await win.webContents.executeJavaScript(`document.getElementById('mBack').click()`);
  await wait(300);

  /* 7. 换一个预设头像，并立一块牌子：侧栏第一行和图标栏要同时更新 */
  await win.webContents.executeJavaScript(`document.getElementById('meBtn').click()`);
  await wait(250);
  await win.webContents.executeJavaScript(`document.querySelector('.avopt[data-av="owl"]').click()`);
  await wait(200);
  await win.webContents.executeJavaScript(`document.getElementById('meNoteRow').click()`);
  await wait(150);
  await win.webContents.executeJavaScript(`var i=document.querySelector('#meNoteV input'); i.value='在写代码，别喊我'; i.dispatchEvent(new Event('blur'))`);
  await wait(250);
  await win.webContents.executeJavaScript(`document.getElementById('mBack').click()`);
  /* 等 toast 自己消失，截图里不留遮挡 */
  await wait(2400);
  await shot('groups-me-applied');

  /* 8. 图标栏切到好友页：页面内容沿用现有面板，位置换成竖向导航 */
  await win.webContents.executeJavaScript(`document.querySelector('.rbtn[data-page="friends"]').click()`);
  await wait(320);
  await shot('groups-friends');

  /* 9. 非好友的资料卡：头像、签名、标签、添加好友 */
  await win.webContents.executeJavaScript(`document.querySelector('.rbtn[data-page="chat"]').click()`);
  await wait(220);
  await win.webContents.executeJavaScript(`document.querySelector('#gmembers .mrow[data-name="小星"]').click()`);
  await wait(320);
  await shot('social-stranger');

  /* 10. 好友的资料卡 + 右上角 ⋯ 菜单 */
  await win.webContents.executeJavaScript(`document.getElementById('pfClose').click()`);
  await wait(160);
  await win.webContents.executeJavaScript(`document.querySelector('#gmembers .mrow[data-name="阿满"]').click()`);
  await wait(260);
  await win.webContents.executeJavaScript(`document.getElementById('pfMore').click()`);
  await wait(220);
  await shot('social-friend-menu');

  /* 11. 设置朋友备注 */
  await win.webContents.executeJavaScript(`document.querySelector('#pfMenu [data-pm="alias"]').click()`);
  await wait(280);
  await shot('social-alias');
  await win.webContents.executeJavaScript(`document.getElementById('sheetCancel').click()`);
  await win.webContents.executeJavaScript(`document.getElementById('pfClose').click()`);
  await wait(220);

  /* 12. 我的标签：预设 + 自定义 */
  await win.webContents.executeJavaScript(`document.getElementById('meBtn').click()`);
  await wait(220);
  await win.webContents.executeJavaScript(`document.getElementById('meTagsRow').click()`);
  await wait(280);
  await shot('social-tags');
  await win.webContents.executeJavaScript(`document.getElementById('sheetCancel').click()`);
  await win.webContents.executeJavaScript(`document.getElementById('mBack').click()`);
  await wait(220);

  /* 13. 成员行悬停：叮一下 + 加好友（这一张不能用 shot()，
         shot() 会把指针挪到标题栏，hover 就没了） */
  await win.webContents.executeJavaScript(`document.querySelector('#gmembers .mrow[data-name="老陈"]').scrollIntoView({block:'center'})`);
  await wait(150);
  const box = await win.webContents.executeJavaScript(
    `(()=>{const r=document.querySelector('#gmembers .mrow[data-name="老陈"]').getBoundingClientRect();return {x:Math.round(r.x+r.width-26),y:Math.round(r.y+r.height/2)};})()`);
  win.webContents.sendInputEvent({ type: 'mouseMove', x: box.x, y: box.y });
  await wait(350);
  fs.writeFileSync(path.join(OUT, 'social-hover.png'), (await win.capturePage()).toPNG());
  console.log('shot social-hover', box);

  /* 14. 点好友直接进私聊（资料卡从头像再进） */
  await win.webContents.executeJavaScript(`document.querySelector('.fmini[data-name="阿满"]').click()`);
  await wait(320);
  await shot('social-dm');

  /* 15. 群设置里的「保存聊天记录」 */
  await win.webContents.executeJavaScript(`document.querySelector('.gitem[data-g="0"]').click()`);
  await wait(220);
  await win.webContents.executeJavaScript(`document.getElementById('gMore').click()`);
  await wait(250);
  await win.webContents.executeJavaScript(`document.getElementById('dPersist').click()`);
  /* 等 toast 消失再截：它正好压在抽屉底部的两个按钮上 */
  await wait(2400);
  await shot('social-persist');

  win.destroy();
  app.quit();
}).catch((e) => { console.error(e); app.quit(); });
