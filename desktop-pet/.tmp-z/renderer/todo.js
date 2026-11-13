/* 「待办与提醒」窗口：只负责渲染与表单，数据全部经 focus-engine 主进程那一份。 */
(function () {
  const Q = window.__QC;
  const api = window.petAPI;
  if (!Q || !Q.pomo || !api) {
    console.error('[todo] 模块没加载');
    return;
  }

  const $ = (s) => document.querySelector(s);
  const taskForm = $('[data-task-form]');
  const taskTitle = $('[data-task-title]');
  const taskCat = $('[data-task-cat]');
  const taskList = $('[data-task-list]');
  const doneList = $('[data-done-list]');
  const doneBox = $('[data-done-box]');
  const remindForm = $('[data-remind-form]');
  const remindTitle = $('[data-remind-title]');
  const remindAt = $('[data-remind-at]');
  const remindList = $('[data-remind-list]');
  const remindSubmit = $('[data-remind-submit]');
  const remindCancel = $('[data-remind-cancel]');
  const ctx = $('[data-remind-ctx]');
  const errEl = $('[data-err]');

  /* 正在编辑的提醒 id。空字符串表示「新建」模式。 */
  let editingId = '';
  let ctxId = '';
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');

  function toInput(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fromInput(v) {
    if (!v) return null;
    const t = new Date(v).getTime();
    return Number.isFinite(t) ? t : null;
  }
  function fmt(ts) {
    const d = new Date(ts);
    const now = new Date();
    const t = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (d.toDateString() === now.toDateString()) return `今天 ${t}`;
    const tm = new Date(now);
    tm.setDate(tm.getDate() + 1);
    if (d.toDateString() === tm.toDateString()) return `明天 ${t}`;
    return `${d.getMonth() + 1}月${d.getDate()}日 ${t}`;
  }
  function rel(ts) {
    const mins = Math.round(Math.abs(ts - Date.now()) / 60000);
    if (mins < 60) return `${mins} 分钟`;
    if (mins < 1440) return `${Math.round(mins / 60)} 小时`;
    return `${Math.round(mins / 1440)} 天`;
  }

  let errTimer = 0;
  function showErr(msg) {
    errEl.textContent = msg;
    errEl.classList.add('on');
    clearTimeout(errTimer);
    errTimer = setTimeout(() => errEl.classList.remove('on'), 4000);
  }
  function hideErr() {
    errEl.classList.remove('on');
  }
  function cleanErr(e) {
    return String((e && e.message) || e).replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, '');
  }

  /* ---------------- 待办 ---------------- */

  function startOfToday() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function taskItem(t) {
    const carried = (Number(t.createdAt) || 0) < startOfToday();
    return `<li class="item${t.completed ? ' done' : ''}" data-task="${esc(t.id)}">
      <button class="chk" data-done-task="${esc(t.id)}" title="${t.completed ? '恢复' : '标记完成'}"></button>
      <div class="mid">
        <div class="t">${esc(t.title)}</div>
        ${carried && !t.completed ? '<div class="sub">昨天留下的</div>' : ''}
      </div>
      <button class="del" data-del-task="${esc(t.id)}" title="删除">×</button>
    </li>`;
  }

  function renderTasks() {
    const all = Q.pomo.tasks() || [];
    const open = all
      .filter((t) => !t.completed)
      .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    // 已完成只显示今天做完的，昨天的成绩单不挂在今天的清单上
    const today = startOfToday();
    const done = all.filter((t) => t.completed && (Number(t.completedAt) || 0) >= today);

    taskList.innerHTML = open.map(taskItem).join('');
    doneList.innerHTML = done.map(taskItem).join('');
    $('[data-task-count]').textContent = open.length ? `${open.length} 条` : '';
    $('[data-done-count]').textContent = String(done.length);
    doneBox.style.display = done.length ? '' : 'none';
  }

  /* ---------------- 提醒 ---------------- */

  function remindItem(r) {
    const due = Number(r.dueAt) || 0;
    const late = due < Date.now();
    const fired = !!r.firedAt && !r.dismissedAt;
    const missed = !!r.missedAt;
    const cls = missed ? ' missed' : fired ? ' fired' : late ? ' od' : '';
    const status = missed ? '已错过' : fired ? '已提醒' : late ? '已到点' : `还剩 ${rel(due)}`;
    return `<li class="item rem${cls}${editingId === r.id ? ' editing' : ''}" data-reminder="${esc(r.id)}" data-overdue="${late ? '1' : '0'}">
      <div class="ico">⏰</div>
      <div class="mid">
        <div class="t">${esc(r.title)}</div>
        <div class="sub">${fmt(due)} · ${status}</div>
      </div>
      <button class="rem-chk" data-done-reminder="${esc(r.id)}" title="标记完成（右键可编辑 / 删除）" aria-label="标记完成"><span class="tick">✓</span></button>
    </li>`;
  }

  function renderReminders() {
    // 已提醒且便签被关掉的，不再占着列表（数据里留 dismissedAt 备查）
    const list = (Q.pomo.reminders() || []).filter((r) => !r.doneAt && !(r.firedAt && r.dismissedAt));
    remindList.innerHTML = list.map(remindItem).join('');
    $('[data-remind-count]').textContent = list.length ? `${list.length} 条` : '';
    // 正在编辑的那条被别人删掉/完成了，就退回新建模式，避免保存时才发现
    if (editingId && !list.some((r) => r.id === editingId)) cancelEdit();
  }

  /* ---------------- 编辑提醒 ---------------- */

  function startEdit(id) {
    const r = (Q.pomo.reminders() || []).find((x) => x.id === id);
    if (!r) return;
    editingId = id;
    remindTitle.value = r.title || '';
    remindAt.value = toInput(Number(r.dueAt) || Date.now() + 3600000);
    remindForm.classList.add('editing');
    remindSubmit.textContent = '保存';
    remindSubmit.title = '保存修改';
    remindCancel.hidden = false;
    hideErr();
    remindForm.scrollIntoView({ block: 'nearest' });
    remindTitle.focus();
    remindTitle.select();
    renderReminders();   // 让列表里那一条也标成「正在改」
  }

  function cancelEdit() {
    if (!editingId) return;
    editingId = '';
    remindTitle.value = '';
    remindAt.value = '';
    remindForm.classList.remove('editing');
    remindSubmit.textContent = '添加';
    remindSubmit.title = '添加提醒';
    remindCancel.hidden = true;
    hideErr();
    renderReminders();
  }

  /* ---------------- 右键菜单 ---------------- */

  function openCtx(x, y, id) {
    ctxId = id;
    ctx.hidden = false;
    const r = ctx.getBoundingClientRect();
    ctx.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
    ctx.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
  }
  function closeCtx() {
    ctx.hidden = true;
    ctxId = '';
  }

  /* 完成：勾上 → 横线划掉 → 整行收高消失，下面的自己补位 */
  async function completeRow(li, id) {
    if (!li || li.dataset.busy) return;
    li.dataset.busy = '1';
    const box = li.querySelector('.rem-chk');
    if (box) box.classList.add('on');
    await wait(170);
    li.classList.add('striking');
    await wait(400);
    const h = li.offsetHeight;
    li.style.height = h + 'px';
    li.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      li.classList.add('leaving');
      li.style.transition = 'height .3s cubic-bezier(.4,0,.2,1), opacity .24s ease, margin .3s, padding .3s';
      li.style.height = '0px';
      li.style.opacity = '0';
      li.style.marginTop = '0px';
      li.style.marginBottom = '0px';
      li.style.paddingTop = '0px';
      li.style.paddingBottom = '0px';
      li.style.borderWidth = '0px';
    });
    await wait(320);
    await Q.pomo.doneReminder(id);
  }

  function render() {
    renderTasks();
    renderReminders();
  }

  /* ---------------- 交互 ---------------- */

  taskForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = taskTitle.value.trim();
    if (!title) {
      taskTitle.focus();
      return;
    }
    const snap = await Q.pomo.addTask(title, taskCat.value);
    if (snap) {
      taskTitle.value = '';
      taskTitle.focus();
    }
  });

  remindForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const at = fromInput(remindAt.value);
    if (!at) {
      showErr('先选一个时间');
      remindAt.focus();
      return;
    }
    const title = remindTitle.value.trim();
    if (editingId) {
      /* 保存修改：标题和时间一起提交，数据层会自己判断改了哪一项 */
      if (!title) {
        showErr('写点要提醒的事');
        remindTitle.focus();
        return;
      }
      try {
        await Q.pomo.run('reminderUpdate', { id: editingId, title, dueAt: at });
        cancelEdit();
        hideErr();
      } catch (err) {
        showErr(cleanErr(err));
      }
      return;
    }
    try {
      await Q.pomo.run('reminderAdd', { title: title || '提醒', dueAt: at });
      remindTitle.value = '';
      remindAt.value = '';
      hideErr();
      remindTitle.focus();
    } catch (err) {
      showErr(cleanErr(err));
    }
  });

  document.addEventListener('click', async (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!btn) return;

    if (btn.hasAttribute('data-close')) {
      api.closeTodo();
      return;
    }
    if (btn.dataset.doneTask) {
      await Q.pomo.completeTask(btn.dataset.doneTask);
      return;
    }
    if (btn.dataset.delTask) {
      await Q.pomo.delTask(btn.dataset.delTask);
      return;
    }
    if (btn.hasAttribute('data-remind-cancel')) {
      cancelEdit();
      return;
    }
    if (btn.dataset.doneReminder) {
      await completeRow(btn.closest('.item'), btn.dataset.doneReminder);
      return;
    }
    if (btn.dataset.quick) {
      quick(btn.dataset.quick);
    }
  });

  /* 右键提醒：弹出「编辑 / 删除」，删除是红的 */
  remindList.addEventListener('contextmenu', (e) => {
    const li = e.target && e.target.closest ? e.target.closest('[data-reminder]') : null;
    if (!li) return;
    e.preventDefault();
    e.stopPropagation();
    openCtx(e.clientX, e.clientY, li.dataset.reminder);
  });

  ctx.querySelector('[data-ctx-edit]').addEventListener('click', () => {
    const id = ctxId;
    closeCtx();
    if (id) startEdit(id);
  });
  ctx.querySelector('[data-ctx-del]').addEventListener('click', async () => {
    const id = ctxId;
    closeCtx();
    if (id) await Q.pomo.delReminder(id);
  });

  document.addEventListener('pointerdown', (e) => {
    if (!ctx.hidden && !ctx.contains(e.target)) closeCtx();
  }, true);
  window.addEventListener('blur', closeCtx);
  document.addEventListener('scroll', closeCtx, true);

  function quick(kind) {
    const now = Date.now();
    if (kind === '3600000') {
      remindAt.value = toInput(now + 3600000);
    } else if (kind === 'tonight') {
      const d = new Date();
      d.setHours(20, 0, 0, 0);
      if (d.getTime() <= now) d.setDate(d.getDate() + 1);
      remindAt.value = toInput(d.getTime());
    } else if (kind === 'tomorrow') {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      remindAt.value = toInput(d.getTime());
    }
    remindAt.focus();
  }

  /* 标题栏拖动整窗 */
  const hd = $('[data-drag]');
  hd.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target.closest && e.target.closest('button'))) return;
    api.dragTodoStart();
  });
  window.addEventListener('pointerup', () => api.dragTodoEnd());
  window.addEventListener('pointercancel', () => api.dragTodoEnd());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      // 右键菜单开着先关菜单，其次退出编辑，最后才关窗口
      if (!ctx.hidden) {
        closeCtx();
        return;
      }
      if (editingId) {
        cancelEdit();
        return;
      }
      api.closeTodo();
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      const f = document.activeElement && document.activeElement.closest
        ? document.activeElement.closest('form')
        : null;
      if (f) f.requestSubmit();
    }
  });

  /* ---------------- 启动 ---------------- */

  (async function boot() {
    try {
      await Q.pomo.init();
    } catch (e) {}
    taskCat.innerHTML = (Q.pomo.cats() || [])
      .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`)
      .join('');
    render();
    api.onFocusState(() => render());
    setInterval(render, 30000);   // 让「还剩 X 分钟」跟着走
  })();
})();
