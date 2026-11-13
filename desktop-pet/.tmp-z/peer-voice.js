'use strict';
/* ============================================================
 * 语音消息：落盘 / 读取 / 清理
 * ------------------------------------------------------------
 * 语音和照片走同一套思路：网络上只传 base64 分片，落盘后聊天记录里
 * 只留 id + 时长 + 波形，播放时按需取一份 dataURL。
 *
 * 为什么不要直接存 dataURL：一条 30 秒的语音 base64 有 100KB 左右，
 * 聊天记录每 60ms 会随帧走一遍 IPC，塞几条就能把主进程拖住。
 * ============================================================ */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

/* MediaRecorder 在 Chromium 上给的是 audio/webm;codecs=opus，
   个别平台会退到 ogg / mp4。三种都收，落盘只认扩展名。 */
const MIME_EXT = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3'
};
const EXT_MIME = {
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg'
};

const MAX_BYTES = 2 * 1024 * 1024;   // 45 秒 24kbps 约 135KB，留足余量
const MAX_KEEP = 300;                // 和照片的 500 张同一量级，语音单价更大
let saveCount = 0;

const dir = () => path.join(app.getPath('userData'), 'peer-voice');
const idOk = (id) => /^[\w-]{6,48}$/.test(String(id || ''));

function prune() {
  try {
    const d = dir();
    if (!fs.existsSync(d)) return;
    const names = fs.readdirSync(d).filter((n) => /\.(webm|ogg|m4a|mp3)$/i.test(n));
    if (names.length <= MAX_KEEP) return;
    const rows = names.map((n) => {
      const p = path.join(d, n);
      let t = 0;
      try { t = fs.statSync(p).mtimeMs; } catch (e) {}
      return { p, t };
    }).sort((a, b) => a.t - b.t);
    for (const row of rows.slice(0, names.length - MAX_KEEP)) {
      try { fs.unlinkSync(row.p); } catch (e) {}
    }
  } catch (e) {}
}

function cleanPeaks(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const x of v.slice(0, 64)) {
    const n = Number(x);
    if (!Number.isFinite(n)) continue;
    out.push(Math.max(0, Math.min(1, Math.round(n * 100) / 100)));
  }
  return out;
}

/* 保存一条语音。data 是 dataURL，dur 是秒（0.5 ~ 120），peaks 是 0..1 的数组。 */
function save(q) {
  const iid = String((q && q.iid) || '');
  if (!idOk(iid)) return { ok: false, reason: 'bad-id' };
  const data = String((q && q.data) || '');
  const m = /^data:(audio\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/.exec(data);
  if (!m) return { ok: false, reason: 'bad-data' };
  const mime = m[1].toLowerCase();
  const ext = MIME_EXT[mime];
  if (!ext) return { ok: false, reason: 'bad-type' };
  let buf;
  try { buf = Buffer.from(m[2], 'base64'); } catch (e) { return { ok: false, reason: 'bad-data' }; }
  if (!buf.length) return { ok: false, reason: 'empty' };
  if (buf.length > MAX_BYTES) return { ok: false, reason: 'size' };

  const dur = Math.max(1, Math.min(120, Math.round(Number(q && q.dur) || 0)));
  try {
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(path.join(dir(), iid + '.' + ext), buf);
  } catch (e) {
    return { ok: false, reason: 'write' };
  }
  if (++saveCount % 10 === 0) prune();
  return { ok: true, id: iid, dur: dur, peaks: cleanPeaks(q && q.peaks), bytes: buf.length, mime: mime };
}

function fileOf(id) {
  if (!idOk(id)) return '';
  for (const ext of ['webm', 'ogg', 'm4a', 'mp3']) {
    const p = path.join(dir(), id + '.' + ext);
    if (fs.existsSync(p)) return p;
  }
  return '';
}

/* 播放用：返回 dataURL。上限 2MB，防止把一段超长录音整个读进内存。 */
function src(id) {
  const p = fileOf(id);
  if (!p) return { ok: false, reason: 'missing' };
  try {
    const st = fs.statSync(p);
    if (st.size > MAX_BYTES) return { ok: false, reason: 'size' };
    const ext = path.extname(p).slice(1).toLowerCase();
    return {
      ok: true,
      data: 'data:' + (EXT_MIME[ext] || 'audio/webm') + ';base64,' +
        fs.readFileSync(p).toString('base64')
    };
  } catch (e) {
    return { ok: false, reason: 'read' };
  }
}

/* 「下载语音」和照片一致：默认落到音乐文件夹，文件名带时间戳。 */
function filePath(id) {
  return fileOf(id);
}

module.exports = { save, src, filePath, prune, dir, MAX_BYTES };
