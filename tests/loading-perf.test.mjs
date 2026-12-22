import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

function matchGlob(pattern, url) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
  return new RegExp(`^${escaped}$`).test(url);
}

test('manifest routes only inject scripts and stylesheets needed on home and watch pages', () => {
  const manifest = JSON.parse(fs.readFileSync('src/manifest.json', 'utf8'));
  const scriptsFor = (url, runAt) =>
    manifest.content_scripts
      .filter((entry) => (!runAt || entry.run_at === runAt) && entry.matches.some((m) => matchGlob(m, url)))
      .flatMap((entry) => entry.js || []);
  const stylesFor = (url) =>
    manifest.content_scripts
      .filter((entry) => entry.matches.some((m) => matchGlob(m, url)))
      .flatMap((entry) => entry.css || []);

  const homeUrl = 'https://ani.gamer.com.tw/';
  const homeScripts = scriptsFor(homeUrl);
  for (const unwanted of ['opencc.js', 'studio-catalog.js', 'studio-credits.js', 'black-bars.js', 'ambient-renderer.js']) {
    assert(!homeScripts.includes(unwanted), `home should not inject ${unwanted}`);
  }
  assert(homeScripts.includes('hero-banner.js'));
  assert(homeScripts.includes('home-dashboard.js'));
  // Single shared request gate must load before both of its consumers.
  assert(homeScripts.indexOf('fetch-gate.js') > -1);
  assert(homeScripts.indexOf('fetch-gate.js') < homeScripts.indexOf('hero-banner.js'));
  assert(homeScripts.indexOf('fetch-gate.js') < homeScripts.indexOf('content.js'));

  const watchUrl = 'https://ani.gamer.com.tw/animeVideo.php?sn=123';
  const watchEndScripts = scriptsFor(watchUrl, 'document_end');
  const watchIdleScripts = scriptsFor(watchUrl, 'document_idle');
  const watchStyles = stylesFor(watchUrl);
  assert(watchEndScripts.includes('studio-credits.js'));
  assert(!watchEndScripts.includes('studio-catalog.js'));
  assert(!watchEndScripts.includes('hero-banner.js'));
  assert(!watchEndScripts.includes('opencc.js'));
  assert(watchIdleScripts.includes('opencc.js'));
  assert(!watchStyles.includes('hero-banner.css'));
  assert(!watchStyles.includes('home-dashboard.css'));
});

test('studio-catalog defers reading catalog JSON payloads until a helper is invoked', (t) => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://ani.gamer.com.tw/animeList.php',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  let reads = 0;
  for (const [name, value] of [
    ['STUDIO_CATALOG_DATA', [[1, 10, '測試作品', ['ufotable']]]],
    ['STUDIO_PROFILE_DATA', { ufotable: ['幽浮社'] }],
    ['STUDIO_DIRECTORY_ICON_DATA', {}],
    ['STUDIO_LOGO_DATA', {}],
  ]) {
    Object.defineProperty(w, name, {
      configurable: true,
      get() {
        reads++;
        return value;
      },
    });
  }
  w.eval(fs.readFileSync('src/studio-catalog.js', 'utf8'));
  assert.equal(reads, 0);
  assert.equal(w.catalogStudiosForEpisode(10, ''), 'ufotable');
  assert(reads > 0);
});

