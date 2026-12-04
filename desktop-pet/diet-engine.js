/**
 * 饮食助手引擎（纯逻辑，不碰 Electron）
 * ------------------------------------------------------------
 * 只做四件事：算目标、记账、算两条轨（能量 / 营养）、判空热量。
 * 所有热量和营养素都由「克数 × 食物库每 100g」乘出来，模型不参与算术。
 */
const { lookup, normKey } = require('./diet-foods');

const DEF_PROFILE = {
  sex: 'male',
  birthYear: 2000,
  heightCm: 175,
  weightKg: 70,
  targetWeightKg: 65,
  activity: 1.375,
  deficit: 500,
  allergies: ''
};

const DEF_SETTINGS = {
  /* 总开关：关掉之后下面这些一条都不发（记录本身不受影响） */
  remindDiet: true,
  remindWater: true,
  remindFruit: true,
  remindVeg: true,
  remindProtein: true,
  remindLog: true,
  remindEmptyCalorie: true,
  remindDaily: true,
  remindMicro: true,
  quietFrom: '22:30',
  quietTo: '07:30',
  dailyCap: 12,
  photoKeep: true,
  useModel: true,
  /* 16:8 轻断食：'off' 或 '16:8'。第一顿开始计时，8 小时内吃完。 */
  fastPlan: 'off'
};

const ACTIVITY = [1.2, 1.375, 1.55, 1.725];
const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'];
const SLOT_CN = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };
const SLOT_ICON = { breakfast: '早', lunch: '午', dinner: '晚', snack: '加' };

/* 每条微量营养素：标签、单位、缺了吃什么 */
const MICRO = [
  { key: 'ca', label: '钙', unit: 'mg', fix: '牛奶 300ml / 北豆腐 150g / 小油菜 200g' },
  { key: 'fe', label: '铁', unit: 'mg', fix: '瘦牛肉 100g / 鸭血 100g / 猪肝 50g，配个橙子更好吸收' },
  { key: 'zn', label: '锌', unit: 'mg', fix: '牡蛎 / 瘦牛肉 / 南瓜子' },
  { key: 'va', label: '维A', unit: 'μg', fix: '猪肝 / 胡萝卜 / 菠菜 / 蛋黄' },
  { key: 'vc', label: '维C', unit: 'mg', fix: '猕猴桃 1 个 / 橙子 1 个 / 彩椒 100g' },
  { key: 'k', label: '钾', unit: 'mg', fix: '香蕉 / 土豆 / 菠菜 / 豆类' }
];

const NUTRIENT_META = {
  protein: { label: '蛋白质', unit: 'g', fix: '鸡蛋 1 个（6g）/ 无糖酸奶 150g（5g）/ 鸡胸 100g（24g）' },
  fat: { label: '脂肪', unit: 'g', fix: '' },
  carb: { label: '碳水', unit: 'g', fix: '' },
  fiber: { label: '膳食纤维', unit: 'g', fix: '燕麦 40g（4g）/ 红豆 50g（4g）/ 西兰花 200g（5g）' },
  veg: { label: '蔬菜', unit: 'g', fix: '一份绿叶菜 200g，或加个凉拌黄瓜' },
  fruit: { label: '水果', unit: 'g', fix: '苹果 / 橘子 / 猕猴桃 1 个' },
  dairy: { label: '奶类', unit: 'g', fix: '一杯牛奶 250ml 或一杯酸奶 150g' },
  water: { label: '饮水', unit: 'ml', fix: '接杯水，分几次喝完' }
};

/* 菜里大概有多少克蔬菜（每 100g 菜）。
   不这样折算的话，「番茄炒蛋」会被算成 0 蔬菜，然后被误报「今天没吃菜」。 */
const DISH_VEG = {
  tomatoEgg: 0.65, yuxiang: 0.3, mapo: 0, huangmenji: 0.1, beefNoodle: 0.05,
  malatang: 0.45, hotpot: 0.35, salad: 0.85, stirVeg: 0.92, braisedFish: 0,
  steamedFish: 0, sourFish: 0.25, curryChicken: 0.2, diSanXian: 0.65,
  twiceCookedPork: 0.2, whiteCutChicken: 0, skewer: 0.1, oden: 0.2,
  liangpi: 0.1, riceNoodleSoup: 0.1, luosifen: 0.1, suantfen: 0.1, zhajiang: 0.1,
  pasta: 0.1, pizza: 0.1, sandwich: 0.15, burger: 0.08, changfen: 0.05
};

