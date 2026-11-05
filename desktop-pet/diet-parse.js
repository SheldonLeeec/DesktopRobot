/**
 * 本地饮食解析：把「午饭一碗米饭、番茄炒蛋、一个鸡腿」
 * 变成 [{name, grams, foodId, confidence}]。
 *
 * 纯函数、零依赖、可单测。**不联网**，所以没配 API Key 也能记个大概；
 * 拼不出来时才交给模型（见 main.js 的 diet:analyze）。
 */
const { FOODS } = require('./diet-foods');

const CN_NUM = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 半: 0.5, 几: 1 };

/* 单位 → 没有专属份量时用的通用克数 */
const UNIT_G = {
  碗: 300, 个: 100, 份: 200, 杯: 250, 盘: 200, 根: 150, 串: 40,
  块: 50, 片: 20, 袋: 70, 包: 100, 瓶: 500, 罐: 330, 只: 80,
  条: 200, 勺: 15, 把: 30, 盒: 250, 颗: 30, 粒: 8, 张: 60
};

const SLOT_RULES = [
  { slot: 'breakfast', re: /(早餐|早饭|早上|早晨|早点)/ },
  { slot: 'lunch', re: /(午餐|午饭|中午|中饭|晌午)/ },
  { slot: 'dinner', re: /(晚餐|晚饭|晚上|傍晚)/ },
  { slot: 'snack', re: /(加餐|夜宵|宵夜|零食|下午茶)/ }
];

function normalize(text) {
  return String(text == null ? '' : text)
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[：:；;、,，。！!？?]/g, ' ')
    .replace(/[\u3000\t\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function toNumber(s) {
  const t = String(s || '').trim();
  if (!t) return NaN;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === '半') return 0.5;
  if (t.length === 1) return t in CN_NUM ? CN_NUM[t] : NaN;
  // 十一 / 二十三 / 两个半 这种不在这里处理，交给下面
  const m = t.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
  if (m) return (m[1] ? CN_NUM[m[1]] : 1) * 10 + (m[2] ? CN_NUM[m[2]] : 0);
  return NaN;
}

function detectSlot(text) {
  for (const r of SLOT_RULES) if (r.re.test(text)) return r.slot;
  const h = new Date().getHours();
  return h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snack';
}

/* 在 pos 往前找份量：「一碗」「两个半」「200 克」「1.5份」 */
function quantityBefore(text, pos) {
  const before = text.slice(Math.max(0, pos - 10), pos);
  // 克 / g / ml 这类，前面允许阿拉伯数字
  let m = before.match(/(\d+(?:\.\d+)?)\s*(克|g|G|毫升|ml|ML|斤|两)$/);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2].toLowerCase();
    const grams = unit === '斤' ? n * 500 : unit === '两' ? n * 50 : n;
    return { qty: n, unit: m[2], grams, hit: m[0] };
  }
  // 一个半 / 两个半
  m = before.match(/([一二两三四五六七八九十\d]+)\s*(碗|个|份|杯|盘|根|串|块|片|袋|包|瓶|罐|只|条|勺|把|盒|颗|粒|张)\s*半$/);
  if (m) {
    const n = toNumber(m[1]);
    if (Number.isFinite(n)) return { qty: n + 0.5, unit: m[2], grams: NaN, hit: m[0] };
  }
  // 普通：半碗 / 两碗 / 3 个
  m = before.match(/([一二两三四五六七八九十半几\d]+)\s*(碗|个|份|杯|盘|根|串|块|片|袋|包|瓶|罐|只|条|勺|把|盒|颗|粒|张)$/);
  if (m) {
    const n = toNumber(m[1]);
    if (Number.isFinite(n) && n > 0) return { qty: n, unit: m[2], grams: NaN, hit: m[0] };
  }
  return null;
}

function gramsFor(food, q) {
  if (!q) return { grams: food.g || 100, assumed: true };
  if (Number.isFinite(q.grams)) return { grams: q.grams, assumed: false };
  // 单位跟食物自带的一致（米饭配「碗」）就用它的份量，否则用通用值
  const unitG = q.unit === food.u ? food.g : UNIT_G[q.unit] || food.g || 100;
  return { grams: Math.round(q.qty * unitG), assumed: false };
}

/* 食物名候选：长名优先，避免「番茄」抢在「番茄炒蛋」前面 */
function candidates() {
  const out = [];
  for (const f of FOODS) {
    out.push({ food: f, key: f.n });
    for (const a of String(f.a || '').split(',')) if (a.trim()) out.push({ food: f, key: a.trim() });
  }
  return out.sort((a, b) => b.key.length - a.key.length);
}
const CANDS = candidates();

/**
 * @param {string} input 用户原话
 * @returns {{slot:string, items:Array, leftover:string, hit:boolean}}
 */
function parseMeal(input) {
  const text = normalize(input);
  if (!text) return { slot: detectSlot(''), items: [], leftover: '', hit: false };

  const slot = detectSlot(text);
  const lower = text.toLowerCase();
  const used = [];       // 已占用的字符区间，避免「番茄炒蛋」里的「番茄」再算一次
  const items = [];

  for (const c of CANDS) {
    const key = c.key.toLowerCase();
    if (key.length < 1) continue;
    let from = 0;
    for (;;) {
      const at = lower.indexOf(key, from);
      if (at < 0) break;
      from = at + key.length;
      const end = at + key.length;
      if (used.some((r) => at < r[1] && end > r[0])) continue;
      // 单字名字容易误伤（「蛋」「鱼」），要求前后不是汉字
      if (key.length === 1) {
        const prev = lower[at - 1] || '';
        const next = lower[end] || '';
        if (/[\u4e00-\u9fa5]/.test(prev) || /[\u4e00-\u9fa5]/.test(next)) continue;
      }
      used.push([at, end]);
      const q = quantityBefore(text, at);
      const { grams, assumed } = gramsFor(c.food, q);
      items.push({
        name: c.food.n,
        foodId: c.food.id,
        grams: Math.max(1, Math.round(grams)),
        confidence: assumed ? 0.55 : 0.9,
        assumed,
        matched: c.key,
        at
      });
      break;   // 同一个食物名只取第一处，够用了
    }
  }

  // 按在原文里出现的顺序排，跟说话顺序一致
  items.sort((a, b) => a.at - b.at);
  for (const it of items) delete it.at;
  return { slot, items, leftover: '', hit: items.length > 0 };
}

module.exports = { parseMeal, detectSlot, quantityBefore, normalize, UNIT_G };
