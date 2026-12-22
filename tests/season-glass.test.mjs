import assert from 'node:assert/strict';
import { readSrc } from './helpers.mjs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const { defaults, normalize, categories, controlsHTML } = runInNewContext(
  readSrc('settings.js') + '\nAniAmbientSettings;',
);

test('glass quality replaces site glass toggle with migration', () => {
  assert.equal(defaults.glassEnabled, undefined);
  assert.equal(normalize({ glassEnabled: false }).glassQuality, 'solid');
  assert.equal(normalize({ seasonHoverGlass: 'off' }).glassQuality, 'auto');
});

test('glass quality replaces one-click toggle at top of general settings', () => {
  assert.equal(defaults.disableBlurAndGlow, undefined);
  assert.equal(normalize({ disableBlurAndGlow: true }).glassQuality, 'solid');
  const general = categories.find((c) => c.id === 'general');
  assert.equal(general.keys[0], 'glassQuality');
  const html = controlsHTML();
  assert.ok(!html.includes('一鍵關閉模糊與動態光'), 'old toggle gone');
  assert.ok(html.indexOf('data-setting="glassQuality"') > -1 && html.indexOf('data-setting="glassQuality"') < html.indexOf('data-setting="showHomeBanner"'), 'glass quality sits above home banner');
});

test('glassQuality defaults to auto and normalizes valid quality tiers', () => {
  assert.equal(defaults.glassQuality, 'auto');
  assert.equal(normalize({ glassQuality: 'high' }).glassQuality, 'high');
  assert.equal(normalize({ glassQuality: 'balanced' }).glassQuality, 'balanced');
  assert.equal(normalize({ glassQuality: 'solid' }).glassQuality, 'solid');
  assert.equal(normalize({ glassQuality: 'invalid' }).glassQuality, 'auto');
});
