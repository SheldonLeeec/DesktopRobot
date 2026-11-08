const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AppWatch, readableName } = require('../app-watch');

test('已知软件用表里的中文名，不把进程名直接给用户看', () => {
  assert.deepEqual(AppWatch.classify('chrome'), { key: 'browser', name: 'Chrome', proc: 'chrome' });
  assert.deepEqual(AppWatch.classify('explorer'), { key: 'explorer', name: '文件管理器', proc: 'explorer' });
});

test('中文进程名（B站客户端）按 UTF-8 认出来，不产生乱码', () => {
  const r = AppWatch.classify({ proc: '哔哩哔哩', product: '哔哩哔哩', desc: '' });
  assert.equal(r.key, 'video');
  assert.equal(r.name, '哔哩哔哩');
});

test('小众软件靠产品名识别：雅思哥 / 鸣潮', () => {
  assert.equal(AppWatch.classify({ proc: 'ieltsbro', product: '雅思哥' }).name, '雅思哥');
  const wu = AppWatch.classify({ proc: 'Client-Win64-Shipping', product: 'Wuthering Waves', desc: '鸣潮' });
  assert.equal(wu.key, 'game');
  assert.equal(wu.name, '鸣潮');
});

test('认不出来就退回 other 且不带名字；乱码不会被当成软件名', () => {
  assert.deepEqual(AppWatch.classify({ proc: 'weirdapp', product: '', desc: '' }), {
    key: 'other', name: '', proc: 'weirdapp'
  });
  assert.equal(AppWatch.classify({ proc: 'x', product: '��ҵ' }).name, '');
  assert.equal(readableName('锟斤拷'), '');
  assert.equal(readableName('C:\\App\\foo.exe'), 'C:\\App\\foo');
});

test('自己 / 系统壳不触发状态', () => {
  assert.equal(AppWatch.classify('electron'), null);
  assert.equal(AppWatch.classify('textinputhost'), null);
});

test('前台监听：base64 行能解回中文进程名并产出 change', async () => {
  const w = new AppWatch();
  const got = [];
  w.on('change', (info) => got.push(info));
  const line = Buffer.from('哔哩哔哩\t哔哩哔哩\t', 'utf8').toString('base64');
  w._onData(line + '\r\n');
  await new Promise((r) => setTimeout(r, 1350));
  assert.equal(got.length, 1);
  assert.equal(got[0].name, '哔哩哔哩');
  assert.equal(got[0].key, 'video');
  w.stop();
});
