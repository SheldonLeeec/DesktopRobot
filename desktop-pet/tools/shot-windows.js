/* 真窗口截图：用 mock petAPI 打开各窗口，套指定皮肤后截 PNG。
 * 用法：electron tools/shot-windows.js
 * 产物：%TEMP%/qc-shots/*.png（默认 D://Temp//qc-shots）
 * 用途：改主题/边框后肉眼验收四边是否对齐、内容有没有被挤坏。 */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(process.env.TEMP || '.', 'qc-shots');
const PRELOAD = path.join(ROOT, 'desktop-pet', 'tests', 'mock-settings-preload.cjs');

const cases = [
  { name: 'settings-garden', file: 'desktop-pet/renderer/settings.html', w: 480, h: 990, skin: 'garden', pal: 'cream' },
  { name: 'settings-ocean', file: 'desktop-pet/renderer/settings.html', w: 480, h: 990, skin: 'ocean', pal: 'cream' },
  { name: 'todo-garden', file: 'desktop-pet/renderer/todo.html', w: 420, h: 566, skin: 'garden', pal: 'cream' },
  { name: 'peer-wood', file: 'desktop-pet/renderer/peer-panel.html', w: 560, h: 660, skin: 'cabin', pal: 'cream' },
  { name: 'pomo-brass', file: 'desktop-pet/renderer/pomo.html', w: 400, h: 620, skin: 'ocean', pal: 'cream' },
  { name: 'note-paper', file: 'desktop-pet/renderer/note.html', w: 260, h: 172, skin: 'scroll', pal: 'cream' }
];

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({
    width: 480, height: 990, frame: false, show: true,
    backgroundColor: '#141b26', hasShadow: false,
    webPreferences: { preload: PRELOAD, contextIsolation: false, nodeIntegration: false }
  });
  /* QC_SKIN / QC_PAL 可以把所有窗口临时切到某套皮肤，方便单独验收 */
  const forceSkin = process.env.QC_SKIN;
  const forcePal = process.env.QC_PAL;
  if (forceSkin) cases.forEach((c) => { c.skin = forceSkin; c.name = c.name.split('-')[0] + '-' + forceSkin; });
  if (forcePal) cases.forEach((c) => { c.pal = forcePal; });
  for (const c of cases) {
    win.setContentSize(c.w, c.h);
    await win.loadURL('about:blank');
    await win.loadFile(path.join(ROOT, c.file));
    await new Promise((r) => setTimeout(r, 500));
    await win.webContents.executeJavaScript(`window.QCTheme && window.QCTheme.apply({palette:'${c.pal}', skin:'${c.skin}'})`).catch(() => {});
    await new Promise((r) => setTimeout(r, 600));
    const img = await win.capturePage();
    fs.writeFileSync(path.join(OUT, c.name + '.png'), img.toPNG());
    console.log('shot', c.name, img.getSize());
  }
  win.destroy();
  app.quit();
}).catch((e) => { console.error(e); app.quit(); });
