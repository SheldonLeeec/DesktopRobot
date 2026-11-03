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
  }

  async function save() {
    const cfg = {
      baseUrl: $('baseUrl').value.trim() || 'https://api.deepseek.com/v1',
      model: $('model').value.trim() || 'deepseek-chat',
      apiKey: $('apiKey').value.trim(),
      temperature: Number($('temperature').value) || 0.7
    };
    const r = await api.saveConfig(cfg);
    if (r && r.ok) {
      msg('已保存');
      setTimeout(() => api.closeSettings(), 500);
    } else {
      msg('保存失败，检查文件权限');
    }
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

  load();
})();
