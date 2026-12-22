import assert from 'node:assert/strict';
import { readSrc } from './helpers.mjs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const { defaults, normalize, categories, controlsHTML } = runInNewContext(
  readSrc('settings.js') + '\nAniAmbientSettings;',
);

test('site glass uses one boolean setting and preserves explicit opt-outs', () => {
  assert.equal(defaults.glassEnabled, true);
  assert.equal(normalize({ glassEnabled: false }).glassEnabled, false);
  assert.equal(normalize({ glassEnabled: true }).glassEnabled, true);
  assert.equal(normalize({ glassEnabled: 'auto' }).glassEnabled, true);
  assert.equal(normalize({ seasonHoverGlass: 'off' }).glassEnabled, true);
});

test('one-click blur and glow off sits first in general settings', () => {
  assert.equal(defaults.disableBlurAndGlow, false);
  assert.equal(normalize({ disableBlurAndGlow: true }).disableBlurAndGlow, true);
  assert.equal(normalize({ disableBlurAndGlow: 'yes' }).disableBlurAndGlow, false);
  const general = categories.find((c) => c.id === 'general');
  assert.equal(general.keys[0], 'disableBlurAndGlow');
  const html = controlsHTML();
  const toggle = html.indexOf('一鍵關閉模糊與動態光');
  assert.ok(toggle > -1, 'toggle renders in settings panel');
  assert.ok(toggle < html.indexOf('顯示首頁 Banner'), 'toggle sits above home banner');
  assert.equal((html.match(/<span>首頁<\/span>/g) || []).length, 1, 'only one home sub-tab');
  assert.ok(html.indexOf('毛玻璃畫質') > toggle, 'glass quality renders after one-click toggle');
});

test('glassQuality defaults to auto and normalizes valid quality tiers', () => {
  assert.equal(defaults.glassQuality, 'auto');
  assert.equal(normalize({ glassQuality: 'high' }).glassQuality, 'high');
  assert.equal(normalize({ glassQuality: 'balanced' }).glassQuality, 'balanced');
  assert.equal(normalize({ glassQuality: 'solid' }).glassQuality, 'solid');
  assert.equal(normalize({ glassQuality: 'invalid' }).glassQuality, 'auto');
});
