'use strict';
/* ============================================================
 * 头像本地缓存
 * ------------------------------------------------------------
 * 自己的头像和同房成员的头像都落在这里（userData/peer-avatar）。
 * 文件按指纹命名，只接受 96×96 的 JPEG/PNG（调用方负责裁剪）：
 *   - 不进配置文件：照片会跟着备份/日志跑
 *   - 不进 localStorage：面板重装就没了
 *   - 上限 48KB：协议里一条 ava 消息最多 8KB，96×96 JPEG 约 3-6KB，
 *     留足余量；超过的图直接拒，不做静默截断
 * ============================================================ */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FP_RE = /^[\w-]{22}$/;
const MAX_BYTES = 48 * 1024;

function sniff(buf) {
  if (!buf || buf.length < 4) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  return '';
}

class AvatarStore {
  constructor(o) {
    const opts = o || {};
    this.dir = opts.dir || '';
    this.onError = typeof opts.onError === 'function' ? opts.onError : () => {};
  }

  pathOf(fp) {
    const id = String(fp || '');
    if (!FP_RE.test(id)) return '';
    return path.join(this.dir, id + '.jpg');
  }

  put(fp, data) {
    const file = this.pathOf(fp);
    if (!file) return { ok: false, reason: 'bad-fp' };
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data || []);
    if (!buf.length) return { ok: false, reason: 'empty' };
    if (buf.length > MAX_BYTES) return { ok: false, reason: 'too-big' };
    const type = sniff(buf);
    if (!type) return { ok: false, reason: 'bad-image' };
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, file);
      return { ok: true, v: this.versionOf(buf) };
    } catch (e) {
      try { this.onError('avatar-put'); } catch (err) {}
      return { ok: false, reason: 'write-failed' };
    }
  }

  get(fp) {
    const file = this.pathOf(fp);
    if (!file) return null;
    try {
      const buf = fs.readFileSync(file);
      return buf.length && sniff(buf) ? buf : null;
    } catch (e) { return null; }
  }

  versionOf(buf) {
    if (!buf || !buf.length) return '';
    return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
  }

  version(fp) {
    const buf = this.get(fp);
    return buf ? this.versionOf(buf) : '';
  }

  dataUrl(fp) {
    const buf = this.get(fp);
    if (!buf) return '';
    const mime = sniff(buf) === 'png' ? 'image/png' : 'image/jpeg';
    return 'data:' + mime + ';base64,' + buf.toString('base64');
  }

  has(fp) { return !!this.get(fp); }

  remove(fp) {
    const file = this.pathOf(fp);
    if (!file) return false;
    try { fs.unlinkSync(file); return true; } catch (e) { return false; }
  }

  list() {
    try {
      if (!fs.existsSync(this.dir)) return [];
      return fs.readdirSync(this.dir)
        .filter((n) => /^[\w-]{22}\.jpg$/.test(n))
        .map((n) => {
          const fp = n.slice(0, -4);
          const buf = this.get(fp);
          return buf ? { fp: fp, v: this.versionOf(buf), size: buf.length } : null;
        })
        .filter(Boolean);
    } catch (e) { return []; }
  }

  /* 只保留「自己 + 好友 + 当前房间成员」的头像，别让缓存无限长。 */
  prune(keepFps) {
    const keep = new Set((keepFps || []).map(String));
    for (const row of this.list()) {
      if (!keep.has(row.fp)) this.remove(row.fp);
    }
  }
}

module.exports = { AvatarStore, sniff, MAX_BYTES };
