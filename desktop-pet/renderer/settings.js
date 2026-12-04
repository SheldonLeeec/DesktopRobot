(function () {
  const api = window.petAPI;
  const $ = (id) => document.getElementById(id);
  const msg = (t) => { $('msg').textContent = t || ''; };
  let appearance = { palette: 'cream', skin: 'cabin', font: 'system', fontWeight: 400 };

  function renderAppearance() {
    const t = window.QCTheme;
    if (!t || !$('paletteGrid') || !$('skinGrid')) return;
    $('paletteGrid').innerHTML = Object.entries(t.palettes).map(([id, p]) =>
      `<button type="button" class="palette-card" data-palette="${id}" aria-pressed="${appearance.palette === id}">` +
      `<span class="swatches">${p.colors.map((c) => `<i style="background:${c}"></i>`).join('')}</span><b>${p.name}</b></button>`
    ).join('');
    const v = t.frameVersion || '';
    const swatch = (s) => {
      const fr = s.frame;
      const url = "url('" + new URL(fr.src, location.href).href + '?v=' + v + "')";
      return `<i class="skin-swatch" style="border-image:${url} ${fr.st} ${fr.sr} ${fr.sb} ${fr.sl} / 12px stretch"></i>`;
    };
    $('skinGrid').innerHTML = Object.entries(t.skins).map(([id, s]) =>
      `<button type="button" class="skin-card" data-skin="${id}" aria-pressed="${appearance.skin === id}">` +
      `<b>${s.name}</b><span>${s.note}</span>${swatch(s)}</button>`
    ).join('');
    /* 只列本机真的装了的字体：FONT_READY 是 theme.js 用 canvas 量出来的。
       如果配置里选了一个这台机器没有的字体，自动退回系统默认，避免显示成方块。 */
    const ready = t.fontReady || {};
    const fontIds = Object.keys(t.fonts).filter((id) => ready[id] !== false);
    if (!t.fonts[appearance.font] || ready[appearance.font] === false) appearance.font = 'system';
    $('fontList').innerHTML = fontIds.map((id) => {
      const f = t.fonts[id];
      const stack = f.stack === 'inherit' ? '' : f.stack.replace(/"/g, "'");
      return `<button type="button" class="font-card" data-font="${id}" aria-pressed="${appearance.font === id}" title="${f.note}">` +
        `<b style="font-family:${stack || 'inherit'}">${f.name}</b></button>`;
    }).join('');
    $('fontCount').textContent = fontIds.length + ' 款 · 本机已安装';
    $('fontWeightRow').innerHTML = t.weights.map((w) =>
      `<button type="button" data-weight="${w.v}" aria-pressed="${appearance.fontWeight === w.v}">${w.name}</button>`).join('');

    const p = t.palettes[appearance.palette];
    const s = t.skins[appearance.skin];
    $('appearanceTitle').textContent = s.name + ' · ' + (appearance.skin === 'cloud' ? '晴空试作' : p.name);
    $('appearanceDesc').textContent = s.note + '；' + (appearance.skin === 'cloud' ? '本款使用专属晴空配色，切回其他皮肤后恢复所选配色' : p.note) + '。';
    t.apply(appearance);
    paintFontPreview();
  }

  /* 预览用的是同一套字体栈，所以看到的就是窗口里实际生效的样子 */
  function paintFontPreview() {
    const t = window.QCTheme;
    if (!t) return;
    const f = t.fonts[appearance.font] || t.fonts.system;
    const stack = f.stack === 'inherit' ? '' : f.stack;
    ['fontPreviewCn', 'fontPreviewEn', 'fontPreviewNum'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.style.fontFamily = stack;
      el.style.fontWeight = String(appearance.fontWeight);
    });
    $('fontNote').textContent = '当前：' + f.name + ' · ' + appWeights() + '。只列出这台电脑真的装了的字体，没装的不显示、选了也不会掉字。';
  }
  function appWeights() {
    const t = window.QCTheme;
    const w = (t && t.weights || []).find((x) => x.v === appearance.fontWeight);
    return w ? w.name : '常规';
  }

  function chooseAppearance(kind, value) {
    const t = window.QCTheme;
    if (!t || !t[kind + 's'] || !t[kind + 's'][value]) return;
    appearance[kind] = value;
    if (kind === 'skin' && value === 'cloud') appearance.font = 'system';
    renderAppearance();
  }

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

  /* 这一组字段会推给浏览器扩展。保存时只有当它们真的变了，
     才需要提「扩展没连上」——不然改个 API Key 也弹一句「浏览器没连上」，
     用户会以为保存失败或跟浏览器有什么关系。 */
  function answerUi() {
    return {
      autoFill: swOn($('swAuto')),
      autoPage: swOn($('swAutoPage')),
      pageLimit: Number($('pageLimit').value) || 30,
      hideWithBridge: swOn($('swHide')),
      shotMode: swOn($('swShot')),
      visionModel: $('visionModel').value.trim(),
      visionBaseUrl: $('visionBaseUrl').value.trim(),
      visionApiKey: $('visionApiKey').value.trim()
    };
  }

  let loadedAnswer = null;
  const sameAnswer = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});

  function readSwitches() {
    return {
      autoFill: swOn($('swAuto')),
      autoPage: swOn($('swAutoPage')),
      hideWithBridge: swOn($('swHide'))
    };
  }

  /* ---------------- 饮食助手 ---------------- */

  /* 提醒开关和配置字段的对应表。加一条提醒，就要在这里补一行 —— 
     少一行就等于「设置里有开关、引擎不认」，上一版就是这样漏掉饭点记录的。 */
  const DIET_SWITCHES = [
    ['swDDiet', 'remindDiet'],
    ['swDWater', 'remindWater'],
    ['swDFruit', 'remindFruit'],
    ['swDVeg', 'remindVeg'],
    ['swDProtein', 'remindProtein'],
    ['swDLog', 'remindLog'],
    ['swDEmpty', 'remindEmptyCalorie'],
    ['swDDaily', 'remindDaily'],
    ['swDMicro', 'remindMicro']
  ];

  /* 总开关关掉时，子开关变灰点不动：不然点了没反应，还以为坏了 */
  function paintDietMaster() {
    const on = swOn($('swDDiet'));
    for (const [id] of DIET_SWITCHES) {
      if (id === 'swDDiet') continue;
      const row = $(id) && $(id).closest('.swrow');
      if (row) row.classList.toggle('mute', !on);
    }
  }

  /* 提醒开关点了立刻写盘。以前必须再点一次「保存」，
     很多人关完就退出去了，晚上照样被催，看起来就是「关不掉」。 */
  async function saveDietSwitches() {
    if (!api.dietCommand) return;
    const patch = {};
    for (const [id, key] of DIET_SWITCHES) if ($(id)) patch[key] = swOn($(id));
    if ($('swDFast')) patch.fastPlan = swOn($('swDFast')) ? '16:8' : 'off';
    if ($('dQuietFrom')) patch.quietFrom = $('dQuietFrom').value || '22:30';
    if ($('dQuietTo')) patch.quietTo = $('dQuietTo').value || '07:30';
    try { await api.dietCommand('settings', patch); } catch (_) {}
  }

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

    setSw($('swDDiet'), s.remindDiet !== false);
    setSw($('swDWater'), s.remindWater !== false);
    setSw($('swDFast'), s.fastPlan === '16:8');
    setSw($('swDFruit'), s.remindFruit !== false);
    setSw($('swDVeg'), s.remindVeg !== false);
    setSw($('swDProtein'), s.remindProtein !== false);
    setSw($('swDLog'), s.remindLog !== false);
    setSw($('swDEmpty'), s.remindEmptyCalorie !== false);
    setSw($('swDDaily'), s.remindDaily !== false);
    setSw($('swDMicro'), s.remindMicro !== false);
    paintDietMaster();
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

    /* 提醒开关统一从 DIET_SWITCHES 取值：避免加了一个开关、
       保存时又忘了带上，变成「设置页关了、引擎还开着」。 */
    const sw = {};
    for (const [id, key] of DIET_SWITCHES) if ($(id)) sw[key] = swOn($(id));
    const d = await api.dietCommand('settings', Object.assign(sw, {
      fastPlan: swOn($('swDFast')) ? '16:8' : 'off',
      quietFrom: $('dQuietFrom').value || '22:30',
      quietTo: $('dQuietTo').value || '07:30'
    }));
    if (d && d.targets) {
      const warn = (d.targets.warnings && d.targets.warnings[0]) || '';
      $('dTarget').textContent = `${d.targets.kcal}${warn ? '（' + warn + '）' : ''}`;
    }
  }

  /* ---------------- 自动更新 ----------------
   * 更新是桌宠自己的事，和房间无关，所以入口在主设置里。
   * 失败时别把机器码甩给用户：404 / 403 在换源和私有仓库时很常见。
   */
  const UPD_ERR = {
    rate: '更新源请求配额用完，过一会儿再试',
    'http-404': '更新源上没找到版本索引（HTTP 404）。当前版本照常用，不影响联机',
    'http-403': '更新源拒绝访问（HTTP 403）：分享链接不完整时会出现，检查更新源是否填了完整地址',
    'http-429': '请求太频繁，过一会儿再试',
    source: '更新源地址不合法，只接受 https 开头的完整地址',
    'no-updater': '更新模块没启动，重启桌宠再试',
    'bad-sender': '窗口校验没过，关掉设置重新打开再试',
    busy: '上一次检查还没结束，稍等一下',
    assets: '这个版本没有对应的更新包',
    version: '更新包版本号不合法，已忽略',
    json: '更新源返回的内容不对',
    signature: '签名校验失败，已拒绝安装',
    'zip-hash': '安装包哈希不对，已拒绝安装',
    'not-writable': '程序目录不可写，把整个文件夹移到非系统目录再试',
    'no-backup': '没有可回滚的备份',
    'apply-failed': '没能排上退出时安装，重启桌宠再试'
  };
  function updErrText(reason) {
    const r = String(reason || '');
    if (UPD_ERR[r]) return UPD_ERR[r];
    if (/^http-5\d\d$/.test(r)) return '更新源暂时不可用（' + r + '），过一会儿再试';
    if (/timeout|fetch|network|ENOTFOUND|ECONN|abort/i.test(r)) return '网络连不上更新源，检查网络后重试';
    return r ? ('暂时没查到（' + r + '）') : '未知原因';
  }

  async function refreshUpd() {
    try {
      const r = await api.updateStatus();
      const st = r && r.status;
      if (!st) return;
      let host = '';
      try { host = st.source ? new URL(st.source).host : ''; } catch (e) {}
      $('updStatus').textContent = '当前版本 ' + st.version +
        (host ? ' · 更新源 ' + host : '') +
        (st.staged ? ' · 已下载 ' + st.staged : '') +
        (st.writable ? '' : ' · 目录不可写');
    } catch (e) {}
  }

  async function load() {
    if (!api || !api.getConfig) return;
    const cfg = await api.getConfig();

    appearance = {
      palette: window.QCTheme && window.QCTheme.palettes[cfg.appearancePalette] ? cfg.appearancePalette : 'cream',
      skin: window.QCTheme && window.QCTheme.skins[cfg.appearanceSkin] ? cfg.appearanceSkin : 'cabin',
      font: window.QCTheme && window.QCTheme.fonts[cfg.appearanceFont] ? cfg.appearanceFont : 'system',
      fontWeight: [300, 400, 500, 600].includes(Number(cfg.appearanceFontWeight)) ? Number(cfg.appearanceFontWeight) : 400
    };
    renderAppearance();

    $('baseUrl').value = cfg.baseUrl || '';
    $('model').value = cfg.model || '';
    $('apiKey').value = cfg.apiKey || '';
    $('temperature').value = cfg.temperature == null ? '0.7' : String(cfg.temperature);
    $('chatLevel').value = String(cfg.chatLevel == null ? 2 : cfg.chatLevel);
    $('appLevel').value = String(cfg.appLevel == null ? 3 : cfg.appLevel);
    const ps = Number(cfg.petScale);
    $('petScale').value = [0.7, 0.8, 0.9, 1].indexOf(ps) >= 0 ? String(ps) : '1';

    /* 启动与更新：这是整个桌宠的行为，不归「好友与联机」管 */
    setSw($('swAutoStart'), cfg.peerAutoStart === true);
    setSw($('swAutoJoin'), cfg.peerAutoJoin !== false);
    setSw($('swLobby'), cfg.peerLobbyAuto !== false);
    /* 提醒：待办回顾 / 专注结束通知，和生活助手那组一起在「生活助手」页 */
    setSw($('swReview'), cfg.eveningReview !== false);
    setSw($('swFocusNotice'), cfg.focusNotice !== false);
    setSw($('swMailbox'), cfg.peerMailbox === true);
    setSw($('swDiscover'), cfg.peerDiscoverable === true);
    setSw($('swMailAccept'), cfg.peerAcceptRequests !== false);
    setSw($('swMailKeep'), cfg.peerKeepPendingText === true);
    $('mailRelays').value = cfg.peerMailRelays || '';
    /* 开关是「总意愿」，peerJoinIntent 是「上次是不是自己退出的」。
       主动退房后总开关还是开的，但这次启动不会进 —— 必须说出来，
       否则用户会以为开关坏了。 */
    if ($('autoJoinHint')) {
      $('autoJoinHint').style.display = cfg.peerJoinIntent === false ? '' : 'none';
    }
    $('updMode').value = cfg.peerUpdateMode || 'notify';
    $('updEvery').value = String(cfg.peerUpdateEvery == null ? 60 : cfg.peerUpdateEvery);
    $('updBase').value = cfg.peerUpdateBase || '';
    refreshUpd();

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
    loadedAnswer = answerUi();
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
      eveningReview: swOn($('swReview')),
      focusNotice: swOn($('swFocusNotice')),
      petScale: Number($('petScale').value) || 1,
      appearancePalette: appearance.palette,
      appearanceSkin: appearance.skin,
      appearanceFont: appearance.font,
      appearanceFontWeight: appearance.fontWeight,
      autoFill: swOn($('swAuto')),
      autoPage: swOn($('swAutoPage')),
      pageLimit: Number($('pageLimit').value) || 30,
      hideWithBridge: swOn($('swHide')),
      answerHotkey: $('hotkey').value,
      shotMode: swOn($('swShot')),
      visionModel: $('visionModel').value.trim(),
      visionBaseUrl: $('visionBaseUrl').value.trim(),
      visionApiKey: $('visionApiKey').value.trim(),
      /* 启动与更新：桌宠级设置，跟着「保存」一起落盘 */
      peerAutoStart: swOn($('swAutoStart')),
      peerAutoJoin: swOn($('swAutoJoin')),
      peerLobbyAuto: swOn($('swLobby')),
      peerUpdateMode: $('updMode').value,
      peerUpdateEvery: Number($('updEvery').value) || 0,
      peerUpdateBase: $('updBase').value.trim(),
      /* 信箱：漏一个键，保存时会被 DEFAULT_CONFIG 清回默认 */
      peerMailbox: swOn($('swMailbox')),
      peerDiscoverable: swOn($('swDiscover')),
      peerAcceptRequests: swOn($('swMailAccept')),
      peerKeepPendingText: swOn($('swMailKeep')),
      peerMailRelays: $('mailRelays').value.trim()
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
    const answerChanged = !sameAnswer(loadedAnswer, answerUi());
    try {
      const r = await api.saveConfig(cfg);
      if (!r || !r.ok) {
        /* 联机/启动字段由主进程的白名单校验，失败时带的是 peer:key:reason，
           别一律显示「检查文件权限」 */
        const er = String((r && r.error) || '');
        if (er.indexOf('peer:') === 0) {
          const parts = er.split(':');
          msg(parts[2] === 'url' ? '更新源要填完整的 https 地址'
            : parts[2] === 'too-long' ? '更新源地址太长了'
            : '保存失败：' + (parts[1] || '设置') + ' ' + (parts[2] || '格式不对'));
        } else {
          msg('保存失败，检查文件权限');
        }
        return;
      }

      /* 开机自启由系统登录项决定：写不进去就留在这一页说清楚，别假装成功 */
      if (cfg.peerAutoStart === true && r.autoStart === false) {
        setSw($('swAutoStart'), false);
        msg('其它设置已保存，但系统没有接受开机自启；可以稍后再试，或手动把启动快捷方式放进「启动」文件夹');
        return;
      }

      // 快捷键被别的软件占了：保留原来的键，并说清楚，不假装保存成功
      if (r.hotkey && r.hotkey.ok === false) {
        fillHotkey(r.hotkey.kept || '');
        msg('已保存，但 ' + prettyHotkey(r.hotkey.accel) + ' 被别的软件占用了，仍用 ' + prettyHotkey(r.hotkey.kept));
        return;
      }

      /* 主进程会用白名单校验外观。如果它还是旧版本（比如新加了一套皮肤之后
         没有重启桌宠），这里会被静默退回上一套皮肤 —— 表现就是「点了保存但没锁住」。
         保存后回读一次，对不上就直说，别让用户反复点。 */
      try {
        const got = await api.getAppearance();
        if (got && got.skin !== cfg.appearanceSkin) {
          msg('外观没写进去：正在运行的桌宠还是旧版本，退出桌宠后重新启动再试');
          return;
        }
        if (got && got.palette !== cfg.appearancePalette) {
          msg('配色没写进去：正在运行的桌宠还是旧版本，退出桌宠后重新启动再试');
          return;
        }
      } catch (_) {}

      /* 保存成功就留在这一页。以前会自动关窗，但用户常常还要接着改下一项；
         而且「窗口自己消失」很像保存失败，体验很怪。 */
      loadedAnswer = answerUi();
      if (!r.pushed && answerChanged) {
        msg('已保存；答题设置会在浏览器扩展连上后自动同步');
      } else {
        msg('已保存');
      }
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

  $('paletteGrid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-palette]');
    if (b) chooseAppearance('palette', b.dataset.palette);
  });
  $('fontList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-font]');
    if (!b) return;
    appearance.font = b.dataset.font;
    renderAppearance();
  });
  $('fontWeightRow').addEventListener('click', (e) => {
    const b = e.target.closest('[data-weight]');
    if (!b) return;
    appearance.fontWeight = Number(b.dataset.weight);
    renderAppearance();
  });

  $('skinGrid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-skin]');
    if (b) chooseAppearance('skin', b.dataset.skin);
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
  $('swAutoStart').addEventListener('click', () => setSw($('swAutoStart'), !swOn($('swAutoStart'))));
  $('swAutoJoin').addEventListener('click', () => setSw($('swAutoJoin'), !swOn($('swAutoJoin'))));
  $('swMailbox').addEventListener('click', () => {
    const on = !swOn($('swMailbox'));
    setSw($('swMailbox'), on);
    /* 关信箱时把「可被发现」一起收起来：没有信箱就发不出绑定，
       留着一个开着的开关只会让人以为还在生效。 */
    if (!on) setSw($('swDiscover'), false);
  });
  $('swDiscover').addEventListener('click', () => {
    if (!swOn($('swMailbox'))) { msg('先打开「启用离线信箱」'); return; }
    setSw($('swDiscover'), !swOn($('swDiscover')));
  });
  $('swMailAccept').addEventListener('click', () => setSw($('swMailAccept'), !swOn($('swMailAccept'))));
  $('swMailKeep').addEventListener('click', () => setSw($('swMailKeep'), !swOn($('swMailKeep'))));

  /* ---------------- 更新按钮 ---------------- */

  $('updCheck').addEventListener('click', async () => {
    $('updStatus').textContent = '正在检查…';
    const r = await api.updateCheck(true).catch(() => null);
    if (!r || !r.ok) {
      $('updStatus').textContent = '检查失败：' + updErrText(r && r.reason);
      return;
    }
    if (r.state === 'latest') $('updStatus').textContent = '已是最新版本';
    else if (r.state === 'available') $('updStatus').textContent = '发现 ' + r.version + '；点「下载并安装」';
    else if (r.state === 'staged') $('updStatus').textContent = '已下载 ' + r.version + '，退出后安装';
    else if (r.state === 'off') $('updStatus').textContent = '自动检查已关闭';
    else $('updStatus').textContent = '状态：' + (r.state || '未知');
  });

  $('updInstall').addEventListener('click', async () => {
    $('updStatus').textContent = '正在下载并校验…';
    const r = await api.updateInstall().catch(() => null);
    if (!r || !r.ok) {
      $('updStatus').textContent = '没能安装：' + updErrText(r && r.reason);
      return;
    }
    if (r.state === 'installing') {
      $('updStatus').textContent = '正在退出并安装 ' + (r.version || '') + '…';
      return;
    }
    $('updStatus').textContent = r.state === 'latest' ? '已是最新版本' : '状态：' + (r.state || '未知');
  });

  $('updRollback').addEventListener('click', async () => {
    const r = await api.updateRollback().catch(() => null);
    if (!r || !r.ok) $('updStatus').textContent = '回滚失败：' + updErrText(r && r.reason);
    else $('updStatus').textContent = '正在回滚并重启…';
  });

  /* 后台检查完也要能推到这里，不用用户手动点 */
  if (api.onUpdate) {
    api.onUpdate((s) => {
      if (!s) return;
      if (s.state === 'available') $('updStatus').textContent = '发现新版本 ' + s.version;
      else if (s.state === 'staged') $('updStatus').textContent = '已下载 ' + s.version + '，退出后安装';
      else if (s.state === 'error') $('updStatus').textContent = '检查失败：' + updErrText(s.reason);
    });
  }


  /* 提醒开关：点了立刻生效（写盘 + 引擎立刻按新值判断），不用再点「保存」。
     「关不掉」的一半原因就是：关掉之后没保存，晚上照旧被催。 */
  DIET_SWITCHES.map(([id]) => id).concat(['swDFast']).forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('click', () => {
      setSw(el, !swOn(el));
      if (id === 'swDDiet') paintDietMaster();
      saveDietSwitches();
    });
  });

  /* 待办回顾 / 专注结束通知存在 config.json 里，同样点了就写 */
  ['swReview', 'swFocusNotice'].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('click', () => {
      setSw(el, !swOn(el));
      try {
        api.saveConfig({
          eveningReview: swOn($('swReview')),
          focusNotice: swOn($('swFocusNotice'))
        });
      } catch (_) {}
    });
  });

  $('save').addEventListener('click', save);

  /* 重看新手引导：不关设置窗口，向导会浮在上面 */
  const replay = $('replayWelcome');
  if (replay) replay.addEventListener('click', () => api.openWelcome());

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
