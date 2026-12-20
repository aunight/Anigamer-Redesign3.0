import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const bridge = readFileSync(new URL('../src/topbar-bridge.js', import.meta.url), 'utf8');
const previewPlayer = readFileSync(new URL('../src/continue-preview-player.js', import.meta.url), 'utf8');

test('continue watching measures at Slick initialization and when the redesigned rail widens', async () => {
  const dom = new JSDOM('<div id="continueWatch"></div>', {
    url: 'https://ani.gamer.com.tw/',
    runScripts: 'outside-only',
  });
  try {
    const { window } = dom;
    window.matchMedia = () => ({ matches: false });
    let notifySize;
    window.ResizeObserver = class {
      constructor(callback) { notifySize = callback; }
      observe() {}
      disconnect() {}
    };
    const rail = window.document.getElementById('continueWatch');
    let width = 1248;
    Object.defineProperty(rail, 'clientWidth', { get: () => width });
    const measurements = [];
    window.eval(bridge);
    notifySize();
    assert.deepEqual(measurements, []);

    rail.classList.add('slick-initialized');
    rail.slick = { setPosition: () => measurements.push(rail.clientWidth) };
    await Promise.resolve();
    assert.equal(rail.dataset.aniContinueSized, 'true');
    assert.deepEqual(measurements, [1248]);

    width = 2182;
    notifySize();
    notifySize();
    assert.deepEqual(measurements, [1248, 2182]);
  } finally {
    dom.window.close();
  }
});

test('continue watching uses the loading slide count in Slick and restores the native options', async t => {
  const dom = new JSDOM('<div id="continueWatch" class="slick-initialized"></div>', {
    url: 'https://ani.gamer.com.tw/',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.matchMedia = () => ({ matches: false });
  const rail = window.document.getElementById('continueWatch');
  let measure;
  window.ResizeObserver = class {
    constructor(callback) { measure = callback; }
    observe() {}
  };
  Object.defineProperty(rail, 'clientWidth', { value: 1200 });
  const native = { slidesToShow: 6, slidesToScroll: 2, responsive: [{ breakpoint: 576 }] };
  rail.slick = {
    originalSettings: native,
    options: native,
    slickSetOption(options) { Object.assign(this.options, options); },
  };
  rail.style.setProperty('--ani-continue-visible', '4');
  window.eval(bridge);
  assert.equal(rail.slick.options.slidesToShow, 4);

  rail.style.setProperty('--ani-continue-visible', '1.5');
  measure();
  assert.equal(rail.slick.options.slidesToShow, 1.5);
  assert.equal(rail.slick.options.slidesToScroll, 1);

  rail.style.removeProperty('--ani-continue-visible');
  measure();
  assert.equal(rail.slick.options.slidesToShow, native.slidesToShow);
  assert.equal(rail.slick.options.slidesToScroll, native.slidesToScroll);
  assert.equal(rail.slick.options.responsive, native.responsive);
  assert.equal(native.slidesToShow, 6);
  assert.equal(native.slidesToScroll, 2);
});

test('continue watch waits for a paid, muted playback frame at the resume time', async t => {
  const dom = new JSDOM('<div id="ani_video"><video></video></div>', {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const video = window.document.querySelector('video');
  let paused = true;
  let readyState = 1;
  let vip = false;
  let ratingVisible = true;
  let plays = 0;
  Object.defineProperties(video, {
    paused: { get: () => paused },
    readyState: { get: () => readyState },
    duration: { value: 600 },
  });
  video.player = { m3u8: () => ({
    isShowAgeGate: () => ratingVisible,
    isVideoLoaded: () => true,
    getTokenData: () => ({ vip, time: 1 }),
  }) };
  window.HTMLMediaElement.prototype.play = async function () {
    assert(this.muted);
    plays++;
    paused = false;
    readyState = 2;
  };
  window.eval(previewPlayer);
  window.AniPrepareContinuePreviewFrame(145);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(window.document.documentElement.dataset.aniContinuePreviewPhase, 'rating');
  assert.equal(plays, 0);
  ratingVisible = false;
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(plays, 0);
  vip = true;
  for (let i = 0; i < 20 && !window.document.documentElement.dataset.aniContinuePreviewReady; i++) {
    await new Promise(resolve => setTimeout(resolve, 45));
  }
  assert.equal(video.currentTime, 145);
  assert.equal(plays, 1);
  const status = window.document.documentElement.dataset;
  assert.equal(status.aniContinuePreviewReady, 'true');

  status.aniContinuePreviewSound = 'true';
  video.muted = false;
  video.dispatchEvent(new window.Event('volumechange'));
  assert.equal(video.muted, false);

  delete status.aniContinuePreviewSound;
  video.dispatchEvent(new window.Event('volumechange'));
  assert.equal(video.muted, true);
});

test('continue watch auto-confirms the native rating prompt only when enabled', async t => {
  for (const enabled of [false, true]) {
    const dom = new JSDOM('<div id="ani_video"><button class="choose-btn-agree">同意</button></div>', {
      url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
      runScripts: 'outside-only',
    });
    t.after(() => dom.window.close());
    const { window } = dom;
    const player = window.document.querySelector('#ani_video');
    player.player = { m3u8: () => ({ isShowAgeGate: () => true }) };
    let confirmations = 0;
    player.querySelector('button').addEventListener('click', () => confirmations++);
    window.eval(previewPlayer);
    window.AniPrepareContinuePreviewFrame(145, enabled);
    await new Promise(resolve => setTimeout(resolve, 190));
    assert.equal(confirmations, enabled ? 1 : 0);
    assert.equal(window.document.documentElement.dataset.aniContinuePreviewPhase, enabled ? 'opening' : 'rating');
  }
});

test('continue preview stops polling after the deadline instead of forever', async t => {
  const dom = new JSDOM('<div id="ani_video"><video></video></div>', {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  // Non-VIP token: playback never becomes ready.
  window.document.querySelector('#ani_video').player = { m3u8: () => ({
    isShowAgeGate: () => false,
    isVideoLoaded: () => true,
    getTokenData: () => ({ vip: false, time: 1 }),
  }) };
  let offset = 0;
  const realNow = window.Date.now.bind(window.Date);
  window.Date.now = () => realNow() + offset;
  window.eval(previewPlayer);
  window.AniPrepareContinuePreviewFrame(145);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(window.document.documentElement.dataset.aniContinuePreviewError, undefined);
  offset = 31000;
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(window.document.documentElement.dataset.aniContinuePreviewError, 'timeout');
});
