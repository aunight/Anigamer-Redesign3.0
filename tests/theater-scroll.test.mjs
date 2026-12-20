import assert from 'node:assert/strict';
import test from 'node:test';
import { evalSrc, makeDom, readSrc } from './helpers.mjs';

test('scrolling past the player enables mini-pip in theater mode and uses top-left resize', async t => {
  const dom = makeDom(`<div id="BH_background"><div class="container-player">
    <section class="player"><div class="videoframe">
      <div id="ani_video"><video></video></div>
    </div></section>
  </div></div>`, 'https://ani.gamer.com.tw/animeVideo.php?sn=123');
  t.after(() => dom.window.close());
  const w = dom.window;
  const frame = w.document.querySelector('.videoframe');
  const player = w.document.getElementById('ani_video');
  let bottom = 600;
  frame.getBoundingClientRect = () => ({ bottom, height: 600 });
  w.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  evalSrc(w, ['fetch-gate.js', 'settings.js', 'content.js']);

  bottom = 30;
  w.dispatchEvent(new w.Event('scroll'));
  assert.ok(player.classList.contains('ani-mini-pip'));

  frame.classList.add('vjs-fullwindow');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(w.document.body.classList.contains('ani-is-fullwindow'));
  assert.ok(player.classList.contains('ani-mini-pip'));

  bottom = -100;
  w.dispatchEvent(new w.Event('scroll'));
  assert.ok(player.classList.contains('ani-mini-pip'));

  bottom = 120;
  w.dispatchEvent(new w.Event('scroll'));
  assert.ok(!player.classList.contains('ani-mini-pip'));

  assert.ok(player.querySelector('.ani-mini-pip-edge-tl'));
  assert.ok(player.querySelector('.ani-mini-pip-edge-l'));
  assert.equal(player.querySelector('.ani-mini-pip-edge-br'), null);
  assert.equal(player.querySelector('.ani-mini-pip-edge-r'), null);
});

test('theater hover menus use looser edge zones, hysteresis, and original top grid layout', async t => {
  const dom = makeDom(`<div class="top_sky"><div class="sky"><div class="container-player"></div></div><div class="mainmenu"></div></div>
    <div id="BH_background"><div class="container-player">
    <section class="player"><div class="videoframe">
      <div id="ani_video"><video></video></div>
    </div></section>
  </div></div>`, 'https://ani.gamer.com.tw/animeVideo.php?sn=123');
  t.after(() => dom.window.close());
  const w = dom.window;
  const frame = w.document.querySelector('.videoframe');
  w.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  evalSrc(w, ['fetch-gate.js', 'settings.js', 'content.js']);

  frame.classList.add('vjs-fullwindow');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(w.document.body.classList.contains('ani-is-fullwindow'));

  const move = (clientX, clientY) => w.dispatchEvent(new w.MouseEvent('mousemove', { clientX, clientY, bubbles: true }));

  // Side menu: looser trigger (<= 22px), keeps open up to 112px while sliding in, closes after grace delay
  move(18, 200);
  assert.ok(w.document.body.classList.contains('ani-theater-menu-open'));
  move(80, 200);
  assert.ok(w.document.body.classList.contains('ani-theater-menu-open'));
  move(300, 200);
  assert.ok(w.document.body.classList.contains('ani-theater-menu-open'));
  await new Promise(resolve => setTimeout(resolve, 340));
  assert.ok(!w.document.body.classList.contains('ani-theater-menu-open'));

  // Top bar: looser trigger (<= 22px), keeps open up to 92px while sliding down, closes after grace delay
  move(200, 18);
  assert.ok(w.document.body.classList.contains('ani-theater-top-open'));
  move(200, 75);
  assert.ok(w.document.body.classList.contains('ani-theater-top-open'));
  move(200, 200);
  assert.ok(w.document.body.classList.contains('ani-theater-top-open'));
  await new Promise(resolve => setTimeout(resolve, 340));
  assert.ok(!w.document.body.classList.contains('ani-theater-top-open'));

  const repairsCss = readSrc('ui-repairs.css');
  assert.match(repairsCss, /> \.top_sky > \.sky \{[\s\S]*?display:\s*grid !important;[\s\S]*?grid-template-columns:\s*auto minmax\(200px, 1fr\) auto 42px;/);
  assert.match(repairsCss, /@media \(min-width: 1536px\)\s*\{\s*grid-template-columns:\s*auto minmax\(260px, 460px\) 1fr auto 42px;/);
});

test('scrollMiniPlayer triggers on document scroll and applies CSS without theme/ui classes', t => {
  const dom = makeDom(`<div id="BH_background"><div class="container-player">
    <section class="player"><div class="videoframe">
      <div id="ani_video"><video></video></div>
    </div></section>
  </div></div>`, 'https://ani.gamer.com.tw/animeVideo.php?sn=123');
  t.after(() => dom.window.close());
  const w = dom.window;
  const frame = w.document.querySelector('.videoframe');
  const player = w.document.getElementById('ani_video');
  let bottom = 600;
  frame.getBoundingClientRect = () => ({ bottom, height: 600 });
  w.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  evalSrc(w, ['fetch-gate.js', 'settings.js', 'content.js']);

  bottom = 20;
  w.document.body.dispatchEvent(new w.Event('scroll', { bubbles: false }));
  assert.ok(player.classList.contains('ani-mini-pip'));

  const repairsCss = readSrc('ui-repairs.css');
  assert.match(repairsCss, /\nbody #BH_background #ani_video\.ani-mini-pip \{\s*position:\s*fixed !important;/);
});