test('home page skips hidden weekly schedule enhancement until switched to weekly view', (t) => {
  const dom = new JSDOM(
    `<div id="BH_background">
      <section id="blockVideoInSeason">
        <div class="nav-segment-control newanime-switch-page nav-choose-segment"></div>
        <div class="nav-segment-control textpage-switch-page"></div>
        <div class="newanime-wrap sort-selected">
          <div class="newanime-block">
            <div class="newanime-date-area">
              <a class="anime-card-block" href="animeRef.php?sn=99">
                <div class="anime-pic-block"><div class="anime-blocker"><img src="https://p2.bahamut.com.tw/B/ACG/cover.JPG"></div></div>
                <div class="anime-detail-block"><div class="anime-name">測試番劇</div></div>
              </a>
            </div>
          </div>
        </div>
        <div class="programlist-wrap newanime-content-hide">
          <div class="programlist-wrap_block">
            <div class="programlist-block">
              <div class="day-list today-list">
                <a class="text-anime-info" href="animeRef.php?sn=99"><span class="text-anime-name">測試番劇</span></a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>`,
    { url: 'https://ani.gamer.com.tw/', runScripts: 'outside-only', pretendToBeVisual: true },
  );
  t.after(() => dom.window.close());
  const w = dom.window;
  const d = w.document;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  for (const file of ['settings.js', 'content.js']) {
    w.eval(fs.readFileSync(`src/${file}`, 'utf8'));
  }

  assert.equal(d.querySelector('.ani-week-cover'), null);
  assert.equal(d.querySelector('.ani-week-marquee'), null);

  d.querySelector('.textpage-switch-page').click();
  const cover = d.querySelector('.ani-week-cover');
  assert(cover, 'weekly cover mounts when switched to weekly schedule');
  assert.equal(cover.loading, 'lazy');
  assert.equal(cover.classList.contains('is-ready'), false);
  cover.dispatchEvent(new w.Event('load'));
  assert.equal(cover.classList.contains('is-ready'), true);
  assert(d.querySelector('.ani-week-marquee'));
});

