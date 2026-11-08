const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const A = require('../autostart');

test('启动命令优先走 launch.vbs，路径带引号', () => {
  const dir = path.resolve(__dirname, '..');
  const cmd = A.launchCommand(dir);
  assert.match(cmd, /wscript\.exe"?\s+".*launch\.vbs"$/i);
  assert.ok(cmd.includes(dir));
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
