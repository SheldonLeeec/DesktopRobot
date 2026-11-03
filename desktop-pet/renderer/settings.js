(function () {
  const api = window.petAPI;
  const $ = (id) => document.getElementById(id);
  const msg = (t) => { $('msg').textContent = t || ''; };

  async function load() {
    if (!api || !api.getConfig) return;
    const cfg = await api.getConfig();
    $('baseUrl').value = cfg.baseUrl || '';
    $('model').value = cfg.model || '';
    $('apiKey').value = cfg.apiKey || '';
    $('temperature').value = cfg.temperature == null ? '0.7' : String(cfg.temperature);
    $('chatLevel').value = String(cfg.chatLevel == null ? 2 : cfg.chatLevel);
    $('appLevel').value = String(cfg.appLevel == null ? 3 : cfg.appLevel);
  }

  async function save() {
    const cfg = {
      baseUrl: $('baseUrl').value.trim() || 'https://api.deepseek.com/v1',
      model: $('model').value.trim() || 'deepseek-chat',
      apiKey: $('apiKey').value.trim(),
      temperature: $('temperature').value.trim() === '' ? 0.7 : Number($('temperature').value),
      chatLevel: Number($('chatLevel').value),
      appLevel: Number($('appLevel').value)
    };
    try {
      const url = new URL(cfg.baseUrl);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    } catch (_) { msg('请输入有效的 http 或 https 地址'); $('baseUrl').focus(); return; }
    if (!Number.isFinite(cfg.temperature) || cfg.temperature < 0 || cfg.temperature > 2) {
      msg('温度请填写 0 到 2'); $('temperature').focus(); return;
    }
    if ($('save').disabled) return;
    $('save').disabled = true;
    msg('正在保存…');
    try {
    const r = await api.saveConfig(cfg);
    if (r && r.ok) {
      msg('已保存');
      setTimeout(() => api.closeSettings(), 500);
    } else {
      msg('保存失败，检查文件权限');
    }
    } catch (_) { msg('保存失败，请重试'); }
    finally { $('save').disabled = false; }
  }

  document.querySelectorAll('[data-x]').forEach((b) => {
    b.addEventListener('click', () => api.closeSettings());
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
