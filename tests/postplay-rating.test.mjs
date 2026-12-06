import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

for (const mode of ['normal', 'theater', 'fullscreen', 'fullscreen-theater']) {
  test(`postplay rating opens correctly in ${mode}`, async t => {
    const dom = new JSDOM(`<div id="BH_background"><div id="ani_video"><video></video></div>
      <a class="ani-tabs-link" href="#ani-tab-content-rating">作品評分</a><div id="ani-tab-content-rating"></div></div>`, {
      url: 'https://ani.gamer.com.tw/animeVideo.php?sn=52932', runScripts: 'outside-only', pretendToBeVisual: true,
    });
    t.after(() => dom.window.close());
    const w = dom.window, d = w.document;
    w.matchMedia = () => ({ matches: true, addEventListener() {} });
    w.fetch = async () => ({ ok: false });
    w.localStorage.setItem('aniSkipResultsV1', JSON.stringify({
      'chapters:52932:1445': { expiresAt: Date.now() + 10000, result: null },
      'audio:52932:1445': { expiresAt: Date.now() + 10000, result: null },
    }));
    const video = d.querySelector('video');
    Object.defineProperties(video, { duration: { value: 1444.986 }, readyState: { value: 2 }, paused: { value: false } });
    for (const file of ['settings.js', 'ending-audio.js', 'content.js']) w.eval(readFileSync(`src/${file}`, 'utf8'));
    const theater = mode.includes('theater'), fullscreen = mode.includes('fullscreen');
    if (theater) d.body.classList.add('ani-is-fullwindow');
    let full = fullscreen ? d.documentElement : null, exits = 0, scrolls = 0, selected = 0;
    Object.defineProperty(d, 'fullscreenElement', { get: () => full });
    d.exitFullscreen = async () => { exits++; full = null; };
    const tab = d.querySelector('.ani-tabs-link');
    tab.addEventListener('click', e => { e.preventDefault(); selected++; });
    tab.scrollIntoView = () => { scrolls++; };
    video.currentTime = 1346;
    video.dispatchEvent(new w.Event('timeupdate'));
    const button = d.querySelector('.ani-postplay-rate');
    assert.ok(button);
    button.click();
    await new Promise(resolve => w.setTimeout(resolve, 60));
    assert.equal(exits, fullscreen ? 1 : 0);
    assert.equal(selected, 1);
    assert.equal(scrolls, theater ? 1 : 0);
    assert.equal(d.querySelector('.ani-postplay'), null);
  });
}
