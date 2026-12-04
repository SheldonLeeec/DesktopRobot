const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DietEngine } = require('../diet-engine');
const { parseMeal } = require('../diet-parse');

const AT = new Date('2026-11-05T20:00:00').getTime();
const now = () => AT;
const mk = (profile) => new DietEngine({ profile }, now);

test('BMR/TDEE 用 Mifflin-St Jeor，缺口按设置扣', () => {
  const e = mk({ sex: 'male', birthYear: 1996, heightCm: 175, weightKg: 70, activity: 1.375, deficit: 500 });
  const t = e.targets();
  assert.equal(t.bmr, Math.round(10 * 70 + 6.25 * 175 - 5 * 30 + 5));
  assert.equal(t.tdee, Math.round(t.bmr * 1.375));
  assert.equal(t.kcal, t.tdee - 500);
  assert.equal(t.deficit, 500);
});

test('女性摄入不低于 1200，男性不低于 1500', () => {
  const f = mk({ sex: 'female', birthYear: 1996, heightCm: 150, weightKg: 45, activity: 1.2, deficit: 500 });
  const ft = f.targets();
  assert.equal(ft.kcal, 1200);
  assert.ok(ft.warnings.some((w) => w.includes('1200')));

  const m = mk({ sex: 'male', birthYear: 1996, heightCm: 160, weightKg: 50, activity: 1.2, deficit: 750 });
  const mt = m.targets();
  assert.equal(mt.kcal, 1500);
});

test('BMI 低于 18.5 不设缺口，只维持', () => {
  const e = mk({ sex: 'female', birthYear: 1996, heightCm: 170, weightKg: 45, activity: 1.375, deficit: 500 });
  const t = e.targets();
  assert.equal(t.deficit, 0);
  assert.equal(t.kcal, t.tdee);
  assert.ok(t.warnings.some((w) => w.includes('BMI')));
});

test('未成年人不设缺口', () => {
  const y = new Date(AT).getFullYear() - 16;
  const e = mk({ sex: 'male', birthYear: y, heightCm: 175, weightKg: 70, activity: 1.375, deficit: 500 });
  const t = e.targets();
  assert.equal(t.deficit, 0);
  assert.ok(t.warnings.some((w) => w.includes('未成年')));
});

test('减脂蛋白按 1.6g/kg 给，脂肪不低于 0.6g/kg', () => {
  const e = mk({ sex: 'male', birthYear: 1996, heightCm: 175, weightKg: 70, activity: 1.375, deficit: 500 });
  const t = e.targets();
  assert.equal(t.protein, 112);
  assert.ok(t.fat >= Math.round(70 * 0.6));
});

test('本地解析认得份量：一碗 / 两个 / 半碗', () => {
  const p = parseMeal('早饭一碗米饭，两个鸡蛋，半碗面条');
  assert.equal(p.slot, 'breakfast');
  const by = Object.fromEntries(p.items.map((i) => [i.name, i.grams]));
  assert.equal(by['米饭'], 200);
  assert.equal(by['鸡蛋'], 100);   // 一个 50g × 2
  assert.equal(by['面条'], 150);   // 一碗 300g × 0.5
  assert.ok(p.items.every((i) => i.assumed === false));
});

test('没说份量时用默认一份，并标成「估」', () => {
  const p = parseMeal('中午吃了牛肉面');
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].grams, 450);
  assert.equal(p.items[0].assumed, true);
  assert.ok(p.items[0].confidence < 0.6);
});

test('入账按库里的每 100g 算，不让模型算', () => {
  const e = mk({});
  const meal = e.addMeal({ slot: 'lunch', items: [{ name: '米饭', grams: 200 }] });
  assert.equal(meal.totals.kcal, 232);       // 116 × 2
  assert.equal(meal.totals.protein, 5.2);
  assert.equal(meal.items[0].source, 'db');
  assert.equal(meal.items[0].foodId, 'rice');
});

test('番茄炒蛋要算进蔬菜，不能当成 0 蔬菜', () => {
  const e = mk({});
  e.addMeal({ slot: 'lunch', items: [{ name: '番茄炒蛋', grams: 250 }] });
  const s = e.summary();
  assert.ok(s.nutrition.veg > 100, `veg=${s.nutrition.veg}`);
});

test('热量吃够但蛋白纤维空：判成空热量日', () => {
  const e = mk({});
  e.addMeal({ slot: 'snack', items: [
    { name: '奶茶', grams: 500 },
    { name: '面包', grams: 140 },
    { name: '方便面', grams: 200 }
  ] });
  const s = e.summary();
  // 热量已经到了目标的 85% 以上（但还没超），营养却是空的
  assert.equal(s.energy.status, 'ok');
  assert.equal(s.nutrition.emptyCalorie, true);
  assert.ok(s.nutrition.emptyHits.includes('protein'));
  assert.ok(s.nutrition.score < 60);
});

