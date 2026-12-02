import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

test('scrolling past the player keeps theater mode in the page flow', async t => {
  const dom = new JSDOM(`<div id="BH_background"><div class="container-player">
    <section class="player"><div class="videoframe">
      <div id="ani_video"><video></video></div>
    </div></section>
  </div></div>`, {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const frame = w.document.querySelector('.videoframe');
  const player = w.document.getElementById('ani_video');
  let bottom = 600;
  frame.getBoundingClientRect = () => ({ bottom, height: 600 });
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  for (const file of ['settings.js', 'content.js']) {
    w.eval(fs.readFileSync(new URL('../src/' + file, import.meta.url), 'utf8'));
  }

  bottom = 30;
  w.dispatchEvent(new w.Event('scroll'));
  assert.ok(player.classList.contains('ani-mini-pip'));

  frame.classList.add('vjs-fullwindow');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(w.document.body.classList.contains('ani-is-fullwindow'));
  assert.ok(!player.classList.contains('ani-mini-pip'));
  assert.equal(frame.style.minHeight, '');

  bottom = -100;
  w.dispatchEvent(new w.Event('scroll'));
  assert.ok(!player.classList.contains('ani-mini-pip'));

  frame.classList.remove('vjs-fullwindow');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(player.classList.contains('ani-mini-pip'));
});