test('season halo paints each loaded cover once into a small static bitmap', (t) => {
  const dom = new JSDOM(`<main id="BH_background"><section id="blockVideoInSeason">
    <div class="newanime-wrap"><a class="anime-card-block"><div class="anime-blocker">
      <img src="https://p2.bahamut.com.tw/cover.jpg"></div><div class="anime-detail-block"></div>
    </a></div></section></main>`, {
    url: 'https://ani.gamer.com.tw/', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const image = w.document.querySelector('img');
  const draws = [];
  w.HTMLCanvasElement.prototype.getContext = () => ({
    drawImage(...args) { draws.push(args); },
  });
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  for (const file of ['settings.js', 'content.js']) w.eval(fs.readFileSync(`src/${file}`, 'utf8'));
  assert(w.document.querySelector('canvas.ani-season-glow'));
  assert.equal(draws.length, 0);
  Object.defineProperties(image, {
    complete: { value: true }, naturalWidth: { value: 640 }, naturalHeight: { value: 360 },
  });
  image.dispatchEvent(new w.Event('load'));
  image.dispatchEvent(new w.Event('load'));
  assert.deepEqual(draws, [[image, 0, 0, 32, 18]]);
  image.src = 'https://p2.bahamut.com.tw/next.jpg';
  image.dispatchEvent(new w.Event('load'));
  assert.equal(draws.length, 2);
});

test('theme lens stops scheduling frames with the pointer resting on the switch', (t) => {
  const dom = new JSDOM('<div class="top_sky"><div class="sky"><div class="member"></div></div></div>', {
    runScripts: 'outside-only', pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  let frame;
  let frameCount = 0;
  let paints = 0;
  w.matchMedia = () => ({ matches: false });
  w.requestAnimationFrame = callback => { frame = callback; return 1; };
  w.HTMLCanvasElement.prototype.getContext = () => { paints++; return null; };
  const settle = () => {
    for (let i = 0; frame && i < 600; i++) {
      const callback = frame;
      frame = null;
      callback(++frameCount * 1000 / 60);
    }
    assert(!frame, 'settled lens must release the animation frame loop');
  };
  w.eval(fs.readFileSync('src/lens-switch.js', 'utf8'));
  const { wrap, setOn } = w.AniLensSwitch.mount();
  const stage = wrap.querySelector('.stage');
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 40 });
  settle();
  const initialPaints = paints;
  assert(initialPaints > 0);
  wrap.dispatchEvent(new w.MouseEvent('pointermove', { clientX: 90, clientY: 20 }));
  settle();
  assert.equal(paints, initialPaints, 'moving the reflection should not redraw the two glyph canvases');
  assert.equal(Number(wrap.style.getPropertyValue('--ix')), 0.8);
  setOn(1);
  settle();
  assert.equal(stage.getAttribute('aria-checked'), 'true');
  assert(paints > initialPaints, 'switching the theme must wake and repaint the glyphs');
  wrap.dispatchEvent(new w.Event('pointerleave'));
  settle();
  assert.equal(Number(wrap.style.getPropertyValue('--ix')), 0);
});

test('home keeps sections after the new-season block deferred and honors the saved visibility switch', async (t) => {
  const dom = new JSDOM(`<!doctype html><div class="top_sky"><div class="sky"><div class="container-player"></div></div></div>
  <div id="BH_background"><div class="container">
    <section id="blockVideoInSeason"></section>
    <section id="blockContinueWatch"><h2 class="theme-title">繼續觀看</h2><div id="continueWatch"></div></section>
    <section id="blockHotAnime" class="animate-theme-list"><a class="theme-show-more-list">看更多</a></section>
    <section id="blockAnimeNewArrive" class="animate-theme-list"><h2 class="theme-title">新上架</h2></section>
    <section id="blockAnimeNewArrive-1" class="animate-theme-list"><h2 class="theme-title">美食盛宴</h2></section>
    <section id="blockAnimeNewArrive-2" class="animate-theme-list"><h2 class="theme-title">反派千金特輯</h2></section>
    <section id="blockAnimeNewArrive-3" class="animate-theme-list"><h2 class="theme-title">11 月授權到期節目</h2><div class="theme-list-block"><a class="theme-list-main" href="animeRef.php?sn=3">甲</a></div></section>
    <section id="blockAnimeNewArrive-4" class="animate-theme-list"><h2 class="theme-title">12 月授權到期節目</h2><div class="theme-list-block"><a class="theme-list-main" href="animeRef.php?sn=4">乙</a></div></section>
    <section id="blockAnimeNewArrive-5" class="animate-theme-list"><h2 class="theme-title">親情系列</h2></section>
    <section id="blockAnimePublisherChannel"><div id="publisherList"><a class="trademark-logo"><img data-src="https://i2.bahamut.com.tw/anime/logo.png"></a></div></section>
    <section id="blockGNN" class="animate-theme-list"><div class="extend-card"><div class="extend-pic-block"><img data-src="https://p2.bahamut.com.tw/news.jpg"></div></div></section>
    <section id="blockHotTopic" class="animate-theme-list"><h2 class="theme-title">熱門話題</h2></section>
  </div></div>`, { url: 'https://ani.gamer.com.tw/', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  const { window: w } = dom;
  const { document: d } = w;
  const observed = new Map();
  w.matchMedia = () => ({ matches: true, addEventListener() {} });
  w.fetch = async () => ({ ok: false });
  w.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { observed.set(target, this); }
    unobserve(target) { observed.delete(target); }
    disconnect() {
      for (const [target, observer] of observed) if (observer === this) observed.delete(target);
    }
  };
  let restoreSettings, changeSettings, receiveWrite;
  w.chrome = { storage: {
    sync: {
      get(_defaults, callback) { restoreSettings = callback; },
      set(values) { return new Promise(done => receiveWrite({ values, done })); },
    },
    onChanged: { addListener(callback) { changeSettings = callback; } },
  } };
  let dashboardOptions;
  w.AniHomeDashboard = { mount(settings) { dashboardOptions = { ...settings }; } };
  for (const file of ['page-entry.js', 'settings.js', 'content.js']) {
    w.eval(fs.readFileSync(`src/${file}`, 'utf8'));
  }
  const state = () => d.documentElement.dataset.aniHomeBelow;
  const hot = d.getElementById('blockHotAnime');
  const continueWatch = d.getElementById('blockContinueWatch');
  const logo = d.querySelector('#publisherList img');
  assert.equal(state(), 'pending');
  assert.equal(continueWatch.dataset.aniHomeSection, undefined);
  assert.equal(continueWatch.nextElementSibling.id, 'blockVideoInSeason');
  assert.equal(dashboardOptions, undefined);
  assert.equal(observed.has(hot), false);
  assert.equal(d.querySelector('.ani-more-capsule'), null);

  restoreSettings({ showHomeBelowSeason: false, showFootprint: false });
  assert.equal(state(), 'hidden');
  assert.equal(observed.has(hot), false);
  assert.equal(dashboardOptions.showFootprint, false);
  assert.equal(dashboardOptions.showWeather, true);

  changeSettings({ showHomeHot: { newValue: true } }, 'sync');
  // Reserve the lower section's space before any intersection event so the
  // user can scroll to it and the section's own observer can activate it.
  assert.equal(state(), 'visible');
  assert.equal(observed.has(hot), true);
  assert.equal(hot.dataset.aniHomeSection, 'waiting');
  assert.equal(d.getElementById('blockAnimeNewArrive').dataset.aniHomeSection, 'hidden');
  const revealSection = async section => {
    const ready = new Promise(resolve => d.addEventListener('ani-home-below-ready', resolve, { once: true }));
    observed.get(section).callback([{ target: section, isIntersecting: true }]);
    while (section.dataset.aniHomeSection !== 'ready') {
      await ready;
      await new Promise(resolve => w.requestAnimationFrame(resolve));
    }
  };
  await revealSection(hot);
  assert.ok(d.querySelector('.ani-more-capsule'));
  assert.equal(logo.getAttribute('src'), null);
  assert.equal(d.querySelector('.extend-pic-block').style.getPropertyValue('--ani-card-cover'), '');

  changeSettings({ showHomeHot: { newValue: false } }, 'sync');
  assert.equal(state(), 'hidden');
  changeSettings({ showHomeGenres: { newValue: true }, showHomeExpiring: { newValue: true } }, 'sync');
  assert.equal(state(), 'visible');
  for (const id of ['blockAnimeNewArrive-1', 'blockAnimeNewArrive-2', 'blockAnimeNewArrive-5']) {
    const section = d.getElementById(id);
    await revealSection(section);
    assert.ok(section.querySelector('.theme-title svg'));
  }
  assert.equal(d.getElementById('blockAnimeNewArrive-3').dataset.aniHomeSection, 'waiting');
  const expiry = d.getElementById('blockAnimeNewArrive-3');
  assert.equal(expiry.querySelector('.theme-title').textContent, '到期節目');
  assert.deepEqual([...expiry.querySelectorAll('.theme-list-main')].map(card => card.getAttribute('href')), ['animeRef.php?sn=3', 'animeRef.php?sn=4']);
  assert.deepEqual([...expiry.querySelectorAll('.theme-list-main')].map(card => card.title), ['11 月授權到期節目', '12 月授權到期節目']);
  assert.equal(d.getElementById('blockAnimeNewArrive-4').dataset.aniHomeSection, 'hidden');
  changeSettings({ showContinueWatch: { newValue: false } }, 'sync');
  assert.equal(d.documentElement.hasAttribute('data-ani-hide-continue-watch'), true);
  changeSettings({ showContinueWatch: { newValue: true } }, 'sync');
  assert.equal(d.documentElement.hasAttribute('data-ani-hide-continue-watch'), false);
  changeSettings({ showHomeBanner: { newValue: false } }, 'sync');
  assert.equal(d.documentElement.hasAttribute('data-ani-hide-home-banner'), true);
  changeSettings({ showHomeBanner: { newValue: true } }, 'sync');
  assert.equal(d.documentElement.hasAttribute('data-ani-hide-home-banner'), false);
  changeSettings({ showHomeGenres: { newValue: false } }, 'sync');
  assert.equal(d.getElementById('blockAnimeNewArrive-1').dataset.aniHomeSection, 'hidden');
  assert.equal(d.getElementById('blockAnimeNewArrive-3').dataset.aniHomeSection, 'waiting');

  d.querySelector('.ani-view-settings').click();
  const weatherSwitch = d.querySelector('[data-setting="showWeather"]');
  const nextWrite = () => new Promise(resolve => { receiveWrite = resolve; });
  const first = nextWrite();
  weatherSwitch.click();
  const older = await first;
  assert.deepEqual(Object.entries(older.values), [['showWeather', false]]);
  const second = nextWrite();
  weatherSwitch.click();
  changeSettings({ showWeather: { newValue: false } }, 'sync');
  assert.equal(weatherSwitch.checked, true);
  assert.equal(dashboardOptions.showWeather, true);
  older.done();
  const newer = await second;
  assert.deepEqual(Object.entries(newer.values), [['showWeather', true]]);
  newer.done();
});

test('watch page defers ambient renderer creation until video frame is ready', (t) => {
  const dom = new JSDOM(
    `<div id="BH_background">
      <section class="player">
        <div class="videoframe">
          <div id="ani_video" class="video-js">
            <video></video>
            <div class="vjs-control-bar"><div class="control-bar-rightbtn"></div></div>
          </div>
        </div>
        <div class="subtitle"></div>
      </section>
    </div>`,
    { url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123', runScripts: 'outside-only', pretendToBeVisual: true },
  );
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  let created = 0;
  w.AniAmbientRenderer = {
    create() {
      created++;
      return { kind: 'canvas', acceleration: 'hardware', draw() { return true; }, destroy() {} };
    },
  };
  for (const file of ['settings.js', 'content.js']) {
    w.eval(fs.readFileSync(`src/${file}`, 'utf8'));
  }
  assert.equal(created, 0);
});

test('enhancements reuses resolved settings without duplicate storage get', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://ani.gamer.com.tw/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  let storageGets = 0;
  w.chrome = {
    storage: {
      sync: {
        get(defaults, cb) {
          storageGets++;
          cb(defaults);
        },
      },
    },
  };
  w.__aniResolvedSettings = { themeEnabled: true, episodeThumbnailGrid: false };
  for (const file of ['settings.js', 'enhancements.js']) {
    w.eval(fs.readFileSync(`src/${file}`, 'utf8'));
  }
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(storageGets, 0);
});

test('home page hides late legacy score pills inside hours block even when cached top-left score is already visible', async (t) => {
  const dom = new JSDOM(
    `<div id="BH_background">
      <section id="blockVideoInSeason">
        <div class="newanime-wrap sort-selected">
          <div class="newanime-block">
            <div class="newanime-date-area">
              <a class="anime-card-block" href="animeRef.php?sn=101">
                <div class="anime-pic-block">
                  <div class="anime-blocker"><img src="https://p2.bahamut.com.tw/B/ACG/cover.JPG"></div>
                  <div class="anime-hours-block"><div class="anime-hours">17:00</div></div>
                </div>
                <div class="anime-detail-block"><div class="anime-name">測試新番</div></div>
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>`,
    { url: 'https://ani.gamer.com.tw/', runScripts: 'outside-only', pretendToBeVisual: true },
  );
  t.after(() => dom.window.close());
  const w = dom.window;
  const d = w.document;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.localStorage.setItem('ani-ambilight-scores-v1', JSON.stringify({
    101: { s: '4.81', t: Date.now() - 48 * 60 * 60 * 1000 },
  }));
  for (const file of ['settings.js', 'content.js']) {
    w.eval(fs.readFileSync(`src/${file}`, 'utf8'));
  }

  const badge = d.querySelector('.ani-score-badge-top-left');
  assert(badge && !badge.hidden, 'cached top-left score badge should render immediately');

  const hoursBlock = d.querySelector('.anime-hours-block');
  const legacyPill = d.createElement('span');
  legacyPill.textContent = '4.81';
  hoursBlock.append(legacyPill);

  await Promise.resolve();
  assert.equal(legacyPill.style.display, 'none', 'late legacy rating pill inside hours block must be hidden');
  assert.notEqual(hoursBlock.style.display, 'none');

  legacyPill.firstChild.data = '4.92';
  await Promise.resolve();
  assert.equal(badge.querySelector('.ani-score-value').textContent, '4.9');
  assert.equal(d.querySelectorAll('.ani-score-badge-top-left').length, 1);
});

test('home rating notice reflects pending work and weekly scores use compact episode data', async t => {
  const dom = new JSDOM(`<div id="BH_background"><section id="blockVideoInSeason">
    <div class="newanime-wrap sort-selected"><div class="newanime-block"><div class="newanime-date-area">
      <a class="anime-card-block" href="animeVideo.php?sn=101"><div class="anime-pic-block"></div></a>
    </div></div></div></section></div>`, {
    url: 'https://ani.gamer.com.tw/', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  const observed = [];
  w.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target) { observed.push([this, target]); }
    unobserve() {}
    disconnect() {}
  };
  const requested = [];
  let resolveRating;
  w.fetch = async () => ({ ok: false });
  w.AniAmbientFetch = url => {
    requested.push(String(url));
    return new Promise(resolve => { resolveRating = resolve; });
  };
  for (const file of ['settings.js', 'content.js']) w.eval(fs.readFileSync(`src/${file}`, 'utf8'));
  const external = d.createElement('div');
  external.textContent = '讀取評分中 2/4';
  d.body.append(external);
  await new Promise(resolve => w.setTimeout(resolve, 200));
  assert(external.classList.contains('ani-home-rating-source'), 'the original extension notice is replaced');
  assert.equal(d.querySelector('.ani-home-rating-notice').textContent, '載入評分中');

  const [seasonObserver, area] = observed.find(([, node]) => node.dataset.aniPendingScoreSn === '101');
  seasonObserver.callback([{ target: area, isIntersecting: true }]);
  assert.deepEqual(requested, ['https://api.gamer.com.tw/anime/v1/video.php?videoSn=101']);
  external.textContent = '已強制預先載入所有評等，排序完成！';
  await Promise.resolve();
  assert.equal(d.querySelectorAll('.ani-home-rating-notice').length, 1, 'own request still pending after external sort finishes');
  resolveRating({ ok: true, json: async () => ({ data: { video: { videoSn: 101 }, anime: { score: 4.9 } } }) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(d.querySelector('.ani-score-badge-top-left .ani-score-value').textContent, '4.9');
  assert.equal(requested.length, 1, 'a score in JSON avoids downloading the playback page');
  assert.equal(d.querySelector('.ani-home-rating-notice'), null);
});

test('weather-only homepage can choose a city before its first forecast arrives', async t => {
  const dom = new JSDOM('<div id="BH_background"></div>', {
    url: 'https://ani.gamer.com.tw/',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: true });
  const requests = [];
  w.chrome = { runtime: {
    id: 'test',
    sendMessage: message => new Promise(resolve => requests.push({ message, resolve })),
  } };
  w.localStorage.setItem('aniWeatherLocV1', JSON.stringify({ name: '台北市', lat: 25.03, lon: 121.56, manual: true }));
  w.eval(fs.readFileSync('src/home-dashboard.js', 'utf8'));
  w.AniHomeDashboard.mount({ showFootprint: false, showWeather: true });
  const card = w.document.querySelector('.ani-wx-card');
  assert.equal(w.document.querySelector('.ani-fp-card'), null);
  card.querySelector('.ani-wx-retry').click();
  const input = card.querySelector('.ani-wx-city-input');
  assert.equal(w.document.activeElement, input);
  await new Promise(resolve => setImmediate(resolve));
  const request = requests.find(({ message }) => message.type === 'ani-fetch-weather');
  request.resolve({ ok: true, data: {
    current: { temperature_2m: 25 },
    hourly: { time: [] },
    daily: { time: [] },
  } });
  await new Promise(resolve => setImmediate(resolve));
  assert(card.querySelector('.ani-wx-city'));
  assert.equal(card.querySelector('.ani-wx-city-input'), input);
  assert.equal(w.document.activeElement, input);
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(card.querySelector('.ani-wx-city-picker'), null);
  assert.equal(w.document.activeElement, card.querySelector('.ani-wx-city'));
  card._aniDispose();
});

test('home page avoids mass per-card and nested backdrop-filter layers on initial load', () => {
  const uiRepairs = fs.readFileSync('src/ui-repairs.css', 'utf8');
  const heroCss = fs.readFileSync('src/hero-banner.css', 'utf8');
  const dashboardCss = fs.readFileSync('src/home-dashboard.css', 'utf8');
  const pageEntryCss = fs.readFileSync('src/page-entry.css', 'utf8');
  const contentCss = fs.readFileSync('src/content.css', 'utf8');

  assert.match(
    pageEntryCss,
    /html\[data-ani-booting='true'\]\s*>\s*body\s*:is\(\*,\s*\*::before,\s*\*::after\)\s*\{[^}]*backdrop-filter:\s*none\s*!important/s,
    'boot curtain must suppress offscreen backdrop-filter allocation before reveal',
  );
  assert.doesNotMatch(
    heroCss,
    /\.ani-hero-favorite\s*\{[^}]*backdrop-filter/s,
    'hero favorite button inside .ani-hero-panel must not nest backdrop-filter',
  );
  assert.doesNotMatch(
    contentCss,
    /#blockAnimePublisherChannel\s+\.update-time\s*\{[^}]*backdrop-filter/s,
    'publisher channel update badge must not nest backdrop-filter',
  );
  assert.match(
    dashboardCss,
    /body\.ani-ambientlight-ui\s+#BH_background\s+:is\(\.ani-fp-card,\s*\.ani-wx-card\)\s*\{[^}]*backdrop-filter:\s*none\s*!important/s,
    'dashboard cards must default to no backdrop-filter on the diffuse homepage scene',
  );
  assert.match(
    uiRepairs,
    /@layer\s+ani-card-capsules\s*\{[\s\S]*?\.anime-hours-block[\s\S]*?backdrop-filter:\s*blur\(var\(--ani-capsule-blur,\s*8px\)\)\s*!important/s,
    'card artwork capsules should retain their variable frosted blur when glass is enabled',
  );
  assert.match(
    uiRepairs,
    /ani-glass-viewport-managed[\s\S]*?:not\(\[data-ani-in-view='1'\]\)[\s\S]*?backdrop-filter:\s*none\s*!important/s,
    'offscreen homepage cards must suspend capsule backdrop-filter until scrolled into view',
  );
  assert.doesNotMatch(
    uiRepairs,
    /@layer\s+ani-card-capsules\s*\{[\s\S]*?body\.ani-ambientlight-ui:not\(\.ani-solid-surfaces\)[^}]*\.ani-hero-favorite/s,
    'hero favorite button inside .ani-hero-panel must stay excluded from capsule backdrop-filter',
  );
});

test('home page glassQuality toggles viewport observer and solid-surface fallback', async (t) => {
  const dom = new JSDOM(
    `<div id="BH_background">
      <section id="blockVideoInSeason">
        <div class="newanime-wrap sort-selected">
          <div class="newanime-block">
            <a class="anime-card-block" href="animeRef.php?sn=101">
              <div class="anime-pic-block"><div class="anime-hours-block">22:30</div></div>
              <div class="anime-detail-block"><div class="anime-name">測試作品</div></div>
            </a>
          </div>
        </div>
      </section>
    </div>`,
    { url: 'https://ani.gamer.com.tw/', runScripts: 'outside-only', pretendToBeVisual: true },
  );
  t.after(() => dom.window.close());
  const w = dom.window;
  const d = w.document;
  const observers = [];
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.IntersectionObserver = class {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.targets = new Set();
      observers.push(this);
    }
    observe(target) { this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); }
  };
  let changeSettings;
  w.chrome = {
    storage: {
      sync: {
        get(defaults, cb) { queueMicrotask(() => cb({ ...defaults, glassQuality: 'balanced' })); },
      },
      onChanged: { addListener(cb) { changeSettings = cb; } },
    },
  };
  for (const file of ['settings.js', 'content.js']) {
    w.eval(fs.readFileSync(`src/${file}`, 'utf8'));
  }
  await new Promise((resolve) => setTimeout(resolve, 0));

  const card = d.querySelector('.anime-card-block');
  assert.equal(d.body.dataset.aniGlassQuality, 'balanced');
  assert.equal(d.body.classList.contains('ani-glass-viewport-managed'), true);
  assert.equal(d.body.classList.contains('ani-solid-surfaces'), false);

  const glassObserver = observers.find((o) => o.options?.rootMargin === '240px 0px');
  assert(glassObserver && glassObserver.targets.has(card), 'homepage card must be observed for viewport glass');
  glassObserver.callback([{ target: card, isIntersecting: true }]);
  assert.equal(card.dataset.aniInView, '1');
  glassObserver.callback([{ target: card, isIntersecting: false }]);
  assert.equal(card.dataset.aniInView, undefined);

  changeSettings({ glassQuality: { newValue: 'solid' } }, 'sync');
  assert.equal(d.body.dataset.aniGlassQuality, 'solid');
  assert.equal(d.body.classList.contains('ani-solid-surfaces'), true);
  assert.equal(d.body.classList.contains('ani-glass-viewport-managed'), false);
});
