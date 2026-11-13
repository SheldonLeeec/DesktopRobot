/* 自动生成：node tools/build-mail.js
 * 内含 nostr-tools 2.26.0 与 @noble/curves，请勿手改。
 * 入口：tools/mail-vendor-entry.js
 */
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __commonJS = (cb, mod2) => function __require() {
  return mod2 || (0, cb[__getOwnPropNames(cb)[0]])((mod2 = { exports: {} }).exports, mod2), mod2.exports;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod2) => __copyProps(__defProp({}, "__esModule", { value: true }), mod2);

// node_modules/@noble/hashes/utils.js
var utils_exports = {};
__export(utils_exports, {
  abytes: () => abytes,
  aexists: () => aexists,
  ahash: () => ahash,
  anumber: () => anumber,
  aoutput: () => aoutput,
  asyncLoop: () => asyncLoop,
  byteSwap: () => byteSwap,
  byteSwap32: () => byteSwap32,
  bytesToHex: () => bytesToHex,
  checkOpts: () => checkOpts,
  clean: () => clean,
  concatBytes: () => concatBytes,
  createHasher: () => createHasher,
  createView: () => createView,
  hexToBytes: () => hexToBytes,
  isBytes: () => isBytes,
  isLE: () => isLE,
  kdfInputToBytes: () => kdfInputToBytes,
  nextTick: () => nextTick,
  oidNist: () => oidNist,
  randomBytes: () => randomBytes,
  rotl: () => rotl,
  rotr: () => rotr,
  swap32IfBE: () => swap32IfBE,
  swap8IfBE: () => swap8IfBE,
  u32: () => u32,
  u8: () => u8,
  utf8ToBytes: () => utf8ToBytes
});
function isBytes(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function anumber(n, title = "") {
  if (!Number.isSafeInteger(n) || n < 0) {
    const prefix = title && `"${title}" `;
    throw new Error(`${prefix}expected integer >= 0, got ${n}`);
  }
}
function abytes(value, length, title = "") {
  const bytes2 = isBytes(value);
  const len = value?.length;
  const needsLen = length !== void 0;
  if (!bytes2 || needsLen && len !== length) {
    const prefix = title && `"${title}" `;
    const ofLen = needsLen ? ` of length ${length}` : "";
    const got = bytes2 ? `length=${len}` : `type=${typeof value}`;
    throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
  }
  return value;
}
function ahash(h) {
  if (typeof h !== "function" || typeof h.create !== "function")
    throw new Error("Hash must wrapped by utils.createHasher");
  anumber(h.outputLen);
  anumber(h.blockLen);
}
function aexists(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("Hash instance has been destroyed");
  if (checkFinished && instance.finished)
    throw new Error("Hash#digest() has already been called");
}
function aoutput(out, instance) {
  abytes(out, void 0, "digestInto() output");
  const min = instance.outputLen;
  if (out.length < min) {
    throw new Error('"digestInto() output" expected to be of length >=' + min);
  }
}
function u8(arr) {
  return new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
}
function u32(arr) {
  return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
}
function clean(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function rotr(word, shift) {
  return word << 32 - shift | word >>> shift;
}
function rotl(word, shift) {
  return word << shift | word >>> 32 - shift >>> 0;
}
function byteSwap(word) {
  return word << 24 & 4278190080 | word << 8 & 16711680 | word >>> 8 & 65280 | word >>> 24 & 255;
}
function byteSwap32(arr) {
  for (let i = 0; i < arr.length; i++) {
    arr[i] = byteSwap(arr[i]);
  }
  return arr;
}
function bytesToHex(bytes2) {
  abytes(bytes2);
  if (hasHexBuiltin)
    return bytes2.toHex();
  let hex2 = "";
  for (let i = 0; i < bytes2.length; i++) {
    hex2 += hexes[bytes2[i]];
  }
  return hex2;
}
function asciiToBase16(ch) {
  if (ch >= asciis._0 && ch <= asciis._9)
    return ch - asciis._0;
  if (ch >= asciis.A && ch <= asciis.F)
    return ch - (asciis.A - 10);
  if (ch >= asciis.a && ch <= asciis.f)
    return ch - (asciis.a - 10);
  return;
}
function hexToBytes(hex2) {
  if (typeof hex2 !== "string")
    throw new Error("hex string expected, got " + typeof hex2);
  if (hasHexBuiltin)
    return Uint8Array.fromHex(hex2);
  const hl = hex2.length;
  const al = hl / 2;
  if (hl % 2)
    throw new Error("hex string expected, got unpadded hex of length " + hl);
  const array = new Uint8Array(al);
  for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
    const n1 = asciiToBase16(hex2.charCodeAt(hi));
    const n2 = asciiToBase16(hex2.charCodeAt(hi + 1));
    if (n1 === void 0 || n2 === void 0) {
      const char = hex2[hi] + hex2[hi + 1];
      throw new Error('hex string expected, got non-hex character "' + char + '" at index ' + hi);
    }
    array[ai] = n1 * 16 + n2;
  }
  return array;
}
async function asyncLoop(iters, tick, cb) {
  let ts = Date.now();
  for (let i = 0; i < iters; i++) {
    cb(i);
    const diff = Date.now() - ts;
    if (diff >= 0 && diff < tick)
      continue;
    await nextTick();
    ts += diff;
  }
}
function utf8ToBytes(str2) {
  if (typeof str2 !== "string")
    throw new Error("string expected");
  return new Uint8Array(new TextEncoder().encode(str2));
}
function kdfInputToBytes(data, errorTitle = "") {
  if (typeof data === "string")
    return utf8ToBytes(data);
  return abytes(data, void 0, errorTitle);
}
function concatBytes(...arrays) {
  let sum = 0;
  for (let i = 0; i < arrays.length; i++) {
    const a = arrays[i];
    abytes(a);
    sum += a.length;
  }
  const res = new Uint8Array(sum);
  for (let i = 0, pad = 0; i < arrays.length; i++) {
    const a = arrays[i];
    res.set(a, pad);
    pad += a.length;
  }
  return res;
}
function checkOpts(defaults, opts) {
  if (opts !== void 0 && {}.toString.call(opts) !== "[object Object]")
    throw new Error("options must be object or undefined");
  const merged = Object.assign(defaults, opts);
  return merged;
}
function createHasher(hashCons, info = {}) {
  const hashC = (msg, opts) => hashCons(opts).update(msg).digest();
  const tmp = hashCons(void 0);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.create = (opts) => hashCons(opts);
  Object.assign(hashC, info);
  return Object.freeze(hashC);
}
function randomBytes(bytesLength = 32) {
  const cr = typeof globalThis === "object" ? globalThis.crypto : null;
  if (typeof cr?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined");
  return cr.getRandomValues(new Uint8Array(bytesLength));
}
var isLE, swap8IfBE, swap32IfBE, hasHexBuiltin, hexes, asciis, nextTick, oidNist;
var init_utils = __esm({
  "node_modules/@noble/hashes/utils.js"() {
    isLE = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
    swap8IfBE = isLE ? (n) => n : (n) => byteSwap(n);
    swap32IfBE = isLE ? (u) => u : byteSwap32;
    hasHexBuiltin = /* @__PURE__ */ (() => (
      // @ts-ignore
      typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
    ))();
    hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
    asciis = { _0: 48, _9: 57, A: 65, F: 70, a: 97, f: 102 };
    nextTick = async () => {
    };
    oidNist = (suffix) => ({
      oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
    });
  }
});

// node_modules/@noble/hashes/_md.js
function Chi(a, b, c) {
  return a & b ^ ~a & c;
}
function Maj(a, b, c) {
  return a & b ^ a & c ^ b & c;
}
var HashMD, SHA256_IV, SHA224_IV, SHA384_IV, SHA512_IV;
var init_md = __esm({
  "node_modules/@noble/hashes/_md.js"() {
    init_utils();
    HashMD = class {
      blockLen;
      outputLen;
      padOffset;
      isLE;
      // For partial updates less than block size
      buffer;
      view;
      finished = false;
      length = 0;
      pos = 0;
      destroyed = false;
      constructor(blockLen, outputLen, padOffset, isLE3) {
        this.blockLen = blockLen;
        this.outputLen = outputLen;
        this.padOffset = padOffset;
        this.isLE = isLE3;
        this.buffer = new Uint8Array(blockLen);
        this.view = createView(this.buffer);
      }
      update(data) {
        aexists(this);
        abytes(data);
        const { view, buffer, blockLen } = this;
        const len = data.length;
        for (let pos = 0; pos < len; ) {
          const take = Math.min(blockLen - this.pos, len - pos);
          if (take === blockLen) {
            const dataView = createView(data);
            for (; blockLen <= len - pos; pos += blockLen)
              this.process(dataView, pos);
            continue;
          }
          buffer.set(data.subarray(pos, pos + take), this.pos);
          this.pos += take;
          pos += take;
          if (this.pos === blockLen) {
            this.process(view, 0);
            this.pos = 0;
          }
        }
        this.length += data.length;
        this.roundClean();
        return this;
      }
      digestInto(out) {
        aexists(this);
        aoutput(out, this);
        this.finished = true;
        const { buffer, view, blockLen, isLE: isLE3 } = this;
        let { pos } = this;
        buffer[pos++] = 128;
        clean(this.buffer.subarray(pos));
        if (this.padOffset > blockLen - pos) {
          this.process(view, 0);
          pos = 0;
        }
        for (let i = pos; i < blockLen; i++)
          buffer[i] = 0;
        view.setBigUint64(blockLen - 8, BigInt(this.length * 8), isLE3);
        this.process(view, 0);
        const oview = createView(out);
        const len = this.outputLen;
        if (len % 4)
          throw new Error("_sha2: outputLen must be aligned to 32bit");
        const outLen = len / 4;
        const state = this.get();
        if (outLen > state.length)
          throw new Error("_sha2: outputLen bigger than state");
        for (let i = 0; i < outLen; i++)
          oview.setUint32(4 * i, state[i], isLE3);
      }
      digest() {
        const { buffer, outputLen } = this;
        this.digestInto(buffer);
        const res = buffer.slice(0, outputLen);
        this.destroy();
        return res;
      }
      _cloneInto(to) {
        to ||= new this.constructor();
        to.set(...this.get());
        const { blockLen, buffer, length, finished, destroyed, pos } = this;
        to.destroyed = destroyed;
        to.finished = finished;
        to.length = length;
        to.pos = pos;
        if (length % blockLen)
          to.buffer.set(buffer);
        return to;
      }
      clone() {
        return this._cloneInto();
      }
    };
    SHA256_IV = /* @__PURE__ */ Uint32Array.from([
      1779033703,
      3144134277,
      1013904242,
      2773480762,
      1359893119,
      2600822924,
      528734635,
      1541459225
    ]);
    SHA224_IV = /* @__PURE__ */ Uint32Array.from([
      3238371032,
      914150663,
      812702999,
      4144912697,
      4290775857,
      1750603025,
      1694076839,
      3204075428
    ]);
    SHA384_IV = /* @__PURE__ */ Uint32Array.from([
      3418070365,
      3238371032,
      1654270250,
      914150663,
      2438529370,
      812702999,
      355462360,
      4144912697,
      1731405415,
      4290775857,
      2394180231,
      1750603025,
      3675008525,
      1694076839,
      1203062813,
      3204075428
    ]);
    SHA512_IV = /* @__PURE__ */ Uint32Array.from([
      1779033703,
      4089235720,
      3144134277,
      2227873595,
      1013904242,
      4271175723,
      2773480762,
      1595750129,
      1359893119,
      2917565137,
      2600822924,
      725511199,
      528734635,
      4215389547,
      1541459225,
      327033209
    ]);
  }
});

// node_modules/@noble/hashes/_u64.js
function fromBig(n, le = false) {
  if (le)
    return { h: Number(n & U32_MASK64), l: Number(n >> _32n & U32_MASK64) };
  return { h: Number(n >> _32n & U32_MASK64) | 0, l: Number(n & U32_MASK64) | 0 };
}
function split(lst, le = false) {
  const len = lst.length;
  let Ah = new Uint32Array(len);
  let Al = new Uint32Array(len);
  for (let i = 0; i < len; i++) {
    const { h, l } = fromBig(lst[i], le);
    [Ah[i], Al[i]] = [h, l];
  }
  return [Ah, Al];
}
function add(Ah, Al, Bh, Bl) {
  const l = (Al >>> 0) + (Bl >>> 0);
  return { h: Ah + Bh + (l / 2 ** 32 | 0) | 0, l: l | 0 };
}
var U32_MASK64, _32n, shrSH, shrSL, rotrSH, rotrSL, rotrBH, rotrBL, add3L, add3H, add4L, add4H, add5L, add5H;
var init_u64 = __esm({
  "node_modules/@noble/hashes/_u64.js"() {
    U32_MASK64 = /* @__PURE__ */ BigInt(2 ** 32 - 1);
    _32n = /* @__PURE__ */ BigInt(32);
    shrSH = (h, _l, s) => h >>> s;
    shrSL = (h, l, s) => h << 32 - s | l >>> s;
    rotrSH = (h, l, s) => h >>> s | l << 32 - s;
    rotrSL = (h, l, s) => h << 32 - s | l >>> s;
    rotrBH = (h, l, s) => h << 64 - s | l >>> s - 32;
    rotrBL = (h, l, s) => h >>> s - 32 | l << 64 - s;
    add3L = (Al, Bl, Cl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0);
    add3H = (low, Ah, Bh, Ch) => Ah + Bh + Ch + (low / 2 ** 32 | 0) | 0;
    add4L = (Al, Bl, Cl, Dl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0);
    add4H = (low, Ah, Bh, Ch, Dh) => Ah + Bh + Ch + Dh + (low / 2 ** 32 | 0) | 0;
    add5L = (Al, Bl, Cl, Dl, El) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0) + (El >>> 0);
    add5H = (low, Ah, Bh, Ch, Dh, Eh) => Ah + Bh + Ch + Dh + Eh + (low / 2 ** 32 | 0) | 0;
  }
});

// node_modules/@noble/hashes/sha2.js
var sha2_exports = {};
__export(sha2_exports, {
  _SHA224: () => _SHA224,
  _SHA256: () => _SHA256,
  _SHA384: () => _SHA384,
  _SHA512: () => _SHA512,
  _SHA512_224: () => _SHA512_224,
  _SHA512_256: () => _SHA512_256,
  sha224: () => sha224,
  sha256: () => sha256,
  sha384: () => sha384,
  sha512: () => sha512,
  sha512_224: () => sha512_224,
  sha512_256: () => sha512_256
});
var SHA256_K, SHA256_W, SHA2_32B, _SHA256, _SHA224, K512, SHA512_Kh, SHA512_Kl, SHA512_W_H, SHA512_W_L, SHA2_64B, _SHA512, _SHA384, T224_IV, T256_IV, _SHA512_224, _SHA512_256, sha256, sha224, sha512, sha384, sha512_256, sha512_224;
var init_sha2 = __esm({
  "node_modules/@noble/hashes/sha2.js"() {
    init_md();
    init_u64();
    init_utils();
    SHA256_K = /* @__PURE__ */ Uint32Array.from([
      1116352408,
      1899447441,
      3049323471,
      3921009573,
      961987163,
      1508970993,
      2453635748,
      2870763221,
      3624381080,
      310598401,
      607225278,
      1426881987,
      1925078388,
      2162078206,
      2614888103,
      3248222580,
      3835390401,
      4022224774,
      264347078,
      604807628,
      770255983,
      1249150122,
      1555081692,
      1996064986,
      2554220882,
      2821834349,
      2952996808,
      3210313671,
      3336571891,
      3584528711,
      113926993,
      338241895,
      666307205,
      773529912,
      1294757372,
      1396182291,
      1695183700,
      1986661051,
      2177026350,
      2456956037,
      2730485921,
      2820302411,
      3259730800,
      3345764771,
      3516065817,
      3600352804,
      4094571909,
      275423344,
      430227734,
      506948616,
      659060556,
      883997877,
      958139571,
      1322822218,
      1537002063,
      1747873779,
      1955562222,
      2024104815,
      2227730452,
      2361852424,
      2428436474,
      2756734187,
      3204031479,
      3329325298
    ]);
    SHA256_W = /* @__PURE__ */ new Uint32Array(64);
    SHA2_32B = class extends HashMD {
      constructor(outputLen) {
        super(64, outputLen, 8, false);
      }
      get() {
        const { A, B, C, D, E, F, G, H } = this;
        return [A, B, C, D, E, F, G, H];
      }
      // prettier-ignore
      set(A, B, C, D, E, F, G, H) {
        this.A = A | 0;
        this.B = B | 0;
        this.C = C | 0;
        this.D = D | 0;
        this.E = E | 0;
        this.F = F | 0;
        this.G = G | 0;
        this.H = H | 0;
      }
      process(view, offset) {
        for (let i = 0; i < 16; i++, offset += 4)
          SHA256_W[i] = view.getUint32(offset, false);
        for (let i = 16; i < 64; i++) {
          const W15 = SHA256_W[i - 15];
          const W2 = SHA256_W[i - 2];
          const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
          const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
          SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
        }
        let { A, B, C, D, E, F, G, H } = this;
        for (let i = 0; i < 64; i++) {
          const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
          const T1 = H + sigma1 + Chi(E, F, G) + SHA256_K[i] + SHA256_W[i] | 0;
          const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
          const T2 = sigma0 + Maj(A, B, C) | 0;
          H = G;
          G = F;
          F = E;
          E = D + T1 | 0;
          D = C;
          C = B;
          B = A;
          A = T1 + T2 | 0;
        }
        A = A + this.A | 0;
        B = B + this.B | 0;
        C = C + this.C | 0;
        D = D + this.D | 0;
        E = E + this.E | 0;
        F = F + this.F | 0;
        G = G + this.G | 0;
        H = H + this.H | 0;
        this.set(A, B, C, D, E, F, G, H);
      }
      roundClean() {
        clean(SHA256_W);
      }
      destroy() {
        this.set(0, 0, 0, 0, 0, 0, 0, 0);
        clean(this.buffer);
      }
    };
    _SHA256 = class extends SHA2_32B {
      // We cannot use array here since array allows indexing by variable
      // which means optimizer/compiler cannot use registers.
      A = SHA256_IV[0] | 0;
      B = SHA256_IV[1] | 0;
      C = SHA256_IV[2] | 0;
      D = SHA256_IV[3] | 0;
      E = SHA256_IV[4] | 0;
      F = SHA256_IV[5] | 0;
      G = SHA256_IV[6] | 0;
      H = SHA256_IV[7] | 0;
      constructor() {
        super(32);
      }
    };
    _SHA224 = class extends SHA2_32B {
      A = SHA224_IV[0] | 0;
      B = SHA224_IV[1] | 0;
      C = SHA224_IV[2] | 0;
      D = SHA224_IV[3] | 0;
      E = SHA224_IV[4] | 0;
      F = SHA224_IV[5] | 0;
      G = SHA224_IV[6] | 0;
      H = SHA224_IV[7] | 0;
      constructor() {
        super(28);
      }
    };
    K512 = /* @__PURE__ */ (() => split([
      "0x428a2f98d728ae22",
      "0x7137449123ef65cd",
      "0xb5c0fbcfec4d3b2f",
      "0xe9b5dba58189dbbc",
      "0x3956c25bf348b538",
      "0x59f111f1b605d019",
      "0x923f82a4af194f9b",
      "0xab1c5ed5da6d8118",
      "0xd807aa98a3030242",
      "0x12835b0145706fbe",
      "0x243185be4ee4b28c",
      "0x550c7dc3d5ffb4e2",
      "0x72be5d74f27b896f",
      "0x80deb1fe3b1696b1",
      "0x9bdc06a725c71235",
      "0xc19bf174cf692694",
      "0xe49b69c19ef14ad2",
      "0xefbe4786384f25e3",
      "0x0fc19dc68b8cd5b5",
      "0x240ca1cc77ac9c65",
      "0x2de92c6f592b0275",
      "0x4a7484aa6ea6e483",
      "0x5cb0a9dcbd41fbd4",
      "0x76f988da831153b5",
      "0x983e5152ee66dfab",
      "0xa831c66d2db43210",
      "0xb00327c898fb213f",
      "0xbf597fc7beef0ee4",
      "0xc6e00bf33da88fc2",
      "0xd5a79147930aa725",
      "0x06ca6351e003826f",
      "0x142929670a0e6e70",
      "0x27b70a8546d22ffc",
      "0x2e1b21385c26c926",
      "0x4d2c6dfc5ac42aed",
      "0x53380d139d95b3df",
      "0x650a73548baf63de",
      "0x766a0abb3c77b2a8",
      "0x81c2c92e47edaee6",
      "0x92722c851482353b",
      "0xa2bfe8a14cf10364",
      "0xa81a664bbc423001",
      "0xc24b8b70d0f89791",
      "0xc76c51a30654be30",
      "0xd192e819d6ef5218",
      "0xd69906245565a910",
      "0xf40e35855771202a",
      "0x106aa07032bbd1b8",
      "0x19a4c116b8d2d0c8",
      "0x1e376c085141ab53",
      "0x2748774cdf8eeb99",
      "0x34b0bcb5e19b48a8",
      "0x391c0cb3c5c95a63",
      "0x4ed8aa4ae3418acb",
      "0x5b9cca4f7763e373",
      "0x682e6ff3d6b2b8a3",
      "0x748f82ee5defb2fc",
      "0x78a5636f43172f60",
      "0x84c87814a1f0ab72",
      "0x8cc702081a6439ec",
      "0x90befffa23631e28",
      "0xa4506cebde82bde9",
      "0xbef9a3f7b2c67915",
      "0xc67178f2e372532b",
      "0xca273eceea26619c",
      "0xd186b8c721c0c207",
      "0xeada7dd6cde0eb1e",
      "0xf57d4f7fee6ed178",
      "0x06f067aa72176fba",
      "0x0a637dc5a2c898a6",
      "0x113f9804bef90dae",
      "0x1b710b35131c471b",
      "0x28db77f523047d84",
      "0x32caab7b40c72493",
      "0x3c9ebe0a15c9bebc",
      "0x431d67c49c100d4c",
      "0x4cc5d4becb3e42b6",
      "0x597f299cfc657e2a",
      "0x5fcb6fab3ad6faec",
      "0x6c44198c4a475817"
    ].map((n) => BigInt(n))))();
    SHA512_Kh = /* @__PURE__ */ (() => K512[0])();
    SHA512_Kl = /* @__PURE__ */ (() => K512[1])();
    SHA512_W_H = /* @__PURE__ */ new Uint32Array(80);
    SHA512_W_L = /* @__PURE__ */ new Uint32Array(80);
    SHA2_64B = class extends HashMD {
      constructor(outputLen) {
        super(128, outputLen, 16, false);
      }
      // prettier-ignore
      get() {
        const { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
        return [Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl];
      }
      // prettier-ignore
      set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl) {
        this.Ah = Ah | 0;
        this.Al = Al | 0;
        this.Bh = Bh | 0;
        this.Bl = Bl | 0;
        this.Ch = Ch | 0;
        this.Cl = Cl | 0;
        this.Dh = Dh | 0;
        this.Dl = Dl | 0;
        this.Eh = Eh | 0;
        this.El = El | 0;
        this.Fh = Fh | 0;
        this.Fl = Fl | 0;
        this.Gh = Gh | 0;
        this.Gl = Gl | 0;
        this.Hh = Hh | 0;
        this.Hl = Hl | 0;
      }
      process(view, offset) {
        for (let i = 0; i < 16; i++, offset += 4) {
          SHA512_W_H[i] = view.getUint32(offset);
          SHA512_W_L[i] = view.getUint32(offset += 4);
        }
        for (let i = 16; i < 80; i++) {
          const W15h = SHA512_W_H[i - 15] | 0;
          const W15l = SHA512_W_L[i - 15] | 0;
          const s0h = rotrSH(W15h, W15l, 1) ^ rotrSH(W15h, W15l, 8) ^ shrSH(W15h, W15l, 7);
          const s0l = rotrSL(W15h, W15l, 1) ^ rotrSL(W15h, W15l, 8) ^ shrSL(W15h, W15l, 7);
          const W2h = SHA512_W_H[i - 2] | 0;
          const W2l = SHA512_W_L[i - 2] | 0;
          const s1h = rotrSH(W2h, W2l, 19) ^ rotrBH(W2h, W2l, 61) ^ shrSH(W2h, W2l, 6);
          const s1l = rotrSL(W2h, W2l, 19) ^ rotrBL(W2h, W2l, 61) ^ shrSL(W2h, W2l, 6);
          const SUMl = add4L(s0l, s1l, SHA512_W_L[i - 7], SHA512_W_L[i - 16]);
          const SUMh = add4H(SUMl, s0h, s1h, SHA512_W_H[i - 7], SHA512_W_H[i - 16]);
          SHA512_W_H[i] = SUMh | 0;
          SHA512_W_L[i] = SUMl | 0;
        }
        let { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
        for (let i = 0; i < 80; i++) {
          const sigma1h = rotrSH(Eh, El, 14) ^ rotrSH(Eh, El, 18) ^ rotrBH(Eh, El, 41);
          const sigma1l = rotrSL(Eh, El, 14) ^ rotrSL(Eh, El, 18) ^ rotrBL(Eh, El, 41);
          const CHIh = Eh & Fh ^ ~Eh & Gh;
          const CHIl = El & Fl ^ ~El & Gl;
          const T1ll = add5L(Hl, sigma1l, CHIl, SHA512_Kl[i], SHA512_W_L[i]);
          const T1h = add5H(T1ll, Hh, sigma1h, CHIh, SHA512_Kh[i], SHA512_W_H[i]);
          const T1l = T1ll | 0;
          const sigma0h = rotrSH(Ah, Al, 28) ^ rotrBH(Ah, Al, 34) ^ rotrBH(Ah, Al, 39);
          const sigma0l = rotrSL(Ah, Al, 28) ^ rotrBL(Ah, Al, 34) ^ rotrBL(Ah, Al, 39);
          const MAJh = Ah & Bh ^ Ah & Ch ^ Bh & Ch;
          const MAJl = Al & Bl ^ Al & Cl ^ Bl & Cl;
          Hh = Gh | 0;
          Hl = Gl | 0;
          Gh = Fh | 0;
          Gl = Fl | 0;
          Fh = Eh | 0;
          Fl = El | 0;
          ({ h: Eh, l: El } = add(Dh | 0, Dl | 0, T1h | 0, T1l | 0));
          Dh = Ch | 0;
          Dl = Cl | 0;
          Ch = Bh | 0;
          Cl = Bl | 0;
          Bh = Ah | 0;
          Bl = Al | 0;
          const All = add3L(T1l, sigma0l, MAJl);
          Ah = add3H(All, T1h, sigma0h, MAJh);
          Al = All | 0;
        }
        ({ h: Ah, l: Al } = add(this.Ah | 0, this.Al | 0, Ah | 0, Al | 0));
        ({ h: Bh, l: Bl } = add(this.Bh | 0, this.Bl | 0, Bh | 0, Bl | 0));
        ({ h: Ch, l: Cl } = add(this.Ch | 0, this.Cl | 0, Ch | 0, Cl | 0));
        ({ h: Dh, l: Dl } = add(this.Dh | 0, this.Dl | 0, Dh | 0, Dl | 0));
        ({ h: Eh, l: El } = add(this.Eh | 0, this.El | 0, Eh | 0, El | 0));
        ({ h: Fh, l: Fl } = add(this.Fh | 0, this.Fl | 0, Fh | 0, Fl | 0));
        ({ h: Gh, l: Gl } = add(this.Gh | 0, this.Gl | 0, Gh | 0, Gl | 0));
        ({ h: Hh, l: Hl } = add(this.Hh | 0, this.Hl | 0, Hh | 0, Hl | 0));
        this.set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl);
      }
      roundClean() {
        clean(SHA512_W_H, SHA512_W_L);
      }
      destroy() {
        clean(this.buffer);
        this.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      }
    };
    _SHA512 = class extends SHA2_64B {
      Ah = SHA512_IV[0] | 0;
      Al = SHA512_IV[1] | 0;
      Bh = SHA512_IV[2] | 0;
      Bl = SHA512_IV[3] | 0;
      Ch = SHA512_IV[4] | 0;
      Cl = SHA512_IV[5] | 0;
      Dh = SHA512_IV[6] | 0;
      Dl = SHA512_IV[7] | 0;
      Eh = SHA512_IV[8] | 0;
      El = SHA512_IV[9] | 0;
      Fh = SHA512_IV[10] | 0;
      Fl = SHA512_IV[11] | 0;
      Gh = SHA512_IV[12] | 0;
      Gl = SHA512_IV[13] | 0;
      Hh = SHA512_IV[14] | 0;
      Hl = SHA512_IV[15] | 0;
      constructor() {
        super(64);
      }
    };
    _SHA384 = class extends SHA2_64B {
      Ah = SHA384_IV[0] | 0;
      Al = SHA384_IV[1] | 0;
      Bh = SHA384_IV[2] | 0;
      Bl = SHA384_IV[3] | 0;
      Ch = SHA384_IV[4] | 0;
      Cl = SHA384_IV[5] | 0;
      Dh = SHA384_IV[6] | 0;
      Dl = SHA384_IV[7] | 0;
      Eh = SHA384_IV[8] | 0;
      El = SHA384_IV[9] | 0;
      Fh = SHA384_IV[10] | 0;
      Fl = SHA384_IV[11] | 0;
      Gh = SHA384_IV[12] | 0;
      Gl = SHA384_IV[13] | 0;
      Hh = SHA384_IV[14] | 0;
      Hl = SHA384_IV[15] | 0;
      constructor() {
        super(48);
      }
    };
    T224_IV = /* @__PURE__ */ Uint32Array.from([
      2352822216,
      424955298,
      1944164710,
      2312950998,
      502970286,
      855612546,
      1738396948,
      1479516111,
      258812777,
      2077511080,
      2011393907,
      79989058,
      1067287976,
      1780299464,
      286451373,
      2446758561
    ]);
    T256_IV = /* @__PURE__ */ Uint32Array.from([
      573645204,
      4230739756,
      2673172387,
      3360449730,
      596883563,
      1867755857,
      2520282905,
      1497426621,
      2519219938,
      2827943907,
      3193839141,
      1401305490,
      721525244,
      746961066,
      246885852,
      2177182882
    ]);
    _SHA512_224 = class extends SHA2_64B {
      Ah = T224_IV[0] | 0;
      Al = T224_IV[1] | 0;
      Bh = T224_IV[2] | 0;
      Bl = T224_IV[3] | 0;
      Ch = T224_IV[4] | 0;
      Cl = T224_IV[5] | 0;
      Dh = T224_IV[6] | 0;
      Dl = T224_IV[7] | 0;
      Eh = T224_IV[8] | 0;
      El = T224_IV[9] | 0;
      Fh = T224_IV[10] | 0;
      Fl = T224_IV[11] | 0;
      Gh = T224_IV[12] | 0;
      Gl = T224_IV[13] | 0;
      Hh = T224_IV[14] | 0;
      Hl = T224_IV[15] | 0;
      constructor() {
        super(28);
      }
    };
    _SHA512_256 = class extends SHA2_64B {
      Ah = T256_IV[0] | 0;
      Al = T256_IV[1] | 0;
      Bh = T256_IV[2] | 0;
      Bl = T256_IV[3] | 0;
      Ch = T256_IV[4] | 0;
      Cl = T256_IV[5] | 0;
      Dh = T256_IV[6] | 0;
      Dl = T256_IV[7] | 0;
      Eh = T256_IV[8] | 0;
      El = T256_IV[9] | 0;
      Fh = T256_IV[10] | 0;
      Fl = T256_IV[11] | 0;
      Gh = T256_IV[12] | 0;
      Gl = T256_IV[13] | 0;
      Hh = T256_IV[14] | 0;
      Hl = T256_IV[15] | 0;
      constructor() {
        super(32);
      }
    };
    sha256 = /* @__PURE__ */ createHasher(
      () => new _SHA256(),
      /* @__PURE__ */ oidNist(1)
    );
    sha224 = /* @__PURE__ */ createHasher(
      () => new _SHA224(),
      /* @__PURE__ */ oidNist(4)
    );
    sha512 = /* @__PURE__ */ createHasher(
      () => new _SHA512(),
      /* @__PURE__ */ oidNist(3)
    );
    sha384 = /* @__PURE__ */ createHasher(
      () => new _SHA384(),
      /* @__PURE__ */ oidNist(2)
    );
    sha512_256 = /* @__PURE__ */ createHasher(
      () => new _SHA512_256(),
      /* @__PURE__ */ oidNist(6)
    );
    sha512_224 = /* @__PURE__ */ createHasher(
      () => new _SHA512_224(),
      /* @__PURE__ */ oidNist(5)
    );
  }
});

// node_modules/@noble/curves/utils.js
function abool(value, title = "") {
  if (typeof value !== "boolean") {
    const prefix = title && `"${title}" `;
    throw new Error(prefix + "expected boolean, got type=" + typeof value);
  }
  return value;
}
function abignumber(n) {
  if (typeof n === "bigint") {
    if (!isPosBig(n))
      throw new Error("positive bigint expected, got " + n);
  } else
    anumber(n);
  return n;
}
function asafenumber(value, title = "") {
  if (!Number.isSafeInteger(value)) {
    const prefix = title && `"${title}" `;
    throw new Error(prefix + "expected safe integer, got type=" + typeof value);
  }
}
function numberToHexUnpadded(num2) {
  const hex2 = abignumber(num2).toString(16);
  return hex2.length & 1 ? "0" + hex2 : hex2;
}
function hexToNumber(hex2) {
  if (typeof hex2 !== "string")
    throw new Error("hex string expected, got " + typeof hex2);
  return hex2 === "" ? _0n : BigInt("0x" + hex2);
}
function bytesToNumberBE(bytes2) {
  return hexToNumber(bytesToHex(bytes2));
}
function bytesToNumberLE(bytes2) {
  return hexToNumber(bytesToHex(copyBytes(abytes(bytes2)).reverse()));
}
function numberToBytesBE(n, len) {
  anumber(len);
  n = abignumber(n);
  const res = hexToBytes(n.toString(16).padStart(len * 2, "0"));
  if (res.length !== len)
    throw new Error("number too large");
  return res;
}
function numberToBytesLE(n, len) {
  return numberToBytesBE(n, len).reverse();
}
function copyBytes(bytes2) {
  return Uint8Array.from(bytes2);
}
function asciiToBytes(ascii) {
  return Uint8Array.from(ascii, (c, i) => {
    const charCode = c.charCodeAt(0);
    if (c.length !== 1 || charCode > 127) {
      throw new Error(`string contains non-ASCII character "${ascii[i]}" with code ${charCode} at position ${i}`);
    }
    return charCode;
  });
}
function inRange(n, min, max) {
  return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
}
function aInRange(title, n, min, max) {
  if (!inRange(n, min, max))
    throw new Error("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
}
function bitLen(n) {
  let len;
  for (len = 0; n > _0n; n >>= _1n, len += 1)
    ;
  return len;
}
function createHmacDrbg(hashLen, qByteLen, hmacFn) {
  anumber(hashLen, "hashLen");
  anumber(qByteLen, "qByteLen");
  if (typeof hmacFn !== "function")
    throw new Error("hmacFn must be a function");
  const u8n = (len) => new Uint8Array(len);
  const NULL = Uint8Array.of();
  const byte0 = Uint8Array.of(0);
  const byte1 = Uint8Array.of(1);
  const _maxDrbgIters = 1e3;
  let v = u8n(hashLen);
  let k = u8n(hashLen);
  let i = 0;
  const reset = () => {
    v.fill(1);
    k.fill(0);
    i = 0;
  };
  const h = (...msgs) => hmacFn(k, concatBytes(v, ...msgs));
  const reseed = (seed = NULL) => {
    k = h(byte0, seed);
    v = h();
    if (seed.length === 0)
      return;
    k = h(byte1, seed);
    v = h();
  };
  const gen = () => {
    if (i++ >= _maxDrbgIters)
      throw new Error("drbg: tried max amount of iterations");
    let len = 0;
    const out = [];
    while (len < qByteLen) {
      v = h();
      const sl = v.slice();
      out.push(sl);
      len += v.length;
    }
    return concatBytes(...out);
  };
  const genUntil = (seed, pred) => {
    reset();
    reseed(seed);
    let res = void 0;
    while (!(res = pred(gen())))
      reseed();
    reset();
    return res;
  };
  return genUntil;
}
function validateObject(object, fields = {}, optFields = {}) {
  if (!object || typeof object !== "object")
    throw new Error("expected valid options object");
  function checkField(fieldName, expectedType, isOpt) {
    const val = object[fieldName];
    if (isOpt && val === void 0)
      return;
    const current = typeof val;
    if (current !== expectedType || val === null)
      throw new Error(`param "${fieldName}" is invalid: expected ${expectedType}, got ${current}`);
  }
  const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
  iter(fields, false);
  iter(optFields, true);
}
function memoized(fn) {
  const map = /* @__PURE__ */ new WeakMap();
  return (arg, ...args) => {
    const val = map.get(arg);
    if (val !== void 0)
      return val;
    const computed = fn(arg, ...args);
    map.set(arg, computed);
    return computed;
  };
}
var _0n, _1n, isPosBig, bitMask;
var init_utils2 = __esm({
  "node_modules/@noble/curves/utils.js"() {
    init_utils();
    init_utils();
    _0n = /* @__PURE__ */ BigInt(0);
    _1n = /* @__PURE__ */ BigInt(1);
    isPosBig = (n) => typeof n === "bigint" && _0n <= n;
    bitMask = (n) => (_1n << BigInt(n)) - _1n;
  }
});

// node_modules/@noble/curves/abstract/modular.js
function mod(a, b) {
  const result = a % b;
  return result >= _0n2 ? result : b + result;
}
function pow2(x, power, modulo) {
  let res = x;
  while (power-- > _0n2) {
    res *= res;
    res %= modulo;
  }
  return res;
}
function invert(number, modulo) {
  if (number === _0n2)
    throw new Error("invert: expected non-zero number");
  if (modulo <= _0n2)
    throw new Error("invert: expected positive modulus, got " + modulo);
  let a = mod(number, modulo);
  let b = modulo;
  let x = _0n2, y = _1n2, u = _1n2, v = _0n2;
  while (a !== _0n2) {
    const q = b / a;
    const r = b % a;
    const m = x - u * q;
    const n = y - v * q;
    b = a, a = r, x = u, y = v, u = m, v = n;
  }
  const gcd2 = b;
  if (gcd2 !== _1n2)
    throw new Error("invert: does not exist");
  return mod(x, modulo);
}
function assertIsSquare(Fp, root, n) {
  if (!Fp.eql(Fp.sqr(root), n))
    throw new Error("Cannot find square root");
}
function sqrt3mod4(Fp, n) {
  const p1div4 = (Fp.ORDER + _1n2) / _4n;
  const root = Fp.pow(n, p1div4);
  assertIsSquare(Fp, root, n);
  return root;
}
function sqrt5mod8(Fp, n) {
  const p5div8 = (Fp.ORDER - _5n) / _8n;
  const n2 = Fp.mul(n, _2n);
  const v = Fp.pow(n2, p5div8);
  const nv = Fp.mul(n, v);
  const i = Fp.mul(Fp.mul(nv, _2n), v);
  const root = Fp.mul(nv, Fp.sub(i, Fp.ONE));
  assertIsSquare(Fp, root, n);
  return root;
}
function sqrt9mod16(P) {
  const Fp_ = Field(P);
  const tn = tonelliShanks(P);
  const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
  const c2 = tn(Fp_, c1);
  const c3 = tn(Fp_, Fp_.neg(c1));
  const c4 = (P + _7n) / _16n;
  return (Fp, n) => {
    let tv1 = Fp.pow(n, c4);
    let tv2 = Fp.mul(tv1, c1);
    const tv3 = Fp.mul(tv1, c2);
    const tv4 = Fp.mul(tv1, c3);
    const e1 = Fp.eql(Fp.sqr(tv2), n);
    const e2 = Fp.eql(Fp.sqr(tv3), n);
    tv1 = Fp.cmov(tv1, tv2, e1);
    tv2 = Fp.cmov(tv4, tv3, e2);
    const e3 = Fp.eql(Fp.sqr(tv2), n);
    const root = Fp.cmov(tv1, tv2, e3);
    assertIsSquare(Fp, root, n);
    return root;
  };
}
function tonelliShanks(P) {
  if (P < _3n)
    throw new Error("sqrt is not defined for small field");
  let Q = P - _1n2;
  let S = 0;
  while (Q % _2n === _0n2) {
    Q /= _2n;
    S++;
  }
  let Z = _2n;
  const _Fp = Field(P);
  while (FpLegendre(_Fp, Z) === 1) {
    if (Z++ > 1e3)
      throw new Error("Cannot find square root: probably non-prime P");
  }
  if (S === 1)
    return sqrt3mod4;
  let cc = _Fp.pow(Z, Q);
  const Q1div2 = (Q + _1n2) / _2n;
  return function tonelliSlow(Fp, n) {
    if (Fp.is0(n))
      return n;
    if (FpLegendre(Fp, n) !== 1)
      throw new Error("Cannot find square root");
    let M = S;
    let c = Fp.mul(Fp.ONE, cc);
    let t = Fp.pow(n, Q);
    let R = Fp.pow(n, Q1div2);
    while (!Fp.eql(t, Fp.ONE)) {
      if (Fp.is0(t))
        return Fp.ZERO;
      let i = 1;
      let t_tmp = Fp.sqr(t);
      while (!Fp.eql(t_tmp, Fp.ONE)) {
        i++;
        t_tmp = Fp.sqr(t_tmp);
        if (i === M)
          throw new Error("Cannot find square root");
      }
      const exponent = _1n2 << BigInt(M - i - 1);
      const b = Fp.pow(c, exponent);
      M = i;
      c = Fp.sqr(b);
      t = Fp.mul(t, c);
      R = Fp.mul(R, b);
    }
    return R;
  };
}
function FpSqrt(P) {
  if (P % _4n === _3n)
    return sqrt3mod4;
  if (P % _8n === _5n)
    return sqrt5mod8;
  if (P % _16n === _9n)
    return sqrt9mod16(P);
  return tonelliShanks(P);
}
function validateField(field) {
  const initial = {
    ORDER: "bigint",
    BYTES: "number",
    BITS: "number"
  };
  const opts = FIELD_FIELDS.reduce((map, val) => {
    map[val] = "function";
    return map;
  }, initial);
  validateObject(field, opts);
  return field;
}
function FpPow(Fp, num2, power) {
  if (power < _0n2)
    throw new Error("invalid exponent, negatives unsupported");
  if (power === _0n2)
    return Fp.ONE;
  if (power === _1n2)
    return num2;
  let p = Fp.ONE;
  let d = num2;
  while (power > _0n2) {
    if (power & _1n2)
      p = Fp.mul(p, d);
    d = Fp.sqr(d);
    power >>= _1n2;
  }
  return p;
}
function FpInvertBatch(Fp, nums, passZero = false) {
  const inverted = new Array(nums.length).fill(passZero ? Fp.ZERO : void 0);
  const multipliedAcc = nums.reduce((acc, num2, i) => {
    if (Fp.is0(num2))
      return acc;
    inverted[i] = acc;
    return Fp.mul(acc, num2);
  }, Fp.ONE);
  const invertedAcc = Fp.inv(multipliedAcc);
  nums.reduceRight((acc, num2, i) => {
    if (Fp.is0(num2))
      return acc;
    inverted[i] = Fp.mul(acc, inverted[i]);
    return Fp.mul(acc, num2);
  }, invertedAcc);
  return inverted;
}
function FpLegendre(Fp, n) {
  const p1mod2 = (Fp.ORDER - _1n2) / _2n;
  const powered = Fp.pow(n, p1mod2);
  const yes = Fp.eql(powered, Fp.ONE);
  const zero = Fp.eql(powered, Fp.ZERO);
  const no = Fp.eql(powered, Fp.neg(Fp.ONE));
  if (!yes && !zero && !no)
    throw new Error("invalid Legendre symbol result");
  return yes ? 1 : zero ? 0 : -1;
}
function nLength(n, nBitLength) {
  if (nBitLength !== void 0)
    anumber(nBitLength);
  const _nBitLength = nBitLength !== void 0 ? nBitLength : n.toString(2).length;
  const nByteLength = Math.ceil(_nBitLength / 8);
  return { nBitLength: _nBitLength, nByteLength };
}
function Field(ORDER, opts = {}) {
  return new _Field(ORDER, opts);
}
function getFieldBytesLength(fieldOrder) {
  if (typeof fieldOrder !== "bigint")
    throw new Error("field order must be bigint");
  const bitLength = fieldOrder.toString(2).length;
  return Math.ceil(bitLength / 8);
}
function getMinHashLength(fieldOrder) {
  const length = getFieldBytesLength(fieldOrder);
  return length + Math.ceil(length / 2);
}
function mapHashToField(key, fieldOrder, isLE3 = false) {
  abytes(key);
  const len = key.length;
  const fieldLen = getFieldBytesLength(fieldOrder);
  const minLen = getMinHashLength(fieldOrder);
  if (len < 16 || len < minLen || len > 1024)
    throw new Error("expected " + minLen + "-1024 bytes of input, got " + len);
  const num2 = isLE3 ? bytesToNumberLE(key) : bytesToNumberBE(key);
  const reduced = mod(num2, fieldOrder - _1n2) + _1n2;
  return isLE3 ? numberToBytesLE(reduced, fieldLen) : numberToBytesBE(reduced, fieldLen);
}
var _0n2, _1n2, _2n, _3n, _4n, _5n, _7n, _8n, _9n, _16n, FIELD_FIELDS, _Field;
var init_modular = __esm({
  "node_modules/@noble/curves/abstract/modular.js"() {
    init_utils2();
    _0n2 = /* @__PURE__ */ BigInt(0);
    _1n2 = /* @__PURE__ */ BigInt(1);
    _2n = /* @__PURE__ */ BigInt(2);
    _3n = /* @__PURE__ */ BigInt(3);
    _4n = /* @__PURE__ */ BigInt(4);
    _5n = /* @__PURE__ */ BigInt(5);
    _7n = /* @__PURE__ */ BigInt(7);
    _8n = /* @__PURE__ */ BigInt(8);
    _9n = /* @__PURE__ */ BigInt(9);
    _16n = /* @__PURE__ */ BigInt(16);
    FIELD_FIELDS = [
      "create",
      "isValid",
      "is0",
      "neg",
      "inv",
      "sqrt",
      "sqr",
      "eql",
      "add",
      "sub",
      "mul",
      "pow",
      "div",
      "addN",
      "subN",
      "mulN",
      "sqrN"
    ];
    _Field = class {
      ORDER;
      BITS;
      BYTES;
      isLE;
      ZERO = _0n2;
      ONE = _1n2;
      _lengths;
      _sqrt;
      // cached sqrt
      _mod;
      constructor(ORDER, opts = {}) {
        if (ORDER <= _0n2)
          throw new Error("invalid field: expected ORDER > 0, got " + ORDER);
        let _nbitLength = void 0;
        this.isLE = false;
        if (opts != null && typeof opts === "object") {
          if (typeof opts.BITS === "number")
            _nbitLength = opts.BITS;
          if (typeof opts.sqrt === "function")
            this.sqrt = opts.sqrt;
          if (typeof opts.isLE === "boolean")
            this.isLE = opts.isLE;
          if (opts.allowedLengths)
            this._lengths = opts.allowedLengths?.slice();
          if (typeof opts.modFromBytes === "boolean")
            this._mod = opts.modFromBytes;
        }
        const { nBitLength, nByteLength } = nLength(ORDER, _nbitLength);
        if (nByteLength > 2048)
          throw new Error("invalid field: expected ORDER of <= 2048 bytes");
        this.ORDER = ORDER;
        this.BITS = nBitLength;
        this.BYTES = nByteLength;
        this._sqrt = void 0;
        Object.preventExtensions(this);
      }
      create(num2) {
        return mod(num2, this.ORDER);
      }
      isValid(num2) {
        if (typeof num2 !== "bigint")
          throw new Error("invalid field element: expected bigint, got " + typeof num2);
        return _0n2 <= num2 && num2 < this.ORDER;
      }
      is0(num2) {
        return num2 === _0n2;
      }
      // is valid and invertible
      isValidNot0(num2) {
        return !this.is0(num2) && this.isValid(num2);
      }
      isOdd(num2) {
        return (num2 & _1n2) === _1n2;
      }
      neg(num2) {
        return mod(-num2, this.ORDER);
      }
      eql(lhs, rhs) {
        return lhs === rhs;
      }
      sqr(num2) {
        return mod(num2 * num2, this.ORDER);
      }
      add(lhs, rhs) {
        return mod(lhs + rhs, this.ORDER);
      }
      sub(lhs, rhs) {
        return mod(lhs - rhs, this.ORDER);
      }
      mul(lhs, rhs) {
        return mod(lhs * rhs, this.ORDER);
      }
      pow(num2, power) {
        return FpPow(this, num2, power);
      }
      div(lhs, rhs) {
        return mod(lhs * invert(rhs, this.ORDER), this.ORDER);
      }
      // Same as above, but doesn't normalize
      sqrN(num2) {
        return num2 * num2;
      }
      addN(lhs, rhs) {
        return lhs + rhs;
      }
      subN(lhs, rhs) {
        return lhs - rhs;
      }
      mulN(lhs, rhs) {
        return lhs * rhs;
      }
      inv(num2) {
        return invert(num2, this.ORDER);
      }
      sqrt(num2) {
        if (!this._sqrt)
          this._sqrt = FpSqrt(this.ORDER);
        return this._sqrt(this, num2);
      }
      toBytes(num2) {
        return this.isLE ? numberToBytesLE(num2, this.BYTES) : numberToBytesBE(num2, this.BYTES);
      }
      fromBytes(bytes2, skipValidation = false) {
        abytes(bytes2);
        const { _lengths: allowedLengths, BYTES, isLE: isLE3, ORDER, _mod: modFromBytes } = this;
        if (allowedLengths) {
          if (!allowedLengths.includes(bytes2.length) || bytes2.length > BYTES) {
            throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes2.length);
          }
          const padded = new Uint8Array(BYTES);
          padded.set(bytes2, isLE3 ? 0 : padded.length - bytes2.length);
          bytes2 = padded;
        }
        if (bytes2.length !== BYTES)
          throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes2.length);
        let scalar = isLE3 ? bytesToNumberLE(bytes2) : bytesToNumberBE(bytes2);
        if (modFromBytes)
          scalar = mod(scalar, ORDER);
        if (!skipValidation) {
          if (!this.isValid(scalar))
            throw new Error("invalid field element: outside of range 0..ORDER");
        }
        return scalar;
      }
      // TODO: we don't need it here, move out to separate fn
      invertBatch(lst) {
        return FpInvertBatch(this, lst);
      }
      // We can't move this out because Fp6, Fp12 implement it
      // and it's unclear what to return in there.
      cmov(a, b, condition) {
        return condition ? b : a;
      }
    };
  }
});

// node_modules/@noble/curves/abstract/curve.js
function negateCt(condition, item) {
  const neg = item.negate();
  return condition ? neg : item;
}
function normalizeZ(c, points) {
  const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
  return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
}
function validateW(W, bits) {
  if (!Number.isSafeInteger(W) || W <= 0 || W > bits)
    throw new Error("invalid window size, expected [1.." + bits + "], got W=" + W);
}
function calcWOpts(W, scalarBits) {
  validateW(W, scalarBits);
  const windows = Math.ceil(scalarBits / W) + 1;
  const windowSize = 2 ** (W - 1);
  const maxNumber = 2 ** W;
  const mask = bitMask(W);
  const shiftBy = BigInt(W);
  return { windows, windowSize, mask, maxNumber, shiftBy };
}
function calcOffsets(n, window, wOpts) {
  const { windowSize, mask, maxNumber, shiftBy } = wOpts;
  let wbits = Number(n & mask);
  let nextN = n >> shiftBy;
  if (wbits > windowSize) {
    wbits -= maxNumber;
    nextN += _1n3;
  }
  const offsetStart = window * windowSize;
  const offset = offsetStart + Math.abs(wbits) - 1;
  const isZero = wbits === 0;
  const isNeg = wbits < 0;
  const isNegF = window % 2 !== 0;
  const offsetF = offsetStart;
  return { nextN, offset, isZero, isNeg, isNegF, offsetF };
}
function getW(P) {
  return pointWindowSizes.get(P) || 1;
}
function assert0(n) {
  if (n !== _0n3)
    throw new Error("invalid wNAF");
}
function mulEndoUnsafe(Point, point, k1, k2) {
  let acc = point;
  let p1 = Point.ZERO;
  let p2 = Point.ZERO;
  while (k1 > _0n3 || k2 > _0n3) {
    if (k1 & _1n3)
      p1 = p1.add(acc);
    if (k2 & _1n3)
      p2 = p2.add(acc);
    acc = acc.double();
    k1 >>= _1n3;
    k2 >>= _1n3;
  }
  return { p1, p2 };
}
function createField(order, field, isLE3) {
  if (field) {
    if (field.ORDER !== order)
      throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
    validateField(field);
    return field;
  } else {
    return Field(order, { isLE: isLE3 });
  }
}
function createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
  if (FpFnLE === void 0)
    FpFnLE = type === "edwards";
  if (!CURVE || typeof CURVE !== "object")
    throw new Error(`expected valid ${type} CURVE object`);
  for (const p of ["p", "n", "h"]) {
    const val = CURVE[p];
    if (!(typeof val === "bigint" && val > _0n3))
      throw new Error(`CURVE.${p} must be positive bigint`);
  }
  const Fp = createField(CURVE.p, curveOpts.Fp, FpFnLE);
  const Fn = createField(CURVE.n, curveOpts.Fn, FpFnLE);
  const _b = type === "weierstrass" ? "b" : "d";
  const params = ["Gx", "Gy", "a", _b];
  for (const p of params) {
    if (!Fp.isValid(CURVE[p]))
      throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
  }
  CURVE = Object.freeze(Object.assign({}, CURVE));
  return { CURVE, Fp, Fn };
}
function createKeygen(randomSecretKey, getPublicKey) {
  return function keygen(seed) {
    const secretKey = randomSecretKey(seed);
    return { secretKey, publicKey: getPublicKey(secretKey) };
  };
}
var _0n3, _1n3, pointPrecomputes, pointWindowSizes, wNAF;
var init_curve = __esm({
  "node_modules/@noble/curves/abstract/curve.js"() {
    init_utils2();
    init_modular();
    _0n3 = /* @__PURE__ */ BigInt(0);
    _1n3 = /* @__PURE__ */ BigInt(1);
    pointPrecomputes = /* @__PURE__ */ new WeakMap();
    pointWindowSizes = /* @__PURE__ */ new WeakMap();
    wNAF = class {
      BASE;
      ZERO;
      Fn;
      bits;
      // Parametrized with a given Point class (not individual point)
      constructor(Point, bits) {
        this.BASE = Point.BASE;
        this.ZERO = Point.ZERO;
        this.Fn = Point.Fn;
        this.bits = bits;
      }
      // non-const time multiplication ladder
      _unsafeLadder(elm, n, p = this.ZERO) {
        let d = elm;
        while (n > _0n3) {
          if (n & _1n3)
            p = p.add(d);
          d = d.double();
          n >>= _1n3;
        }
        return p;
      }
      /**
       * Creates a wNAF precomputation window. Used for caching.
       * Default window size is set by `utils.precompute()` and is equal to 8.
       * Number of precomputed points depends on the curve size:
       * 2^(𝑊−1) * (Math.ceil(𝑛 / 𝑊) + 1), where:
       * - 𝑊 is the window size
       * - 𝑛 is the bitlength of the curve order.
       * For a 256-bit curve and window size 8, the number of precomputed points is 128 * 33 = 4224.
       * @param point Point instance
       * @param W window size
       * @returns precomputed point tables flattened to a single array
       */
      precomputeWindow(point, W) {
        const { windows, windowSize } = calcWOpts(W, this.bits);
        const points = [];
        let p = point;
        let base = p;
        for (let window = 0; window < windows; window++) {
          base = p;
          points.push(base);
          for (let i = 1; i < windowSize; i++) {
            base = base.add(p);
            points.push(base);
          }
          p = base.double();
        }
        return points;
      }
      /**
       * Implements ec multiplication using precomputed tables and w-ary non-adjacent form.
       * More compact implementation:
       * https://github.com/paulmillr/noble-secp256k1/blob/47cb1669b6e506ad66b35fe7d76132ae97465da2/index.ts#L502-L541
       * @returns real and fake (for const-time) points
       */
      wNAF(W, precomputes, n) {
        if (!this.Fn.isValid(n))
          throw new Error("invalid scalar");
        let p = this.ZERO;
        let f = this.BASE;
        const wo = calcWOpts(W, this.bits);
        for (let window = 0; window < wo.windows; window++) {
          const { nextN, offset, isZero, isNeg, isNegF, offsetF } = calcOffsets(n, window, wo);
          n = nextN;
          if (isZero) {
            f = f.add(negateCt(isNegF, precomputes[offsetF]));
          } else {
            p = p.add(negateCt(isNeg, precomputes[offset]));
          }
        }
        assert0(n);
        return { p, f };
      }
      /**
       * Implements ec unsafe (non const-time) multiplication using precomputed tables and w-ary non-adjacent form.
       * @param acc accumulator point to add result of multiplication
       * @returns point
       */
      wNAFUnsafe(W, precomputes, n, acc = this.ZERO) {
        const wo = calcWOpts(W, this.bits);
        for (let window = 0; window < wo.windows; window++) {
          if (n === _0n3)
            break;
          const { nextN, offset, isZero, isNeg } = calcOffsets(n, window, wo);
          n = nextN;
          if (isZero) {
            continue;
          } else {
            const item = precomputes[offset];
            acc = acc.add(isNeg ? item.negate() : item);
          }
        }
        assert0(n);
        return acc;
      }
      getPrecomputes(W, point, transform) {
        let comp = pointPrecomputes.get(point);
        if (!comp) {
          comp = this.precomputeWindow(point, W);
          if (W !== 1) {
            if (typeof transform === "function")
              comp = transform(comp);
            pointPrecomputes.set(point, comp);
          }
        }
        return comp;
      }
      cached(point, scalar, transform) {
        const W = getW(point);
        return this.wNAF(W, this.getPrecomputes(W, point, transform), scalar);
      }
      unsafe(point, scalar, transform, prev) {
        const W = getW(point);
        if (W === 1)
          return this._unsafeLadder(point, scalar, prev);
        return this.wNAFUnsafe(W, this.getPrecomputes(W, point, transform), scalar, prev);
      }
      // We calculate precomputes for elliptic curve point multiplication
      // using windowed method. This specifies window size and
      // stores precomputed values. Usually only base point would be precomputed.
      createCache(P, W) {
        validateW(W, this.bits);
        pointWindowSizes.set(P, W);
        pointPrecomputes.delete(P);
      }
      hasCache(elm) {
        return getW(elm) !== 1;
      }
    };
  }
});

// node_modules/@noble/curves/abstract/hash-to-curve.js
function i2osp(value, length) {
  asafenumber(value);
  asafenumber(length);
  if (value < 0 || value >= 1 << 8 * length)
    throw new Error("invalid I2OSP input: " + value);
  const res = Array.from({ length }).fill(0);
  for (let i = length - 1; i >= 0; i--) {
    res[i] = value & 255;
    value >>>= 8;
  }
  return new Uint8Array(res);
}
function strxor(a, b) {
  const arr = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) {
    arr[i] = a[i] ^ b[i];
  }
  return arr;
}
function normDST(DST) {
  if (!isBytes(DST) && typeof DST !== "string")
    throw new Error("DST must be Uint8Array or ascii string");
  return typeof DST === "string" ? asciiToBytes(DST) : DST;
}
function expand_message_xmd(msg, DST, lenInBytes, H) {
  abytes(msg);
  asafenumber(lenInBytes);
  DST = normDST(DST);
  if (DST.length > 255)
    DST = H(concatBytes(asciiToBytes("H2C-OVERSIZE-DST-"), DST));
  const { outputLen: b_in_bytes, blockLen: r_in_bytes } = H;
  const ell = Math.ceil(lenInBytes / b_in_bytes);
  if (lenInBytes > 65535 || ell > 255)
    throw new Error("expand_message_xmd: invalid lenInBytes");
  const DST_prime = concatBytes(DST, i2osp(DST.length, 1));
  const Z_pad = i2osp(0, r_in_bytes);
  const l_i_b_str = i2osp(lenInBytes, 2);
  const b = new Array(ell);
  const b_0 = H(concatBytes(Z_pad, msg, l_i_b_str, i2osp(0, 1), DST_prime));
  b[0] = H(concatBytes(b_0, i2osp(1, 1), DST_prime));
  for (let i = 1; i <= ell; i++) {
    const args = [strxor(b_0, b[i - 1]), i2osp(i + 1, 1), DST_prime];
    b[i] = H(concatBytes(...args));
  }
  const pseudo_random_bytes = concatBytes(...b);
  return pseudo_random_bytes.slice(0, lenInBytes);
}
function expand_message_xof(msg, DST, lenInBytes, k, H) {
  abytes(msg);
  asafenumber(lenInBytes);
  DST = normDST(DST);
  if (DST.length > 255) {
    const dkLen = Math.ceil(2 * k / 8);
    DST = H.create({ dkLen }).update(asciiToBytes("H2C-OVERSIZE-DST-")).update(DST).digest();
  }
  if (lenInBytes > 65535 || DST.length > 255)
    throw new Error("expand_message_xof: invalid lenInBytes");
  return H.create({ dkLen: lenInBytes }).update(msg).update(i2osp(lenInBytes, 2)).update(DST).update(i2osp(DST.length, 1)).digest();
}
function hash_to_field(msg, count, options) {
  validateObject(options, {
    p: "bigint",
    m: "number",
    k: "number",
    hash: "function"
  });
  const { p, k, m, hash, expand: expand2, DST } = options;
  asafenumber(hash.outputLen, "valid hash");
  abytes(msg);
  asafenumber(count);
  const log2p = p.toString(2).length;
  const L = Math.ceil((log2p + k) / 8);
  const len_in_bytes = count * m * L;
  let prb;
  if (expand2 === "xmd") {
    prb = expand_message_xmd(msg, DST, len_in_bytes, hash);
  } else if (expand2 === "xof") {
    prb = expand_message_xof(msg, DST, len_in_bytes, k, hash);
  } else if (expand2 === "_internal_pass") {
    prb = msg;
  } else {
    throw new Error('expand must be "xmd" or "xof"');
  }
  const u = new Array(count);
  for (let i = 0; i < count; i++) {
    const e = new Array(m);
    for (let j = 0; j < m; j++) {
      const elm_offset = L * (j + i * m);
      const tv = prb.subarray(elm_offset, elm_offset + L);
      e[j] = mod(os2ip(tv), p);
    }
    u[i] = e;
  }
  return u;
}
function isogenyMap(field, map) {
  const coeff = map.map((i) => Array.from(i).reverse());
  return (x, y) => {
    const [xn, xd, yn, yd] = coeff.map((val) => val.reduce((acc, i) => field.add(field.mul(acc, x), i)));
    const [xd_inv, yd_inv] = FpInvertBatch(field, [xd, yd], true);
    x = field.mul(xn, xd_inv);
    y = field.mul(y, field.mul(yn, yd_inv));
    return { x, y };
  };
}
function createHasher2(Point, mapToCurve, defaults) {
  if (typeof mapToCurve !== "function")
    throw new Error("mapToCurve() must be defined");
  function map(num2) {
    return Point.fromAffine(mapToCurve(num2));
  }
  function clear(initial) {
    const P = initial.clearCofactor();
    if (P.equals(Point.ZERO))
      return Point.ZERO;
    P.assertValidity();
    return P;
  }
  return {
    defaults: Object.freeze(defaults),
    Point,
    hashToCurve(msg, options) {
      const opts = Object.assign({}, defaults, options);
      const u = hash_to_field(msg, 2, opts);
      const u0 = map(u[0]);
      const u1 = map(u[1]);
      return clear(u0.add(u1));
    },
    encodeToCurve(msg, options) {
      const optsDst = defaults.encodeDST ? { DST: defaults.encodeDST } : {};
      const opts = Object.assign({}, defaults, optsDst, options);
      const u = hash_to_field(msg, 1, opts);
      const u0 = map(u[0]);
      return clear(u0);
    },
    /** See {@link H2CHasher} */
    mapToCurve(scalars) {
      if (defaults.m === 1) {
        if (typeof scalars !== "bigint")
          throw new Error("expected bigint (m=1)");
        return clear(map([scalars]));
      }
      if (!Array.isArray(scalars))
        throw new Error("expected array of bigints");
      for (const i of scalars)
        if (typeof i !== "bigint")
          throw new Error("expected array of bigints");
      return clear(map(scalars));
    },
    // hash_to_scalar can produce 0: https://www.rfc-editor.org/errata/eid8393
    // RFC 9380, draft-irtf-cfrg-bbs-signatures-08
    hashToScalar(msg, options) {
      const N = Point.Fn.ORDER;
      const opts = Object.assign({}, defaults, { p: N, m: 1, DST: _DST_scalar }, options);
      return hash_to_field(msg, 1, opts)[0][0];
    }
  };
}
var os2ip, _DST_scalar;
var init_hash_to_curve = __esm({
  "node_modules/@noble/curves/abstract/hash-to-curve.js"() {
    init_utils2();
    init_modular();
    os2ip = bytesToNumberBE;
    _DST_scalar = asciiToBytes("HashToScalar-");
  }
});

// node_modules/@noble/hashes/hmac.js
var hmac_exports = {};
__export(hmac_exports, {
  _HMAC: () => _HMAC,
  hmac: () => hmac
});
var _HMAC, hmac;
var init_hmac = __esm({
  "node_modules/@noble/hashes/hmac.js"() {
    init_utils();
    _HMAC = class {
      oHash;
      iHash;
      blockLen;
      outputLen;
      finished = false;
      destroyed = false;
      constructor(hash, key) {
        ahash(hash);
        abytes(key, void 0, "key");
        this.iHash = hash.create();
        if (typeof this.iHash.update !== "function")
          throw new Error("Expected instance of class which extends utils.Hash");
        this.blockLen = this.iHash.blockLen;
        this.outputLen = this.iHash.outputLen;
        const blockLen = this.blockLen;
        const pad = new Uint8Array(blockLen);
        pad.set(key.length > blockLen ? hash.create().update(key).digest() : key);
        for (let i = 0; i < pad.length; i++)
          pad[i] ^= 54;
        this.iHash.update(pad);
        this.oHash = hash.create();
        for (let i = 0; i < pad.length; i++)
          pad[i] ^= 54 ^ 92;
        this.oHash.update(pad);
        clean(pad);
      }
      update(buf) {
        aexists(this);
        this.iHash.update(buf);
        return this;
      }
      digestInto(out) {
        aexists(this);
        abytes(out, this.outputLen, "output");
        this.finished = true;
        this.iHash.digestInto(out);
        this.oHash.update(out);
        this.oHash.digestInto(out);
        this.destroy();
      }
      digest() {
        const out = new Uint8Array(this.oHash.outputLen);
        this.digestInto(out);
        return out;
      }
      _cloneInto(to) {
        to ||= Object.create(Object.getPrototypeOf(this), {});
        const { oHash, iHash, finished, destroyed, blockLen, outputLen } = this;
        to = to;
        to.finished = finished;
        to.destroyed = destroyed;
        to.blockLen = blockLen;
        to.outputLen = outputLen;
        to.oHash = oHash._cloneInto(to.oHash);
        to.iHash = iHash._cloneInto(to.iHash);
        return to;
      }
      clone() {
        return this._cloneInto();
      }
      destroy() {
        this.destroyed = true;
        this.oHash.destroy();
        this.iHash.destroy();
      }
    };
    hmac = (hash, key, message) => new _HMAC(hash, key).update(message).digest();
    hmac.create = (hash, key) => new _HMAC(hash, key);
  }
});

// node_modules/@noble/curves/abstract/weierstrass.js
function _splitEndoScalar(k, basis, n) {
  const [[a1, b1], [a2, b2]] = basis;
  const c1 = divNearest(b2 * k, n);
  const c2 = divNearest(-b1 * k, n);
  let k1 = k - c1 * a1 - c2 * a2;
  let k2 = -c1 * b1 - c2 * b2;
  const k1neg = k1 < _0n4;
  const k2neg = k2 < _0n4;
  if (k1neg)
    k1 = -k1;
  if (k2neg)
    k2 = -k2;
  const MAX_NUM = bitMask(Math.ceil(bitLen(n) / 2)) + _1n4;
  if (k1 < _0n4 || k1 >= MAX_NUM || k2 < _0n4 || k2 >= MAX_NUM) {
    throw new Error("splitScalar (endomorphism): failed, k=" + k);
  }
  return { k1neg, k1, k2neg, k2 };
}
function validateSigFormat(format) {
  if (!["compact", "recovered", "der"].includes(format))
    throw new Error('Signature format must be "compact", "recovered", or "der"');
  return format;
}
function validateSigOpts(opts, def) {
  const optsn = {};
  for (let optName of Object.keys(def)) {
    optsn[optName] = opts[optName] === void 0 ? def[optName] : opts[optName];
  }
  abool(optsn.lowS, "lowS");
  abool(optsn.prehash, "prehash");
  if (optsn.format !== void 0)
    validateSigFormat(optsn.format);
  return optsn;
}
function weierstrass(params, extraOpts = {}) {
  const validated = createCurveFields("weierstrass", params, extraOpts);
  const { Fp, Fn } = validated;
  let CURVE = validated.CURVE;
  const { h: cofactor, n: CURVE_ORDER } = CURVE;
  validateObject(extraOpts, {}, {
    allowInfinityPoint: "boolean",
    clearCofactor: "function",
    isTorsionFree: "function",
    fromBytes: "function",
    toBytes: "function",
    endo: "object"
  });
  const { endo } = extraOpts;
  if (endo) {
    if (!Fp.is0(CURVE.a) || typeof endo.beta !== "bigint" || !Array.isArray(endo.basises)) {
      throw new Error('invalid endo: expected "beta": bigint and "basises": array');
    }
  }
  const lengths = getWLengths(Fp, Fn);
  function assertCompressionIsSupported() {
    if (!Fp.isOdd)
      throw new Error("compression is not supported: Field does not have .isOdd()");
  }
  function pointToBytes2(_c, point, isCompressed) {
    const { x, y } = point.toAffine();
    const bx = Fp.toBytes(x);
    abool(isCompressed, "isCompressed");
    if (isCompressed) {
      assertCompressionIsSupported();
      const hasEvenY = !Fp.isOdd(y);
      return concatBytes(pprefix(hasEvenY), bx);
    } else {
      return concatBytes(Uint8Array.of(4), bx, Fp.toBytes(y));
    }
  }
  function pointFromBytes(bytes2) {
    abytes(bytes2, void 0, "Point");
    const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
    const length = bytes2.length;
    const head = bytes2[0];
    const tail = bytes2.subarray(1);
    if (length === comp && (head === 2 || head === 3)) {
      const x = Fp.fromBytes(tail);
      if (!Fp.isValid(x))
        throw new Error("bad point: is not on curve, wrong x");
      const y2 = weierstrassEquation(x);
      let y;
      try {
        y = Fp.sqrt(y2);
      } catch (sqrtError) {
        const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
        throw new Error("bad point: is not on curve, sqrt error" + err);
      }
      assertCompressionIsSupported();
      const evenY = Fp.isOdd(y);
      const evenH = (head & 1) === 1;
      if (evenH !== evenY)
        y = Fp.neg(y);
      return { x, y };
    } else if (length === uncomp && head === 4) {
      const L = Fp.BYTES;
      const x = Fp.fromBytes(tail.subarray(0, L));
      const y = Fp.fromBytes(tail.subarray(L, L * 2));
      if (!isValidXY(x, y))
        throw new Error("bad point: is not on curve");
      return { x, y };
    } else {
      throw new Error(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
    }
  }
  const encodePoint = extraOpts.toBytes || pointToBytes2;
  const decodePoint = extraOpts.fromBytes || pointFromBytes;
  function weierstrassEquation(x) {
    const x2 = Fp.sqr(x);
    const x3 = Fp.mul(x2, x);
    return Fp.add(Fp.add(x3, Fp.mul(x, CURVE.a)), CURVE.b);
  }
  function isValidXY(x, y) {
    const left = Fp.sqr(y);
    const right = weierstrassEquation(x);
    return Fp.eql(left, right);
  }
  if (!isValidXY(CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const _4a3 = Fp.mul(Fp.pow(CURVE.a, _3n2), _4n2);
  const _27b2 = Fp.mul(Fp.sqr(CURVE.b), BigInt(27));
  if (Fp.is0(Fp.add(_4a3, _27b2)))
    throw new Error("bad curve params: a or b");
  function acoord(title, n, banZero = false) {
    if (!Fp.isValid(n) || banZero && Fp.is0(n))
      throw new Error(`bad point coordinate ${title}`);
    return n;
  }
  function aprjpoint(other) {
    if (!(other instanceof Point))
      throw new Error("Weierstrass Point expected");
  }
  function splitEndoScalarN(k) {
    if (!endo || !endo.basises)
      throw new Error("no endo");
    return _splitEndoScalar(k, endo.basises, Fn.ORDER);
  }
  const toAffineMemo = memoized((p, iz) => {
    const { X, Y, Z } = p;
    if (Fp.eql(Z, Fp.ONE))
      return { x: X, y: Y };
    const is0 = p.is0();
    if (iz == null)
      iz = is0 ? Fp.ONE : Fp.inv(Z);
    const x = Fp.mul(X, iz);
    const y = Fp.mul(Y, iz);
    const zz = Fp.mul(Z, iz);
    if (is0)
      return { x: Fp.ZERO, y: Fp.ZERO };
    if (!Fp.eql(zz, Fp.ONE))
      throw new Error("invZ was invalid");
    return { x, y };
  });
  const assertValidMemo = memoized((p) => {
    if (p.is0()) {
      if (extraOpts.allowInfinityPoint && !Fp.is0(p.Y))
        return;
      throw new Error("bad point: ZERO");
    }
    const { x, y } = p.toAffine();
    if (!Fp.isValid(x) || !Fp.isValid(y))
      throw new Error("bad point: x or y not field elements");
    if (!isValidXY(x, y))
      throw new Error("bad point: equation left != right");
    if (!p.isTorsionFree())
      throw new Error("bad point: not in prime-order subgroup");
    return true;
  });
  function finishEndo(endoBeta, k1p, k2p, k1neg, k2neg) {
    k2p = new Point(Fp.mul(k2p.X, endoBeta), k2p.Y, k2p.Z);
    k1p = negateCt(k1neg, k1p);
    k2p = negateCt(k2neg, k2p);
    return k1p.add(k2p);
  }
  class Point {
    // base / generator point
    static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp.ONE);
    // zero / infinity / identity point
    static ZERO = new Point(Fp.ZERO, Fp.ONE, Fp.ZERO);
    // 0, 1, 0
    // math field
    static Fp = Fp;
    // scalar field
    static Fn = Fn;
    X;
    Y;
    Z;
    /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
    constructor(X, Y, Z) {
      this.X = acoord("x", X);
      this.Y = acoord("y", Y, true);
      this.Z = acoord("z", Z);
      Object.freeze(this);
    }
    static CURVE() {
      return CURVE;
    }
    /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
    static fromAffine(p) {
      const { x, y } = p || {};
      if (!p || !Fp.isValid(x) || !Fp.isValid(y))
        throw new Error("invalid affine point");
      if (p instanceof Point)
        throw new Error("projective point not allowed");
      if (Fp.is0(x) && Fp.is0(y))
        return Point.ZERO;
      return new Point(x, y, Fp.ONE);
    }
    static fromBytes(bytes2) {
      const P = Point.fromAffine(decodePoint(abytes(bytes2, void 0, "point")));
      P.assertValidity();
      return P;
    }
    static fromHex(hex2) {
      return Point.fromBytes(hexToBytes(hex2));
    }
    get x() {
      return this.toAffine().x;
    }
    get y() {
      return this.toAffine().y;
    }
    /**
     *
     * @param windowSize
     * @param isLazy true will defer table computation until the first multiplication
     * @returns
     */
    precompute(windowSize = 8, isLazy = true) {
      wnaf.createCache(this, windowSize);
      if (!isLazy)
        this.multiply(_3n2);
      return this;
    }
    // TODO: return `this`
    /** A point on curve is valid if it conforms to equation. */
    assertValidity() {
      assertValidMemo(this);
    }
    hasEvenY() {
      const { y } = this.toAffine();
      if (!Fp.isOdd)
        throw new Error("Field doesn't support isOdd");
      return !Fp.isOdd(y);
    }
    /** Compare one point to another. */
    equals(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const U1 = Fp.eql(Fp.mul(X1, Z2), Fp.mul(X2, Z1));
      const U2 = Fp.eql(Fp.mul(Y1, Z2), Fp.mul(Y2, Z1));
      return U1 && U2;
    }
    /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
    negate() {
      return new Point(this.X, Fp.neg(this.Y), this.Z);
    }
    // Renes-Costello-Batina exception-free doubling formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 3
    // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
    double() {
      const { a, b } = CURVE;
      const b3 = Fp.mul(b, _3n2);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
      let t0 = Fp.mul(X1, X1);
      let t1 = Fp.mul(Y1, Y1);
      let t2 = Fp.mul(Z1, Z1);
      let t3 = Fp.mul(X1, Y1);
      t3 = Fp.add(t3, t3);
      Z3 = Fp.mul(X1, Z1);
      Z3 = Fp.add(Z3, Z3);
      X3 = Fp.mul(a, Z3);
      Y3 = Fp.mul(b3, t2);
      Y3 = Fp.add(X3, Y3);
      X3 = Fp.sub(t1, Y3);
      Y3 = Fp.add(t1, Y3);
      Y3 = Fp.mul(X3, Y3);
      X3 = Fp.mul(t3, X3);
      Z3 = Fp.mul(b3, Z3);
      t2 = Fp.mul(a, t2);
      t3 = Fp.sub(t0, t2);
      t3 = Fp.mul(a, t3);
      t3 = Fp.add(t3, Z3);
      Z3 = Fp.add(t0, t0);
      t0 = Fp.add(Z3, t0);
      t0 = Fp.add(t0, t2);
      t0 = Fp.mul(t0, t3);
      Y3 = Fp.add(Y3, t0);
      t2 = Fp.mul(Y1, Z1);
      t2 = Fp.add(t2, t2);
      t0 = Fp.mul(t2, t3);
      X3 = Fp.sub(X3, t0);
      Z3 = Fp.mul(t2, t1);
      Z3 = Fp.add(Z3, Z3);
      Z3 = Fp.add(Z3, Z3);
      return new Point(X3, Y3, Z3);
    }
    // Renes-Costello-Batina exception-free addition formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 1
    // Cost: 12M + 0S + 3*a + 3*b3 + 23add.
    add(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
      const a = CURVE.a;
      const b3 = Fp.mul(CURVE.b, _3n2);
      let t0 = Fp.mul(X1, X2);
      let t1 = Fp.mul(Y1, Y2);
      let t2 = Fp.mul(Z1, Z2);
      let t3 = Fp.add(X1, Y1);
      let t4 = Fp.add(X2, Y2);
      t3 = Fp.mul(t3, t4);
      t4 = Fp.add(t0, t1);
      t3 = Fp.sub(t3, t4);
      t4 = Fp.add(X1, Z1);
      let t5 = Fp.add(X2, Z2);
      t4 = Fp.mul(t4, t5);
      t5 = Fp.add(t0, t2);
      t4 = Fp.sub(t4, t5);
      t5 = Fp.add(Y1, Z1);
      X3 = Fp.add(Y2, Z2);
      t5 = Fp.mul(t5, X3);
      X3 = Fp.add(t1, t2);
      t5 = Fp.sub(t5, X3);
      Z3 = Fp.mul(a, t4);
      X3 = Fp.mul(b3, t2);
      Z3 = Fp.add(X3, Z3);
      X3 = Fp.sub(t1, Z3);
      Z3 = Fp.add(t1, Z3);
      Y3 = Fp.mul(X3, Z3);
      t1 = Fp.add(t0, t0);
      t1 = Fp.add(t1, t0);
      t2 = Fp.mul(a, t2);
      t4 = Fp.mul(b3, t4);
      t1 = Fp.add(t1, t2);
      t2 = Fp.sub(t0, t2);
      t2 = Fp.mul(a, t2);
      t4 = Fp.add(t4, t2);
      t0 = Fp.mul(t1, t4);
      Y3 = Fp.add(Y3, t0);
      t0 = Fp.mul(t5, t4);
      X3 = Fp.mul(t3, X3);
      X3 = Fp.sub(X3, t0);
      t0 = Fp.mul(t3, t1);
      Z3 = Fp.mul(t5, Z3);
      Z3 = Fp.add(Z3, t0);
      return new Point(X3, Y3, Z3);
    }
    subtract(other) {
      return this.add(other.negate());
    }
    is0() {
      return this.equals(Point.ZERO);
    }
    /**
     * Constant time multiplication.
     * Uses wNAF method. Windowed method may be 10% faster,
     * but takes 2x longer to generate and consumes 2x memory.
     * Uses precomputes when available.
     * Uses endomorphism for Koblitz curves.
     * @param scalar by which the point would be multiplied
     * @returns New point
     */
    multiply(scalar) {
      const { endo: endo2 } = extraOpts;
      if (!Fn.isValidNot0(scalar))
        throw new Error("invalid scalar: out of range");
      let point, fake;
      const mul3 = (n) => wnaf.cached(this, n, (p) => normalizeZ(Point, p));
      if (endo2) {
        const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(scalar);
        const { p: k1p, f: k1f } = mul3(k1);
        const { p: k2p, f: k2f } = mul3(k2);
        fake = k1f.add(k2f);
        point = finishEndo(endo2.beta, k1p, k2p, k1neg, k2neg);
      } else {
        const { p, f } = mul3(scalar);
        point = p;
        fake = f;
      }
      return normalizeZ(Point, [point, fake])[0];
    }
    /**
     * Non-constant-time multiplication. Uses double-and-add algorithm.
     * It's faster, but should only be used when you don't care about
     * an exposed secret key e.g. sig verification, which works over *public* keys.
     */
    multiplyUnsafe(sc) {
      const { endo: endo2 } = extraOpts;
      const p = this;
      if (!Fn.isValid(sc))
        throw new Error("invalid scalar: out of range");
      if (sc === _0n4 || p.is0())
        return Point.ZERO;
      if (sc === _1n4)
        return p;
      if (wnaf.hasCache(this))
        return this.multiply(sc);
      if (endo2) {
        const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(sc);
        const { p1, p2 } = mulEndoUnsafe(Point, p, k1, k2);
        return finishEndo(endo2.beta, p1, p2, k1neg, k2neg);
      } else {
        return wnaf.unsafe(p, sc);
      }
    }
    /**
     * Converts Projective point to affine (x, y) coordinates.
     * @param invertedZ Z^-1 (inverted zero) - optional, precomputation is useful for invertBatch
     */
    toAffine(invertedZ) {
      return toAffineMemo(this, invertedZ);
    }
    /**
     * Checks whether Point is free of torsion elements (is in prime subgroup).
     * Always torsion-free for cofactor=1 curves.
     */
    isTorsionFree() {
      const { isTorsionFree } = extraOpts;
      if (cofactor === _1n4)
        return true;
      if (isTorsionFree)
        return isTorsionFree(Point, this);
      return wnaf.unsafe(this, CURVE_ORDER).is0();
    }
    clearCofactor() {
      const { clearCofactor } = extraOpts;
      if (cofactor === _1n4)
        return this;
      if (clearCofactor)
        return clearCofactor(Point, this);
      return this.multiplyUnsafe(cofactor);
    }
    isSmallOrder() {
      return this.multiplyUnsafe(cofactor).is0();
    }
    toBytes(isCompressed = true) {
      abool(isCompressed, "isCompressed");
      this.assertValidity();
      return encodePoint(Point, this, isCompressed);
    }
    toHex(isCompressed = true) {
      return bytesToHex(this.toBytes(isCompressed));
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
  }
  const bits = Fn.BITS;
  const wnaf = new wNAF(Point, extraOpts.endo ? Math.ceil(bits / 2) : bits);
  Point.BASE.precompute(8);
  return Point;
}
function pprefix(hasEvenY) {
  return Uint8Array.of(hasEvenY ? 2 : 3);
}
function SWUFpSqrtRatio(Fp, Z) {
  const q = Fp.ORDER;
  let l = _0n4;
  for (let o = q - _1n4; o % _2n2 === _0n4; o /= _2n2)
    l += _1n4;
  const c1 = l;
  const _2n_pow_c1_1 = _2n2 << c1 - _1n4 - _1n4;
  const _2n_pow_c1 = _2n_pow_c1_1 * _2n2;
  const c2 = (q - _1n4) / _2n_pow_c1;
  const c3 = (c2 - _1n4) / _2n2;
  const c4 = _2n_pow_c1 - _1n4;
  const c5 = _2n_pow_c1_1;
  const c6 = Fp.pow(Z, c2);
  const c7 = Fp.pow(Z, (c2 + _1n4) / _2n2);
  let sqrtRatio = (u, v) => {
    let tv1 = c6;
    let tv2 = Fp.pow(v, c4);
    let tv3 = Fp.sqr(tv2);
    tv3 = Fp.mul(tv3, v);
    let tv5 = Fp.mul(u, tv3);
    tv5 = Fp.pow(tv5, c3);
    tv5 = Fp.mul(tv5, tv2);
    tv2 = Fp.mul(tv5, v);
    tv3 = Fp.mul(tv5, u);
    let tv4 = Fp.mul(tv3, tv2);
    tv5 = Fp.pow(tv4, c5);
    let isQR = Fp.eql(tv5, Fp.ONE);
    tv2 = Fp.mul(tv3, c7);
    tv5 = Fp.mul(tv4, tv1);
    tv3 = Fp.cmov(tv2, tv3, isQR);
    tv4 = Fp.cmov(tv5, tv4, isQR);
    for (let i = c1; i > _1n4; i--) {
      let tv52 = i - _2n2;
      tv52 = _2n2 << tv52 - _1n4;
      let tvv5 = Fp.pow(tv4, tv52);
      const e1 = Fp.eql(tvv5, Fp.ONE);
      tv2 = Fp.mul(tv3, tv1);
      tv1 = Fp.mul(tv1, tv1);
      tvv5 = Fp.mul(tv4, tv1);
      tv3 = Fp.cmov(tv2, tv3, e1);
      tv4 = Fp.cmov(tvv5, tv4, e1);
    }
    return { isValid: isQR, value: tv3 };
  };
  if (Fp.ORDER % _4n2 === _3n2) {
    const c12 = (Fp.ORDER - _3n2) / _4n2;
    const c22 = Fp.sqrt(Fp.neg(Z));
    sqrtRatio = (u, v) => {
      let tv1 = Fp.sqr(v);
      const tv2 = Fp.mul(u, v);
      tv1 = Fp.mul(tv1, tv2);
      let y1 = Fp.pow(tv1, c12);
      y1 = Fp.mul(y1, tv2);
      const y2 = Fp.mul(y1, c22);
      const tv3 = Fp.mul(Fp.sqr(y1), v);
      const isQR = Fp.eql(tv3, u);
      let y = Fp.cmov(y2, y1, isQR);
      return { isValid: isQR, value: y };
    };
  }
  return sqrtRatio;
}
function mapToCurveSimpleSWU(Fp, opts) {
  validateField(Fp);
  const { A, B, Z } = opts;
  if (!Fp.isValid(A) || !Fp.isValid(B) || !Fp.isValid(Z))
    throw new Error("mapToCurveSimpleSWU: invalid opts");
  const sqrtRatio = SWUFpSqrtRatio(Fp, Z);
  if (!Fp.isOdd)
    throw new Error("Field does not have .isOdd()");
  return (u) => {
    let tv1, tv2, tv3, tv4, tv5, tv6, x, y;
    tv1 = Fp.sqr(u);
    tv1 = Fp.mul(tv1, Z);
    tv2 = Fp.sqr(tv1);
    tv2 = Fp.add(tv2, tv1);
    tv3 = Fp.add(tv2, Fp.ONE);
    tv3 = Fp.mul(tv3, B);
    tv4 = Fp.cmov(Z, Fp.neg(tv2), !Fp.eql(tv2, Fp.ZERO));
    tv4 = Fp.mul(tv4, A);
    tv2 = Fp.sqr(tv3);
    tv6 = Fp.sqr(tv4);
    tv5 = Fp.mul(tv6, A);
    tv2 = Fp.add(tv2, tv5);
    tv2 = Fp.mul(tv2, tv3);
    tv6 = Fp.mul(tv6, tv4);
    tv5 = Fp.mul(tv6, B);
    tv2 = Fp.add(tv2, tv5);
    x = Fp.mul(tv1, tv3);
    const { isValid, value } = sqrtRatio(tv2, tv6);
    y = Fp.mul(tv1, u);
    y = Fp.mul(y, value);
    x = Fp.cmov(x, tv3, isValid);
    y = Fp.cmov(y, value, isValid);
    const e1 = Fp.isOdd(u) === Fp.isOdd(y);
    y = Fp.cmov(Fp.neg(y), y, e1);
    const tv4_inv = FpInvertBatch(Fp, [tv4], true)[0];
    x = Fp.mul(x, tv4_inv);
    return { x, y };
  };
}
function getWLengths(Fp, Fn) {
  return {
    secretKey: Fn.BYTES,
    publicKey: 1 + Fp.BYTES,
    publicKeyUncompressed: 1 + 2 * Fp.BYTES,
    publicKeyHasPrefix: true,
    signature: 2 * Fn.BYTES
  };
}
function ecdh(Point, ecdhOpts = {}) {
  const { Fn } = Point;
  const randomBytes_ = ecdhOpts.randomBytes || randomBytes;
  const lengths = Object.assign(getWLengths(Point.Fp, Fn), { seed: getMinHashLength(Fn.ORDER) });
  function isValidSecretKey(secretKey) {
    try {
      const num2 = Fn.fromBytes(secretKey);
      return Fn.isValidNot0(num2);
    } catch (error) {
      return false;
    }
  }
  function isValidPublicKey(publicKey, isCompressed) {
    const { publicKey: comp, publicKeyUncompressed } = lengths;
    try {
      const l = publicKey.length;
      if (isCompressed === true && l !== comp)
        return false;
      if (isCompressed === false && l !== publicKeyUncompressed)
        return false;
      return !!Point.fromBytes(publicKey);
    } catch (error) {
      return false;
    }
  }
  function randomSecretKey(seed = randomBytes_(lengths.seed)) {
    return mapHashToField(abytes(seed, lengths.seed, "seed"), Fn.ORDER);
  }
  function getPublicKey(secretKey, isCompressed = true) {
    return Point.BASE.multiply(Fn.fromBytes(secretKey)).toBytes(isCompressed);
  }
  function isProbPub(item) {
    const { secretKey, publicKey, publicKeyUncompressed } = lengths;
    if (!isBytes(item))
      return void 0;
    if ("_lengths" in Fn && Fn._lengths || secretKey === publicKey)
      return void 0;
    const l = abytes(item, void 0, "key").length;
    return l === publicKey || l === publicKeyUncompressed;
  }
  function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
    if (isProbPub(secretKeyA) === true)
      throw new Error("first arg must be private key");
    if (isProbPub(publicKeyB) === false)
      throw new Error("second arg must be public key");
    const s = Fn.fromBytes(secretKeyA);
    const b = Point.fromBytes(publicKeyB);
    return b.multiply(s).toBytes(isCompressed);
  }
  const utils2 = {
    isValidSecretKey,
    isValidPublicKey,
    randomSecretKey
  };
  const keygen = createKeygen(randomSecretKey, getPublicKey);
  return Object.freeze({ getPublicKey, getSharedSecret, keygen, Point, utils: utils2, lengths });
}
function ecdsa(Point, hash, ecdsaOpts = {}) {
  ahash(hash);
  validateObject(ecdsaOpts, {}, {
    hmac: "function",
    lowS: "boolean",
    randomBytes: "function",
    bits2int: "function",
    bits2int_modN: "function"
  });
  ecdsaOpts = Object.assign({}, ecdsaOpts);
  const randomBytes3 = ecdsaOpts.randomBytes || randomBytes;
  const hmac2 = ecdsaOpts.hmac || ((key, msg) => hmac(hash, key, msg));
  const { Fp, Fn } = Point;
  const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn;
  const { keygen, getPublicKey, getSharedSecret, utils: utils2, lengths } = ecdh(Point, ecdsaOpts);
  const defaultSigOpts = {
    prehash: true,
    lowS: typeof ecdsaOpts.lowS === "boolean" ? ecdsaOpts.lowS : true,
    format: "compact",
    extraEntropy: false
  };
  const hasLargeCofactor = CURVE_ORDER * _2n2 < Fp.ORDER;
  function isBiggerThanHalfOrder(number) {
    const HALF = CURVE_ORDER >> _1n4;
    return number > HALF;
  }
  function validateRS(title, num2) {
    if (!Fn.isValidNot0(num2))
      throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
    return num2;
  }
  function assertSmallCofactor() {
    if (hasLargeCofactor)
      throw new Error('"recovered" sig type is not supported for cofactor >2 curves');
  }
  function validateSigLength(bytes2, format) {
    validateSigFormat(format);
    const size = lengths.signature;
    const sizer = format === "compact" ? size : format === "recovered" ? size + 1 : void 0;
    return abytes(bytes2, sizer);
  }
  class Signature {
    r;
    s;
    recovery;
    constructor(r, s, recovery) {
      this.r = validateRS("r", r);
      this.s = validateRS("s", s);
      if (recovery != null) {
        assertSmallCofactor();
        if (![0, 1, 2, 3].includes(recovery))
          throw new Error("invalid recovery id");
        this.recovery = recovery;
      }
      Object.freeze(this);
    }
    static fromBytes(bytes2, format = defaultSigOpts.format) {
      validateSigLength(bytes2, format);
      let recid;
      if (format === "der") {
        const { r: r2, s: s2 } = DER.toSig(abytes(bytes2));
        return new Signature(r2, s2);
      }
      if (format === "recovered") {
        recid = bytes2[0];
        format = "compact";
        bytes2 = bytes2.subarray(1);
      }
      const L = lengths.signature / 2;
      const r = bytes2.subarray(0, L);
      const s = bytes2.subarray(L, L * 2);
      return new Signature(Fn.fromBytes(r), Fn.fromBytes(s), recid);
    }
    static fromHex(hex2, format) {
      return this.fromBytes(hexToBytes(hex2), format);
    }
    assertRecovery() {
      const { recovery } = this;
      if (recovery == null)
        throw new Error("invalid recovery id: must be present");
      return recovery;
    }
    addRecoveryBit(recovery) {
      return new Signature(this.r, this.s, recovery);
    }
    recoverPublicKey(messageHash) {
      const { r, s } = this;
      const recovery = this.assertRecovery();
      const radj = recovery === 2 || recovery === 3 ? r + CURVE_ORDER : r;
      if (!Fp.isValid(radj))
        throw new Error("invalid recovery id: sig.r+curve.n != R.x");
      const x = Fp.toBytes(radj);
      const R = Point.fromBytes(concatBytes(pprefix((recovery & 1) === 0), x));
      const ir = Fn.inv(radj);
      const h = bits2int_modN(abytes(messageHash, void 0, "msgHash"));
      const u1 = Fn.create(-h * ir);
      const u2 = Fn.create(s * ir);
      const Q = Point.BASE.multiplyUnsafe(u1).add(R.multiplyUnsafe(u2));
      if (Q.is0())
        throw new Error("invalid recovery: point at infinify");
      Q.assertValidity();
      return Q;
    }
    // Signatures should be low-s, to prevent malleability.
    hasHighS() {
      return isBiggerThanHalfOrder(this.s);
    }
    toBytes(format = defaultSigOpts.format) {
      validateSigFormat(format);
      if (format === "der")
        return hexToBytes(DER.hexFromSig(this));
      const { r, s } = this;
      const rb = Fn.toBytes(r);
      const sb = Fn.toBytes(s);
      if (format === "recovered") {
        assertSmallCofactor();
        return concatBytes(Uint8Array.of(this.assertRecovery()), rb, sb);
      }
      return concatBytes(rb, sb);
    }
    toHex(format) {
      return bytesToHex(this.toBytes(format));
    }
  }
  const bits2int = ecdsaOpts.bits2int || function bits2int_def(bytes2) {
    if (bytes2.length > 8192)
      throw new Error("input is too large");
    const num2 = bytesToNumberBE(bytes2);
    const delta = bytes2.length * 8 - fnBits;
    return delta > 0 ? num2 >> BigInt(delta) : num2;
  };
  const bits2int_modN = ecdsaOpts.bits2int_modN || function bits2int_modN_def(bytes2) {
    return Fn.create(bits2int(bytes2));
  };
  const ORDER_MASK = bitMask(fnBits);
  function int2octets(num2) {
    aInRange("num < 2^" + fnBits, num2, _0n4, ORDER_MASK);
    return Fn.toBytes(num2);
  }
  function validateMsgAndHash(message, prehash) {
    abytes(message, void 0, "message");
    return prehash ? abytes(hash(message), void 0, "prehashed message") : message;
  }
  function prepSig(message, secretKey, opts) {
    const { lowS, prehash, extraEntropy } = validateSigOpts(opts, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    const h1int = bits2int_modN(message);
    const d = Fn.fromBytes(secretKey);
    if (!Fn.isValidNot0(d))
      throw new Error("invalid private key");
    const seedArgs = [int2octets(d), int2octets(h1int)];
    if (extraEntropy != null && extraEntropy !== false) {
      const e = extraEntropy === true ? randomBytes3(lengths.secretKey) : extraEntropy;
      seedArgs.push(abytes(e, void 0, "extraEntropy"));
    }
    const seed = concatBytes(...seedArgs);
    const m = h1int;
    function k2sig(kBytes) {
      const k = bits2int(kBytes);
      if (!Fn.isValidNot0(k))
        return;
      const ik = Fn.inv(k);
      const q = Point.BASE.multiply(k).toAffine();
      const r = Fn.create(q.x);
      if (r === _0n4)
        return;
      const s = Fn.create(ik * Fn.create(m + r * d));
      if (s === _0n4)
        return;
      let recovery = (q.x === r ? 0 : 2) | Number(q.y & _1n4);
      let normS = s;
      if (lowS && isBiggerThanHalfOrder(s)) {
        normS = Fn.neg(s);
        recovery ^= 1;
      }
      return new Signature(r, normS, hasLargeCofactor ? void 0 : recovery);
    }
    return { seed, k2sig };
  }
  function sign(message, secretKey, opts = {}) {
    const { seed, k2sig } = prepSig(message, secretKey, opts);
    const drbg = createHmacDrbg(hash.outputLen, Fn.BYTES, hmac2);
    const sig = drbg(seed, k2sig);
    return sig.toBytes(opts.format);
  }
  function verify(signature, message, publicKey, opts = {}) {
    const { lowS, prehash, format } = validateSigOpts(opts, defaultSigOpts);
    publicKey = abytes(publicKey, void 0, "publicKey");
    message = validateMsgAndHash(message, prehash);
    if (!isBytes(signature)) {
      const end = signature instanceof Signature ? ", use sig.toBytes()" : "";
      throw new Error("verify expects Uint8Array signature" + end);
    }
    validateSigLength(signature, format);
    try {
      const sig = Signature.fromBytes(signature, format);
      const P = Point.fromBytes(publicKey);
      if (lowS && sig.hasHighS())
        return false;
      const { r, s } = sig;
      const h = bits2int_modN(message);
      const is = Fn.inv(s);
      const u1 = Fn.create(h * is);
      const u2 = Fn.create(r * is);
      const R = Point.BASE.multiplyUnsafe(u1).add(P.multiplyUnsafe(u2));
      if (R.is0())
        return false;
      const v = Fn.create(R.x);
      return v === r;
    } catch (e) {
      return false;
    }
  }
  function recoverPublicKey(signature, message, opts = {}) {
    const { prehash } = validateSigOpts(opts, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    return Signature.fromBytes(signature, "recovered").recoverPublicKey(message).toBytes();
  }
  return Object.freeze({
    keygen,
    getPublicKey,
    getSharedSecret,
    utils: utils2,
    lengths,
    Point,
    sign,
    verify,
    recoverPublicKey,
    Signature,
    hash
  });
}
var divNearest, DERErr, DER, _0n4, _1n4, _2n2, _3n2, _4n2;
var init_weierstrass = __esm({
  "node_modules/@noble/curves/abstract/weierstrass.js"() {
    init_hmac();
    init_utils();
    init_utils2();
    init_curve();
    init_modular();
    divNearest = (num2, den) => (num2 + (num2 >= 0 ? den : -den) / _2n2) / den;
    DERErr = class extends Error {
      constructor(m = "") {
        super(m);
      }
    };
    DER = {
      // asn.1 DER encoding utils
      Err: DERErr,
      // Basic building block is TLV (Tag-Length-Value)
      _tlv: {
        encode: (tag, data) => {
          const { Err: E } = DER;
          if (tag < 0 || tag > 256)
            throw new E("tlv.encode: wrong tag");
          if (data.length & 1)
            throw new E("tlv.encode: unpadded data");
          const dataLen = data.length / 2;
          const len = numberToHexUnpadded(dataLen);
          if (len.length / 2 & 128)
            throw new E("tlv.encode: long form length too big");
          const lenLen = dataLen > 127 ? numberToHexUnpadded(len.length / 2 | 128) : "";
          const t = numberToHexUnpadded(tag);
          return t + lenLen + len + data;
        },
        // v - value, l - left bytes (unparsed)
        decode(tag, data) {
          const { Err: E } = DER;
          let pos = 0;
          if (tag < 0 || tag > 256)
            throw new E("tlv.encode: wrong tag");
          if (data.length < 2 || data[pos++] !== tag)
            throw new E("tlv.decode: wrong tlv");
          const first = data[pos++];
          const isLong = !!(first & 128);
          let length = 0;
          if (!isLong)
            length = first;
          else {
            const lenLen = first & 127;
            if (!lenLen)
              throw new E("tlv.decode(long): indefinite length not supported");
            if (lenLen > 4)
              throw new E("tlv.decode(long): byte length is too big");
            const lengthBytes = data.subarray(pos, pos + lenLen);
            if (lengthBytes.length !== lenLen)
              throw new E("tlv.decode: length bytes not complete");
            if (lengthBytes[0] === 0)
              throw new E("tlv.decode(long): zero leftmost byte");
            for (const b of lengthBytes)
              length = length << 8 | b;
            pos += lenLen;
            if (length < 128)
              throw new E("tlv.decode(long): not minimal encoding");
          }
          const v = data.subarray(pos, pos + length);
          if (v.length !== length)
            throw new E("tlv.decode: wrong value length");
          return { v, l: data.subarray(pos + length) };
        }
      },
      // https://crypto.stackexchange.com/a/57734 Leftmost bit of first byte is 'negative' flag,
      // since we always use positive integers here. It must always be empty:
      // - add zero byte if exists
      // - if next byte doesn't have a flag, leading zero is not allowed (minimal encoding)
      _int: {
        encode(num2) {
          const { Err: E } = DER;
          if (num2 < _0n4)
            throw new E("integer: negative integers are not allowed");
          let hex2 = numberToHexUnpadded(num2);
          if (Number.parseInt(hex2[0], 16) & 8)
            hex2 = "00" + hex2;
          if (hex2.length & 1)
            throw new E("unexpected DER parsing assertion: unpadded hex");
          return hex2;
        },
        decode(data) {
          const { Err: E } = DER;
          if (data[0] & 128)
            throw new E("invalid signature integer: negative");
          if (data[0] === 0 && !(data[1] & 128))
            throw new E("invalid signature integer: unnecessary leading zero");
          return bytesToNumberBE(data);
        }
      },
      toSig(bytes2) {
        const { Err: E, _int: int, _tlv: tlv } = DER;
        const data = abytes(bytes2, void 0, "signature");
        const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
        if (seqLeftBytes.length)
          throw new E("invalid signature: left bytes after parsing");
        const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
        const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
        if (sLeftBytes.length)
          throw new E("invalid signature: left bytes after parsing");
        return { r: int.decode(rBytes), s: int.decode(sBytes) };
      },
      hexFromSig(sig) {
        const { _tlv: tlv, _int: int } = DER;
        const rs = tlv.encode(2, int.encode(sig.r));
        const ss = tlv.encode(2, int.encode(sig.s));
        const seq = rs + ss;
        return tlv.encode(48, seq);
      }
    };
    _0n4 = BigInt(0);
    _1n4 = BigInt(1);
    _2n2 = BigInt(2);
    _3n2 = BigInt(3);
    _4n2 = BigInt(4);
  }
});

// node_modules/@noble/curves/secp256k1.js
var secp256k1_exports = {};
__export(secp256k1_exports, {
  schnorr: () => schnorr,
  secp256k1: () => secp256k1,
  secp256k1_hasher: () => secp256k1_hasher
});
function sqrtMod(y) {
  const P = secp256k1_CURVE.p;
  const _3n3 = BigInt(3), _6n = BigInt(6), _11n = BigInt(11), _22n = BigInt(22);
  const _23n = BigInt(23), _44n = BigInt(44), _88n = BigInt(88);
  const b2 = y * y * y % P;
  const b3 = b2 * b2 * y % P;
  const b6 = pow2(b3, _3n3, P) * b3 % P;
  const b9 = pow2(b6, _3n3, P) * b3 % P;
  const b11 = pow2(b9, _2n3, P) * b2 % P;
  const b22 = pow2(b11, _11n, P) * b11 % P;
  const b44 = pow2(b22, _22n, P) * b22 % P;
  const b88 = pow2(b44, _44n, P) * b44 % P;
  const b176 = pow2(b88, _88n, P) * b88 % P;
  const b220 = pow2(b176, _44n, P) * b44 % P;
  const b223 = pow2(b220, _3n3, P) * b3 % P;
  const t1 = pow2(b223, _23n, P) * b22 % P;
  const t2 = pow2(t1, _6n, P) * b2 % P;
  const root = pow2(t2, _2n3, P);
  if (!Fpk1.eql(Fpk1.sqr(root), y))
    throw new Error("Cannot find square root");
  return root;
}
function taggedHash(tag, ...messages) {
  let tagP = TAGGED_HASH_PREFIXES[tag];
  if (tagP === void 0) {
    const tagH = sha256(asciiToBytes(tag));
    tagP = concatBytes(tagH, tagH);
    TAGGED_HASH_PREFIXES[tag] = tagP;
  }
  return sha256(concatBytes(tagP, ...messages));
}
function schnorrGetExtPubKey(priv) {
  const { Fn, BASE } = Pointk1;
  const d_ = Fn.fromBytes(priv);
  const p = BASE.multiply(d_);
  const scalar = hasEven(p.y) ? d_ : Fn.neg(d_);
  return { scalar, bytes: pointToBytes(p) };
}
function lift_x(x) {
  const Fp = Fpk1;
  if (!Fp.isValidNot0(x))
    throw new Error("invalid x: Fail if x \u2265 p");
  const xx = Fp.create(x * x);
  const c = Fp.create(xx * x + BigInt(7));
  let y = Fp.sqrt(c);
  if (!hasEven(y))
    y = Fp.neg(y);
  const p = Pointk1.fromAffine({ x, y });
  p.assertValidity();
  return p;
}
function challenge(...args) {
  return Pointk1.Fn.create(num(taggedHash("BIP0340/challenge", ...args)));
}
function schnorrGetPublicKey(secretKey) {
  return schnorrGetExtPubKey(secretKey).bytes;
}
function schnorrSign(message, secretKey, auxRand = randomBytes(32)) {
  const { Fn } = Pointk1;
  const m = abytes(message, void 0, "message");
  const { bytes: px, scalar: d } = schnorrGetExtPubKey(secretKey);
  const a = abytes(auxRand, 32, "auxRand");
  const t = Fn.toBytes(d ^ num(taggedHash("BIP0340/aux", a)));
  const rand = taggedHash("BIP0340/nonce", t, px, m);
  const { bytes: rx, scalar: k } = schnorrGetExtPubKey(rand);
  const e = challenge(rx, px, m);
  const sig = new Uint8Array(64);
  sig.set(rx, 0);
  sig.set(Fn.toBytes(Fn.create(k + e * d)), 32);
  if (!schnorrVerify(sig, m, px))
    throw new Error("sign: Invalid signature produced");
  return sig;
}
function schnorrVerify(signature, message, publicKey) {
  const { Fp, Fn, BASE } = Pointk1;
  const sig = abytes(signature, 64, "signature");
  const m = abytes(message, void 0, "message");
  const pub = abytes(publicKey, 32, "publicKey");
  try {
    const P = lift_x(num(pub));
    const r = num(sig.subarray(0, 32));
    if (!Fp.isValidNot0(r))
      return false;
    const s = num(sig.subarray(32, 64));
    if (!Fn.isValidNot0(s))
      return false;
    const e = challenge(Fn.toBytes(r), pointToBytes(P), m);
    const R = BASE.multiplyUnsafe(s).add(P.multiplyUnsafe(Fn.neg(e)));
    const { x, y } = R.toAffine();
    if (R.is0() || !hasEven(y) || x !== r)
      return false;
    return true;
  } catch (error) {
    return false;
  }
}
var secp256k1_CURVE, secp256k1_ENDO, _0n5, _2n3, Fpk1, Pointk1, secp256k1, TAGGED_HASH_PREFIXES, pointToBytes, hasEven, num, schnorr, isoMap, mapSWU, secp256k1_hasher;
var init_secp256k1 = __esm({
  "node_modules/@noble/curves/secp256k1.js"() {
    init_sha2();
    init_utils();
    init_curve();
    init_hash_to_curve();
    init_modular();
    init_weierstrass();
    init_utils2();
    secp256k1_CURVE = {
      p: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f"),
      n: BigInt("0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141"),
      h: BigInt(1),
      a: BigInt(0),
      b: BigInt(7),
      Gx: BigInt("0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"),
      Gy: BigInt("0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8")
    };
    secp256k1_ENDO = {
      beta: BigInt("0x7ae96a2b657c07106e64479eac3434e99cf0497512f58995c1396c28719501ee"),
      basises: [
        [BigInt("0x3086d221a7d46bcde86c90e49284eb15"), -BigInt("0xe4437ed6010e88286f547fa90abfe4c3")],
        [BigInt("0x114ca50f7a8e2f3f657c1108d9d44cfd8"), BigInt("0x3086d221a7d46bcde86c90e49284eb15")]
      ]
    };
    _0n5 = /* @__PURE__ */ BigInt(0);
    _2n3 = /* @__PURE__ */ BigInt(2);
    Fpk1 = Field(secp256k1_CURVE.p, { sqrt: sqrtMod });
    Pointk1 = /* @__PURE__ */ weierstrass(secp256k1_CURVE, {
      Fp: Fpk1,
      endo: secp256k1_ENDO
    });
    secp256k1 = /* @__PURE__ */ ecdsa(Pointk1, sha256);
    TAGGED_HASH_PREFIXES = {};
    pointToBytes = (point) => point.toBytes(true).slice(1);
    hasEven = (y) => y % _2n3 === _0n5;
    num = bytesToNumberBE;
    schnorr = /* @__PURE__ */ (() => {
      const size = 32;
      const seedLength = 48;
      const randomSecretKey = (seed = randomBytes(seedLength)) => {
        return mapHashToField(seed, secp256k1_CURVE.n);
      };
      return {
        keygen: createKeygen(randomSecretKey, schnorrGetPublicKey),
        getPublicKey: schnorrGetPublicKey,
        sign: schnorrSign,
        verify: schnorrVerify,
        Point: Pointk1,
        utils: {
          randomSecretKey,
          taggedHash,
          lift_x,
          pointToBytes
        },
        lengths: {
          secretKey: size,
          publicKey: size,
          publicKeyHasPrefix: false,
          signature: size * 2,
          seed: seedLength
        }
      };
    })();
    isoMap = /* @__PURE__ */ (() => isogenyMap(Fpk1, [
      // xNum
      [
        "0x8e38e38e38e38e38e38e38e38e38e38e38e38e38e38e38e38e38e38daaaaa8c7",
        "0x7d3d4c80bc321d5b9f315cea7fd44c5d595d2fc0bf63b92dfff1044f17c6581",
        "0x534c328d23f234e6e2a413deca25caece4506144037c40314ecbd0b53d9dd262",
        "0x8e38e38e38e38e38e38e38e38e38e38e38e38e38e38e38e38e38e38daaaaa88c"
      ],
      // xDen
      [
        "0xd35771193d94918a9ca34ccbb7b640dd86cd409542f8487d9fe6b745781eb49b",
        "0xedadc6f64383dc1df7c4b2d51b54225406d36b641f5e41bbc52a56612a8c6d14",
        "0x0000000000000000000000000000000000000000000000000000000000000001"
        // LAST 1
      ],
      // yNum
      [
        "0x4bda12f684bda12f684bda12f684bda12f684bda12f684bda12f684b8e38e23c",
        "0xc75e0c32d5cb7c0fa9d0a54b12a0a6d5647ab046d686da6fdffc90fc201d71a3",
        "0x29a6194691f91a73715209ef6512e576722830a201be2018a765e85a9ecee931",
        "0x2f684bda12f684bda12f684bda12f684bda12f684bda12f684bda12f38e38d84"
      ],
      // yDen
      [
        "0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffff93b",
        "0x7a06534bb8bdb49fd5e9e6632722c2989467c1bfc8e8d978dfb425d2685c2573",
        "0x6484aa716545ca2cf3a70c3fa8fe337e0a3d21162f0d6299a7bf8192bfd2a76f",
        "0x0000000000000000000000000000000000000000000000000000000000000001"
        // LAST 1
      ]
    ].map((i) => i.map((j) => BigInt(j)))))();
    mapSWU = /* @__PURE__ */ (() => mapToCurveSimpleSWU(Fpk1, {
      A: BigInt("0x3f8731abdd661adca08a5558f0f5d272e953d363cb6f0e5d405447c01a444533"),
      B: BigInt("1771"),
      Z: Fpk1.create(BigInt("-11"))
    }))();
    secp256k1_hasher = /* @__PURE__ */ (() => createHasher2(Pointk1, (scalars) => {
      const { x, y } = mapSWU(Fpk1.create(scalars[0]));
      return isoMap(x, y);
    }, {
      DST: "secp256k1_XMD:SHA-256_SSWU_RO_",
      encodeDST: "secp256k1_XMD:SHA-256_SSWU_NU_",
      p: Fpk1.ORDER,
      m: 1,
      k: 128,
      expand: "xmd",
      hash: sha256
    }))();
  }
});

// node_modules/@scure/base/index.js
var base_exports = {};
__export(base_exports, {
  base16: () => base16,
  base32: () => base32,
  base32crockford: () => base32crockford,
  base32hex: () => base32hex,
  base32hexnopad: () => base32hexnopad,
  base32nopad: () => base32nopad,
  base58: () => base58,
  base58check: () => base58check,
  base58flickr: () => base58flickr,
  base58xmr: () => base58xmr,
  base58xrp: () => base58xrp,
  base64: () => base64,
  base64nopad: () => base64nopad,
  base64url: () => base64url,
  base64urlnopad: () => base64urlnopad,
  bech32: () => bech32,
  bech32m: () => bech32m,
  bytes: () => bytes,
  bytesToString: () => bytesToString,
  createBase58check: () => createBase58check,
  hex: () => hex,
  str: () => str,
  stringToBytes: () => stringToBytes,
  utf8: () => utf8,
  utils: () => utils
});
function isBytes2(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function abytes2(b) {
  if (!isBytes2(b))
    throw new Error("Uint8Array expected");
}
function isArrayOf(isString, arr) {
  if (!Array.isArray(arr))
    return false;
  if (arr.length === 0)
    return true;
  if (isString) {
    return arr.every((item) => typeof item === "string");
  } else {
    return arr.every((item) => Number.isSafeInteger(item));
  }
}
function afn(input) {
  if (typeof input !== "function")
    throw new Error("function expected");
  return true;
}
function astr(label, input) {
  if (typeof input !== "string")
    throw new Error(`${label}: string expected`);
  return true;
}
function anumber2(n) {
  if (!Number.isSafeInteger(n))
    throw new Error(`invalid integer: ${n}`);
}
function aArr(input) {
  if (!Array.isArray(input))
    throw new Error("array expected");
}
function astrArr(label, input) {
  if (!isArrayOf(true, input))
    throw new Error(`${label}: array of strings expected`);
}
function anumArr(label, input) {
  if (!isArrayOf(false, input))
    throw new Error(`${label}: array of numbers expected`);
}
// @__NO_SIDE_EFFECTS__
function chain(...args) {
  const id = (a) => a;
  const wrap = (a, b) => (c) => a(b(c));
  const encode = args.map((x) => x.encode).reduceRight(wrap, id);
  const decode = args.map((x) => x.decode).reduce(wrap, id);
  return { encode, decode };
}
// @__NO_SIDE_EFFECTS__
function alphabet(letters) {
  const lettersA = typeof letters === "string" ? letters.split("") : letters;
  const len = lettersA.length;
  astrArr("alphabet", lettersA);
  const indexes = new Map(lettersA.map((l, i) => [l, i]));
  return {
    encode: (digits) => {
      aArr(digits);
      return digits.map((i) => {
        if (!Number.isSafeInteger(i) || i < 0 || i >= len)
          throw new Error(`alphabet.encode: digit index outside alphabet "${i}". Allowed: ${letters}`);
        return lettersA[i];
      });
    },
    decode: (input) => {
      aArr(input);
      return input.map((letter) => {
        astr("alphabet.decode", letter);
        const i = indexes.get(letter);
        if (i === void 0)
          throw new Error(`Unknown letter: "${letter}". Allowed: ${letters}`);
        return i;
      });
    }
  };
}
// @__NO_SIDE_EFFECTS__
function join(separator = "") {
  astr("join", separator);
  return {
    encode: (from) => {
      astrArr("join.decode", from);
      return from.join(separator);
    },
    decode: (to) => {
      astr("join.decode", to);
      return to.split(separator);
    }
  };
}
// @__NO_SIDE_EFFECTS__
function padding(bits, chr = "=") {
  anumber2(bits);
  astr("padding", chr);
  return {
    encode(data) {
      astrArr("padding.encode", data);
      while (data.length * bits % 8)
        data.push(chr);
      return data;
    },
    decode(input) {
      astrArr("padding.decode", input);
      let end = input.length;
      if (end * bits % 8)
        throw new Error("padding: invalid, string should have whole number of bytes");
      for (; end > 0 && input[end - 1] === chr; end--) {
        const last = end - 1;
        const byte = last * bits;
        if (byte % 8 === 0)
          throw new Error("padding: invalid, string has too much padding");
      }
      return input.slice(0, end);
    }
  };
}
// @__NO_SIDE_EFFECTS__
function normalize(fn) {
  afn(fn);
  return { encode: (from) => from, decode: (to) => fn(to) };
}
function convertRadix(data, from, to) {
  if (from < 2)
    throw new Error(`convertRadix: invalid from=${from}, base cannot be less than 2`);
  if (to < 2)
    throw new Error(`convertRadix: invalid to=${to}, base cannot be less than 2`);
  aArr(data);
  if (!data.length)
    return [];
  let pos = 0;
  const res = [];
  const digits = Array.from(data, (d) => {
    anumber2(d);
    if (d < 0 || d >= from)
      throw new Error(`invalid integer: ${d}`);
    return d;
  });
  const dlen = digits.length;
  while (true) {
    let carry = 0;
    let done = true;
    for (let i = pos; i < dlen; i++) {
      const digit = digits[i];
      const fromCarry = from * carry;
      const digitBase = fromCarry + digit;
      if (!Number.isSafeInteger(digitBase) || fromCarry / from !== carry || digitBase - digit !== fromCarry) {
        throw new Error("convertRadix: carry overflow");
      }
      const div = digitBase / to;
      carry = digitBase % to;
      const rounded = Math.floor(div);
      digits[i] = rounded;
      if (!Number.isSafeInteger(rounded) || rounded * to + carry !== digitBase)
        throw new Error("convertRadix: carry overflow");
      if (!done)
        continue;
      else if (!rounded)
        pos = i;
      else
        done = false;
    }
    res.push(carry);
    if (done)
      break;
  }
  for (let i = 0; i < data.length - 1 && data[i] === 0; i++)
    res.push(0);
  return res.reverse();
}
function convertRadix2(data, from, to, padding2) {
  aArr(data);
  if (from <= 0 || from > 32)
    throw new Error(`convertRadix2: wrong from=${from}`);
  if (to <= 0 || to > 32)
    throw new Error(`convertRadix2: wrong to=${to}`);
  if (/* @__PURE__ */ radix2carry(from, to) > 32) {
    throw new Error(`convertRadix2: carry overflow from=${from} to=${to} carryBits=${/* @__PURE__ */ radix2carry(from, to)}`);
  }
  let carry = 0;
  let pos = 0;
  const max = powers[from];
  const mask = powers[to] - 1;
  const res = [];
  for (const n of data) {
    anumber2(n);
    if (n >= max)
      throw new Error(`convertRadix2: invalid data word=${n} from=${from}`);
    carry = carry << from | n;
    if (pos + from > 32)
      throw new Error(`convertRadix2: carry overflow pos=${pos} from=${from}`);
    pos += from;
    for (; pos >= to; pos -= to)
      res.push((carry >> pos - to & mask) >>> 0);
    const pow = powers[pos];
    if (pow === void 0)
      throw new Error("invalid carry");
    carry &= pow - 1;
  }
  carry = carry << to - pos & mask;
  if (!padding2 && pos >= from)
    throw new Error("Excess padding");
  if (!padding2 && carry > 0)
    throw new Error(`Non-zero padding: ${carry}`);
  if (padding2 && pos > 0)
    res.push(carry >>> 0);
  return res;
}
// @__NO_SIDE_EFFECTS__
function radix(num2) {
  anumber2(num2);
  const _256 = 2 ** 8;
  return {
    encode: (bytes2) => {
      if (!isBytes2(bytes2))
        throw new Error("radix.encode input should be Uint8Array");
      return convertRadix(Array.from(bytes2), _256, num2);
    },
    decode: (digits) => {
      anumArr("radix.decode", digits);
      return Uint8Array.from(convertRadix(digits, num2, _256));
    }
  };
}
// @__NO_SIDE_EFFECTS__
function radix2(bits, revPadding = false) {
  anumber2(bits);
  if (bits <= 0 || bits > 32)
    throw new Error("radix2: bits should be in (0..32]");
  if (/* @__PURE__ */ radix2carry(8, bits) > 32 || /* @__PURE__ */ radix2carry(bits, 8) > 32)
    throw new Error("radix2: carry overflow");
  return {
    encode: (bytes2) => {
      if (!isBytes2(bytes2))
        throw new Error("radix2.encode input should be Uint8Array");
      return convertRadix2(Array.from(bytes2), 8, bits, !revPadding);
    },
    decode: (digits) => {
      anumArr("radix2.decode", digits);
      return Uint8Array.from(convertRadix2(digits, bits, 8, revPadding));
    }
  };
}
function unsafeWrapper(fn) {
  afn(fn);
  return function(...args) {
    try {
      return fn.apply(null, args);
    } catch (e) {
    }
  };
}
function checksum(len, fn) {
  anumber2(len);
  afn(fn);
  return {
    encode(data) {
      if (!isBytes2(data))
        throw new Error("checksum.encode: input should be Uint8Array");
      const sum = fn(data).slice(0, len);
      const res = new Uint8Array(data.length + len);
      res.set(data);
      res.set(sum, data.length);
      return res;
    },
    decode(data) {
      if (!isBytes2(data))
        throw new Error("checksum.decode: input should be Uint8Array");
      const payload = data.slice(0, -len);
      const oldChecksum = data.slice(-len);
      const newChecksum = fn(payload).slice(0, len);
      for (let i = 0; i < len; i++)
        if (newChecksum[i] !== oldChecksum[i])
          throw new Error("Invalid checksum");
      return payload;
    }
  };
}
function bech32Polymod(pre) {
  const b = pre >> 25;
  let chk = (pre & 33554431) << 5;
  for (let i = 0; i < POLYMOD_GENERATORS.length; i++) {
    if ((b >> i & 1) === 1)
      chk ^= POLYMOD_GENERATORS[i];
  }
  return chk;
}
function bechChecksum(prefix, words, encodingConst = 1) {
  const len = prefix.length;
  let chk = 1;
  for (let i = 0; i < len; i++) {
    const c = prefix.charCodeAt(i);
    if (c < 33 || c > 126)
      throw new Error(`Invalid prefix (${prefix})`);
    chk = bech32Polymod(chk) ^ c >> 5;
  }
  chk = bech32Polymod(chk);
  for (let i = 0; i < len; i++)
    chk = bech32Polymod(chk) ^ prefix.charCodeAt(i) & 31;
  for (let v of words)
    chk = bech32Polymod(chk) ^ v;
  for (let i = 0; i < 6; i++)
    chk = bech32Polymod(chk);
  chk ^= encodingConst;
  return BECH_ALPHABET.encode(convertRadix2([chk % powers[30]], 30, 5, false));
}
// @__NO_SIDE_EFFECTS__
function genBech32(encoding) {
  const ENCODING_CONST = encoding === "bech32" ? 1 : 734539939;
  const _words = /* @__PURE__ */ radix2(5);
  const fromWords = _words.decode;
  const toWords = _words.encode;
  const fromWordsUnsafe = unsafeWrapper(fromWords);
  function encode(prefix, words, limit2 = 90) {
    astr("bech32.encode prefix", prefix);
    if (isBytes2(words))
      words = Array.from(words);
    anumArr("bech32.encode", words);
    const plen = prefix.length;
    if (plen === 0)
      throw new TypeError(`Invalid prefix length ${plen}`);
    const actualLength = plen + 7 + words.length;
    if (limit2 !== false && actualLength > limit2)
      throw new TypeError(`Length ${actualLength} exceeds limit ${limit2}`);
    const lowered = prefix.toLowerCase();
    const sum = bechChecksum(lowered, words, ENCODING_CONST);
    return `${lowered}1${BECH_ALPHABET.encode(words)}${sum}`;
  }
  function decode(str2, limit2 = 90) {
    astr("bech32.decode input", str2);
    const slen = str2.length;
    if (slen < 8 || limit2 !== false && slen > limit2)
      throw new TypeError(`invalid string length: ${slen} (${str2}). Expected (8..${limit2})`);
    const lowered = str2.toLowerCase();
    if (str2 !== lowered && str2 !== str2.toUpperCase())
      throw new Error(`String must be lowercase or uppercase`);
    const sepIndex = lowered.lastIndexOf("1");
    if (sepIndex === 0 || sepIndex === -1)
      throw new Error(`Letter "1" must be present between prefix and data only`);
    const prefix = lowered.slice(0, sepIndex);
    const data = lowered.slice(sepIndex + 1);
    if (data.length < 6)
      throw new Error("Data must be at least 6 characters long");
    const words = BECH_ALPHABET.decode(data).slice(0, -6);
    const sum = bechChecksum(prefix, words, ENCODING_CONST);
    if (!data.endsWith(sum))
      throw new Error(`Invalid checksum in ${str2}: expected "${sum}"`);
    return { prefix, words };
  }
  const decodeUnsafe = unsafeWrapper(decode);
  function decodeToBytes(str2) {
    const { prefix, words } = decode(str2, false);
    return { prefix, words, bytes: fromWords(words) };
  }
  function encodeFromBytes(prefix, bytes2) {
    return encode(prefix, toWords(bytes2));
  }
  return {
    encode,
    decode,
    encodeFromBytes,
    decodeToBytes,
    decodeUnsafe,
    fromWords,
    fromWordsUnsafe,
    toWords
  };
}
var gcd, radix2carry, powers, utils, base16, base32, base32nopad, base32hex, base32hexnopad, base32crockford, hasBase64Builtin, decodeBase64Builtin, base64, base64nopad, base64url, base64urlnopad, genBase58, base58, base58flickr, base58xrp, XMR_BLOCK_LEN, base58xmr, createBase58check, base58check, BECH_ALPHABET, POLYMOD_GENERATORS, bech32, bech32m, utf8, hasHexBuiltin2, hexBuiltin, hex, CODERS, coderTypeError, bytesToString, str, stringToBytes, bytes;
var init_base = __esm({
  "node_modules/@scure/base/index.js"() {
    gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
    radix2carry = /* @__NO_SIDE_EFFECTS__ */ (from, to) => from + (to - gcd(from, to));
    powers = /* @__PURE__ */ (() => {
      let res = [];
      for (let i = 0; i < 40; i++)
        res.push(2 ** i);
      return res;
    })();
    utils = {
      alphabet,
      chain,
      checksum,
      convertRadix,
      convertRadix2,
      radix,
      radix2,
      join,
      padding
    };
    base16 = /* @__PURE__ */ chain(/* @__PURE__ */ radix2(4), /* @__PURE__ */ alphabet("0123456789ABCDEF"), /* @__PURE__ */ join(""));
    base32 = /* @__PURE__ */ chain(/* @__PURE__ */ radix2(5), /* @__PURE__ */ alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"), /* @__PURE__ */ padding(5), /* @__PURE__ */ join(""));
    base32nopad = /* @__PURE__ */ chain(/* @__PURE__ */ radix2(5), /* @__PURE__ */ alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"), /* @__PURE__ */ join(""));
    base32hex = /* @__PURE__ */ chain(/* @__PURE__ */ radix2(5), /* @__PURE__ */ alphabet("0123456789ABCDEFGHIJKLMNOPQRSTUV"), /* @__PURE__ */ padding(5), /* @__PURE__ */ join(""));
    base32hexnopad = /* @__PURE__ */ chain(/* @__PURE__ */ radix2(5), /* @__PURE__ */ alphabet("0123456789ABCDEFGHIJKLMNOPQRSTUV"), /* @__PURE__ */ join(""));
    base32crockford = /* @__PURE__ */ chain(/* @__PURE__ */ radix2(5), /* @__PURE__ */ alphabet("0123456789ABCDEFGHJKMNPQRSTVWXYZ"), /* @__PURE__ */ join(""), /* @__PURE__ */ normalize((s) => s.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1")));
    hasBase64Builtin = /* @__PURE__ */ (() => typeof Uint8Array.from([]).toBase64 === "function" && typeof Uint8Array.fromBase64 === "function")();
    decodeBase64Builtin = (s, isUrl) => {
      astr("base64", s);
      const re = isUrl ? /^[A-Za-z0-9=_-]+$/ : /^[A-Za-z0-9=+/]+$/;
      const alphabet2 = isUrl ? "base64url" : "base64";
      if (s.length > 0 && !re.test(s))
        throw new Error("invalid base64");
      return Uint8Array.fromBase64(s, { alphabet: alphabet2, lastChunkHandling: "strict" });
    };
    base64 = hasBase64Builtin ? {
      encode(b) {
        abytes2(b);
        return b.toBase64();
      },
      decode(s) {
        return decodeBase64Builtin(s, false);
      }
    } : /* @__PURE__ */ chain(/* @__PURE__ */ radix2(6), /* @__PURE__ */ alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"), /* @__PURE__ */ padding(6), /* @__PURE__ */ join(""));
    base64nopad = /* @__PURE__ */ chain(/* @__PURE__ */ radix2(6), /* @__PURE__ */ alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"), /* @__PURE__ */ join(""));
    base64url = hasBase64Builtin ? {
      encode(b) {
        abytes2(b);
        return b.toBase64({ alphabet: "base64url" });
      },
      decode(s) {
        return decodeBase64Builtin(s, true);
      }
    } : /* @__PURE__ */ chain(/* @__PURE__ */ radix2(6), /* @__PURE__ */ alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"), /* @__PURE__ */ padding(6), /* @__PURE__ */ join(""));
    base64urlnopad = /* @__PURE__ */ chain(/* @__PURE__ */ radix2(6), /* @__PURE__ */ alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"), /* @__PURE__ */ join(""));
    genBase58 = /* @__NO_SIDE_EFFECTS__ */ (abc) => /* @__PURE__ */ chain(/* @__PURE__ */ radix(58), /* @__PURE__ */ alphabet(abc), /* @__PURE__ */ join(""));
    base58 = /* @__PURE__ */ genBase58("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz");
    base58flickr = /* @__PURE__ */ genBase58("123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ");
    base58xrp = /* @__PURE__ */ genBase58("rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz");
    XMR_BLOCK_LEN = [0, 2, 3, 5, 6, 7, 9, 10, 11];
    base58xmr = {
      encode(data) {
        let res = "";
        for (let i = 0; i < data.length; i += 8) {
          const block = data.subarray(i, i + 8);
          res += base58.encode(block).padStart(XMR_BLOCK_LEN[block.length], "1");
        }
        return res;
      },
      decode(str2) {
        let res = [];
        for (let i = 0; i < str2.length; i += 11) {
          const slice = str2.slice(i, i + 11);
          const blockLen = XMR_BLOCK_LEN.indexOf(slice.length);
          const block = base58.decode(slice);
          for (let j = 0; j < block.length - blockLen; j++) {
            if (block[j] !== 0)
              throw new Error("base58xmr: wrong padding");
          }
          res = res.concat(Array.from(block.slice(block.length - blockLen)));
        }
        return Uint8Array.from(res);
      }
    };
    createBase58check = (sha2562) => /* @__PURE__ */ chain(checksum(4, (data) => sha2562(sha2562(data))), base58);
    base58check = createBase58check;
    BECH_ALPHABET = /* @__PURE__ */ chain(/* @__PURE__ */ alphabet("qpzry9x8gf2tvdw0s3jn54khce6mua7l"), /* @__PURE__ */ join(""));
    POLYMOD_GENERATORS = [996825010, 642813549, 513874426, 1027748829, 705979059];
    bech32 = /* @__PURE__ */ genBech32("bech32");
    bech32m = /* @__PURE__ */ genBech32("bech32m");
    utf8 = {
      encode: (data) => new TextDecoder().decode(data),
      decode: (str2) => new TextEncoder().encode(str2)
    };
    hasHexBuiltin2 = /* @__PURE__ */ (() => typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function")();
    hexBuiltin = {
      encode(data) {
        abytes2(data);
        return data.toHex();
      },
      decode(s) {
        astr("hex", s);
        return Uint8Array.fromHex(s);
      }
    };
    hex = hasHexBuiltin2 ? hexBuiltin : /* @__PURE__ */ chain(/* @__PURE__ */ radix2(4), /* @__PURE__ */ alphabet("0123456789abcdef"), /* @__PURE__ */ join(""), /* @__PURE__ */ normalize((s) => {
      if (typeof s !== "string" || s.length % 2 !== 0)
        throw new TypeError(`hex.decode: expected string, got ${typeof s} with length ${s.length}`);
      return s.toLowerCase();
    }));
    CODERS = {
      utf8,
      hex,
      base16,
      base32,
      base64,
      base64url,
      base58,
      base58xmr
    };
    coderTypeError = "Invalid encoding type. Available types: utf8, hex, base16, base32, base64, base64url, base58, base58xmr";
    bytesToString = (type, bytes2) => {
      if (typeof type !== "string" || !CODERS.hasOwnProperty(type))
        throw new TypeError(coderTypeError);
      if (!isBytes2(bytes2))
        throw new TypeError("bytesToString() expects Uint8Array");
      return CODERS[type].encode(bytes2);
    };
    str = bytesToString;
    stringToBytes = (type, str2) => {
      if (!CODERS.hasOwnProperty(type))
        throw new TypeError(coderTypeError);
      if (typeof str2 !== "string")
        throw new TypeError("stringToBytes() expects string");
      return CODERS[type].decode(str2);
    };
    bytes = stringToBytes;
  }
});

// node_modules/@noble/ciphers/utils.js
var utils_exports2 = {};
__export(utils_exports2, {
  abool: () => abool2,
  abytes: () => abytes3,
  aexists: () => aexists2,
  anumber: () => anumber3,
  aoutput: () => aoutput2,
  bytesToHex: () => bytesToHex2,
  bytesToNumberBE: () => bytesToNumberBE2,
  bytesToUtf8: () => bytesToUtf8,
  checkOpts: () => checkOpts2,
  clean: () => clean2,
  complexOverlapBytes: () => complexOverlapBytes,
  concatBytes: () => concatBytes2,
  copyBytes: () => copyBytes2,
  createView: () => createView2,
  equalBytes: () => equalBytes,
  getOutput: () => getOutput,
  hexToBytes: () => hexToBytes2,
  hexToNumber: () => hexToNumber2,
  isAligned32: () => isAligned32,
  isBytes: () => isBytes3,
  isLE: () => isLE2,
  managedNonce: () => managedNonce,
  numberToBytesBE: () => numberToBytesBE2,
  overlapBytes: () => overlapBytes,
  randomBytes: () => randomBytes2,
  u32: () => u322,
  u64Lengths: () => u64Lengths,
  u8: () => u82,
  utf8ToBytes: () => utf8ToBytes2,
  wrapCipher: () => wrapCipher
});
function isBytes3(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function abool2(b) {
  if (typeof b !== "boolean")
    throw new Error(`boolean expected, not ${b}`);
}
function anumber3(n) {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new Error("positive integer expected, got " + n);
}
function abytes3(value, length, title = "") {
  const bytes2 = isBytes3(value);
  const len = value?.length;
  const needsLen = length !== void 0;
  if (!bytes2 || needsLen && len !== length) {
    const prefix = title && `"${title}" `;
    const ofLen = needsLen ? ` of length ${length}` : "";
    const got = bytes2 ? `length=${len}` : `type=${typeof value}`;
    throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
  }
  return value;
}
function aexists2(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("Hash instance has been destroyed");
  if (checkFinished && instance.finished)
    throw new Error("Hash#digest() has already been called");
}
function aoutput2(out, instance) {
  abytes3(out, void 0, "output");
  const min = instance.outputLen;
  if (out.length < min) {
    throw new Error("digestInto() expects output buffer of length at least " + min);
  }
}
function u82(arr) {
  return new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
}
function u322(arr) {
  return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
}
function clean2(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView2(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function bytesToHex2(bytes2) {
  abytes3(bytes2);
  if (hasHexBuiltin3)
    return bytes2.toHex();
  let hex2 = "";
  for (let i = 0; i < bytes2.length; i++) {
    hex2 += hexes2[bytes2[i]];
  }
  return hex2;
}
function asciiToBase162(ch) {
  if (ch >= asciis2._0 && ch <= asciis2._9)
    return ch - asciis2._0;
  if (ch >= asciis2.A && ch <= asciis2.F)
    return ch - (asciis2.A - 10);
  if (ch >= asciis2.a && ch <= asciis2.f)
    return ch - (asciis2.a - 10);
  return;
}
function hexToBytes2(hex2) {
  if (typeof hex2 !== "string")
    throw new Error("hex string expected, got " + typeof hex2);
  if (hasHexBuiltin3)
    return Uint8Array.fromHex(hex2);
  const hl = hex2.length;
  const al = hl / 2;
  if (hl % 2)
    throw new Error("hex string expected, got unpadded hex of length " + hl);
  const array = new Uint8Array(al);
  for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
    const n1 = asciiToBase162(hex2.charCodeAt(hi));
    const n2 = asciiToBase162(hex2.charCodeAt(hi + 1));
    if (n1 === void 0 || n2 === void 0) {
      const char = hex2[hi] + hex2[hi + 1];
      throw new Error('hex string expected, got non-hex character "' + char + '" at index ' + hi);
    }
    array[ai] = n1 * 16 + n2;
  }
  return array;
}
function hexToNumber2(hex2) {
  if (typeof hex2 !== "string")
    throw new Error("hex string expected, got " + typeof hex2);
  return BigInt(hex2 === "" ? "0" : "0x" + hex2);
}
function bytesToNumberBE2(bytes2) {
  return hexToNumber2(bytesToHex2(bytes2));
}
function numberToBytesBE2(n, len) {
  return hexToBytes2(n.toString(16).padStart(len * 2, "0"));
}
function utf8ToBytes2(str2) {
  if (typeof str2 !== "string")
    throw new Error("string expected");
  return new Uint8Array(new TextEncoder().encode(str2));
}
function bytesToUtf8(bytes2) {
  return new TextDecoder().decode(bytes2);
}
function overlapBytes(a, b) {
  return a.buffer === b.buffer && // best we can do, may fail with an obscure Proxy
  a.byteOffset < b.byteOffset + b.byteLength && // a starts before b end
  b.byteOffset < a.byteOffset + a.byteLength;
}
function complexOverlapBytes(input, output) {
  if (overlapBytes(input, output) && input.byteOffset < output.byteOffset)
    throw new Error("complex overlap of input and output is not supported");
}
function concatBytes2(...arrays) {
  let sum = 0;
  for (let i = 0; i < arrays.length; i++) {
    const a = arrays[i];
    abytes3(a);
    sum += a.length;
  }
  const res = new Uint8Array(sum);
  for (let i = 0, pad = 0; i < arrays.length; i++) {
    const a = arrays[i];
    res.set(a, pad);
    pad += a.length;
  }
  return res;
}
function checkOpts2(defaults, opts) {
  if (opts == null || typeof opts !== "object")
    throw new Error("options must be defined");
  const merged = Object.assign(defaults, opts);
  return merged;
}
function equalBytes(a, b) {
  if (a.length !== b.length)
    return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++)
    diff |= a[i] ^ b[i];
  return diff === 0;
}
function getOutput(expectedLength, out, onlyAligned = true) {
  if (out === void 0)
    return new Uint8Array(expectedLength);
  if (out.length !== expectedLength)
    throw new Error('"output" expected Uint8Array of length ' + expectedLength + ", got: " + out.length);
  if (onlyAligned && !isAligned32(out))
    throw new Error("invalid output, must be aligned");
  return out;
}
function u64Lengths(dataLength, aadLength, isLE3) {
  abool2(isLE3);
  const num2 = new Uint8Array(16);
  const view = createView2(num2);
  view.setBigUint64(0, BigInt(aadLength), isLE3);
  view.setBigUint64(8, BigInt(dataLength), isLE3);
  return num2;
}
function isAligned32(bytes2) {
  return bytes2.byteOffset % 4 === 0;
}
function copyBytes2(bytes2) {
  return Uint8Array.from(bytes2);
}
function randomBytes2(bytesLength = 32) {
  const cr = typeof globalThis === "object" ? globalThis.crypto : null;
  if (typeof cr?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined");
  return cr.getRandomValues(new Uint8Array(bytesLength));
}
function managedNonce(fn, randomBytes_ = randomBytes2) {
  const { nonceLength } = fn;
  anumber3(nonceLength);
  const addNonce = (nonce, ciphertext) => {
    const out = concatBytes2(nonce, ciphertext);
    ciphertext.fill(0);
    return out;
  };
  return ((key, ...args) => ({
    encrypt(plaintext) {
      abytes3(plaintext);
      const nonce = randomBytes_(nonceLength);
      const encrypted = fn(key, nonce, ...args).encrypt(plaintext);
      if (encrypted instanceof Promise)
        return encrypted.then((ct) => addNonce(nonce, ct));
      return addNonce(nonce, encrypted);
    },
    decrypt(ciphertext) {
      abytes3(ciphertext);
      const nonce = ciphertext.subarray(0, nonceLength);
      const decrypted = ciphertext.subarray(nonceLength);
      return fn(key, nonce, ...args).decrypt(decrypted);
    }
  }));
}
var isLE2, hasHexBuiltin3, hexes2, asciis2, wrapCipher;
var init_utils3 = __esm({
  "node_modules/@noble/ciphers/utils.js"() {
    isLE2 = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
    hasHexBuiltin3 = /* @__PURE__ */ (() => (
      // @ts-ignore
      typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
    ))();
    hexes2 = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
    asciis2 = { _0: 48, _9: 57, A: 65, F: 70, a: 97, f: 102 };
    wrapCipher = /* @__NO_SIDE_EFFECTS__ */ (params, constructor) => {
      function wrappedCipher(key, ...args) {
        abytes3(key, void 0, "key");
        if (!isLE2)
          throw new Error("Non little-endian hardware is not yet supported");
        if (params.nonceLength !== void 0) {
          const nonce = args[0];
          abytes3(nonce, params.varSizeNonce ? void 0 : params.nonceLength, "nonce");
        }
        const tagl = params.tagLength;
        if (tagl && args[1] !== void 0)
          abytes3(args[1], void 0, "AAD");
        const cipher = constructor(key, ...args);
        const checkOutput = (fnLength, output) => {
          if (output !== void 0) {
            if (fnLength !== 2)
              throw new Error("cipher output not supported");
            abytes3(output, void 0, "output");
          }
        };
        let called = false;
        const wrCipher = {
          encrypt(data, output) {
            if (called)
              throw new Error("cannot encrypt() twice with same key + nonce");
            called = true;
            abytes3(data);
            checkOutput(cipher.encrypt.length, output);
            return cipher.encrypt(data, output);
          },
          decrypt(data, output) {
            abytes3(data);
            if (tagl && data.length < tagl)
              throw new Error('"ciphertext" expected length bigger than tagLength=' + tagl);
            checkOutput(cipher.decrypt.length, output);
            return cipher.decrypt(data, output);
          }
        };
        return wrCipher;
      }
      Object.assign(wrappedCipher, params);
      return wrappedCipher;
    };
  }
});

// node_modules/@noble/ciphers/_polyval.js
function _toGHASHKey(k) {
  k.reverse();
  const hiBit = k[15] & 1;
  let carry = 0;
  for (let i = 0; i < k.length; i++) {
    const t = k[i];
    k[i] = t >>> 1 | carry;
    carry = (t & 1) << 7;
  }
  k[0] ^= -hiBit & 225;
  return k;
}
function wrapConstructorWithKey(hashCons) {
  const hashC = (msg, key) => hashCons(key, msg.length).update(msg).digest();
  const tmp = hashCons(new Uint8Array(16), 0);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.create = (key, expectedLength) => hashCons(key, expectedLength);
  return hashC;
}
var BLOCK_SIZE, ZEROS16, ZEROS32, POLY, mul2, swapLE, estimateWindow, GHASH, Polyval, ghash, polyval;
var init_polyval = __esm({
  "node_modules/@noble/ciphers/_polyval.js"() {
    init_utils3();
    BLOCK_SIZE = 16;
    ZEROS16 = /* @__PURE__ */ new Uint8Array(16);
    ZEROS32 = u322(ZEROS16);
    POLY = 225;
    mul2 = (s0, s1, s2, s3) => {
      const hiBit = s3 & 1;
      return {
        s3: s2 << 31 | s3 >>> 1,
        s2: s1 << 31 | s2 >>> 1,
        s1: s0 << 31 | s1 >>> 1,
        s0: s0 >>> 1 ^ POLY << 24 & -(hiBit & 1)
        // reduce % poly
      };
    };
    swapLE = (n) => (n >>> 0 & 255) << 24 | (n >>> 8 & 255) << 16 | (n >>> 16 & 255) << 8 | n >>> 24 & 255 | 0;
    estimateWindow = (bytes2) => {
      if (bytes2 > 64 * 1024)
        return 8;
      if (bytes2 > 1024)
        return 4;
      return 2;
    };
    GHASH = class {
      blockLen = BLOCK_SIZE;
      outputLen = BLOCK_SIZE;
      s0 = 0;
      s1 = 0;
      s2 = 0;
      s3 = 0;
      finished = false;
      t;
      W;
      windowSize;
      // We select bits per window adaptively based on expectedLength
      constructor(key, expectedLength) {
        abytes3(key, 16, "key");
        key = copyBytes2(key);
        const kView = createView2(key);
        let k0 = kView.getUint32(0, false);
        let k1 = kView.getUint32(4, false);
        let k2 = kView.getUint32(8, false);
        let k3 = kView.getUint32(12, false);
        const doubles = [];
        for (let i = 0; i < 128; i++) {
          doubles.push({ s0: swapLE(k0), s1: swapLE(k1), s2: swapLE(k2), s3: swapLE(k3) });
          ({ s0: k0, s1: k1, s2: k2, s3: k3 } = mul2(k0, k1, k2, k3));
        }
        const W = estimateWindow(expectedLength || 1024);
        if (![1, 2, 4, 8].includes(W))
          throw new Error("ghash: invalid window size, expected 2, 4 or 8");
        this.W = W;
        const bits = 128;
        const windows = bits / W;
        const windowSize = this.windowSize = 2 ** W;
        const items = [];
        for (let w = 0; w < windows; w++) {
          for (let byte = 0; byte < windowSize; byte++) {
            let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
            for (let j = 0; j < W; j++) {
              const bit = byte >>> W - j - 1 & 1;
              if (!bit)
                continue;
              const { s0: d0, s1: d1, s2: d2, s3: d3 } = doubles[W * w + j];
              s0 ^= d0, s1 ^= d1, s2 ^= d2, s3 ^= d3;
            }
            items.push({ s0, s1, s2, s3 });
          }
        }
        this.t = items;
      }
      _updateBlock(s0, s1, s2, s3) {
        s0 ^= this.s0, s1 ^= this.s1, s2 ^= this.s2, s3 ^= this.s3;
        const { W, t, windowSize } = this;
        let o0 = 0, o1 = 0, o2 = 0, o3 = 0;
        const mask = (1 << W) - 1;
        let w = 0;
        for (const num2 of [s0, s1, s2, s3]) {
          for (let bytePos = 0; bytePos < 4; bytePos++) {
            const byte = num2 >>> 8 * bytePos & 255;
            for (let bitPos = 8 / W - 1; bitPos >= 0; bitPos--) {
              const bit = byte >>> W * bitPos & mask;
              const { s0: e0, s1: e1, s2: e2, s3: e3 } = t[w * windowSize + bit];
              o0 ^= e0, o1 ^= e1, o2 ^= e2, o3 ^= e3;
              w += 1;
            }
          }
        }
        this.s0 = o0;
        this.s1 = o1;
        this.s2 = o2;
        this.s3 = o3;
      }
      update(data) {
        aexists2(this);
        abytes3(data);
        data = copyBytes2(data);
        const b32 = u322(data);
        const blocks = Math.floor(data.length / BLOCK_SIZE);
        const left = data.length % BLOCK_SIZE;
        for (let i = 0; i < blocks; i++) {
          this._updateBlock(b32[i * 4 + 0], b32[i * 4 + 1], b32[i * 4 + 2], b32[i * 4 + 3]);
        }
        if (left) {
          ZEROS16.set(data.subarray(blocks * BLOCK_SIZE));
          this._updateBlock(ZEROS32[0], ZEROS32[1], ZEROS32[2], ZEROS32[3]);
          clean2(ZEROS32);
        }
        return this;
      }
      destroy() {
        const { t } = this;
        for (const elm of t) {
          elm.s0 = 0, elm.s1 = 0, elm.s2 = 0, elm.s3 = 0;
        }
      }
      digestInto(out) {
        aexists2(this);
        aoutput2(out, this);
        this.finished = true;
        const { s0, s1, s2, s3 } = this;
        const o32 = u322(out);
        o32[0] = s0;
        o32[1] = s1;
        o32[2] = s2;
        o32[3] = s3;
        return out;
      }
      digest() {
        const res = new Uint8Array(BLOCK_SIZE);
        this.digestInto(res);
        this.destroy();
        return res;
      }
    };
    Polyval = class extends GHASH {
      constructor(key, expectedLength) {
        abytes3(key);
        const ghKey = _toGHASHKey(copyBytes2(key));
        super(ghKey, expectedLength);
        clean2(ghKey);
      }
      update(data) {
        aexists2(this);
        abytes3(data);
        data = copyBytes2(data);
        const b32 = u322(data);
        const left = data.length % BLOCK_SIZE;
        const blocks = Math.floor(data.length / BLOCK_SIZE);
        for (let i = 0; i < blocks; i++) {
          this._updateBlock(swapLE(b32[i * 4 + 3]), swapLE(b32[i * 4 + 2]), swapLE(b32[i * 4 + 1]), swapLE(b32[i * 4 + 0]));
        }
        if (left) {
          ZEROS16.set(data.subarray(blocks * BLOCK_SIZE));
          this._updateBlock(swapLE(ZEROS32[3]), swapLE(ZEROS32[2]), swapLE(ZEROS32[1]), swapLE(ZEROS32[0]));
          clean2(ZEROS32);
        }
        return this;
      }
      digestInto(out) {
        aexists2(this);
        aoutput2(out, this);
        this.finished = true;
        const { s0, s1, s2, s3 } = this;
        const o32 = u322(out);
        o32[0] = s0;
        o32[1] = s1;
        o32[2] = s2;
        o32[3] = s3;
        return out.reverse();
      }
    };
    ghash = wrapConstructorWithKey((key, expectedLength) => new GHASH(key, expectedLength));
    polyval = wrapConstructorWithKey((key, expectedLength) => new Polyval(key, expectedLength));
  }
});

// node_modules/@noble/ciphers/aes.js
var aes_exports = {};
__export(aes_exports, {
  aeskw: () => aeskw,
  aeskwp: () => aeskwp,
  aessiv: () => aessiv2,
  cbc: () => cbc,
  cfb: () => cfb,
  cmac: () => cmac,
  ctr: () => ctr,
  ecb: () => ecb,
  gcm: () => gcm,
  gcmsiv: () => gcmsiv,
  rngAesCtrDrbg128: () => rngAesCtrDrbg128,
  rngAesCtrDrbg256: () => rngAesCtrDrbg256,
  siv: () => siv,
  unsafe: () => unsafe
});
function validateKeyLength(key) {
  if (![16, 24, 32].includes(key.length))
    throw new Error('"aes key" expected Uint8Array of length 16/24/32, got length=' + key.length);
}
function mul22(n) {
  return n << 1 ^ POLY2 & -(n >> 7);
}
function mul(a, b) {
  let res = 0;
  for (; b > 0; b >>= 1) {
    res ^= a & -(b & 1);
    a = mul22(a);
  }
  return res;
}
function genTtable(sbox2, fn) {
  if (sbox2.length !== 256)
    throw new Error("Wrong sbox length");
  const T0 = new Uint32Array(256).map((_, j) => fn(sbox2[j]));
  const T1 = T0.map(rotl32_8);
  const T2 = T1.map(rotl32_8);
  const T3 = T2.map(rotl32_8);
  const T01 = new Uint32Array(256 * 256);
  const T23 = new Uint32Array(256 * 256);
  const sbox22 = new Uint16Array(256 * 256);
  for (let i = 0; i < 256; i++) {
    for (let j = 0; j < 256; j++) {
      const idx = i * 256 + j;
      T01[idx] = T0[i] ^ T1[j];
      T23[idx] = T2[i] ^ T3[j];
      sbox22[idx] = sbox2[i] << 8 | sbox2[j];
    }
  }
  return { sbox: sbox2, sbox2: sbox22, T0, T1, T2, T3, T01, T23 };
}
function expandKeyLE(key) {
  abytes3(key);
  const len = key.length;
  validateKeyLength(key);
  const { sbox2 } = tableEncoding;
  const toClean = [];
  if (!isAligned32(key))
    toClean.push(key = copyBytes2(key));
  const k32 = u322(key);
  const Nk = k32.length;
  const subByte = (n) => applySbox(sbox2, n, n, n, n);
  const xk = new Uint32Array(len + 28);
  xk.set(k32);
  for (let i = Nk; i < xk.length; i++) {
    let t = xk[i - 1];
    if (i % Nk === 0)
      t = subByte(rotr32_8(t)) ^ xPowers[i / Nk - 1];
    else if (Nk > 6 && i % Nk === 4)
      t = subByte(t);
    xk[i] = xk[i - Nk] ^ t;
  }
  clean2(...toClean);
  return xk;
}
function expandKeyDecLE(key) {
  const encKey = expandKeyLE(key);
  const xk = encKey.slice();
  const Nk = encKey.length;
  const { sbox2 } = tableEncoding;
  const { T0, T1, T2, T3 } = tableDecoding;
  for (let i = 0; i < Nk; i += 4) {
    for (let j = 0; j < 4; j++)
      xk[i + j] = encKey[Nk - i - 4 + j];
  }
  clean2(encKey);
  for (let i = 4; i < Nk - 4; i++) {
    const x = xk[i];
    const w = applySbox(sbox2, x, x, x, x);
    xk[i] = T0[w & 255] ^ T1[w >>> 8 & 255] ^ T2[w >>> 16 & 255] ^ T3[w >>> 24];
  }
  return xk;
}
function apply0123(T01, T23, s0, s1, s2, s3) {
  return T01[s0 << 8 & 65280 | s1 >>> 8 & 255] ^ T23[s2 >>> 8 & 65280 | s3 >>> 24 & 255];
}
function applySbox(sbox2, s0, s1, s2, s3) {
  return sbox2[s0 & 255 | s1 & 65280] | sbox2[s2 >>> 16 & 255 | s3 >>> 16 & 65280] << 16;
}
function encrypt(xk, s0, s1, s2, s3) {
  const { sbox2, T01, T23 } = tableEncoding;
  let k = 0;
  s0 ^= xk[k++], s1 ^= xk[k++], s2 ^= xk[k++], s3 ^= xk[k++];
  const rounds = xk.length / 4 - 2;
  for (let i = 0; i < rounds; i++) {
    const t02 = xk[k++] ^ apply0123(T01, T23, s0, s1, s2, s3);
    const t12 = xk[k++] ^ apply0123(T01, T23, s1, s2, s3, s0);
    const t22 = xk[k++] ^ apply0123(T01, T23, s2, s3, s0, s1);
    const t32 = xk[k++] ^ apply0123(T01, T23, s3, s0, s1, s2);
    s0 = t02, s1 = t12, s2 = t22, s3 = t32;
  }
  const t0 = xk[k++] ^ applySbox(sbox2, s0, s1, s2, s3);
  const t1 = xk[k++] ^ applySbox(sbox2, s1, s2, s3, s0);
  const t2 = xk[k++] ^ applySbox(sbox2, s2, s3, s0, s1);
  const t3 = xk[k++] ^ applySbox(sbox2, s3, s0, s1, s2);
  return { s0: t0, s1: t1, s2: t2, s3: t3 };
}
function decrypt(xk, s0, s1, s2, s3) {
  const { sbox2, T01, T23 } = tableDecoding;
  let k = 0;
  s0 ^= xk[k++], s1 ^= xk[k++], s2 ^= xk[k++], s3 ^= xk[k++];
  const rounds = xk.length / 4 - 2;
  for (let i = 0; i < rounds; i++) {
    const t02 = xk[k++] ^ apply0123(T01, T23, s0, s3, s2, s1);
    const t12 = xk[k++] ^ apply0123(T01, T23, s1, s0, s3, s2);
    const t22 = xk[k++] ^ apply0123(T01, T23, s2, s1, s0, s3);
    const t32 = xk[k++] ^ apply0123(T01, T23, s3, s2, s1, s0);
    s0 = t02, s1 = t12, s2 = t22, s3 = t32;
  }
  const t0 = xk[k++] ^ applySbox(sbox2, s0, s3, s2, s1);
  const t1 = xk[k++] ^ applySbox(sbox2, s1, s0, s3, s2);
  const t2 = xk[k++] ^ applySbox(sbox2, s2, s1, s0, s3);
  const t3 = xk[k++] ^ applySbox(sbox2, s3, s2, s1, s0);
  return { s0: t0, s1: t1, s2: t2, s3: t3 };
}
function ctrCounter(xk, nonce, src, dst) {
  abytes3(nonce, BLOCK_SIZE2, "nonce");
  abytes3(src);
  const srcLen = src.length;
  dst = getOutput(srcLen, dst);
  complexOverlapBytes(src, dst);
  const ctr2 = nonce;
  const c32 = u322(ctr2);
  let { s0, s1, s2, s3 } = encrypt(xk, c32[0], c32[1], c32[2], c32[3]);
  const src32 = u322(src);
  const dst32 = u322(dst);
  for (let i = 0; i + 4 <= src32.length; i += 4) {
    dst32[i + 0] = src32[i + 0] ^ s0;
    dst32[i + 1] = src32[i + 1] ^ s1;
    dst32[i + 2] = src32[i + 2] ^ s2;
    dst32[i + 3] = src32[i + 3] ^ s3;
    incBytes(ctr2, false, 1);
    ({ s0, s1, s2, s3 } = encrypt(xk, c32[0], c32[1], c32[2], c32[3]));
  }
  const start = BLOCK_SIZE2 * Math.floor(src32.length / BLOCK_SIZE32);
  if (start < srcLen) {
    const b32 = new Uint32Array([s0, s1, s2, s3]);
    const buf = u82(b32);
    for (let i = start, pos = 0; i < srcLen; i++, pos++)
      dst[i] = src[i] ^ buf[pos];
    clean2(b32);
  }
  return dst;
}
function ctr32(xk, isLE3, nonce, src, dst) {
  abytes3(nonce, BLOCK_SIZE2, "nonce");
  abytes3(src);
  dst = getOutput(src.length, dst);
  const ctr2 = nonce;
  const c32 = u322(ctr2);
  const view = createView2(ctr2);
  const src32 = u322(src);
  const dst32 = u322(dst);
  const ctrPos = isLE3 ? 0 : 12;
  const srcLen = src.length;
  let ctrNum = view.getUint32(ctrPos, isLE3);
  let { s0, s1, s2, s3 } = encrypt(xk, c32[0], c32[1], c32[2], c32[3]);
  for (let i = 0; i + 4 <= src32.length; i += 4) {
    dst32[i + 0] = src32[i + 0] ^ s0;
    dst32[i + 1] = src32[i + 1] ^ s1;
    dst32[i + 2] = src32[i + 2] ^ s2;
    dst32[i + 3] = src32[i + 3] ^ s3;
    ctrNum = ctrNum + 1 >>> 0;
    view.setUint32(ctrPos, ctrNum, isLE3);
    ({ s0, s1, s2, s3 } = encrypt(xk, c32[0], c32[1], c32[2], c32[3]));
  }
  const start = BLOCK_SIZE2 * Math.floor(src32.length / BLOCK_SIZE32);
  if (start < srcLen) {
    const b32 = new Uint32Array([s0, s1, s2, s3]);
    const buf = u82(b32);
    for (let i = start, pos = 0; i < srcLen; i++, pos++)
      dst[i] = src[i] ^ buf[pos];
    clean2(b32);
  }
  return dst;
}
function validateBlockDecrypt(data) {
  abytes3(data);
  if (data.length % BLOCK_SIZE2 !== 0) {
    throw new Error("aes-(cbc/ecb).decrypt ciphertext should consist of blocks with size " + BLOCK_SIZE2);
  }
}
function validateBlockEncrypt(plaintext, pcks5, dst) {
  abytes3(plaintext);
  let outLen = plaintext.length;
  const remaining = outLen % BLOCK_SIZE2;
  if (!pcks5 && remaining !== 0)
    throw new Error("aec/(cbc-ecb): unpadded plaintext with disabled padding");
  if (!isAligned32(plaintext))
    plaintext = copyBytes2(plaintext);
  const b = u322(plaintext);
  if (pcks5) {
    let left = BLOCK_SIZE2 - remaining;
    if (!left)
      left = BLOCK_SIZE2;
    outLen = outLen + left;
  }
  dst = getOutput(outLen, dst);
  complexOverlapBytes(plaintext, dst);
  const o = u322(dst);
  return { b, o, out: dst };
}
function validatePCKS(data, pcks5) {
  if (!pcks5)
    return data;
  const len = data.length;
  if (!len)
    throw new Error("aes/pcks5: empty ciphertext not allowed");
  const lastByte = data[len - 1];
  if (lastByte <= 0 || lastByte > 16)
    throw new Error("aes/pcks5: wrong padding");
  const out = data.subarray(0, -lastByte);
  for (let i = 0; i < lastByte; i++)
    if (data[len - i - 1] !== lastByte)
      throw new Error("aes/pcks5: wrong padding");
  return out;
}
function padPCKS(left) {
  const tmp = new Uint8Array(16);
  const tmp32 = u322(tmp);
  tmp.set(left);
  const paddingByte = BLOCK_SIZE2 - left.length;
  for (let i = BLOCK_SIZE2 - paddingByte; i < BLOCK_SIZE2; i++)
    tmp[i] = paddingByte;
  return tmp32;
}
function computeTag(fn, isLE3, key, data, AAD) {
  const aadLength = AAD ? AAD.length : 0;
  const h = fn.create(key, data.length + aadLength);
  if (AAD)
    h.update(AAD);
  const num2 = u64Lengths(8 * data.length, 8 * aadLength, isLE3);
  h.update(data);
  h.update(num2);
  const res = h.digest();
  clean2(num2);
  return res;
}
function isBytes32(a) {
  return a instanceof Uint32Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint32Array";
}
function encryptBlock(xk, block) {
  abytes3(block, 16, "block");
  if (!isBytes32(xk))
    throw new Error("_encryptBlock accepts result of expandKeyLE");
  const b32 = u322(block);
  let { s0, s1, s2, s3 } = encrypt(xk, b32[0], b32[1], b32[2], b32[3]);
  b32[0] = s0, b32[1] = s1, b32[2] = s2, b32[3] = s3;
  return block;
}
function decryptBlock(xk, block) {
  abytes3(block, 16, "block");
  if (!isBytes32(xk))
    throw new Error("_decryptBlock accepts result of expandKeyLE");
  const b32 = u322(block);
  let { s0, s1, s2, s3 } = decrypt(xk, b32[0], b32[1], b32[2], b32[3]);
  b32[0] = s0, b32[1] = s1, b32[2] = s2, b32[3] = s3;
  return block;
}
function dbl(block) {
  let carry = 0;
  for (let i = BLOCK_SIZE2 - 1; i >= 0; i--) {
    const newCarry = (block[i] & 128) >>> 7;
    block[i] = block[i] << 1 | carry;
    carry = newCarry;
  }
  if (carry) {
    block[BLOCK_SIZE2 - 1] ^= 135;
  }
  return block;
}
function xorBlock(a, b) {
  if (a.length !== b.length)
    throw new Error("xorBlock: blocks must have same length");
  for (let i = 0; i < a.length; i++) {
    a[i] = a[i] ^ b[i];
  }
  return a;
}
function xorend(a, b) {
  if (b.length > a.length) {
    throw new Error("xorend: len(B) must be less than or equal to len(A)");
  }
  const offset = a.length - b.length;
  for (let i = 0; i < b.length; i++) {
    a[offset + i] = a[offset + i] ^ b[i];
  }
  return a;
}
function s2v(key, strings) {
  validateKeyLength(key);
  const len = strings.length;
  if (len > 127) {
    throw new Error("s2v: number of input strings must be less than or equal to 127");
  }
  if (len === 0)
    return cmac(key, ONE_BLOCK);
  let d = cmac(key, EMPTY_BLOCK);
  for (let i = 0; i < len - 1; i++) {
    dbl(d);
    const cmacResult = cmac(key, strings[i]);
    xorBlock(d, cmacResult);
    clean2(cmacResult);
  }
  const s_n = strings[len - 1];
  let t;
  if (s_n.byteLength >= BLOCK_SIZE2) {
    t = xorend(Uint8Array.from(s_n), d);
  } else {
    const paddedSn = new Uint8Array(BLOCK_SIZE2);
    paddedSn.set(s_n);
    paddedSn[s_n.length] = 128;
    t = xorBlock(dbl(d), paddedSn);
    clean2(paddedSn);
  }
  const result = cmac(key, t);
  clean2(d, t);
  return result;
}
var BLOCK_SIZE2, BLOCK_SIZE32, EMPTY_BLOCK, ONE_BLOCK, POLY2, incBytes, sbox, invSbox, rotr32_8, rotl32_8, byteSwap2, tableEncoding, tableDecoding, xPowers, ctr, ecb, cbc, cfb, gcm, limit, gcmsiv, AESW, AESKW_IV, aeskw, AESKWP_IV, aeskwp, _AesCtrDRBG, createAesDrbg, rngAesCtrDrbg128, rngAesCtrDrbg256, _CMAC, cmac, siv, aessiv2, unsafe;
var init_aes = __esm({
  "node_modules/@noble/ciphers/aes.js"() {
    init_polyval();
    init_utils3();
    BLOCK_SIZE2 = 16;
    BLOCK_SIZE32 = 4;
    EMPTY_BLOCK = /* @__PURE__ */ new Uint8Array(BLOCK_SIZE2);
    ONE_BLOCK = /* @__PURE__ */ Uint8Array.from([
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      1
    ]);
    POLY2 = 283;
    incBytes = (data, isLE3, carry = 1) => {
      if (!Number.isSafeInteger(carry))
        throw new Error("incBytes: wrong carry " + carry);
      abytes3(data);
      for (let i = 0; i < data.length; i++) {
        const pos = !isLE3 ? data.length - 1 - i : i;
        carry = carry + (data[pos] & 255) | 0;
        data[pos] = carry & 255;
        carry >>>= 8;
      }
    };
    sbox = /* @__PURE__ */ (() => {
      const t = new Uint8Array(256);
      for (let i = 0, x = 1; i < 256; i++, x ^= mul22(x))
        t[i] = x;
      const box = new Uint8Array(256);
      box[0] = 99;
      for (let i = 0; i < 255; i++) {
        let x = t[255 - i];
        x |= x << 8;
        box[t[i]] = (x ^ x >> 4 ^ x >> 5 ^ x >> 6 ^ x >> 7 ^ 99) & 255;
      }
      clean2(t);
      return box;
    })();
    invSbox = /* @__PURE__ */ sbox.map((_, j) => sbox.indexOf(j));
    rotr32_8 = (n) => n << 24 | n >>> 8;
    rotl32_8 = (n) => n << 8 | n >>> 24;
    byteSwap2 = (word) => word << 24 & 4278190080 | word << 8 & 16711680 | word >>> 8 & 65280 | word >>> 24 & 255;
    tableEncoding = /* @__PURE__ */ genTtable(sbox, (s) => mul(s, 3) << 24 | s << 16 | s << 8 | mul(s, 2));
    tableDecoding = /* @__PURE__ */ genTtable(invSbox, (s) => mul(s, 11) << 24 | mul(s, 13) << 16 | mul(s, 9) << 8 | mul(s, 14));
    xPowers = /* @__PURE__ */ (() => {
      const p = new Uint8Array(16);
      for (let i = 0, x = 1; i < 16; i++, x = mul22(x))
        p[i] = x;
      return p;
    })();
    ctr = /* @__PURE__ */ wrapCipher({ blockSize: 16, nonceLength: 16 }, function aesctr(key, nonce) {
      function processCtr(buf, dst) {
        abytes3(buf);
        if (dst !== void 0) {
          abytes3(dst);
          if (!isAligned32(dst))
            throw new Error("unaligned destination");
        }
        const xk = expandKeyLE(key);
        const n = copyBytes2(nonce);
        const toClean = [xk, n];
        if (!isAligned32(buf))
          toClean.push(buf = copyBytes2(buf));
        const out = ctrCounter(xk, n, buf, dst);
        clean2(...toClean);
        return out;
      }
      return {
        encrypt: (plaintext, dst) => processCtr(plaintext, dst),
        decrypt: (ciphertext, dst) => processCtr(ciphertext, dst)
      };
    });
    ecb = /* @__PURE__ */ wrapCipher({ blockSize: 16 }, function aesecb(key, opts = {}) {
      const pcks5 = !opts.disablePadding;
      return {
        encrypt(plaintext, dst) {
          const { b, o, out: _out } = validateBlockEncrypt(plaintext, pcks5, dst);
          const xk = expandKeyLE(key);
          let i = 0;
          for (; i + 4 <= b.length; ) {
            const { s0, s1, s2, s3 } = encrypt(xk, b[i + 0], b[i + 1], b[i + 2], b[i + 3]);
            o[i++] = s0, o[i++] = s1, o[i++] = s2, o[i++] = s3;
          }
          if (pcks5) {
            const tmp32 = padPCKS(plaintext.subarray(i * 4));
            const { s0, s1, s2, s3 } = encrypt(xk, tmp32[0], tmp32[1], tmp32[2], tmp32[3]);
            o[i++] = s0, o[i++] = s1, o[i++] = s2, o[i++] = s3;
          }
          clean2(xk);
          return _out;
        },
        decrypt(ciphertext, dst) {
          validateBlockDecrypt(ciphertext);
          const xk = expandKeyDecLE(key);
          dst = getOutput(ciphertext.length, dst);
          const toClean = [xk];
          if (!isAligned32(ciphertext))
            toClean.push(ciphertext = copyBytes2(ciphertext));
          complexOverlapBytes(ciphertext, dst);
          const b = u322(ciphertext);
          const o = u322(dst);
          for (let i = 0; i + 4 <= b.length; ) {
            const { s0, s1, s2, s3 } = decrypt(xk, b[i + 0], b[i + 1], b[i + 2], b[i + 3]);
            o[i++] = s0, o[i++] = s1, o[i++] = s2, o[i++] = s3;
          }
          clean2(...toClean);
          return validatePCKS(dst, pcks5);
        }
      };
    });
    cbc = /* @__PURE__ */ wrapCipher({ blockSize: 16, nonceLength: 16 }, function aescbc(key, iv, opts = {}) {
      const pcks5 = !opts.disablePadding;
      return {
        encrypt(plaintext, dst) {
          const xk = expandKeyLE(key);
          const { b, o, out: _out } = validateBlockEncrypt(plaintext, pcks5, dst);
          let _iv = iv;
          const toClean = [xk];
          if (!isAligned32(_iv))
            toClean.push(_iv = copyBytes2(_iv));
          const n32 = u322(_iv);
          let s0 = n32[0], s1 = n32[1], s2 = n32[2], s3 = n32[3];
          let i = 0;
          for (; i + 4 <= b.length; ) {
            s0 ^= b[i + 0], s1 ^= b[i + 1], s2 ^= b[i + 2], s3 ^= b[i + 3];
            ({ s0, s1, s2, s3 } = encrypt(xk, s0, s1, s2, s3));
            o[i++] = s0, o[i++] = s1, o[i++] = s2, o[i++] = s3;
          }
          if (pcks5) {
            const tmp32 = padPCKS(plaintext.subarray(i * 4));
            s0 ^= tmp32[0], s1 ^= tmp32[1], s2 ^= tmp32[2], s3 ^= tmp32[3];
            ({ s0, s1, s2, s3 } = encrypt(xk, s0, s1, s2, s3));
            o[i++] = s0, o[i++] = s1, o[i++] = s2, o[i++] = s3;
          }
          clean2(...toClean);
          return _out;
        },
        decrypt(ciphertext, dst) {
          validateBlockDecrypt(ciphertext);
          const xk = expandKeyDecLE(key);
          let _iv = iv;
          const toClean = [xk];
          if (!isAligned32(_iv))
            toClean.push(_iv = copyBytes2(_iv));
          const n32 = u322(_iv);
          dst = getOutput(ciphertext.length, dst);
          if (!isAligned32(ciphertext))
            toClean.push(ciphertext = copyBytes2(ciphertext));
          complexOverlapBytes(ciphertext, dst);
          const b = u322(ciphertext);
          const o = u322(dst);
          let s0 = n32[0], s1 = n32[1], s2 = n32[2], s3 = n32[3];
          for (let i = 0; i + 4 <= b.length; ) {
            const ps0 = s0, ps1 = s1, ps2 = s2, ps3 = s3;
            s0 = b[i + 0], s1 = b[i + 1], s2 = b[i + 2], s3 = b[i + 3];
            const { s0: o0, s1: o1, s2: o2, s3: o3 } = decrypt(xk, s0, s1, s2, s3);
            o[i++] = o0 ^ ps0, o[i++] = o1 ^ ps1, o[i++] = o2 ^ ps2, o[i++] = o3 ^ ps3;
          }
          clean2(...toClean);
          return validatePCKS(dst, pcks5);
        }
      };
    });
    cfb = /* @__PURE__ */ wrapCipher({ blockSize: 16, nonceLength: 16 }, function aescfb(key, iv) {
      function processCfb(src, isEncrypt, dst) {
        abytes3(src);
        const srcLen = src.length;
        dst = getOutput(srcLen, dst);
        if (overlapBytes(src, dst))
          throw new Error("overlapping src and dst not supported.");
        const xk = expandKeyLE(key);
        let _iv = iv;
        const toClean = [xk];
        if (!isAligned32(_iv))
          toClean.push(_iv = copyBytes2(_iv));
        if (!isAligned32(src))
          toClean.push(src = copyBytes2(src));
        const src32 = u322(src);
        const dst32 = u322(dst);
        const next32 = isEncrypt ? dst32 : src32;
        const n32 = u322(_iv);
        let s0 = n32[0], s1 = n32[1], s2 = n32[2], s3 = n32[3];
        for (let i = 0; i + 4 <= src32.length; ) {
          const { s0: e0, s1: e1, s2: e2, s3: e3 } = encrypt(xk, s0, s1, s2, s3);
          dst32[i + 0] = src32[i + 0] ^ e0;
          dst32[i + 1] = src32[i + 1] ^ e1;
          dst32[i + 2] = src32[i + 2] ^ e2;
          dst32[i + 3] = src32[i + 3] ^ e3;
          s0 = next32[i++], s1 = next32[i++], s2 = next32[i++], s3 = next32[i++];
        }
        const start = BLOCK_SIZE2 * Math.floor(src32.length / BLOCK_SIZE32);
        if (start < srcLen) {
          ({ s0, s1, s2, s3 } = encrypt(xk, s0, s1, s2, s3));
          const buf = u82(new Uint32Array([s0, s1, s2, s3]));
          for (let i = start, pos = 0; i < srcLen; i++, pos++)
            dst[i] = src[i] ^ buf[pos];
          clean2(buf);
        }
        clean2(...toClean);
        return dst;
      }
      return {
        encrypt: (plaintext, dst) => processCfb(plaintext, true, dst),
        decrypt: (ciphertext, dst) => processCfb(ciphertext, false, dst)
      };
    });
    gcm = /* @__PURE__ */ wrapCipher({ blockSize: 16, nonceLength: 12, tagLength: 16, varSizeNonce: true }, function aesgcm(key, nonce, AAD) {
      if (nonce.length < 8)
        throw new Error("aes/gcm: invalid nonce length");
      const tagLength = 16;
      function _computeTag(authKey, tagMask, data) {
        const tag = computeTag(ghash, false, authKey, data, AAD);
        for (let i = 0; i < tagMask.length; i++)
          tag[i] ^= tagMask[i];
        return tag;
      }
      function deriveKeys() {
        const xk = expandKeyLE(key);
        const authKey = EMPTY_BLOCK.slice();
        const counter = EMPTY_BLOCK.slice();
        ctr32(xk, false, counter, counter, authKey);
        if (nonce.length === 12) {
          counter.set(nonce);
        } else {
          const nonceLen = EMPTY_BLOCK.slice();
          const view = createView2(nonceLen);
          view.setBigUint64(8, BigInt(nonce.length * 8), false);
          const g = ghash.create(authKey).update(nonce).update(nonceLen);
          g.digestInto(counter);
          g.destroy();
        }
        const tagMask = ctr32(xk, false, counter, EMPTY_BLOCK);
        return { xk, authKey, counter, tagMask };
      }
      return {
        encrypt(plaintext) {
          const { xk, authKey, counter, tagMask } = deriveKeys();
          const out = new Uint8Array(plaintext.length + tagLength);
          const toClean = [xk, authKey, counter, tagMask];
          if (!isAligned32(plaintext))
            toClean.push(plaintext = copyBytes2(plaintext));
          ctr32(xk, false, counter, plaintext, out.subarray(0, plaintext.length));
          const tag = _computeTag(authKey, tagMask, out.subarray(0, out.length - tagLength));
          toClean.push(tag);
          out.set(tag, plaintext.length);
          clean2(...toClean);
          return out;
        },
        decrypt(ciphertext) {
          const { xk, authKey, counter, tagMask } = deriveKeys();
          const toClean = [xk, authKey, tagMask, counter];
          if (!isAligned32(ciphertext))
            toClean.push(ciphertext = copyBytes2(ciphertext));
          const data = ciphertext.subarray(0, -tagLength);
          const passedTag = ciphertext.subarray(-tagLength);
          const tag = _computeTag(authKey, tagMask, data);
          toClean.push(tag);
          if (!equalBytes(tag, passedTag))
            throw new Error("aes/gcm: invalid ghash tag");
          const out = ctr32(xk, false, counter, data);
          clean2(...toClean);
          return out;
        }
      };
    });
    limit = (name, min, max) => (value) => {
      if (!Number.isSafeInteger(value) || min > value || value > max) {
        const minmax = "[" + min + ".." + max + "]";
        throw new Error("" + name + ": expected value in range " + minmax + ", got " + value);
      }
    };
    gcmsiv = /* @__PURE__ */ wrapCipher({ blockSize: 16, nonceLength: 12, tagLength: 16, varSizeNonce: true }, function aessiv(key, nonce, AAD) {
      const tagLength = 16;
      const AAD_LIMIT = limit("AAD", 0, 2 ** 36);
      const PLAIN_LIMIT = limit("plaintext", 0, 2 ** 36);
      const NONCE_LIMIT = limit("nonce", 12, 12);
      const CIPHER_LIMIT = limit("ciphertext", 16, 2 ** 36 + 16);
      abytes3(key);
      validateKeyLength(key);
      NONCE_LIMIT(nonce.length);
      if (AAD !== void 0)
        AAD_LIMIT(AAD.length);
      function deriveKeys() {
        const xk = expandKeyLE(key);
        const encKey = new Uint8Array(key.length);
        const authKey = new Uint8Array(16);
        const toClean = [xk, encKey];
        let _nonce = nonce;
        if (!isAligned32(_nonce))
          toClean.push(_nonce = copyBytes2(_nonce));
        const n32 = u322(_nonce);
        let s0 = 0, s1 = n32[0], s2 = n32[1], s3 = n32[2];
        let counter = 0;
        for (const derivedKey of [authKey, encKey].map(u322)) {
          const d32 = u322(derivedKey);
          for (let i = 0; i < d32.length; i += 2) {
            const { s0: o0, s1: o1 } = encrypt(xk, s0, s1, s2, s3);
            d32[i + 0] = o0;
            d32[i + 1] = o1;
            s0 = ++counter;
          }
        }
        const res = { authKey, encKey: expandKeyLE(encKey) };
        clean2(...toClean);
        return res;
      }
      function _computeTag(encKey, authKey, data) {
        const tag = computeTag(polyval, true, authKey, data, AAD);
        for (let i = 0; i < 12; i++)
          tag[i] ^= nonce[i];
        tag[15] &= 127;
        const t32 = u322(tag);
        let s0 = t32[0], s1 = t32[1], s2 = t32[2], s3 = t32[3];
        ({ s0, s1, s2, s3 } = encrypt(encKey, s0, s1, s2, s3));
        t32[0] = s0, t32[1] = s1, t32[2] = s2, t32[3] = s3;
        return tag;
      }
      function processSiv(encKey, tag, input) {
        let block = copyBytes2(tag);
        block[15] |= 128;
        const res = ctr32(encKey, true, block, input);
        clean2(block);
        return res;
      }
      return {
        encrypt(plaintext) {
          PLAIN_LIMIT(plaintext.length);
          const { encKey, authKey } = deriveKeys();
          const tag = _computeTag(encKey, authKey, plaintext);
          const toClean = [encKey, authKey, tag];
          if (!isAligned32(plaintext))
            toClean.push(plaintext = copyBytes2(plaintext));
          const out = new Uint8Array(plaintext.length + tagLength);
          out.set(tag, plaintext.length);
          out.set(processSiv(encKey, tag, plaintext));
          clean2(...toClean);
          return out;
        },
        decrypt(ciphertext) {
          CIPHER_LIMIT(ciphertext.length);
          const tag = ciphertext.subarray(-tagLength);
          const { encKey, authKey } = deriveKeys();
          const toClean = [encKey, authKey];
          if (!isAligned32(ciphertext))
            toClean.push(ciphertext = copyBytes2(ciphertext));
          const plaintext = processSiv(encKey, tag, ciphertext.subarray(0, -tagLength));
          const expectedTag = _computeTag(encKey, authKey, plaintext);
          toClean.push(expectedTag);
          if (!equalBytes(tag, expectedTag)) {
            clean2(...toClean);
            throw new Error("invalid polyval tag");
          }
          clean2(...toClean);
          return plaintext;
        }
      };
    });
    AESW = {
      /*
      High-level pseudocode:
      ```
      A: u64 = IV
      out = []
      for (let i=0, ctr = 0; i<6; i++) {
        for (const chunk of chunks(plaintext, 8)) {
          A ^= swapEndianess(ctr++)
          [A, res] = chunks(encrypt(A || chunk), 8);
          out ||= res
        }
      }
      out = A || out
      ```
      Decrypt is the same, but reversed.
      */
      encrypt(kek, out) {
        if (out.length >= 2 ** 32)
          throw new Error("plaintext should be less than 4gb");
        const xk = expandKeyLE(kek);
        if (out.length === 16)
          encryptBlock(xk, out);
        else {
          const o32 = u322(out);
          let a0 = o32[0], a1 = o32[1];
          for (let j = 0, ctr2 = 1; j < 6; j++) {
            for (let pos = 2; pos < o32.length; pos += 2, ctr2++) {
              const { s0, s1, s2, s3 } = encrypt(xk, a0, a1, o32[pos], o32[pos + 1]);
              a0 = s0, a1 = s1 ^ byteSwap2(ctr2), o32[pos] = s2, o32[pos + 1] = s3;
            }
          }
          o32[0] = a0, o32[1] = a1;
        }
        xk.fill(0);
      },
      decrypt(kek, out) {
        if (out.length - 8 >= 2 ** 32)
          throw new Error("ciphertext should be less than 4gb");
        const xk = expandKeyDecLE(kek);
        const chunks = out.length / 8 - 1;
        if (chunks === 1)
          decryptBlock(xk, out);
        else {
          const o32 = u322(out);
          let a0 = o32[0], a1 = o32[1];
          for (let j = 0, ctr2 = chunks * 6; j < 6; j++) {
            for (let pos = chunks * 2; pos >= 1; pos -= 2, ctr2--) {
              a1 ^= byteSwap2(ctr2);
              const { s0, s1, s2, s3 } = decrypt(xk, a0, a1, o32[pos], o32[pos + 1]);
              a0 = s0, a1 = s1, o32[pos] = s2, o32[pos + 1] = s3;
            }
          }
          o32[0] = a0, o32[1] = a1;
        }
        xk.fill(0);
      }
    };
    AESKW_IV = /* @__PURE__ */ new Uint8Array(8).fill(166);
    aeskw = /* @__PURE__ */ wrapCipher({ blockSize: 8 }, (kek) => ({
      encrypt(plaintext) {
        if (!plaintext.length || plaintext.length % 8 !== 0)
          throw new Error("invalid plaintext length");
        if (plaintext.length === 8)
          throw new Error("8-byte keys not allowed in AESKW, use AESKWP instead");
        const out = concatBytes2(AESKW_IV, plaintext);
        AESW.encrypt(kek, out);
        return out;
      },
      decrypt(ciphertext) {
        if (ciphertext.length % 8 !== 0 || ciphertext.length < 3 * 8)
          throw new Error("invalid ciphertext length");
        const out = copyBytes2(ciphertext);
        AESW.decrypt(kek, out);
        if (!equalBytes(out.subarray(0, 8), AESKW_IV))
          throw new Error("integrity check failed");
        out.subarray(0, 8).fill(0);
        return out.subarray(8);
      }
    }));
    AESKWP_IV = 2790873510;
    aeskwp = /* @__PURE__ */ wrapCipher({ blockSize: 8 }, (kek) => ({
      encrypt(plaintext) {
        if (!plaintext.length)
          throw new Error("invalid plaintext length");
        const padded = Math.ceil(plaintext.length / 8) * 8;
        const out = new Uint8Array(8 + padded);
        out.set(plaintext, 8);
        const out32 = u322(out);
        out32[0] = AESKWP_IV;
        out32[1] = byteSwap2(plaintext.length);
        AESW.encrypt(kek, out);
        return out;
      },
      decrypt(ciphertext) {
        if (ciphertext.length < 16)
          throw new Error("invalid ciphertext length");
        const out = copyBytes2(ciphertext);
        const o32 = u322(out);
        AESW.decrypt(kek, out);
        const len = byteSwap2(o32[1]) >>> 0;
        const padded = Math.ceil(len / 8) * 8;
        if (o32[0] !== AESKWP_IV || out.length - 8 !== padded)
          throw new Error("integrity check failed");
        for (let i = len; i < padded; i++)
          if (out[8 + i] !== 0)
            throw new Error("integrity check failed");
        out.subarray(0, 8).fill(0);
        return out.subarray(8, 8 + len);
      }
    }));
    _AesCtrDRBG = class {
      blockLen;
      key;
      nonce;
      state;
      reseedCnt;
      constructor(keyLen, seed, personalization) {
        this.blockLen = ctr.blockSize;
        const keyLenBytes = keyLen / 8;
        const nonceLen = 16;
        this.state = new Uint8Array(keyLenBytes + nonceLen);
        this.key = this.state.subarray(0, keyLenBytes);
        this.nonce = this.state.subarray(keyLenBytes, keyLenBytes + nonceLen);
        this.reseedCnt = 1;
        incBytes(this.nonce, false, 1);
        this.addEntropy(seed, personalization);
      }
      update(data) {
        ctr(this.key, this.nonce).encrypt(new Uint8Array(this.state.length), this.state);
        if (data) {
          abytes3(data);
          for (let i = 0; i < data.length; i++)
            this.state[i] ^= data[i];
        }
        incBytes(this.nonce, false, 1);
      }
      addEntropy(seed, info) {
        abytes3(seed, this.state.length, "seed");
        const _seed = seed.slice();
        if (info) {
          abytes3(info);
          if (info.length > _seed.length)
            throw new Error("info length is too big");
          for (let i = 0; i < info.length; i++)
            _seed[i] ^= info[i];
        }
        this.update(_seed);
        _seed.fill(0);
        this.reseedCnt = 1;
      }
      randomBytes(len, info) {
        anumber3(len);
        if (this.reseedCnt++ >= 2 ** 48)
          throw new Error("entropy exhausted");
        if (info)
          this.update(info);
        const res = new Uint8Array(len);
        ctr(this.key, this.nonce).encrypt(res, res);
        incBytes(this.nonce, false, Math.ceil(len / this.blockLen));
        this.update(info);
        return res;
      }
      clean() {
        this.state.fill(0);
        this.reseedCnt = 0;
      }
    };
    createAesDrbg = (keyLen) => {
      return (seed, personalization = void 0) => new _AesCtrDRBG(keyLen, seed, personalization);
    };
    rngAesCtrDrbg128 = /* @__PURE__ */ createAesDrbg(128);
    rngAesCtrDrbg256 = /* @__PURE__ */ createAesDrbg(256);
    _CMAC = class {
      buffer;
      destroyed;
      k1;
      k2;
      xk;
      constructor(key) {
        abytes3(key);
        validateKeyLength(key);
        this.xk = expandKeyLE(key);
        this.buffer = new Uint8Array(0);
        this.destroyed = false;
        const L = new Uint8Array(BLOCK_SIZE2);
        encryptBlock(this.xk, L);
        this.k1 = dbl(L);
        this.k2 = dbl(new Uint8Array(this.k1));
      }
      update(data) {
        const { destroyed, buffer } = this;
        if (destroyed)
          throw new Error("CMAC instance was destroyed");
        abytes3(data);
        const newBuffer = new Uint8Array(buffer.length + data.length);
        newBuffer.set(buffer);
        newBuffer.set(data, buffer.length);
        this.buffer = newBuffer;
        return this;
      }
      // see https://www.rfc-editor.org/rfc/rfc4493.html#section-2.4
      digest() {
        if (this.destroyed)
          throw new Error("CMAC instance was destroyed");
        const { buffer } = this;
        const msgLen = buffer.length;
        let n = Math.ceil(msgLen / BLOCK_SIZE2);
        let flag;
        if (n === 0) {
          n = 1;
          flag = false;
        } else {
          flag = msgLen % BLOCK_SIZE2 === 0;
        }
        const lastBlockStart = (n - 1) * BLOCK_SIZE2;
        const lastBlockData = buffer.subarray(lastBlockStart);
        let m_last;
        if (flag) {
          m_last = xorBlock(new Uint8Array(lastBlockData), this.k1);
        } else {
          const padded = new Uint8Array(BLOCK_SIZE2);
          padded.set(lastBlockData);
          padded[lastBlockData.length] = 128;
          m_last = xorBlock(padded, this.k2);
        }
        let x = new Uint8Array(BLOCK_SIZE2);
        for (let i = 0; i < n - 1; i++) {
          const m_i = buffer.subarray(i * BLOCK_SIZE2, (i + 1) * BLOCK_SIZE2);
          xorBlock(x, m_i);
          encryptBlock(this.xk, x);
        }
        xorBlock(x, m_last);
        encryptBlock(this.xk, x);
        clean2(m_last);
        return x;
      }
      destroy() {
        const { buffer, destroyed, xk, k1, k2 } = this;
        if (destroyed)
          return;
        this.destroyed = true;
        clean2(buffer, xk, k1, k2);
      }
    };
    cmac = (key, message) => new _CMAC(key).update(message).digest();
    cmac.create = (key) => new _CMAC(key);
    siv = () => {
      throw new Error('"siv" from v1 is now "gcmsiv"');
    };
    aessiv2 = /* @__PURE__ */ wrapCipher({ blockSize: 16, tagLength: 16 }, function aessiv3(key, ...AAD) {
      const PLAIN_LIMIT = limit("plaintext", 0, 2 ** 132);
      const CIPHER_LIMIT = limit("ciphertext", 16, 2 ** 132 + 16);
      if (AAD.length > 126) {
        throw new Error('"AAD" number of elements must be less than or equal to 126');
      }
      AAD.forEach((aad) => abytes3(aad));
      abytes3(key);
      if (![32, 48, 64].includes(key.length))
        throw new Error('"aes key" expected Uint8Array of length 32/48/64, got length=' + key.length);
      const k1 = key.subarray(0, key.length / 2);
      const k2 = key.subarray(key.length / 2);
      return {
        // https://datatracker.ietf.org/doc/html/rfc5297.html#section-2.6
        encrypt(plaintext) {
          PLAIN_LIMIT(plaintext.length);
          const v = s2v(k1, [...AAD, plaintext]);
          const q = Uint8Array.from(v);
          q[8] &= 127;
          q[12] &= 127;
          const c = ctr(k2, q).encrypt(plaintext);
          return concatBytes2(v, c);
        },
        // https://datatracker.ietf.org/doc/html/rfc5297.html#section-2.7
        decrypt(ciphertext) {
          CIPHER_LIMIT(ciphertext.length);
          const v = ciphertext.subarray(0, BLOCK_SIZE2);
          const c = ciphertext.subarray(BLOCK_SIZE2);
          const q = Uint8Array.from(v);
          q[8] &= 127;
          q[12] &= 127;
          const p = ctr(k2, q).decrypt(c);
          const t = s2v(k1, [...AAD, p]);
          if (equalBytes(t, v)) {
            return p;
          } else {
            throw new Error("invalid siv tag");
          }
        }
      };
    });
    unsafe = {
      expandKeyLE,
      expandKeyDecLE,
      encrypt,
      decrypt,
      encryptBlock,
      decryptBlock,
      ctrCounter,
      ctr32,
      dbl,
      xorBlock,
      xorend,
      s2v
    };
  }
});

// node_modules/@noble/ciphers/_arx.js
function rotl2(a, b) {
  return a << b | a >>> 32 - b;
}
function isAligned322(b) {
  return b.byteOffset % 4 === 0;
}
function runCipher(core, sigma, key, nonce, data, output, counter, rounds) {
  const len = data.length;
  const block = new Uint8Array(BLOCK_LEN);
  const b32 = u322(block);
  const isAligned = isAligned322(data) && isAligned322(output);
  const d32 = isAligned ? u322(data) : U32_EMPTY;
  const o32 = isAligned ? u322(output) : U32_EMPTY;
  for (let pos = 0; pos < len; counter++) {
    core(sigma, key, nonce, b32, counter, rounds);
    if (counter >= MAX_COUNTER)
      throw new Error("arx: counter overflow");
    const take = Math.min(BLOCK_LEN, len - pos);
    if (isAligned && take === BLOCK_LEN) {
      const pos32 = pos / 4;
      if (pos % 4 !== 0)
        throw new Error("arx: invalid block position");
      for (let j = 0, posj; j < BLOCK_LEN32; j++) {
        posj = pos32 + j;
        o32[posj] = d32[posj] ^ b32[j];
      }
      pos += BLOCK_LEN;
      continue;
    }
    for (let j = 0, posj; j < take; j++) {
      posj = pos + j;
      output[posj] = data[posj] ^ block[j];
    }
    pos += take;
  }
}
function createCipher(core, opts) {
  const { allowShortKeys, extendNonceFn, counterLength, counterRight, rounds } = checkOpts2({ allowShortKeys: false, counterLength: 8, counterRight: false, rounds: 20 }, opts);
  if (typeof core !== "function")
    throw new Error("core must be a function");
  anumber3(counterLength);
  anumber3(rounds);
  abool2(counterRight);
  abool2(allowShortKeys);
  return (key, nonce, data, output, counter = 0) => {
    abytes3(key, void 0, "key");
    abytes3(nonce, void 0, "nonce");
    abytes3(data, void 0, "data");
    const len = data.length;
    if (output === void 0)
      output = new Uint8Array(len);
    abytes3(output, void 0, "output");
    anumber3(counter);
    if (counter < 0 || counter >= MAX_COUNTER)
      throw new Error("arx: counter overflow");
    if (output.length < len)
      throw new Error(`arx: output (${output.length}) is shorter than data (${len})`);
    const toClean = [];
    let l = key.length;
    let k;
    let sigma;
    if (l === 32) {
      toClean.push(k = copyBytes2(key));
      sigma = sigma32_32;
    } else if (l === 16 && allowShortKeys) {
      k = new Uint8Array(32);
      k.set(key);
      k.set(key, 16);
      sigma = sigma16_32;
      toClean.push(k);
    } else {
      abytes3(key, 32, "arx key");
      throw new Error("invalid key size");
    }
    if (!isAligned322(nonce))
      toClean.push(nonce = copyBytes2(nonce));
    const k32 = u322(k);
    if (extendNonceFn) {
      if (nonce.length !== 24)
        throw new Error(`arx: extended nonce must be 24 bytes`);
      extendNonceFn(sigma, k32, u322(nonce.subarray(0, 16)), k32);
      nonce = nonce.subarray(16);
    }
    const nonceNcLen = 16 - counterLength;
    if (nonceNcLen !== nonce.length)
      throw new Error(`arx: nonce must be ${nonceNcLen} or 16 bytes`);
    if (nonceNcLen !== 12) {
      const nc = new Uint8Array(12);
      nc.set(nonce, counterRight ? 0 : 12 - nonce.length);
      nonce = nc;
      toClean.push(nonce);
    }
    const n32 = u322(nonce);
    runCipher(core, sigma, k32, n32, data, output, counter, rounds);
    clean2(...toClean);
    return output;
  };
}
var encodeStr, sigma16, sigma32, sigma16_32, sigma32_32, BLOCK_LEN, BLOCK_LEN32, MAX_COUNTER, U32_EMPTY, _XorStreamPRG, createPRG;
var init_arx = __esm({
  "node_modules/@noble/ciphers/_arx.js"() {
    init_utils3();
    encodeStr = (str2) => Uint8Array.from(str2.split(""), (c) => c.charCodeAt(0));
    sigma16 = encodeStr("expand 16-byte k");
    sigma32 = encodeStr("expand 32-byte k");
    sigma16_32 = u322(sigma16);
    sigma32_32 = u322(sigma32);
    BLOCK_LEN = 64;
    BLOCK_LEN32 = 16;
    MAX_COUNTER = 2 ** 32 - 1;
    U32_EMPTY = Uint32Array.of();
    _XorStreamPRG = class __XorStreamPRG {
      blockLen;
      keyLen;
      nonceLen;
      state;
      buf;
      key;
      nonce;
      pos;
      ctr;
      cipher;
      constructor(cipher, blockLen, keyLen, nonceLen, seed) {
        this.cipher = cipher;
        this.blockLen = blockLen;
        this.keyLen = keyLen;
        this.nonceLen = nonceLen;
        this.state = new Uint8Array(this.keyLen + this.nonceLen);
        this.reseed(seed);
        this.ctr = 0;
        this.pos = this.blockLen;
        this.buf = new Uint8Array(this.blockLen);
        this.key = this.state.subarray(0, this.keyLen);
        this.nonce = this.state.subarray(this.keyLen);
      }
      reseed(seed) {
        abytes3(seed);
        if (!seed || seed.length === 0)
          throw new Error("entropy required");
        for (let i = 0; i < seed.length; i++)
          this.state[i % this.state.length] ^= seed[i];
        this.ctr = 0;
        this.pos = this.blockLen;
      }
      addEntropy(seed) {
        this.state.set(this.randomBytes(this.state.length));
        this.reseed(seed);
      }
      randomBytes(len) {
        anumber3(len);
        if (len === 0)
          return new Uint8Array(0);
        const out = new Uint8Array(len);
        let outPos = 0;
        if (this.pos < this.blockLen) {
          const take = Math.min(len, this.blockLen - this.pos);
          out.set(this.buf.subarray(this.pos, this.pos + take), 0);
          this.pos += take;
          outPos += take;
          if (outPos === len)
            return out;
        }
        const blocks = Math.floor((len - outPos) / this.blockLen);
        if (blocks > 0) {
          const blockBytes = blocks * this.blockLen;
          const b = out.subarray(outPos, outPos + blockBytes);
          this.cipher(this.key, this.nonce, b, b, this.ctr);
          this.ctr += blocks;
          outPos += blockBytes;
        }
        const left = len - outPos;
        if (left > 0) {
          this.buf.fill(0);
          this.cipher(this.key, this.nonce, this.buf, this.buf, this.ctr++);
          out.set(this.buf.subarray(0, left), outPos);
          this.pos = left;
        }
        return out;
      }
      clone() {
        return new __XorStreamPRG(this.cipher, this.blockLen, this.keyLen, this.nonceLen, this.randomBytes(this.state.length));
      }
      clean() {
        this.pos = 0;
        this.ctr = 0;
        this.buf.fill(0);
        this.state.fill(0);
      }
    };
    createPRG = (cipher, blockLen, keyLen, nonceLen) => {
      return (seed = randomBytes2(32)) => new _XorStreamPRG(cipher, blockLen, keyLen, nonceLen, seed);
    };
  }
});

// node_modules/@noble/ciphers/_poly1305.js
function u8to16(a, i) {
  return a[i++] & 255 | (a[i++] & 255) << 8;
}
function wrapConstructorWithKey2(hashCons) {
  const hashC = (msg, key) => hashCons(key).update(msg).digest();
  const tmp = hashCons(new Uint8Array(32));
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.create = (key) => hashCons(key);
  return hashC;
}
var Poly1305, poly1305;
var init_poly1305 = __esm({
  "node_modules/@noble/ciphers/_poly1305.js"() {
    init_utils3();
    Poly1305 = class {
      blockLen = 16;
      outputLen = 16;
      buffer = new Uint8Array(16);
      r = new Uint16Array(10);
      // Allocating 1 array with .subarray() here is slower than 3
      h = new Uint16Array(10);
      pad = new Uint16Array(8);
      pos = 0;
      finished = false;
      // Can be speed-up using BigUint64Array, at the cost of complexity
      constructor(key) {
        key = copyBytes2(abytes3(key, 32, "key"));
        const t0 = u8to16(key, 0);
        const t1 = u8to16(key, 2);
        const t2 = u8to16(key, 4);
        const t3 = u8to16(key, 6);
        const t4 = u8to16(key, 8);
        const t5 = u8to16(key, 10);
        const t6 = u8to16(key, 12);
        const t7 = u8to16(key, 14);
        this.r[0] = t0 & 8191;
        this.r[1] = (t0 >>> 13 | t1 << 3) & 8191;
        this.r[2] = (t1 >>> 10 | t2 << 6) & 7939;
        this.r[3] = (t2 >>> 7 | t3 << 9) & 8191;
        this.r[4] = (t3 >>> 4 | t4 << 12) & 255;
        this.r[5] = t4 >>> 1 & 8190;
        this.r[6] = (t4 >>> 14 | t5 << 2) & 8191;
        this.r[7] = (t5 >>> 11 | t6 << 5) & 8065;
        this.r[8] = (t6 >>> 8 | t7 << 8) & 8191;
        this.r[9] = t7 >>> 5 & 127;
        for (let i = 0; i < 8; i++)
          this.pad[i] = u8to16(key, 16 + 2 * i);
      }
      process(data, offset, isLast = false) {
        const hibit = isLast ? 0 : 1 << 11;
        const { h, r } = this;
        const r0 = r[0];
        const r1 = r[1];
        const r2 = r[2];
        const r3 = r[3];
        const r4 = r[4];
        const r5 = r[5];
        const r6 = r[6];
        const r7 = r[7];
        const r8 = r[8];
        const r9 = r[9];
        const t0 = u8to16(data, offset + 0);
        const t1 = u8to16(data, offset + 2);
        const t2 = u8to16(data, offset + 4);
        const t3 = u8to16(data, offset + 6);
        const t4 = u8to16(data, offset + 8);
        const t5 = u8to16(data, offset + 10);
        const t6 = u8to16(data, offset + 12);
        const t7 = u8to16(data, offset + 14);
        let h0 = h[0] + (t0 & 8191);
        let h1 = h[1] + ((t0 >>> 13 | t1 << 3) & 8191);
        let h2 = h[2] + ((t1 >>> 10 | t2 << 6) & 8191);
        let h3 = h[3] + ((t2 >>> 7 | t3 << 9) & 8191);
        let h4 = h[4] + ((t3 >>> 4 | t4 << 12) & 8191);
        let h5 = h[5] + (t4 >>> 1 & 8191);
        let h6 = h[6] + ((t4 >>> 14 | t5 << 2) & 8191);
        let h7 = h[7] + ((t5 >>> 11 | t6 << 5) & 8191);
        let h8 = h[8] + ((t6 >>> 8 | t7 << 8) & 8191);
        let h9 = h[9] + (t7 >>> 5 | hibit);
        let c = 0;
        let d0 = c + h0 * r0 + h1 * (5 * r9) + h2 * (5 * r8) + h3 * (5 * r7) + h4 * (5 * r6);
        c = d0 >>> 13;
        d0 &= 8191;
        d0 += h5 * (5 * r5) + h6 * (5 * r4) + h7 * (5 * r3) + h8 * (5 * r2) + h9 * (5 * r1);
        c += d0 >>> 13;
        d0 &= 8191;
        let d1 = c + h0 * r1 + h1 * r0 + h2 * (5 * r9) + h3 * (5 * r8) + h4 * (5 * r7);
        c = d1 >>> 13;
        d1 &= 8191;
        d1 += h5 * (5 * r6) + h6 * (5 * r5) + h7 * (5 * r4) + h8 * (5 * r3) + h9 * (5 * r2);
        c += d1 >>> 13;
        d1 &= 8191;
        let d2 = c + h0 * r2 + h1 * r1 + h2 * r0 + h3 * (5 * r9) + h4 * (5 * r8);
        c = d2 >>> 13;
        d2 &= 8191;
        d2 += h5 * (5 * r7) + h6 * (5 * r6) + h7 * (5 * r5) + h8 * (5 * r4) + h9 * (5 * r3);
        c += d2 >>> 13;
        d2 &= 8191;
        let d3 = c + h0 * r3 + h1 * r2 + h2 * r1 + h3 * r0 + h4 * (5 * r9);
        c = d3 >>> 13;
        d3 &= 8191;
        d3 += h5 * (5 * r8) + h6 * (5 * r7) + h7 * (5 * r6) + h8 * (5 * r5) + h9 * (5 * r4);
        c += d3 >>> 13;
        d3 &= 8191;
        let d4 = c + h0 * r4 + h1 * r3 + h2 * r2 + h3 * r1 + h4 * r0;
        c = d4 >>> 13;
        d4 &= 8191;
        d4 += h5 * (5 * r9) + h6 * (5 * r8) + h7 * (5 * r7) + h8 * (5 * r6) + h9 * (5 * r5);
        c += d4 >>> 13;
        d4 &= 8191;
        let d5 = c + h0 * r5 + h1 * r4 + h2 * r3 + h3 * r2 + h4 * r1;
        c = d5 >>> 13;
        d5 &= 8191;
        d5 += h5 * r0 + h6 * (5 * r9) + h7 * (5 * r8) + h8 * (5 * r7) + h9 * (5 * r6);
        c += d5 >>> 13;
        d5 &= 8191;
        let d6 = c + h0 * r6 + h1 * r5 + h2 * r4 + h3 * r3 + h4 * r2;
        c = d6 >>> 13;
        d6 &= 8191;
        d6 += h5 * r1 + h6 * r0 + h7 * (5 * r9) + h8 * (5 * r8) + h9 * (5 * r7);
        c += d6 >>> 13;
        d6 &= 8191;
        let d7 = c + h0 * r7 + h1 * r6 + h2 * r5 + h3 * r4 + h4 * r3;
        c = d7 >>> 13;
        d7 &= 8191;
        d7 += h5 * r2 + h6 * r1 + h7 * r0 + h8 * (5 * r9) + h9 * (5 * r8);
        c += d7 >>> 13;
        d7 &= 8191;
        let d8 = c + h0 * r8 + h1 * r7 + h2 * r6 + h3 * r5 + h4 * r4;
        c = d8 >>> 13;
        d8 &= 8191;
        d8 += h5 * r3 + h6 * r2 + h7 * r1 + h8 * r0 + h9 * (5 * r9);
        c += d8 >>> 13;
        d8 &= 8191;
        let d9 = c + h0 * r9 + h1 * r8 + h2 * r7 + h3 * r6 + h4 * r5;
        c = d9 >>> 13;
        d9 &= 8191;
        d9 += h5 * r4 + h6 * r3 + h7 * r2 + h8 * r1 + h9 * r0;
        c += d9 >>> 13;
        d9 &= 8191;
        c = (c << 2) + c | 0;
        c = c + d0 | 0;
        d0 = c & 8191;
        c = c >>> 13;
        d1 += c;
        h[0] = d0;
        h[1] = d1;
        h[2] = d2;
        h[3] = d3;
        h[4] = d4;
        h[5] = d5;
        h[6] = d6;
        h[7] = d7;
        h[8] = d8;
        h[9] = d9;
      }
      finalize() {
        const { h, pad } = this;
        const g = new Uint16Array(10);
        let c = h[1] >>> 13;
        h[1] &= 8191;
        for (let i = 2; i < 10; i++) {
          h[i] += c;
          c = h[i] >>> 13;
          h[i] &= 8191;
        }
        h[0] += c * 5;
        c = h[0] >>> 13;
        h[0] &= 8191;
        h[1] += c;
        c = h[1] >>> 13;
        h[1] &= 8191;
        h[2] += c;
        g[0] = h[0] + 5;
        c = g[0] >>> 13;
        g[0] &= 8191;
        for (let i = 1; i < 10; i++) {
          g[i] = h[i] + c;
          c = g[i] >>> 13;
          g[i] &= 8191;
        }
        g[9] -= 1 << 13;
        let mask = (c ^ 1) - 1;
        for (let i = 0; i < 10; i++)
          g[i] &= mask;
        mask = ~mask;
        for (let i = 0; i < 10; i++)
          h[i] = h[i] & mask | g[i];
        h[0] = (h[0] | h[1] << 13) & 65535;
        h[1] = (h[1] >>> 3 | h[2] << 10) & 65535;
        h[2] = (h[2] >>> 6 | h[3] << 7) & 65535;
        h[3] = (h[3] >>> 9 | h[4] << 4) & 65535;
        h[4] = (h[4] >>> 12 | h[5] << 1 | h[6] << 14) & 65535;
        h[5] = (h[6] >>> 2 | h[7] << 11) & 65535;
        h[6] = (h[7] >>> 5 | h[8] << 8) & 65535;
        h[7] = (h[8] >>> 8 | h[9] << 5) & 65535;
        let f = h[0] + pad[0];
        h[0] = f & 65535;
        for (let i = 1; i < 8; i++) {
          f = (h[i] + pad[i] | 0) + (f >>> 16) | 0;
          h[i] = f & 65535;
        }
        clean2(g);
      }
      update(data) {
        aexists2(this);
        abytes3(data);
        data = copyBytes2(data);
        const { buffer, blockLen } = this;
        const len = data.length;
        for (let pos = 0; pos < len; ) {
          const take = Math.min(blockLen - this.pos, len - pos);
          if (take === blockLen) {
            for (; blockLen <= len - pos; pos += blockLen)
              this.process(data, pos);
            continue;
          }
          buffer.set(data.subarray(pos, pos + take), this.pos);
          this.pos += take;
          pos += take;
          if (this.pos === blockLen) {
            this.process(buffer, 0, false);
            this.pos = 0;
          }
        }
        return this;
      }
      destroy() {
        clean2(this.h, this.r, this.buffer, this.pad);
      }
      digestInto(out) {
        aexists2(this);
        aoutput2(out, this);
        this.finished = true;
        const { buffer, h } = this;
        let { pos } = this;
        if (pos) {
          buffer[pos++] = 1;
          for (; pos < 16; pos++)
            buffer[pos] = 0;
          this.process(buffer, 0, true);
        }
        this.finalize();
        let opos = 0;
        for (let i = 0; i < 8; i++) {
          out[opos++] = h[i] >>> 0;
          out[opos++] = h[i] >>> 8;
        }
        return out;
      }
      digest() {
        const { buffer, outputLen } = this;
        this.digestInto(buffer);
        const res = buffer.slice(0, outputLen);
        this.destroy();
        return res;
      }
    };
    poly1305 = /* @__PURE__ */ (() => wrapConstructorWithKey2((key) => new Poly1305(key)))();
  }
});

// node_modules/@noble/ciphers/chacha.js
var chacha_exports = {};
__export(chacha_exports, {
  _poly1305_aead: () => _poly1305_aead,
  chacha12: () => chacha12,
  chacha20: () => chacha20,
  chacha20orig: () => chacha20orig,
  chacha20poly1305: () => chacha20poly1305,
  chacha8: () => chacha8,
  hchacha: () => hchacha,
  rngChacha20: () => rngChacha20,
  rngChacha8: () => rngChacha8,
  xchacha20: () => xchacha20,
  xchacha20poly1305: () => xchacha20poly1305
});
function chachaCore(s, k, n, out, cnt, rounds = 20) {
  let y00 = s[0], y01 = s[1], y02 = s[2], y03 = s[3], y04 = k[0], y05 = k[1], y06 = k[2], y07 = k[3], y08 = k[4], y09 = k[5], y10 = k[6], y11 = k[7], y12 = cnt, y13 = n[0], y14 = n[1], y15 = n[2];
  let x00 = y00, x01 = y01, x02 = y02, x03 = y03, x04 = y04, x05 = y05, x06 = y06, x07 = y07, x08 = y08, x09 = y09, x10 = y10, x11 = y11, x12 = y12, x13 = y13, x14 = y14, x15 = y15;
  for (let r = 0; r < rounds; r += 2) {
    x00 = x00 + x04 | 0;
    x12 = rotl2(x12 ^ x00, 16);
    x08 = x08 + x12 | 0;
    x04 = rotl2(x04 ^ x08, 12);
    x00 = x00 + x04 | 0;
    x12 = rotl2(x12 ^ x00, 8);
    x08 = x08 + x12 | 0;
    x04 = rotl2(x04 ^ x08, 7);
    x01 = x01 + x05 | 0;
    x13 = rotl2(x13 ^ x01, 16);
    x09 = x09 + x13 | 0;
    x05 = rotl2(x05 ^ x09, 12);
    x01 = x01 + x05 | 0;
    x13 = rotl2(x13 ^ x01, 8);
    x09 = x09 + x13 | 0;
    x05 = rotl2(x05 ^ x09, 7);
    x02 = x02 + x06 | 0;
    x14 = rotl2(x14 ^ x02, 16);
    x10 = x10 + x14 | 0;
    x06 = rotl2(x06 ^ x10, 12);
    x02 = x02 + x06 | 0;
    x14 = rotl2(x14 ^ x02, 8);
    x10 = x10 + x14 | 0;
    x06 = rotl2(x06 ^ x10, 7);
    x03 = x03 + x07 | 0;
    x15 = rotl2(x15 ^ x03, 16);
    x11 = x11 + x15 | 0;
    x07 = rotl2(x07 ^ x11, 12);
    x03 = x03 + x07 | 0;
    x15 = rotl2(x15 ^ x03, 8);
    x11 = x11 + x15 | 0;
    x07 = rotl2(x07 ^ x11, 7);
    x00 = x00 + x05 | 0;
    x15 = rotl2(x15 ^ x00, 16);
    x10 = x10 + x15 | 0;
    x05 = rotl2(x05 ^ x10, 12);
    x00 = x00 + x05 | 0;
    x15 = rotl2(x15 ^ x00, 8);
    x10 = x10 + x15 | 0;
    x05 = rotl2(x05 ^ x10, 7);
    x01 = x01 + x06 | 0;
    x12 = rotl2(x12 ^ x01, 16);
    x11 = x11 + x12 | 0;
    x06 = rotl2(x06 ^ x11, 12);
    x01 = x01 + x06 | 0;
    x12 = rotl2(x12 ^ x01, 8);
    x11 = x11 + x12 | 0;
    x06 = rotl2(x06 ^ x11, 7);
    x02 = x02 + x07 | 0;
    x13 = rotl2(x13 ^ x02, 16);
    x08 = x08 + x13 | 0;
    x07 = rotl2(x07 ^ x08, 12);
    x02 = x02 + x07 | 0;
    x13 = rotl2(x13 ^ x02, 8);
    x08 = x08 + x13 | 0;
    x07 = rotl2(x07 ^ x08, 7);
    x03 = x03 + x04 | 0;
    x14 = rotl2(x14 ^ x03, 16);
    x09 = x09 + x14 | 0;
    x04 = rotl2(x04 ^ x09, 12);
    x03 = x03 + x04 | 0;
    x14 = rotl2(x14 ^ x03, 8);
    x09 = x09 + x14 | 0;
    x04 = rotl2(x04 ^ x09, 7);
  }
  let oi = 0;
  out[oi++] = y00 + x00 | 0;
  out[oi++] = y01 + x01 | 0;
  out[oi++] = y02 + x02 | 0;
  out[oi++] = y03 + x03 | 0;
  out[oi++] = y04 + x04 | 0;
  out[oi++] = y05 + x05 | 0;
  out[oi++] = y06 + x06 | 0;
  out[oi++] = y07 + x07 | 0;
  out[oi++] = y08 + x08 | 0;
  out[oi++] = y09 + x09 | 0;
  out[oi++] = y10 + x10 | 0;
  out[oi++] = y11 + x11 | 0;
  out[oi++] = y12 + x12 | 0;
  out[oi++] = y13 + x13 | 0;
  out[oi++] = y14 + x14 | 0;
  out[oi++] = y15 + x15 | 0;
}
function hchacha(s, k, i, out) {
  let x00 = s[0], x01 = s[1], x02 = s[2], x03 = s[3], x04 = k[0], x05 = k[1], x06 = k[2], x07 = k[3], x08 = k[4], x09 = k[5], x10 = k[6], x11 = k[7], x12 = i[0], x13 = i[1], x14 = i[2], x15 = i[3];
  for (let r = 0; r < 20; r += 2) {
    x00 = x00 + x04 | 0;
    x12 = rotl2(x12 ^ x00, 16);
    x08 = x08 + x12 | 0;
    x04 = rotl2(x04 ^ x08, 12);
    x00 = x00 + x04 | 0;
    x12 = rotl2(x12 ^ x00, 8);
    x08 = x08 + x12 | 0;
    x04 = rotl2(x04 ^ x08, 7);
    x01 = x01 + x05 | 0;
    x13 = rotl2(x13 ^ x01, 16);
    x09 = x09 + x13 | 0;
    x05 = rotl2(x05 ^ x09, 12);
    x01 = x01 + x05 | 0;
    x13 = rotl2(x13 ^ x01, 8);
    x09 = x09 + x13 | 0;
    x05 = rotl2(x05 ^ x09, 7);
    x02 = x02 + x06 | 0;
    x14 = rotl2(x14 ^ x02, 16);
    x10 = x10 + x14 | 0;
    x06 = rotl2(x06 ^ x10, 12);
    x02 = x02 + x06 | 0;
    x14 = rotl2(x14 ^ x02, 8);
    x10 = x10 + x14 | 0;
    x06 = rotl2(x06 ^ x10, 7);
    x03 = x03 + x07 | 0;
    x15 = rotl2(x15 ^ x03, 16);
    x11 = x11 + x15 | 0;
    x07 = rotl2(x07 ^ x11, 12);
    x03 = x03 + x07 | 0;
    x15 = rotl2(x15 ^ x03, 8);
    x11 = x11 + x15 | 0;
    x07 = rotl2(x07 ^ x11, 7);
    x00 = x00 + x05 | 0;
    x15 = rotl2(x15 ^ x00, 16);
    x10 = x10 + x15 | 0;
    x05 = rotl2(x05 ^ x10, 12);
    x00 = x00 + x05 | 0;
    x15 = rotl2(x15 ^ x00, 8);
    x10 = x10 + x15 | 0;
    x05 = rotl2(x05 ^ x10, 7);
    x01 = x01 + x06 | 0;
    x12 = rotl2(x12 ^ x01, 16);
    x11 = x11 + x12 | 0;
    x06 = rotl2(x06 ^ x11, 12);
    x01 = x01 + x06 | 0;
    x12 = rotl2(x12 ^ x01, 8);
    x11 = x11 + x12 | 0;
    x06 = rotl2(x06 ^ x11, 7);
    x02 = x02 + x07 | 0;
    x13 = rotl2(x13 ^ x02, 16);
    x08 = x08 + x13 | 0;
    x07 = rotl2(x07 ^ x08, 12);
    x02 = x02 + x07 | 0;
    x13 = rotl2(x13 ^ x02, 8);
    x08 = x08 + x13 | 0;
    x07 = rotl2(x07 ^ x08, 7);
    x03 = x03 + x04 | 0;
    x14 = rotl2(x14 ^ x03, 16);
    x09 = x09 + x14 | 0;
    x04 = rotl2(x04 ^ x09, 12);
    x03 = x03 + x04 | 0;
    x14 = rotl2(x14 ^ x03, 8);
    x09 = x09 + x14 | 0;
    x04 = rotl2(x04 ^ x09, 7);
  }
  let oi = 0;
  out[oi++] = x00;
  out[oi++] = x01;
  out[oi++] = x02;
  out[oi++] = x03;
  out[oi++] = x12;
  out[oi++] = x13;
  out[oi++] = x14;
  out[oi++] = x15;
}
function computeTag2(fn, key, nonce, ciphertext, AAD) {
  if (AAD !== void 0)
    abytes3(AAD, void 0, "AAD");
  const authKey = fn(key, nonce, ZEROS322);
  const lengths = u64Lengths(ciphertext.length, AAD ? AAD.length : 0, true);
  const h = poly1305.create(authKey);
  if (AAD)
    updatePadded(h, AAD);
  updatePadded(h, ciphertext);
  h.update(lengths);
  const res = h.digest();
  clean2(authKey, lengths);
  return res;
}
var chacha20orig, chacha20, xchacha20, chacha8, chacha12, ZEROS162, updatePadded, ZEROS322, _poly1305_aead, chacha20poly1305, xchacha20poly1305, rngChacha20, rngChacha8;
var init_chacha = __esm({
  "node_modules/@noble/ciphers/chacha.js"() {
    init_arx();
    init_poly1305();
    init_utils3();
    chacha20orig = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 8,
      allowShortKeys: true
    });
    chacha20 = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 4,
      allowShortKeys: false
    });
    xchacha20 = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 8,
      extendNonceFn: hchacha,
      allowShortKeys: false
    });
    chacha8 = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 4,
      rounds: 8
    });
    chacha12 = /* @__PURE__ */ createCipher(chachaCore, {
      counterRight: false,
      counterLength: 4,
      rounds: 12
    });
    ZEROS162 = /* @__PURE__ */ new Uint8Array(16);
    updatePadded = (h, msg) => {
      h.update(msg);
      const leftover = msg.length % 16;
      if (leftover)
        h.update(ZEROS162.subarray(leftover));
    };
    ZEROS322 = /* @__PURE__ */ new Uint8Array(32);
    _poly1305_aead = (xorStream) => (key, nonce, AAD) => {
      const tagLength = 16;
      return {
        encrypt(plaintext, output) {
          const plength = plaintext.length;
          output = getOutput(plength + tagLength, output, false);
          output.set(plaintext);
          const oPlain = output.subarray(0, -tagLength);
          xorStream(key, nonce, oPlain, oPlain, 1);
          const tag = computeTag2(xorStream, key, nonce, oPlain, AAD);
          output.set(tag, plength);
          clean2(tag);
          return output;
        },
        decrypt(ciphertext, output) {
          output = getOutput(ciphertext.length - tagLength, output, false);
          const data = ciphertext.subarray(0, -tagLength);
          const passedTag = ciphertext.subarray(-tagLength);
          const tag = computeTag2(xorStream, key, nonce, data, AAD);
          if (!equalBytes(passedTag, tag))
            throw new Error("invalid tag");
          output.set(ciphertext.subarray(0, -tagLength));
          xorStream(key, nonce, output, output, 1);
          clean2(tag);
          return output;
        }
      };
    };
    chacha20poly1305 = /* @__PURE__ */ wrapCipher({ blockSize: 64, nonceLength: 12, tagLength: 16 }, _poly1305_aead(chacha20));
    xchacha20poly1305 = /* @__PURE__ */ wrapCipher({ blockSize: 64, nonceLength: 24, tagLength: 16 }, _poly1305_aead(xchacha20));
    rngChacha20 = /* @__PURE__ */ createPRG(chacha20orig, 64, 32, 8);
    rngChacha8 = /* @__PURE__ */ createPRG(chacha8, 64, 32, 12);
  }
});

// node_modules/@noble/hashes/hkdf.js
var hkdf_exports = {};
__export(hkdf_exports, {
  expand: () => expand,
  extract: () => extract,
  hkdf: () => hkdf
});
function extract(hash, ikm, salt) {
  ahash(hash);
  if (salt === void 0)
    salt = new Uint8Array(hash.outputLen);
  return hmac(hash, salt, ikm);
}
function expand(hash, prk, info, length = 32) {
  ahash(hash);
  anumber(length, "length");
  const olen = hash.outputLen;
  if (length > 255 * olen)
    throw new Error("Length must be <= 255*HashLen");
  const blocks = Math.ceil(length / olen);
  if (info === void 0)
    info = EMPTY_BUFFER;
  else
    abytes(info, void 0, "info");
  const okm = new Uint8Array(blocks * olen);
  const HMAC = hmac.create(hash, prk);
  const HMACTmp = HMAC._cloneInto();
  const T = new Uint8Array(HMAC.outputLen);
  for (let counter = 0; counter < blocks; counter++) {
    HKDF_COUNTER[0] = counter + 1;
    HMACTmp.update(counter === 0 ? EMPTY_BUFFER : T).update(info).update(HKDF_COUNTER).digestInto(T);
    okm.set(T, olen * counter);
    HMAC._cloneInto(HMACTmp);
  }
  HMAC.destroy();
  HMACTmp.destroy();
  clean(T, HKDF_COUNTER);
  return okm.slice(0, length);
}
var HKDF_COUNTER, EMPTY_BUFFER, hkdf;
var init_hkdf = __esm({
  "node_modules/@noble/hashes/hkdf.js"() {
    init_hmac();
    init_utils();
    HKDF_COUNTER = /* @__PURE__ */ Uint8Array.of(0);
    EMPTY_BUFFER = /* @__PURE__ */ Uint8Array.of();
    hkdf = (hash, ikm, salt, info, length) => expand(hash, extract(hash, ikm, salt), info, length);
  }
});

// node_modules/nostr-tools/lib/cjs/index.js
var require_cjs = __commonJS({
  "node_modules/nostr-tools/lib/cjs/index.js"(exports2, module2) {
    "use strict";
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export2 = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS2 = (mod2) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod2);
    var nostr_tools_exports = {};
    __export2(nostr_tools_exports, {
      Relay: () => Relay,
      SimplePool: () => SimplePool,
      compareEvents: () => compareEvents,
      finalizeEvent: () => finalizeEvent,
      fj: () => fakejson_exports,
      generateSecretKey: () => generateSecretKey,
      getEventHash: () => getEventHash,
      getFilterLimit: () => getFilterLimit,
      getPublicKey: () => getPublicKey,
      kinds: () => kinds_exports,
      matchFilter: () => matchFilter,
      matchFilters: () => matchFilters,
      mergeFilters: () => mergeFilters,
      nip04: () => nip04_exports,
      nip05: () => nip05_exports,
      nip10: () => nip10_exports,
      nip11: () => nip11_exports,
      nip13: () => nip13_exports,
      nip17: () => nip17_exports,
      nip18: () => nip18_exports,
      nip19: () => nip19_exports,
      nip21: () => nip21_exports,
      nip22: () => nip22_exports,
      nip25: () => nip25_exports,
      nip27: () => nip27_exports,
      nip28: () => nip28_exports,
      nip30: () => nip30_exports,
      nip39: () => nip39_exports,
      nip42: () => nip42_exports,
      nip44: () => nip44_exports,
      nip47: () => nip47_exports,
      nip54: () => nip54_exports,
      nip57: () => nip57_exports,
      nip59: () => nip59_exports,
      nip77: () => nip77_exports,
      nip98: () => nip98_exports,
      parseReferences: () => parseReferences,
      serializeEvent: () => serializeEvent,
      sortEvents: () => sortEvents,
      utils: () => utils_exports3,
      validateEvent: () => validateEvent,
      verifiedSymbol: () => verifiedSymbol,
      verifyEvent: () => verifyEvent
    });
    module2.exports = __toCommonJS2(nostr_tools_exports);
    var import_secp256k1 = (init_secp256k1(), __toCommonJS(secp256k1_exports));
    var import_utils32 = (init_utils(), __toCommonJS(utils_exports));
    var utils_exports3 = {};
    __export2(utils_exports3, {
      binarySearch: () => binarySearch,
      bytesToHex: () => import_utils19.bytesToHex,
      hexToBytes: () => import_utils19.hexToBytes,
      insertEventIntoAscendingList: () => insertEventIntoAscendingList,
      insertEventIntoDescendingList: () => insertEventIntoDescendingList,
      isHex32: () => isHex32,
      mergeReverseSortedLists: () => mergeReverseSortedLists,
      mergeSortedLists: () => mergeSortedLists,
      normalizeURL: () => normalizeURL,
      utf8Decoder: () => utf8Decoder,
      utf8Encoder: () => utf8Encoder
    });
    var import_utils19 = (init_utils(), __toCommonJS(utils_exports));
    var utf8Decoder = new TextDecoder("utf-8");
    var utf8Encoder = new TextEncoder();
    function normalizeURL(url) {
      try {
        if (url.indexOf("://") === -1)
          url = "wss://" + url;
        let p = new URL(url);
        if (p.protocol === "http:")
          p.protocol = "ws:";
        else if (p.protocol === "https:")
          p.protocol = "wss:";
        p.pathname = p.pathname.replace(/\/+/g, "/");
        if (p.pathname.endsWith("/"))
          p.pathname = p.pathname.slice(0, -1);
        if (p.port === "80" && p.protocol === "ws:" || p.port === "443" && p.protocol === "wss:")
          p.port = "";
        p.searchParams.sort();
        p.hash = "";
        return p.toString();
      } catch (e) {
        throw new Error(`Invalid URL: ${url}`);
      }
    }
    function insertEventIntoDescendingList(sortedArray, event) {
      const [idx, found] = binarySearch(sortedArray, (b) => {
        if (event.id === b.id)
          return 0;
        if (event.created_at === b.created_at)
          return -1;
        return b.created_at - event.created_at;
      });
      if (!found) {
        sortedArray.splice(idx, 0, event);
      }
      return sortedArray;
    }
    function insertEventIntoAscendingList(sortedArray, event) {
      const [idx, found] = binarySearch(sortedArray, (b) => {
        if (event.id === b.id)
          return 0;
        if (event.created_at === b.created_at)
          return -1;
        return event.created_at - b.created_at;
      });
      if (!found) {
        sortedArray.splice(idx, 0, event);
      }
      return sortedArray;
    }
    function binarySearch(arr, compare) {
      let start = 0;
      let end = arr.length - 1;
      while (start <= end) {
        const mid = Math.floor((start + end) / 2);
        const cmp = compare(arr[mid]);
        if (cmp === 0) {
          return [mid, true];
        }
        if (cmp < 0) {
          end = mid - 1;
        } else {
          start = mid + 1;
        }
      }
      return [start, false];
    }
    function mergeSortedLists(list1, list2) {
      const result = new Array(list1.length + list2.length);
      result.length = 0;
      let i1 = 0;
      let i2 = 0;
      let sameTimestampIds = [];
      while (i1 < list1.length && i2 < list2.length) {
        let next;
        if (list1[i1].created_at < list2[i2].created_at) {
          next = list1[i1];
          i1++;
        } else {
          next = list2[i2];
          i2++;
        }
        if (result.length > 0 && result[result.length - 1].created_at === next.created_at) {
          if (sameTimestampIds.includes(next.id))
            continue;
        } else {
          sameTimestampIds.length = 0;
        }
        result.push(next);
        sameTimestampIds.push(next.id);
      }
      while (i1 < list1.length) {
        const next = list1[i1];
        i1++;
        if (result.length > 0 && result[result.length - 1].created_at === next.created_at) {
          if (sameTimestampIds.includes(next.id))
            continue;
        } else {
          sameTimestampIds.length = 0;
        }
        result.push(next);
        sameTimestampIds.push(next.id);
      }
      while (i2 < list2.length) {
        const next = list2[i2];
        i2++;
        if (result.length > 0 && result[result.length - 1].created_at === next.created_at) {
          if (sameTimestampIds.includes(next.id))
            continue;
        } else {
          sameTimestampIds.length = 0;
        }
        result.push(next);
        sameTimestampIds.push(next.id);
      }
      return result;
    }
    function mergeReverseSortedLists(list1, list2) {
      const result = new Array(list1.length + list2.length);
      result.length = 0;
      let i1 = 0;
      let i2 = 0;
      let sameTimestampIds = [];
      while (i1 < list1.length && i2 < list2.length) {
        let next;
        if (list1[i1].created_at > list2[i2].created_at) {
          next = list1[i1];
          i1++;
        } else {
          next = list2[i2];
          i2++;
        }
        if (result.length > 0 && result[result.length - 1].created_at === next.created_at) {
          if (sameTimestampIds.includes(next.id))
            continue;
        } else {
          sameTimestampIds.length = 0;
        }
        result.push(next);
        sameTimestampIds.push(next.id);
      }
      while (i1 < list1.length) {
        const next = list1[i1];
        i1++;
        if (result.length > 0 && result[result.length - 1].created_at === next.created_at) {
          if (sameTimestampIds.includes(next.id))
            continue;
        } else {
          sameTimestampIds.length = 0;
        }
        result.push(next);
        sameTimestampIds.push(next.id);
      }
      while (i2 < list2.length) {
        const next = list2[i2];
        i2++;
        if (result.length > 0 && result[result.length - 1].created_at === next.created_at) {
          if (sameTimestampIds.includes(next.id))
            continue;
        } else {
          sameTimestampIds.length = 0;
        }
        result.push(next);
        sameTimestampIds.push(next.id);
      }
      return result;
    }
    function isHex32(input) {
      if (input.length !== 64)
        return false;
      for (let i2 = 0; i2 < 64; i2++) {
        let cc = input.charCodeAt(i2);
        if (isNaN(cc) || cc < 48 || cc > 102 || cc > 57 && cc < 97) {
          return false;
        }
      }
      return true;
    }
    var verifiedSymbol = Symbol("verified");
    var isRecord = (obj) => obj instanceof Object;
    function validateEvent(event) {
      if (!isRecord(event))
        return false;
      if (typeof event.kind !== "number")
        return false;
      if (typeof event.content !== "string")
        return false;
      if (typeof event.created_at !== "number")
        return false;
      if (typeof event.pubkey !== "string")
        return false;
      if (!isHex32(event.pubkey))
        return false;
      if (!Array.isArray(event.tags))
        return false;
      for (let i2 = 0; i2 < event.tags.length; i2++) {
        let tag = event.tags[i2];
        if (!Array.isArray(tag))
          return false;
        for (let j = 0; j < tag.length; j++) {
          if (typeof tag[j] !== "string")
            return false;
        }
      }
      return true;
    }
    function compareEvents(a, b) {
      if (a.created_at !== b.created_at) {
        return b.created_at - a.created_at;
      }
      return a.id.localeCompare(b.id);
    }
    function sortEvents(events) {
      return events.sort(compareEvents);
    }
    var import_sha22 = (init_sha2(), __toCommonJS(sha2_exports));
    var JS = class {
      generateSecretKey() {
        return import_secp256k1.schnorr.utils.randomSecretKey();
      }
      getPublicKey(secretKey) {
        return (0, import_utils32.bytesToHex)(import_secp256k1.schnorr.getPublicKey(secretKey));
      }
      finalizeEvent(t, secretKey) {
        const event = t;
        event.pubkey = (0, import_utils32.bytesToHex)(import_secp256k1.schnorr.getPublicKey(secretKey));
        event.id = getEventHash(event);
        event.sig = (0, import_utils32.bytesToHex)(import_secp256k1.schnorr.sign((0, import_utils32.hexToBytes)(getEventHash(event)), secretKey));
        event[verifiedSymbol] = true;
        return event;
      }
      verifyEvent(event) {
        if (typeof event[verifiedSymbol] === "boolean")
          return event[verifiedSymbol];
        try {
          const hash = getEventHash(event);
          if (hash !== event.id) {
            event[verifiedSymbol] = false;
            return false;
          }
          const valid = import_secp256k1.schnorr.verify((0, import_utils32.hexToBytes)(event.sig), (0, import_utils32.hexToBytes)(hash), (0, import_utils32.hexToBytes)(event.pubkey));
          event[verifiedSymbol] = valid;
          return valid;
        } catch (err) {
          event[verifiedSymbol] = false;
          return false;
        }
      }
    };
    function serializeEvent(evt) {
      if (!validateEvent(evt))
        throw new Error("can't serialize event with wrong or missing properties");
      return JSON.stringify([0, evt.pubkey, evt.created_at, evt.kind, evt.tags, evt.content]);
    }
    function getEventHash(event) {
      let eventHash = (0, import_sha22.sha256)(utf8Encoder.encode(serializeEvent(event)));
      return (0, import_utils32.bytesToHex)(eventHash);
    }
    var i = new JS();
    var generateSecretKey = i.generateSecretKey;
    var getPublicKey = i.getPublicKey;
    var finalizeEvent = i.finalizeEvent;
    var verifyEvent = i.verifyEvent;
    var kinds_exports = {};
    __export2(kinds_exports, {
      AIEmbeddings: () => AIEmbeddings,
      AppCurationSet: () => AppCurationSet,
      Application: () => Application,
      AuthoredPodcasts: () => AuthoredPodcasts,
      BadgeAward: () => BadgeAward,
      BadgeDefinition: () => BadgeDefinition,
      Bid: () => Bid,
      BidConfirmation: () => BidConfirmation,
      BlobsAuth: () => BlobsAuth,
      BlockedRelaysList: () => BlockedRelaysList,
      BlossomServerList: () => BlossomServerList,
      BookmarkList: () => BookmarkList,
      Bookmarksets: () => Bookmarksets,
      Calendar: () => Calendar,
      CalendarEventRSVP: () => CalendarEventRSVP,
      CashuMintAnnouncement: () => CashuMintAnnouncement,
      CashuWalletEvent: () => CashuWalletEvent,
      CashuWalletHistory: () => CashuWalletHistory,
      CashuWalletTokens: () => CashuWalletTokens,
      ChannelCreation: () => ChannelCreation,
      ChannelHideMessage: () => ChannelHideMessage,
      ChannelMessage: () => ChannelMessage,
      ChannelMetadata: () => ChannelMetadata,
      ChannelMuteUser: () => ChannelMuteUser,
      ChatMessage: () => ChatMessage,
      Chess: () => Chess,
      ClassifiedListing: () => ClassifiedListing,
      ClientAuth: () => ClientAuth,
      CodeSnippet: () => CodeSnippet,
      CoinjoinPool: () => CoinjoinPool,
      Comment: () => Comment,
      CommunitiesList: () => CommunitiesList,
      CommunityDefinition: () => CommunityDefinition,
      CommunityPostApproval: () => CommunityPostApproval,
      ConferenceEvent: () => ConferenceEvent,
      Contacts: () => Contacts,
      CreateOrUpdateProduct: () => CreateOrUpdateProduct,
      CreateOrUpdateStall: () => CreateOrUpdateStall,
      CuratedVideoSets: () => CuratedVideoSets,
      Curationsets: () => Curationsets,
      Date: () => Date2,
      DecoupledEncryptionKeyDistribution: () => DecoupledEncryptionKeyDistribution,
      DecoupledKeyAnnouncement: () => DecoupledKeyAnnouncement,
      DecoupledKeyClientAnnouncement: () => DecoupledKeyClientAnnouncement,
      DirectMessageRelaysList: () => DirectMessageRelaysList,
      DraftClassifiedListing: () => DraftClassifiedListing,
      DraftEvent: () => DraftEvent,
      DraftLong: () => DraftLong,
      Emojisets: () => Emojisets,
      EncryptedDirectMessage: () => EncryptedDirectMessage,
      EventDeletion: () => EventDeletion,
      FavoriteFollowSets: () => FavoriteFollowSets,
      FavoritePodcasts: () => FavoritePodcasts,
      FavoriteRelays: () => FavoriteRelays,
      FedimintAnnouncement: () => FedimintAnnouncement,
      Feed: () => Feed,
      FileMessage: () => FileMessage,
      FileMetadata: () => FileMetadata,
      FileServerPreference: () => FileServerPreference,
      Followsets: () => Followsets,
      ForumThread: () => ForumThread,
      GenericRepost: () => GenericRepost,
      Genericlists: () => Genericlists,
      GeocacheListing: () => GeocacheListing,
      GeocacheLog: () => GeocacheLog,
      GeocacheLogEntry: () => GeocacheLogEntry,
      GeocacheProofOfFind: () => GeocacheProofOfFind,
      GiftWrap: () => GiftWrap,
      GitPullRequest: () => GitPullRequest,
      GitPullRequestUpdate: () => GitPullRequestUpdate,
      GoodWikiAuthorList: () => GoodWikiAuthorList,
      GoodWikiRelayList: () => GoodWikiRelayList,
      GroupMetadata: () => GroupMetadata,
      HTTPAuth: () => HTTPAuth,
      Handlerinformation: () => Handlerinformation,
      Handlerrecommendation: () => Handlerrecommendation,
      Highlights: () => Highlights,
      InteractiveRoom: () => InteractiveRoom,
      InterestsList: () => InterestsList,
      Interestsets: () => Interestsets,
      Issue: () => Issue,
      JobFeedback: () => JobFeedback,
      JobRequest: () => JobRequest,
      JobResult: () => JobResult,
      Label: () => Label,
      LegacyNsiteFile: () => LegacyNsiteFile,
      LightningPubRPC: () => LightningPubRPC,
      LinkSet: () => LinkSet,
      LiveChatMessage: () => LiveChatMessage,
      LiveEvent: () => LiveEvent,
      LongFormArticle: () => LongFormArticle,
      MarketplaceUI: () => MarketplaceUI,
      MediaFollows: () => MediaFollows,
      MediaStarterPacks: () => MediaStarterPacks,
      MergeRequests: () => MergeRequests,
      Metadata: () => Metadata,
      ModularArticleContent: () => ModularArticleContent,
      ModularArticleHeader: () => ModularArticleHeader,
      MuteSets: () => MuteSets,
      Mutelist: () => Mutelist,
      NWCWalletInfo: () => NWCWalletInfo,
      NWCWalletRequest: () => NWCWalletRequest,
      NWCWalletResponse: () => NWCWalletResponse,
      NormalVideo: () => NormalVideo,
      NostrConnect: () => NostrConnect,
      NsiteNamed: () => NsiteNamed,
      NsiteRoot: () => NsiteRoot,
      NutZap: () => NutZap,
      NutZapInfo: () => NutZapInfo,
      OpenTimestamps: () => OpenTimestamps,
      Patch: () => Patch,
      PeerToPeerOrderEvents: () => PeerToPeerOrderEvents,
      Photo: () => Photo,
      Pinlist: () => Pinlist,
      PodcastEpisode: () => PodcastEpisode,
      PodcastMetadata: () => PodcastMetadata,
      Poll: () => Poll,
      PollResponse: () => PollResponse,
      PrivateDirectMessage: () => PrivateDirectMessage,
      PrivateEventRelayList: () => PrivateEventRelayList,
      ProblemTracker: () => ProblemTracker,
      ProductSoldAsAuction: () => ProductSoldAsAuction,
      ProfileBadges: () => ProfileBadges,
      ProxyAnnouncement: () => ProxyAnnouncement,
      PublicChatsList: () => PublicChatsList,
      PublicMessage: () => PublicMessage,
      Reaction: () => Reaction,
      ReactionToWebsite: () => ReactionToWebsite,
      RecommendRelay: () => RecommendRelay,
      Redirects: () => Redirects,
      RelayDiscovery: () => RelayDiscovery,
      RelayList: () => RelayList,
      RelayMonitorAnnouncement: () => RelayMonitorAnnouncement,
      RelayReview: () => RelayReview,
      RelayReviews: () => RelayReviews,
      Relaysets: () => Relaysets,
      ReleaseArtifactSets: () => ReleaseArtifactSets,
      Reply: () => Reply,
      Report: () => Report,
      Reporting: () => Reporting,
      RepositoryAnnouncement: () => RepositoryAnnouncement,
      RepositoryState: () => RepositoryState,
      Repost: () => Repost,
      ReservedCashuWalletTokens: () => ReservedCashuWalletTokens,
      RoomPresence: () => RoomPresence,
      Scroll: () => Scroll,
      Seal: () => Seal,
      SearchRelaysList: () => SearchRelaysList,
      ShortTextNote: () => ShortTextNote,
      ShortVideo: () => ShortVideo,
      SimpleGroupAdmins: () => SimpleGroupAdmins,
      SimpleGroupCreateGroup: () => SimpleGroupCreateGroup,
      SimpleGroupCreateInvite: () => SimpleGroupCreateInvite,
      SimpleGroupDeleteEvent: () => SimpleGroupDeleteEvent,
      SimpleGroupDeleteGroup: () => SimpleGroupDeleteGroup,
      SimpleGroupEditMetadata: () => SimpleGroupEditMetadata,
      SimpleGroupJoinRequest: () => SimpleGroupJoinRequest,
      SimpleGroupLeaveRequest: () => SimpleGroupLeaveRequest,
      SimpleGroupList: () => SimpleGroupList,
      SimpleGroupLiveKitParticipants: () => SimpleGroupLiveKitParticipants,
      SimpleGroupMembers: () => SimpleGroupMembers,
      SimpleGroupPutUser: () => SimpleGroupPutUser,
      SimpleGroupRemoveUser: () => SimpleGroupRemoveUser,
      SimpleGroupReply: () => SimpleGroupReply,
      SimpleGroupRoles: () => SimpleGroupRoles,
      SimpleGroupThreadedReply: () => SimpleGroupThreadedReply,
      SlideSet: () => SlideSet,
      SoftwareApplication: () => SoftwareApplication,
      StarterPacks: () => StarterPacks,
      StatusApplied: () => StatusApplied,
      StatusClosed: () => StatusClosed,
      StatusDraft: () => StatusDraft,
      StatusOpen: () => StatusOpen,
      TidalLogin: () => TidalLogin,
      Time: () => Time,
      Torrent: () => Torrent,
      TorrentComment: () => TorrentComment,
      TransportMethodAnnouncement: () => TransportMethodAnnouncement,
      UserEmojiList: () => UserEmojiList,
      UserGraspList: () => UserGraspList,
      UserStatuses: () => UserStatuses,
      VideoViewEvent: () => VideoViewEvent,
      Voice: () => Voice,
      VoiceComment: () => VoiceComment,
      WebBookmarks: () => WebBookmarks,
      WikiArticle: () => WikiArticle,
      Zap: () => Zap,
      ZapGoal: () => ZapGoal,
      ZapRequest: () => ZapRequest,
      classifyKind: () => classifyKind,
      isAddressableKind: () => isAddressableKind,
      isEphemeralKind: () => isEphemeralKind,
      isKind: () => isKind,
      isRegularKind: () => isRegularKind,
      isReplaceableKind: () => isReplaceableKind
    });
    function isRegularKind(kind) {
      return kind < 1e4 && kind !== 0 && kind !== 3;
    }
    function isReplaceableKind(kind) {
      return kind === 0 || kind === 3 || 1e4 <= kind && kind < 2e4;
    }
    function isEphemeralKind(kind) {
      return 2e4 <= kind && kind < 3e4;
    }
    function isAddressableKind(kind) {
      return 3e4 <= kind && kind < 4e4;
    }
    function classifyKind(kind) {
      if (isRegularKind(kind))
        return "regular";
      if (isReplaceableKind(kind))
        return "replaceable";
      if (isEphemeralKind(kind))
        return "ephemeral";
      if (isAddressableKind(kind))
        return "parameterized";
      return "unknown";
    }
    function isKind(event, kind) {
      const kindAsArray = kind instanceof Array ? kind : [kind];
      return validateEvent(event) && kindAsArray.includes(event.kind) || false;
    }
    var Metadata = 0;
    var ShortTextNote = 1;
    var RecommendRelay = 2;
    var Contacts = 3;
    var EncryptedDirectMessage = 4;
    var EventDeletion = 5;
    var Repost = 6;
    var Reaction = 7;
    var BadgeAward = 8;
    var ChatMessage = 9;
    var SimpleGroupThreadedReply = 10;
    var ForumThread = 11;
    var SimpleGroupReply = 12;
    var Seal = 13;
    var PrivateDirectMessage = 14;
    var FileMessage = 15;
    var GenericRepost = 16;
    var ReactionToWebsite = 17;
    var Photo = 20;
    var NormalVideo = 21;
    var ShortVideo = 22;
    var PublicMessage = 24;
    var ChannelCreation = 40;
    var ChannelMetadata = 41;
    var ChannelMessage = 42;
    var ChannelHideMessage = 43;
    var ChannelMuteUser = 44;
    var PodcastEpisode = 54;
    var Chess = 64;
    var MergeRequests = 818;
    var PollResponse = 1018;
    var Bid = 1021;
    var BidConfirmation = 1022;
    var OpenTimestamps = 1040;
    var GiftWrap = 1059;
    var FileMetadata = 1063;
    var Poll = 1068;
    var Comment = 1111;
    var Voice = 1222;
    var Scroll = 1227;
    var VoiceComment = 1244;
    var LiveChatMessage = 1311;
    var CodeSnippet = 1337;
    var Patch = 1617;
    var GitPullRequest = 1618;
    var GitPullRequestUpdate = 1619;
    var Issue = 1621;
    var Reply = 1622;
    var StatusOpen = 1630;
    var StatusApplied = 1631;
    var StatusClosed = 1632;
    var StatusDraft = 1633;
    var ProblemTracker = 1971;
    var Report = 1984;
    var Reporting = 1984;
    var Label = 1985;
    var RelayReviews = 1986;
    var AIEmbeddings = 1987;
    var Torrent = 2003;
    var TorrentComment = 2004;
    var CoinjoinPool = 2022;
    var DecoupledKeyClientAnnouncement = 4454;
    var DecoupledEncryptionKeyDistribution = 4455;
    var CommunityPostApproval = 4550;
    var JobRequest = 5999;
    var JobResult = 6999;
    var JobFeedback = 7e3;
    var ReservedCashuWalletTokens = 7374;
    var CashuWalletTokens = 7375;
    var CashuWalletHistory = 7376;
    var GeocacheLog = 7516;
    var GeocacheProofOfFind = 7517;
    var SimpleGroupPutUser = 9e3;
    var SimpleGroupRemoveUser = 9001;
    var SimpleGroupEditMetadata = 9002;
    var SimpleGroupDeleteEvent = 9005;
    var SimpleGroupCreateGroup = 9007;
    var SimpleGroupDeleteGroup = 9008;
    var SimpleGroupCreateInvite = 9009;
    var SimpleGroupJoinRequest = 9021;
    var SimpleGroupLeaveRequest = 9022;
    var ZapGoal = 9041;
    var NutZap = 9321;
    var TidalLogin = 9467;
    var ZapRequest = 9734;
    var Zap = 9735;
    var Highlights = 9802;
    var Mutelist = 1e4;
    var Pinlist = 10001;
    var RelayList = 10002;
    var BookmarkList = 10003;
    var CommunitiesList = 10004;
    var PublicChatsList = 10005;
    var BlockedRelaysList = 10006;
    var SearchRelaysList = 10007;
    var SimpleGroupList = 10009;
    var FavoriteRelays = 10012;
    var PrivateEventRelayList = 10013;
    var InterestsList = 10015;
    var NutZapInfo = 10019;
    var MediaFollows = 10020;
    var FavoriteFollowSets = 10021;
    var UserEmojiList = 10030;
    var DecoupledKeyAnnouncement = 10044;
    var DirectMessageRelaysList = 10050;
    var FavoritePodcasts = 10054;
    var BlossomServerList = 10063;
    var FileServerPreference = 10096;
    var GoodWikiAuthorList = 10101;
    var GoodWikiRelayList = 10102;
    var PodcastMetadata = 10154;
    var AuthoredPodcasts = 10164;
    var RelayMonitorAnnouncement = 10166;
    var RoomPresence = 10312;
    var UserGraspList = 10317;
    var ProxyAnnouncement = 10377;
    var TransportMethodAnnouncement = 11111;
    var NWCWalletInfo = 13194;
    var NsiteRoot = 15128;
    var CashuWalletEvent = 17375;
    var LightningPubRPC = 21e3;
    var ClientAuth = 22242;
    var NWCWalletRequest = 23194;
    var NWCWalletResponse = 23195;
    var NostrConnect = 24133;
    var BlobsAuth = 24242;
    var HTTPAuth = 27235;
    var Followsets = 3e4;
    var Genericlists = 30001;
    var Relaysets = 30002;
    var Bookmarksets = 30003;
    var Curationsets = 30004;
    var CuratedVideoSets = 30005;
    var MuteSets = 30007;
    var ProfileBadges = 30008;
    var BadgeDefinition = 30009;
    var Interestsets = 30015;
    var CreateOrUpdateStall = 30017;
    var CreateOrUpdateProduct = 30018;
    var MarketplaceUI = 30019;
    var ProductSoldAsAuction = 30020;
    var LongFormArticle = 30023;
    var DraftLong = 30024;
    var Emojisets = 30030;
    var ModularArticleHeader = 30040;
    var ModularArticleContent = 30041;
    var ReleaseArtifactSets = 30063;
    var Application = 30078;
    var RelayDiscovery = 30166;
    var AppCurationSet = 30267;
    var LiveEvent = 30311;
    var InteractiveRoom = 30312;
    var ConferenceEvent = 30313;
    var UserStatuses = 30315;
    var SlideSet = 30388;
    var ClassifiedListing = 30402;
    var DraftClassifiedListing = 30403;
    var RepositoryAnnouncement = 30617;
    var RepositoryState = 30618;
    var WikiArticle = 30818;
    var Redirects = 30819;
    var DraftEvent = 31234;
    var LinkSet = 31388;
    var Feed = 31890;
    var Date2 = 31922;
    var Time = 31923;
    var Calendar = 31924;
    var CalendarEventRSVP = 31925;
    var RelayReview = 31987;
    var Handlerrecommendation = 31989;
    var Handlerinformation = 31990;
    var SoftwareApplication = 32267;
    var LegacyNsiteFile = 34128;
    var VideoViewEvent = 34237;
    var CommunityDefinition = 34550;
    var NsiteNamed = 35128;
    var GeocacheListing = 37515;
    var GeocacheLogEntry = 37516;
    var CashuMintAnnouncement = 38172;
    var FedimintAnnouncement = 38173;
    var PeerToPeerOrderEvents = 38383;
    var GroupMetadata = 39e3;
    var SimpleGroupAdmins = 39001;
    var SimpleGroupMembers = 39002;
    var SimpleGroupRoles = 39003;
    var SimpleGroupLiveKitParticipants = 39004;
    var StarterPacks = 39089;
    var MediaStarterPacks = 39092;
    var WebBookmarks = 39701;
    function matchFilter(filter, event) {
      if (filter.ids && filter.ids.indexOf(event.id) === -1) {
        return false;
      }
      if (filter.kinds && filter.kinds.indexOf(event.kind) === -1) {
        return false;
      }
      if (filter.authors && filter.authors.indexOf(event.pubkey) === -1) {
        return false;
      }
      for (let f in filter) {
        if (f[0] === "#") {
          let tagName = f.slice(1);
          let values = filter[`#${tagName}`];
          if (values && !event.tags.find(([t, v]) => t === f.slice(1) && values.indexOf(v) !== -1))
            return false;
        }
      }
      if (filter.since && event.created_at < filter.since)
        return false;
      if (filter.until && event.created_at > filter.until)
        return false;
      return true;
    }
    function matchFilters(filters, event) {
      for (let i2 = 0; i2 < filters.length; i2++) {
        if (matchFilter(filters[i2], event)) {
          return true;
        }
      }
      return false;
    }
    function mergeFilters(...filters) {
      let result = {};
      for (let i2 = 0; i2 < filters.length; i2++) {
        let filter = filters[i2];
        Object.entries(filter).forEach(([property, values]) => {
          if (property === "kinds" || property === "ids" || property === "authors" || property[0] === "#") {
            result[property] = result[property] || [];
            for (let v = 0; v < values.length; v++) {
              let value = values[v];
              if (!result[property].includes(value))
                result[property].push(value);
            }
          }
        });
        if (filter.limit && (!result.limit || filter.limit > result.limit))
          result.limit = filter.limit;
        if (filter.until && (!result.until || filter.until > result.until))
          result.until = filter.until;
        if (filter.since && (!result.since || filter.since < result.since))
          result.since = filter.since;
      }
      return result;
    }
    function getFilterLimit(filter) {
      if (filter.ids && !filter.ids.length)
        return 0;
      if (filter.kinds && !filter.kinds.length)
        return 0;
      if (filter.authors && !filter.authors.length)
        return 0;
      for (const [key, value] of Object.entries(filter)) {
        if (key[0] === "#" && Array.isArray(value) && !value.length)
          return 0;
      }
      return Math.min(
        Math.max(0, filter.limit ?? Infinity),
        filter.ids?.length ?? Infinity,
        filter.authors?.length && filter.kinds?.every((kind) => isReplaceableKind(kind)) ? filter.authors.length * filter.kinds.length : Infinity,
        filter.authors?.length && filter.kinds?.every((kind) => isAddressableKind(kind)) && filter["#d"]?.length ? filter.authors.length * filter.kinds.length * filter["#d"].length : Infinity
      );
    }
    var fakejson_exports = {};
    __export2(fakejson_exports, {
      getHex64: () => getHex64,
      getInt: () => getInt,
      getSubscriptionId: () => getSubscriptionId,
      matchEventId: () => matchEventId,
      matchEventKind: () => matchEventKind,
      matchEventPubkey: () => matchEventPubkey
    });
    function getHex64(json, field) {
      let len = field.length + 3;
      let idx = json.indexOf(`"${field}":`) + len;
      let s = json.slice(idx).indexOf(`"`) + idx + 1;
      return json.slice(s, s + 64);
    }
    function getInt(json, field) {
      let len = field.length;
      let idx = json.indexOf(`"${field}":`) + len + 3;
      let sliced = json.slice(idx);
      let end = Math.min(sliced.indexOf(","), sliced.indexOf("}"));
      return parseInt(sliced.slice(0, end), 10);
    }
    function getSubscriptionId(json) {
      let idx = json.slice(0, 22).indexOf(`"EVENT"`);
      if (idx === -1)
        return null;
      let pstart = json.slice(idx + 7 + 1).indexOf(`"`);
      if (pstart === -1)
        return null;
      let start = idx + 7 + 1 + pstart;
      let pend = json.slice(start + 1, 80).indexOf(`"`);
      if (pend === -1)
        return null;
      let end = start + 1 + pend;
      return json.slice(start + 1, end);
    }
    function matchEventId(json, id) {
      return id === getHex64(json, "id");
    }
    function matchEventPubkey(json, pubkey) {
      return pubkey === getHex64(json, "pubkey");
    }
    function matchEventKind(json, kind) {
      return kind === getInt(json, "kind");
    }
    var nip42_exports = {};
    __export2(nip42_exports, {
      makeAuthEvent: () => makeAuthEvent
    });
    function makeAuthEvent(relayURL, challenge2) {
      return {
        kind: ClientAuth,
        created_at: Math.floor(Date.now() / 1e3),
        tags: [
          ["relay", relayURL],
          ["challenge", challenge2]
        ],
        content: ""
      };
    }
    var SendingOnClosedConnection = class extends Error {
      constructor(message, relay) {
        super(`Tried to send message '${message} on a closed connection to ${relay}.`);
        this.name = "SendingOnClosedConnection";
      }
    };
    var AbstractRelay = class {
      url;
      _connected = false;
      onclose = null;
      onnotice = (msg) => console.debug(`NOTICE from ${this.url}: ${msg}`);
      onauth;
      baseEoseTimeout = 4400;
      publishTimeout = 4400;
      pingFrequency = 29e3;
      pingTimeout = 2e4;
      resubscribeBackoff = [1e4, 1e4, 1e4, 2e4, 2e4, 3e4, 6e4];
      openSubs = /* @__PURE__ */ new Map();
      enablePing;
      enableReconnect;
      idleTimeout = 0;
      idleSince = Date.now();
      ongoingOperations = 0;
      reconnectTimeoutHandle;
      pingIntervalHandle;
      reconnectAttempts = 0;
      skipReconnection = false;
      idleTimeoutHandle;
      connectionPromise;
      openCountRequests = /* @__PURE__ */ new Map();
      openEventPublishes = /* @__PURE__ */ new Map();
      ws;
      challenge;
      authPromise;
      serial = 0;
      verifyEvent;
      _WebSocket;
      constructor(url, opts) {
        this.url = normalizeURL(url);
        this.verifyEvent = opts.verifyEvent;
        this._WebSocket = opts.websocketImplementation || WebSocket;
        this.enablePing = opts.enablePing;
        this.enableReconnect = opts.enableReconnect || false;
        if (opts.idleTimeout)
          this.idleTimeout = opts.idleTimeout;
      }
      static async connect(url, opts) {
        const relay = new AbstractRelay(url, opts);
        await relay.connect(opts);
        return relay;
      }
      closeAllSubscriptions(reason) {
        for (let [_, sub] of this.openSubs) {
          sub.close(reason);
        }
        this.openSubs.clear();
        for (let [_, ep] of this.openEventPublishes) {
          ep.reject(new Error(reason));
        }
        this.openEventPublishes.clear();
        for (let [_, cr] of this.openCountRequests) {
          cr.reject(new Error(reason));
        }
        this.openCountRequests.clear();
      }
      get connected() {
        return this._connected;
      }
      clearIdleTimeout() {
        if (this.idleTimeoutHandle) {
          clearTimeout(this.idleTimeoutHandle);
          this.idleTimeoutHandle = void 0;
        }
      }
      scheduleIdleClose() {
        this.clearIdleTimeout();
        if (this.idleTimeout > 0) {
          this.idleTimeoutHandle = setTimeout(() => {
            if (this.ongoingOperations === 0 && this.idleSince) {
              this.close();
            }
          }, this.idleTimeout);
        }
      }
      async reconnect() {
        const backoff = this.resubscribeBackoff[Math.min(this.reconnectAttempts, this.resubscribeBackoff.length - 1)];
        this.reconnectAttempts++;
        this.reconnectTimeoutHandle = setTimeout(async () => {
          try {
            await this.connect();
          } catch (err) {
          }
        }, backoff);
      }
      handleHardClose(reason) {
        if (this.ws) {
          this.ws.onopen = null;
          this.ws.onerror = null;
          this.ws.onclose = null;
        }
        if (this.pingIntervalHandle) {
          clearInterval(this.pingIntervalHandle);
          this.pingIntervalHandle = void 0;
        }
        this._connected = false;
        this.connectionPromise = void 0;
        this.idleSince = void 0;
        this.clearIdleTimeout();
        if (this.enableReconnect && !this.skipReconnection) {
          this.reconnect();
        } else {
          this.onclose?.();
          this.closeAllSubscriptions(reason);
        }
      }
      async connect(opts) {
        let connectionTimeoutHandle;
        if (this.connectionPromise)
          return this.connectionPromise;
        this.challenge = void 0;
        this.authPromise = void 0;
        this.skipReconnection = false;
        this.connectionPromise = new Promise((resolve, reject) => {
          if (opts?.timeout) {
            connectionTimeoutHandle = setTimeout(() => {
              reject("connection timed out");
              this.connectionPromise = void 0;
              if (this.reconnectAttempts === 0) {
                this.skipReconnection = true;
              }
              this.ws?.close?.();
              this.handleHardClose("relay connection timed out");
            }, opts.timeout);
          }
          if (opts?.abort) {
            opts.abort.onabort = reject;
          }
          try {
            this.ws = new this._WebSocket(this.url);
          } catch (err) {
            clearTimeout(connectionTimeoutHandle);
            reject(err);
            return;
          }
          this.ws.onopen = () => {
            if (this.reconnectTimeoutHandle) {
              clearTimeout(this.reconnectTimeoutHandle);
              this.reconnectTimeoutHandle = void 0;
            }
            clearTimeout(connectionTimeoutHandle);
            this._connected = true;
            const isReconnection = this.reconnectAttempts > 0;
            this.reconnectAttempts = 0;
            for (const sub of this.openSubs.values()) {
              sub.eosed = false;
              const since = isReconnection ? sub.lastEmitted : void 0;
              let originalSince;
              if (since !== void 0) {
                originalSince = sub.filters.map((filter) => filter.since);
                sub.filters = sub.filters.map((filter) => ({ ...filter }));
                const cursor = Math.min(Math.floor(Date.now() / 1e3), since);
                for (const filter of sub.filters) {
                  filter.since = cursor;
                }
              }
              sub.fire();
              if (originalSince) {
                for (let i2 = 0; i2 < sub.filters.length; i2++) {
                  const value = originalSince[i2];
                  if (value === void 0) {
                    delete sub.filters[i2].since;
                  } else {
                    sub.filters[i2].since = value;
                  }
                }
              }
            }
            if (this.enablePing) {
              this.pingIntervalHandle = setInterval(() => this.pingpong(), this.pingFrequency);
            }
            resolve();
          };
          this.ws.onerror = () => {
            clearTimeout(connectionTimeoutHandle);
            reject("connection failed");
            this.connectionPromise = void 0;
            if (this.reconnectAttempts === 0) {
              this.skipReconnection = true;
            }
            this.ws?.close?.();
            this.handleHardClose("relay connection failed");
          };
          this.ws.onclose = (ev) => {
            clearTimeout(connectionTimeoutHandle);
            reject(ev.message || "websocket closed");
            this.handleHardClose("relay connection closed");
          };
          this.ws.onmessage = this._onmessage.bind(this);
        });
        return this.connectionPromise;
      }
      waitForPingPong() {
        return new Promise((resolve) => {
          ;
          this.ws.once("pong", () => resolve(true));
          this.ws.ping();
        });
      }
      waitForDummyReq() {
        return new Promise((resolve, reject) => {
          if (!this.connectionPromise)
            return reject(new Error(`no connection to ${this.url}, can't ping`));
          try {
            const sub = this.subscribe(
              [{ ids: ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"], limit: 1 }],
              {
                label: "<forced-ping>",
                oneose: () => {
                  resolve(true);
                  sub.close();
                },
                onclose() {
                  resolve(true);
                },
                eoseTimeout: this.pingTimeout + 1e3
              }
            );
          } catch (err) {
            reject(err);
          }
        });
      }
      async pingpong() {
        if (this.ws?.readyState === 1) {
          const result = await Promise.any([
            this.ws && this.ws.ping && this.ws.once ? this.waitForPingPong() : this.waitForDummyReq(),
            new Promise((res) => setTimeout(() => res(false), this.pingTimeout))
          ]);
          if (!result) {
            if (this.ws?.readyState === this._WebSocket.OPEN) {
              this.ws?.close();
            }
          }
        }
      }
      async send(message) {
        if (!this.connectionPromise)
          throw new SendingOnClosedConnection(message, this.url);
        this.connectionPromise.then(() => {
          this.ws?.send(message);
        });
      }
      async auth(signAuthEvent) {
        const challenge2 = this.challenge;
        if (!challenge2)
          throw new Error("can't perform auth, no challenge was received");
        if (this.authPromise)
          return this.authPromise;
        const attempt = new Promise(async (resolve, reject) => {
          try {
            let evt = await signAuthEvent(makeAuthEvent(this.url, challenge2));
            let timeout = setTimeout(() => {
              let ep = this.openEventPublishes.get(evt.id);
              if (ep) {
                ep.reject(new Error("auth timed out"));
                this.openEventPublishes.delete(evt.id);
              }
            }, this.publishTimeout);
            this.openEventPublishes.set(evt.id, { resolve, reject, timeout });
            this.send('["AUTH",' + JSON.stringify(evt) + "]");
          } catch (err) {
            reject(err);
          }
        });
        attempt.catch(() => {
          if (this.authPromise === attempt)
            this.authPromise = void 0;
        });
        this.authPromise = attempt;
        return attempt;
      }
      async publish(event) {
        this.idleSince = void 0;
        this.clearIdleTimeout();
        this.ongoingOperations++;
        const ret = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            const ep = this.openEventPublishes.get(event.id);
            if (ep) {
              ep.reject(new Error("publish timed out"));
              this.openEventPublishes.delete(event.id);
            }
          }, this.publishTimeout);
          this.openEventPublishes.set(event.id, { resolve, reject, timeout });
        });
        try {
          await this.send('["EVENT",' + JSON.stringify(event) + "]");
        } catch (err) {
          const ep = this.openEventPublishes.get(event.id);
          if (ep) {
            ep.reject(err);
            this.openEventPublishes.delete(event.id);
          }
        }
        this.ongoingOperations--;
        if (this.ongoingOperations === 0) {
          this.idleSince = Date.now();
          this.scheduleIdleClose();
        }
        return ret;
      }
      async count(filters, params) {
        return (await this.countWithHLL(filters, params)).count;
      }
      async countWithHLL(filters, params) {
        this.serial++;
        const id = params?.id || "count:" + this.serial;
        const ret = new Promise((resolve, reject) => {
          this.openCountRequests.set(id, { resolve, reject });
        });
        try {
          await this.send('["COUNT","' + id + '",' + JSON.stringify(filters).substring(1));
        } catch (err) {
          const cr = this.openCountRequests.get(id);
          if (cr) {
            cr.reject(err);
            this.openCountRequests.delete(id);
          }
        }
        return ret;
      }
      subscribe(filters, params) {
        if (params.label !== "<forced-ping>") {
          this.idleSince = void 0;
          this.clearIdleTimeout();
          this.ongoingOperations++;
        }
        const sub = this.prepareSubscription(filters, params);
        sub.fire();
        if (params.abort) {
          params.abort.onabort = () => sub.close(String(params.abort.reason || "<aborted>"));
        }
        return sub;
      }
      prepareSubscription(filters, params) {
        this.serial++;
        const id = params.id || (params.label ? params.label + ":" : "sub:") + this.serial;
        const sub = new Subscription(this, id, filters, params);
        this.openSubs.set(id, sub);
        return sub;
      }
      close() {
        this.skipReconnection = true;
        if (this.reconnectTimeoutHandle) {
          clearTimeout(this.reconnectTimeoutHandle);
          this.reconnectTimeoutHandle = void 0;
        }
        if (this.pingIntervalHandle) {
          clearInterval(this.pingIntervalHandle);
          this.pingIntervalHandle = void 0;
        }
        this.closeAllSubscriptions("relay connection closed by us");
        this._connected = false;
        this.connectionPromise = void 0;
        this.idleSince = void 0;
        this.clearIdleTimeout();
        this.onclose?.();
        if (this.ws) {
          this.ws.onopen = null;
          this.ws.onerror = null;
          this.ws.onclose = null;
          if (this.ws.readyState !== this._WebSocket.CLOSING && this.ws.readyState !== this._WebSocket.CLOSED) {
            this.ws.close();
          }
        }
      }
      _onmessage(ev) {
        const json = ev.data;
        if (!json) {
          return;
        }
        const subid = getSubscriptionId(json);
        if (subid) {
          const so = this.openSubs.get(subid);
          if (!so) {
            return;
          }
          const id = getHex64(json, "id");
          const alreadyHave = so.alreadyHaveEvent?.(id);
          so.receivedEvent?.(this, id);
          if (alreadyHave) {
            return;
          }
        }
        try {
          let data = JSON.parse(json);
          switch (data[0]) {
            case "EVENT": {
              const so = this.openSubs.get(data[1]);
              const event = data[2];
              if (matchFilters(so.filters, event) && this.verifyEvent(event, this.url)) {
                if (!so.lastEmitted || so.lastEmitted < event.created_at)
                  so.lastEmitted = event.created_at;
                so.onevent(event);
              } else {
                so.oninvalidevent?.(event);
              }
              return;
            }
            case "COUNT": {
              const id = data[1];
              const payload = data[2];
              const cr = this.openCountRequests.get(id);
              if (cr) {
                cr.resolve(payload);
                this.openCountRequests.delete(id);
              }
              return;
            }
            case "EOSE": {
              const so = this.openSubs.get(data[1]);
              if (!so)
                return;
              so.receivedEose();
              return;
            }
            case "OK": {
              const id = data[1];
              const ok = data[2];
              const reason = data[3];
              const ep = this.openEventPublishes.get(id);
              if (ep) {
                clearTimeout(ep.timeout);
                if (ok)
                  ep.resolve(reason);
                else
                  ep.reject(new Error(reason));
                this.openEventPublishes.delete(id);
              }
              return;
            }
            case "CLOSED": {
              const id = data[1];
              const so = this.openSubs.get(id);
              if (!so) {
                const cr = this.openCountRequests.get(id);
                if (cr) {
                  cr.reject(new Error(data[2]));
                  this.openCountRequests.delete(id);
                }
                return;
              }
              so.closed = true;
              so.close(data[2]);
              return;
            }
            case "NOTICE": {
              this.onnotice(data[1]);
              return;
            }
            case "AUTH": {
              this.challenge = data[1];
              if (this.onauth) {
                this.auth(this.onauth).catch((err) => {
                  if (!(err instanceof SendingOnClosedConnection))
                    console.warn("automatic auth failed:", err);
                });
              }
              return;
            }
            default: {
              const so = this.openSubs.get(data[1]);
              so?.oncustom?.(data);
              return;
            }
          }
        } catch (err) {
          try {
            const [_, __, event] = JSON.parse(json);
            console.warn(`[nostr] relay ${this.url} error processing message:`, err, event);
          } catch (_) {
            console.warn(`[nostr] relay ${this.url} error processing message:`, err);
          }
          return;
        }
      }
    };
    var Subscription = class {
      relay;
      id;
      lastEmitted;
      closed = false;
      eosed = false;
      filters;
      alreadyHaveEvent;
      receivedEvent;
      onevent;
      oninvalidevent;
      oneose;
      onclose;
      oncustom;
      eoseTimeout;
      eoseTimeoutHandle;
      constructor(relay, id, filters, params) {
        if (filters.length === 0)
          throw new Error("subscription can't be created with zero filters");
        this.relay = relay;
        this.filters = filters;
        this.id = id;
        this.alreadyHaveEvent = params.alreadyHaveEvent;
        this.receivedEvent = params.receivedEvent;
        this.eoseTimeout = params.eoseTimeout || relay.baseEoseTimeout;
        this.oneose = params.oneose;
        this.onclose = params.onclose;
        this.oninvalidevent = params.oninvalidevent;
        this.onevent = params.onevent || ((event) => {
          console.warn(
            `onevent() callback not defined for subscription '${this.id}' in relay ${this.relay.url}. event received:`,
            event
          );
        });
      }
      fire() {
        this.relay.send('["REQ","' + this.id + '",' + JSON.stringify(this.filters).substring(1));
        this.eoseTimeoutHandle = setTimeout(this.receivedEose.bind(this), this.eoseTimeout);
      }
      receivedEose() {
        if (this.eosed)
          return;
        clearTimeout(this.eoseTimeoutHandle);
        this.eosed = true;
        this.oneose?.();
      }
      close(reason = "closed by caller") {
        if (!this.closed && this.relay.connected) {
          try {
            this.relay.send('["CLOSE",' + JSON.stringify(this.id) + "]");
          } catch (err) {
            if (err instanceof SendingOnClosedConnection) {
            } else {
              throw err;
            }
          }
          this.closed = true;
        }
        this.relay.openSubs.delete(this.id);
        if (!this.id.startsWith("<forced-ping>")) {
          this.relay.ongoingOperations--;
          if (this.relay.ongoingOperations === 0) {
            this.relay.idleSince = Date.now();
            this.relay.scheduleIdleClose();
          }
        }
        this.onclose?.(reason);
      }
    };
    var _WebSocket;
    try {
      _WebSocket = WebSocket;
    } catch {
    }
    var Relay = class extends AbstractRelay {
      constructor(url, options) {
        super(url, { verifyEvent, websocketImplementation: _WebSocket, ...options });
      }
      static async connect(url, options) {
        const relay = new Relay(url, options);
        await relay.connect(options);
        return relay;
      }
    };
    var import_sha222 = (init_sha2(), __toCommonJS(sha2_exports));
    var import_utils62 = (init_utils(), __toCommonJS(utils_exports));
    var M = 256;
    var HLL_HEX_LENGTH = M * 2;
    var utf8Encoder2 = new TextEncoder();
    function getCountManyFilter(target, directive) {
      switch (directive) {
        case "reactions":
          return { "#e": [target], kinds: [7] };
        case "reposts":
          return { "#e": [target], kinds: [6] };
        case "quotes":
          return { "#q": [target], kinds: [1, 1111] };
        case "replies":
          return { "#e": [target], kinds: [1] };
        case "comments":
          return { "#E": [target], kinds: [1111] };
        case "followers":
          return { "#p": [target], kinds: [3] };
      }
    }
    function newHll() {
      return new Uint8Array(M);
    }
    function hllDecode(hex2) {
      if (hex2.length !== HLL_HEX_LENGTH || !/^[0-9a-f]+$/.test(hex2))
        return void 0;
      const registers = new Uint8Array(M);
      for (let i2 = 0; i2 < M; i2++) {
        registers[i2] = parseInt(hex2.slice(i2 * 2, i2 * 2 + 2), 16);
      }
      return registers;
    }
    function hllEncode(registers) {
      if (registers.length !== M)
        throw new Error(`invalid number of registers ${registers.length}`);
      let hex2 = "";
      for (let i2 = 0; i2 < M; i2++) {
        hex2 += registers[i2].toString(16).padStart(2, "0");
      }
      return hex2;
    }
    function mergeHll(target, source) {
      if (target.length === 0)
        target = newHll();
      if (target.length !== M)
        throw new Error(`invalid number of registers ${target.length}`);
      if (source.length !== M)
        throw new Error(`invalid number of registers ${source.length}`);
      for (let i2 = 0; i2 < M; i2++) {
        if (source[i2] > target[i2])
          target[i2] = source[i2];
      }
      return target;
    }
    var AbstractSimplePool = class {
      relays = /* @__PURE__ */ new Map();
      seenOn = /* @__PURE__ */ new Map();
      trackRelays = false;
      verifyEvent;
      enablePing;
      enableReconnect;
      idleTimeout = 2e4;
      automaticallyAuth;
      onRelayConnectionFailure;
      onRelayConnectionSuccess;
      allowConnectingToRelay;
      maxWaitForConnection;
      _WebSocket;
      constructor(opts) {
        this.verifyEvent = opts.verifyEvent;
        this._WebSocket = opts.websocketImplementation;
        this.enablePing = opts.enablePing;
        this.enableReconnect = opts.enableReconnect || false;
        if (opts.idleTimeout)
          this.idleTimeout = opts.idleTimeout;
        this.automaticallyAuth = opts.automaticallyAuth;
        this.onRelayConnectionFailure = opts.onRelayConnectionFailure;
        this.onRelayConnectionSuccess = opts.onRelayConnectionSuccess;
        this.allowConnectingToRelay = opts.allowConnectingToRelay;
        this.maxWaitForConnection = opts.maxWaitForConnection || 3e3;
      }
      async ensureRelay(url, params) {
        url = normalizeURL(url);
        let relay = this.relays.get(url);
        if (!relay) {
          relay = new AbstractRelay(url, {
            verifyEvent: this.verifyEvent,
            websocketImplementation: this._WebSocket,
            enablePing: this.enablePing,
            enableReconnect: this.enableReconnect,
            idleTimeout: this.idleTimeout
          });
          relay.onclose = () => {
            this.relays.delete(url);
          };
          this.relays.set(url, relay);
        }
        if (this.automaticallyAuth) {
          const authSignerFn = this.automaticallyAuth(url);
          if (authSignerFn) {
            relay.onauth = authSignerFn;
          }
        }
        try {
          await relay.connect({
            timeout: params?.connectionTimeout,
            abort: params?.abort
          });
        } catch (err) {
          this.relays.delete(url);
          throw err;
        }
        return relay;
      }
      close(relays) {
        relays.map(normalizeURL).forEach((url) => {
          this.relays.get(url)?.close();
          this.relays.delete(url);
        });
      }
      subscribe(relays, filter, params) {
        const request = [];
        const uniqUrls = [];
        for (let i2 = 0; i2 < relays.length; i2++) {
          const url = normalizeURL(relays[i2]);
          if (!request.find((r) => r.url === url)) {
            if (uniqUrls.indexOf(url) === -1) {
              uniqUrls.push(url);
              request.push({ url, filter });
            }
          }
        }
        return this.subscribeMap(request, params);
      }
      subscribeMany(relays, filter, params) {
        return this.subscribe(relays, filter, params);
      }
      subscribeMap(requests, params) {
        const grouped = /* @__PURE__ */ new Map();
        for (const req of requests) {
          const { url, filter } = req;
          if (!grouped.has(url))
            grouped.set(url, []);
          grouped.get(url).push(filter);
        }
        const groupedRequests = Array.from(grouped.entries()).map(([url, filters]) => ({ url, filters }));
        if (this.trackRelays) {
          params.receivedEvent = (relay, id) => {
            let set = this.seenOn.get(id);
            if (!set) {
              set = /* @__PURE__ */ new Set();
              this.seenOn.set(id, set);
            }
            set.add(relay);
          };
        }
        const _knownIds = /* @__PURE__ */ new Set();
        const subs = [];
        const eosesReceived = [];
        let handleEose = (i2) => {
          if (eosesReceived[i2])
            return;
          eosesReceived[i2] = true;
          if (eosesReceived.filter((a) => a).length === groupedRequests.length) {
            params.oneose?.();
            handleEose = () => {
            };
          }
        };
        const closesReceived = [];
        let handleClose = (i2, url, reason) => {
          if (closesReceived[i2])
            return;
          handleEose(i2);
          closesReceived[i2] = { url, reason };
          if (closesReceived.filter((a) => a).length === groupedRequests.length) {
            params.onclose?.(closesReceived);
            handleClose = () => {
            };
          }
        };
        const localAlreadyHaveEventHandler = (id) => {
          if (params.alreadyHaveEvent?.(id)) {
            return true;
          }
          return _knownIds.has(id);
        };
        const localOneventHandler = function(event) {
          _knownIds.add(event.id);
          params.onevent?.call(this, event);
        };
        const allOpened = Promise.all(
          groupedRequests.map(async ({ url, filters }, i2) => {
            if (this.allowConnectingToRelay?.(url, ["read", filters]) === false) {
              handleClose(i2, url, "connection skipped by allowConnectingToRelay");
              return;
            }
            let relay;
            try {
              relay = await this.ensureRelay(url, {
                connectionTimeout: this.maxWaitForConnection < (params.maxWait || 0) ? Math.max(params.maxWait * 0.8, params.maxWait - 1e3) : this.maxWaitForConnection,
                abort: params.abort
              });
            } catch (err) {
              this.onRelayConnectionFailure?.(url);
              handleClose(i2, url, err?.message || String(err));
              return;
            }
            this.onRelayConnectionSuccess?.(url);
            let subscription = relay.subscribe(filters, {
              ...params,
              oneose: () => handleEose(i2),
              onclose: (reason) => {
                if (reason.startsWith("auth-required: ") && params.onauth) {
                  relay.auth(params.onauth).then(() => {
                    relay.subscribe(filters, {
                      ...params,
                      oneose: () => handleEose(i2),
                      onclose: (reason2) => {
                        handleClose(i2, url, reason2);
                      },
                      onevent: params.onevent && localOneventHandler,
                      alreadyHaveEvent: localAlreadyHaveEventHandler,
                      eoseTimeout: params.maxWait,
                      abort: params.abort
                    });
                  }).catch((err) => {
                    handleClose(i2, url, `auth was required and attempted, but failed with: ${err}`);
                  });
                } else {
                  handleClose(i2, url, reason);
                }
              },
              onevent: params.onevent && localOneventHandler,
              alreadyHaveEvent: localAlreadyHaveEventHandler,
              eoseTimeout: params.maxWait,
              abort: params.abort
            });
            subs.push(subscription);
          })
        );
        return {
          async close(reason) {
            await allOpened;
            subs.forEach((sub) => {
              sub.close(reason);
            });
          }
        };
      }
      subscribeEose(relays, filter, params) {
        let subcloser;
        subcloser = this.subscribe(relays, filter, {
          ...params,
          oneose() {
            const reason = "closed automatically on eose";
            if (subcloser)
              subcloser.close(reason);
            else
              params.onclose?.(relays.map((url) => ({ url, reason })));
          }
        });
        return subcloser;
      }
      subscribeManyEose(relays, filter, params) {
        return this.subscribeEose(relays, filter, params);
      }
      async querySync(relays, filter, params) {
        return new Promise(async (resolve) => {
          const events = [];
          this.subscribeEose(relays, filter, {
            ...params,
            onevent(event) {
              events.push(event);
            },
            onclose(_) {
              resolve(events);
            }
          });
        });
      }
      async get(relays, filter, params) {
        filter.limit = 1;
        const events = await this.querySync(relays, filter, params);
        events.sort((a, b) => b.created_at - a.created_at);
        return events[0] || null;
      }
      async countMany(relays, target, directive, params) {
        const filter = getCountManyFilter(target, directive);
        const urls = [];
        for (let i2 = 0; i2 < relays.length; i2++) {
          const url = normalizeURL(relays[i2]);
          if (urls.indexOf(url) === -1)
            urls.push(url);
        }
        const responses = await Promise.all(
          urls.map(async (url) => {
            if (this.allowConnectingToRelay?.(url, ["read", [filter]]) === false)
              return null;
            let relay;
            try {
              relay = await this.ensureRelay(url, {
                connectionTimeout: this.maxWaitForConnection < (params?.maxWait || 0) ? Math.max(params.maxWait * 0.8, params.maxWait - 1e3) : this.maxWaitForConnection,
                abort: params?.abort
              });
            } catch (err) {
              this.onRelayConnectionFailure?.(url);
              return null;
            }
            this.onRelayConnectionSuccess?.(url);
            return relay.countWithHLL([filter], { id: params?.id }).catch(() => null);
          })
        );
        let count = 0;
        let hll;
        for (const response of responses) {
          if (!response)
            continue;
          if (response.count > count)
            count = response.count;
          if (!response.hll || response.hll.length !== 512)
            continue;
          const registers = hllDecode(response.hll);
          if (!registers)
            continue;
          hll = mergeHll(hll || new Uint8Array(0), registers);
        }
        return hll ? { count, hll: hllEncode(hll) } : { count };
      }
      publish(relays, event, params) {
        return relays.map(normalizeURL).map(async (url, i2, arr) => {
          if (arr.indexOf(url) !== i2) {
            return Promise.reject("duplicate url");
          }
          if (this.allowConnectingToRelay?.(url, ["write", event]) === false) {
            return Promise.reject("connection skipped by allowConnectingToRelay");
          }
          let r;
          try {
            r = await this.ensureRelay(url, {
              connectionTimeout: this.maxWaitForConnection < (params?.maxWait || 0) ? Math.max(params.maxWait * 0.8, params.maxWait - 1e3) : this.maxWaitForConnection,
              abort: params?.abort
            });
          } catch (err) {
            this.onRelayConnectionFailure?.(url);
            return Promise.reject("connection failure: " + String(err));
          }
          return r.publish(event).catch(async (err) => {
            if (err instanceof Error && err.message.startsWith("auth-required: ") && params?.onauth) {
              await r.auth(params.onauth);
              return r.publish(event);
            }
            throw err;
          }).then((reason) => {
            if (this.trackRelays) {
              let set = this.seenOn.get(event.id);
              if (!set) {
                set = /* @__PURE__ */ new Set();
                this.seenOn.set(event.id, set);
              }
              set.add(r);
            }
            return reason;
          });
        });
      }
      listConnectionStatus() {
        const map = /* @__PURE__ */ new Map();
        this.relays.forEach((relay, url) => map.set(url, relay.connected));
        return map;
      }
      destroy() {
        this.relays.forEach((conn) => conn.close());
        this.relays = /* @__PURE__ */ new Map();
      }
      pruneIdleRelays(idleThresholdMs = 1e4) {
        const prunedUrls = [];
        for (const [url, relay] of this.relays) {
          if (relay.idleSince && Date.now() - relay.idleSince >= idleThresholdMs) {
            this.relays.delete(url);
            prunedUrls.push(url);
            relay.close();
          }
        }
        return prunedUrls;
      }
    };
    var _WebSocket2;
    try {
      _WebSocket2 = WebSocket;
    } catch {
    }
    var SimplePool = class extends AbstractSimplePool {
      constructor(options) {
        super({ verifyEvent, websocketImplementation: _WebSocket2, maxWaitForConnection: 3e3, ...options });
      }
    };
    var nip19_exports = {};
    __export2(nip19_exports, {
      BECH32_REGEX: () => BECH32_REGEX,
      Bech32MaxSize: () => Bech32MaxSize,
      NostrTypeGuard: () => NostrTypeGuard,
      decode: () => decode,
      decodeNostrURI: () => decodeNostrURI,
      encodeBytes: () => encodeBytes,
      naddrEncode: () => naddrEncode,
      neventEncode: () => neventEncode,
      noteEncode: () => noteEncode,
      nprofileEncode: () => nprofileEncode,
      npubEncode: () => npubEncode,
      nsecEncode: () => nsecEncode
    });
    var import_utils82 = (init_utils(), __toCommonJS(utils_exports));
    var import_base = (init_base(), __toCommonJS(base_exports));
    var NostrTypeGuard = {
      isNProfile: (value) => /^nprofile1[a-z\d]+$/.test(value || ""),
      isNEvent: (value) => /^nevent1[a-z\d]+$/.test(value || ""),
      isNAddr: (value) => /^naddr1[a-z\d]+$/.test(value || ""),
      isNSec: (value) => /^nsec1[a-z\d]{58}$/.test(value || ""),
      isNPub: (value) => /^npub1[a-z\d]{58}$/.test(value || ""),
      isNote: (value) => /^note1[a-z\d]+$/.test(value || ""),
      isNcryptsec: (value) => /^ncryptsec1[a-z\d]+$/.test(value || "")
    };
    var Bech32MaxSize = 5e3;
    var BECH32_REGEX = /[\x21-\x7E]{1,83}1[023456789acdefghjklmnpqrstuvwxyz]{6,}/;
    function integerToUint8Array(number) {
      const uint8Array = new Uint8Array(4);
      uint8Array[0] = number >> 24 & 255;
      uint8Array[1] = number >> 16 & 255;
      uint8Array[2] = number >> 8 & 255;
      uint8Array[3] = number & 255;
      return uint8Array;
    }
    function decodeNostrURI(nip19code) {
      try {
        if (nip19code.startsWith("nostr:"))
          nip19code = nip19code.substring(6);
        return decode(nip19code);
      } catch (_err) {
        return { type: "invalid", data: null };
      }
    }
    function decode(code) {
      let { prefix, words } = import_base.bech32.decode(code, Bech32MaxSize);
      let data = new Uint8Array(import_base.bech32.fromWords(words));
      switch (prefix) {
        case "nprofile": {
          let tlv = parseTLV(data);
          if (!tlv[0]?.[0])
            throw new Error("missing TLV 0 for nprofile");
          if (tlv[0][0].length !== 32)
            throw new Error("TLV 0 should be 32 bytes");
          return {
            type: "nprofile",
            data: {
              pubkey: (0, import_utils82.bytesToHex)(tlv[0][0]),
              relays: tlv[1] ? tlv[1].map((d) => utf8Decoder.decode(d)) : []
            }
          };
        }
        case "nevent": {
          let tlv = parseTLV(data);
          if (!tlv[0]?.[0])
            throw new Error("missing TLV 0 for nevent");
          if (tlv[0][0].length !== 32)
            throw new Error("TLV 0 should be 32 bytes");
          if (tlv[2] && tlv[2][0].length !== 32)
            throw new Error("TLV 2 should be 32 bytes");
          if (tlv[3] && tlv[3][0].length !== 4)
            throw new Error("TLV 3 should be 4 bytes");
          return {
            type: "nevent",
            data: {
              id: (0, import_utils82.bytesToHex)(tlv[0][0]),
              relays: tlv[1] ? tlv[1].map((d) => utf8Decoder.decode(d)) : [],
              author: tlv[2]?.[0] ? (0, import_utils82.bytesToHex)(tlv[2][0]) : void 0,
              kind: tlv[3]?.[0] ? parseInt((0, import_utils82.bytesToHex)(tlv[3][0]), 16) : void 0
            }
          };
        }
        case "naddr": {
          let tlv = parseTLV(data);
          if (!tlv[0]?.[0])
            throw new Error("missing TLV 0 for naddr");
          if (!tlv[2]?.[0])
            throw new Error("missing TLV 2 for naddr");
          if (tlv[2][0].length !== 32)
            throw new Error("TLV 2 should be 32 bytes");
          if (!tlv[3]?.[0])
            throw new Error("missing TLV 3 for naddr");
          if (tlv[3][0].length !== 4)
            throw new Error("TLV 3 should be 4 bytes");
          return {
            type: "naddr",
            data: {
              identifier: utf8Decoder.decode(tlv[0][0]),
              pubkey: (0, import_utils82.bytesToHex)(tlv[2][0]),
              kind: parseInt((0, import_utils82.bytesToHex)(tlv[3][0]), 16),
              relays: tlv[1] ? tlv[1].map((d) => utf8Decoder.decode(d)) : []
            }
          };
        }
        case "nsec":
          return { type: prefix, data };
        case "npub":
        case "note":
          return { type: prefix, data: (0, import_utils82.bytesToHex)(data) };
        default:
          throw new Error(`unknown prefix ${prefix}`);
      }
    }
    function parseTLV(data) {
      let result = {};
      let rest = data;
      while (rest.length > 0) {
        if (rest.length < 2)
          throw new Error("not enough data to read TLV");
        let t = rest[0];
        let l = rest[1];
        let v = rest.slice(2, 2 + l);
        rest = rest.slice(2 + l);
        if (v.length < l)
          throw new Error(`not enough data to read on TLV ${t}`);
        result[t] = result[t] || [];
        result[t].push(v);
      }
      return result;
    }
    function nsecEncode(key) {
      return encodeBytes("nsec", key);
    }
    function npubEncode(hex2) {
      return encodeBytes("npub", (0, import_utils82.hexToBytes)(hex2));
    }
    function noteEncode(hex2) {
      return encodeBytes("note", (0, import_utils82.hexToBytes)(hex2));
    }
    function encodeBech32(prefix, data) {
      let words = import_base.bech32.toWords(data);
      return import_base.bech32.encode(prefix, words, Bech32MaxSize);
    }
    function encodeBytes(prefix, bytes2) {
      return encodeBech32(prefix, bytes2);
    }
    function nprofileEncode(profile) {
      let data = encodeTLV({
        0: [(0, import_utils82.hexToBytes)(profile.pubkey)],
        1: (profile.relays || []).map((url) => utf8Encoder.encode(url))
      });
      return encodeBech32("nprofile", data);
    }
    function neventEncode(event) {
      let kindArray;
      if (event.kind !== void 0) {
        kindArray = integerToUint8Array(event.kind);
      }
      let data = encodeTLV({
        0: [(0, import_utils82.hexToBytes)(event.id)],
        1: (event.relays || []).map((url) => utf8Encoder.encode(url)),
        2: event.author ? [(0, import_utils82.hexToBytes)(event.author)] : [],
        3: kindArray ? [new Uint8Array(kindArray)] : []
      });
      return encodeBech32("nevent", data);
    }
    function naddrEncode(addr) {
      let kind = new ArrayBuffer(4);
      new DataView(kind).setUint32(0, addr.kind, false);
      let data = encodeTLV({
        0: [utf8Encoder.encode(addr.identifier)],
        1: (addr.relays || []).map((url) => utf8Encoder.encode(url)),
        2: [(0, import_utils82.hexToBytes)(addr.pubkey)],
        3: [new Uint8Array(kind)]
      });
      return encodeBech32("naddr", data);
    }
    function encodeTLV(tlv) {
      let entries = [];
      Object.entries(tlv).reverse().forEach(([t, vs]) => {
        vs.forEach((v) => {
          let entry = new Uint8Array(v.length + 2);
          entry.set([parseInt(t)], 0);
          entry.set([v.length], 1);
          entry.set(v, 2);
          entries.push(entry);
        });
      });
      return (0, import_utils82.concatBytes)(...entries);
    }
    var mentionRegex = /\bnostr:((note|npub|naddr|nevent|nprofile)1\w+)\b|#\[(\d+)\]/g;
    function parseReferences(evt) {
      let references = [];
      for (let ref of evt.content.matchAll(mentionRegex)) {
        if (ref[2]) {
          try {
            let { type, data } = decode(ref[1]);
            switch (type) {
              case "npub": {
                references.push({
                  text: ref[0],
                  profile: { pubkey: data, relays: [] }
                });
                break;
              }
              case "nprofile": {
                references.push({
                  text: ref[0],
                  profile: data
                });
                break;
              }
              case "note": {
                references.push({
                  text: ref[0],
                  event: { id: data, relays: [] }
                });
                break;
              }
              case "nevent": {
                references.push({
                  text: ref[0],
                  event: data
                });
                break;
              }
              case "naddr": {
                references.push({
                  text: ref[0],
                  address: data
                });
                break;
              }
            }
          } catch (err) {
          }
        } else if (ref[3]) {
          let idx = parseInt(ref[3], 10);
          let tag = evt.tags[idx];
          if (!tag)
            continue;
          switch (tag[0]) {
            case "p": {
              references.push({
                text: ref[0],
                profile: { pubkey: tag[1], relays: tag[2] ? [tag[2]] : [] }
              });
              break;
            }
            case "e": {
              references.push({
                text: ref[0],
                event: { id: tag[1], relays: tag[2] ? [tag[2]] : [] }
              });
              break;
            }
            case "a": {
              try {
                let [kind, pubkey, identifier] = tag[1].split(":");
                references.push({
                  text: ref[0],
                  address: {
                    identifier,
                    pubkey,
                    kind: parseInt(kind, 10),
                    relays: tag[2] ? [tag[2]] : []
                  }
                });
              } catch (err) {
              }
              break;
            }
          }
        }
      }
      return references;
    }
    var nip04_exports = {};
    __export2(nip04_exports, {
      decrypt: () => decrypt2,
      encrypt: () => encrypt2
    });
    var import_utils102 = (init_utils(), __toCommonJS(utils_exports));
    var import_secp256k12 = (init_secp256k1(), __toCommonJS(secp256k1_exports));
    var import_aes = (init_aes(), __toCommonJS(aes_exports));
    var import_base2 = (init_base(), __toCommonJS(base_exports));
    function encrypt2(secretKey, pubkey, text) {
      const privkey = secretKey instanceof Uint8Array ? secretKey : (0, import_utils102.hexToBytes)(secretKey);
      const key = import_secp256k12.secp256k1.getSharedSecret(privkey, (0, import_utils102.hexToBytes)("02" + pubkey));
      const normalizedKey = getNormalizedX(key);
      let iv = Uint8Array.from((0, import_utils102.randomBytes)(16));
      let plaintext = utf8Encoder.encode(text);
      let ciphertext = (0, import_aes.cbc)(normalizedKey, iv).encrypt(plaintext);
      let ctb64 = import_base2.base64.encode(new Uint8Array(ciphertext));
      let ivb64 = import_base2.base64.encode(new Uint8Array(iv.buffer));
      return `${ctb64}?iv=${ivb64}`;
    }
    function decrypt2(secretKey, pubkey, data) {
      const privkey = secretKey instanceof Uint8Array ? secretKey : (0, import_utils102.hexToBytes)(secretKey);
      let [ctb64, ivb64] = data.split("?iv=");
      let key = import_secp256k12.secp256k1.getSharedSecret(privkey, (0, import_utils102.hexToBytes)("02" + pubkey));
      let normalizedKey = getNormalizedX(key);
      let iv = import_base2.base64.decode(ivb64);
      let ciphertext = import_base2.base64.decode(ctb64);
      let plaintext = (0, import_aes.cbc)(normalizedKey, iv).decrypt(ciphertext);
      return utf8Decoder.decode(plaintext);
    }
    function getNormalizedX(key) {
      return key.slice(1, 33);
    }
    var nip05_exports = {};
    __export2(nip05_exports, {
      NIP05_REGEX: () => NIP05_REGEX,
      isNip05: () => isNip05,
      isValid: () => isValid,
      queryProfile: () => queryProfile,
      searchDomain: () => searchDomain,
      useFetchImplementation: () => useFetchImplementation
    });
    var NIP05_REGEX = /^(?:([\w.+-]+)@)?([\w_-]+(\.[\w_-]+)+)$/;
    var isNip05 = (value) => NIP05_REGEX.test(value || "");
    var _fetch;
    try {
      _fetch = fetch;
    } catch (_) {
      null;
    }
    function useFetchImplementation(fetchImplementation) {
      _fetch = fetchImplementation;
    }
    async function searchDomain(domain, query = "") {
      try {
        const url = `https://${domain}/.well-known/nostr.json?name=${query}`;
        const res = await _fetch(url, { redirect: "manual" });
        if (res.status !== 200) {
          throw Error("Wrong response code");
        }
        const json = await res.json();
        return json.names;
      } catch (_) {
        return {};
      }
    }
    async function queryProfile(fullname) {
      const match = fullname.match(NIP05_REGEX);
      if (!match)
        return null;
      const [, name = "_", domain] = match;
      try {
        const url = `https://${domain}/.well-known/nostr.json?name=${name}`;
        const res = await _fetch(url, { redirect: "manual" });
        if (res.status !== 200) {
          throw Error("Wrong response code");
        }
        const json = await res.json();
        const pubkey = json.names[name];
        return pubkey ? { pubkey, relays: json.relays?.[pubkey] } : null;
      } catch (_e) {
        return null;
      }
    }
    async function isValid(pubkey, nip05) {
      const res = await queryProfile(nip05);
      return res ? res.pubkey === pubkey : false;
    }
    var nip10_exports = {};
    __export2(nip10_exports, {
      parse: () => parse
    });
    function parse(event) {
      const result = {
        reply: void 0,
        root: void 0,
        mentions: [],
        profiles: [],
        quotes: []
      };
      let maybeParent;
      let maybeRoot;
      for (let i2 = event.tags.length - 1; i2 >= 0; i2--) {
        const tag = event.tags[i2];
        if (tag[0] === "e" && tag[1] && isHex32(tag[1])) {
          const [_, eTagEventId, eTagRelayUrl, eTagMarker, eTagAuthor] = tag;
          const eventPointer = {
            id: eTagEventId,
            relays: eTagRelayUrl ? [eTagRelayUrl] : [],
            author: eTagAuthor && isHex32(eTagAuthor) ? eTagAuthor : void 0
          };
          if (eTagMarker === "root") {
            result.root = eventPointer;
            continue;
          }
          if (eTagMarker === "reply") {
            result.reply = eventPointer;
            continue;
          }
          if (eTagMarker === "mention") {
            result.mentions.push(eventPointer);
            continue;
          }
          if (!maybeParent) {
            maybeParent = eventPointer;
          } else {
            maybeRoot = eventPointer;
          }
          result.mentions.push(eventPointer);
          continue;
        }
        if (tag[0] === "q" && tag[1] && isHex32(tag[1])) {
          const [_, eTagEventId, eTagRelayUrl] = tag;
          result.quotes.push({
            id: eTagEventId,
            relays: eTagRelayUrl ? [eTagRelayUrl] : []
          });
        }
        if (tag[0] === "p" && tag[1] && isHex32(tag[1])) {
          result.profiles.push({
            pubkey: tag[1],
            relays: tag[2] ? [tag[2]] : []
          });
          continue;
        }
      }
      if (!result.root) {
        result.root = maybeRoot || maybeParent || result.reply;
      }
      if (!result.reply) {
        result.reply = maybeParent || result.root;
      }
      ;
      [result.reply, result.root].forEach((ref) => {
        if (!ref)
          return;
        let idx = result.mentions.indexOf(ref);
        if (idx !== -1) {
          result.mentions.splice(idx, 1);
        }
        if (ref.author) {
          let author = result.profiles.find((p) => p.pubkey === ref.author);
          if (author && author.relays) {
            if (!ref.relays) {
              ref.relays = [];
            }
            author.relays.forEach((url) => {
              if (ref.relays?.indexOf(url) === -1)
                ref.relays.push(url);
            });
            author.relays = ref.relays;
          }
        }
      });
      result.mentions.forEach((ref) => {
        if (ref.author) {
          let author = result.profiles.find((p) => p.pubkey === ref.author);
          if (author && author.relays) {
            if (!ref.relays) {
              ref.relays = [];
            }
            author.relays.forEach((url) => {
              if (ref.relays.indexOf(url) === -1)
                ref.relays.push(url);
            });
            author.relays = ref.relays;
          }
        }
      });
      return result;
    }
    var nip11_exports = {};
    __export2(nip11_exports, {
      fetchRelayInformation: () => fetchRelayInformation,
      useFetchImplementation: () => useFetchImplementation2
    });
    var _fetch2;
    try {
      _fetch2 = fetch;
    } catch {
    }
    function useFetchImplementation2(fetchImplementation) {
      _fetch2 = fetchImplementation;
    }
    async function fetchRelayInformation(url) {
      return await (await fetch(url.replace("ws://", "http://").replace("wss://", "https://"), {
        headers: { Accept: "application/nostr+json" }
      })).json();
    }
    var nip13_exports = {};
    __export2(nip13_exports, {
      getPow: () => getPow,
      minePow: () => minePow
    });
    var import_utils132 = (init_utils(), __toCommonJS(utils_exports));
    var import_sha23 = (init_sha2(), __toCommonJS(sha2_exports));
    function getPow(hex2) {
      let count = 0;
      for (let i2 = 0; i2 < 64; i2 += 8) {
        const nibble = parseInt(hex2.substring(i2, i2 + 8), 16);
        if (nibble === 0) {
          count += 32;
        } else {
          count += Math.clz32(nibble);
          break;
        }
      }
      return count;
    }
    function getPowFromBytes(hash) {
      let count = 0;
      for (let i2 = 0; i2 < hash.length; i2++) {
        const byte = hash[i2];
        if (byte === 0) {
          count += 8;
        } else {
          count += Math.clz32(byte) - 24;
          break;
        }
      }
      return count;
    }
    function minePow(unsigned, difficulty, options = {}) {
      let count = 0;
      const event = unsigned;
      const tag = ["nonce", count.toString(), difficulty.toString()];
      event.tags.push(tag);
      while (true) {
        if (!options.keepCreatedAt) {
          const now2 = Math.floor((/* @__PURE__ */ new Date()).getTime() / 1e3);
          if (now2 !== event.created_at) {
            count = 0;
            event.created_at = now2;
          }
        }
        tag[1] = (++count).toString();
        const hash = (0, import_sha23.sha256)(
          utf8Encoder.encode(JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content]))
        );
        if (getPowFromBytes(hash) >= difficulty) {
          event.id = (0, import_utils132.bytesToHex)(hash);
          break;
        }
      }
      return event;
    }
    var nip17_exports = {};
    __export2(nip17_exports, {
      unwrapEvent: () => unwrapEvent2,
      unwrapManyEvents: () => unwrapManyEvents2,
      wrapEvent: () => wrapEvent2,
      wrapManyEvents: () => wrapManyEvents2
    });
    var nip59_exports = {};
    __export2(nip59_exports, {
      createRumor: () => createRumor,
      createSeal: () => createSeal,
      createWrap: () => createWrap,
      unwrapEvent: () => unwrapEvent,
      unwrapManyEvents: () => unwrapManyEvents,
      wrapEvent: () => wrapEvent,
      wrapManyEvents: () => wrapManyEvents
    });
    var nip44_exports = {};
    __export2(nip44_exports, {
      decrypt: () => decrypt22,
      encrypt: () => encrypt22,
      getConversationKey: () => getConversationKey,
      v2: () => v2
    });
    var import_chacha = (init_chacha(), __toCommonJS(chacha_exports));
    var import_utils152 = (init_utils3(), __toCommonJS(utils_exports2));
    var import_secp256k13 = (init_secp256k1(), __toCommonJS(secp256k1_exports));
    var import_hkdf = (init_hkdf(), __toCommonJS(hkdf_exports));
    var import_hmac3 = (init_hmac(), __toCommonJS(hmac_exports));
    var import_sha24 = (init_sha2(), __toCommonJS(sha2_exports));
    var import_utils162 = (init_utils(), __toCommonJS(utils_exports));
    var import_base3 = (init_base(), __toCommonJS(base_exports));
    var minPlaintextSize = 1;
    var maxPlaintextSize = 4294967295;
    var extendedPrefixThreshold = 65536;
    function getConversationKey(privkeyA, pubkeyB) {
      const sharedX = import_secp256k13.secp256k1.getSharedSecret(privkeyA, (0, import_utils162.hexToBytes)("02" + pubkeyB)).subarray(1, 33);
      return (0, import_hkdf.extract)(import_sha24.sha256, sharedX, utf8Encoder.encode("nip44-v2"));
    }
    function getMessageKeys(conversationKey, nonce) {
      const keys = (0, import_hkdf.expand)(import_sha24.sha256, conversationKey, nonce, 76);
      return {
        chacha_key: keys.subarray(0, 32),
        chacha_nonce: keys.subarray(32, 44),
        hmac_key: keys.subarray(44, 76)
      };
    }
    function calcPaddedLen(len) {
      if (!Number.isSafeInteger(len) || len < 1)
        throw new Error("expected positive integer");
      if (len <= 32)
        return 32;
      const nextPower = 2 ** (Math.floor(Math.log2(len - 1)) + 1);
      const chunk = nextPower <= 256 ? 32 : nextPower / 8;
      return chunk * (Math.floor((len - 1) / chunk) + 1);
    }
    function writeU16BE(num2) {
      if (!Number.isSafeInteger(num2) || num2 < minPlaintextSize || num2 > 65535)
        throw new Error("invalid plaintext size: must be between 1 and 65535 bytes");
      const arr = new Uint8Array(2);
      new DataView(arr.buffer).setUint16(0, num2, false);
      return arr;
    }
    function writeU32BE(num2) {
      if (!Number.isSafeInteger(num2) || num2 < extendedPrefixThreshold || num2 > maxPlaintextSize)
        throw new Error("invalid plaintext size: must be between 65536 and 4294967295 bytes");
      const arr = new Uint8Array(4);
      new DataView(arr.buffer).setUint32(0, num2, false);
      return arr;
    }
    function pad(plaintext) {
      const unpadded = utf8Encoder.encode(plaintext);
      const unpaddedLen = unpadded.length;
      if (unpaddedLen < minPlaintextSize || unpaddedLen > maxPlaintextSize)
        throw new Error("invalid plaintext size: must be between 1 and 4294967295 bytes");
      const prefix = unpaddedLen >= extendedPrefixThreshold ? (0, import_utils162.concatBytes)(new Uint8Array([0, 0]), writeU32BE(unpaddedLen)) : writeU16BE(unpaddedLen);
      const suffix = new Uint8Array(calcPaddedLen(unpaddedLen) - unpaddedLen);
      return (0, import_utils162.concatBytes)(prefix, unpadded, suffix);
    }
    function unpad(padded) {
      const dv = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
      const firstTwo = dv.getUint16(0);
      let unpaddedLen;
      let prefixLen;
      if (firstTwo === 0) {
        unpaddedLen = dv.getUint32(2);
        if (unpaddedLen < extendedPrefixThreshold)
          throw new Error("invalid padding");
        prefixLen = 6;
      } else {
        unpaddedLen = firstTwo;
        prefixLen = 2;
      }
      const unpadded = padded.subarray(prefixLen, prefixLen + unpaddedLen);
      if (unpaddedLen < minPlaintextSize || unpaddedLen > maxPlaintextSize || unpadded.length !== unpaddedLen || padded.length !== prefixLen + calcPaddedLen(unpaddedLen))
        throw new Error("invalid padding");
      return utf8Decoder.decode(unpadded);
    }
    function hmacAad(key, message, aad) {
      if (aad.length !== 32)
        throw new Error("AAD associated data must be 32 bytes");
      const combined = (0, import_utils162.concatBytes)(aad, message);
      return (0, import_hmac3.hmac)(import_sha24.sha256, key, combined);
    }
    function decodePayload(payload) {
      if (typeof payload !== "string")
        throw new Error("payload must be a valid string");
      const plen = payload.length;
      if (plen < 132)
        throw new Error("invalid payload length: " + plen);
      if (payload[0] === "#")
        throw new Error("unknown encryption version");
      let data;
      try {
        data = import_base3.base64.decode(payload);
      } catch (error) {
        throw new Error("invalid base64: " + error.message);
      }
      const dlen = data.length;
      if (dlen < 99)
        throw new Error("invalid data length: " + dlen);
      const vers = data[0];
      if (vers !== 2)
        throw new Error("unknown encryption version " + vers);
      return {
        nonce: data.subarray(1, 33),
        ciphertext: data.subarray(33, -32),
        mac: data.subarray(-32)
      };
    }
    function encrypt22(plaintext, conversationKey, nonce = (0, import_utils162.randomBytes)(32)) {
      const { chacha_key, chacha_nonce, hmac_key } = getMessageKeys(conversationKey, nonce);
      const padded = pad(plaintext);
      const ciphertext = (0, import_chacha.chacha20)(chacha_key, chacha_nonce, padded);
      const mac = hmacAad(hmac_key, ciphertext, nonce);
      return import_base3.base64.encode((0, import_utils162.concatBytes)(new Uint8Array([2]), nonce, ciphertext, mac));
    }
    function decrypt22(payload, conversationKey) {
      const { nonce, ciphertext, mac } = decodePayload(payload);
      const { chacha_key, chacha_nonce, hmac_key } = getMessageKeys(conversationKey, nonce);
      const calculatedMac = hmacAad(hmac_key, ciphertext, nonce);
      if (!(0, import_utils152.equalBytes)(calculatedMac, mac))
        throw new Error("invalid MAC");
      const padded = (0, import_chacha.chacha20)(chacha_key, chacha_nonce, ciphertext);
      return unpad(padded);
    }
    var v2 = {
      utils: {
        getConversationKey,
        calcPaddedLen,
        pad,
        unpad
      },
      encrypt: encrypt22,
      decrypt: decrypt22
    };
    var TWO_DAYS = 2 * 24 * 60 * 60;
    var now = () => Math.round(Date.now() / 1e3);
    var randomNow = () => Math.round(now() - Math.random() * TWO_DAYS);
    var nip44ConversationKey = (privateKey, publicKey) => getConversationKey(privateKey, publicKey);
    var nip44Encrypt = (data, privateKey, publicKey) => encrypt22(JSON.stringify(data), nip44ConversationKey(privateKey, publicKey));
    var nip44Decrypt = (data, privateKey) => JSON.parse(decrypt22(data.content, nip44ConversationKey(privateKey, data.pubkey)));
    function createRumor(event, privateKey) {
      const rumor = {
        created_at: now(),
        content: "",
        tags: [],
        ...event,
        pubkey: getPublicKey(privateKey)
      };
      rumor.id = getEventHash(rumor);
      return rumor;
    }
    function createSeal(rumor, privateKey, recipientPublicKey) {
      return finalizeEvent(
        {
          kind: Seal,
          content: nip44Encrypt(rumor, privateKey, recipientPublicKey),
          created_at: randomNow(),
          tags: []
        },
        privateKey
      );
    }
    function createWrap(seal, recipientPublicKey) {
      const randomKey = generateSecretKey();
      return finalizeEvent(
        {
          kind: GiftWrap,
          content: nip44Encrypt(seal, randomKey, recipientPublicKey),
          created_at: randomNow(),
          tags: [["p", recipientPublicKey]]
        },
        randomKey
      );
    }
    function wrapEvent(event, senderPrivateKey, recipientPublicKey) {
      const rumor = createRumor(event, senderPrivateKey);
      const seal = createSeal(rumor, senderPrivateKey, recipientPublicKey);
      return createWrap(seal, recipientPublicKey);
    }
    function wrapManyEvents(event, senderPrivateKey, recipientsPublicKeys) {
      if (!recipientsPublicKeys || recipientsPublicKeys.length === 0) {
        throw new Error("At least one recipient is required.");
      }
      const senderPublicKey = getPublicKey(senderPrivateKey);
      const rumor = createRumor(event, senderPrivateKey);
      const wrappeds = [createWrap(createSeal(rumor, senderPrivateKey, senderPublicKey), senderPublicKey)];
      recipientsPublicKeys.forEach((recipientPublicKey) => {
        wrappeds.push(createWrap(createSeal(rumor, senderPrivateKey, recipientPublicKey), recipientPublicKey));
      });
      return wrappeds;
    }
    function unwrapEvent(wrap, recipientPrivateKey) {
      if (wrap.kind !== GiftWrap) {
        throw new Error(`unexpected wrap kind ${wrap.kind}, expected ${GiftWrap}`);
      }
      const seal = nip44Decrypt(wrap, recipientPrivateKey);
      if (seal.kind !== Seal) {
        throw new Error(`unexpected seal kind ${seal.kind}, expected ${Seal}`);
      }
      if (!verifyEvent(seal)) {
        throw new Error("seal signature is invalid");
      }
      const rumor = nip44Decrypt(seal, recipientPrivateKey);
      if (rumor.pubkey !== seal.pubkey) {
        throw new Error(`rumor pubkey ${rumor.pubkey} does not match seal pubkey ${seal.pubkey}`);
      }
      return rumor;
    }
    function unwrapManyEvents(wrappedEvents, recipientPrivateKey) {
      let unwrappedEvents = [];
      wrappedEvents.forEach((e) => {
        try {
          unwrappedEvents.push(unwrapEvent(e, recipientPrivateKey));
        } catch (_err) {
        }
      });
      unwrappedEvents.sort((a, b) => a.created_at - b.created_at);
      return unwrappedEvents;
    }
    function createEvent(recipients, message, conversationTitle, replyTo, createdAt) {
      const baseEvent = {
        created_at: createdAt ?? Math.ceil(Date.now() / 1e3),
        kind: PrivateDirectMessage,
        tags: [],
        content: message
      };
      const recipientsArray = Array.isArray(recipients) ? recipients : [recipients];
      recipientsArray.forEach(({ publicKey, relayUrl }) => {
        baseEvent.tags.push(relayUrl ? ["p", publicKey, relayUrl] : ["p", publicKey]);
      });
      if (replyTo) {
        baseEvent.tags.push(["e", replyTo.eventId, replyTo.relayUrl || "", "reply"]);
      }
      if (conversationTitle) {
        baseEvent.tags.push(["subject", conversationTitle]);
      }
      return baseEvent;
    }
    function wrapEvent2(senderPrivateKey, recipient, message, conversationTitle, replyTo, createdAt) {
      const event = createEvent(recipient, message, conversationTitle, replyTo, createdAt);
      return wrapEvent(event, senderPrivateKey, recipient.publicKey);
    }
    function wrapManyEvents2(senderPrivateKey, recipients, message, conversationTitle, replyTo, createdAt) {
      if (!recipients || recipients.length === 0) {
        throw new Error("At least one recipient is required.");
      }
      const senderPublicKey = getPublicKey(senderPrivateKey);
      const rumorCreatedAt = createdAt ?? Math.ceil(Date.now() / 1e3);
      return [{ publicKey: senderPublicKey }, ...recipients].map(
        (recipient) => wrapEvent2(senderPrivateKey, recipient, message, conversationTitle, replyTo, rumorCreatedAt)
      );
    }
    var unwrapEvent2 = unwrapEvent;
    var unwrapManyEvents2 = unwrapManyEvents;
    var nip18_exports = {};
    __export2(nip18_exports, {
      finishRepostEvent: () => finishRepostEvent,
      getRepostedEvent: () => getRepostedEvent,
      getRepostedEventPointer: () => getRepostedEventPointer
    });
    function finishRepostEvent(t, reposted, relayUrl, privateKey) {
      let kind;
      const tags = [...t.tags ?? [], ["e", reposted.id, relayUrl], ["p", reposted.pubkey]];
      if (reposted.kind === ShortTextNote) {
        kind = Repost;
      } else {
        kind = GenericRepost;
        tags.push(["k", String(reposted.kind)]);
      }
      return finalizeEvent(
        {
          kind,
          tags,
          content: t.content === "" || reposted.tags?.find((tag) => tag[0] === "-") ? "" : JSON.stringify(reposted),
          created_at: t.created_at
        },
        privateKey
      );
    }
    function getRepostedEventPointer(event) {
      if (![Repost, GenericRepost].includes(event.kind)) {
        return void 0;
      }
      let lastETag;
      let lastPTag;
      for (let i2 = event.tags.length - 1; i2 >= 0 && (lastETag === void 0 || lastPTag === void 0); i2--) {
        const tag = event.tags[i2];
        if (tag.length >= 2) {
          if (tag[0] === "e" && lastETag === void 0) {
            lastETag = tag;
          } else if (tag[0] === "p" && lastPTag === void 0) {
            lastPTag = tag;
          }
        }
      }
      if (lastETag === void 0) {
        return void 0;
      }
      return {
        id: lastETag[1],
        relays: [lastETag[2], lastPTag?.[2]].filter((x) => typeof x === "string"),
        author: lastPTag?.[1]
      };
    }
    function getRepostedEvent(event, { skipVerification } = {}) {
      const pointer = getRepostedEventPointer(event);
      if (pointer === void 0 || event.content === "") {
        return void 0;
      }
      let repostedEvent;
      try {
        repostedEvent = JSON.parse(event.content);
      } catch (error) {
        return void 0;
      }
      if (repostedEvent.id !== pointer.id) {
        return void 0;
      }
      if (!skipVerification && !verifyEvent(repostedEvent)) {
        return void 0;
      }
      return repostedEvent;
    }
    var nip21_exports = {};
    __export2(nip21_exports, {
      NOSTR_URI_REGEX: () => NOSTR_URI_REGEX,
      parse: () => parse2,
      test: () => test
    });
    var NOSTR_URI_REGEX = new RegExp(`nostr:(${BECH32_REGEX.source})`);
    function test(value) {
      return typeof value === "string" && new RegExp(`^${NOSTR_URI_REGEX.source}$`).test(value);
    }
    function parse2(uri) {
      const match = uri.match(new RegExp(`^${NOSTR_URI_REGEX.source}$`));
      if (!match)
        throw new Error(`Invalid Nostr URI: ${uri}`);
      return {
        uri: match[0],
        value: match[1],
        decoded: decode(match[1])
      };
    }
    var nip22_exports = {};
    __export2(nip22_exports, {
      parse: () => parse3
    });
    function parseKind(kind) {
      if (!kind)
        return void 0;
      return /^\d+$/.test(kind) ? parseInt(kind, 10) : kind;
    }
    function parseAddressPointer(value, relayUrl) {
      const idx = value.indexOf(":");
      const idx2 = value.indexOf(":", idx + 1);
      if (idx === -1 || idx2 === -1)
        return void 0;
      const kind = parseInt(value.slice(0, idx), 10);
      if (Number.isNaN(kind))
        return void 0;
      const pubkey = value.slice(idx + 1, idx2);
      if (!isHex32(pubkey))
        return void 0;
      return {
        kind,
        pubkey,
        identifier: value.slice(idx2 + 1),
        relays: relayUrl ? [relayUrl] : []
      };
    }
    function parsePointer(tag) {
      switch (tag[0]) {
        case "E":
        case "e":
          if (!tag[1] || !isHex32(tag[1]))
            return void 0;
          return {
            id: tag[1],
            relays: tag[2] ? [tag[2]] : [],
            author: tag[3] && isHex32(tag[3]) ? tag[3] : void 0
          };
        case "A":
        case "a":
          if (!tag[1])
            return void 0;
          return parseAddressPointer(tag[1], tag[2]);
        case "I":
        case "i":
          if (!tag[1])
            return void 0;
          return {
            value: tag[1],
            hint: tag[2]
          };
      }
    }
    function parseQuote(tag) {
      if (!tag[1])
        return void 0;
      if (tag[1].includes(":")) {
        return parseAddressPointer(tag[1], tag[2]);
      }
      if (!isHex32(tag[1]))
        return void 0;
      return {
        id: tag[1],
        relays: tag[2] ? [tag[2]] : [],
        author: tag[3] && isHex32(tag[3]) ? tag[3] : void 0
      };
    }
    function choosePointer(candidates) {
      return candidates.findLast((candidate) => candidate.tagName === "A" || candidate.tagName === "a")?.pointer || candidates.findLast((candidate) => candidate.tagName === "I" || candidate.tagName === "i")?.pointer || candidates.findLast((candidate) => candidate.tagName === "E" || candidate.tagName === "e")?.pointer;
    }
    function inheritRelayHints(pointer, profiles) {
      if (!pointer || !("id" in pointer) || !pointer.author)
        return;
      const author = profiles.find((profile) => profile.pubkey === pointer.author);
      if (!author || !author.relays)
        return;
      if (!pointer.relays) {
        pointer.relays = [];
      }
      author.relays.forEach((url) => {
        if (pointer.relays.indexOf(url) === -1)
          pointer.relays.push(url);
      });
      author.relays = pointer.relays;
    }
    function parse3(event) {
      const result = {
        root: void 0,
        rootKind: void 0,
        reply: void 0,
        replyKind: void 0,
        mentions: [],
        quotes: [],
        profiles: []
      };
      const rootCandidates = [];
      const replyCandidates = [];
      for (const tag of event.tags) {
        if ((tag[0] === "E" || tag[0] === "A" || tag[0] === "I") && tag[1]) {
          const pointer = parsePointer(tag);
          if (pointer)
            rootCandidates.push({ tagName: tag[0], pointer });
          continue;
        }
        if ((tag[0] === "e" || tag[0] === "a" || tag[0] === "i") && tag[1]) {
          const pointer = parsePointer(tag);
          if (pointer)
            replyCandidates.push({ tagName: tag[0], pointer });
          continue;
        }
        if (tag[0] === "K") {
          result.rootKind = parseKind(tag[1]);
          continue;
        }
        if (tag[0] === "k") {
          result.replyKind = parseKind(tag[1]);
          continue;
        }
        if (tag[0] === "q") {
          const pointer = parseQuote(tag);
          if (pointer)
            result.quotes.push(pointer);
          continue;
        }
        if ((tag[0] === "P" || tag[0] === "p") && tag[1] && isHex32(tag[1])) {
          result.profiles.push({
            pubkey: tag[1],
            relays: tag[2] ? [tag[2]] : []
          });
        }
      }
      result.root = choosePointer(rootCandidates);
      result.reply = choosePointer(replyCandidates);
      inheritRelayHints(result.root, result.profiles);
      inheritRelayHints(result.reply, result.profiles);
      result.quotes.forEach((pointer) => inheritRelayHints(pointer, result.profiles));
      return result;
    }
    var nip25_exports = {};
    __export2(nip25_exports, {
      finishReactionEvent: () => finishReactionEvent,
      getReactedEventPointer: () => getReactedEventPointer
    });
    function finishReactionEvent(t, reacted, privateKey) {
      const inheritedTags = reacted.tags.filter((tag) => tag.length >= 2 && (tag[0] === "e" || tag[0] === "p"));
      return finalizeEvent(
        {
          ...t,
          kind: Reaction,
          tags: [...t.tags ?? [], ...inheritedTags, ["e", reacted.id], ["p", reacted.pubkey]],
          content: t.content ?? "+"
        },
        privateKey
      );
    }
    function getReactedEventPointer(event) {
      if (event.kind !== Reaction) {
        return void 0;
      }
      let lastETag;
      let lastPTag;
      for (let i2 = event.tags.length - 1; i2 >= 0 && (lastETag === void 0 || lastPTag === void 0); i2--) {
        const tag = event.tags[i2];
        if (tag.length >= 2) {
          if (tag[0] === "e" && lastETag === void 0) {
            lastETag = tag;
          } else if (tag[0] === "p" && lastPTag === void 0) {
            lastPTag = tag;
          }
        }
      }
      if (lastETag === void 0 || lastPTag === void 0) {
        return void 0;
      }
      return {
        id: lastETag[1],
        relays: [lastETag[2], lastPTag[2]].filter((x) => x !== void 0),
        author: lastPTag[1]
      };
    }
    var nip27_exports = {};
    __export2(nip27_exports, {
      parse: () => parse4
    });
    var noCharacter = /\W/m;
    var MAX_HASHTAG_LENGTH = 42;
    function urlEnd(content, from) {
      const ws = content.slice(from).search(/\s/);
      const end = ws === -1 ? content.length : from + ws;
      const trailing = content.slice(from, end).match(/[.,]*[^\w\/]?[.,]*$/);
      return end - trailing[0].length;
    }
    function* parse4(content) {
      let emojis = [];
      if (typeof content !== "string") {
        for (let i2 = 0; i2 < content.tags.length; i2++) {
          const tag = content.tags[i2];
          if (tag[0] === "emoji" && tag.length >= 3) {
            emojis.push({ type: "emoji", shortcode: tag[1], url: tag[2] });
          }
        }
        content = content.content;
      }
      const max = content.length;
      let prevIndex = 0;
      let index = 0;
      mainloop:
        while (index < max) {
          const u = content.indexOf(":", index);
          const h = content.indexOf("#", index);
          if (u === -1 && h === -1) {
            break mainloop;
          }
          if (u === -1 || h >= 0 && h < u) {
            if (h === 0 || content[h - 1].match(noCharacter)) {
              const m = content.slice(h + 1, h + MAX_HASHTAG_LENGTH).match(noCharacter);
              const end = m ? h + 1 + m.index : max;
              yield { type: "text", text: content.slice(prevIndex, h), start: prevIndex, end: h };
              yield { type: "hashtag", value: content.slice(h + 1, end), start: h, end };
              index = end;
              prevIndex = index;
              continue mainloop;
            }
            index = h + 1;
            continue mainloop;
          }
          if (content.slice(u - 5, u) === "nostr") {
            const m = content.slice(u + 60).match(noCharacter);
            const end = m ? u + 60 + m.index : max;
            try {
              let pointer;
              let { data, type } = decode(content.slice(u + 1, end));
              switch (type) {
                case "npub":
                  pointer = { pubkey: data };
                  break;
                case "note":
                  pointer = { id: data };
                  break;
                case "nsec":
                  index = end + 1;
                  continue;
                default:
                  pointer = data;
              }
              if (prevIndex !== u - 5) {
                yield { type: "text", text: content.slice(prevIndex, u - 5), start: prevIndex, end: u - 5 };
              }
              yield { type: "reference", pointer, start: u - 5, end };
              index = end;
              prevIndex = index;
              continue mainloop;
            } catch (_err) {
              index = u + 1;
              continue mainloop;
            }
          } else if (content.slice(u - 5, u) === "https" || content.slice(u - 4, u) === "http") {
            const end = urlEnd(content, u + 4);
            const prefixLen = content[u - 1] === "s" ? 5 : 4;
            try {
              let url = new URL(content.slice(u - prefixLen, end));
              if (url.hostname.indexOf(".") === -1) {
                throw new Error("invalid url");
              }
              if (prevIndex !== u - prefixLen) {
                yield {
                  type: "text",
                  text: content.slice(prevIndex, u - prefixLen),
                  start: prevIndex,
                  end: u - prefixLen
                };
              }
              if (/\.(png|jpe?g|gif|webp|heic|svg)$/i.test(url.pathname)) {
                yield { type: "image", url: url.toString(), start: u - prefixLen, end };
                index = end;
                prevIndex = index;
                continue mainloop;
              }
              if (/\.(mp4|avi|webm|mkv|mov)$/i.test(url.pathname)) {
                yield { type: "video", url: url.toString(), start: u - prefixLen, end };
                index = end;
                prevIndex = index;
                continue mainloop;
              }
              if (/\.(mp3|aac|ogg|opus|wav|flac)$/i.test(url.pathname)) {
                yield { type: "audio", url: url.toString(), start: u - prefixLen, end };
                index = end;
                prevIndex = index;
                continue mainloop;
              }
              yield { type: "url", url: url.toString(), start: u - prefixLen, end };
              index = end;
              prevIndex = index;
              continue mainloop;
            } catch (_err) {
              index = end + 1;
              continue mainloop;
            }
          } else if (content.slice(u - 3, u) === "wss" || content.slice(u - 2, u) === "ws") {
            const end = urlEnd(content, u + 4);
            const prefixLen = content[u - 1] === "s" ? 3 : 2;
            try {
              let url = new URL(content.slice(u - prefixLen, end));
              if (url.hostname.indexOf(".") === -1) {
                throw new Error("invalid ws url");
              }
              if (prevIndex !== u - prefixLen) {
                yield {
                  type: "text",
                  text: content.slice(prevIndex, u - prefixLen),
                  start: prevIndex,
                  end: u - prefixLen
                };
              }
              yield { type: "relay", url: url.toString(), start: u - prefixLen, end };
              index = end;
              prevIndex = index;
              continue mainloop;
            } catch (_err) {
              index = end + 1;
              continue mainloop;
            }
          } else {
            for (let e = 0; e < emojis.length; e++) {
              const emoji = emojis[e];
              if (content[u + emoji.shortcode.length + 1] === ":" && content.slice(u + 1, u + emoji.shortcode.length + 1) === emoji.shortcode) {
                if (prevIndex !== u) {
                  yield { type: "text", text: content.slice(prevIndex, u), start: prevIndex, end: u };
                }
                yield { ...emoji, start: u, end: u + emoji.shortcode.length + 2 };
                index = u + emoji.shortcode.length + 2;
                prevIndex = index;
                continue mainloop;
              }
            }
            index = u + 1;
            continue mainloop;
          }
        }
      if (prevIndex !== max) {
        yield { type: "text", text: content.slice(prevIndex), start: prevIndex, end: max };
      }
    }
    var nip28_exports = {};
    __export2(nip28_exports, {
      channelCreateEvent: () => channelCreateEvent,
      channelHideMessageEvent: () => channelHideMessageEvent,
      channelMessageEvent: () => channelMessageEvent,
      channelMetadataEvent: () => channelMetadataEvent,
      channelMuteUserEvent: () => channelMuteUserEvent
    });
    var channelCreateEvent = (t, privateKey) => {
      let content;
      if (typeof t.content === "object") {
        content = JSON.stringify(t.content);
      } else if (typeof t.content === "string") {
        content = t.content;
      } else {
        return void 0;
      }
      return finalizeEvent(
        {
          kind: ChannelCreation,
          tags: [...t.tags ?? []],
          content,
          created_at: t.created_at
        },
        privateKey
      );
    };
    var channelMetadataEvent = (t, privateKey) => {
      let content;
      if (typeof t.content === "object") {
        content = JSON.stringify(t.content);
      } else if (typeof t.content === "string") {
        content = t.content;
      } else {
        return void 0;
      }
      return finalizeEvent(
        {
          kind: ChannelMetadata,
          tags: [["e", t.channel_create_event_id], ...t.tags ?? []],
          content,
          created_at: t.created_at
        },
        privateKey
      );
    };
    var channelMessageEvent = (t, privateKey) => {
      const tags = [["e", t.channel_create_event_id, t.relay_url, "root"]];
      if (t.reply_to_channel_message_event_id) {
        tags.push(["e", t.reply_to_channel_message_event_id, t.relay_url, "reply"]);
      }
      return finalizeEvent(
        {
          kind: ChannelMessage,
          tags: [...tags, ...t.tags ?? []],
          content: t.content,
          created_at: t.created_at
        },
        privateKey
      );
    };
    var channelHideMessageEvent = (t, privateKey) => {
      let content;
      if (typeof t.content === "object") {
        content = JSON.stringify(t.content);
      } else if (typeof t.content === "string") {
        content = t.content;
      } else {
        return void 0;
      }
      return finalizeEvent(
        {
          kind: ChannelHideMessage,
          tags: [["e", t.channel_message_event_id], ...t.tags ?? []],
          content,
          created_at: t.created_at
        },
        privateKey
      );
    };
    var channelMuteUserEvent = (t, privateKey) => {
      let content;
      if (typeof t.content === "object") {
        content = JSON.stringify(t.content);
      } else if (typeof t.content === "string") {
        content = t.content;
      } else {
        return void 0;
      }
      return finalizeEvent(
        {
          kind: ChannelMuteUser,
          tags: [["p", t.pubkey_to_mute], ...t.tags ?? []],
          content,
          created_at: t.created_at
        },
        privateKey
      );
    };
    var nip30_exports = {};
    __export2(nip30_exports, {
      EMOJI_SHORTCODE_REGEX: () => EMOJI_SHORTCODE_REGEX,
      matchAll: () => matchAll,
      regex: () => regex,
      replaceAll: () => replaceAll
    });
    var EMOJI_SHORTCODE_REGEX = /:(\w+):/;
    var regex = () => new RegExp(`\\B${EMOJI_SHORTCODE_REGEX.source}\\B`, "g");
    function* matchAll(content) {
      const matches = content.matchAll(regex());
      for (const match of matches) {
        try {
          const [shortcode, name] = match;
          yield {
            shortcode,
            name,
            start: match.index,
            end: match.index + shortcode.length
          };
        } catch (_e) {
        }
      }
    }
    function replaceAll(content, replacer) {
      return content.replaceAll(regex(), (shortcode, name) => {
        return replacer({
          shortcode,
          name
        });
      });
    }
    var nip39_exports = {};
    __export2(nip39_exports, {
      useFetchImplementation: () => useFetchImplementation3,
      validateGithub: () => validateGithub
    });
    var _fetch3;
    try {
      _fetch3 = fetch;
    } catch {
    }
    function useFetchImplementation3(fetchImplementation) {
      _fetch3 = fetchImplementation;
    }
    async function validateGithub(pubkey, username, proof) {
      try {
        let res = await (await _fetch3(`https://gist.github.com/${username}/${proof}/raw`)).text();
        return res === `Verifying that I control the following Nostr public key: ${pubkey}`;
      } catch (_) {
        return false;
      }
    }
    var nip47_exports = {};
    __export2(nip47_exports, {
      makeNwcRequestEvent: () => makeNwcRequestEvent,
      parseConnectionString: () => parseConnectionString
    });
    function parseConnectionString(connectionString) {
      const { host, pathname, searchParams } = new URL(connectionString);
      const pubkey = pathname || host;
      const relays = searchParams.getAll("relay");
      const secret = searchParams.get("secret");
      if (!pubkey || relays.length === 0 || !secret) {
        throw new Error("invalid connection string");
      }
      return { pubkey, relay: relays[0], relays, secret };
    }
    async function makeNwcRequestEvent(pubkey, secretKey, invoice) {
      const content = {
        method: "pay_invoice",
        params: {
          invoice
        }
      };
      const encryptedContent = encrypt2(secretKey, pubkey, JSON.stringify(content));
      const eventTemplate = {
        kind: NWCWalletRequest,
        created_at: Math.round(Date.now() / 1e3),
        content: encryptedContent,
        tags: [["p", pubkey]]
      };
      return finalizeEvent(eventTemplate, secretKey);
    }
    var nip54_exports = {};
    __export2(nip54_exports, {
      normalizeIdentifier: () => normalizeIdentifier
    });
    function normalizeIdentifier(name) {
      name = name.trim().toLowerCase();
      name = name.normalize("NFKC");
      return Array.from(name).map((char) => {
        if (new RegExp("\\p{Letter}", "u").test(char) || new RegExp("\\p{Number}", "u").test(char)) {
          return char;
        }
        return "-";
      }).join("");
    }
    var nip57_exports = {};
    __export2(nip57_exports, {
      getSatoshisAmountFromBolt11: () => getSatoshisAmountFromBolt11,
      getZapEndpoint: () => getZapEndpoint,
      makeZapReceipt: () => makeZapReceipt,
      makeZapRequest: () => makeZapRequest,
      useFetchImplementation: () => useFetchImplementation4,
      validateZapRequest: () => validateZapRequest
    });
    var import_base4 = (init_base(), __toCommonJS(base_exports));
    var _fetch4;
    try {
      _fetch4 = fetch;
    } catch {
    }
    function useFetchImplementation4(fetchImplementation) {
      _fetch4 = fetchImplementation;
    }
    async function getZapEndpoint(metadata) {
      try {
        let lnurl = "";
        let { lud06, lud16 } = JSON.parse(metadata.content);
        if (lud16) {
          let [name, domain] = lud16.split("@");
          lnurl = new URL(`/.well-known/lnurlp/${name}`, `https://${domain}`).toString();
        } else if (lud06) {
          let { words } = import_base4.bech32.decode(lud06, 1e3);
          let data = import_base4.bech32.fromWords(words);
          lnurl = utf8Decoder.decode(data);
        } else {
          return null;
        }
        let res = await _fetch4(lnurl);
        let body = await res.json();
        if (body.allowsNostr && body.nostrPubkey) {
          return body.callback;
        }
      } catch (err) {
      }
      return null;
    }
    function makeZapRequest(params) {
      let zr = {
        kind: 9734,
        created_at: Math.round(Date.now() / 1e3),
        content: params.comment || "",
        tags: [
          ["p", "pubkey" in params ? params.pubkey : params.event.pubkey],
          ["amount", params.amount.toString()],
          ["relays", ...params.relays]
        ]
      };
      if ("event" in params) {
        zr.tags.push(["e", params.event.id]);
        if (isReplaceableKind(params.event.kind)) {
          const a = ["a", `${params.event.kind}:${params.event.pubkey}:`];
          zr.tags.push(a);
        } else if (isAddressableKind(params.event.kind)) {
          let d = params.event.tags.find(([t, v]) => t === "d" && v);
          if (!d)
            throw new Error("d tag not found or is empty");
          const a = ["a", `${params.event.kind}:${params.event.pubkey}:${d[1]}`];
          zr.tags.push(a);
        }
        zr.tags.push(["k", params.event.kind.toString()]);
      }
      return zr;
    }
    function validateZapRequest(zapRequestString) {
      let zapRequest;
      try {
        zapRequest = JSON.parse(zapRequestString);
      } catch (err) {
        return "Invalid zap request JSON.";
      }
      if (!validateEvent(zapRequest))
        return "Zap request is not a valid Nostr event.";
      if (!verifyEvent(zapRequest))
        return "Invalid signature on zap request.";
      let p = zapRequest.tags.find(([t, v]) => t === "p" && v);
      if (!p)
        return "Zap request doesn't have a 'p' tag.";
      if (!isHex32(p[1]))
        return "Zap request 'p' tag is not valid hex.";
      if (zapRequest.tags.filter(([t]) => t === "p").length > 1)
        return "Zap request has more than one 'p' tag.";
      let e = zapRequest.tags.find(([t, v]) => t === "e" && v);
      if (e && !isHex32(e[1]))
        return "Zap request 'e' tag is not valid hex.";
      if (zapRequest.tags.filter(([t]) => t === "e").length > 1)
        return "Zap request has more than one 'e' tag.";
      let relays = zapRequest.tags.find(([t, v]) => t === "relays" && v);
      if (!relays)
        return "Zap request doesn't have a 'relays' tag.";
      return null;
    }
    function makeZapReceipt({
      zapRequest,
      preimage,
      bolt11,
      paidAt
    }) {
      let zr = JSON.parse(zapRequest);
      let tagsFromZapRequest = zr.tags.filter(([t]) => t === "e" || t === "p" || t === "a");
      let zap = {
        kind: 9735,
        created_at: Math.round(paidAt.getTime() / 1e3),
        content: "",
        tags: [...tagsFromZapRequest, ["P", zr.pubkey], ["bolt11", bolt11], ["description", zapRequest]]
      };
      if (preimage) {
        zap.tags.push(["preimage", preimage]);
      }
      return zap;
    }
    function getSatoshisAmountFromBolt11(bolt11) {
      if (bolt11.length < 50) {
        return 0;
      }
      bolt11 = bolt11.substring(0, 50);
      const idx = bolt11.lastIndexOf("1");
      if (idx === -1) {
        return 0;
      }
      const hrp = bolt11.substring(0, idx);
      if (!hrp.startsWith("lnbc")) {
        return 0;
      }
      const amount = hrp.substring(4);
      if (amount.length < 1) {
        return 0;
      }
      const char = amount[amount.length - 1];
      const digit = char.charCodeAt(0) - "0".charCodeAt(0);
      const isDigit = digit >= 0 && digit <= 9;
      let cutPoint = amount.length - 1;
      if (isDigit) {
        cutPoint++;
      }
      if (cutPoint < 1) {
        return 0;
      }
      const num2 = parseInt(amount.substring(0, cutPoint));
      switch (char) {
        case "m":
          return num2 * 1e5;
        case "u":
          return num2 * 100;
        case "n":
          return num2 / 10;
        case "p":
          return num2 / 1e4;
        default:
          return num2 * 1e8;
      }
    }
    var nip77_exports = {};
    __export2(nip77_exports, {
      Negentropy: () => Negentropy,
      NegentropyStorageVector: () => NegentropyStorageVector,
      NegentropySync: () => NegentropySync
    });
    var import_utils20 = (init_utils(), __toCommonJS(utils_exports));
    var import_sha25 = (init_sha2(), __toCommonJS(sha2_exports));
    var PROTOCOL_VERSION = 97;
    var ID_SIZE = 32;
    var FINGERPRINT_SIZE = 16;
    var Mode = {
      Skip: 0,
      Fingerprint: 1,
      IdList: 2
    };
    var WrappedBuffer = class {
      _raw;
      length;
      constructor(buffer) {
        if (typeof buffer === "number") {
          this._raw = new Uint8Array(buffer);
          this.length = 0;
        } else if (buffer instanceof Uint8Array) {
          this._raw = new Uint8Array(buffer);
          this.length = buffer.length;
        } else {
          this._raw = new Uint8Array(512);
          this.length = 0;
        }
      }
      unwrap() {
        return this._raw.subarray(0, this.length);
      }
      get capacity() {
        return this._raw.byteLength;
      }
      extend(buf) {
        if (buf instanceof WrappedBuffer)
          buf = buf.unwrap();
        if (typeof buf.length !== "number")
          throw Error("bad length");
        const targetSize = buf.length + this.length;
        if (this.capacity < targetSize) {
          const oldRaw = this._raw;
          const newCapacity = Math.max(this.capacity * 2, targetSize);
          this._raw = new Uint8Array(newCapacity);
          this._raw.set(oldRaw);
        }
        this._raw.set(buf, this.length);
        this.length += buf.length;
      }
      shift() {
        const first = this._raw[0];
        this._raw = this._raw.subarray(1);
        this.length--;
        return first;
      }
      shiftN(n = 1) {
        const firstSubarray = this._raw.subarray(0, n);
        this._raw = this._raw.subarray(n);
        this.length -= n;
        return firstSubarray;
      }
    };
    function decodeVarInt(buf) {
      let res = 0;
      while (1) {
        if (buf.length === 0)
          throw Error("parse ends prematurely");
        let byte = buf.shift();
        res = res << 7 | byte & 127;
        if ((byte & 128) === 0)
          break;
      }
      return res;
    }
    function encodeVarInt(n) {
      if (n === 0)
        return new WrappedBuffer(new Uint8Array([0]));
      let o = [];
      while (n !== 0) {
        o.push(n & 127);
        n >>>= 7;
      }
      o.reverse();
      for (let i2 = 0; i2 < o.length - 1; i2++)
        o[i2] |= 128;
      return new WrappedBuffer(new Uint8Array(o));
    }
    function getByte(buf) {
      return getBytes(buf, 1)[0];
    }
    function getBytes(buf, n) {
      if (buf.length < n)
        throw Error("parse ends prematurely");
      return buf.shiftN(n);
    }
    var Accumulator = class {
      buf;
      constructor() {
        this.setToZero();
      }
      setToZero() {
        this.buf = new Uint8Array(ID_SIZE);
      }
      add(otherBuf) {
        let currCarry = 0, nextCarry = 0;
        let p = new DataView(this.buf.buffer);
        let po = new DataView(otherBuf.buffer);
        for (let i2 = 0; i2 < 8; i2++) {
          let offset = i2 * 4;
          let orig = p.getUint32(offset, true);
          let otherV = po.getUint32(offset, true);
          let next = orig;
          next += currCarry;
          next += otherV;
          if (next > 4294967295)
            nextCarry = 1;
          p.setUint32(offset, next & 4294967295, true);
          currCarry = nextCarry;
          nextCarry = 0;
        }
      }
      negate() {
        let p = new DataView(this.buf.buffer);
        for (let i2 = 0; i2 < 8; i2++) {
          let offset = i2 * 4;
          p.setUint32(offset, ~p.getUint32(offset, true));
        }
        let one = new Uint8Array(ID_SIZE);
        one[0] = 1;
        this.add(one);
      }
      getFingerprint(n) {
        let input = new WrappedBuffer();
        input.extend(this.buf);
        input.extend(encodeVarInt(n));
        let hash = (0, import_sha25.sha256)(input.unwrap());
        return hash.subarray(0, FINGERPRINT_SIZE);
      }
    };
    var NegentropyStorageVector = class {
      items;
      sealed;
      constructor() {
        this.items = [];
        this.sealed = false;
      }
      insert(timestamp, id) {
        if (this.sealed)
          throw Error("already sealed");
        const idb = (0, import_utils20.hexToBytes)(id);
        if (idb.byteLength !== ID_SIZE)
          throw Error("bad id size for added item");
        this.items.push({ timestamp, id: idb });
      }
      seal() {
        if (this.sealed)
          throw Error("already sealed");
        this.sealed = true;
        this.items.sort(itemCompare);
        for (let i2 = 1; i2 < this.items.length; i2++) {
          if (itemCompare(this.items[i2 - 1], this.items[i2]) === 0)
            throw Error("duplicate item inserted");
        }
      }
      unseal() {
        this.sealed = false;
      }
      size() {
        this._checkSealed();
        return this.items.length;
      }
      getItem(i2) {
        this._checkSealed();
        if (i2 >= this.items.length)
          throw Error("out of range");
        return this.items[i2];
      }
      iterate(begin, end, cb) {
        this._checkSealed();
        this._checkBounds(begin, end);
        for (let i2 = begin; i2 < end; ++i2) {
          if (!cb(this.items[i2], i2))
            break;
        }
      }
      findLowerBound(begin, end, bound) {
        this._checkSealed();
        this._checkBounds(begin, end);
        return this._binarySearch(this.items, begin, end, (a) => itemCompare(a, bound) < 0);
      }
      fingerprint(begin, end) {
        let out = new Accumulator();
        out.setToZero();
        this.iterate(begin, end, (item) => {
          out.add(item.id);
          return true;
        });
        return out.getFingerprint(end - begin);
      }
      _checkSealed() {
        if (!this.sealed)
          throw Error("not sealed");
      }
      _checkBounds(begin, end) {
        if (begin > end || end > this.items.length)
          throw Error("bad range");
      }
      _binarySearch(arr, first, last, cmp) {
        let count = last - first;
        while (count > 0) {
          let it = first;
          let step = Math.floor(count / 2);
          it += step;
          if (cmp(arr[it])) {
            first = ++it;
            count -= step + 1;
          } else {
            count = step;
          }
        }
        return first;
      }
    };
    var Negentropy = class {
      storage;
      frameSizeLimit;
      lastTimestampIn;
      lastTimestampOut;
      constructor(storage, frameSizeLimit = 6e4) {
        if (frameSizeLimit < 4096)
          throw Error("frameSizeLimit too small");
        this.storage = storage;
        this.frameSizeLimit = frameSizeLimit;
        this.lastTimestampIn = 0;
        this.lastTimestampOut = 0;
      }
      _bound(timestamp, id) {
        return { timestamp, id: id || new Uint8Array(0) };
      }
      initiate() {
        let output = new WrappedBuffer();
        output.extend(new Uint8Array([PROTOCOL_VERSION]));
        this.splitRange(0, this.storage.size(), this._bound(Number.MAX_VALUE), output);
        return (0, import_utils20.bytesToHex)(output.unwrap());
      }
      reconcile(queryMsg, onhave, onneed) {
        const query = new WrappedBuffer((0, import_utils20.hexToBytes)(queryMsg));
        this.lastTimestampIn = this.lastTimestampOut = 0;
        let fullOutput = new WrappedBuffer();
        fullOutput.extend(new Uint8Array([PROTOCOL_VERSION]));
        let protocolVersion = getByte(query);
        if (protocolVersion < 96 || protocolVersion > 111)
          throw Error("invalid negentropy protocol version byte");
        if (protocolVersion !== PROTOCOL_VERSION) {
          throw Error("unsupported negentropy protocol version requested: " + (protocolVersion - 96));
        }
        let storageSize = this.storage.size();
        let prevBound = this._bound(0);
        let prevIndex = 0;
        let skip = false;
        while (query.length !== 0) {
          let o = new WrappedBuffer();
          let doSkip = () => {
            if (skip) {
              skip = false;
              o.extend(this.encodeBound(prevBound));
              o.extend(encodeVarInt(Mode.Skip));
            }
          };
          let currBound = this.decodeBound(query);
          let mode = decodeVarInt(query);
          let lower = prevIndex;
          let upper = this.storage.findLowerBound(prevIndex, storageSize, currBound);
          if (mode === Mode.Skip) {
            skip = true;
          } else if (mode === Mode.Fingerprint) {
            let theirFingerprint = getBytes(query, FINGERPRINT_SIZE);
            let ourFingerprint = this.storage.fingerprint(lower, upper);
            if (compareUint8Array(theirFingerprint, ourFingerprint) !== 0) {
              doSkip();
              this.splitRange(lower, upper, currBound, o);
            } else {
              skip = true;
            }
          } else if (mode === Mode.IdList) {
            let numIds = decodeVarInt(query);
            let theirElems = {};
            for (let i2 = 0; i2 < numIds; i2++) {
              let e = getBytes(query, ID_SIZE);
              theirElems[(0, import_utils20.bytesToHex)(e)] = e;
            }
            skip = true;
            this.storage.iterate(lower, upper, (item) => {
              let k = item.id;
              const id = (0, import_utils20.bytesToHex)(k);
              if (!theirElems[id]) {
                onhave?.(id);
              } else {
                delete theirElems[(0, import_utils20.bytesToHex)(k)];
              }
              return true;
            });
            if (onneed) {
              for (let v of Object.values(theirElems)) {
                onneed((0, import_utils20.bytesToHex)(v));
              }
            }
          } else {
            throw Error("unexpected mode");
          }
          if (this.exceededFrameSizeLimit(fullOutput.length + o.length)) {
            let remainingFingerprint = this.storage.fingerprint(upper, storageSize);
            fullOutput.extend(this.encodeBound(this._bound(Number.MAX_VALUE)));
            fullOutput.extend(encodeVarInt(Mode.Fingerprint));
            fullOutput.extend(remainingFingerprint);
            break;
          } else {
            fullOutput.extend(o);
          }
          prevIndex = upper;
          prevBound = currBound;
        }
        return fullOutput.length === 1 ? null : (0, import_utils20.bytesToHex)(fullOutput.unwrap());
      }
      splitRange(lower, upper, upperBound, o) {
        let numElems = upper - lower;
        let buckets = 16;
        if (numElems < buckets * 2) {
          o.extend(this.encodeBound(upperBound));
          o.extend(encodeVarInt(Mode.IdList));
          o.extend(encodeVarInt(numElems));
          this.storage.iterate(lower, upper, (item) => {
            o.extend(item.id);
            return true;
          });
        } else {
          let itemsPerBucket = Math.floor(numElems / buckets);
          let bucketsWithExtra = numElems % buckets;
          let curr = lower;
          for (let i2 = 0; i2 < buckets; i2++) {
            let bucketSize = itemsPerBucket + (i2 < bucketsWithExtra ? 1 : 0);
            let ourFingerprint = this.storage.fingerprint(curr, curr + bucketSize);
            curr += bucketSize;
            let nextBound;
            if (curr === upper) {
              nextBound = upperBound;
            } else {
              let prevItem;
              let currItem;
              this.storage.iterate(curr - 1, curr + 1, (item, index) => {
                if (index === curr - 1)
                  prevItem = item;
                else
                  currItem = item;
                return true;
              });
              nextBound = this.getMinimalBound(prevItem, currItem);
            }
            o.extend(this.encodeBound(nextBound));
            o.extend(encodeVarInt(Mode.Fingerprint));
            o.extend(ourFingerprint);
          }
        }
      }
      exceededFrameSizeLimit(n) {
        return n > this.frameSizeLimit - 200;
      }
      decodeTimestampIn(encoded) {
        let timestamp = decodeVarInt(encoded);
        timestamp = timestamp === 0 ? Number.MAX_VALUE : timestamp - 1;
        if (this.lastTimestampIn === Number.MAX_VALUE || timestamp === Number.MAX_VALUE) {
          this.lastTimestampIn = Number.MAX_VALUE;
          return Number.MAX_VALUE;
        }
        timestamp += this.lastTimestampIn;
        this.lastTimestampIn = timestamp;
        return timestamp;
      }
      decodeBound(encoded) {
        let timestamp = this.decodeTimestampIn(encoded);
        let len = decodeVarInt(encoded);
        if (len > ID_SIZE)
          throw Error("bound key too long");
        let id = getBytes(encoded, len);
        return { timestamp, id };
      }
      encodeTimestampOut(timestamp) {
        if (timestamp === Number.MAX_VALUE) {
          this.lastTimestampOut = Number.MAX_VALUE;
          return encodeVarInt(0);
        }
        let temp = timestamp;
        timestamp -= this.lastTimestampOut;
        this.lastTimestampOut = temp;
        return encodeVarInt(timestamp + 1);
      }
      encodeBound(key) {
        let output = new WrappedBuffer();
        output.extend(this.encodeTimestampOut(key.timestamp));
        output.extend(encodeVarInt(key.id.length));
        output.extend(key.id);
        return output;
      }
      getMinimalBound(prev, curr) {
        if (curr.timestamp !== prev.timestamp) {
          return this._bound(curr.timestamp);
        } else {
          let sharedPrefixBytes = 0;
          let currKey = curr.id;
          let prevKey = prev.id;
          for (let i2 = 0; i2 < ID_SIZE; i2++) {
            if (currKey[i2] !== prevKey[i2])
              break;
            sharedPrefixBytes++;
          }
          return this._bound(curr.timestamp, curr.id.subarray(0, sharedPrefixBytes + 1));
        }
      }
    };
    function compareUint8Array(a, b) {
      for (let i2 = 0; i2 < a.byteLength; i2++) {
        if (a[i2] < b[i2])
          return -1;
        if (a[i2] > b[i2])
          return 1;
      }
      if (a.byteLength > b.byteLength)
        return 1;
      if (a.byteLength < b.byteLength)
        return -1;
      return 0;
    }
    function itemCompare(a, b) {
      if (a.timestamp === b.timestamp) {
        return compareUint8Array(a.id, b.id);
      }
      return a.timestamp - b.timestamp;
    }
    var NegentropySync = class {
      relay;
      storage;
      neg;
      filter;
      subscription;
      onhave;
      onneed;
      constructor(relay, storage, filter, params = {}) {
        this.relay = relay;
        this.storage = storage;
        this.neg = new Negentropy(storage);
        this.onhave = params.onhave;
        this.onneed = params.onneed;
        this.filter = filter;
        this.subscription = this.relay.prepareSubscription([{}], { label: params.label || "negentropy" });
        this.subscription.oncustom = (data) => {
          switch (data[0]) {
            case "NEG-MSG": {
              if (data.length < 3) {
                console.warn(`got invalid NEG-MSG from ${this.relay.url}: ${data}`);
              }
              try {
                const response = this.neg.reconcile(data[2], this.onhave, this.onneed);
                if (response) {
                  this.relay.send(`["NEG-MSG", "${this.subscription.id}", "${response}"]`);
                } else {
                  this.close();
                  params.onclose?.();
                }
              } catch (error) {
                console.error("negentropy reconcile error:", error);
                params?.onclose?.(`reconcile error: ${error}`);
              }
              break;
            }
            case "NEG-CLOSE": {
              const reason = data[2];
              console.warn("negentropy error:", reason);
              params.onclose?.(reason);
              break;
            }
            case "NEG-ERR": {
              params.onclose?.(data[2]);
            }
          }
        };
      }
      async start() {
        const initMsg = this.neg.initiate();
        this.relay.send(`["NEG-OPEN","${this.subscription.id}",${JSON.stringify(this.filter)},"${initMsg}"]`);
      }
      close() {
        this.relay.send(`["NEG-CLOSE","${this.subscription.id}"]`);
        this.subscription.close();
      }
    };
    var nip98_exports = {};
    __export2(nip98_exports, {
      getToken: () => getToken,
      hashPayload: () => hashPayload,
      unpackEventFromToken: () => unpackEventFromToken,
      validateEvent: () => validateEvent2,
      validateEventKind: () => validateEventKind,
      validateEventMethodTag: () => validateEventMethodTag,
      validateEventPayloadTag: () => validateEventPayloadTag,
      validateEventTimestamp: () => validateEventTimestamp,
      validateEventUrlTag: () => validateEventUrlTag,
      validateToken: () => validateToken
    });
    var import_sha26 = (init_sha2(), __toCommonJS(sha2_exports));
    var import_utils21 = (init_utils(), __toCommonJS(utils_exports));
    var import_base5 = (init_base(), __toCommonJS(base_exports));
    var _authorizationScheme = "Nostr ";
    async function getToken(loginUrl, httpMethod, sign, includeAuthorizationScheme = false, payload) {
      const event = {
        kind: HTTPAuth,
        tags: [
          ["u", loginUrl],
          ["method", httpMethod]
        ],
        created_at: Math.round((/* @__PURE__ */ new Date()).getTime() / 1e3),
        content: ""
      };
      if (payload) {
        event.tags.push(["payload", hashPayload(payload)]);
      }
      const signedEvent = await sign(event);
      const authorizationScheme = includeAuthorizationScheme ? _authorizationScheme : "";
      return authorizationScheme + import_base5.base64.encode(utf8Encoder.encode(JSON.stringify(signedEvent)));
    }
    async function validateToken(token, url, method) {
      const event = await unpackEventFromToken(token).catch((error) => {
        throw error;
      });
      const valid = await validateEvent2(event, url, method).catch((error) => {
        throw error;
      });
      return valid;
    }
    async function unpackEventFromToken(token) {
      if (!token) {
        throw new Error("Missing token");
      }
      token = token.replace(_authorizationScheme, "");
      const eventB64 = utf8Decoder.decode(import_base5.base64.decode(token));
      if (!eventB64 || eventB64.length === 0 || !eventB64.startsWith("{")) {
        throw new Error("Invalid token");
      }
      const event = JSON.parse(eventB64);
      return event;
    }
    function validateEventTimestamp(event) {
      if (!event.created_at) {
        return false;
      }
      return Math.abs(Math.round((/* @__PURE__ */ new Date()).getTime() / 1e3) - event.created_at) < 60;
    }
    function validateEventKind(event) {
      return event.kind === HTTPAuth;
    }
    function validateEventUrlTag(event, url) {
      const urlTag = event.tags.find((t) => t[0] === "u");
      if (!urlTag) {
        return false;
      }
      return urlTag.length > 0 && urlTag[1] === url;
    }
    function validateEventMethodTag(event, method) {
      const methodTag = event.tags.find((t) => t[0] === "method");
      if (!methodTag) {
        return false;
      }
      return methodTag.length > 0 && methodTag[1].toLowerCase() === method.toLowerCase();
    }
    function hashPayload(payload) {
      const hash = (0, import_sha26.sha256)(utf8Encoder.encode(JSON.stringify(payload)));
      return (0, import_utils21.bytesToHex)(hash);
    }
    function validateEventPayloadTag(event, payload) {
      const payloadTag = event.tags.find((t) => t[0] === "payload");
      if (!payloadTag) {
        return false;
      }
      const payloadHash = hashPayload(payload);
      return payloadTag.length > 0 && payloadTag[1] === payloadHash;
    }
    async function validateEvent2(event, url, method, body) {
      if (!verifyEvent(event)) {
        throw new Error("Invalid nostr event, signature invalid");
      }
      if (!validateEventKind(event)) {
        throw new Error("Invalid nostr event, kind invalid");
      }
      if (!validateEventTimestamp(event)) {
        throw new Error("Invalid nostr event, created_at timestamp invalid");
      }
      if (!validateEventUrlTag(event, url)) {
        throw new Error("Invalid nostr event, url tag invalid");
      }
      if (!validateEventMethodTag(event, method)) {
        throw new Error("Invalid nostr event, method tag invalid");
      }
      if (Boolean(body) && typeof body === "object" && Object.keys(body).length > 0) {
        if (!validateEventPayloadTag(event, body)) {
          throw new Error("Invalid nostr event, payload tag does not match request body hash");
        }
      }
      return true;
    }
  }
});

// tools/mail-vendor-entry.js
var nt = require_cjs();
var { schnorr: schnorr2 } = (init_secp256k1(), __toCommonJS(secp256k1_exports));
module.exports = {
  nip44: nt.nip44,
  nip59: nt.nip59,
  finalizeEvent: nt.finalizeEvent,
  verifyEvent: nt.verifyEvent,
  getPublicKey: nt.getPublicKey,
  getEventHash: nt.getEventHash,
  generateSecretKey: nt.generateSecretKey,
  schnorr: schnorr2
};
