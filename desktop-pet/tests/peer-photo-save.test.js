'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { register } = require('../peer-photo-save');

function rig(opts) {
  const o = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-photo-'));
  let handler = null;
  const ipcMain = { handle: (name, fn) => { if (name === 'peer:image-data-save') handler = fn; } };
  register({
    ipcMain: ipcMain,
    app: { getPath: () => dir },
    dialog: { showSaveDialog: async () => o.cancel ? { canceled: true } : { canceled: false, filePath: path.join(dir, 'shot.png') } },
    isPanelSender: () => o.sender !== false,
    getPanelWin: () => null
  });
  return { handler: handler, dir: dir };
}

const PNG = 'data:image/png;base64,' + Buffer.from('fake-png').toString('base64');

test('合影保存：PNG dataURL 写盘', async () => {
  const { handler, dir } = rig();
  assert.equal(typeof handler, 'function');
  const r = await handler({}, { dataUrl: PNG });
  assert.equal(r.ok, true);
  assert.ok(fs.existsSync(path.join(dir, 'shot.png')));
});

test('合影保存：拒绝非 PNG、空图和别的窗口', async () => {
  const { handler } = rig({ sender: false });
  assert.equal((await handler({}, { dataUrl: 'data:text/html;base64,abc' })).reason, 'bad-sender');
  const ok = rig();
  assert.equal((await ok.handler({}, { dataUrl: 'data:text/plain;base64,abc' })).reason, 'bad-image');
  assert.equal((await ok.handler({}, { dataUrl: 'not-a-data-url' })).reason, 'bad-image');
});

test('合影保存：取消对话框不写文件', async () => {
  const { handler, dir } = rig({ cancel: true });
  const r = await handler({}, { dataUrl: PNG });
  assert.equal(r.reason, 'cancel');
  assert.equal(fs.existsSync(path.join(dir, 'shot.png')), false);
});

test('合影保存：4MB 上限，超过一个字节就拒绝', async () => {
  const { handler, dir } = rig();
  const over = 'A'.repeat(Math.ceil((4 * 1024 * 1024 + 1) / 3) * 4);
  assert.equal((await handler({}, { dataUrl: 'data:image/png;base64,' + over })).reason, 'too-large');
  assert.equal(fs.existsSync(path.join(dir, 'shot.png')), false);
});

test('合影保存：空载荷与畸形 base64 都拒绝', async () => {
  const { handler } = rig();
  assert.equal((await handler({}, {})).reason, 'bad-image');
  assert.equal((await handler({}, { dataUrl: 'data:image/png;base64,' })).reason, 'bad-image');
  assert.equal((await handler({}, { dataUrl: 'data:image/png;base64,%%%%' })).reason, 'bad-image');
});
