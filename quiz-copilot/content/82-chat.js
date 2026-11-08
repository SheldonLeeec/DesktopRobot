/* ============================================================
 * 答题助手 QuizCopilot — 小机器人说话（调度）
 * 文件：content/82-chat.js
 * 说明：决定「什么时候说、说哪一类」。台词本身在 81-lines.js。
 *       只在它真的闲着（待机、没表情、气泡空着、页面可见）时才说，
 *       说话频率可在设置页调（安静 / 少 / 正常）。
 * ============================================================ */
(() => {
  const Q = (window.__QC = window.__QC || {});
  const S = Q.S;

  const LAST_KEY = 'qcChatCount';
  /* 闲聊间隔：1 少 / 2 正常 / 3 多（0 是安静，不说话） */
  const GAP = { 1: 120000, 2: 45000, 3: 18000 };
  const FIRST_AT = [12000, 26000];       // 刚打开页面先安静一会儿

  const BUCKET = {
    morning: 'greetMorning',
    noon: 'greetNoon',
    afternoon: 'greetAfternoon',
    evening: 'greetEvening',
    late: 'greetLate'
  };

  let nextAt = 0;
  let lastBucket = '';
  let count = 0;
  let timer = null;

  /* 换软件时说一句：间隔按「切换软件」这一档走
     0 不说 / 1 少 / 2 正常 / 3 多（默认） */
  const APP_GAP_BY = { 0: Infinity, 1: 180000, 2: 60000, 3: 12000 };
  const APP_SAME_BY = { 0: Infinity, 1: 30 * 60000, 2: 8 * 60000, 3: 90000 };
  let appLevel = 3;
  let lastAppAt = 0;
  let lastAppKey = '';
  const appAt = {};

  function level() {
    /* 专注时静音只加一个旁路标记，不改写用户设置本身。
       以前专注结束会把 chatLevel 恢复成 2，用户选的「0 安静」被永久盖掉。 */
    if (S.chatMuted) return 0;
    const v = Number(S.chatLevel);
    return v === 0 || v === 1 || v === 2 || v === 3 ? v : 2;
  }

  function pick(name, fb) {
    return Q.lines && Q.lines.pick ? Q.lines.pick(name, fb) : (fb || '');
  }

  function bucketOf(h) {
    if (h < 6) return 'late';
    if (h < 12) return 'morning';
    if (h < 14) return 'noon';
    if (h < 18) return 'afternoon';
    if (h < 23) return 'evening';
    return 'late';
  }

  function bubbleFree() {
    const el = Q.mascot && Q.mascot.getEl && Q.mascot.getEl();
    if (!el) return false;
    const b = el.querySelector('.qc-bot-bubble');
    if (!b) return true;
    return b.dataset.show !== '1';
  }

  function canSpeak(opts) {
    const ignoreMood = !!(opts && opts.ignoreMood);
    if (level() === 0) return false;
    if (document.visibilityState !== 'visible') return false;
    if (Q.isBusy && Q.isBusy()) return false;

    const bot = Q.mascot;
    if (!bot || bot.getState() !== 'idle') return false;
    const el = bot.getEl && bot.getEl();
    if (!el || el.dataset.busy === '1') return false;
    // 待机时会随机换表情（happy/wink…），那些不该挡住说话；
    // 只有「正在被摸 / 较劲 / 晕」这类交互表情才让路
    if (!ignoreMood && el.dataset.mood) return false;
    if (!bubbleFree()) return false;
    return true;
  }

  const BUSY_MOODS = ['pet', 'strain', 'dizzy', 'daze'];

  function schedule() {
    const base = GAP[level()] || GAP[2];
    nextAt = Date.now() + base + Math.random() * base * 0.5;
  }

  function speak(text, ms) {
    if (!text) return;
    if (Q.mascot) Q.mascot.say(text, ms || 5200, false);
    count++;
    try { chrome.storage.local.set({ [LAST_KEY]: count }); } catch (e) {}
  }

  function tick() {
    if (!canSpeak()) return;
    if (Date.now() < nextAt) return;

    // 换了一个时段，先打个招呼
    const b = bucketOf(new Date().getHours());
    if (b !== lastBucket) {
      lastBucket = b;
      const g = pick(BUCKET[b], '');
      if (g) {
        speak(g, 5200);
        schedule();
        return;
      }
    }

    const roll = Math.random();
    let name = 'idle';
    if (count < 3) name = 'tip';
    else if (roll < 0.34) name = 'tip';
    else if (roll < 0.72) name = 'ask';
    else name = 'idle';

    speak(pick(name, '我在这儿，需要就叫我'), 5200);
    schedule();
  }

  function init() {
    if (timer) clearInterval(timer);
    // 打开页面先安静一会儿，别一进来就说话
    nextAt = Date.now() + FIRST_AT[0] + Math.random() * (FIRST_AT[1] - FIRST_AT[0]);
    timer = setInterval(tick, 9000);
    try {
      chrome.storage.local.get({ [LAST_KEY]: 0 }, (v) => { count = Number(v[LAST_KEY]) || 0; });
    } catch (e) {}
  }

  /* 前台换了个软件：从 appXxx 池里挑一句。
     池名和 81-lines.js / app-watch.js 的 key 一一对应，加软件不用改这里。 */
  function appSay(key) {
    if (!key) return '';
    const why = appWhy(key);
    if (why !== 'ok') return '';

    const pool = 'app' + String(key).charAt(0).toUpperCase() + String(key).slice(1);
    // 每句话可以自带表情；没配就用池的默认表情
    const got = Q.lines && Q.lines.pickFx
      ? Q.lines.pickFx(pool, '')
      : { text: pick(pool, ''), mood: '' };
    if (!got.text) return '';

    if (got.mood && Q.mascot && Q.mascot.setMood) Q.mascot.setMood(got.mood, 2400);

    lastAppAt = Date.now();
    lastAppKey = key;
    appAt[key] = lastAppAt;
    speak(got.text, 5600);
    schedule();   // 刚说过，把下一句闲聊往后推
    return got.text;
  }

  /* 为什么没说：给设置页的「试试看」和排查用 */
  function appWhy(key) {
    if (level() === 0) return 'chat-off';
    if (appLevel === 0) return 'app-off';

    const el = Q.mascot && Q.mascot.getEl && Q.mascot.getEl();
    const m = el && el.dataset.mood;
    if (m && BUSY_MOODS.indexOf(m) >= 0) return 'busy-mood';

    if (!canSpeak({ ignoreMood: true })) {
      if (Q.isBusy && Q.isBusy()) return 'panel-open';
      if (!bubbleFree()) return 'bubble-busy';
      return 'not-idle';
    }
    const now = Date.now();
    const gap = APP_GAP_BY[appLevel] || APP_GAP_BY[2];
    if (now - lastAppAt < gap) return 'gap';
    const same = APP_SAME_BY[appLevel] || APP_SAME_BY[2];
    if (appAt[key] && now - appAt[key] < same) return 'same-app';
    return 'ok';
  }

  function setAppLevel(n) {
    const v = Number(n);
    appLevel = v === 0 || v === 1 || v === 2 || v === 3 ? v : 3;
  }

  Q.chat = {
    init,
    tick,
    appSay,
    appWhy,
    setAppLevel,
    appLevel: () => appLevel,
    level,
    gap: GAP,
    lastApp: () => lastAppKey
  };
})();
