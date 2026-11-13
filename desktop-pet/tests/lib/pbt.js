/* ============================================================
 * 零依赖属性测试小工具（deterministic property-based testing）
 * ------------------------------------------------------------
 * 为什么不用 fast-check：项目没有这个依赖，也不想为了测试引入
 * 一个会随版本漂移的包。这里只需要三件事：
 *   1) 固定种子 → 失败可重放（seed 打印在错误里）
 *   2) 生成器组合 → 数字/字符串/数组/JSON 任意嵌套
 *   3) 失败后做一点收缩 → 报错里的反例尽量小
 *
 * 用法：
 *   const { forAll, gen } = require('./lib/pbt');
 *   forAll({
 *     name: 'normalize 幂等',
 *     gens: [gen.strokes()],
 *     prop: (list) => assert.deepEqual(C.normalize(C.normalize(list)), C.normalize(list))
 *   });
 *
 * 说明：每个用例的种子是 `seed * 7919 + i * 104729`，同一份代码
 * 永远跑同一组输入；换 SEED 环境变量可以扩大探索面。
 * ============================================================ */
'use strict';

const BASE_SEED = Number(process.env.PBT_SEED || 20261114);

function rng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------- 生成器 ---------------- */

const NASTY = [
  '', ' ', '\n', '\t', '\u0000', '\u007f',
  '<script>alert(1)</script>', '<img src=x onerror=alert(1)>',
  '"', "'", '`', '\\', '/', '../', '..\\', '%2e%2e%2f',
  '__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty',
  '🤡', '👨‍👩‍👧‍👦', '🇨🇳', 'e\u0301', '\u202eRTL', '\u200b',
  'A'.repeat(300), '测试'.repeat(80)
];

function int(lo, hi) {
  const a = Number.isFinite(lo) ? Math.ceil(lo) : -1e9;
  const b = Number.isFinite(hi) ? Math.floor(hi) : 1e9;
  return (r) => a + Math.floor(r() * (b - a + 1));
}

const nat = (max) => int(0, max == null ? 1e6 : max);
const bool = () => (r) => r() < 0.5;

function pick(list) {
  return (r) => list[Math.floor(r() * list.length)];
}

function oneOf() {
  const gens = Array.prototype.slice.call(arguments);
  return (r) => gens[Math.floor(r() * gens.length)](r);
}

function string(opts) {
  const o = opts || {};
  const alphabet = o.alphabet || 'abcXYZ0123 <>"\'&\\/{}[]()_-+=*#@!?.,:;~`^%$|\u0000\u007f测试汉字🤡👨‍👩‍👧‍👦';
  const max = o.max == null ? 24 : o.max;
  return (r) => {
    const n = Math.floor(r() * (max + 1));
    let out = '';
    for (let i = 0; i < n; i++) out += alphabet[Math.floor(r() * alphabet.length)];
    return out;
  };
}

const nasty = () => pick(NASTY);

function array(genItem, max) {
  const cap = max == null ? 8 : max;
  return (r) => {
    const n = Math.floor(r() * (cap + 1));
    const out = [];
    for (let i = 0; i < n; i++) out.push(genItem(r));
    return out;
  };
}

function record(spec) {
  return (r) => {
    const out = {};
    for (const k of Object.keys(spec)) out[k] = spec[k](r);
    return out;
  };
}

/* 任意 JSON：含危险键、深嵌套、NaN/Infinity 用字符串占位。
   depth 控制递归，数组长度上限 6，避免生成器自己先爆掉。 */
function json(depth) {
  const d = depth == null ? 3 : depth;
  const leaves = [
    () => null,
    bool(),
    int(-1e6, 1e6),
    () => (r) => [NaN, Infinity, -Infinity, -0][Math.floor(r() * 4)],
    nasty(),
    string({ max: 40 })
  ];
  function at(level) {
    return (r) => {
      if (level <= 0) return leaves[Math.floor(r() * leaves.length)](r);
      const kind = Math.floor(r() * 5);
      if (kind === 0) return leaves[Math.floor(r() * leaves.length)](r);
      if (kind === 1) {
        const n = Math.floor(r() * 6);
        const out = [];
        for (let i = 0; i < n; i++) out.push(at(level - 1)(r));
        return out;
      }
      const out = {};
      const keys = ['a', 'x', 's', 'fp', 'nick', 'pts', 'kind', 'state', '__proto__', 'constructor', 'prototype'];
      const n = Math.floor(r() * 5);
      for (let i = 0; i < n; i++) {
        const k = keys[Math.floor(r() * keys.length)];
        /* 用 defineProperty 明确写入自有属性，模拟 JSON.parse 的 __proto__ 行为 */
        Object.defineProperty(out, k, {
          value: at(level - 1)(r), enumerable: true, configurable: true, writable: true
        });
      }
      return out;
    };
  }
  return at(d);
}

