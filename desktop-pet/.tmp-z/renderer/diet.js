/* 「今天吃了什么」窗口：只渲染，数据全在主进程的 DietEngine 里。 */
(function () {
  const api = window.petAPI;
  if (!api || !api.dietCommand) {
    console.error('[diet] 主进程接口没接上');
    return;
  }

  const $ = (s) => document.querySelector(s);
  const el = {
    date: $('[data-date]'),
    left: $('[data-left]'),
    leftLab: $('[data-left-lab]'),
    in: $('[data-in]'),
    target: $('[data-target]'),
    bar: $('[data-bar]'),
    status: $('[data-status]'),
    fast: $('[data-fast]'),
    fastText: $('[data-fast-text]'),
    meals: $('[data-meals]'),
    water: $('[data-water]'),
    waterTarget: $('[data-water-target]'),
    form: $('[data-form]'),
    text: $('[data-text]'),
    send: $('[data-send]'),
    toast: $('[data-toast]'),
    sheet: $('[data-sheet]'),
    nut: $('[data-nut]'),
    weight: $('[data-weight]'),
    trend: $('[data-trend]'),
    edit: $('[data-edit]'),
    editTitle: $('[data-edit-title]'),
    editList: $('[data-edit-list]'),
    waterSheet: $('[data-water-sheet]'),
    wToday: $('[data-wtoday]'),
    wGoal: $('[data-wgoal]'),
    wCustom: $('[data-wcustom]'),
    imgbar: $('[data-imgbar]'),
    preview: $('[data-preview]'),
    file: $('[data-file]')
  };

  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SLOT = { breakfast: '早', lunch: '午', dinner: '晚', snack: '加' };
  const SLOT_CN = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };
  const ROW_ORDER = ['protein', 'fat', 'fiber', 'veg', 'fruit', 'dairy', 'water', 'ca', 'fe', 'zn', 'va', 'vc', 'k'];
  /* 数字是哪来的：手填 > 标签 > 库里 > 模型估 > 缓存 > 没查到 */
  const SRC = { db: '库里', label: '标签', llm: '模型估', cache: '用过', manual: '你说的', guess: '没查到' };

  let data = null;
  let editing = null;
  let image = '';        // 待识别的图片（dataURL）
  let toastTimer = 0;

  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('ok');
    el.toast.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('on'), 3800);
  }

  function okToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('on', 'ok');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('on'), 2600);
  }

  function cleanErr(e) {
    return String((e && e.message) || e)
      .replace(/^Error invoking remote method '[^']+':\s*/, '')
      .replace(/^Error:\s*/, '');
  }

  /* ---------------- 渲染 ---------------- */

  function fmtDate(key) {
    if (!key) return '今天';
    const [y, m, d] = key.split('-').map(Number);
    const now = new Date();
    const same = now.getFullYear() === y && now.getMonth() + 1 === m && now.getDate() === d;
    return same ? `${m}月${d}日 · 今天` : `${m}月${d}日`;
  }

  function statusOf(s) {
    const n = s.nutrition;
    if (!s.meals.length) return { text: '今天还没记，说一句就行', cls: 'quiet' };
    if (n.emptyCalorie) {
      const r = n.rows[n.missing[0]] || n.rows.protein;
      return { text: `热量够了，但${r.label}只到 ${Math.round(r.pct * 100)}% —— 晚上别再吃主食，补点蛋白和菜`, cls: 'bad' };
    }
    if (s.energy.status === 'over') {
      return { text: `超了 ${Math.max(0, s.energy.intake - s.energy.target)} kcal，明天主食减一点就行`, cls: 'warn' };
    }
    if (!n.missing.length) return { text: '热量和营养都在轨道上，照这样吃', cls: 'quiet' };
    const first = n.rows[n.missing[0]];
    const gap = Math.round(Math.max(0, first.target - first.value));
    const second = n.missing[1] ? n.rows[n.missing[1]] : null;
    return {
      text: `${first.label}还差 ${gap}${first.unit}${second ? ` · ${second.label}也少了` : ''}`,
      cls: ''
    };
  }

  function mealTitle(m) {
    return m.items.map((i) => i.name).join('、');
  }

  function renderMeals(s) {
    if (!s.meals.length) {
      el.meals.innerHTML = '<li class="empty">还没有记录。<br>下面输入一句，或者粘一张照片。</li>';
      return;
    }
    el.meals.innerHTML = s.meals
      .map((m) => {
        /* 有估的、或者名字只是像库里的，数字前面加个约等号 */
        const est = m.items.some((i) => i.fuzzy || i.source === 'llm' || i.source === 'cache' || i.source === 'guess');
        const tail = [
          `${m.items.length} 样`,
          String(m.source || '').includes('photo') ? '照片' : '',
          m.override ? `按你说的 ${m.override}` : ''
        ].filter(Boolean).join(' · ');
        return `<li class="meal" data-meal="${esc(m.id)}">
        <span class="slot">${SLOT[m.slot] || '·'}</span>
        <span class="mid">
          <div class="t">${esc(mealTitle(m))}</div>
          <div class="s">${SLOT_CN[m.slot] || ''} · ${tail}</div>
        </span>
        <span class="k">${est ? '≈' : ''}${m.totals.kcal}</span>
        <button class="edit" data-edit-meal="${esc(m.id)}">改</button>
      </li>`;
      })
      .join('');
  }

  /* 16:8 窗口：第一顿开始计时，剩多久用本地时钟算，不用等主进程推新状态 */
  function renderFast() {
    if (!el.fast) return;
    const f = data && data.summary && data.summary.fasting;
    if (!f || !f.on) { el.fast.hidden = true; return; }
    el.fast.hidden = false;
    el.fast.dataset.state = f.state || 'waiting';

    let text = '';
    if (f.state === 'waiting') {
      text = '16:8：吃第一顿后开始计时，8 小时内吃完';
    } else if (f.state === 'open') {
      const ms = Math.max(0, (Number(f.endsAt) || 0) - Date.now());
      const h = Math.floor(ms / 3600000);
      const m = Math.ceil((ms % 3600000) / 60000);
      const left = h > 0 ? `${h} 小时 ${m} 分` : `${Math.max(1, m)} 分钟`;
      text = `16:8：今天还能吃到 ${f.endLabel}，还剩 ${left}`;
    } else if (f.state === 'closed') {
      text = `16:8：今天的窗口 ${f.endLabel} 已结束，只喝水`;
    } else if (f.state === 'past') {
      text = `16:8：${f.startLabel}–${f.endLabel}`;
    } else {
      text = '16:8：今天还没记录';
    }
    if (el.fastText.textContent !== text) el.fastText.textContent = text;
  }

  function render() {
    if (!data) return;
    const s = data.summary;
    const t = data.targets;

    el.date.textContent = fmtDate(s.date);
    const left = s.energy.delta;
    const over = left < 0;
    el.left.innerHTML = `${Math.abs(left)}<small>kcal</small>`;
    el.left.classList.toggle('over', over);
    /* 超了就不能再写「还能吃 100」：数字是绝对值，标签必须跟着翻，
       否则看起来像还剩 100 大卡的额度。 */
    if (el.leftLab) el.leftLab.textContent = over ? '已超出' : '还能吃';
    el.in.textContent = s.energy.intake;
    el.target.textContent = s.energy.target;

    const pct = Math.min(1, s.energy.pct);
    el.bar.style.width = Math.round(pct * 100) + '%';
    el.bar.classList.toggle('over', s.energy.status === 'over');

    const st = statusOf(s);
    el.status.textContent = st.text;
    el.status.className = 'note ' + st.cls;

    renderMeals(s);
    renderFast();
    el.water.textContent = s.nutrition.water;
    el.waterTarget.textContent = t.water;
    el.wToday.textContent = s.nutrition.water;
    el.wGoal.textContent = t.water;
  }

  function renderWeekly() {
    if (!data || !data.weekly) return;
    const w = data.weekly;
    const first = w.days[0] && w.days[0].date.slice(5);
    const last = w.days[w.days.length - 1] && w.days[w.days.length - 1].date.slice(5);
    const range = $('[data-week-range]');
    if (range) range.textContent = `${first} – ${last}`;

    const bars = $('[data-week-bars]');
    if (bars) {
      const max = Math.max(1, ...w.days.map((d) => Math.max(d.intake, d.target)));
      bars.innerHTML = w.days
        .map((d) => {
          const px = d.intake ? Math.max(4, Math.round(Math.min(1, d.intake / max) * 54)) : 3;
          const cls = !d.intake ? 's-none' : d.intake > d.target * 1.05 ? 's-over' : d.intake >= d.target * 0.85 ? 's-ok' : 's-low';
          const wd = '日一二三四五六'[new Date(d.date + 'T00:00:00').getDay()];
          return `<div class="wk-b"><i class="${cls}" style="height:${px}px"></i><span>${wd}</span></div>`;
        })
        .join('');
    }

    const nums = $('[data-week-nums]');
    if (nums) {
      nums.innerHTML = w.logged
        ? `平均 <b>${w.avgIntake}</b> / 目标 ${w.avgTarget} · 缺口 <b>${w.avgDeficit}</b><br>热量达标 ${w.onTarget}/${w.logged} 天 · 蛋白 ${w.proteinDays} 天 · 蔬菜 ${w.vegDays} 天${w.emptyDays ? ` · 空热量 ${w.emptyDays} 天` : ''}`
        : '这周还没记录，先记两天就能看出趋势。';
    }

    const adv = $('[data-week-advice]');
    if (adv) adv.textContent = w.advice || (w.weight && w.weight.advice) || '';
  }

  function renderWeight() {
    if (!data) return;
    const ws = (data.weights || []).slice(-30);
    const chart = $('[data-wt-chart]');
    const list = $('[data-wt-list]');
    const sub = $('[data-wt-sub]');
    if (!chart) return;

    if (ws.length >= 2) {
      const vals = ws.map((w) => w.kg);
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const span = Math.max(0.6, max - min);
      const W = 300;
      const H = 78;
      const P = 12;
      const X = (i) => P + (i / (ws.length - 1)) * (W - P * 2);
      const Y = (v) => H - P - ((v - min) / span) * (H - P * 2);
      const pts = ws.map((w, i) => `${X(i).toFixed(1)},${Y(w.kg).toFixed(1)}`).join(' ');
      chart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <polygon points="${P},${H - P} ${pts} ${W - P},${H - P}" fill="rgba(107,141,244,.10)"></polygon>
        <polyline points="${pts}" fill="none" stroke="#6b8df4" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"></polyline>
        ${ws
          .map(
            (w, i) =>
              `<circle cx="${X(i).toFixed(1)}" cy="${Y(w.kg).toFixed(1)}" r="${i === ws.length - 1 ? 3.4 : 2.2}" fill="${i === ws.length - 1 ? '#9fbcff' : '#6b8df4'}"></circle>`
          )
          .join('')}
      </svg>`;
      const d = ws[ws.length - 1].kg - ws[0].kg;
      sub.textContent = `${ws[0].date.slice(5)} → ${ws[ws.length - 1].date.slice(5)} · ${d > 0 ? '+' : ''}${d.toFixed(1)} kg`;
    } else if (ws.length === 1) {
      chart.innerHTML = `<div class="wt-one"><b>${ws[0].kg}</b>kg<span>${ws[0].date.slice(5)} 记的，再记两天就能画出趋势</span></div>`;
      sub.textContent = '每天同一时间称一次';
    } else {
      chart.innerHTML = '<div class="wt-one"><span>还没有体重记录，下面填一个</span></div>';
      sub.textContent = '每天同一时间称一次';
    }

    // 最近 5 条，带和上一条的差
    const rows = [];
    for (let i = ws.length - 1; i >= Math.max(0, ws.length - 5); i--) {
      const cur = ws[i];
      const prev = ws[i - 1];
      const d = prev ? cur.kg - prev.kg : null;
      rows.push(
        `<div class="wt-row"><span>${cur.date.slice(5)}</span><b>${cur.kg.toFixed(1)} kg</b><i class="${d == null ? '' : d > 0 ? 'up' : 'down'}">${
          d == null ? '首次' : (d > 0 ? '+' : '') + d.toFixed(1)
        }</i></div>`
      );
    }
    list.innerHTML = rows.join('');

    const tr = data.trend || {};
    el.trend.textContent = tr.advice || '每天同一时间称，看一周趋势比看单天数字有用。';
  }

  function renderDetail() {
    if (!data) return;
    const s = data.summary;
    const rows = ROW_ORDER.filter((k) => s.nutrition.rows[k]).map((k) => s.nutrition.rows[k]);
    el.nut.innerHTML = rows
      .map((r) => {
        const w = Math.min(100, Math.round(r.pct * 100));
        return `<div class="nrow">
          <span class="nm">${esc(r.label)}</span>
          <span class="tr"><i class="${r.level}" style="width:${w}%"></i></span>
          <span class="vl"><b>${Math.round(r.value)}</b> / ${Math.round(r.target)}${esc(r.unit)}</span>
        </div>`;
      })
      .join('');

    const w = data.profile.weightKg;
    if (!el.weight.value) el.weight.value = String(w || '');
    renderWeekly();
    renderWeight();
  }

  function renderEdit() {
    if (!editing) return;
    const m = editing;
    el.editTitle.textContent = `改这顿 · ${SLOT_CN[m.slot] || ''}`;
    el.editList.innerHTML = m.items
      .map((it, i) => {
        const tag = it.fuzzy ? '库里≈' : SRC[it.source] || '按名字';
        /* 把「这份数是怎么来的」摊开：热量、构成、配料、以及能量和宏量对不对得上 */
        const sub = [`<b>${Math.round(it.kcal)} kcal</b>`];
        if (Array.isArray(it.structure) && it.structure.length) {
          sub.push(
            it.structure
              .map((s) => `${esc(s.part)}${s.count ? ' ' + esc(s.count) : ''}${s.grams ? ' ' + s.grams + 'g' : ''}`)
              .join(' · ')
          );
        }
        if (it.ingredients) sub.push('配料：' + esc(it.ingredients));
        if (it.check) sub.push(`能量和宏量差 ${it.check > 0 ? '+' : ''}${it.check}%，按标注值记`);
        const subHtml = `<div class="esub">${sub.join('<br>')}</div>`;
        return `<div class="ewrap">
          <div class="eitem">
            <span class="nm">${esc(it.name)}</span>
            <input type="number" min="1" max="3000" step="10" value="${Math.round(it.grams)}" data-grams="${i}" />
            <span class="u">g</span>
            <span class="src">${tag}</span>
            <button class="del" data-del-item="${i}" title="删掉">×</button>
          </div>
          ${subHtml}
        </div>`;
      })
      .join('');
  }

  /* ---------------- 数据 ---------------- */

  async function load() {
    try {
      data = await api.dietCommand('get');
      render();
      if (!el.sheet.hidden) renderDetail();
      if (editing) {
        const fresh = (data.summary.meals || []).find((m) => m.id === editing.id);
        if (fresh) {
          editing = fresh;
          renderEdit();
        } else {
          closeEdit();
        }
      }
    } catch (e) {
      toast(cleanErr(e));
    }
  }

  function openDetail() {
    renderDetail();
    el.sheet.hidden = false;
  }
  function closeDetail() {
    el.sheet.hidden = true;
  }
  function closeEdit() {
    editing = null;
    el.edit.hidden = true;
  }

  async function addWater(ml) {
    const n = Math.round(Number(ml) || 0);
    if (!(n > 0)) return toast('填个毫升数');
    try {
      await api.dietCommand('water', { ml: n });
      await load();
      el.waterSheet.hidden = true;
      okToast(`喝了 ${n} ml`);
    } catch (err) {
      toast(cleanErr(err));
    }
  }

  /* ---------------- 图片 ---------------- */

  function showImage() {
    el.imgbar.hidden = !image;
    if (image) {
      el.preview.src = image;
      el.text.placeholder = '（可选）说一句这是什么，比如「黄焖鸡米饭」';
    } else {
      el.preview.removeAttribute('src');
      el.text.placeholder = '说一句：午饭牛肉面加卤蛋';
    }
  }

  function setImageData(url) {
    if (!/^data:image\//i.test(String(url || ''))) return toast('这张图读不出来');
    image = String(url);
    showImage();
  }

  function setImageFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) return toast('这不是图片');
    if (file.size > 8 * 1024 * 1024) return toast('图片太大了，换一张小点的');
    const fr = new FileReader();
    fr.onload = () => setImageData(String(fr.result || ''));
    fr.onerror = () => toast('图片读不出来，重新粘一次');
    fr.readAsDataURL(file);
  }

  function clearImage() {
    image = '';
    showImage();
  }

  /* ---------------- 事件 ---------------- */

  el.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = el.text.value.trim();
    if ((!text && !image) || el.send.disabled) return;
    el.send.disabled = true;
    el.send.textContent = image ? '识图…' : '…';
    try {
      const r = await api.dietAnalyze({ text, image });
      if (!r || !r.ok) {
        toast((r && r.error) || '没记上，换个说法再试一次');
      } else {
        el.text.value = '';
        clearImage();
        await load();
        // 先用那一行报个「记下了」，两秒后自动回到「今天缺什么」
        if (r.reply) {
          el.status.textContent = r.reply;
          setTimeout(() => { if (data) render(); }, 2400);
        }
      }
    } catch (err) {
      toast(cleanErr(err));
    } finally {
      el.send.disabled = false;
      el.send.textContent = '记';
    }
  });

  el.meals.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-edit-meal]');
    if (!btn || !data) return;
    const id = btn.getAttribute('data-edit-meal');
    const m = (data.summary.meals || []).find((x) => x.id === id);
    if (!m) return;
    editing = m;
    renderEdit();
    el.edit.hidden = false;
  });

  el.editList.addEventListener('change', async (e) => {
    const inp = e.target.closest('[data-grams]');
    if (!inp || !editing) return;
    const i = Number(inp.getAttribute('data-grams'));
    const g = Number(inp.value);
    if (!(g > 0)) return;
    try {
      await api.dietCommand('updateItem', { mealId: editing.id, index: i, grams: g });
      await load();
    } catch (err) {
      toast(cleanErr(err));
    }
  });

  el.editList.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-item]');
    if (!btn || !editing) return;
    const i = Number(btn.getAttribute('data-del-item'));
    try {
      await api.dietCommand('deleteItem', { mealId: editing.id, index: i });
      await load();
    } catch (err) {
      toast(cleanErr(err));
    }
  });

  $('[data-add-oil]').addEventListener('click', async () => {
    if (!editing) return;
    try {
      await api.dietCommand('addItem', { mealId: editing.id, name: '烹调油', grams: 10 });
      await load();
    } catch (err) {
      toast(cleanErr(err));
    }
  });

  $('[data-del-meal]').addEventListener('click', async () => {
    if (!editing) return;
    try {
      await api.dietCommand('deleteMeal', { id: editing.id });
      closeEdit();
      await load();
    } catch (err) {
      toast(cleanErr(err));
    }
  });

  document.querySelectorAll('[data-water-add]').forEach((b) => {
    b.addEventListener('click', () => addWater(Number(b.getAttribute('data-water-add')) || 200));
  });

  $('[data-water-open]').addEventListener('click', () => {
    el.waterSheet.hidden = false;
    el.wCustom.value = '';
    setTimeout(() => el.wCustom.focus(), 60);
  });
  $('[data-water-close]').addEventListener('click', () => { el.waterSheet.hidden = true; });
  document.querySelectorAll('[data-wml]').forEach((b) => {
    b.addEventListener('click', () => addWater(Number(b.getAttribute('data-wml'))));
  });
  $('[data-wadd]').addEventListener('click', () => addWater(Number(el.wCustom.value)));
  el.wCustom.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addWater(Number(el.wCustom.value)); }
  });
  $('[data-wreset]').addEventListener('click', async () => {
    try {
      await api.dietCommand('resetWater', {});
      await load();
      el.waterSheet.hidden = true;
      okToast('今天的饮水已清零');
    } catch (err) {
      toast(cleanErr(err));
    }
  });

  $('[data-weight-save]').addEventListener('click', async () => {
    const kg = Number(el.weight.value);
    if (!(kg > 0)) return toast('体重填个数字');
    try {
      await api.dietCommand('weight', { kg });
      await load();
      okToast('记下了');
    } catch (err) {
      toast(cleanErr(err));
    }
  });

  $('[data-pick]').addEventListener('click', () => el.file.click());
  el.file.addEventListener('change', () => {
    const f = el.file.files && el.file.files[0];
    if (f) setImageFile(f);
    el.file.value = '';
  });
  $('[data-img-clear]').addEventListener('click', clearImage);

  // 微信里复制图片 → 在这里 Ctrl+V
  document.addEventListener('paste', (e) => {
    const items = e.clipboardData ? Array.from(e.clipboardData.items || []) : [];
    const hit = items.find((i) => i.type && i.type.startsWith('image/'));
    if (!hit) return;
    const f = hit.getAsFile();
    if (!f) return;
    e.preventDefault();
    setImageFile(f);
  });

  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    const files = e.dataTransfer ? Array.from(e.dataTransfer.files || []) : [];
    const f = files.find((x) => /^image\//.test(x.type || ''));
    if (f) return setImageFile(f);
    // 微信有时只给 text/html 里的 data URL
    const html = e.dataTransfer ? e.dataTransfer.getData('text/html') : '';
    const m = String(html).match(/data:image\/[a-z+]+;base64,[^"']+/i);
    if (m) return setImageData(m[0]);
    toast('拿不到这张图：在微信里右键图片「复制」，回来按 Ctrl+V');
  });

  $('[data-detail]').addEventListener('click', openDetail);
  $('[data-sheet-close]').addEventListener('click', closeDetail);
  $('[data-edit-close]').addEventListener('click', closeEdit);
  el.status.addEventListener('click', openDetail);
  $('[data-close]').addEventListener('click', () => api.closeDiet());

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!el.waterSheet.hidden) el.waterSheet.hidden = true;
      else if (!el.edit.hidden) closeEdit();
      else if (!el.sheet.hidden) closeDetail();
    }
  });

  /* 所有带 data-drag 的标题栏都能拖：主标题栏，以及详情 / 记一顿 / 喝水三个弹层的标题栏。
     弹层是 inset:0 盖满整窗的，不把它们的标题栏也接上，点开详情后就拖不动窗口了。 */
  for (const hd of document.querySelectorAll('[data-drag]')) {
    hd.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      api.dragDietStart();
    });
  }
  window.addEventListener('mouseup', () => api.dragDietEnd());

  if (api.onDietState) api.onDietState((next) => {
    data = next;
    render();
    if (!el.sheet.hidden) renderDetail();
  });

  load();
  /* 倒计时不需要主进程每秒推：本地每 30 秒重算一次就够了 */
  setInterval(renderFast, 30000);
})();
