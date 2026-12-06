import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

test('recommendations format both metadata and cached scores to one decimal', async t => {
  const dom = new JSDOM('<div id="BH_background"><div class="container-player"><section class="player"></section><div class="commend-title"><div class="commend-segment-wrapper"></div></div><div id="w-post-box"></div></div></div>', {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=99', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: true, addEventListener() {} });
  w.fetch = async () => ({ ok: false });
  const base = 'https://ani.gamer.com.tw/animeRef.php?sn=';
  w.localStorage.setItem('ani-comment-recommendation-pool-v1', JSON.stringify({ savedAt: Date.now(), entries: [
    [base + '1', { title: '滿分作品', videoSn: '1' }],
    [base + '2', { title: '小數作品', videoSn: '2' }],
  ] }));
  w.localStorage.setItem('ani-recommendation-metadata-v2', JSON.stringify({ [base + '1']: { score: '5', updatedAt: Date.now() } }));
  w.localStorage.setItem('ani-ambilight-scores-v1', JSON.stringify({ '2': { s: '1.87', t: Date.now() } }));
  w.Math.random = () => 0;
  for (const file of ['settings.js', 'content.js']) w.eval(readFileSync(`src/${file}`, 'utf8'));
  await new Promise(resolve => w.setTimeout(resolve, 100));
  const cards = [...w.document.querySelectorAll('.ani-comment-recommendations a')];
  assert.equal(cards.length, 2);
  assert.equal(cards.find(card => card.title === '滿分作品').querySelector('.ani-history-score').textContent, '★ 5.0');
  assert.equal(cards.find(card => card.title === '小數作品').querySelector('.ani-history-score').textContent, '★ 1.9');
});
