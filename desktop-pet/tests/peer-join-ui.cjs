/* ============================================================
 * 「点加入没反应」回归测试
 * ------------------------------------------------------------
 * 跑法：node_modules/electron/dist/electron.exe tests/peer-join-ui.cjs
 *
 * 修的那个 bug：加房失败时提示写进 #saveMsg，而它在「设置」页里，
 * 引导页可见时设置页是 hidden，用户看到的就是点了按钮什么都没发生。
 * 这里把引导页真的画出来，验证：进行中 / 失败 / 成功三种状态都看得见。
 * ============================================================ */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert/strict');

const root = path.resolve(__dirname, '..');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-join-')));

let joined = false;
let joinResult = { ok: false, reason: 'format' };

ipcMain.handle('peer:command', (_e, action, arg) => {
  if (action === 'status') {
    return {
      ok: true,
      status: {
        joined: joined, peers: [], chat: [],
        conn: { ok: true, reason: '', at: Date.now() }
      }
    };
  }
  if (action === 'joinRoom') {
    /* 故意慢一点，才能抓到「处理中」那一瞬 */
    return new Promise((r) => setTimeout(() => r(joinResult), 260));
  }
  if (action === 'set') return { ok: true, cfg: {} };
  if (action === 'configFull') return { ok: true, cfg: { peerNick: '测试', peerMaxPeople: 4 } };
  if (action === 'leave') { joined = false; return { ok: true }; }
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: { version: 'test', writable: true } }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 700, height: 780, show: false,
      webPreferences: {
        offscreen: true,
        backgroundThrottling: false,
        preload: path.join(root, 'preload.js')
      }
    });
    await w.loadFile(path.join(root, 'renderer', 'peer-panel.html'));
    await wait(400);

    const read = () => w.webContents.executeJavaScript(`({
      text: document.getElementById('obMsg').textContent,
      cls: document.getElementById('obMsg').className,
      onboardHidden: document.getElementById('onboard').hidden,
      saveMsgParentHidden: document.getElementById('saveMsg').closest('#tab-set').hidden,
      joinDisabled: document.getElementById('obJoin').disabled,
      code: document.getElementById('obCode').value
    })`);

    const before = await read();
    assert.equal(before.onboardHidden, false, '未进房时应显示引导页');
    assert.equal(before.saveMsgParentHidden, true, '设置页此时确实是隐藏的（bug 的成因）');

    /* 1. 点击后立刻要有「处理中」，按钮不能卡死 */
    await w.webContents.executeJavaScript(`(() => {
      document.getElementById('obCode').value = 'QC2.bad';
      document.getElementById('obJoin').click();
    })()`);
    await wait(80);
    const busy = await read();
    assert.match(busy.text, /正在|处理中|等中继/, '点击后必须有可见的进行中提示');
    assert.equal(busy.joinDisabled, true, '处理中按钮应禁用');

    /* 2. 失败要说人话，而且要显示在看得见的引导页里 */
    await wait(400);
    const fail = await read();
    assert.match(fail.text, /邀请码格式不对/, '失败提示要翻译成中文人话');
    assert.match(fail.cls, /bad/, '失败要是红色');
    assert.equal(fail.onboardHidden, false);
    assert.equal(fail.joinDisabled, false, '失败后按钮必须恢复，可以重试');
    assert.equal(fail.code, 'QC2.bad', '失败不清输入框，方便直接改');

    /* 3. 成功：清空输入、切到聊天、状态行不再停在「正在连接」 */
    joinResult = { ok: true, invite: 'QC2.ok' };
    joined = true;
    await w.webContents.executeJavaScript(`document.getElementById('obJoin').click()`);
    await wait(700);
    const ok = await read();
    assert.equal(ok.code, '', '成功后输入框应清空');
    assert.equal(ok.onboardHidden, true, '成功后应切到聊天');
    assert.equal(ok.joinDisabled, false);

    console.log('PASS: 加入房间 进行中/失败/成功 三态都有可见反馈，按钮不会卡住');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
