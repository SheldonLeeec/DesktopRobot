/* 只做一件事：把信箱用到的第三方能力收集成一个扁平对象。
   这是 bundle 的入口，不要 require 项目里的其它文件，避免循环。 */
'use strict';

const nt = require('nostr-tools');
const { schnorr } = require('@noble/curves/secp256k1.js');

module.exports = {
  nip44: nt.nip44,
  nip59: nt.nip59,
  finalizeEvent: nt.finalizeEvent,
  verifyEvent: nt.verifyEvent,
  getPublicKey: nt.getPublicKey,
  getEventHash: nt.getEventHash,
  generateSecretKey: nt.generateSecretKey,
  schnorr
};
