import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

test('general actions lead and empty conditional headings disappear reversibly', () => {
  const dom = new JSDOM('<body></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(readFileSync('src/settings.js', 'utf8'));
  const panel = w.document.createElement('div');
  panel.innerHTML = w.AniAmbientSettings.controlsHTML();
  w.document.body.append(panel);
  const general = panel.querySelector('[data-settings-page="general"]');
  assert(general.firstElementChild.matches('.ani-settings-actions'));
  assert.equal(general.firstElementChild.querySelectorAll('button').length, 3);
  const heading = [...panel.querySelectorAll('.ani-settings-subheading')].find(node => node.textContent === '個別收合按鈕');
  assert(heading);
  w.AniAmbientSettings.sync(panel, { ...w.AniAmbientSettings.defaults, quickCollapse: true });
  assert.equal(heading.hidden, true);
  w.AniAmbientSettings.sync(panel, { ...w.AniAmbientSettings.defaults, quickCollapse: false });
  assert.equal(heading.hidden, false);
  dom.window.close();
});
