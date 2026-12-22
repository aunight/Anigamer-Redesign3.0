import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const { defaults, normalize } = runInNewContext(
  readFileSync(new URL('../src/settings.js', import.meta.url), 'utf8') + '\nAniAmbientSettings;',
);

test('site glass uses one boolean setting and preserves explicit opt-outs', () => {
  assert.equal(defaults.glassEnabled, true);
  assert.equal(normalize({ glassEnabled: false }).glassEnabled, false);
  assert.equal(normalize({ glassEnabled: true }).glassEnabled, true);
  assert.equal(normalize({ glassEnabled: 'auto' }).glassEnabled, true);
  assert.equal(normalize({ seasonHoverGlass: 'off' }).glassEnabled, true);
});

test('glassQuality defaults to auto and normalizes valid quality tiers', () => {
  assert.equal(defaults.glassQuality, 'auto');
  assert.equal(normalize({ glassQuality: 'high' }).glassQuality, 'high');
  assert.equal(normalize({ glassQuality: 'balanced' }).glassQuality, 'balanced');
  assert.equal(normalize({ glassQuality: 'solid' }).glassQuality, 'solid');
  assert.equal(normalize({ glassQuality: 'invalid' }).glassQuality, 'auto');
});