const round1 = (n) => Math.round(Number(n || 0) * 10) / 10;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* 'HH:MM' → 分钟数 */
function hhmm(s, fallback) {
  const m = String(s || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  return Number(m[1]) * 60 + Number(m[2]);
}

/* ---------------- 一条食物 → 营养 ----------------
 * 数值从哪来，优先级从高到低：
 *   ① 你直接给的整份值（「这顿 50 大卡」）   → manual
 *   ② 包装上的营养成分表                     → label
 *   ③ 库里精确命中（家常菜每次同一个数）     → db
 *   ④ 模型估的每 100g                        → llm
 *   ⑤ 以前估过、存下来的                      → cache
 *   ⑥ 库里模糊命中（名字像但不完全对）       → db + fuzzy
 *   ⑦ 什么都没查到，按 1.5 kcal/g 粗记       → guess
 *
 * 乘法和千焦换算都在这里，模型永远不参与算术。
 */

const KJ_PER_KCAL = 4.184;
const MICRO_KEYS = ['protein', 'fat', 'carb', 'fiber', 'ca', 'fe', 'zn', 'va', 'vc', 'k'];

const num0 = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/* 统一成「每 100g」。label 是「每份」，在这里折算，模型不算。 */
function per100Of(item) {
  if (!item) return null;

  const p = item.per100;
  if (p) {
    const kcal = num0(p.kcal) || num0(p.kj) / KJ_PER_KCAL;
    if (kcal > 0) {
      const out = { kcal };
      for (const k of MICRO_KEYS) out[k] = num0(p[k]);
      return out;
    }
  }

  const L = item.label;
  const serving = Number(L && L.servingG);
  if (L && serving > 0) {
    const r = 100 / serving;
    const kcal = (num0(L.kcal) || num0(L.kj) / KJ_PER_KCAL) * r;
    if (kcal > 0) {
      const out = { kcal };
      for (const k of MICRO_KEYS) out[k] = num0(L[k]) * r;
      return out;
    }
  }
  return null;
}

/* 老形状：{nutrients:{kcal,...}, grams:参考克数}，模型按某个份量给的数 */
function legacyPer100(item, grams) {
  const n = item && item.nutrients;
  if (!n) return null;
  const base = Number(n.grams) || Number(grams) || 100;
  if (!(base > 0)) return null;
  const r = 100 / base;
  const kcal = num0(n.kcal) * r;
  if (!(kcal > 0)) return null;
  const out = { kcal };
  for (const k of MICRO_KEYS) out[k] = num0(n[k]) * r;
  return out;
}

const foodPer100 = (f) => ({
  kcal: f.k, protein: f.p, fat: f.f, carb: f.c, fiber: f.fi,
  ca: f.ca, fe: f.fe, zn: f.zn, va: f.va, vc: f.vc, k: f.ka
});

function roundPer100(p) {
  const out = { kcal: Math.round(p.kcal) };
  for (const k of MICRO_KEYS) out[k] = round1(p[k]);
  return out;
}

/* per100 + 克数 → 一条记录。opt.food 只用来借分类/蔬菜量/微量，不一定同源。 */
function pack(name, grams, p100, source, opt = {}) {
  const r = grams / 100;
  const food = opt.food || null;
  const grp = (food && food.grp) || opt.grp || '未知';
  const vegG = opt.veg != null
    ? opt.veg
    : food
      ? (food.grp === '蔬菜' ? grams : Math.round(grams * (DISH_VEG[food.id] || 0)))
      : 0;

  const it = {
    name: String(name || '未命名').slice(0, 24),
    foodId: opt.foodId != null ? opt.foodId : (food && food.id) || '',
    grams,
    grp,
    vg: Math.max(0, Math.round(vegG)),
    source,
    kcal: Math.round(p100.kcal * r),
    protein: round1(p100.protein * r),
    fat: round1(p100.fat * r),
    carb: round1(p100.carb * r),
    fiber: round1(p100.fiber * r),
    ca: round1(p100.ca * r),
    fe: round1(p100.fe * r),
    zn: round1(p100.zn * r),
    va: round1(p100.va * r),
    vc: round1(p100.vc * r),
    k: round1(p100.k * r)
  };

  /* 标签常常只写宏量，微量拿同名的库条目补上；补不到就留 0 */
  if (food) {
    if (!p100.ca) it.ca = round1(food.ca * r);
    if (!p100.fe) it.fe = round1(food.fe * r);
    if (!p100.zn) it.zn = round1(food.zn * r);
    if (!p100.va) it.va = round1(food.va * r);
    if (!p100.vc) it.vc = round1(food.vc * r);
    if (!p100.k) it.k = round1(food.ka * r);
  }

  /* 4/9/4 交叉校验：标签或模型给的数和宏量对不上时标出来。
     库里的条目都校对过，不用重复检查。 */
  if (source === 'label' || source === 'llm') {
    const macro = p100.protein * 4 + p100.fat * 9 + p100.carb * 4;
    if (p100.kcal > 0) {
      const gap = (macro - p100.kcal) / p100.kcal;
      if (Math.abs(gap) > 0.15) it.check = Math.round(gap * 100);
    }
  }

  /* 非库来源把 per100 一起存下来：改份量时按它重算，不用再问一次模型 */
  if (source !== 'db') it.per100 = roundPer100(p100);
  return it;
}

function nutrientOf(name, grams, hint = {}) {
  const g = Math.max(1, Math.round(Number(grams) || 0));
  const nm = String(name || '未命名').slice(0, 24);
  const h = hint || {};
  const cache = h.cache;
  const srcHint = h.source;

  // ① 你直接给的整份数值：不乘，按你说的记
  if (h.abs && num0(h.abs.kcal) > 0) {
    const r = 100 / g;
    const p100 = { kcal: num0(h.abs.kcal) * r };
    for (const k of MICRO_KEYS) p100[k] = num0(h.abs[k]) * r;
    return pack(nm, g, p100, 'manual');
  }

  const p100 = per100Of(h) || legacyPer100(h, g);
  const hit = h.food ? { food: h.food, score: 1 } : lookup(nm);
  const exact = !!(hit && hit.score >= 0.95);

  // ② 营养成分表：比库更可信，哪怕名字和库里一模一样
  if (p100 && (h.basis === 'label' || srcHint === 'label')) {
    return pack(nm, g, p100, 'label', { food: exact ? hit.food : null });
  }

  // ③ 库里精确命中：同一道家常菜每次同一个数
  if (exact) return pack(hit.food.n, g, foodPer100(hit.food), 'db', { food: hit.food });

  // ④ 模型估的每 100g（顺手存进缓存，下次不用再问）
  if (p100) {
    const src = srcHint === 'manual' || srcHint === 'cache' || srcHint === 'guess' ? srcHint : 'llm';
    if (cache && src === 'llm') cache[normKey(nm)] = roundPer100(p100);
    return pack(nm, g, p100, src, { food: hit ? hit.food : null, foodId: '' });
  }

  // ⑤ 以前估过、存下来的
  if (cache) {
    const c = cache[normKey(nm)];
    if (c) return pack(nm, g, c, 'cache', { food: hit ? hit.food : null, foodId: '' });
  }

  // ⑥ 库里模糊命中：名字像，但不是同一个东西，标 fuzzy 让界面说「约」
  if (hit) {
    const it = pack(nm, g, foodPer100(hit.food), 'db', { food: hit.food, foodId: '' });
    it.fuzzy = 1;
    it.per100 = roundPer100(foodPer100(hit.food));   // 改份量时还能按同一个基准重算
    return it;
  }

  // ⑦ 兜底：按 1.5 kcal/g 粗记，别装成查到了
  return pack(nm, g, { kcal: 150, protein: 6, fat: 5, carb: 18, fiber: 1, ca: 20, fe: 0.1, zn: 0.1, va: 0, vc: 0, k: 80 }, 'guess');
}

/* 按系数缩放一条记录（用于「这顿其实只有 50 大卡」） */
function scaleItem(it, f) {
  it.kcal = Math.round(it.kcal * f);
  for (const k of MICRO_KEYS) it[k] = round1(it[k] * f);
  if (it.per100) {
    it.per100.kcal = Math.round(it.per100.kcal * f);
    for (const k of MICRO_KEYS) it.per100[k] = round1(it.per100[k] * f);
  }
}

function sumItems(items) {
  const t = { kcal: 0, protein: 0, fat: 0, carb: 0, fiber: 0, ca: 0, fe: 0, zn: 0, va: 0, vc: 0, k: 0 };
  for (const it of items) for (const k of Object.keys(t)) t[k] += Number(it[k] || 0);
  t.kcal = Math.round(t.kcal);
  for (const k of Object.keys(t)) if (k !== 'kcal') t[k] = round1(t[k]);
  return t;
}

class DietEngine {
  constructor(saved = {}, now = () => Date.now()) {
    this.now = now;
    this.data = {
      version: 1,
      profile: { ...DEF_PROFILE },
      settings: { ...DEF_SETTINGS },
      weights: [],
      meals: [],
      water: [],
      sentKeys: [],
      sentAt: {},
      cache: {},          // 模型估过的 per100，按菜名存，下次直接复用
      ...saved
    };
    this.data.profile = { ...DEF_PROFILE, ...(saved.profile || {}) };
    this.data.settings = { ...DEF_SETTINGS, ...(saved.settings || {}) };
    if (!Array.isArray(this.data.weights)) this.data.weights = [];
    if (!Array.isArray(this.data.meals)) this.data.meals = [];
    if (!Array.isArray(this.data.water)) this.data.water = [];
    if (!Array.isArray(this.data.sentKeys)) this.data.sentKeys = [];
    if (!this.data.sentAt || typeof this.data.sentAt !== 'object') this.data.sentAt = {};
    if (!this.data.cache || typeof this.data.cache !== 'object') this.data.cache = {};
  }

  /* ---------------- 档案与目标 ---------------- */

  age() {
    const y = Number(this.data.profile.birthYear) || 2000;
    return Math.max(1, new Date(this.now()).getFullYear() - y);
  }

  bmi() {
    const p = this.data.profile;
    const h = Number(p.heightCm) / 100;
    if (!h) return 0;
    return round1(Number(p.weightKg) / (h * h));
  }

  /* Mifflin-St Jeor + 活动系数，带安全阀 */
  targets() {
    const p = this.data.profile;
    const male = p.sex !== 'female';
    const w = clamp(Number(p.weightKg) || 70, 30, 250);
    const h = clamp(Number(p.heightCm) || 175, 120, 230);
    const age = clamp(this.age(), 10, 100);
    const bmr = Math.round(10 * w + 6.25 * h - 5 * age + (male ? 5 : -161));

    const act = ACTIVITY.includes(Number(p.activity)) ? Number(p.activity) : 1.375;
    const tdee = Math.round(bmr * act);

    const warnings = [];
    let deficit = clamp(Math.round(Number(p.deficit) || 0), 0, 750);
    if (Number(p.deficit) > 750) warnings.push('缺口最多 750，已经按 750 算');

    const bmi = this.bmi();
    if (age < 18) {
      deficit = 0;
      warnings.push('未成年人不设热量缺口，按维持量给');
    }
    if (bmi && bmi < 18.5) {
      deficit = 0;
      warnings.push('BMI 偏低，先按维持体重吃，不建议继续减');
    }

    const floor = male ? 1500 : 1200;
    let kcal = tdee - deficit;
    if (kcal < floor) {
      kcal = floor;
      if (deficit > 0) warnings.push(`热量不能低于 ${floor}，缺口已自动收窄`);
    }
    kcal = Math.round(kcal);

    // 蛋白按缺口大小取 1.2~1.6：吃得越少，蛋白越要给足
    const proteinPerKg = deficit >= 400 ? 1.6 : deficit >= 200 ? 1.4 : 1.2;
    const protein = Math.round(w * proteinPerKg);
    const fatMin = Math.round(w * 0.6);
    const fat = Math.max(fatMin, Math.round((kcal * 0.25) / 9));
    const carb = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));

    return {
      bmr,
      tdee,
      kcal,
      deficit: Math.max(0, tdee - kcal),
      protein,
      fat,
      fatMin,
      carb,
      fiber: 28,
      ca: 800,
      fe: male ? 12 : 18,
      zn: male ? 12.5 : 7.5,
      va: male ? 800 : 700,
      vc: 100,
      k: 2000,
      veg: 300,
      fruit: 250,
      dairy: 300,
      water: male ? 1700 : 1500,
      variety: 12,
      bmi,
      male,
      warnings
    };
  }

  /* ---------------- 记录 ---------------- */

  _normalizeItems(items) {
    const out = [];
    for (const raw of items || []) {
      if (!raw) continue;
      const name = String(raw.name || raw.food || '').trim();
      if (!name && !raw.foodId) continue;
      const grams = Number(raw.grams) || 0;
      if (!(grams > 0)) continue;
      const it = nutrientOf(name, grams, { ...raw, cache: this.data.cache });
      /* 模型给的解释性字段原样留着，界面上要展示「怎么算出来的」 */
      if (Array.isArray(raw.structure) && raw.structure.length) it.structure = raw.structure;
      if (raw.ingredients) it.ingredients = String(raw.ingredients).slice(0, 160);
      if (Array.isArray(raw.uncertain) && raw.uncertain.length) it.uncertain = raw.uncertain;
      if (raw.confidence != null) it.conf = Math.round((Number(raw.confidence) || 0) * 100) / 100;
      out.push(it);
    }
    return out;
  }

  addMeal({ slot, date, at, source, hint, photo, items, note, kcalOverride } = {}) {
    const list = this._normalizeItems(items);
    if (!list.length) throw Error('没有识别出任何食物，换个说法或补一句份量');

    /* 用户直接说了「这顿 200 大卡」：按比例缩到那个数，而不是另算一遍。
       存一份 override，界面上要能看出这行是被你改过的。 */
    let override = 0;
    const target = Math.round(Number(kcalOverride) || 0);
    if (target > 0) {
      const total = list.reduce((n, i) => n + Number(i.kcal || 0), 0);
      if (total > 0) {
        const f = target / total;
        for (const it of list) scaleItem(it, f);
        override = target;
      }
    }

    const ts = Number(at) || this.now();
    const meal = {
      id: 'm' + ts.toString(36) + Math.random().toString(36).slice(2, 5),
      date: date || dayKey(ts),
      at: ts,
      slot: SLOTS.includes(slot) ? slot : 'lunch',
      source: source || 'text',
      hint: String(hint || '').slice(0, 120),
      photo: photo || null,
      items: list,
      totals: sumItems(list),
      note: String(note || '').slice(0, 60)
    };
    if (override) meal.override = override;
    this.data.meals.push(meal);
    this.data.meals.sort((a, b) => a.at - b.at);
    this.data.meals = this.data.meals.slice(-2000);
    return meal;
  }

  updateItem({ mealId, index, grams, name } = {}) {
    const meal = this.data.meals.find((m) => m.id === mealId);
    if (!meal) throw Error('这顿记录找不到了');
    const i = Number(index);
    const it = meal.items[i];
    if (!it) throw Error('这条食物找不到了');
    const g = Number(grams);
    if (!(g > 0)) throw Error('份量要大于 0');
    const next = nutrientOf(name || it.name, g, { ...it, food: null, cache: this.data.cache });
    meal.items[i] = next;
    meal.totals = sumItems(meal.items);
    return meal;
  }

  addItem({ mealId, name, grams } = {}) {
    const meal = this.data.meals.find((m) => m.id === mealId);
    if (!meal) throw Error('这顿记录找不到了');
    const it = nutrientOf(String(name || '').trim() || '烹调油', Number(grams) || 10);
    meal.items.push(it);
    meal.totals = sumItems(meal.items);
    return meal;
  }

  deleteItem({ mealId, index } = {}) {
    const meal = this.data.meals.find((m) => m.id === mealId);
    if (!meal) return null;
    meal.items.splice(Number(index), 1);
    if (!meal.items.length) {
      this.data.meals = this.data.meals.filter((m) => m.id !== mealId);
      return null;
    }
    meal.totals = sumItems(meal.items);
    return meal;
  }

  deleteMeal({ id } = {}) {
    this.data.meals = this.data.meals.filter((m) => m.id !== id);
    return true;
  }

  addWater({ ml, date } = {}) {
    const n = Math.round(Number(ml) || 0);
    if (!(n > 0)) throw Error('要加多少毫升？');
    this.data.water.push({ date: date || dayKey(this.now()), at: this.now(), ml: clamp(n, 1, 5000) });
    this.data.water = this.data.water.slice(-3000);
    return this.summary(date);
  }

  resetWater({ date } = {}) {
    const key = date || dayKey(this.now());
    this.data.water = this.data.water.filter((w) => w.date !== key);
    return this.summary(key);
  }

  addWeight({ kg, date } = {}) {
    const n = clamp(Number(kg), 25, 300);
    if (!Number.isFinite(n)) throw Error('体重填个数字');
    const key = date || dayKey(this.now());
    this.data.weights = this.data.weights.filter((w) => w.date !== key);
    this.data.weights.push({ date: key, kg: round1(n) });
    this.data.weights.sort((a, b) => (a.date < b.date ? -1 : 1));
    this.data.profile.weightKg = round1(n);
    return this.data.weights;
  }

  /* ---------------- 汇总 ---------------- */

  mealsOf(date) {
    return this.data.meals.filter((m) => m.date === date);
  }

  /* ---------------- 16:8 轻断食 ----------------
   * 以「当天第一顿」为进食窗口起点，8 小时后关窗。
   * 不额外存状态：删掉第一顿，窗口就跟着重算，不需要同步两份数据。 */
  fasting(date, meals, at) {
    const on = this.data.settings.fastPlan === '16:8';
    if (!on) return { on: false };
    const key = date || dayKey(this.now());
    const list = (meals || this.mealsOf(key)).slice().sort((a, b) => a.at - b.at);
    const first = list[0];
    const now = Number(at) || this.now();
    const isToday = key === dayKey(now);
    const hours = 8;
    const label = (ts) => {
      const d = new Date(ts);
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    };

    if (!first) {
      return {
        on: true, plan: '16:8', hours: hours,
        state: isToday ? 'waiting' : 'empty',
        startAt: 0, endsAt: 0, leftMs: 0,
        startLabel: '', endLabel: ''
      };
    }

    const start = Number(first.at) || 0;
    const endsAt = start + hours * 3600 * 1000;
    const leftMs = endsAt - now;
    const state = !isToday ? 'past' : leftMs > 0 ? 'open' : 'closed';
    return {
      on: true, plan: '16:8', hours: hours,
      state: state,
      startAt: start, endsAt: endsAt,
      leftMs: Math.max(0, leftMs),
      startLabel: label(start), endLabel: label(endsAt),
      /* 跨过午夜时提示一下「明天几点关窗」，避免显示成 07:10 让人以为早上才开 */
      overnight: new Date(endsAt).getDate() !== new Date(start).getDate(),
      firstMeal: first.id
    };
  }

  summary(date) {
    const key = date || dayKey(this.now());
    const meals = this.mealsOf(key);
    const t = this.targets();

    const intake = sumItems(meals.flatMap((m) => m.items));
    const water = this.data.water.filter((w) => w.date === key).reduce((n, w) => n + w.ml, 0);

    // 分类克数（蔬菜/水果/奶）——照片和文字都靠食物库的 grp
    let veg = 0;
    let fruit = 0;
    let dairy = 0;
    const ids = new Set();
    for (const m of meals) {
      for (const it of m.items) {
        if (it.grp === '蔬菜') veg += it.grams;
        else if (it.grp === '菜') veg += Number(it.vg) || 0;
        else if (it.grp === '水果') fruit += it.grams;
        else if (it.grp === '奶') dairy += it.grams;
        if (it.foodId) ids.add(it.foodId);
        else ids.add(it.name);
      }
    }

    t.veg = 300;
    t.fruit = 250;
    const rows = {};
    const addRow = (k, value, target, meta) => {
      const pct = target > 0 ? value / target : 0;
      rows[k] = {
        key: k,
        label: meta.label,
        unit: meta.unit,
        value: round1(value),
        target,
        pct: round1(pct),
        level: pct >= 0.9 ? 'ok' : pct >= 0.7 ? 'low' : pct >= 0.5 ? 'short' : 'bad'
      };
    };

    addRow('protein', intake.protein, t.protein, NUTRIENT_META.protein);
    addRow('fiber', intake.fiber, t.fiber, NUTRIENT_META.fiber);
    addRow('veg', veg, t.veg, NUTRIENT_META.veg);
    addRow('fruit', fruit, t.fruit, NUTRIENT_META.fruit);
    addRow('dairy', dairy, t.dairy, NUTRIENT_META.dairy);
    addRow('water', water, t.water, NUTRIENT_META.water);
    for (const m of MICRO) addRow(m.key, intake[m.key], t[m.key], { label: m.label, unit: m.unit });
    // 微量里锌不参与评分，但照样显示
    rows.fat = { key: 'fat', label: '脂肪', unit: 'g', value: intake.fat, target: t.fat, pct: round1(intake.fat / t.fat), level: intake.fat / t.fat >= 0.9 ? 'ok' : 'low' };

    const pctOf = (k) => rows[k].pct;
    const microKeys = MICRO.map((m) => m.key);
    const microHit = microKeys.filter((k) => pctOf(k) >= 0.9).length;
    const variety = ids.size;

    // 分数：蛋白 25 / 蔬果 20 / 微量 25 / 纤维 15 / 多样性 15
    const producePct = clamp((veg + fruit) / (t.veg + t.fruit), 0, 1);
    const score = Math.round(
      Math.min(1, pctOf('protein')) * 25 +
        Math.min(1, producePct) * 20 +
        (microHit / microKeys.length) * 25 +
        Math.min(1, pctOf('fiber')) * 15 +
        Math.min(1, variety / t.variety) * 15
    );

    // 空热量：热量吃够 85% 的前提下，再命中任一条
    const energyOk = intake.kcal >= t.kcal * 0.85;
    const emptyHits = [];
    if (pctOf('protein') < 0.8) emptyHits.push('protein');
    if (pctOf('fiber') < 0.7) emptyHits.push('fiber');
    if (producePct < 0.6) emptyHits.push('produce');
    if (microKeys.filter((k) => pctOf(k) < 0.5).length >= 2) emptyHits.push('micro');
    const emptyCalorie = energyOk && emptyHits.length > 0;

    const missing = ['protein', 'fiber', 'veg', 'fruit', 'ca', 'fe', 'vc', 'k']
      .filter((k) => rows[k] && rows[k].pct < 0.9)
      .sort((a, b) => rows[a].pct - rows[b].pct)
      .slice(0, 2);

    const fatPctEnergy = intake.kcal > 0 ? (intake.fat * 9) / intake.kcal : 0;

    return {
      date: key,
      energy: {
        intake: intake.kcal,
        target: t.kcal,
        delta: t.kcal - intake.kcal,
        pct: round1(intake.kcal / t.kcal),
        status: intake.kcal >= t.kcal ? 'over' : intake.kcal >= t.kcal * 0.85 ? 'ok' : 'under'
      },
      nutrition: {
        score,
        emptyCalorie,
        emptyHits,
        rows,
        missing,
        microHit,
        microTotal: microKeys.length,
        variety,
        veg: Math.round(veg),
        fruit: Math.round(fruit),
        water,
        fatPctEnergy: round1(fatPctEnergy)
      },
      totals: intake,
      meals,
      fasting: this.fasting(key, meals),
      target: t
    };
  }

  /* 近 N 天的简报，周报用 */
  range(days = 7) {
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(this.now());
      d.setDate(d.getDate() - i);
      const key = dayKey(d.getTime());
      const s = this.summary(key);
      out.push({
        date: key,
        intake: s.energy.intake,
        target: s.energy.target,
        score: s.nutrition.score,
        water: s.nutrition.water,
        proteinPct: s.nutrition.rows.protein.pct,
        veg: s.nutrition.veg,
        empty: s.nutrition.emptyCalorie
      });
    }
    return out;
  }

  /* 周报：7 天平均、达标天数、体重趋势、一句话建议 */
  weekly(days = 7) {
    const rows = this.range(days);
    const t = this.targets();
    const logged = rows.filter((r) => r.intake > 0);
    const avg = logged.length ? Math.round(logged.reduce((n, r) => n + r.intake, 0) / logged.length) : 0;
    const avgTarget = logged.length ? Math.round(logged.reduce((n, r) => n + r.target, 0) / logged.length) : t.kcal;

    const onTarget = logged.filter((r) => r.intake >= r.target * 0.85 && r.intake <= r.target * 1.05).length;
    const proteinDays = logged.filter((r) => r.proteinPct >= 0.9).length;
    const vegDays = logged.filter((r) => r.veg >= 300).length;
    const waterDays = logged.filter((r) => r.water >= t.water).length;
    const emptyDays = logged.filter((r) => r.empty).length;
    const tr = this.trend();

    let advice = '';
    if (logged.length >= 3) {
      if (avg && avg < t.kcal * 0.8) advice = '这周平均吃得太少，掉的会是肌肉。把缺口收窄一点，多出来的给蛋白质';
      else if (proteinDays <= logged.length / 2) advice = '蛋白达标天数太少。早餐加个鸡蛋或一杯牛奶最省事';
      else if (vegDays <= logged.length / 2) advice = '蔬菜达标太少，晚饭固定加一份绿叶菜';
      else if (tr.days >= 7 && tr.deltaKg <= -0.8) advice = '体重掉得有点快，每天可以多吃 100~150 kcal';
      else if (logged.length >= 5 && Math.abs(tr.deltaKg) < 0.2) advice = '体重没怎么动，先看看油、酱料和零食是不是漏记了';
      else advice = '这周挺稳，照这样继续';
    }

    return {
      days: rows,
      logged: logged.length,
      avgIntake: avg,
      avgTarget,
      avgDeficit: Math.max(0, avgTarget - avg),
      onTarget,
      proteinDays,
      vegDays,
      waterDays,
      emptyDays,
      weight: tr,
      advice
    };
  }

  /* 体重趋势 + 反推 TDEE（数据够 10 天且体重有变化才给） */
  trend() {
    const ws = this.data.weights.slice(-60);
    if (ws.length < 2) return { days: ws.length, deltaKg: 0, advice: '' };
    const first = ws[0];
    const last = ws[ws.length - 1];
    const days = Math.max(1, Math.round((new Date(last.date) - new Date(first.date)) / 86400000));
    const deltaKg = round1(last.kg - first.kg);
    let advice = '';
    if (days >= 10) {
      const recent = this.range(Math.min(14, days));
      const avgIntake = Math.round(recent.reduce((n, r) => n + r.intake, 0) / (recent.length || 1));
      const implied = Math.round(avgIntake + (-deltaKg * 7700) / days);
      const t = this.targets();
      if (Math.abs(implied - t.tdee) > 200) {
        advice = `按这 ${days} 天的数据反推，你的实际消耗约 ${implied} kcal，公式算的是 ${t.tdee}。以实际为准更稳。`;
      }
    }
    return { days, deltaKg, first: first.kg, last: last.kg, advice };
  }

  /* ---------------- 提醒 ---------------- */

  /* 到点该发哪些提醒。纯计算：只改 sentKeys/sentAt，发不发由调用方决定。
     返回 [{kind,title,key}]，同一条一天只出一次（喝水按次记，最多 8 次）。 */
  dueDietReminders(now = this.now()) {
    const s = this.summary(dayKey(now));
    const st = this.data.settings;
    /* 总开关：一键静音。下面每一条都还有自己的开关。 */
    if (st.remindDiet === false) return [];
    const date = s.date;
    const d = new Date(now);
    const hm = d.getHours() * 60 + d.getMinutes();
    const from = hhmm(st.quietFrom, 22 * 60 + 30);
    const to = hhmm(st.quietTo, 7 * 60 + 30);
    const quiet = from <= to ? hm >= from && hm < to : hm >= from || hm < to;
    if (quiet) return [];

    const today = this.data.sentKeys.filter((k) => String(k).startsWith(date + '|'));
    if (today.length >= (Number(st.dailyCap) || 12)) return [];

    const sent = new Set(this.data.sentKeys);
    const out = [];
    const push = (kind, title) => {
      const key = `${date}|${kind}`;
      if (sent.has(key)) return false;
      sent.add(key);
      this.data.sentKeys.push(key);
      out.push({ kind, title, key });
      return true;
    };

    const n = s.nutrition;
    const t = s.target;

    // 每次最多发一条「吃的」提醒 + 一条喝水，按优先级取第一条还没发过的
    const food = [];
    /* 用传进来的 now 重算一次：summary() 内部用的是引擎时钟，
       测试 / 补算历史日期时两者可能不是同一时刻。 */
    const fast = this.fasting(date, s.meals, now);

    /* 16:8：窗口快关 / 刚关，属于时间点事件，优先于营养类提醒。
       一天各只发一次，由 sentKeys 去重。 */
    if (fast.on && fast.state === 'open' && fast.leftMs > 0 && fast.leftMs <= 30 * 60000) {
      const mins = Math.max(1, Math.ceil(fast.leftMs / 60000));
      food.push(['fast-soon', `16:8：进食窗口还剩 ${mins} 分钟（到 ${fast.endLabel}），之后只喝水`]);
    }
    if (fast.on && fast.state === 'closed' && now - fast.endsAt <= 30 * 60000) {
      food.push(['fast-end', `16:8：进食窗口 ${fast.endLabel} 已结束，今天不能再吃了，喝水就好`]);
    }

    // 营养类一天最多一条：水果/蔬菜/蛋白/空热量/日报/微量互斥，谁先到点谁发
    const nutritionSent = ['fruit', 'veg', 'protein', 'empty', 'daily', 'micro'].some((k) =>
      sent.has(`${date}|${k}`)
    );

    // 1) 哪个饭点还没记（过了 40 分钟才提醒，最多等 2 小时）
    /* 这个开关以前只写进了配置、引擎根本没读：关了「记录提醒」照样在晚饭点催。
       开关必须真的挡住发送，不然它就只是个装饰。 */
    if (st.remindLog !== false) {
      const slots = [['breakfast', 9 * 60 + 30], ['lunch', 13 * 60 + 30], ['dinner', 20 * 60]];
      for (const [slot, at] of slots) {
        /* 16:8 本来就会跳过早餐，别催他记一顿他故意不吃的饭 */
        if (fast.on && slot === 'breakfast') continue;
        if (hm < at || hm > at + 120) continue;
        if (s.meals.some((m) => m.slot === slot)) continue;
        food.push(['log-' + slot, `${SLOT_CN[slot]}还没记，说一句或者拍张照就行`]);
      }
    }

    // 2) 空热量：热量够了但营养空，晚上还有机会补
    if (!nutritionSent) {
      if (st.remindEmptyCalorie && n.emptyCalorie && hm >= 18 * 60 + 30) {
        const miss = n.missing[0] ? n.rows[n.missing[0]] : null;
        const gap = miss ? `${miss.label}差 ${Math.round(miss.target - miss.value)}${miss.unit}` : '营养不够';
        food.push(['empty', `热量够了，但${gap}——晚上别再吃主食，补点蛋白和菜`]);
      }

      // 3) 蛋白：过了 18:00，还不到目标 60%
      if (st.remindProtein && hm >= 18 * 60 && n.rows.protein.pct < 0.6) {
        food.push(['protein', `蛋白还差 ${Math.round(t.protein - n.rows.protein.value)}g，加个鸡蛋或一杯酸奶`]);
      }

      // 4) 蔬菜：过了 17:30，今天还不到 200g
      if (st.remindVeg && hm >= 17 * 60 + 30 && n.veg < 200) {
        food.push(['veg', `今天菜太少（${n.veg}/300g），晚饭加个青菜吧`]);
      }

      // 5) 水果：下午 2-5 点，今天还不到 100g
      if (st.remindFruit && hm >= 14 * 60 && hm < 17 * 60 && n.fruit < 100) {
        food.push(['fruit', '下午了，来个苹果或橘子？今天水果还没吃']);
      }

      // 6) 营养日报 / 微量：晚上兜底，只挑一条最要紧的
      const first = n.missing[0] ? n.rows[n.missing[0]] : null;
      if (st.remindDaily !== false && hm >= 20 * 60 + 30 && n.score < 80 && first) {
        food.push(['daily', `今天营养 ${n.score} 分，${first.label}差 ${Math.round(first.target - first.value)}${first.unit}。明天早餐就能补上`]);
      }
      if (st.remindMicro && hm >= 21 * 60) {
        const low = MICRO.filter((m) => n.rows[m.key] && n.rows[m.key].pct < 0.5)
          .sort((a, b) => n.rows[a.key].pct - n.rows[b.key].pct)
          .slice(0, 2);
        if (low.length) {
          const text = low.map((m) => `${m.label}只到 ${Math.round(n.rows[m.key].pct * 100)}%`).join('，');
          food.push(['micro', `${text}。${low[0].fix}`]);
        }
      }
    }

    for (const [kind, title] of food) {
      if (push(kind, title)) break;
    }

    // 7) 喝水：距上次提醒 90 分钟、距上次喝水 60 分钟，且今天没喝够
    if (st.remindWater && hm >= 8 * 60 && hm < 21 * 60 + 30 && n.water < t.water) {
      const lastPrompt = Number(this.data.sentAt.water) || 0;
      const lastDrink = this.data.water.length ? this.data.water[this.data.water.length - 1].at : 0;
      const count = today.filter((k) => String(k).includes('|water-')).length;
      if (now - lastPrompt >= 90 * 60000 && now - lastDrink >= 60 * 60000 && count < 8) {
        this.data.sentAt.water = now;
        push('water-' + (count + 1), `喝口水，今天还差 ${t.water - n.water}ml`);
      }
    }

    return out;
  }

  get() {
    return {
      date: dayKey(this.now()),
      profile: this.data.profile,
      settings: this.data.settings,
      targets: this.targets(),
      summary: this.summary(),
      weights: this.data.weights.slice(-30),
      trend: this.trend(),
      weekly: this.weekly(7)
    };
  }

  command(action, arg = {}) {
    switch (action) {
      case 'profile': {
        const p = { ...this.data.profile };
        for (const k of ['sex', 'allergies']) if (arg[k] !== undefined) p[k] = String(arg[k]).slice(0, 60);
        for (const k of ['birthYear', 'heightCm', 'weightKg', 'targetWeightKg', 'activity', 'deficit']) {
          if (arg[k] === undefined) continue;
          const n = Number(arg[k]);
          if (!Number.isFinite(n)) throw Error('请填写有效数字');
          p[k] = n;
        }
        if (p.sex !== 'female') p.sex = 'male';
        p.heightCm = clamp(p.heightCm, 120, 230);
        p.weightKg = clamp(p.weightKg, 30, 250);
        p.targetWeightKg = clamp(p.targetWeightKg, 30, 250);
        p.birthYear = clamp(Math.round(p.birthYear), 1920, new Date(this.now()).getFullYear() - 6);
        p.activity = ACTIVITY.includes(Number(p.activity)) ? Number(p.activity) : 1.375;
        p.deficit = clamp(Math.round(p.deficit), 0, 750);
        this.data.profile = p;
        break;
      }
      case 'settings':
        for (const k of Object.keys(DEF_SETTINGS)) {
          if (arg[k] === undefined) continue;
          if (k === 'fastPlan') {
            this.data.settings[k] = arg[k] === '16:8' ? '16:8' : 'off';
            continue;
          }
          if (typeof DEF_SETTINGS[k] === 'boolean') this.data.settings[k] = !!arg[k];
          else this.data.settings[k] = arg[k];
        }
        break;
      case 'addMeal':
        this.addMeal(arg);
        break;
      case 'updateItem':
        this.updateItem(arg);
        break;
      case 'addItem':
        this.addItem(arg);
        break;
      case 'deleteItem':
        this.deleteItem(arg);
        break;
      case 'deleteMeal':
        this.deleteMeal(arg);
        break;
      case 'water':
        this.addWater(arg);
        break;
      case 'resetWater':
        this.resetWater(arg);
        break;
      case 'weight':
        this.addWeight(arg);
        break;
      case 'get':
        break;
      default:
        throw Error('未知操作');
    }
    return this.get();
  }

  snapshot() {
    return JSON.parse(JSON.stringify(this.data));
  }
}

module.exports = { DietEngine, DEF_PROFILE, DEF_SETTINGS, SLOTS, SLOT_CN, SLOT_ICON, NUTRIENT_META, MICRO, dayKey, nutrientOf, sumItems };
