/* ============================================================
 * 文本信箱：Nostr 封装与验证（依赖 nostr-tools）
 * ------------------------------------------------------------
 * 这一层只做三件事：box 密钥、NIP-44 加解密、NIP-59 封装/解封。
 * 不读配置、不写文件、不发网络、不认识 Friends/Dm。
 *
 * 打包注意：增量包不含 node_modules（见 tools/release-pet.js 的
 * collect()），所以这个文件和 nostr-tools 必须用
 * tools/build-mail.js 打成 peer-mail.bundle.cjs 一起发布。
 * 直接 require('nostr-tools') 只适用于开发环境和整包。
 * ============================================================ */
'use strict';

const crypto = require('node:crypto');
/* 统一走 vendor：开发/整包用 node_modules，增量包回退 bundle */
const { nip44, nip59, finalizeEvent, verifyEvent, getPublicKey, getEventHash, generateSecretKey, schnorr } =
  require('./peer-mail-vendor');

const LIMITS = Object.freeze({
  innerBytes: 8 * 1024,
  eventBytes: 32 * 1024,
  maxTags: 4
});

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_MAIL_CRYPTO';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

/* Nostr 的 created_at 是**秒**；项目里其他时间戳是毫秒。
   这两者混用是最常见的错误，统一从这里取。 */
function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function isPriv(v) {
  return (v instanceof Uint8Array && v.length === 32) ||
    (Buffer.isBuffer(v) && v.length === 32);
}

function toPriv(v) {
  if (!isPriv(v)) throw fail('bad-private-key');
  return new Uint8Array(Buffer.from(v));
}

/* ---------- box 密钥 ---------- */

function generateBox() {
  const priv = generateSecretKey();
  return { priv, pub: getPublicKey(priv) };
}

/* 从 32 字节种子恢复（存储层解密后走这里）。
   种子即私钥；不额外做 KDF，因为种子本身已经是 CSPRNG 输出。 */
function boxFromSeed(seed) {
  const priv = toPriv(seed);
  let pub;
  try {
    pub = getPublicKey(priv);
  } catch (e) {
    throw fail('bad-seed');
  }
  return { priv, pub };
}

/* ---------- NIP-44 ---------- */

function conversationKey(priv, peerPubHex) {
  if (typeof peerPubHex !== 'string' || !/^[0-9a-f]{64}$/.test(peerPubHex)) {
    throw fail('bad-peer-pub');
  }
  try {
    return nip44.v2.utils.getConversationKey(toPriv(priv), peerPubHex);
  } catch (e) {
    throw fail('conversation-key');
  }
}

function nip44Encrypt(priv, peerPubHex, plaintext) {
  if (typeof plaintext !== 'string') throw fail('plaintext-type');
  /* nostr-tools 的 NIP-44 实现拒绝空串；业务层也不会发空消息
     （renderer 的发送按钮/回车都先 trim）。这里明确拒绝，
     而不是让它冒成笼统的 'encrypt'，否则排查时看不出是空串。 */
  if (plaintext.length === 0) throw fail('empty-plaintext');
  try {
    return nip44.v2.encrypt(plaintext, conversationKey(priv, peerPubHex));
  } catch (e) {
    if (e && e.reason) throw e;
    throw fail('encrypt');
  }
}

/* 解密失败统一成同一个错误：不区分 MAC 错、填充错、版本错，
   避免把 padding oracle 暴露给调用方和日志。 */
function nip44Decrypt(priv, peerPubHex, payload) {
  if (typeof payload !== 'string' || !payload) throw fail('decrypt-failed');
  try {
    return nip44.v2.decrypt(payload, conversationKey(priv, peerPubHex));
  } catch (e) {
    throw fail('decrypt-failed');
  }
}

/* ---------- 事件 ---------- */

function eventBytes(event) {
  return Buffer.byteLength(JSON.stringify(event), 'utf8');
}

function assertEventBudget(event) {
  if (!event || typeof event !== 'object') throw fail('event-object');
  if (!Array.isArray(event.tags)) throw fail('event-tags');
  if (event.tags.length > LIMITS.maxTags) throw fail('event-tags-too-many');
  const bytes = eventBytes(event);
  if (bytes > LIMITS.eventBytes) throw fail('event-too-large', String(bytes));
  return bytes;
}

/* 构造并签名一个普通事件（目录/轮换用）。 */
function signEvent(event, priv) {
  const e = Object.assign({}, event);
  if (!Number.isSafeInteger(e.created_at) || e.created_at <= 0) throw fail('event-time');
  const out = finalizeEvent(e, toPriv(priv));
  assertEventBudget(out);
  return out;
}

function verifyEventSig(event) {
  try {
    return verifyEvent(event) === true;
  } catch (e) {
    return false;
  }
}

/* ---------- NIP-59 封装 ---------- */

/* rumor 是应用层对象：{kind, created_at, tags, content}。
   不签名（NIP-59 的 rumor 本来就没有 sig），但要带 kind。 */
function buildRumor({ content, recipientBox, at }) {
  if (typeof content !== 'string') throw fail('rumor-content');
  if (typeof recipientBox !== 'string' || !/^[0-9a-f]{64}$/.test(recipientBox)) {
    throw fail('rumor-recipient');
  }
  const t = Number.isSafeInteger(at) ? at : nowSec();
  if (Buffer.byteLength(content, 'utf8') > LIMITS.innerBytes) throw fail('inner-too-large');
  return {
    kind: 4013,
    created_at: t,
    tags: [['p', recipientBox]],
    content: content
  };
}