test('三餐吃对：不算空热量，缺项会指出具体营养素', () => {
  const e = mk({});
  e.addMeal({ slot: 'breakfast', items: [{ name: '燕麦片', grams: 40 }, { name: '牛奶', grams: 250 }] });
  e.addMeal({ slot: 'lunch', items: [{ name: '米饭', grams: 200 }, { name: '鸡胸肉', grams: 150 }, { name: '西兰花', grams: 200 }] });
  e.addMeal({ slot: 'dinner', items: [{ name: '红薯', grams: 200 }, { name: '鲈鱼', grams: 200 }, { name: '菠菜', grams: 200 }] });
  const s = e.summary();
  assert.equal(s.nutrition.emptyCalorie, false);
  assert.ok(s.nutrition.rows.protein.pct > 0.8);
  assert.ok(Array.isArray(s.nutrition.missing));
});

test('改份量后总数跟着重算', () => {
  const e = mk({});
  const meal = e.addMeal({ slot: 'lunch', items: [{ name: '米饭', grams: 200 }] });
  e.updateItem({ mealId: meal.id, index: 0, grams: 100 });
  const fresh = e.data.meals[0];
  assert.equal(fresh.items[0].grams, 100);
  assert.equal(fresh.totals.kcal, 116);
});

test('补一勺油 = 约 90 kcal', () => {
  const e = mk({});
  const meal = e.addMeal({ slot: 'lunch', items: [{ name: '米饭', grams: 200 }] });
  e.addItem({ mealId: meal.id, name: '烹调油', grams: 10 });
  assert.equal(e.data.meals[0].totals.kcal, 232 + 90);
  assert.ok(e.data.meals[0].totals.fat > 10);
});

test('喝水累计，删除一顿后汇总归零', () => {
  const e = mk({});
  e.addWater({ ml: 200 });
  e.addWater({ ml: 300 });
  let s = e.summary();
  assert.equal(s.nutrition.water, 500);

  const meal = e.addMeal({ slot: 'lunch', items: [{ name: '米饭', grams: 200 }] });
  e.deleteMeal({ id: meal.id });
  s = e.summary();
  assert.equal(s.energy.intake, 0);
  assert.equal(s.nutrition.water, 500);
});

test('同一天体重覆盖而不是累加', () => {
  const e = mk({});
  e.addWeight({ kg: 70.2 });
  e.addWeight({ kg: 69.8 });
  assert.equal(e.data.weights.length, 1);
  assert.equal(e.data.profile.weightKg, 69.8);
});

const at = (s) => new Date(s).getTime();

test('上午没喝水会提醒，90 分钟内不重复', () => {
  const e = mk({});
  const first = e.dueDietReminders(at('2026-11-05T10:00:00'));
  assert.ok(first.some((r) => r.kind.startsWith('water')), JSON.stringify(first));
  const again = e.dueDietReminders(at('2026-11-05T10:30:00'));
  assert.equal(again.filter((r) => r.kind.startsWith('water')).length, 0);
});

test('静默时段不打扰', () => {
  const e = mk({});
  assert.deepEqual(e.dueDietReminders(at('2026-11-05T23:30:00')), []);
});

test('下午提醒水果；营养类一天只发一条', () => {
  const e = mk({});
  const d = e.dueDietReminders(at('2026-11-05T16:30:00'));
  assert.ok(d.some((r) => r.kind === 'fruit'), JSON.stringify(d));
  const later = e.dueDietReminders(at('2026-11-05T19:00:00'));
  const kinds = later.map((r) => r.kind);
  assert.equal(kinds.filter((k) => ['fruit', 'veg', 'protein', 'empty', 'daily', 'micro'].includes(k)).length, 0);
});

test('晚上热量够但营养空：先报空热量，不再报蛋白', () => {
  const e = mk({});
  e.addMeal({ slot: 'snack', items: [{ name: '奶茶', grams: 500 }, { name: '面包', grams: 140 }, { name: '方便面', grams: 200 }] });
  const d = e.dueDietReminders(at('2026-11-05T19:00:00'));
  const kinds = d.map((r) => r.kind);
  assert.ok(kinds.includes('empty'), kinds.join(','));
  assert.ok(!kinds.includes('protein'));
});

