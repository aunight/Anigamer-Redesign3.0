import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evalSrc, makeDom } from './helpers.mjs';

test('general actions are in the title bar and conditional rows disappear reversibly', () => {
  const dom = makeDom('<body></body>');
  const w = dom.window;
  evalSrc(w, ['settings.js']);
  const panel = w.document.createElement('div');
  panel.innerHTML = w.AniAmbientSettings.controlsHTML();
  w.document.body.append(panel);
  const backup = panel.querySelector('.ani-settings-breadcrumb .ani-settings-backup-actions');
  assert(backup);
  assert.equal(backup.querySelectorAll('button').length, 3);
  assert(backup.hidden);
  assert.equal(panel.querySelector('[data-settings-page="general"] [role="tab"]:last-child').textContent, '避雷與提醒');
  const rows = ['foldRelated', 'foldNews'].map(key => panel.querySelector(`[data-setting="${key}"]`).closest('.ani-setting-row'));
  w.AniAmbientSettings.sync(panel, { ...w.AniAmbientSettings.defaults, quickCollapse: true });
  assert(rows.every(row => row.hidden));
  w.AniAmbientSettings.sync(panel, { ...w.AniAmbientSettings.defaults, quickCollapse: false });
  assert(rows.every(row => !row.hidden));
  dom.window.close();
});
