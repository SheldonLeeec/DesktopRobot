const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PeerHub } = require('../peer-hub');

/* 只测判定表，不建窗口：PeerHub 的构造函数和 overlayWanted() 都不碰 Electron API，
   真正用到 screen/BrowserWindow 的是 _flush / _ensure，这里不调。 */
function hub(cfg) {
  const h = new PeerHub({ getConfig: () => Object.assign({}, cfg) });
  h.lastSnap = { peers: [{ fp: 'AAAAAAAAAAAAAAAAAAAAAA' }] };
  return h;
}

test('房间里有人就该显示访客层', () => {
  assert.equal(hub({}).overlayWanted(), true);
});

test('房间空 / 手动静音 / 关掉「显示别人的桌宠」都不显示', () => {
  const empty = hub({});
  empty.lastSnap = { peers: [] };
  assert.equal(empty.overlayWanted(), false, '没人就别占着一块全屏窗口');

  const muted = hub({});
  muted.muted = true;
  assert.equal(muted.overlayWanted(), false, 'Ctrl+Alt+O / 录屏回避');

  assert.equal(hub({ peerShowPeers: false }).overlayWanted(), false);
});

test('收起自己时默认把别人也收起来', () => {
  const h = hub({});
  h.userHidden = true;
  assert.equal(h.overlayWanted(), false, 'peerHideAll 默认开');
});

test('关掉「一起收起」后保留旧行为：只藏自己', () => {
  const h = hub({ peerHideAll: false });
  h.userHidden = true;
  assert.equal(h.overlayWanted(), true);
});

test('隐身和静音互不覆盖：取消一个不会顺手取消另一个', () => {
  const h = hub({});
  h.userHidden = true;
  h.muted = true;
  h.userHidden = false;
  assert.equal(h.overlayWanted(), false, '还有手动静音在');
  h.muted = false;
  assert.equal(h.overlayWanted(), true);
});