function wrapDM({ content, senderPriv, recipientBox, at }) {
  const rumor = buildRumor({ content, recipientBox, at });
  let event;
  try {
    event = nip59.wrapEvent(rumor, toPriv(senderPriv), recipientBox);
  } catch (e) {
    throw fail('wrap-failed');
  }
  assertEventBudget(event);
  return { event, rumor };
}

/* 解封只做密码学校验：
   外层 kind / 外层签名 / seal 签名 / rumor 作者 == seal 作者，
   这些 nostr-tools 的 unwrapEvent 已经做了，这里再兜一层。 */
function unwrapDM(event, recipientPriv) {
  if (!event || typeof event !== 'object') return { ok: false, reason: 'event-object' };
  if (event.kind !== 1059) return { ok: false, reason: 'kind' };
  if (!verifyEventSig(event)) return { ok: false, reason: 'wrap-sig' };
  let rumor;
  try {
    rumor = nip59.unwrapEvent(event, toPriv(recipientPriv));
  } catch (e) {
    return { ok: false, reason: 'unwrap' };
  }
  if (!rumor || typeof rumor !== 'object') return { ok: false, reason: 'rumor' };
  if (typeof rumor.content !== 'string') return { ok: false, reason: 'rumor-content' };
  if (rumor.kind !== 4013) return { ok: false, reason: 'rumor-kind' };
  if (typeof rumor.pubkey !== 'string') return { ok: false, reason: 'rumor-pubkey' };
  return {
    ok: true,
    rumor,
    senderBox: rumor.pubkey,
    content: rumor.content,
    at: rumor.created_at
  };
}

/* ---------- BIP-340 schnorr（换钥双签用） ---------- */

/* 换钥声明要旧箱、新箱各签一次「我同意交棒」。
   Nostr 事件用的是同一套 schnorr，但这里要签的是业务规范串的哈希，
   所以直接用曲线库，不绕事件。 */
function sha256(data) {
  return crypto.createHash('sha256').update(data).digest();
}

function signSchnorr(priv, msg32) {
  const m = Buffer.from(msg32);
  if (m.length !== 32) throw fail('msg32');
  try {
    return Buffer.from(schnorr.sign(new Uint8Array(m), toPriv(priv))).toString('hex');
  } catch (_) {
    throw fail('schnorr-sign');
  }
}

function verifySchnorr(sigHex, msg32, pubHex) {
  try {
    if (typeof sigHex !== 'string' || !/^[0-9a-f]{128}$/.test(sigHex)) return false;
    if (typeof pubHex !== 'string' || !/^[0-9a-f]{64}$/.test(pubHex)) return false;
    const m = Buffer.from(msg32);
    if (m.length !== 32) return false;
    return schnorr.verify(
      Buffer.from(sigHex, 'hex'),
      new Uint8Array(m),
      Buffer.from(pubHex, 'hex')
    ) === true;
  } catch (_) {
    return false;
  }
}

/* ---------- 业务签名（Ed25519） ---------- */

/* 从 MailEnvelope 的 fromPub 验业务签名。
   canonical 必须由 peer-mail-canon 生成，不能在这里重新拼。 */
function verifyBusinessSignature(env, canonical, sigB64u) {
  try {
    const key = crypto.createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: String(env.fromPub) },
      format: 'jwk'
    });
    return crypto.verify(
      null,
      Buffer.from(String(canonical), 'utf8'),
      key,
      Buffer.from(String(sigB64u), 'base64url')
    );
  } catch (e) {
    return false;
  }
}

/* ---------- 能力探测（S0 冒烟用） ---------- */

/* 版本号不能 require('nostr-tools/package.json')：
   包的 exports 不允许这个子路径。构建时用 esbuild 的 define 注入
   __QC_NOSTR_VERSION__；没注入就走文件系统回退。 */
function libraryVersion() {
  try {
    if (typeof __QC_NOSTR_VERSION__ === 'string' && __QC_NOSTR_VERSION__) {
      return __QC_NOSTR_VERSION__;
    }
  } catch (_) { /* 未注入 */ }
  try {
    const fs = require('node:fs');
    const path = require('node:path');
    const entry = require.resolve('nostr-tools');
    for (const up of ['..', '../..', '../../..']) {
      const f = path.resolve(path.dirname(entry), up, 'package.json');
      if (!fs.existsSync(f)) continue;
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (j && j.name === 'nostr-tools') return j.version;
    }
  } catch (_) { /* bundle 环境没有模块路径 */ }
  return '';
}

function capabilities() {
  return {
    version: libraryVersion(),
    nip44: !!(nip44 && nip44.v2 && typeof nip44.v2.encrypt === 'function'),
    nip59: !!(nip59 && typeof nip59.wrapEvent === 'function'),
    finalizeEvent: typeof finalizeEvent === 'function',
    verifyEvent: typeof verifyEvent === 'function',
    eventHash: typeof getEventHash === 'function'
  };
}

module.exports = {
  LIMITS,
  nowSec, generateBox, boxFromSeed,
  conversationKey, nip44Encrypt, nip44Decrypt,
  eventBytes, assertEventBudget, signEvent, verifyEventSig,
  buildRumor, wrapDM, unwrapDM,
  sha256, signSchnorr, verifySchnorr,
  verifyBusinessSignature,
  capabilities
};
