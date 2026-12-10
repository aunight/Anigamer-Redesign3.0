import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const { defaults, normalize, resolveSeasonGlass } = runInNewContext(
  readFileSync(new URL('../src/settings.js', import.meta.url), 'utf8') + '\nAniAmbientSettings;',
);

test('season cover glass adapts locally and preserves legacy opt-outs', () => {
  assert.equal(defaults.seasonHoverGlass, 'auto');
  assert.equal(normalize({ seasonHoverGlass: true }).seasonHoverGlass, 'auto');
  assert.equal(normalize({ seasonHoverGlass: false }).seasonHoverGlass, 'off');
  assert.equal(normalize({ seasonHoverGlass: 'on' }).seasonHoverGlass, 'on');
  assert.equal(normalize({ seasonHoverGlass: 'invalid' }).seasonHoverGlass, 'auto');
  assert.equal(resolveSeasonGlass('auto', { memory: 4, threads: 16 }), 'off');
  assert.equal(resolveSeasonGlass('auto', { threads: 4 }), 'off');
  assert.equal(resolveSeasonGlass('auto', { memory: 8, threads: 8 }), 'on');
  assert.equal(resolveSeasonGlass('auto', { memory: 8, threads: 8, reducedTransparency: true }), 'off');
  assert.equal(resolveSeasonGlass('auto', { threads: 12 }), 'interactive');
  assert.equal(resolveSeasonGlass('on', { threads: 2, reducedTransparency: true }), 'on');
  assert.equal(resolveSeasonGlass('off', { memory: 8, threads: 12 }), 'off');
});
