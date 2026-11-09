/* 复现「前台是别的程序时，覆盖层收不到点击」。

   之前的 visitor-native-focus-ui.cjs 用同进程的第二个窗口模拟前台，
   但同进程换窗口并不会让 OS 前台离开本进程，所以两种配置都 PASS，
   掩盖了真正的问题。这里改成真的拉起一个外部程序（记事本）抢占前台。

   用法：
     PET_TEST_NOFOCUS=1  → focusable:false（当前线上写法）
     不设该变量          → focusable:true
*/

const { app, BrowserWindow } = require('electron');
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let pet = null;
  let notepad = null;
  let failed = false;
  try {
    pet = new BrowserWindow({
      x: 80, y: 100, width: 240, height: 180,
      frame: false, transparent: true, alwaysOnTop: true,
      focusable: process.env.PET_TEST_NOFOCUS !== '1',
      skipTaskbar: true, show: false,
      webPreferences: { backgroundThrottling: false }
    });
    await pet.loadURL('data:text/html,' + encodeURIComponent(
      '<body style="margin:0;background:rgba(0,120,200,.85);height:100vh">' +
      '<script>window.events=[];for(const t of ["pointerdown","pointermove","pointerup"])' +
      'addEventListener(t,e=>events.push(t+":"+Math.round(e.clientX)+","+Math.round(e.clientY)))</script></body>'));

    pet.setIgnoreMouseEvents(false);
    /* 真实覆盖层默认开了内容保护（peerNoCapture），它和「点击收不到」
       是否有关，用同一个场景对照一下。 */
    if (process.env.PET_TEST_CAPTURE === '1') {
      try { pet.setContentProtection(true); } catch (e) {}
    }
    pet.showInactive();
    await wait(400);

    /* 拉起记事本，让它成为前台 */
    notepad = spawn('notepad.exe', [], { detached: false, stdio: 'ignore' });
    await wait(1500);

    const b = pet.getBounds();
    const scale = require('electron').screen.getDisplayNearestPoint({ x: b.x, y: b.y }).scaleFactor;
    const args = ['-NoProfile', '-File', path.resolve(__dirname, 'win-drag.ps1'),
      '-X1', String(Math.round((b.x + 60) * scale)),
      '-Y1', String(Math.round((b.y + 50) * scale)),
      '-X2', String(Math.round((b.x + 90) * scale)),
      '-Y2', String(Math.round((b.y + 70) * scale))];

    let rounds = 0;
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve, reject) => {
        execFile('powershell.exe', args, { windowsHide: true }, (e) => e ? reject(e) : resolve());
      });
      await wait(250);
      const ev = await pet.webContents.executeJavaScript('events.splice(0)');
      const ok = ev.some((x) => x.startsWith('pointerdown')) && ev.some((x) => x.startsWith('pointerup'));
      if (ok) rounds++;
      console.log('第 ' + (i + 1) + ' 轮: ' + (ok ? '收到' : '没收到') +
        '  focused=' + pet.isFocused() +
        '  bounds=' + JSON.stringify(b) +
        '  ' + JSON.stringify(ev.slice(0, 4)));
    }

    if (rounds === 0) throw new Error('前台被外部程序占用时，覆盖层完全收不到点击（3/3 失败）');
    console.log('PASS 前台被外部程序占用时仍能收到点击（' + rounds + '/3）');
  } catch (e) {
    failed = true;
    console.error('FAIL ' + (e && e.message));
  } finally {
    try { if (notepad) notepad.kill(); } catch (e) {}
    try { pet && pet.destroy(); } catch (e) {}
    app.exit(failed ? 1 : 0);
  }
});
