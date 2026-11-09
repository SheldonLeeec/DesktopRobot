const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const A = require('../autostart');

/* 25H2 起 VBScript 默认关闭，启动项不能再依赖脚本宿主，必须是可执行文件本身。
   这一条就是防回归：谁把 launch.vbs 加回去，测试会立刻挂。 */
test('启动命令直接指向可执行文件，不经过脚本宿主', () => {
  const dir = path.resolve(__dirname, '..');
  const cmd = A.launchCommand(dir);
  assert.doesNotMatch(cmd, /\.vbs/i, '启动项里不应再出现 .vbs');
  assert.ok(cmd.startsWith('"'), '路径要带引号，空格目录才不会断');
  assert.ok(cmd.includes('electron') || cmd.includes('.exe'), '必须是 exe');
  if (/[\\/]electron(\.exe)?$/i.test(process.execPath)) {
    assert.ok(cmd.includes(dir), '开发态要把 app 目录一起带上');
  }
});

test('启动文件夹里的快捷方式名固定，便于关闭时清理', () => {
  const p = A.lnkPath();
  assert.ok(p.endsWith('QuizCopilotPet.lnk'));
  assert.match(p, /Start Menu/i);
});

test('Run 键位置写死在当前用户，不需要管理员', () => {
  assert.equal(A.RUN_KEY, 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run');
  assert.equal(A.VALUE_NAME, 'QuizCopilotPet');
});
