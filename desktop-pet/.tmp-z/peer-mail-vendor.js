/* ============================================================
 * 第三方能力的唯一入口
 * ------------------------------------------------------------
 * 开发环境/整包：node_modules 在，直接 require 真实包。
 * 增量包：release-pet.js 的 collect() 不含 node_modules，
 *         此时回退到入库的 peer-mail.bundle.cjs。
 *
 * 为什么不在各文件里直接 require('nostr-tools')：
 * 增量更新后没有 node_modules，任何一处直连都会在启动时崩，
 * 而 getMail() 的 try/catch 会把它变成「信箱静默不可用」——
 * 最难查的一类故障。
 * ============================================================ */
'use strict';

let impl = null;

try {
  const nt = require('nostr-tools');
  const { schnorr } = require('@noble/curves/secp256k1.js');
  impl = {
    nip44: nt.nip44,
    nip59: nt.nip59,
    finalizeEvent: nt.finalizeEvent,
    verifyEvent: nt.verifyEvent,
    getPublicKey: nt.getPublicKey,
    getEventHash: nt.getEventHash,
    generateSecretKey: nt.generateSecretKey,
    schnorr
  };
} catch (_) {
  /* eslint-disable-next-line global-require */
  impl = require('./peer-mail.bundle.cjs');
}

module.exports = impl;
