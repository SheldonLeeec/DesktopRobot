/* 桌面便签：内容是主进程推过来的，动作也全部回主进程。 */
(function () {
  const api = window.petAPI;
  if (!api) return;

  const $ = (s) => document.querySelector(s);
  const ttl = $('[data-title]');
  const when = $('[data-when]');
  let current = null;

  const pad = (n) => String(n).padStart(2, '0');
  function clock(ts) {
    const d = new Date(ts);
    const now = new Date();
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
    const tm = new Date(now);
    tm.setDate(tm.getDate() + 1);
    if (d.toDateString() === tm.toDateString()) return `明天 ${hm}`;
    return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  }

  api.onNoteData(function (r) {
    if (!r) return;
    current = r;
    ttl.textContent = r.title || '提醒';

    // 晚间汇总不是一条「待办」，没有完成/稍后再提的说法
    const review = r.kind === 'review';
    document.querySelector('[data-done]').style.display = review ? 'none' : '';
    document.querySelector('[data-snooze]').style.display = review ? 'none' : '';
    document.querySelector('[data-open-todo]').style.display = review ? '' : 'none';

    if (r.sub) {
      // 晚间汇总这类：第二行直接写清单
      when.textContent = r.sub;
      return;
    }
    const late = Number(r.late) || 0;
    if (r.missed) when.textContent = `原定 ${clock(r.dueAt)} · 那会儿你不在`;
    else if (late > 60000) when.textContent = `原定 ${clock(r.dueAt)} · 已晚 ${Math.round(late / 60000)} 分钟`;
    else when.textContent = `${clock(r.dueAt)} 到点`;
  });

  $('[data-done]').addEventListener('click', function () {
    if (current) api.noteDone(current.id);
  });
  $('[data-snooze]').addEventListener('click', function () {
    if (current) api.noteSnooze(current.id, 10);
  });
  $('[data-close]').addEventListener('click', function () {
    if (current) api.noteClose(current.id);
  });
  $('[data-open-todo]').addEventListener('click', function () {
    api.openTodo();
    if (current) api.noteClose(current.id);
  });

  const drag = $('[data-drag]');
  drag.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    if (e.target.closest && e.target.closest('button')) return;
    api.noteDragStart();
  });
  window.addEventListener('pointerup', function () {
    api.noteDragEnd();
  });
  window.addEventListener('pointercancel', function () {
    api.noteDragEnd();
  });
})();
