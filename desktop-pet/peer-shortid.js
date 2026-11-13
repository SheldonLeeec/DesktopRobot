/* ============================================================
 * 短 ID：Ed 公钥哈希前 60 bit + Luhn mod 32 校验
 * ------------------------------------------------------------
 * 13 位 = 12 位数据 + 1 位校验；显示按 4-4-4-1 分组。
 * 校验位只防输错，不防枚举（60 bit 可以被扫，这是短 ID 的固有代价）。
 *
 * 算法与向量见 docs/peer-online-plan.md §21.1。
 * 不用 Damm：base 32 的 quasigroup 表没有公开标准，手写容易错且难测。
 * ============================================================ */
'use strict';

const crypto = require('node:crypto');

/* Crockford base32：去掉 I L O U，避免和 1 0 混淆 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LEN = 13;
const DATA_LEN = 12;

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_SHORTID';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

/* Luhn mod 32：从右往左，数据最右位开始加倍。
   注意校验位自身不参与计算，也不被加倍。 */
function luhnMod32(data) {
  if (typeof data !== 'string' || data.length !== DATA_LEN) throw fail('data-length');
  let sum = 0;
  let dbl = true;
  for (let i = data.length - 1; i >= 0; i--) {
    let v = ALPHABET.indexOf(data[i]);
    if (v < 0) throw fail('alphabet', data[i]);
    if (dbl) {
      v *= 2;
      if (v >= 32) v -= 31;
    }
    sum += v;
    dbl = !dbl;
  }
  return (32 - (sum % 32)) % 32;
}

/* 60 bit → 12 个 base32 字符（大端，每 5 bit 一位） */
function base32_60(bytes) {
  const buf = Buffer.from(bytes);
  if (buf.length < 8) throw fail('hash-short');
  // 取前 60 bit：BigInt 读 8 字节后右移 4 位
  let bits = buf.readBigUInt64BE(0) >> 4n;
  let out = '';
  for (let i = DATA_LEN - 1; i >= 0; i--) {
    out += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
  }
  return out;
}

function fromHashPrefix(hex15) {
  const h = String(hex15 || '').toLowerCase();
  if (!/^[0-9a-f]{15}$/.test(h)) throw fail('hash-prefix');
  const buf = Buffer.from(h + '0', 'hex'); // 补成 8 字节，后 4 bit 不用
  const data = base32_60(buf);
  return {
    data12: data,
    check: ALPHABET[luhnMod32(data)],
    shortId: data + ALPHABET[luhnMod32(data)],
    display: display(data + ALPHABET[luhnMod32(data)])
  };
}

/* 输入是 Ed25519 公钥的 base64url（32 字节），不是字符串本身。
   先解码再哈希，否则同一把钥匙会算出两个 ID。 */
function fromEdPub(edPubB64u) {
  let raw;
  try {
    raw = Buffer.from(String(edPubB64u || ''), 'base64url');
  } catch (_) {
    throw fail('edpub-encoding');
  }
  if (raw.length !== 32) throw fail('edpub-length', String(raw.length));
  const h = crypto.createHash('sha256').update(raw).digest();
  return fromHashPrefix(h.subarray(0, 8).toString('hex').slice(0, 15));
}

function normalize(input) {
  return String(input == null ? '' : input)
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/I|L/g, '1')
    .replace(/O/g, '0');
}

function validate(input) {
  let s;
  try {
    s = normalize(input);
  } catch (_) {
    return { ok: false, reason: 'format' };
  }
  if (s.length !== LEN) return { ok: false, reason: 'length' };
  if (!/^[0-9A-HJ-NP-TV-Z]{13}$/.test(s)) return { ok: false, reason: 'alphabet' };
  if (ALPHABET[luhnMod32(s.slice(0, DATA_LEN))] !== s[LEN - 1]) {
    return { ok: false, reason: 'check' };
  }
  return { ok: true, shortId: s, data12: s.slice(0, DATA_LEN) };
}

function display(shortId) {
  const s = normalize(shortId);
  if (s.length !== LEN) return s;
  return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12);
}

module.exports = {
  ALPHABET, LEN, DATA_LEN,
  luhnMod32, base32_60, fromHashPrefix, fromEdPub,
  normalize, validate, display
};