test('当天提醒条数到上限就不再发', () => {
  const e = mk({});
  e.data.settings.dailyCap = 1;
  e.data.sentKeys = ['2026-11-05|log-breakfast'];
  assert.deepEqual(e.dueDietReminders(at('2026-11-05T19:00:00')), []);
});

test('周报：7 天平均、热量达标天数、蛋白不足会点名', () => {
  const e = mk({});
  for (const d of ['2026-11-03', '2026-11-04', '2026-11-05']) {
    e.addMeal({ date: d, at: new Date(d + 'T12:00:00').getTime(), slot: 'lunch', items: [{ name: '烹调油', grams: 200 }] });
  }
  const w = e.weekly(7);
  assert.equal(w.logged, 3);
  assert.equal(w.avgIntake, 1798);      // 899 × 2
  assert.equal(w.onTarget, 3);          // 1798 落在目标 ±5%
  assert.equal(w.proteinDays, 0);
  assert.match(w.advice, /蛋白/);
  assert.equal(w.days.length, 7);
});

test('周报带上体重趋势：一周 -0.5kg', () => {
  const e = mk({});
  e.addWeight({ kg: 70, date: '2026-10-30' });
  e.addWeight({ kg: 69.5, date: '2026-11-05' });
  const w = e.weekly(7);
  assert.equal(w.weight.deltaKg, -0.5);
  assert.equal(w.weight.days, 6);
});

test('16:8：第一顿开启窗口，8 小时后关窗', () => {
  let t = at('2026-11-05T12:10:00');
  const e = new DietEngine({ settings: { fastPlan: '16:8' } }, () => t);
  assert.equal(e.summary().fasting.state, 'waiting');

  e.addMeal({ at: t, slot: 'lunch', items: [{ name: '米饭', grams: 150 }] });
  let f = e.summary().fasting;
  assert.equal(f.state, 'open');
  assert.equal(f.startLabel, '12:10');
  assert.equal(f.endLabel, '20:10');
  assert.equal(Math.round(f.leftMs / 60000), 480);

  t = at('2026-11-05T20:15:00');
  f = e.summary().fasting;
  assert.equal(f.state, 'closed');
  assert.equal(f.leftMs, 0);
});

test('16:8：窗口快关与刚关各提醒一次，且不再催早餐', () => {
  let t = at('2026-11-05T12:10:00');
  const e = new DietEngine({ settings: { fastPlan: '16:8', quietFrom: '23:00', quietTo: '06:00' } }, () => t);
  e.addMeal({ at: t, slot: 'lunch', items: [{ name: '米饭', grams: 150 }] });

  t = at('2026-11-05T19:50:00');
  const soon = e.dueDietReminders(t);
  assert.ok(soon.some((r) => r.kind === 'fast-soon' && /20 分钟/.test(r.title)), JSON.stringify(soon));

  t = at('2026-11-05T20:15:00');
  e.data.sentKeys = [];
  const closed = e.dueDietReminders(t);
  assert.ok(closed.some((r) => r.kind === 'fast-end' && /不能再吃/.test(r.title)), JSON.stringify(closed));

  const t2 = at('2026-11-06T09:45:00');
  const e2 = new DietEngine({ settings: { fastPlan: '16:8' } }, () => t2);
  const due = e2.dueDietReminders(t2);
  assert.equal(due.some((r) => /breakfast/.test(r.kind)), false);
});

test('16:8 关掉后 summary 不再带窗口', () => {
  const e = mk({});
  assert.equal(e.summary().fasting.on, false);
});

/* ---------------- 营养成分表 / 每 100g / 覆盖值 ---------------- */

test('图里有营养成分表：按标签算，不按库里那条通用值算', () => {
  const e = mk({});
  const m = e.addMeal({
    items: [{ name: '牛奶', grams: 250, basis: 'label', label: { servingG: 250, kcal: 160, protein: 8, fat: 5, carb: 24 } }]
  });
  assert.equal(m.totals.kcal, 160);      // 库里牛奶是 54/100g = 135，标签更可信
  assert.equal(m.items[0].source, 'label');
  assert.equal(m.items[0].protein, 8);
});

test('标签按「每份」换算：30g 一份 120kcal，喝 50g 就是 200', () => {
  const e = mk({});
  const m = e.addMeal({
    items: [{ name: '乳清蛋白粉', grams: 50, basis: 'label', label: { servingG: 30, kcal: 120, protein: 24, fat: 1.5, carb: 3 } }]
  });
  assert.equal(m.totals.kcal, 200);
  assert.equal(m.totals.protein, 40);
});

