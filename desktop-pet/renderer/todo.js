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
  const taskDue = $('[data-task-due]');
  const taskList = $('[data-task-list]');
  const doneList = $('[data-done-list]');
  const doneBox = $('[data-done-box]');
  const remindForm = $('[data-remind-form]');
  const remindTitle = $('[data-remind-title]');
  const remindAt = $('[data-remind-at]');
  const remindList = $('[data-remind-list]');
  const errEl = $('[data-err]');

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

  function taskItem(t) {
    const due = Number(t.dueAt) || 0;
    const late = due > 0 && due < Date.now() && !t.completed;
    return `<li class="item${late ? ' od' : ''}${t.completed ? ' done' : ''}" data-task="${esc(t.id)}">
      <button class="chk" data-done-task="${esc(t.id)}" title="${t.completed ? '恢复' : '标记完成'}"></button>
      <div class="mid">
        <div class="t">${esc(t.title)}</div>
        ${due ? `<div class="sub">${late ? '已逾期 · ' : '截止 '}${fmt(due)}</div>` : ''}
      </div>
      <button class="del" data-del-task="${esc(t.id)}" title="删除">×</button>
    </li>`;
  }

  function renderTasks() {
    const all = Q.pomo.tasks() || [];
    const open = all
      .filter((t) => !t.completed)
      .sort((a, b) => {
        const da = Number(a.dueAt) || Infinity;
        const db = Number(b.dueAt) || Infinity;
        if (da !== db) return da - db;
        return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
      });
    const done = all.filter((t) => t.completed);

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
    return `<li class="item rem${cls}" data-reminder="${esc(r.id)}" data-overdue="${late ? '1' : '0'}">
      <div class="ico">⏰</div>
      <div class="mid">
        <div class="t">${esc(r.title)}</div>
        <div class="sub">${fmt(due)} · ${status}</div>
      </div>
      <button class="mini-btn" data-done-reminder="${esc(r.id)}" title="标记完成">完成</button>
      <button class="del" data-del-reminder="${esc(r.id)}" title="删除">×</button>
    </li>`;
  }

  function renderReminders() {
    // 已提醒且便签被关掉的，不再占着列表（数据里留 dismissedAt 备查）
    const list = (Q.pomo.reminders() || []).filter((r) => !r.doneAt && !(r.firedAt && r.dismissedAt));
    remindList.innerHTML = list.map(remindItem).join('');
    $('[data-remind-count]').textContent = list.length ? `${list.length} 条` : '';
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
    const snap = await Q.pomo.addTask(title, taskCat.value, fromInput(taskDue.value));
    if (snap) {
      taskTitle.value = '';
      taskDue.value = '';
      taskTitle.focus();
    }
  });

  remindForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const at = fromInput(remindAt.value);
    if (!at) {
      showErr('先选一个时间，再点 ＋');
      remindAt.focus();
      return;
    }
    const title = remindTitle.value.trim() || '提醒';
    try {
      await Q.pomo.run('reminderAdd', { title, dueAt: at });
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
    if (btn.dataset.doneReminder) {
      await Q.pomo.doneReminder(btn.dataset.doneReminder);
      return;
    }
    if (btn.dataset.delReminder) {
      await Q.pomo.delReminder(btn.dataset.delReminder);
      return;
    }
    if (btn.dataset.quick) {
      quick(btn.dataset.quick);
    }
  });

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
    if (e.key === 'Escape') api.closeTodo();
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
