/* 皮肤素材与白名单的一致性：主进程允许的每一款皮肤 / 每一张背景，
   前端都必须真的有对应实现，否则表现是「选了没反应」或「白块」。
   光看截图容易漏，这里逐条对账。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RENDERER = path.join(__dirname, '..', 'renderer');
const MAIN = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const HTML = fs.readFileSync(path.join(RENDERER, 'peer-panel.html'), 'utf8');

const pick = (name) => {
  const m = MAIN.match(new RegExp('const ' + name + ' = \\{([^}]*)\\}'));
  assert.ok(m, 'main.js 里找不到 ' + name);
  return [...m[1].matchAll(/"([a-z]+)":/g)].map((x) => x[1]);
};

test('主进程白名单里的每张背景都有壁纸文件，样式也引用了它', () => {
  const ids = pick('CHAT_BG_IDS');
  assert.ok(ids.length >= 5, '背景数量异常：' + ids.length);
  for (const id of ids) {
    const file = path.join(RENDERER, 'wallpapers', id + '.svg');
    assert.ok(fs.existsSync(file), '缺壁纸：wallpapers/' + id + '.svg');
    const svg = fs.readFileSync(file, 'utf8');
    assert.match(svg, /^<svg[\s>]/, id + '.svg 不是合法 SVG');
    assert.ok(svg.length > 300, id + '.svg 内容太少，可能被截断');
    assert.match(svg, /<\/svg>\s*$/, id + '.svg 没有正常闭合');
    /* 主背景变量 + 浮层缩略图，两处都要 */
    assert.ok(HTML.includes('url("./wallpapers/' + id + '.svg")'), '样式里没引用 ' + id + '.svg');
    assert.ok(HTML.includes('body[data-chatbg="' + id + '"]'), '缺 data-chatbg="' + id + '" 的主题变量');
  }
});

test('主进程白名单里的每款皮肤都有样式', () => {
  const ids = pick('CHAT_SKINS');
  assert.ok(ids.length >= 5, '皮肤数量异常：' + ids.length);
  for (const id of ids) {
    /* plain 是基础样式，没有单独的 data-bubble 规则 */
    if (id === 'plain') continue;
    assert.ok(HTML.includes('[data-bubble="' + id + '"]'), '缺皮肤样式：' + id);
  }
  /* 猫狗靠插画区分，素材必须真的被引用 */
  for (const id of ['cat', 'dog']) {
    assert.ok(HTML.includes('skins/' + id + '-head.svg'), id + ' 皮肤没有引用自己的插画');
  }
});

test('样式里引用到的每个素材都存在且是有效 SVG', () => {
  const refs = [...HTML.matchAll(/url\(\s*['\"]?\.\/((?:skins|wallpapers)\/[\w-]+\.svg)/g)].map((m) => m[1]);
  assert.ok(refs.length >= 6, '引用到的素材太少：' + refs.length);
  for (const rel of new Set(refs)) {
    const p = path.join(RENDERER, rel);
    assert.ok(fs.existsSync(p), '引用了不存在的素材：' + rel);
    const svg = fs.readFileSync(p, 'utf8');
    assert.match(svg, /^<svg[\s>]/, rel + ' 以 <svg 开头');
    assert.match(svg, /viewBox="0 0 \d+ \d+"/, rel + ' 要有 viewBox');
    assert.match(svg, /<\/svg>\s*$/, rel + ' 要正常闭合');
  }
});
