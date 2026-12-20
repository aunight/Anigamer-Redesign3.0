import assert from 'node:assert/strict';
import { readSrc } from './helpers.mjs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const { defaults, normalize } = runInNewContext(
  readSrc('settings.js') + '\nAniAmbientSettings;',
);

test('site glass uses one boolean setting and preserves explicit opt-outs', () => {
  assert.equal(defaults.glassEnabled, true);
  assert.equal(normalize({ glassEnabled: false }).glassEnabled, false);
  assert.equal(normalize({ glassEnabled: true }).glassEnabled, true);
  assert.equal(normalize({ glassEnabled: 'auto' }).glassEnabled, true);
  assert.equal(normalize({ seasonHoverGlass: 'off' }).glassEnabled, true);
});
