/* 好友面板新增能力的真窗口验收：
 * 留言木牌 / 成员活动与铃铛 / 互动目标 / 照片缩略图与大图 /
 * 右键撤回与本地删除 / 未读红圈 / 照片下载。
 * 运行：node_modules/.bin/electron tests/peer-social-ui.cjs
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

/* 独立 userData：面板会把「本地删除」记在 localStorage 里，
   跟真实配置混用的话上一次跑测试删掉的消息会让下一次找不到。 */
app.setPath('userData', fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'peer-social-ui-')));

const calls = [];
const saves = [];
const PNG = 'data:image/png;base64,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';
const now = Date.now();
const chat = [
  { at: now - 60000, sys: true, text: '你加入了房间' },
  { at: now - 50000, id: 'm1', fp: 'peer1', nick: '阿满', text: '看这张' },
  { at: now - 40000, id: 'm2', fp: 'peer1', nick: '阿满', img: { id: 'img-abc123', w: 800, h: 600 } },
  { at: now - 30000, id: 'm3', fp: 'self', nick: '我', text: '收到', self: true },
  { at: now - 20000, id: 'm4', fp: 'self', nick: '我', text: '', self: true, recalled: true },
  { at: now - 10000, id: 'm5', fp: 'peer1', nick: '阿满', text: '', img: { id: 'img-def456', w: 400, h: 300 } }
];

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'status') {
    return {
      ok: true,
      status: {
        joined: true,
        room: '测试房间',
        /* 未读数：面板页签上应该出现红圈 + 数字 */
        unread: 3,
        peers: [
          { fp: 'peer1', nick: '阿满', state: 'present', note: '去睡觉了', act: 'video', actn: '哔哩哔哩' },
          { fp: 'peer2', nick: '老陈', state: 'present', note: '', act: 'chat', actn: '微信' }
        ],
        chat
      }
    };
  }
  if (a === 'friends-status') return { ok: true, friends: [], requests: [], note: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '我', peerNote: '去自习了', peerMaxPeople: 4 } };
  if (a === 'note') return { ok: true, note: String(q && q.text || '') };
  if (a === 'set') {
    /* 用真实 schema 校验整份保存载荷：以前 cooldown 是字符串枚举，
       这里会把数字判成 type，正好复现「点保存报错、自动保存却没事」。 */
    const vr = require('../peer-schema').validatePatch(q || {});
    return vr.ok ? { ok: true, cfg: Object.assign({}, q) } : { ok: false, errors: vr.errors };
  }
  return { ok: true };
});
ipcMain.handle('peer:image-thumb', () => ({ ok: true, data: PNG }));
ipcMain.handle('peer:image-full', () => ({ ok: true, data: PNG }));
/* 右键「下载照片」会弹系统保存框：测试里直接回一条成功，只验调用链 */
ipcMain.handle('peer:image-save', (_e, id) => {
  saves.push(String(id || ''));
  return { ok: true, path: 'C:\\Users\\test\\Pictures\\桌宠照片.jpg' };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 700, height: 780, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    const errors = [];
    w.webContents.on('console-message', (_e, level, message) => {
      /* 未打包时的 CSP 安全警告不算错误 */
      if (level >= 2 && !/Electron Security Warning|Content-Security-Policy/.test(String(message))) {
        errors.push(message);
      }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1400);

    const js = (code) => w.webContents.executeJavaScript(code);

    assert.equal(await js(`document.getElementById('myNoteText').textContent`), '去自习了', '左侧栏要显示我的留言');

    const subs = await js(`Array.from(document.querySelectorAll('#members .msub')).map(e=>e.textContent)`);
    assert.ok(subs.some((s) => s.includes('正在哔哩哔哩') && !s.includes('看视频')), '成员行显示正在用的软件');

    assert.equal(await js(`document.querySelectorAll('#members .md-bell').length`), 2, '每位成员一个铃铛');
    await js(`document.querySelector('#members .md-bell').click()`);
    await wait(120);
    assert.ok(calls.some((c) => c.a === 'ding' && c.q.to === 'peer1'), '铃铛要能指定人');

    await js(`document.querySelector('#members [data-peer-fp="peer1"]').click()`);
    assert.equal(await js(`document.querySelectorAll('#members .mrow.sel').length`), 1, '成员可选中');
    await js(`document.querySelector('#tab-play .card[data-act="duo_highfive"]').click()`);
    await wait(120);
    assert.ok(calls.some((c) => c.a === 'duo' && c.q.to === 'peer1'), '互动只对选中的人');

    await wait(500);
    const thumbs = await js(`document.querySelectorAll('#log img.thumb[data-done]').length`);
    assert.ok(thumbs >= 2, '缩略图要按需加载');

    await js(`document.querySelector('#log img.thumb').click()`);
    await wait(150);
    assert.equal(await js(`document.getElementById('lightbox').hidden`), false, '点缩略图看大图');
    /* 大图里右键 → 下载照片 */
    await js(`document.getElementById('lightbox').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:240,clientY:240}))`);
    assert.equal(await js(`!!document.querySelector('#msgMenu [data-act="download"]')`), true, '大图右键要有下载');
    await js(`document.querySelector('#msgMenu [data-act="download"]').click()`);
    await wait(150);
    assert.deepEqual(saves, ['img-abc123'], '大图下载要带上图片 id');
    await js(`document.getElementById('lightbox').click()`);
    assert.equal(await js(`document.getElementById('lightbox').hidden`), true);

    /* 未读红圈：数字跟上 status.unread */
    assert.equal(await js(`document.getElementById('chatBadge').hidden`), false, '有未读要显示红圈');
    assert.equal(await js(`document.getElementById('chatBadge').textContent`), '3');

    /* 右键自己的消息 → 2 分钟内才有撤回 */
    await js(`document.querySelector('#log .msg[data-mid="m3"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:120,clientY:220}))`);
    assert.equal(await js(`!!document.querySelector('#msgMenu [data-act="recall"]')`), true, '自己的新消息可以撤回');
    assert.equal(await js(`!!document.querySelector('#msgMenu [data-act="delete"]')`), true, '右键菜单要有删除');
    await js(`document.querySelector('#msgMenu [data-act="recall"]').click()`);
    await wait(120);
    assert.ok(calls.some((c) => c.a === 'recall' && c.q.id === 'm3'), '撤回要带上消息 id');

    /* 别人的消息：没有撤回，但可以本地删除（对方那边照旧） */
    await js(`document.querySelector('#log .msg[data-mid="m1"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:120,clientY:260}))`);
    assert.equal(await js(`!!document.querySelector('#msgMenu [data-act="recall"]')`), false, '不能撤回别人的消息');
    await js(`document.querySelector('#msgMenu [data-act="delete"]').click()`);
    await wait(150);
    assert.equal(await js(`document.querySelector('#log .msg[data-mid="m1"]')`), null, '删除后本机看不到');
    assert.ok(calls.some((c) => c.a === 'chat-hide' && c.q.id === 'm1'), '删除只在本机处理');

    assert.ok(await js(`!!document.getElementById('btnMore')`), '输入区要有 ＋（相册 / 拍摄 / 名片）');
    assert.equal(await js(`document.querySelectorAll('#morePop [data-more]').length`), 3,
      '＋ 里应收纳相册、拍摄、名片三项');

    /* 粘贴一张图：走完整的 canvas 压缩 → image 命令 */
    await js(`(async()=>{
      const c=document.createElement('canvas'); c.width=40; c.height=30;
      c.getContext('2d').fillRect(0,0,40,30);
      const blob = await new Promise(r=>c.toBlob(r,'image/png'));
      const file = new File([blob], 'test.png', {type:'image/png'});
      const dt = new DataTransfer(); dt.items.add(file);
      document.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles:true}));
      return true;
    })()`);
    await wait(900);
    assert.ok(calls.some((c) => c.a === 'image' && /^data:image\/jpeg;base64,/.test(String(c.q && c.q.data))),
      '粘贴图片要压成 JPEG 后交给主进程');
    assert.ok(await js(`document.querySelector('#log .msg.sys.recalled') !== null`), '撤回后显示为系统提示');

    /* 输入框不再截断：300 字也要原样发出去 */
    assert.equal(await js(`document.getElementById('text').tagName`), 'TEXTAREA', '改用可自增高输入框');
    assert.equal(await js(`document.getElementById('text').hasAttribute('maxlength')`), false, '不能再有 maxlength');
    const longText = '长'.repeat(300);
    await js(`(()=>{const t=document.getElementById('text');t.value=${JSON.stringify(longText)};t.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('btnSend').click();})()`);
    await wait(250);
    assert.ok(calls.some((c) => c.a === 'say' && c.q.text && c.q.text.length === 300), '300 字要完整发出去');

    /* 表情：至少 4 组 48 个，点一个真的以表情消息发出 */
    assert.ok(await js(`document.querySelectorAll('#emojiPop button').length >= 48`), '表情至少 48 个');
    assert.ok(await js(`document.querySelectorAll('#emojiPop .emoji-group').length >= 4`), '表情要分组');
    await js(`document.getElementById('btnEmoji').click()`);
    await wait(100);
    await js(`document.querySelectorAll('#emojiPop button')[1].click()`);
    await wait(150);
    assert.ok(calls.some((c) => c.a === 'say' && c.q.emoji === true), '点表情要以表情消息发送');
    assert.equal(await js(`document.getElementById('text').tagName === 'TEXTAREA' && document.getElementById('text').offsetHeight <= 96`), true, '输入框不会无限长高');

    /* 留言弹窗：打开 → 预设填入 → 保存 */
    await js(`document.getElementById('myNote').click()`);
    await wait(80);
    assert.equal(await js(`document.getElementById('noteModal').hidden`), false);
    await js(`document.querySelector('#noteChips [data-note="去睡觉了"]').click()`);
    assert.equal(await js(`document.getElementById('noteInput').value`), '去睡觉了');
    await js(`document.getElementById('noteSave').click()`);
    await wait(150);
    assert.ok(calls.some((c) => c.a === 'note' && c.q.text === '去睡觉了'), '保存留言要真的发出去');

    /* 整份保存：所有开关 + 数字枚举一起提交，不能再报 peerPrankCooldown type */
    await js(`document.querySelector('[data-tab="set"]').click()`);
    await wait(150);
    await js(`document.getElementById('btnSave').click()`);
    await wait(350);
    const saveMsg = await js(`document.getElementById('saveMsg').textContent`);
    assert.ok(!/保存失败/.test(saveMsg), '保存不应该失败：' + saveMsg);
    assert.ok(calls.some((c) => c.a === 'set' && c.q && c.q.peerPrankCooldown === 0), '保存要带上数字枚举');

    const dir = path.resolve(__dirname, '../../.tmp-ui');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'peer-social-panel.png'), (await w.webContents.capturePage()).toPNG());

    if (errors.length) throw new Error('渲染层报错：' + errors.join(' | '));
    console.log('PASS social panel: note, activity, ding, selection, photo thumb/lightbox/download, right-click recall/delete, unread badge, long text, emoji groups');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
