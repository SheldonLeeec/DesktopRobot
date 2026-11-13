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

/* 「蛋白粉」「鸡蛋饼」「土豆片」：词根后面还接着这个字，基本是另一种东西了。
   不这么挡，「蛋白粉」会被当成蛋清，「草莓牛奶」会被拆成草莓 + 牛奶。 */
const FORM_CHAR = /[粉浆露饮汁奶粉水茶酒膏丸片棒饼糕卷精干]/;

/* 前后紧挨着这些字，说明匹配到的是独立的一份食物；否则它很可能只是长词的一段：
   「咖喱|面包|鸡」里的「面包」不该单独成项。只放量词、动词、连接词和数字。 */
const OK_NEIGHBOR = /[份碗个杯盘根串块片袋包瓶罐只条勺把盒颗粒张克毫升斤一二三四五六七八九十几半了的吃喝点要加和跟与配还再又大小多少我他她它]/;

/* 说「吃了什么」时这些词不携带食物信息，判断「有没有没认出来的东西」时要先去掉 */
const FILLER = /(我们|我|今天|昨天|刚才|早上|中午|下午|晚上|早饭|午饭|晚饭|早餐|午餐|晚餐|加餐|夜宵|吃了|喝了|吃|喝|点|份|碗|个|杯|盘|根|串|块|片|袋|包|瓶|罐|只|条|勺|把|盒|颗|粒|张|一|二|三|四|五|六|七|八|九|十|半|几|两|的|了|还|和|跟|与|加|配|再|又|大|小|多|少|大概|约|左右)/g;

/* 用户直接给热量：「这顿 50 大卡」「200kcal」「650 千焦」 */
function parseKcal(input) {
  const text = String(input == null ? '' : input);
  const re = /(\d+(?:\.\d+)?)\s*(大卡|千卡|千焦|kcal|kj)/gi;
  let kcal = 0;
  let m;
  while ((m = re.exec(text))) {
    const n = Number(m[1]);
    const u = m[2].toLowerCase();
    const v = u === '千焦' || u === 'kj' ? n / 4.184 : n;
    if (v > 0 && v < 20000) kcal = v;   // 写了多处的取最后一个
  }
  return kcal > 0 ? Math.round(kcal) : 0;
}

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

/* 在 pos 往后找份量：「蛋白粉30克」「米饭200g」。
   只认阿拉伯数字：中文数字后面常接别的东西（「鸡蛋 一碗米饭」），容易误伤。 */
function quantityAfter(text, pos) {
  const after = text.slice(pos, pos + 10);
  const m = after.match(/^\s*(\d+(?:\.\d+)?)\s*(克|g|G|毫升|ml|ML|斤|两|个|份|片|块)/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const grams = unit === '斤' ? n * 500 : unit === '两' ? n * 50 : unit === '克' || unit === 'g' || unit === '毫升' || unit === 'ml' ? n : NaN;
  return { qty: n, unit: m[2], grams, hit: m[0] };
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
 * @returns {{slot:string, items:Array, leftover:string, hit:boolean, kcal:number}}
 */
function parseMeal(input) {
  const text = normalize(input);
  if (!text) return { slot: detectSlot(''), items: [], leftover: '', hit: false, kcal: 0, unexplained: false };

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
      // 后面还接着「粉/片/饼/奶…」：这是更长的一个词，别拿词根冒充
      if (FORM_CHAR.test(lower[end] || '')) continue;
      /* 前后都是汉字、又都不是量词/连接词：多半是更长词的一段。
         「一份咖喱面包鸡」里的「面包」就属于这种，不能单独记成面包。 */
      const prevCh = lower[at - 1] || '';
      const nextCh = lower[end] || '';
      if (/[\u4e00-\u9fa5]/.test(prevCh) && !OK_NEIGHBOR.test(prevCh)) continue;
      if (/[\u4e00-\u9fa5]/.test(nextCh) && !OK_NEIGHBOR.test(nextCh)) continue;
      used.push([at, end]);
      /* 前后都找一下：「喝了50克蛋白粉」和「蛋白粉30克」都得认。
         明确写了克数的优先于「一杯」这种量词。 */
      const qb = quantityBefore(text, at);
      const qa = quantityAfter(text, end);
      const q = qb && Number.isFinite(qb.grams) ? qb : qa || qb;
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

  /* 相邻两段拼起来还是个产品名（草莓+牛奶 / 蓝莓+酸奶），合成一条，
     标 needsModel 让上层去问模型，不要拆成两种食物各算一遍。 */
  const merged = [];
  for (const it of items) {
    const prev = merged[merged.length - 1];
    if (prev && prev.at + String(prev.matched).length === it.at) {
      const combo = text.slice(prev.at, it.at + String(it.matched).length);
      if (combo.length >= 3 && FORM_CHAR.test(combo.slice(-1))) {
        merged[merged.length - 1] = {
          name: combo,
          foodId: '',
          grams: /[奶茶饮汁水汤粥酒]/.test(combo.slice(-1)) ? 250 : 200,
          confidence: 0.4,
          assumed: true,
          matched: combo,
          at: prev.at,
          needsModel: true
        };
        continue;
      }
    }
    merged.push(it);
  }

  for (const it of merged) delete it.at;

  /* 把认出来的词从原句里挖掉，剩下的如果还有成串的汉字，说明这句里
     有别的东西没认出来（新菜名、没进库的食物）。上层据此决定要不要问模型：
     以前只要认出一个带份量的菜就直接入账，剩下的整段被静默丢掉。 */
  const mask = new Array(text.length).fill(false);
  for (const [a, b] of used) for (let i = a; i < b && i < text.length; i++) mask[i] = true;
  const rest = text
    .split('')
    .map((ch, i) => (mask[i] ? '\u0000' : ch))
    .join('')
    .replace(/\u0000/g, ' ')
    .replace(FILLER, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const unexplained = /[\u4e00-\u9fa5]{2,}/.test(rest);

  return { slot, items: merged, leftover: rest, hit: merged.length > 0, kcal: parseKcal(input), unexplained };
}

module.exports = { parseMeal, parseKcal, detectSlot, quantityBefore, normalize, UNIT_G };
