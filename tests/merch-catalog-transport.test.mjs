import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const worker = readFileSync(new URL('../src/hero-cache-worker.js', import.meta.url), 'utf8');
const sender = { frameId: 0, url: 'https://ani.gamer.com.tw/animeVideo.php?sn=10831' };
const message = { type: 'ani-fetch-merch-catalog', keyword: '史萊姆 & 朋友' };

function registerWorker(fetch) {
  let listener;
  runInNewContext(worker, {
    chrome: { runtime: { onMessage: { addListener(callback) { listener = callback; } } } },
    fetch, URL, AbortSignal, TextDecoder,
  });
  return listener;
}

function request(listener) {
  return new Promise(resolve => {
    assert.equal(listener(message, sender, resolve), true);
  });
}

test('commerce lookup only fetches the anonymous search URL from the top-level playback page', async () => {
  let fetchCount = 0;
  const markup = '<p>史萊姆</p>';
  const listener = registerWorker(async (url, options) => {
    fetchCount++;
    assert.equal(url.origin, 'https://buy.gamer.com.tw');
    assert.equal(url.pathname, '/search.php');
    assert.deepEqual([...url.searchParams], [['kw', message.keyword]]);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    const body = new TextEncoder().encode(markup);
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(body.subarray(0, 4));
        controller.enqueue(body.subarray(4));
        controller.close();
      },
    }));
  });

  assert.equal(listener(message, { ...sender, frameId: 1 }, assert.fail), undefined);
  assert.equal(listener(message, { ...sender, url: 'https://ani.gamer.com.tw/animeList.php' }, assert.fail), undefined);
  assert.equal(listener(message, { ...sender, url: 'https://example.com/animeVideo.php' }, assert.fail), undefined);
  assert.equal(listener({ ...message, keyword: 'X'.repeat(121) }, sender, assert.fail), undefined);
  assert.equal(fetchCount, 0);
  assert.equal((await request(listener)).html, markup);
  assert.equal(fetchCount, 1);
});

test('commerce lookup drops non-successful and oversized results', async () => {
  const limit = 512 * 1024;
  for (const response of [
    new Response('unavailable', { status: 403 }),
    new Response('too large', { headers: { 'content-length': String(limit + 1) } }),
    new Response(new Uint8Array(limit + 1)),
  ]) {
    const listener = registerWorker(async () => response);
    assert.equal((await request(listener)).html, '');
  }
});
