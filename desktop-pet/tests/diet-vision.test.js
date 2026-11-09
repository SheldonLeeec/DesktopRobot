const { test } = require('node:test');
const assert = require('node:assert/strict');
const { analyzePhoto, PROMPT } = require('../diet-vision');

const IMG = 'data:image/png;base64,iVBORw0KGgo=';

function fakeFetch(reply) {
  const calls = [];
  const fn = async (url, opt) => {
    calls.push({ url, opt });
    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: typeof reply === 'string' ? reply : JSON.stringify(reply) } }]
      })
    };
  };
  fn.calls = calls;
  return fn;
}

test('看图请求：带上图片、描述和 deepseek 默认视觉模型', async () => {
  const f = fakeFetch({ slot: 'lunch', items: [{ name: '黄焖鸡米饭', grams: 400, confidence: 0.8 }] });
  const r = await analyzePhoto({
    image: IMG,
    hint: '黄焖鸡米饭，米饭吃了一半',
    cfg: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-test' },
    fetchImpl: f
  });

  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0].url, /\/chat\/completions$/);
  const body = JSON.parse(f.calls[0].opt.body);
  assert.equal(body.model, 'deepseek-flash');
  assert.match(body.messages[0].content, /黄焖鸡米饭/);
  const parts = body.messages[1].content;
  assert.equal(parts[1].type, 'image_url');
  assert.equal(parts[1].image_url.url, IMG);
  assert.equal(r.slot, 'lunch');
  assert.equal(r.items[0].grams, 400);
});

test('模型回了代码块也能解析', async () => {
  const f = fakeFetch('```json\n{"slot":"dinner","items":[{"name":"米饭","grams":200}]}\n```');
  const r = await analyzePhoto({ image: IMG, cfg: { apiKey: 'k', visionBaseUrl: 'https://x/v1', visionModel: 'v' }, fetchImpl: f });
  assert.equal(r.slot, 'dinner');
  assert.equal(r.items.length, 1);
});

test('没配 Key / 没填模型 / 图不对，都要说清楚', async () => {
  await assert.rejects(() => analyzePhoto({ image: IMG, cfg: {} }), /API Key/);
  await assert.rejects(
    () => analyzePhoto({ image: IMG, cfg: { apiKey: 'k', baseUrl: 'https://api.openai.com/v1' }, fetchImpl: fakeFetch({}) }),
    /视觉模型/
  );
  await assert.rejects(() => analyzePhoto({ image: 'http://x/a.png', cfg: { apiKey: 'k' } }), /图片/);
});

test('图里没认出东西时明确报错，不返回空餐', async () => {
  const f = fakeFetch({ slot: 'lunch', items: [] });
  await assert.rejects(
    () => analyzePhoto({ image: IMG, cfg: { apiKey: 'k', baseUrl: 'https://api.deepseek.com/v1' }, fetchImpl: f }),
    /没认出/
  );
});

test('提示词里写了「两半 vs 两份」要靠馅料镜像来判断', () => {
  assert.match(PROMPT, /镜像/);
  assert.match(PROMPT, /面包片数按单份记/);
});

test('营养成分表、构成、配料原样带出来，不在这一层算', async () => {
  const f = fakeFetch({
    slot: 'lunch',
    kcalGiven: 0,
    items: [{
      name: '乳清蛋白粉',
      grams: 50,
      basis: 'label',
      label: { servingG: 30, kcal: 120, protein: 24, fat: 1.5, carb: 3 },
      structure: [{ part: '乳清蛋白', count: '2勺', grams: 50 }],
      ingredients: '乳清蛋白粉、可可粉、三氯蔗糖',
      confidence: 0.9,
      uncertain: ['有没有加牛奶']
    }]
  });
  const r = await analyzePhoto({
    image: IMG,
    hint: '喝了 50 克蛋白粉',
    cfg: { apiKey: 'k', visionBaseUrl: 'https://api.deepseek.com/v1' },
    fetchImpl: f
  });

  const it = r.items[0];
  assert.equal(it.basis, 'label');
  assert.equal(it.label.servingG, 30);
  assert.equal(it.label.kcal, 120);
  assert.equal(it.structure[0].part, '乳清蛋白');
  assert.match(it.ingredients, /乳清蛋白粉/);
  assert.equal(it.uncertain[0], '有没有加牛奶');
  // 这一层不许出现算好的总热量
  assert.equal(it.kcal, undefined);
});

test('用户明说整餐热量时，kcalGiven 透传给引擎', async () => {
  const f = fakeFetch({ slot: 'snack', kcalGiven: 50, items: [{ name: '蛋白棒', grams: 40, per100: { kcal: 380, protein: 30 } }] });
  const r = await analyzePhoto({ image: IMG, cfg: { apiKey: 'k', baseUrl: 'https://api.deepseek.com/v1' }, fetchImpl: f });
  assert.equal(r.kcalGiven, 50);
});

test('只给了千焦就留着 kj，不在这层换算', async () => {
  const f = fakeFetch({ items: [{ name: '某饮料', grams: 250, basis: 'label', label: { servingG: 250, kj: 450 } }] });
  const r = await analyzePhoto({ image: IMG, cfg: { apiKey: 'k', baseUrl: 'https://api.deepseek.com/v1' }, fetchImpl: f });
  assert.equal(r.items[0].label.kj, 450);
  assert.equal(r.items[0].label.kcal, undefined);
});