test('只标了千焦也能算：180kJ/100g × 250g ≈ 108kcal', () => {
  const e = mk({});
  const m = e.addMeal({ items: [{ name: '某能量饮料', grams: 250, per100: { kj: 180 } }] });
  assert.ok(Math.abs(m.totals.kcal - 108) <= 1, `kcal=${m.totals.kcal}`);
});

test('你直接说「这顿 50 大卡」：按 50 记，不按估的记', () => {
  const e = mk({});
  const m = e.addMeal({ items: [{ name: '米饭', grams: 200 }], kcalOverride: 50 });
  assert.equal(m.totals.kcal, 50);
  assert.equal(m.override, 50);
  assert.equal(e.summary().energy.intake, 50);
});

test('蛋白粉不再被当成蛋清：50g 是 190kcal / 39g 蛋白', () => {
  const e = mk({});
  const m = e.addMeal({ items: [{ name: '蛋白粉', grams: 50 }] });
  assert.equal(m.items[0].foodId, 'whey');
  assert.equal(m.totals.kcal, 190);
  assert.equal(m.totals.protein, 39);
});

test('名字只是「像」库里的，用模型给的每 100g，不要硬套别人的数', () => {
  const e = mk({});
  const m = e.addMeal({
    items: [{
      name: '牛肉厚蛋全麦三明治', grams: 470,
      per100: { kcal: 187, protein: 12.5, fat: 7.2, carb: 19.1, fiber: 2.4 }
    }]
  });
  assert.ok(Math.abs(m.totals.kcal - 879) <= 2, `kcal=${m.totals.kcal}`);
  assert.equal(m.items[0].source, 'llm');
  assert.notEqual(m.items[0].foodId, 'sandwich');
});

test('估过一次就记住：同名再记直接复用，不用再问模型', () => {
  const e = mk({});
  const first = e.addMeal({ items: [{ name: '私房减脂餐', grams: 200, per100: { kcal: 150, protein: 10, fat: 5, carb: 15 } }] });
  assert.equal(first.totals.kcal, 300);
  const again = e.addMeal({ items: [{ name: '私房减脂餐', grams: 200 }] });
  assert.equal(again.totals.kcal, 300);
  assert.equal(again.items[0].source, 'cache');
});

test('能量和宏量对不上会标出来，不装作是对的', () => {
  const e = mk({});
  const m = e.addMeal({
    items: [{ name: '某代餐棒', grams: 60, basis: 'label', label: { servingG: 60, kcal: 100, protein: 20, fat: 10, carb: 30 } }]
  });
  assert.ok(typeof m.items[0].check === 'number', 'should flag mismatch');
  assert.ok(m.items[0].check > 15);
});

test('标签来源的条目改份量，仍然按标签的每 100g 重算', () => {
  const e = mk({});
  const m = e.addMeal({
    items: [{ name: '乳清蛋白粉', grams: 50, basis: 'label', label: { servingG: 30, kcal: 120, protein: 24 } }]
  });
  e.updateItem({ mealId: m.id, index: 0, grams: 100 });
  assert.equal(e.data.meals[0].totals.kcal, 400);
  assert.equal(e.data.meals[0].items[0].source, 'label');
});

test('复合名不拆：草莓牛奶是一条，不是草莓 + 牛奶', () => {
  const p = parseMeal('早饭一杯草莓牛奶');
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].name, '草莓牛奶');

  const e = mk({});
  const m = e.addMeal({ items: p.items });
  assert.equal(m.totals.kcal, 155);      // 62/100g × 250g
});

test('份量写名字后面也认：蛋白粉30克', () => {
  assert.equal(parseMeal('蛋白粉30克').items[0].grams, 30);
  assert.equal(parseMeal('一杯蛋白粉 30克').items[0].grams, 30);
  assert.equal(parseMeal('喝了50克蛋白粉').items[0].grams, 50);
});

/* ---------------- 一句话点多个菜 ---------------- */

test('一句话点三个菜：认得几个不重要，没认出的必须交给模型', () => {
  const p = parseMeal('一份咖喱面包鸡，两碗米饭，一份冬阴功汤');
  // 「面包」不能从「咖喱面包鸡」里被拆出来顶数
  assert.ok(!p.items.some((i) => i.name === '面包'), JSON.stringify(p.items));
  assert.equal(p.unexplained, true, '剩下「冬阴功汤」没认出来，必须触发模型');
  assert.match(p.leftover, /冬阴功/);
});

test('复合菜名不再被词根抢走：咖喱面包鸡 ≠ 面包', () => {
  const p = parseMeal('一份咖喱面包鸡');
  assert.equal(p.items.length, 0);
  assert.equal(p.unexplained, true);
});

