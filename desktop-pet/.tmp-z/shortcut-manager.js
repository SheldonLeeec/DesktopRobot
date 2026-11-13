"use strict";
// One occupied shortcut must never prevent the remaining actions from registering.
function registerShortcuts(api, entries, report = () => {}) {
  const result = new Map();
  for (const [key, callback] of entries) {
    let selected = '';
    for (const candidate of [key, key.replace('CommandOrControl+Alt+', 'CommandOrControl+Shift+').replace('Shift+Shift+', 'Shift+')]) {
      try { if (api.register(candidate, callback)) { selected = candidate; break; } } catch (_) {}
    }
    result.set(key, selected);
    if (selected !== key) report(key, selected);
  }
  return result;
}
module.exports = { registerShortcuts };