/* 随机字节串（含非法 UTF-8 会产生的孤立代理项） */
function weirdString(max) {
  return (r) => {
    const n = Math.floor(r() * ((max || 20) + 1));
    let out = '';
    for (let i = 0; i < n; i++) {
      const k = Math.floor(r() * 4);
      if (k === 0) out += String.fromCharCode(0xd800 + Math.floor(r() * 0x800));
      else if (k === 1) out += String.fromCodePoint(0x1f300 + Math.floor(r() * 200));
      else out += String.fromCharCode(Math.floor(r() * 0xffff));
    }
    return out;
  };
}

/* ---------------- 收缩 ---------------- */

function shrinkCandidates(v) {
  if (Array.isArray(v)) {
    const out = [[]];
    if (v.length > 1) out.push(v.slice(0, Math.floor(v.length / 2)));
    if (v.length > 2) out.push(v.slice(1));
    for (let i = 0; i < Math.min(v.length, 4); i++) {
      const copy = v.slice();
      copy.splice(i, 1);
      out.push(copy);
    }
    return out;
  }
  if (typeof v === 'string' && v.length > 1) {
    return ['', v.slice(0, Math.floor(v.length / 2)), v.slice(1)];
  }
  if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
    return [0, Math.trunc(v / 2), v > 0 ? v - 1 : v + 1];
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (!keys.length) return [];
    const out = [{}];
    for (const k of keys.slice(0, 3)) {
      const copy = {};
      for (const kk of keys) if (kk !== k) copy[kk] = v[kk];
      out.push(copy);
    }
    return out;
  }
  return [];
}

function shrink(gens, args, prop) {
  let best = args.slice();
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 60) {
    changed = false;
    for (let i = 0; i < best.length; i++) {
      for (const cand of shrinkCandidates(best[i])) {
        const trial = best.slice();
        trial[i] = cand;
        let failed = false;
        try { prop.apply(null, trial); } catch (e) { failed = true; }
        if (failed) { best = trial; changed = true; break; }
      }
      if (changed) break;
    }
  }
  return best;
}

/* ---------------- 入口 ---------------- */

function preview(v) {
  let text;
  try { text = JSON.stringify(v); } catch (e) { text = String(v); }
  if (text == null) text = String(v);
  return text.length > 600 ? text.slice(0, 600) + '…(' + text.length + ')' : text;
}

function forAll(opts) {
  const o = opts || {};
  const runs = o.runs == null ? 120 : o.runs;
  const seedBase = o.seed == null ? BASE_SEED : o.seed;
  const gens = o.gens || [];
  for (let i = 0; i < runs; i++) {
    const seed = (seedBase * 7919 + i * 104729) >>> 0;
    const r = rng(seed);
    const args = gens.map((g) => g(r));
    try {
      o.prop.apply(null, args);
    } catch (err) {
      let small = args;
      try { small = shrink(gens, args, o.prop); } catch (e) {}
      const msg = [
        '[PBT] ' + (o.name || 'property') + ' 失败',
        '  第 ' + (i + 1) + '/' + runs + ' 次 · seed=' + seed,
        '  反例: ' + preview(small),
        '  原因: ' + (err && err.message ? err.message : String(err))
      ].join('\n');
      const out = new Error(msg);
      out.cause = err;
      out.seed = seed;
      out.counterexample = small;
      throw out;
    }
  }
}

module.exports = {
  BASE_SEED, rng, forAll, shrink,
  gen: { int, nat, bool, pick, oneOf, string, nasty, array, record, json, weirdString, NASTY }
};
