/**
 * 看图识别：只回答「这是什么、大概多少克」，不许算热量。
 * 抽成独立模块，方便用假接口做回归（tests/diet-vision.test.js）。
 */

const PROMPT = `看这张餐食照片，结合用户描述，只输出 JSON，不要解释。

用户描述：「{{hint}}」（为空则写「无」）

{"slot":"breakfast|lunch|dinner|snack","items":[{"name":"食物名","grams":0,"confidence":0}]}

规则：
1. 用户描述优先：他说是「黄焖鸡米饭」，就按这个拆，不要自己改名
2. 描述里给了份量（半碗 / 一个 / 两串 / 小份）时，按描述换算克数
3. 描述和图明显矛盾时，仍按描述，confidence 给 0.4
4. 没描述时才完全靠视觉：先找参照物（碗/盘/手掌/筷子）估体积，再按密度折算
5. 红烧 / 油炸 / 干锅类，额外列一项「烹调油」（10~20g）
6. 看不出是什么就别编，confidence 给 0.3
7. 不要输出热量、蛋白质等任何营养数值`;

function visionEndpoint(cfg) {
  const base = String(cfg.visionBaseUrl || cfg.baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw Error('还没填接口地址');
  return /\/chat\/completions$/i.test(base) ? base : base + '/chat/completions';
}

function visionModel(cfg) {
  const m = String(cfg.visionModel || '').trim();
  if (m) return m;
  // DeepSeek 的看图模型；别家必须自己填
  if (/deepseek/i.test(String(cfg.visionBaseUrl || cfg.baseUrl || ''))) return 'deepseek-flash';
  throw Error('还没填视觉模型（设置 → 答题 → 截图答题）');
}

function pointsOf(prompt, hint) {
  return String(prompt).replace('{{hint}}', String(hint || '无').replace(/"/g, ''));
}

function parseJson(text) {
  let s = String(text || '').trim();
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw Error('模型没按格式回');
  return JSON.parse(s.slice(a, b + 1));
}

/**
 * @param {{image:string, hint?:string, cfg:object, fetchImpl?:Function, timeoutMs?:number}} o
 * @returns {Promise<{slot:string, items:Array<{name:string,grams:number,confidence:number}>}>}
 */
async function analyzePhoto({ image, hint = '', cfg = {}, fetchImpl = fetch, timeoutMs = 45000 } = {}) {
  if (!/^data:image\//i.test(String(image || ''))) throw Error('图片读不出来，重新粘一次');
  const apiKey = String(cfg.visionApiKey || cfg.apiKey || '').trim();
  if (!apiKey) throw Error('还没配 API Key');

  const res = await fetchImpl(visionEndpoint(cfg), {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({
      model: visionModel(cfg),
      temperature: 0,
      messages: [
        { role: 'system', content: pointsOf(PROMPT, hint) },
        {
          role: 'user',
          content: [
            { type: 'text', text: hint ? `补充描述：${hint}` : '请识别这顿饭。' },
            { type: 'image_url', image_url: { url: image, detail: 'high' } }
          ]
        }
      ]
    })
  });

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (json && json.error && (json.error.message || json.error.type)) || 'HTTP ' + res.status;
    throw Error(String(msg).slice(0, 140));
  }

  const content = json && json.choices && json.choices[0] && json.choices[0].message
    ? json.choices[0].message.content
    : '';
  const obj = parseJson(content);
  const items = (Array.isArray(obj.items) ? obj.items : [])
    .map((it) => ({
      name: String((it && it.name) || '').trim().slice(0, 24),
      grams: Math.max(1, Math.min(3000, Math.round(Number(it && it.grams) || 0))),
      confidence: Math.max(0, Math.min(1, Number(it && it.confidence) || 0))
    }))
    .filter((it) => it.name && it.grams > 0);

  if (!items.length) throw Error('图里没认出吃的，补一句「这是什么」再试');
  return {
    slot: ['breakfast', 'lunch', 'dinner', 'snack'].includes(obj.slot) ? obj.slot : '',
    items
  };
}

module.exports = { analyzePhoto, PROMPT, visionEndpoint, visionModel };
