/* ============================================================
 * 合影保存（亲密关系）
 * ------------------------------------------------------------
 * 面板把 canvas 画好的 PNG dataURL 传进来，这里弹系统保存框写盘。
 * 只接受 PNG、限制 4MB、只允许面板窗口调用。
 *
 * 抽出来是为了不再往 main.js 里堆 IO 细节，也让预算表能过。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

function register(opts) {
  const o = opts || {};
  const ipcMain = o.ipcMain;
  if (!ipcMain) return false;

  ipcMain.handle('peer:image-data-save', async (e, q) => {
    if (typeof o.isPanelSender === 'function' && !o.isPanelSender(e)) {
      return { ok: false, reason: 'bad-sender' };
    }
    const dataUrl = String((q && q.dataUrl) || '');
    const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) return { ok: false, reason: 'bad-image' };
    const buf = Buffer.from(match[1], 'base64');
    if (!buf.length || buf.length > 4 * 1024 * 1024) return { ok: false, reason: 'too-large' };

    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const stamp = d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' +
      p2(d.getHours()) + p2(d.getMinutes());
    let dir = '';
    try { dir = o.app.getPath('pictures'); } catch (err) {}
    if (!dir) {
      try { dir = o.app.getPath('downloads'); } catch (err) {}
    }
    const win = typeof o.getPanelWin === 'function' ? o.getPanelWin() : null;
    const parent = (win && !win.isDestroyed()) ? win : undefined;
    const opts2 = {
      title: '保存合影',
      defaultPath: path.join(dir || '', '亲密合影-' + stamp + '.png'),
      filters: [{ name: 'PNG 图片', extensions: ['png'] }, { name: '所有文件', extensions: ['*'] }]
    };
    let r = null;
    try {
      r = parent ? await o.dialog.showSaveDialog(parent, opts2) : await o.dialog.showSaveDialog(opts2);
    } catch (err) {
      return { ok: false, reason: 'dialog' };
    }
    if (!r || r.canceled || !r.filePath) return { ok: false, reason: 'cancel' };
    try {
      fs.writeFileSync(r.filePath, buf);
      return { ok: true, path: r.filePath };
    } catch (err) {
      return { ok: false, reason: 'write' };
    }
  });

  return true;
}

module.exports = { register };
