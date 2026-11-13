'use strict';
/* 房间聊天持久化：默认关、按 roomId 隔离、关闭只停写、撤回/删除仍生效。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { RoomChat, MAX_MSGS } = require('../peer-room-chat');

const ROOM = 'R'.repeat(22);
const safe = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('X' + s),
  decryptString: (b) => b.toString().slice(1)
};

function msg(i, text) {
  return {
    id: 'm' + String(i).padStart(7, '0'),
    at: Date.now() + i,
    fp: 'A'.repeat(22),
    nick: '阿蓝',
    text: text == null ? '消息' + i : text,
    self: false
  };
}

function mk(dir) {
  return new RoomChat({ file: path.join(dir, 'room-chat.json'), safe: safe });
}

test('默认不持久化：put 直接返回 off，不写盘', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-rc-'));
  try {
    const rc = mk(dir);
    assert.equal(rc.prefOf(ROOM), false);
    assert.equal(rc.put(ROOM, msg(1)).reason, 'off');
    assert.equal(rc.history(ROOM).length, 0);
    assert.equal(fs.existsSync(path.join(dir, 'room-chat.json')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('打开后落盘、重启读回；文件里看不到明文', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-rc-'));
  try {
    const rc = mk(dir);
    assert.equal(rc.setPref(ROOM, true), true);
    assert.equal(rc.put(ROOM, msg(1, '今晚看星星')).ok, true);
    assert.equal(rc.put(ROOM, msg(2, '云太多')).ok, true);
    rc.flush();

    const raw = fs.readFileSync(path.join(dir, 'room-chat.json'), 'utf8');
    assert.match(raw, /"enc":1/);
    assert.equal(raw.includes('今晚看星星'), false, '明文不能落盘');

    const again = mk(dir);
    assert.equal(again.prefOf(ROOM), true);
    assert.deepEqual(again.history(ROOM).map((m) => m.text), ['今晚看星星', '云太多']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('引用和名片也能落盘再读回', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-rc-'));
  try {
    const rc = mk(dir);
    rc.setPref(ROOM, true);
    const m = msg(1, '八点行');
    m.quote = { id: 'm0000000', nick: '阿蓝', text: '今晚看片吗', kind: 'text' };
    m.card = { fp: 'B'.repeat(22), nick: '小星', bio: '跑步', tags: ['观星'], av: null, pub: '' };
    assert.equal(rc.put(ROOM, m).ok, true);
    rc.flush();

    const again = mk(dir);
    const h = again.history(ROOM)[0];
    assert.equal(h.quote.text, '今晚看片吗', '引用不能因为重启丢掉');
    assert.equal(h.quote.id, 'm0000000');
    assert.equal(h.card.nick, '小星', '名片也要一起活下来');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('关闭后只停写：新消息不进盘，旧记录还在', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-rc-'));
  try {
    const rc = mk(dir);
    rc.setPref(ROOM, true);
    rc.put(ROOM, msg(1, '旧消息'));
    rc.setPref(ROOM, false);
    assert.equal(rc.put(ROOM, msg(2, '新消息')).reason, 'off');
    rc.flush();

    const again = mk(dir);
    assert.deepEqual(again.history(ROOM).map((m) => m.text), ['旧消息']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('清空会删掉这个房间的记录，但保留别的房间', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-rc-'));
  try {
    const rc = mk(dir);
    rc.setPref(ROOM, true);
    rc.setPref('S'.repeat(22), true);
    rc.put(ROOM, msg(1));
    rc.put('S'.repeat(22), msg(2));
    assert.equal(rc.clear(ROOM).ok, true);
    assert.equal(rc.history(ROOM).length, 0);
    assert.equal(rc.history('S'.repeat(22)).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('每间 200 条上限、最多 20 间 LRU', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-rc-'));
  try {
    const rc = mk(dir);
    rc.setPref(ROOM, true);
    for (let i = 0; i < MAX_MSGS + 8; i++) rc.put(ROOM, msg(i));
    assert.equal(rc.history(ROOM).length, MAX_MSGS);

    for (let i = 0; i < 22; i++) {
      const id = 'Z' + String(i).padStart(21, '0');
      rc.setPref(id, true);
      rc.put(id, msg(i));
    }
    assert.ok(rc.rooms.size <= 20, '实际 ' + rc.rooms.size);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('关着持久化时，撤回和删除仍会改到已存的那一条', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-rc-'));
  try {
    const rc = mk(dir);
    rc.setPref(ROOM, true);
    rc.put(ROOM, msg(1, '说错话'));
    rc.put(ROOM, msg(2, '删掉我'));
    rc.setPref(ROOM, false);

    assert.equal(rc.recall(ROOM, msg(1).id).ok, true);
    assert.equal(rc.hide(ROOM, msg(2).id).ok, true);
    rc.flush();

    const again = mk(dir);
    const list = again.history(ROOM);
    assert.equal(list.length, 1);
    assert.equal(list[0].recalled, true);
    assert.equal(list[0].text, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('坏行和 sys 行不会进存储', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-rc-'));
  try {
    const rc = mk(dir);
    rc.setPref(ROOM, true);
    assert.equal(rc.put(ROOM, { id: 'x', text: 'bad' }).reason, 'bad-msg');
    assert.equal(rc.put(ROOM, { id: 'm0000001', sys: true, text: '系统' }).reason, 'bad-msg');
    assert.equal(rc.history(ROOM).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
