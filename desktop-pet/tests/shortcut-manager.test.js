const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerShortcuts } = require('../shortcut-manager');
test('conflicting and throwing shortcuts fall back without blocking later registrations', () => {
  const calls = [];
  const result = registerShortcuts({ register(k) { calls.push(k); if (k.endsWith('Q')) throw Error('occupied'); return k !== 'CommandOrControl+Alt+P'; } },
    ['Q','P','T'].map(k => ['CommandOrControl+Alt+' + k, () => {}]));
  assert.equal(result.get('CommandOrControl+Alt+Q'), '');
  assert.equal(result.get('CommandOrControl+Alt+P'), 'CommandOrControl+Shift+P');
  assert.equal(result.get('CommandOrControl+Alt+T'), 'CommandOrControl+Alt+T');
});
