/* 首次运行向导：五步，只讲最必要的，随时能跳过。
   窗口本身只有这一屏，不依赖主题系统——它是用户见到的第一个界面，
   长得稳比长得花重要。 */
(function () {
  const api = window.petAPI || {};
  const $ = (s) => document.querySelector(s);
  const art = $('#art');
  const title = $('#title');
  const desc = $('#desc');
  const extra = $('#extra');
  const dots = $('#dots');
  const stepNo = $('#stepNo');
  const btnPrev = $('#prev');
  const btnNext = $('#next');

  const C = '#8fb0ff';
  const D = '#5b6478';

  const ART = {
    desktop: `<svg width="150" height="112" viewBox="0 0 150 112" fill="none">
      <rect x="12" y="12" width="126" height="76" rx="8" stroke="${D}" stroke-width="1.6"/>
      <path d="M58 96h34M75 88v8" stroke="${D}" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="118" cy="76" r="13" fill="rgba(143,176,255,.14)" stroke="${C}" stroke-width="1.6"/>
      <rect x="112" y="72" width="12" height="9" rx="3" fill="${C}" opacity=".9"/>
      <circle cx="118" cy="69" r="1.7" fill="${C}"/>
      <path d="M96 88h-8M104 88h-8" stroke="${C}" stroke-width="1.4" stroke-linecap="round" opacity=".5"/>
    </svg>`,
    menu: `<svg width="150" height="112" viewBox="0 0 150 112" fill="none">
      <rect x="30" y="12" width="90" height="86" rx="9" fill="rgba(255,255,255,.03)" stroke="${D}" stroke-width="1.5"/>
      <path d="M44 32h62M44 48h48M44 64h54" stroke="${D}" stroke-width="4" stroke-linecap="round"/>
      <path d="M92 74l16 7-6.5 2.5L99 90l-7-16z" fill="${C}" stroke="#1a1f2b" stroke-width="1.2"/>
    </svg>`,
    keys: `<svg width="150" height="112" viewBox="0 0 150 112" fill="none">
      <rect x="18" y="30" width="52" height="24" rx="6" stroke="${C}" stroke-width="1.6"/>
      <rect x="80" y="30" width="52" height="24" rx="6" stroke="${D}" stroke-width="1.6"/>
      <rect x="18" y="64" width="34" height="24" rx="6" stroke="${D}" stroke-width="1.6"/>
      <rect x="62" y="64" width="34" height="24" rx="6" stroke="${D}" stroke-width="1.6"/>
      <rect x="106" y="64" width="26" height="24" rx="6" stroke="${C}" stroke-width="1.6"/>
      <path d="M32 42h24M94 42h24" stroke="${D}" stroke-width="1.6" stroke-linecap="round"/>
    </svg>`,
    shield: `<svg width="150" height="112" viewBox="0 0 150 112" fill="none">
      <path d="M75 14l32 12v28c0 22-14 34-32 44-18-10-32-22-32-44V26l32-12z"
        fill="rgba(143,176,255,.10)" stroke="${C}" stroke-width="1.7"/>
      <path d="M62 58l9 9 18-19" stroke="${C}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    done: `<svg width="150" height="112" viewBox="0 0 150 112" fill="none">
      <circle cx="75" cy="54" r="30" fill="rgba(143,176,255,.10)" stroke="${C}" stroke-width="1.8"/>
      <path d="M62 54l9 9 20-21" stroke="${C}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M28 30l6 3M118 30l-6 3M30 80l7-2M120 80l-7-2" stroke="${D}" stroke-width="1.6" stroke-linecap="round"/>
    </svg>`
  };

  const STEPS = [
    {
      art: ART.desktop,
      title: '我就住在屏幕右下角',
      desc: '拖我可以换位置，双击我会蹦一下。找不到的时候按 Ctrl+Alt+H，或者右键选「找回桌宠」，我就回来。'
    },
    {
      art: ART.menu,
      title: '右键我，功能都在那里',
      desc: '待办、番茄钟、衣橱、饮食记录、好友与联机、设置 —— 全部收在一个右键菜单里。左键点我是摸摸头。',
      list: ['待办与提醒', '番茄钟', '衣橱', '今天吃了什么', '好友与联机', '设置']
    },
    {
      art: ART.keys,
      title: '两个最常用的快捷键',
      desc: '不用先找到我，什么时候都能按。',
      keys: [['Ctrl', 'Alt', 'D', '记一顿吃了什么'], ['Ctrl', 'Alt', 'H', '把我叫回来']]
    },
    {
      art: ART.shield,
      title: '你的记录只存在这台电脑上',
      desc: '待办、饮食、穿搭默认都不联网。只有你主动用答题、或者让 AI 看图算热量时，才会把那一部分内容发给你自己配的模型。'
    },
    {
      art: ART.done,
      title: '最后两件事，我替你勾好了',
      desc: '不合适随时能在「设置 → 启动与更新」里改。',
      toggles: true
    }
  ];

  const state = { i: 0, autoStart: true, updateMode: 'auto', busy: false };

  function render() {
    const s = STEPS[state.i];
    art.innerHTML = s.art;
    title.textContent = s.title;
    desc.textContent = s.desc;
    stepNo.textContent = state.i + 1 + ' / ' + STEPS.length;

    extra.innerHTML = '';
    if (s.list) {
      const box = document.createElement('div');
      box.className = 'list';
      for (const t of s.list) {
        const sp = document.createElement('span');
        sp.textContent = t;
        box.appendChild(sp);
      }
      extra.appendChild(box);
    }
    if (s.keys) {
      const box = document.createElement('div');
      box.className = 'keys';
      for (const [k1, k2, k3, label] of s.keys) {
        const row = document.createElement('div');
        row.className = 'krow';
        const ks = document.createElement('div');
        ks.className = 'ks';
        for (const k of [k1, k2, k3]) {
          const el = document.createElement('kbd');
          el.textContent = k;
          ks.appendChild(el);
        }
        const tx = document.createElement('span');
        tx.textContent = label;
        row.append(ks, tx);
        box.appendChild(row);
      }
      extra.appendChild(box);
    }
    if (s.toggles) {
      const box = document.createElement('div');
      box.className = 'sws';

      const mk = (on, b, i) => {
        const row = document.createElement('div');
        row.className = 'swrow';
        const txt = document.createElement('div');
        txt.className = 'txt';
        txt.innerHTML = '<b></b><i></i>';
        txt.querySelector('b').textContent = b;
        txt.querySelector('i').textContent = i;
        const sw = document.createElement('button');
        sw.className = 'sw' + (on ? ' on' : '');
        sw.setAttribute('role', 'switch');
        sw.setAttribute('aria-checked', on ? 'true' : 'false');
        sw.dataset.key = b.includes('启动') ? 'autoStart' : 'updateMode';
        row.append(txt, sw);
        return row;
      };

      const r1 = mk(state.autoStart, '开机自动启动', '登录 Windows 后自己起来');
      const r2 = mk(state.updateMode === 'auto', '自动检查更新', '有新版本会自己换，下次启动生效');
      box.append(r1, r2);
      extra.appendChild(box);

      for (const btn of box.querySelectorAll('.sw')) {
        btn.addEventListener('click', () => {
          const on = !btn.classList.contains('on');
          btn.classList.toggle('on', on);
          btn.setAttribute('aria-checked', on ? 'true' : 'false');
          if (btn.dataset.key === 'autoStart') state.autoStart = on;
          else state.updateMode = on ? 'auto' : 'notify';
        });
      }
    }

    dots.innerHTML = STEPS.map((_, i) => `<i class="${i === state.i ? 'on' : ''}"></i>`).join('');
    btnPrev.disabled = state.i === 0;
    btnNext.textContent = state.i === STEPS.length - 1 ? '开始使用' : '下一步';
  }

  async function finish(skipped) {
    if (state.busy) return;
    state.busy = true;
    try {
      await api.welcomeDone({ skipped: !!skipped, autoStart: state.autoStart, updateMode: state.updateMode });
    } catch (e) {}
    try { api.closeWelcome(); } catch (e) {}
  }

  btnNext.addEventListener('click', () => {
    if (state.i < STEPS.length - 1) { state.i++; render(); }
    else finish(false);
  });
  btnPrev.addEventListener('click', () => {
    if (state.i > 0) { state.i--; render(); }
  });
  $('#skip').addEventListener('click', () => finish(true));
  $('#skipTop').addEventListener('click', () => finish(true));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') finish(true);
    else if (e.key === 'ArrowRight' && state.i < STEPS.length - 1) { state.i++; render(); }
    else if (e.key === 'ArrowLeft' && state.i > 0) { state.i--; render(); }
  });

  for (const hd of document.querySelectorAll('[data-drag]')) {
    hd.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      if (api.dragWelcomeStart) api.dragWelcomeStart();
    });
  }
  window.addEventListener('mouseup', () => {
    if (api.dragWelcomeEnd) api.dragWelcomeEnd();
  });

  render();
})();