test('连接词和单位不会把正常句子误判成「没认出来」', () => {
  const p = parseMeal('米饭和面条');
  assert.equal(p.items.length, 2);
  assert.equal(p.unexplained, false);
  assert.equal(parseMeal('喝了50克蛋白粉').unexplained, false);
  assert.equal(parseMeal('早饭一碗米饭，两个鸡蛋，半碗面条').unexplained, false);
});

/* ---------------- 提醒开关：每一个都必须真的挡住发送 ---------------- */

/* 把除 keep 以外的提醒全部关掉，只留要测的那一条 */
const only = (keep, nowFn) => {
  const s = {
    remindWater: false, remindFruit: false, remindVeg: false,
    remindProtein: false, remindLog: false, remindEmptyCalorie: false,
    remindDaily: false, remindMicro: false
  };
  for (const k of keep) s[k] = true;
  return new DietEngine({ settings: s }, nowFn || now);
};

test('饭点记录提醒：关掉之后早/午/晚都不再催', () => {
  for (const [hm, kind] of [['09:40', 'log-breakfast'], ['13:40', 'log-lunch'], ['20:10', 'log-dinner']]) {
    const on = only(['remindLog']);
    assert.ok(on.dueDietReminders(at('2026-11-05T' + hm + ':00')).some((r) => r.kind === kind),
      kind + ' 应该提醒');

    const off = only(['remindLog']);
    off.data.settings.remindLog = false;
    const due = off.dueDietReminders(at('2026-11-05T' + hm + ':00'));
    assert.ok(!due.some((r) => r.kind.startsWith('log-')), '关了还催 ' + kind + '：' + JSON.stringify(due));
  }
});

test('饮食提醒总开关：一条都不发', () => {
  const e = new DietEngine({ settings: { remindDiet: false } }, now);
  for (const t of ['2026-11-05T09:40:00', '2026-11-05T13:40:00', '2026-11-05T20:10:00', '2026-11-05T21:10:00']) {
    assert.deepEqual(e.dueDietReminders(at(t)), [], t + ' 应该完全安静');
  }
  /* 记录本身不受影响：关掉提醒照样能记 */
  e.addMeal({ slot: 'dinner', items: [{ name: '米饭', grams: 150 }] });
  assert.equal(e.summary().meals.length, 1);
});

test('空热量提醒：单独可关', () => {
  const make = (on) => {
    const e = only(['remindEmptyCalorie']);
    e.data.settings.remindEmptyCalorie = on;
    e.addMeal({ slot: 'snack', items: [{ name: '奶茶', grams: 500 }, { name: '面包', grams: 140 }, { name: '方便面', grams: 200 }] });
    return e.dueDietReminders(at('2026-11-05T19:00:00')).map((r) => r.kind);
  };
  assert.ok(make(true).includes('empty'), '开着应该报空热量');
  assert.ok(!make(false).includes('empty'), '关了不该报空热量');
});

test('营养日报：单独可关', () => {
  const due = (on) => {
    const e = only(['remindDaily']);
    e.data.settings.remindDaily = on;
    return e.dueDietReminders(at('2026-11-05T20:45:00')).map((r) => r.kind);
  };
  assert.ok(due(true).includes('daily'), '开着应该有营养日报：' + due(true));
  assert.deepEqual(due(false), [], '关了应该一条都没有');
});

test('微量营养提醒：单独可关', () => {
  const due = (on) => {
    const e = only(['remindMicro']);
    e.data.settings.remindMicro = on;
    return e.dueDietReminders(at('2026-11-05T21:10:00')).map((r) => r.kind);
  };
  assert.ok(due(true).includes('micro'), '开着应该有微量提醒：' + due(true));
  assert.deepEqual(due(false), [], '关了应该一条都没有');
});

test('老的 diet-state 没有新字段：按默认开着处理', () => {
  /* 0.29.x 之前存的 settings 里没有 remindDiet / remindDaily */
  const e = new DietEngine({ settings: { remindLog: true } }, now);
  assert.equal(e.data.settings.remindDiet, true);
  assert.equal(e.data.settings.remindDaily, true);
  assert.ok(e.dueDietReminders(at('2026-11-05T20:10:00')).length > 0);
});

test('settings 命令能写入新开关（总开关 / 日报）', () => {
  const e = mk({});
  e.command('settings', { remindDiet: false, remindDaily: false });
  assert.equal(e.data.settings.remindDiet, false);
  assert.equal(e.data.settings.remindDaily, false);
  assert.deepEqual(e.dueDietReminders(at('2026-11-05T20:10:00')), []);
});
