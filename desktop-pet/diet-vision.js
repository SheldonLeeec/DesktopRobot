/**
 * 看图识别：模型只负责「看到什么、多少克、标签写了什么」，
 * 乘法和单位换算一律在 diet-engine 里做。
 *
 * 和旧版的区别：允许输出营养成分表（label）和每 100g 估值（per100），
 * 也允许输出结构拆解（structure），这样份量才是可辩护的、可修改的。
 * 抽成独立模块，方便用假接口做回归（tests/diet-vision.test.js）。
 */

const PROMPT = `看这张照片（可能是餐食、包装食品或营养成分表），结合用户描述，只输出 JSON，不要解释。

用户描述：「{{hint}}」（为空则写「无」）

{"slot":"breakfast|lunch|dinner|snack","kcalGiven":0,"items":[{
  "name":"食物名","grams":0,"basis":"label|estimate",
  "structure":[{"part":"全麦吐司","count":"3片","grams":95}],
  "label":{"servingG":0,"kcal":0,"kj":0,"protein":0,"fat":0,"carb":0,"fiber":0},
  "per100":{"kcal":0,"protein":0,"fat":0,"carb":0,"fiber":0,"ca":0,"fe":0,"zn":0,"va":0,"vc":0,"k":0},
  "ingredients":"配料表原文","confidence":0,"uncertain":["看不清的地方"]
}]}

规则：
1. 用户描述优先：他说是「黄焖鸡米饭」就按这个拆，不要自己改名。
2. 份量先看结构。两块三明治要先判断是「两个独立的三明治」还是「一个切成两半」：
   两块馅料的上下顺序相反（互为镜像）= 同一个切开的，面包片数按单份记；
   顺序相同才算两份。structure 里写清片数 / 层数 / 克数，这是 grams 的依据。
3. 复合名整串保留：「草莓牛奶」不要拆成草莓 + 牛奶，「牛肉厚蛋全麦三明治」不要拆成面包 + 蛋 + 牛肉，
   「咖喱面包鸡」是一道菜，不要拆成面包 + 咖喱鸡。要拆只用 structure 拆，不要拆成多条 items。
4. 图里有营养成分表就照抄进 label（每份多少克、能量、蛋白、脂肪、碳水），basis 写 "label"；
   只标了千焦就填 kj，不要自己换算。没有标签才自己估 per100，basis 写 "estimate"。
5. label 和 per100 二选一，不要同时编。
6. 沙拉酱、黄油、烹调油这类看不见的要单独列一项，或者写进 uncertain。
7. 看不出是什么就写进 uncertain，confidence 给 0.3，不要编。
8. 不要输出整餐总热量。只有用户明确说了「这顿 200 大卡」时，才填 kcalGiven。
9. 描述和图明显矛盾时仍按描述算，confidence 给 0.4。`;

const NUM_KEYS = ['kcal', 'kj', 'protein', 'fat', 'carb', 'fiber', 'ca', 'fe', 'zn', 'va', 'vc', 'k'];
const P100_KEYS = NUM_KEYS.filter((k) => k !== 'kj');

const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0));

function pickNums(o, keys) {
  if (!o || typeof o !== 'object') return null;
  const out = {};
  let any = false;
  for (const k of keys) {
    const n = Number(o[k]);
    if (Number.isFinite(n) && n >= 0) {
      out[k] = n;
      any = true;
    }
  }
  return any ? out : null;
}

function pickLabel(o) {
  if (!o || typeof o !== 'object') return null;
  const nums = pickNums(o, NUM_KEYS);
  if (!nums) return null;
  if (!(Number(nums.kcal) > 0) && !(Number(nums.kj) > 0)) return null;
  const servingG = Number(o.servingG);
  if (servingG > 0) nums.servingG = servingG;
  return nums;
}

/**
 * 把模型返回的 items 收拾成引擎认识的形状。文字模型和视觉模型共用。
 * @param {Array} arr
 * @returns {Array<{name,grams,confidence,basis,label?,per100?,structure?,ingredients?,uncertain?}>}
 */
function normalizeItems(arr) {
  return (Array.isArray(arr) ? arr : [])
    .map((raw) => {
      const o = raw || {};
      const name = String(o.name || '').trim().slice(0, 24);
      const grams = Math.max(1, Math.min(3000, Math.round(Number(o.grams) || 0)));
      if (!name || !grams) return null;

      const item = {
        name,
        grams,
        confidence: clamp01(o.confidence),
        basis: 'estimate'
      };

      const label = pickLabel(o.label);
      const per100 = pickNums(o.per100, P100_KEYS);
      if (label) {
        item.label = label;
        item.basis = 'label';
      } else if (per100) {
        item.per100 = per100;
      }

      if (Array.isArray(o.structure)) {
        const st = o.structure
          .slice(0, 8)
          .map((s) => ({
            part: String((s && s.part) || '').trim().slice(0, 16),
            count: String((s && s.count) || '').trim().slice(0, 10),
            grams: Math.max(0, Math.min(3000, Math.round(Number(s && s.grams) || 0)))
          }))
          .filter((s) => s.part);
        if (st.length) item.structure = st;
      }
      if (o.ingredients) item.ingredients = String(o.ingredients).trim().slice(0, 160);
      if (Array.isArray(o.uncertain)) {
        const un = o.uncertain.map((x) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 4);
        if (un.length) item.uncertain = un;
      }
      return item;
    })
    .filter(Boolean);
}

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
 * @returns {Promise<{slot:string, items:Array, kcalGiven:number}>}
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
  const items = normalizeItems(obj.items);

  if (!items.length) throw Error('图里没认出吃的，补一句「这是什么」再试');
  const given = Math.round(Number(obj.kcalGiven) || 0);
  return {
    slot: ['breakfast', 'lunch', 'dinner', 'snack'].includes(obj.slot) ? obj.slot : '',
    items,
    kcalGiven: given > 0 && given < 20000 ? given : 0
  };
}

module.exports = { analyzePhoto, normalizeItems, PROMPT, visionEndpoint, visionModel };
