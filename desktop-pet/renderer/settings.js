(function () {
  const api = window.petAPI;
  const $ = (id) => document.getElementById(id);
  const msg = (t) => { $('msg').textContent = t || ''; };

  /* 开关：class 只管好看，aria-checked 给读屏和测试用 */
  function setSw(el, on) {
    if (!el) return;
    el.classList.toggle('on', !!on);
    el.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  function swOn(el) { return !!(el && el.classList.contains('on')); }

  function prettyHotkey(accel) {
    const a = String(accel || '').trim();
    if (!a) return '不设快捷键';
    return a
      .replace('CommandOrControl', 'Ctrl')
      .replace('Command', 'Cmd')
      .replace(/\+/g, ' + ');
  }

  /* 快捷键下拉里没有的（手改过 config.json）就临时补一个，别显示成空的 */
  function fillHotkey(value) {
    const sel = $('hotkey');
    const v = value == null ? 'CommandOrControl+Alt+A' : String(value);
    if (v && !Array.from(sel.options).some((o) => o.value === v)) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = prettyHotkey(v);
      sel.appendChild(o);
    }
    sel.value = v;
  }

  function readSwitches() {
    return {
      autoFill: swOn($('swAuto')),
      autoPage: swOn($('swAutoPage')),
      hideWithBridge: swOn($('swHide'))
    };
  }

  /* ---------------- 饮食助手 ---------------- */

  async function loadDiet() {
    if (!api.dietCommand) return;
    const d = await api.dietCommand('get');
    if (!d) return;
    const p = d.profile || {};
    const s = d.settings || {};

    $('dSex').value = p.sex === 'female' ? 'female' : 'male';
    $('dYear').value = String(p.birthYear || 2000);
    $('dHeight').value = String(p.heightCm || 175);
    $('dWeight').value = String(p.weightKg || 70);
    $('dTargetWeight').value = String(p.targetWeightKg || 65);
    $('dActivity').value = String(p.activity || 1.375);
    $('dDeficit').value = String(p.deficit === 300 ? 300 : 500);

    const t = d.targets || {};
    const warn = (t.warnings && t.warnings[0]) || '';
    $('dTarget').textContent = t.kcal ? `${t.kcal}${warn ? '（' + warn + '）' : ''}` : '—';

    setSw($('swDWater'), s.remindWater !== false);
    setSw($('swDFruit'), s.remindFruit !== false);
    setSw($('swDVeg'), s.remindVeg !== false);
    setSw($('swDProtein'), s.remindProtein !== false);
    setSw($('swDLog'), s.remindLog !== false);
    $('dQuietFrom').value = s.quietFrom || '22:30';
    $('dQuietTo').value = s.quietTo || '07:30';
  }

  async function saveDietFields() {
    if (!api.dietCommand) return;
    const year = Number($('dYear').value);
    const height = Number($('dHeight').value);
    const weight = Number($('dWeight').value);
    const target = Number($('dTargetWeight').value);
    if (!(year > 1920 && year <= new Date().getFullYear())) throw Error('出生年填得不太对');
    if (!(height >= 120 && height <= 230)) throw Error('身高请填 120~230 cm');
    if (!(weight >= 25 && weight <= 300)) throw Error('体重请填 25~300 kg');
    if (!(target >= 25 && target <= 300)) throw Error('目标体重请填 25~300 kg');

    await api.dietCommand('profile', {
      sex: $('dSex').value,
      birthYear: year,
      heightCm: height,
      weightKg: weight,
      targetWeightKg: target,
      activity: Number($('dActivity').value),
      deficit: Number($('dDeficit').value)
    });

    const d = await api.dietCommand('settings', {
      remindWater: swOn($('swDWater')),
      remindFruit: swOn($('swDFruit')),
      remindVeg: swOn($('swDVeg')),
      remindProtein: swOn($('swDProtein')),
      remindLog: swOn($('swDLog')),
      quietFrom: $('dQuietFrom').value || '22:30',
      quietTo: $('dQuietTo').value || '07:30'
    });
    if (d && d.targets) {
      const warn = (d.targets.warnings && d.targets.warnings[0]) || '';
      $('dTarget').textContent = `${d.targets.kcal}${warn ? '（' + warn + '）' : ''}`;
    }
  }

  async function load() {
    if (!api || !api.getConfig) return;
    const cfg = await api.getConfig();

    $('baseUrl').value = cfg.baseUrl || '';
    $('model').value = cfg.model || '';
    $('apiKey').value = cfg.apiKey || '';
    $('temperature').value = cfg.temperature == null ? '0.7' : String(cfg.temperature);
    $('chatLevel').value = String(cfg.chatLevel == null ? 2 : cfg.chatLevel);
    $('appLevel').value = String(cfg.appLevel == null ? 3 : cfg.appLevel);
    const ps = Number(cfg.petScale);
    $('petScale').value = [0.7, 0.8, 0.9, 1].indexOf(ps) >= 0 ? String(ps) : '1';

    setSw($('swAuto'), cfg.autoFill !== false);
    setSw($('swAutoPage'), !!cfg.autoPage);
    setSw($('swHide'), cfg.hideWithBridge !== false);
    $('pageLimit').value = String(Number(cfg.pageLimit) || 30);
    fillHotkey(cfg.answerHotkey);
    setSw($('swShot'), !!cfg.shotMode);
    $('visionModel').value = cfg.visionModel || '';
    $('visionBaseUrl').value = cfg.visionBaseUrl || '';
    $('visionApiKey').value = cfg.visionApiKey || '';

    /* 联机 */

    // 启动时如果这个键被别的软件占了，主进程会留空；别显示成「已生效」
    if ('hotkeyActive' in cfg && cfg.answerHotkey && !cfg.hotkeyActive) {
      msg('这个快捷键可能被别的软件占用了，换一个再保存');
    }

    /* 浏览器连着的时候以它的实际状态为准：
       比如刚在扩展弹窗里改过「自动翻页」，这里要跟着显示，而不是看本地缓存 */
    try {
      const s = api.bridgeStatus ? await api.bridgeStatus() : null;
      const live = s && s.connected && s.page && s.page.cfg;
      if (live) {
        setSw($('swAuto'), live.autoFill !== false);
        setSw($('swAutoPage'), !!live.autoPage);
        setSw($('swHide'), live.hideWithBridge !== false);
        $('pageLimit').value = String(Number(live.pageLimit) || 30);
      }
    } catch (_) {}
    try { await loadDiet(); } catch (_) {}
    setTimeout(fitHeight, 60);
  }

  async function save() {
    const cfg = {
      baseUrl: $('baseUrl').value.trim() || 'https://api.deepseek.com/v1',
      model: $('model').value.trim() || 'deepseek-chat',
      apiKey: $('apiKey').value.trim(),
      temperature: $('temperature').value.trim() === '' ? 0.7 : Number($('temperature').value),
      chatLevel: Number($('chatLevel').value),
      appLevel: Number($('appLevel').value),
      petScale: Number($('petScale').value) || 1,
      autoFill: swOn($('swAuto')),
      autoPage: swOn($('swAutoPage')),
      pageLimit: Number($('pageLimit').value) || 30,
      hideWithBridge: swOn($('swHide')),
      answerHotkey: $('hotkey').value,
      shotMode: swOn($('swShot')),
      visionModel: $('visionModel').value.trim(),
      visionBaseUrl: $('visionBaseUrl').value.trim(),
      visionApiKey: $('visionApiKey').value.trim()
    };

    // 和扩展一样的联动：翻页必须填；不填就不翻页
    if (cfg.autoPage) cfg.autoFill = true;
    if (!cfg.autoFill) cfg.autoPage = false;

    try {
      const url = new URL(cfg.baseUrl);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    } catch (_) { msg('请输入有效的 http 或 https 地址'); $('baseUrl').focus(); return; }
    if (!Number.isFinite(cfg.temperature) || cfg.temperature < 0 || cfg.temperature > 2) {
      msg('温度请填写 0 到 2'); $('temperature').focus(); return;
    }

    try {
      await saveDietFields();
    } catch (err) {
      msg(String((err && err.message) || err).replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, ''));
      return;
    }

    if ($('save').disabled) return;
    $('save').disabled = true;
    msg('正在保存…');
    try {
      const r = await api.saveConfig(cfg);
      if (!r || !r.ok) {
        msg('保存失败，检查文件权限');
        return;
      }

      // 快捷键被别的软件占了：保留原来的键，并说清楚，不假装保存成功
      if (r.hotkey && r.hotkey.ok === false) {
        fillHotkey(r.hotkey.kept || '');
        msg('已保存，但 ' + prettyHotkey(r.hotkey.accel) + ' 被别的软件占用了，仍用 ' + prettyHotkey(r.hotkey.kept));
        return;
      }

      if (!r.pushed) {
        msg('已保存；浏览器没连上，连上后会自动同步');
        setTimeout(() => api.closeSettings(), 1700);
        return;
      }

      msg('已保存');
      setTimeout(() => api.closeSettings(), 500);
    } catch (_) {
      msg('保存失败，请重试');
    } finally {
      $('save').disabled = false;
    }
  }

  document.querySelectorAll('[data-x]').forEach((b) => {
    b.addEventListener('click', () => api.closeSettings());
  });

  /* 三段导航：一次只显示一页，别把所有开关摊在一起 */
  function fitHeight() {
    if (!api.resizeSettings) return;
    const body = document.querySelector('.body');
    const card = document.querySelector('.card');
    const sec = document.querySelector('[data-pane-body]:not([hidden])');
    if (!body || !card) return;
    const cs = getComputedStyle(body);
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    // body 是 flex:1，scrollHeight 永远等于当前窗口高度；要量里面那一页的真实高度
    const need = sec ? sec.getBoundingClientRect().height + pad + 24 : body.scrollHeight;
    const chrome = card.getBoundingClientRect().height - body.getBoundingClientRect().height;
    api.resizeSettings(Math.round(need + chrome + 6));
  }

  function showPane(name) {
    document.querySelectorAll('[data-pane-body]').forEach((p) => {
      p.hidden = p.getAttribute('data-pane-body') !== name;
    });
    document.querySelectorAll('[data-pane]').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-pane') === name);
    });
    const body = document.querySelector('.body');
    if (body) body.scrollTop = 0;
    setTimeout(fitHeight, 30);
  }
  document.querySelectorAll('[data-pane]').forEach((b) => {
    b.addEventListener('click', () => showPane(b.getAttribute('data-pane')));
  });

  $('swAuto').addEventListener('click', () => {
    const on = !swOn($('swAuto'));
    setSw($('swAuto'), on);
    if (!on) setSw($('swAutoPage'), false);
  });

  $('swAutoPage').addEventListener('click', () => {
    const on = !swOn($('swAutoPage'));
    setSw($('swAutoPage'), on);
    if (on) setSw($('swAuto'), true);
  });

  $('swHide').addEventListener('click', () => setSw($('swHide'), !swOn($('swHide'))));
  $('swShot').addEventListener('click', () => setSw($('swShot'), !swOn($('swShot'))));


  ['swDWater', 'swDFruit', 'swDVeg', 'swDProtein', 'swDLog'].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener('click', () => setSw(el, !swOn(el)));
  });

  $('save').addEventListener('click', save);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') api.closeSettings();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
  });

  // 标题栏拖动整窗
  const hd = document.querySelector('.hd');
  hd.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button')) return;
    api.dragSettingsStart();
  });
  window.addEventListener('pointerup', () => api.dragSettingsEnd());

  load().catch(() => msg('读取设置失败，请关闭后重试'));
})();
