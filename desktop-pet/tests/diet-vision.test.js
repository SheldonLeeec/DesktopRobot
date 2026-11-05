const { test } = require('node:test');
const assert = require('node:assert/strict');
const { analyzePhoto } = require('../diet-vision');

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
