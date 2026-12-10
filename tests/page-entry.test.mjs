import fs from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const entry = fs.readFileSync('src/page-entry.js', 'utf8');

function createPage(t, { path = '/', referrer, reduced = false } = {}) {
  const dom = new JSDOM('', {
    url: 'https://ani.gamer.com.tw' + path,
    referrer,
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const frames = [];
  const timers = new Map();
  let nextId = 0;
  w.matchMedia = () => ({ matches: reduced });
  w.requestAnimationFrame = callback => frames.push(callback);
  w.setTimeout = (callback, delay) => {
    timers.set(++nextId, { callback, delay });
    return nextId;
  };
  w.clearTimeout = id => timers.delete(id);
  return {
    w, timers,
    paint: () => frames.splice(0).forEach(callback => callback()),
    fire: delay => {
      const [id, timer] = [...timers].find(([, candidate]) => candidate.delay === delay);
      timers.delete(id);
      timer.callback();
    },
  };
}

function markReady(w, enhancements = false) {
  const root = w.document.documentElement;
  if (enhancements) root.dataset.aniEnhancementsUiReady = 'true';
  else root.dataset.aniUiReady = 'true';
  w.dispatchEvent(new w.Event(enhancements ? 'ani-enhancements-ui-ready' : 'ani-ui-ready'));
}

test('homepage respects the saved banner visibility before initial paint', t => {
  const page = createPage(t);
  page.w.localStorage.setItem('aniSettingsBootCacheV1', JSON.stringify({ showHomeBanner: false }));
  page.w.eval(entry);
  assert.equal(page.w.document.documentElement.hasAttribute('data-ani-hide-home-banner'), true);
});

test('the native maintenance page dismisses the opening and skips redesign', t => {
  const { w } = createPage(t);
  w.document.body.innerHTML = '<h1>系統維修中</h1><p>請關閉頁面後稍後再試</p>';
  w.eval(entry);
  assert(w.document.documentElement.dataset.aniBooting);
  w.eval(fs.readFileSync('src/content.js', 'utf8'));
  assert.equal(w.document.documentElement.dataset.aniSiteMaintenance, 'true');
  assert.equal(w.document.documentElement.dataset.aniBooting, undefined);
  assert.equal(w.document.querySelector('.ani-home-intro, .ani-ambientlight-page'), null);
});

test('the project favicon replaces native tab icons after the head is parsed', async t => {
  const { w } = createPage(t);
  w.chrome = { runtime: { getURL: file => `chrome-extension://test-extension/${file}` } };
  w.eval(entry);
  w.document.head.insertAdjacentHTML('beforeend', '<link rel="shortcut icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/touch.png">');
  await new Promise(resolve => w.document.addEventListener('DOMContentLoaded', resolve, { once: true }));

  const icons = w.document.head.querySelectorAll('link[rel~="icon"]');
  assert.equal(icons.length, 1);
  assert.equal(icons[0].href, 'chrome-extension://test-extension/icon-32.png');
  assert.equal(icons[0].getAttribute('sizes'), '32x32');
  assert(w.document.head.querySelector('link[rel="apple-touch-icon"]'));
  icons[0].replaceWith(Object.assign(w.document.createElement('link'), { rel: 'icon', href: '/late.ico' }));
  await Promise.resolve();
  assert.deepEqual([...w.document.head.querySelectorAll('link[rel~="icon"]')].map(icon => icon.href), [
    'chrome-extension://test-extension/icon-32.png',
  ]);
});

test('the homepage opening plays for its minimum display time before revealing', t => {
  const { w, timers, paint, fire } = createPage(t);
  w.document.body.remove();
  w.localStorage.setItem('aniFontUrlHint', 'https://fonts.googleapis.com/css2?family=Iansui&display=block');
  w.eval(entry);
  const curtain = w.document.querySelector('.ani-home-intro');
  assert.equal(curtain.parentElement, w.document.documentElement);
  assert.equal(curtain.querySelector('.ani-intro-credit').textContent, '（此版本為 秋夜 AuNight 設計版本）');
  const font = w.document.querySelector('#ani-intro-font');
  assert.equal(font.media, 'print');
  assert.equal(new URL(font.href).searchParams.get('display'), 'swap');
  markReady(w);
  paint();
  assert(!curtain.classList.contains('ani-intro-reveal'), 'the opening stays up for its minimum display time');
  fire(750);
  paint();
  assert(!curtain.classList.contains('ani-intro-reveal'));
  paint();
  assert(curtain.classList.contains('ani-intro-reveal'));
  assert(!w.document.documentElement.dataset.aniBooting);
  assert.equal(font.media, 'print', 'reveal does not wait for a font response');
  const [cleanup] = timers.values();
  assert(cleanup.delay <= 250);
  cleanup.callback();
  assert(!curtain.isConnected);
  font.dispatchEvent(new w.Event('load'));
  assert.equal(font.media, 'all');
});

test('opening respects disabled themes and reduced motion', t => {
  const disabled = createPage(t).w;
  disabled.chrome = { storage: { sync: { get(_defaults, callback) { callback({ themeEnabled: false }); } } } };
  disabled.eval(entry);
  assert.equal(disabled.document.querySelector('.ani-home-intro'), null);

  const reduced = createPage(t, { path: '/mygather.php', reduced: true }).w;
  reduced.eval(entry);
  assert.equal(reduced.document.documentElement.dataset.aniBooting, 'true');
  markReady(reduced);
  markReady(reduced, true);
  assert(!reduced.document.documentElement.dataset.aniBooting);
  assert(!reduced.document.querySelector('.ani-home-intro'));
});

test('internal navigation keeps its cover after parsing until both UI phases are ready', t => {
  const { w, paint, timers } = createPage(t, {
    path: '/mygather.php',
    referrer: 'https://ani.gamer.com.tw/',
  });
  w.eval(entry);
  const cover = w.document.querySelector('.ani-route-cover');
  assert(cover);
  assert(!w.document.querySelector('.ani-home-intro'));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  paint();
  assert(!cover.classList.contains('ani-route-visible'));
  markReady(w);
  paint();
  assert(!cover.classList.contains('ani-route-visible'));
  markReady(w, true);
  paint();
  paint();
  assert(cover.classList.contains('ani-route-visible'));
  assert.equal(timers.size, 1);
  const [cleanup] = timers.values();
  const css = fs.readFileSync('src/page-entry.css', 'utf8');
  const fadeMs = Number(css.match(/\.ani-route-cover\s*\{[^}]*transition:\s*opacity\s+(\d+)ms/)?.[1]);
  assert(fadeMs > 0 && cleanup.delay >= fadeMs && cleanup.delay <= fadeMs + 60);
  cleanup.callback();
  assert(!cover.isConnected);
});

test('reload shows the full opening until the themed UI is ready even on an internal route', t => {
  const { w, paint, fire } = createPage(t, {
    path: '/mygather.php',
    referrer: 'https://ani.gamer.com.tw/',
  });
  w.performance.getEntriesByType = () => [{ type: 'reload' }];
  w.eval(entry);
  const root = w.document.documentElement;
  const curtain = w.document.querySelector('.ani-home-intro');
  assert(curtain);
  assert(!w.document.querySelector('.ani-route-cover'));
  assert.equal(root.dataset.aniReloading, 'true');

  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  paint();
  assert.equal(root.dataset.aniReloading, 'true');
  assert(!curtain.classList.contains('ani-intro-reveal'));

  fire(750);
  markReady(w);
  paint();
  assert(!curtain.classList.contains('ani-intro-reveal'), 'core readiness alone does not reveal the player');
  markReady(w, true);
  paint();
  assert(!curtain.classList.contains('ani-intro-reveal'), 'the opening has a frame to paint');
  paint();
  assert(curtain.classList.contains('ani-intro-reveal'));
  assert.equal(root.dataset.aniReloading, undefined);
  assert.equal(root.dataset.aniBooting, undefined);
});

test('the homepage opening keeps the intro for its minimum display time even if theme readiness is missing', t => {
  const { w, fire, paint } = createPage(t);
  let state = 'loading';
  Object.defineProperty(w.document, 'readyState', { configurable: true, get: () => state });
  w.eval(entry);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  fire(250);
  assert(w.document.documentElement.dataset.aniBooting, 'the DOMContentLoaded fallback does not cut the intro short');
  assert(!w.document.querySelector('.ani-intro-reveal'));
  state = 'interactive';
  fire(750);
  paint();
  paint();
  assert(!w.document.documentElement.dataset.aniBooting);
  assert(w.document.querySelector('.ani-intro-reveal'));
});

test('playback reload reveals after the themed layout paints without a fixed intro delay', t => {
  const { w, paint } = createPage(t, { path: '/animeVideo.php?sn=33122' });
  w.performance.getEntriesByType = () => [{ type: 'reload' }];
  w.eval(entry);
  const curtain = w.document.querySelector('.ani-home-intro');
  assert(curtain);
  markReady(w, true);
  paint();
  assert(!curtain.classList.contains('ani-intro-reveal'), 'waits for the themed layout');
  markReady(w);
  paint();
  assert(!curtain.classList.contains('ani-intro-reveal'), 'the opening has a frame to paint');
  paint();
  assert(curtain.classList.contains('ani-intro-reveal'));
});

test('playback reload holds the opening while episode layout is delayed', t => {
  const { w, paint, timers } = createPage(t, { path: '/animeVideo.php?sn=33122' });
  w.performance.getEntriesByType = () => [{ type: 'reload' }];
  w.eval(entry);
  markReady(w);
  paint();
  paint();
  assert.equal(w.document.documentElement.dataset.aniBooting, 'true');
  assert.equal([...timers.values()].some(timer => timer.delay === 250), false);
  markReady(w, true);
  paint();
  paint();
  assert(w.document.querySelector('.ani-intro-reveal'));
  assert(!w.document.documentElement.dataset.aniBooting);
});

test('navigation to the homepage plays the opening again after a cached return', t => {
  const { w, fire, paint } = createPage(t, {
    path: '/index.php',
    referrer: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
  });
  w.eval(entry);
  const intro = () => w.document.querySelector('.ani-home-intro');
  assert(intro());
  markReady(w);
  markReady(w, true);
  fire(750);
  paint();
  paint();
  fire(220);
  assert.equal(intro(), null);

  w.dispatchEvent(new w.PageTransitionEvent('pageshow', { persisted: true }));
  paint();
  assert(intro());
  fire(750);
  paint();
  paint();
  assert(intro().classList.contains('ani-intro-reveal'));
  fire(220);
  assert.equal(intro(), null);
});

test('light mode hint applies ani-light-mode at document_start and refreshes on cached return', t => {
  const { w } = createPage(t, { path: '/animeList.php', referrer: 'https://ani.gamer.com.tw/' });
  w.localStorage.setItem('aniLightMode', '1');
  w.eval(entry);
  assert.equal(w.document.documentElement.classList.contains('ani-light-mode'), true);
  w.localStorage.setItem('aniLightMode', '0');
  w.dispatchEvent(new w.PageTransitionEvent('pageshow', { persisted: true }));
  assert.equal(w.document.documentElement.classList.contains('ani-light-mode'), false);
});

test('catalog stays covered during delayed parsing and theme initialization', t => {
  const { w, timers, fire } = createPage(t, { path: '/animeList.php', referrer: 'https://ani.gamer.com.tw/' });
  let state = 'loading';
  Object.defineProperty(w.document, 'readyState', { configurable: true, get: () => state });
  w.eval(entry);
  assert.equal(w.document.documentElement.dataset.aniBooting, 'true');
  assert.equal([...timers.values()].some(timer => timer.delay === 250), false);
  assert.equal([...timers.values()].some(timer => timer.delay === 15000), true);
  assert.equal([...timers.values()].some(timer => timer.delay === 5000), false);
  state = 'interactive';
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  assert.equal(w.document.documentElement.dataset.aniBooting, 'true');
  assert.equal([...timers.values()].some(timer => timer.delay === 250), false);
  fire(5000);
  assert(!w.document.documentElement.dataset.aniBooting);
  assert(w.document.querySelector('.ani-route-visible'));
});
