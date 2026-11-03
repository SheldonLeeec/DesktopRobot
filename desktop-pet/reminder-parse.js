/**
 * 把「明天九点提醒我交报告」这类中文句子解析成一个提醒。
 *
 * 纯函数、零依赖：不读时钟以外的任何东西，方便单测，也能在渲染层复用。
 * 只做一次性提醒，不处理「每天 / 每周」。
 */

const CN = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

/* 中文/阿拉伯数字 → number，支持 9 / 九 / 十一 / 二十三 */
function toNum(s) {
  const t = String(s == null ? '' : s).trim();
  if (!t) return NaN;
  if (/^\d+$/.test(t)) return Number(t);
  if (t === '半') return 0.5;
  if (t.length === 1) return t in CN ? CN[t] : NaN;
  const m = t.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
  if (m) return (m[1] ? CN[m[1]] : 1) * 10 + (m[2] ? CN[m[2]] : 0);
  return NaN;
}

function normalize(text) {
  return String(text == null ? '' : text)
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[：]/g, ':')
    .replace(/[\u3000\t\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function fmtWhen(date, now) {
  const d0 = startOfDay(now).getTime();
  const d1 = startOfDay(date).getTime();
  const diff = Math.round((d1 - d0) / DAY);
  const head =
    diff === 0 ? '今天' : diff === 1 ? '明天' : diff === 2 ? '后天' : diff === 3 ? '大后天' : `${date.getMonth() + 1}月${date.getDate()}日`;
  return `${head} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/* 去掉「提醒我」「别忘了」「吧」这类壳，剩下的当标题 */
function cleanTitle(text) {
  let t = String(text || '').replace(/\s+/g, ' ').trim();
  const LEAD = /^(?:请|麻烦|帮我|帮忙|给我|你|记得|别忘了|别忘记|提醒我|提醒一下|提醒|到时候|到点|要|该)\s*/;
  const TAIL = /[\s,，。.!！?？~～]*(?:吧|哦|啊|呀|哈|呢|嘛|提醒我|提醒|记得|到时候)?[\s,，。.!！?？~～]*$/;
  for (let i = 0; i < 4; i++) {
    const before = t;
    t = t.replace(LEAD, '').replace(TAIL, '').trim();
    if (t === before) break;
  }
  if (!t) return '';
  return t.slice(0, 40);
}

/**
 * @param {string} input 用户原话
 * @param {number} now 当前时间戳（可注入，便于测试）
 * @returns {{ok:true,title:string,dueAt:number,whenText:string,rolled:boolean}
 *          |{ok:false,reason:'empty'|'no-time'|'past',whenText?:string}}
 */
function parseReminder(input, now = Date.now()) {
  const raw = normalize(input);
  if (!raw) return { ok: false, reason: 'empty' };

  const base = new Date(now);
  const eaten = [];           // 命中的原文片段，最后从标题里剔除
  let rolled = false;
  let periodWord = '';        // 「明晚」「今晚」自带的时段

  /* ---------- 1. 相对时长：20分钟后 / 两个小时以后 / 半小时后 ---------- */
  const rel = raw.match(/(半|\d{1,3}|[一二两三四五六七八九十]{1,3})\s*个?\s*(分钟|分|小时|钟头)\s*(?:之?后|以后)/);
  if (rel) {
    const n = toNum(rel[1]);
    if (Number.isFinite(n) && n > 0) {
      const ms = n * (rel[2] === '小时' || rel[2] === '钟头' ? HOUR : 60000);
      if (ms <= 366 * DAY) {
        const dueAt = Math.ceil((now + ms) / 60000) * 60000;
        const mins = Math.round(ms / 60000);
        const whenText = mins < 60 ? `${mins} 分钟后` : ms % HOUR === 0 ? `${mins / 60} 小时后` : `${mins} 分钟后`;
        return {
          ok: true,
          title: cleanTitle(raw.replace(rel[0], ' ')) || '（未命名）',
          dueAt,
          whenText,
          rolled: false
        };
      }
    }
  }

  /* ---------- 2. 日期 ---------- */
  let day = null;             // Date，目标那天的 00:00
  let dayLabel = '';
  let explicitToday = false;
  let weekday = null;         // 0-6，周日=0

  const dateWords = [
    ['大后天', 3, ''],
    ['后天', 2, ''],
    ['明晚', 1, '晚上'],
    ['明早', 1, '早上'],
    ['明天', 1, ''],
    ['今晚', 0, '晚上'],
    ['今天', 0, '']
  ];
  for (const [word, offset, period] of dateWords) {
    if (raw.indexOf(word) >= 0) {
      day = startOfDay(new Date(base.getTime() + offset * DAY));
      dayLabel = word;
      explicitToday = offset === 0;
      eaten.push(word);
      if (period) periodWord = period;
      break;
    }
  }

  let weekPrefix = '';
  if (!day) {
    const wd = raw.match(/(下|这|本)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天1-7])/);
    if (wd) {
      const ch = wd[2];
      const target = ch === '日' || ch === '天' ? 0 : ch === '7' ? 0 : /^\d$/.test(ch) ? Number(ch) % 7 : '一二三四五六'.indexOf(ch) + 1;
      if (target >= 0 && target <= 6) {
        weekday = target;
        weekPrefix = wd[1] || '';
        const diff = (target - base.getDay() + 7) % 7;
        day = startOfDay(new Date(base.getTime() + diff * DAY));
        if (weekPrefix === '下') {
          day = startOfDay(new Date(day.getTime() + 7 * DAY));
          dayLabel = '下' + (ch === '天' ? '周日' : '周' + ch);
        } else {
          dayLabel = '周' + (ch === '天' ? '日' : ch);
        }
        eaten.push(wd[0]);
      }
    }
  }

  if (!day) {
    const md = raw.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/);
    if (md) {
      const mo = Number(md[1]);
      const da = Number(md[2]);
      if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
        const y = base.getFullYear();
        let d = new Date(y, mo - 1, da);
        if (d.getMonth() !== mo - 1) d = null;   // 2 月 31 日这类，忽略
        if (d) {
          day = startOfDay(d);
          dayLabel = `${mo}月${da}日`;
          eaten.push(md[0]);
        }
      }
    }
  }

  /* ---------- 3. 时刻 ---------- */
  const TIME_RE =
    /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|夜晚)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*(?::\s*(\d{1,2})|点\s*(半|一刻|三刻|整|(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*分?)?)/;
  const tm = raw.match(TIME_RE);
  let hour = null;
  let minute = 0;
  let period = periodWord;

  if (tm) {
    const h = toNum(tm[2]);
    let m = 0;
    if (tm[3] != null) m = toNum(tm[3]);
    else if (tm[4] === '半') m = 30;
    else if (tm[4] === '一刻') m = 15;
    else if (tm[4] === '三刻') m = 45;
    else if (tm[4] === '整') m = 0;
    else if (tm[5] != null) m = toNum(tm[5]);

    if (Number.isFinite(h) && h >= 0 && h <= 24 && Number.isFinite(m) && m >= 0 && m < 60) {
      hour = h;
      minute = m;
      if (tm[1]) period = tm[1];
      eaten.push(tm[0]);
    }
  }

  if (hour != null) {
    if (period === '凌晨') {
      // 0-6 原样
    } else if (period === '中午') {
      if (hour < 12 && hour > 0) hour += 12;
    } else if (period === '下午' || period === '傍晚') {
      if (hour < 12) hour += 12;
    } else if (period === '晚上' || period === '夜里' || period === '夜晚' || period === '今晚' || period === '明晚') {
      if (hour === 12) hour = 0;
      else if (hour < 12) hour += 12;
    }
    if (hour >= 24) hour = hour % 24;
  }

  /* ---------- 4. 只有日期 / 只有时刻 ---------- */
  if (!day && hour == null) return { ok: false, reason: 'no-time' };

  if (!day) {
    // 只有时刻：今天这个点已经过了就顺延到明天
    day = startOfDay(base);
    dayLabel = '今天';
    explicitToday = true;
    rolled = true;   // 待会儿判断是否需要顺延
  }

  if (hour == null) {
    hour = period === '下午' ? 14 : period === '晚上' || period === '夜里' ? 20 : period === '中午' ? 12 : period === '凌晨' ? 8 : 9;
    minute = 0;
  }

  const when = new Date(day);
  when.setHours(hour, minute, 0, 0);

  /* ---------- 5. 过去时间怎么办 ---------- */
  if (when.getTime() <= now) {
    if (!dayLabel || dayLabel === '今天' || explicitToday) {
      if (rolled && dayLabel === '今天' && hour != null && !eaten.some((x) => x === '今天' || x === '今晚')) {
        // 「9点」没说哪天，顺延到明天
        when.setDate(when.getDate() + 1);
        dayLabel = '明天';
      } else {
        return { ok: false, reason: 'past', whenText: fmtWhen(when, now) };
      }
    } else if (weekday != null) {
      when.setDate(when.getDate() + 7);
      dayLabel = '下周' + dayLabel.replace(/^下?周/, '周');
      rolled = true;
    } else {
      return { ok: false, reason: 'past', whenText: fmtWhen(when, now) };
    }
  }

  const dueAt = Math.floor(when.getTime() / 60000) * 60000;
  if (dueAt <= now) return { ok: false, reason: 'past', whenText: fmtWhen(when, now) };

  // 「下周三」这种用户明确说的，保留原话；其余用相对日期的说法
  const whenText = dayLabel && dayLabel.startsWith('下')
    ? `${dayLabel} ${pad2(when.getHours())}:${pad2(when.getMinutes())}`
    : fmtWhen(when, now);

  /* ---------- 6. 抽标题 ---------- */
  let rest = raw;
  for (const frag of eaten) rest = rest.replace(frag, ' ');
  const title = cleanTitle(rest) || '（未命名）';

  return { ok: true, title, dueAt, whenText, rolled };
}

module.exports = { parseReminder, toNum, normalize };
