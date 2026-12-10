import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';

const source = readFileSync(new URL('../src/ending-audio.js', import.meta.url), 'utf8');
const { findEnding, parseAniSkipResponse, parseAniSkipSegments, mediaPlaylist } = runInNewContext(
  source.replace(/globalThis\.AniEndingAudio = \{[^}]+\};/, 'return { findEnding, parseAniSkipResponse, parseAniSkipSegments, mediaPlaylist };'),
  { location: { pathname: '/' }, URL },
);

test('3.13.2 update notes appear once on an existing installation and stay hidden on a fresh install', async () => {
  const version = '3.13.2';
  const open = async ({ existing = false, seen } = {}) => {
    const dom = new JSDOM('<main id="BH_background"></main>', {
      url: 'https://ani.gamer.com.tw/index.php', runScripts: 'outside-only', pretendToBeVisual: true,
    });
    const w = dom.window;
    w.matchMedia = () => ({ matches: false, addEventListener() {} });
    w.fetch = async () => ({ ok: false });
    w.GM_info = { script: { version } };
    if (existing) w.localStorage.setItem('aniSettingsBootCacheV1', '{}');
    if (seen) w.localStorage.setItem('aniUpdateNoticeSeenVersion', seen);
    w.eval(readFileSync('src/settings.js', 'utf8'));
    w.eval(readFileSync('src/content.js', 'utf8'));
    await new Promise(resolve => w.requestAnimationFrame(resolve));
    return dom;
  };
  const updated = await open({ existing: true, seen: '3.8.2' });
  const fresh = await open();
  try {
    const notice = updated.window.document.querySelector('.ani-update-notice');
    assert.ok(notice?.textContent.includes(version + ' 更新日誌'));
    assert.ok(notice.matches('dialog[open]') && notice.querySelector('h2 > svg[aria-hidden="true"]'));
    assert.ok(notice.querySelector('a[target="_blank"] > svg[aria-hidden="true"]'));
    const done = notice.querySelector('button');
    assert.equal(done.textContent, '好');
    done.click();
    assert.equal(updated.window.document.querySelector('.ani-update-notice'), null);
    const seen = updated.window.localStorage.getItem('aniUpdateNoticeSeenVersion');
    const reopened = await open({ existing: true, seen });
    try {
      assert.equal(seen, version);
      assert.equal(reopened.window.document.querySelector('.ani-update-notice'), null);
      assert.equal(fresh.window.document.querySelector('.ani-update-notice'), null);
    } finally { reopened.window.close(); }
  } finally {
    updated.window.close();
    fresh.window.close();
  }
});

test('a paused player reads chapter and audio cache before the ending window', async t => {
  const dom = new JSDOM('<div id="BH_background"><div class="videoframe"><div id="ani_video"><video></video></div></div></div>', {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=99999',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.fetch = async () => ({ ok: false });
  const video = w.document.querySelector('video');
  let readyState = 1;
  Object.defineProperties(video, {
    duration: { value: 1440 }, readyState: { get: () => readyState }, paused: { value: true },
  });
  const expiresAt = Date.now() + 10000;
  w.localStorage.setItem('aniSkipResultsV1', JSON.stringify({
    'chapters:99999:1440': { expiresAt, result: { op: { startTime: 10, endTime: 90 }, ed: null } },
    'audio:99999:1440': { expiresAt, result: { startTime: 1320, endTime: 1410, hasFollowingScene: true } },
  }));
  w.eval(readFileSync('src/settings.js', 'utf8'));
  w.eval(source);
  w.AniEndingAudio.lookupSkipTimes = () => assert.fail('chapter cache should skip network lookup');
  w.AniEndingAudio.analyzeAudio = () => assert.fail('audio cache should skip audio analysis');
  w.eval(readFileSync('src/content.js', 'utf8'));
  video.dispatchEvent(new w.Event('loadedmetadata'));
  assert.equal(w.document.querySelector('.ani-player-audio-status')?.textContent, '已偵測到片頭片尾資訊快取');
  readyState = 2;
  video.currentTime = 15;
  video.dispatchEvent(new w.Event('timeupdate'));
  const external = w.document.createElement('button');
  external.className = 'ani-skip-intro-pill';
  external.textContent = 'fast_forward 跳過片頭';
  external.getClientRects = () => [{ width: 90, height: 22 }];
  video.parentElement.after(external);
  video.dispatchEvent(new w.Event('timeupdate'));
  assert.equal(w.document.querySelector('.ani-aniskip-intro'), null, 'the visible button in the outer player frame takes precedence');
  external.hidden = true;
  video.dispatchEvent(new w.Event('timeupdate'));
  w.document.querySelector('.ani-intro-action').click();
  assert.equal(video.currentTime, 90, 'the cached intro can be skipped manually');
  video.currentTime = 1330;
  video.dispatchEvent(new w.Event('timeupdate'));
  assert.equal(w.document.querySelector('.ani-ending-action')?.textContent, '跳過片尾');
});

test('the verified episode 9 credits play with a cached audio miss', t => {
  const dom = new JSDOM('<div id="BH_background"><div class="videoframe"><div id="ani_video"><video></video></div></div>', {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=52932',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.fetch = async () => ({ ok: false });
  const expiresAt = Date.now() + 10000;
  w.localStorage.setItem('aniSkipResultsV1', JSON.stringify({
    'chapters:52932:1445': { expiresAt, result: null },
    'audio:52932:1445': { expiresAt, result: null },
  }));
  w.eval(readFileSync('src/settings.js', 'utf8'));
  w.eval(source);
  w.eval(readFileSync('src/content.js', 'utf8'));
  const video = w.document.querySelector('video');
  Object.defineProperties(video, {
    duration: { value: 1444.986 }, readyState: { value: 2 }, paused: { value: false },
  });
  video.currentTime = 1344;
  video.dispatchEvent(new w.Event('timeupdate'));
  assert.equal(w.document.querySelector('.ani-postplay'), null);
  video.currentTime = 1346;
  video.dispatchEvent(new w.Event('timeupdate'));
  assert.ok(w.document.querySelector('.ani-postplay'));
  assert.equal(w.document.querySelector('.ani-player-audio-status')?.textContent, '已偵測到片尾曲');
});

test('episode 52996 ignores an early cached intro and starts at 70 seconds', async t => {
  const dom = new JSDOM('<div data-ani-plus-skip-segments><input type="checkbox" checked></div><div id="BH_background"><div class="videoframe"><div id="ani_video"><video></video></div></div></div>', {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=52996', runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.fetch = async () => ({ ok: false });
  const video = w.document.querySelector('video');
  Object.defineProperties(video, { duration: { value: 1420.016 }, readyState: { value: 1 }, paused: { value: true } });
  w.localStorage.setItem('aniSkipResultsV1', JSON.stringify({
    'chapters:52996:1420': { expiresAt: Date.now() + 10000, result: { op: { startTime: 20, endTime: 110 }, found: true } }
  }));
  w.eval(readFileSync('src/settings.js', 'utf8'));
  w.eval(source);
  const cached = await w.AniEndingAudio.restoreCachedSkipInfo(video);
  assert.equal(cached.chapters.op.startTime, 70);
  assert.equal(cached.chapters.op.endTime, 160.201);
  const direct = await w.AniEndingAudio.lookupSkipTimes(video, new w.AbortController().signal);
  assert.equal(direct.op.startTime, 70);
  w.eval(readFileSync('src/content.js', 'utf8'));
  video.currentTime = 25;
  video.dispatchEvent(new w.Event('timeupdate'));
  assert.equal(w.document.querySelector('.ani-aniskip-intro'), null);
  assert(w.document.body.classList.contains('ani-ignore-early-intro'));
  video.currentTime = 70;
  video.dispatchEvent(new w.Event('timeupdate'));
  assert(w.document.querySelector('.ani-intro-action'));
  w.document.querySelector('.ani-intro-action').click();
  assert.equal(video.currentTime, 160.201);
});

test('normal speed applies only during detected segments and restores the selected speed', async t => {
  const dom = new JSDOM(`
    <div data-ani-plus-skip-segments><input type="checkbox" checked></div>
    <div id="BH_background"><div class="videoframe"><div id="ani_video"><video></video></div></div></div>
  `, { url: 'https://ani.gamer.com.tw/animeVideo.php?sn=99999', runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.fetch = async () => ({ ok: false });
  const video = w.document.querySelector('video');
  const detector = w.document.querySelector('[data-ani-plus-skip-segments] input');
  Object.defineProperties(video, {
    duration: { value: 1440 }, readyState: { value: 1 }, paused: { value: true },
  });
  const expiresAt = Date.now() + 10000;
  w.localStorage.setItem('aniSkipResultsV1', JSON.stringify({
    'chapters:99999:1440': { expiresAt, result: {
      op: { startTime: 10, endTime: 90 },
      ed: { startTime: 1320, endTime: 1410, hasFollowingScene: true },
    } },
  }));
  w.eval(readFileSync('src/settings.js', 'utf8'));
  assert.equal(w.AniAmbientSettings.defaults.normalSpeedDuringSegments, false);
  w.localStorage.setItem('aniAmbientSettingsV1', JSON.stringify({ normalSpeedDuringSegments: true }));
  w.eval(source);
  w.eval(readFileSync('src/content.js', 'utf8'));
  const seek = time => {
    video.currentTime = time;
    video.dispatchEvent(new w.Event('seeked'));
  };
  video.playbackRate = 1.75;
  seek(0);
  assert.equal(video.playbackRate, 1.75);
  seek(15);
  assert.equal(video.playbackRate, 1);
  video.playbackRate = 1.5;
  video.dispatchEvent(new w.Event('ratechange'));
  assert.equal(video.playbackRate, 1);
  seek(90);
  assert.equal(video.playbackRate, 1.5);
  seek(1330);
  assert.equal(video.playbackRate, 1);
  detector.checked = false;
  seek(1331);
  assert.equal(video.playbackRate, 1.5);
  seek(15);
  assert.equal(video.playbackRate, 1.5);
});

function sampleTail(peakAt) {
  return Array.from({ length: 240 * 8 }, (_, index) => {
    const time = index / 8;
    const peak = peakAt(time);
    return { time, peak, stereo: peak > 0 ? 0.2 : 0 };
  });
}

test('a short dip can move the detected onset without making one ending ambiguous', () => {
  const samples = sampleTail(time => {
    if (time < 128 || time >= 239) return 0;
    return time >= 141.5 && time < 142 ? 0.015 : 0.2;
  });

  const ending = findEnding(samples, 240);
  assert.equal(ending?.startTime, 142);
  assert.equal(ending.endTime, 239);
  assert.equal(ending.hasFollowingScene, false);
});

test('similar music candidates with different skip targets remain ambiguous', () => {
  const samples = sampleTail(time => (time >= 56 && time < 116) || (time >= 137 && time < 197) ? 0.2 : 0);
  assert.equal(findEnding(samples, 240), null);
});

test('a quiet bridge near the ending of a song does not discard its shared onset', () => {
  for (const start of [131, 138]) {
    const end = start + 84;
    const samples = sampleTail(time => {
      if (time >= end + 2 && time < end + 10) return 0.1;
      if (time < start || time >= end) return 0;
      return time >= end - 12 && time < end - 11 ? 0.027 : 0.2;
    });
    const result = findEnding(samples, end + 19);
    assert.equal(result?.startTime, start);
    assert.equal(result.endTime, end);
    assert.equal(result.hasFollowingScene, true);
  }
});

test('centered dialogue before a sustained stereo song does not set the skip onset', () => {
  const samples = sampleTail(time => time >= 135 && time < 237 ? 0.2 : 0);
  for (const sample of samples) {
    if (sample.time < 150) sample.stereo = 0.02;
  }
  assert.equal(findEnding(samples, 240)?.startTime, 150);
});

test('brief centered passages in an opening verse do not delay the ending onset', () => {
  for (const onset of [145, 151]) {
    const samples = sampleTail(time => time >= onset && time < 239 ? 0.2 : 0);
    for (const sample of samples) {
      const elapsed = sample.time - onset;
      if (elapsed >= 0 && elapsed < 12 && Math.floor(elapsed) % 3 === 2) sample.stereo = 0.02;
    }
    assert.equal(findEnding(samples, 240)?.startTime, onset);
  }
});

test('widely separated onsets can still indicate different sections', () => {
  const samples = sampleTail(time => {
    if (time < 131 || time >= 239) return 0;
    return time >= 158.5 && time < 159 ? 0.015 : 0.2;
  });
  assert.equal(findEnding(samples, 240), null);
});

test('detects a standard 90s ending followed by a long post-credits scene (>125s)', () => {
  const samples = sampleTail(time => {
    if (time >= 12 && time < 102) return 0.2;
    if (time >= 108 && time < 236) return 0.05;
    return 0;
  });
  for (const sample of samples) {
    if (sample.time >= 108) sample.stereo = 0.02;
  }
  const ending = findEnding(samples, 240);
  assert.equal(ending?.startTime, 12);
  assert.equal(ending?.endTime, 102);
  assert.equal(ending?.hasFollowingScene, true);
});

test('parseAniSkipResponse extracts ED interval and detects post-credits scene', () => {
  const withPostCredits = parseAniSkipResponse({
    found: true,
    results: [{ skipType: 'ed', interval: { startTime: 1205.2, endTime: 1295.2 } }],
  }, 1420);
  assert.deepEqual({ ...withPostCredits }, {
    startTime: 1205.2,
    endTime: 1295.2,
    hasFollowingScene: true,
    source: 'aniskip',
  });

  const atEnd = parseAniSkipResponse({
    found: true,
    results: [{ skipType: 'mixed-ed', interval: { startTime: 1329, endTime: 1419.5 } }],
  }, 1420);
  assert.deepEqual({ ...atEnd }, {
    startTime: 1329,
    endTime: 1419.5,
    hasFollowingScene: false,
    source: 'aniskip',
  });

  const shortPreview = parseAniSkipResponse({
    found: true,
    results: [{ skipType: 'ed', interval: { startTime: 1315, endTime: 1405 } }],
  }, 1420);
  assert.equal(shortPreview?.hasFollowingScene, false);

  assert.equal(parseAniSkipResponse({ found: false, results: [] }, 1420), null);
});

test('parseAniSkipSegments extracts OP and ED segments independently', () => {
  const opOnly = parseAniSkipSegments({
    found: true,
    results: [{ skipType: 'op', interval: { startTime: 7.8, endTime: 98.5 } }],
  }, 1420);
  assert.deepEqual({ ...opOnly.op }, {
    startTime: 7.8,
    endTime: 98.5,
    skipType: 'op',
    source: 'aniskip',
  });
  assert.equal(opOnly.ed, null);

  const both = parseAniSkipSegments({
    found: true,
    results: [
      { skipType: 'mixed-op', interval: { startTime: 45, endTime: 135 } },
      { skipType: 'ed', interval: { startTime: 1300, endTime: 1390 } },
    ],
  }, 1420);
  assert.equal(both.op?.endTime, 135);
  assert.equal(both.ed?.hasFollowingScene, true);
});

test('findEnding detects soft ballad EDs and seamless-onset EDs, and mediaPlaylist allows discontinuity', () => {
  const ballad = sampleTail(time => (time >= 140 && time < 230 ? 0.06 : 0));
  const balladResult = findEnding(ballad, 240);
  assert.equal(balladResult?.startTime, 140);
  assert.equal(balladResult?.endTime, 230);

  const seamless = sampleTail(time => (time >= 135 && time < 225 ? 0.08 : 0.04));
  for (const s of seamless) {
    if (s.time < 135 || s.time >= 225) s.stereo = 0.02;
  }
  const seamlessResult = findEnding(seamless, 240);
  assert.equal(seamlessResult?.startTime, 135);
  assert.equal(seamlessResult?.endTime, 225);

  const playlist = mediaPlaylist([
    '#EXTM3U',
    '#EXT-X-DISCONTINUITY',
    '#EXTINF:10.0,',
    'seg0.ts',
    '#EXTINF:10.0,',
    'seg1.ts',
    '#EXT-X-ENDLIST',
  ].join('\n'), 'https://bahamut.akamaized.net/test/chunklist.m3u8');
  assert.equal(playlist?.segments.length, 2);
});

test('lookupSkipTimes resolves Japanese title via Bangumi before querying AniList and AniSkip', async () => {
  const requests = [];
  const doc = {
    querySelector: (sel) => {
      if (sel.includes('h1')) return { textContent: '世界最強的魔女，就此開始 [8]' };
      return null;
    },
  };
  const { lookupSkipTimes } = runInNewContext(
    source.replace(/globalThis\.AniEndingAudio = \{[^}]+\};/, 'return { lookupSkipTimes };'),
    {
      location: { pathname: '/animeVideo.php' },
      window: { addEventListener: () => {} },
      document: doc,
      URL, URLSearchParams,
      fetch: async (url, opts) => {
        requests.push({ url, body: opts?.body ? JSON.parse(opts.body) : null });
        if (url.includes('api.bgm.tv/v0/search/subjects')) {
          return {
            ok: true,
            json: async () => ({
              data: [{ id: 646154, name: '世界最強の魔女、始めました', name_cn: '世界最强的魔女，就此开始' }],
            }),
          };
        }
        if (url.includes('graphql.anilist.co')) {
          const s = JSON.parse(opts.body).variables.search;
          if (s === '世界最強の魔女、始めました') {
            return { ok: true, json: async () => ({ data: { Media: { idMal: 64084 } } }) };
          }
          return { ok: false, status: 404, json: async () => ({ data: { Media: null } }) };
        }
        if (url.includes('api.aniskip.com/v2/skip-times/64084/8')) {
          return {
            ok: true,
            json: async () => ({
              found: true,
              results: [{ skipType: 'op', interval: { startTime: 7.8, endTime: 98.5 } }],
            }),
          };
        }
        return { ok: false, status: 404 };
      },
    },
  );
  const res = await lookupSkipTimes({ duration: 1419.989 }, new AbortController().signal);
  assert.equal(res.idMal, 64084);
  assert.equal(res.found, true);
  assert.equal(res.op?.startTime, 7.8);
  assert.equal(res.op?.endTime, 98.5);
  assert.equal(res.ed, null);
  assert.equal(requests.some(r => r.url.includes('api.aniskip.com') && r.url.includes('types=op') && r.url.includes('types=ed')), true);
});

test('seamless ED fallback bridges brief mid-song vocal or piano dips without losing detection', () => {
  const step = 0.125;
  const duration = 1420;
  const samples = [];
  for (let t = 1220; t < duration; t += step) {
    // Non-silent dialogue/BGM up to 1320s, then 90s ED (1320-1410) with two 0.5s mid-song dips
    const inEd = t >= 1320 && t < 1410;
    const inDip = (t >= 1352 && t < 1352.5) || (t >= 1384 && t < 1384.5);
    samples.push({
      time: t,
      peak: inEd ? (inDip ? 0.03 : 0.18) : 0.08,
      stereo: inEd && !inDip ? 0.24 : 0.02,
    });
  }
  const result = findEnding(samples, duration);
  assert.ok(result, 'seamless ED with brief dips is detected');
  assert.ok(result.startTime >= 1319.5 && result.startTime <= 1321);
  assert.ok(result.endTime >= 1409.5 && result.endTime <= 1410.5);
});

test('prefers canonical 90s tail ED over earlier climax BGM and handles merged climax+ED runs', () => {
  const step = 0.125;
  const duration = 1420;
  // Case 1: two distinct blocks — 85s climax BGM (1200-1285) + 90s ED (1315-1405)
  const twoBlocks = [];
  for (let t = 1180; t < duration; t += step) {
    const inBgm = t >= 1200 && t < 1285;
    const inEd = t >= 1315 && t < 1405;
    twoBlocks.push({ time: t, peak: inBgm || inEd ? 0.2 : 0, stereo: inBgm || inEd ? 0.22 : 0 });
  }
  const res1 = findEnding(twoBlocks, duration);
  assert.ok(res1, 'canonical 90s tail ED selected over climax BGM');
  assert.equal(res1.startTime, 1315);
  assert.equal(res1.endTime, 1405);

  // Case 2: continuous merged 190s run (climax BGM 1220-1320 + louder/wider ED 1320-1410)
  const merged = [];
  for (let t = 1180; t < duration; t += step) {
    const inBgm = t >= 1220 && t < 1320;
    const inEd = t >= 1320 && t < 1410;
    merged.push({
      time: t,
      peak: inEd ? 0.24 : inBgm ? 0.12 : 0.01,
      stereo: inEd ? 0.28 : inBgm ? 0.08 : 0.01,
    });
  }
  const res2 = findEnding(merged, duration);
  assert.ok(res2, 'merged climax+ED run finds ED onset via stereo/energy jump');
  assert.ok(res2.startTime >= 1319 && res2.startTime <= 1321);
  assert.ok(res2.endTime >= 1409.5 && res2.endTime <= 1410.5);
});

test('lookupSkipTimes falls back to Anime-Skip when AniSkip lacks ED timestamps', async () => {
  const ctx = {
    location: { pathname: '/animeVideo.php', search: '?sn=99999' },
    window: { addEventListener() {} },
    document: { querySelector: (sel) => (sel.includes('h1') ? { textContent: '葬送的芙莉蓮 [1]' } : null) },
    URL, URLSearchParams,
    AbortSignal,
    fetch: async (url, opts) => {
      const target = String(url);
      if (target.includes('api.bgm.tv')) {
        return { ok: true, json: async () => ({ data: [{ name: '葬送のフリーレン', name_cn: '葬送的芙莉莲' }] }) };
      }
      if (target.includes('graphql.anilist.co')) {
        return {
          ok: true,
          json: async () => ({
            data: { Media: { idMal: 52991, title: { english: "Frieren: Beyond Journey's End", romaji: 'Sousou no Frieren' } } },
          }),
        };
      }
      if (target.includes('api.aniskip.com')) {
        return {
          ok: true,
          json: async () => ({ found: true, results: [{ skipType: 'op', interval: { startTime: 0, endTime: 90 } }] }),
        };
      }
      if (target.includes('api.anime-skip.com')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              searchShows: [{
                id: 'show-1',
                name: "Frieren: Beyond Journey's End",
                episodes: [{
                  number: '1',
                  baseDuration: 1559.8,
                  timestamps: [
                    { at: 0, type: { name: 'New Intro' } },
                    { at: 90, type: { name: 'Canon' } },
                    { at: 1460, type: { name: 'New Credits' } },
                    { at: 1550, type: { name: 'Preview' } },
                  ],
                }],
              }],
            },
          }),
        };
      }
      return { ok: false, status: 404 };
    },
  };
  const api = runInNewContext(
    source.replace(/globalThis\.AniEndingAudio = \{[^}]+\};/, 'return { lookupSkipTimes };'),
    ctx,
  );
  const res = await api.lookupSkipTimes({ duration: 1560 });
  assert.equal(res.op?.source, 'aniskip');
  assert.equal(res.ed?.source, 'animeskip');
  assert.equal(res.ed?.startTime, 1460);
  assert.equal(res.ed?.endTime, 1550);
  assert.equal(res.ed?.hasFollowingScene, false);
});

test('chapter lookups reuse confirmed misses after reload and retry temporary failures', async () => {
  const data = new Map();
  const localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  let skipRequests = 0;
  const load = (search, status) => {
    const context = {
      location: { pathname: '/animeVideo.php', search },
      window: { addEventListener() {} },
      document: { querySelector: sel => sel.includes('h1') ? { textContent: '測試作品 [2]' } : null },
      URL, URLSearchParams, localStorage,
      fetch: async (url) => {
        if (url.includes('api.bgm.tv')) return { ok: true, json: async () => ({ data: [] }) };
        if (url.includes('anilist.co')) return { ok: true, json: async () => ({ data: { Media: { idMal: 123 } } }) };
        skipRequests++;
        return { ok: false, status, json: async () => ({ found: false, results: [] }) };
      },
    };
    runInNewContext(source, context);
    return context.AniEndingAudio;
  };
  const video = { duration: 1419.989 };
  assert.equal((await load('?sn=1', 404).lookupSkipTimes(video)).found, false);
  assert.equal((await load('?sn=1', 404).lookupSkipTimes(video)).found, false);
  assert.equal(skipRequests, 1);
  await load('?sn=1', 404).lookupSkipTimes({ duration: 1440 });
  assert.equal(skipRequests, 2, 'another cut gets its own cache entry');
  await load('?sn=2', 503).lookupSkipTimes(video);
  await load('?sn=2', 404).lookupSkipTimes(video);
  assert.equal(skipRequests, 4, 'a server failure leaves the episode eligible for retry');
});

test('cumulative episode numbers use the linked season episode and replace stale misses', async t => {
  const dom = new JSDOM(`<div class="anime_name"><h1>測試作品 第三季 [33]</h1></div>
    <a class="ani-bgm-work-link" href="https://bgm.tv/subject/530104"></a>
    <section class="season"><ul><li class="playing"><a><span class="ani-episode-frame" data-label="EP.33"></span></a></li>
    <li><a>25</a></li></ul></section>`, {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=1234', runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.localStorage.setItem('aniSkipResultsV1', JSON.stringify({
    'chapters:1234:1420': { expiresAt: Date.now() + 10000, result: { op: null, ed: null, found: false } },
  }));
  const requests = [];
  w.fetch = async url => {
    requests.push(url);
    if (url.includes('/episodes?subject_id=530104')) return { ok: true, json: async () => ({ data: [{ sort: 33, ep: 9 }] }) };
    if (url.includes('/subjects/530104')) return { ok: true, json: async () => ({ name: 'テスト作品 第3期' }) };
    if (url.includes('graphql.anilist.co')) return { ok: true, json: async () => ({ data: { Media: { idMal: 60601 } } }) };
    if (url.includes('/skip-times/60601/9?')) return { ok: true, json: async () => ({ found: true, results: [
      { skipType: 'op', interval: { startTime: 86, endTime: 170 }, episodeLength: 1420 },
    ] }) };
    return { ok: false, status: 404 };
  };
  w.eval(source);
  const video = { duration: 1420 };
  assert.equal(w.AniEndingAudio.readCachedSkipInfo(video).chapters, undefined);
  const result = await w.AniEndingAudio.lookupSkipTimes(video);
  assert.equal(result.op?.startTime, 86);
  assert.equal(result.ed, null);
  assert.equal(w.AniEndingAudio.readCachedSkipInfo(video).chapters?.op?.startTime, 86);
  assert.equal(requests.some(url => url.includes('/skip-times/60601/33?')), false);
});

for (const storageType of ['page', 'Chromium / Firefox', 'userscript']) {
test(`completed audio analysis survives reopening with ${storageType} storage`, async () => {
  const data = new Map();
  const persistent = new Map();
  const localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const video = { duration: 240 };
  const signal = new AbortController().signal;
  let requests = 0;
  const load = (playlistReady) => {
    const context = {
      location: { pathname: '/animeVideo.php', search: '?sn=1234' },
      window: { addEventListener() {} },
      URL, URLSearchParams, localStorage, document: { querySelector: () => null },
      performance: { getEntriesByType: () => playlistReady ? [{
        startTime: 1, name: 'https://bahamut.akamaized.net/test/chunklist-audio.m3u8',
      }, {
        startTime: 2, name: 'https://bahamut.akamaized.net/test/playlist_basic.m3u8',
      }] : [] },
      crypto: { subtle: {} },
      OfflineAudioContext: class {
        async decodeAudioData() {
          return { duration: 240, sampleRate: 8, numberOfChannels: 1, getChannelData: () => new Float32Array(1920) };
        }
      },
      console: { info() {} },
      fetch: async (url) => {
        requests++;
        assert.notEqual(url, 'https://bahamut.akamaized.net/test/chunklist-audio.m3u8',
          'prefer the small stream from the basic master');
        if (url.endsWith('playlist_basic.m3u8')) return {
          ok: true, text: async () => '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=400000\nchunklist-low.m3u8',
        };
        if (url.endsWith('.m3u8')) return { ok: true, text: async () => '#EXTM3U\n#EXTINF:240,\nsilent.ts\n#EXT-X-ENDLIST' };
        const packet = new Uint8Array(188);
        packet.set([0x47, 0x40, 0x01, 0x10, 0, 0, 1, 0xc0, 0, 0, 0, 0, 0, 0xff, 0xf1]);
        return { ok: true, arrayBuffer: async () => packet.buffer };
      },
    };
    if (storageType !== 'page') {
      context.localStorage = { getItem() { throw Error(); }, setItem() { throw Error(); } };
      if (storageType === 'userscript') {
        context.GM_getValue = key => persistent.get(key);
        context.GM_setValue = (key, value) => persistent.set(key, value);
      } else {
        context.chrome = { storage: { local: {
          async get(key) { return { [key]: persistent.get(key) }; },
          async set(values) { for (const [key, value] of Object.entries(values)) persistent.set(key, value); },
        } } };
      }
    }
    runInNewContext(source, context);
    return context.AniEndingAudio;
  };
  assert.equal(await load(false).analyzeAudio(video, signal), undefined);
  assert.equal(await load(true).analyzeAudio(video, signal), null);
  assert.equal(requests, 3);
  assert.equal((await load(false).restoreCachedSkipInfo(video)).audio, null);
  assert.equal(await load(false).analyzeAudio(video, signal), null);
  assert.equal(requests, 3);
});
}

test('an unavailable tail segment falls back to the next rendition before writing the cache', async () => {
  const retries = [];
  const cache = new Map();
  const context = {
    location: { pathname: '/animeVideo.php', search: '?sn=1234' },
    window: { addEventListener() {} },
    URL, URLSearchParams,
    localStorage: { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) },
    performance: { getEntriesByType: () => [
      { startTime: 1, name: 'https://bahamut.akamaized.net/test/playlist.m3u8' },
      { startTime: 2, name: 'https://bahamut.akamaized.net/another/playlist.m3u8' },
      { startTime: 3, name: 'https://bahamut.akamaized.net/test/1080p/signed-1080/chunklist-high.m3u8' },
    ] },
    crypto: { subtle: {} },
    OfflineAudioContext: class {
      async decodeAudioData() {
        return { duration: 120, sampleRate: 8, numberOfChannels: 1, getChannelData: () => new Float32Array(960) };
      }
    },
    console: { info() {} },
    fetch: async url => {
      const file = new URL(url).pathname.split('/').at(-1);
      retries.push(file);
      if (file === 'playlist.m3u8') {
        assert.equal(new URL(url).pathname, '/test/playlist.m3u8');
        return { ok: true, text: async () =>
          '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=400000\n360p/signed-360/chunklist-low.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=800000\n540p/signed-540/chunklist-mid.m3u8' };
      }
      if (file.endsWith('.m3u8')) {
        const rendition = file.includes('low') ? 'low' : 'mid';
        return { ok: true, text: async () => `#EXTM3U\n#EXTINF:120,\n${rendition}-1.ts\n#EXTINF:120,\n${rendition}-2.ts\n#EXT-X-ENDLIST` };
      }
      if (file === 'low-2.ts') return { ok: false, status: 403 };
      const packet = new Uint8Array(188);
      packet.set([0x47, 0x40, 0x01, 0x10, 0, 0, 1, 0xc0, 0, 0, 0, 0, 0, 0xff, 0xf1]);
      return { ok: true, arrayBuffer: async () => packet.buffer };
    },
  };
  runInNewContext(source, context);
  const video = { duration: 240 };
  assert.equal(await context.AniEndingAudio.analyzeAudio(video, new AbortController().signal), null);
  assert.deepEqual(retries, ['playlist.m3u8', 'chunklist-low.m3u8', 'low-1.ts', 'low-2.ts', 'chunklist-mid.m3u8', 'mid-1.ts', 'mid-2.ts']);
  assert.equal(JSON.parse(cache.get('aniSkipResultsV1'))['audio:1234:240'].result, null);
});

test('hide multiline next notices outside video.js without hiding postplay', async t => {
  const dom = new JSDOM('<div id="BH_background"><div class="videoframe"><div id="ani_video"><video></video></div></div></div>', {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=1234', runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.fetch = async () => ({ ok: false });
  w.matchMedia = () => ({matches:false, addEventListener() {}});
  w.eval(readFileSync('src/settings.js', 'utf8'));
  w.eval(readFileSync('src/content.js', 'utf8'));
  const frame = w.document.querySelector('.videoframe');
  frame.insertAdjacentHTML('beforeend', '<div id="notice">即將播放\n<span>EP.8</span> ×</div><div class="ani-postplay">即將播放 EP.8</div>');
  await Promise.resolve();
  assert.deepEqual([...frame.querySelectorAll('.ani-native-next-notice')].map(el => el.id), ['notice']);
});

test('a temporary ending read failure retries while playback remains paused', async t => {
  const dom = new JSDOM('<div id="BH_background"><div id="ani_video"><video></video></div></div>', {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=1234', runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.fetch = async () => ({ ok: false });
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.AbortSignal = AbortSignal;
  w.AbortController = AbortController;
  let retry;
  const setTimeout = w.setTimeout.bind(w);
  w.setTimeout = (fn, wait, ...args) => {
    if (wait === 5000 && !retry) retry = fn;
    return setTimeout(fn, wait, ...args);
  };
  let attempts = 0;
  w.AniEndingAudio = {
    lookupSkipTimes: async () => ({ op: null, ed: null }),
    analyzeAudio: async () => {
      if (++attempts === 1) throw new Error('segment: HTTP 403');
      return { startTime: 1310, endTime: 1400, hasFollowingScene: true };
    },
  };
  w.eval(readFileSync('src/settings.js', 'utf8'));
  w.eval(readFileSync('src/content.js', 'utf8'));
  const video = w.document.querySelector('video');
  Object.defineProperties(video, { duration: { value: 1420 }, readyState: { value: 2 }, paused: { value: true } });
  video.currentTime = 1328;
  video.dispatchEvent(new w.Event('seeked'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(attempts, 1);
  assert.equal(typeof retry, 'function');
  retry();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(attempts, 2);
  assert.equal(w.document.querySelector('.ani-ending-action')?.textContent, '跳過片尾');
});

test('detects 90s tail ED even when a 2-second quiet bridge splits the song', () => {
  const step = 0.125;
  const duration = 1420;
  const samples = [];
  for (let t = 1180; t < duration; t += step) {
    const inEd = t >= 1329 && t < 1419;
    const inBridge = t >= 1360 && t < 1362.2;
    samples.push({
      time: t,
      peak: inEd ? (inBridge ? 0.02 : 0.18) : 0.09,
      stereo: inEd && !inBridge ? 0.22 : 0.02,
    });
  }
  const result = findEnding(samples, duration);
  assert.ok(result, 'tail window catches 90s ED across 2.2s quiet bridge');
  assert.ok(result.startTime >= 1328 && result.startTime <= 1332);
  assert.ok(result.endTime >= 1418.5 && result.endTime <= 1420);
});

test('detects ED from real sn=52896 climax-BGM-to-ED waveform profile', () => {
  const step = 0.125;
  const duration = 1420;
  // Measured 10s buckets from sn=52896 (世界最強的魔女，就此開始 EP.8, ED at 22:09 = 1329s)
  const buckets = [
    [1178, 0.21, 0.08], [1188, 0.17, 0.15], [1198, 0.07, 0.18], [1208, 0.11, 0.12],
    [1218, 0.12, 0.14], [1228, 0.17, 0.18], [1239, 0.12, 0.03], [1249, 0.11, 0.28],
    [1259, 0.16, 0.51], [1269, 0.09, 0.60], [1279, 0.10, 0.35], [1289, 0.14, 0.27],
    [1299, 0.14, 0.40], [1309, 0.18, 0.35], [1319, 0.14, 0.31], [1329, 0.11, 0.52],
    [1339, 0.16, 0.50], [1349, 0.18, 0.20], [1359, 0.17, 0.09], [1369, 0.21, 0.11],
    [1379, 0.20, 0.22], [1389, 0.21, 0.25], [1399, 0.26, 0.35], [1409, 0.08, 0.96],
    [1419, 0.00, 0.00],
  ];
  const samples = [];
  for (let b = 0; b < buckets.length; b++) {
    const [start, p, s] = buckets[b];
    const end = b + 1 < buckets.length ? buckets[b + 1][0] : duration;
    for (let t = start; t < end; t += step) {
      // Simulate realistic mid-verse mono vocal dips around 1359s..1372s
      const dip = t >= 1359 && t < 1362 ? 0.02 : s;
      samples.push({ time: t, peak: p, stereo: dip });
    }
  }
  const result = findEnding(samples, duration);
  assert.ok(result, 'detects sn=52896 ED');
  assert.ok(result.startTime >= 1325 && result.startTime <= 1335, `expected ~1329, got ${result.startTime}`);
  assert.ok(result.endTime >= 1418 && result.endTime <= 1420);
});

test('a fragmented tail ending can beat earlier stereo climax music at different episode lengths', () => {
  for (const duration of [1387, 1523]) {
    const startTime = duration - 96;
    const endTime = duration - 7;
    const samples = Array.from({ length: 240 * 8 }, (_, index) => {
      const time = duration - 240 + index / 8;
      const earlierBgm = time >= startTime - 116 && time < startTime - 37;
      const ending = time >= startTime && time < endTime;
      const vocalDip = ending && (time - startTime) % 23 >= 20.5;
      return {
        time,
        peak: ending ? 0.18 + (index % 5) * 0.006 : earlierBgm ? 0.2 : 0.06,
        stereo: ending && !vocalDip ? 0.24 + (index % 7) * 0.008 : earlierBgm ? 0.16 : 0.015,
      };
    });
    const ending = findEnding(samples, duration);
    assert.ok(ending && Math.abs(ending.startTime - startTime) <= 2, `expected ${startTime}, got ${ending?.startTime}`);
    assert.equal(ending.endTime, endTime);
  }
});

test('audio-detected endings shrink the player and leave post-credits scenes available', async t => {
  const dom = new JSDOM(`<div id="BH_background"><div id="ani_video"><video></video></div></div>
    <div data-ani-plus-skip-segments><input type="checkbox" checked></div>`, {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=99999',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  window.matchMedia = query => ({ matches: query === '(prefers-reduced-motion: reduce)', addEventListener() {} });
  window.fetch = async () => ({ ok: false });
  window.AbortSignal = AbortSignal;
  window.AbortController = AbortController;
  window.Image.prototype.decode = async () => {};
  window.Math.random = () => 0;
  Object.defineProperties(window.Image.prototype, {
    naturalWidth: { value: 160 },
    naturalHeight: { value: 90 },
  });
  window.localStorage.setItem('ani-comment-recommendation-pool-v1', JSON.stringify({
    savedAt: Date.now(),
    entries: [1, 2, 3, 4, 5, 6].map(id => [
      `https://ani.gamer.com.tw/animeRef.php?sn=${id}`,
      { title: `Anime ${id}`, wideCover: `https://example.com/${id}.jpg` },
    ]),
  }));
  let finishLookup;
  let lookup = new Promise(resolve => { finishLookup = resolve; });
  const result = findEnding(sampleTail(time => time >= 148 && time < 234 ? 0.2 : 0), 240);
  assert.ok(result);
  const duration = 1460;
  const offset = duration - 240;
  let interval = { ...result, startTime: result.startTime + offset, endTime: result.endTime + offset };
  let analysisCount = 0;
  window.AniEndingAudio = {
    lookupSkipTimes: () => lookup,
    analyzeAudio: async () => { analysisCount++; return interval; },
  };
  for (const file of ['settings.js', 'content.js']) {
    window.eval(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'));
  }
  const video = document.querySelector('video');
  let playCount = 0;
  video.play = async () => { playCount++; };
  Object.defineProperties(video, {
    duration: { value: duration },
    paused: { value: false },
    readyState: { value: 2 },
  });
  const seek = time => {
    video.currentTime = time;
    video.dispatchEvent(new window.Event('timeupdate'));
  };
  const skip = () => document.querySelector('.ani-ending-action');
  const isShrunk = () => video.closest('#ani_video').classList.contains('ani-postplay-active');
  seek(30);
  assert.equal(analysisCount, 0, 'metadata gets the first chance during normal playback');
  finishLookup({ op: null, ed: null });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(analysisCount, 0, 'a metadata miss does not start media downloads during startup');
  seek(duration - 280);
  assert.equal(analysisCount, 1, 'the fallback starts before the ending');
  await new Promise(resolve => setImmediate(resolve));
  seek(interval.startTime - 0.1);
  assert.equal(isShrunk(), false);
  const setting = document.querySelector('input');
  setting.checked = false;
  seek(interval.startTime);
  assert.equal(isShrunk(), false);
  setting.checked = true;
  seek(interval.startTime);
  assert.equal(isShrunk(), true);
  assert.equal(skip(), null);
  assert.equal(video.currentTime, interval.startTime);
  const shownRecommendations = () => [...document.querySelectorAll('.ani-postplay-recommendations a')]
    .map(link => new URL(link.href).searchParams.get('sn'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(shownRecommendations(), ['2', '3', '4']);
  const continueButton = [...document.querySelectorAll('.ani-postplay-actions button')]
    .find(button => button.textContent === '繼續看片尾');
  continueButton.click();
  assert.equal(isShrunk(), false);
  assert.equal(playCount, 1);
  seek(interval.startTime + 1);
  assert.equal(isShrunk(), false, 'continuing the ending stays in the normal player');

  window.history.replaceState(null, '', '?sn=99998');
  lookup = new Promise(() => {});
  seek(interval.startTime);
  assert.equal(analysisCount, 2, 'seeking into the tail starts audio even while metadata is pending');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(isShrunk(), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(shownRecommendations(), ['5', '6', '1']);

  window.history.replaceState(null, '', '?sn=99997');
  interval = { startTime: duration - 125, endTime: duration - 35, hasFollowingScene: true };
  seek(interval.startTime);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(isShrunk(), false);
  assert.equal(skip()?.textContent, '跳過片尾');
  skip().click();
  assert.equal(video.currentTime, interval.endTime);
  assert.equal(isShrunk(), false);

  window.history.replaceState(null, '', '?sn=99996');
  interval = { startTime: duration - 105, endTime: duration - 19, hasFollowingScene: true };
  seek(interval.startTime);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(isShrunk(), false, 'a short post-credits scene keeps the full player');
  assert.equal(skip()?.textContent, '跳過片尾');
  skip().click();
  assert.equal(video.currentTime, interval.endTime);
  assert.equal(skip(), null);
});


test('CRX saves external intro skip intervals into chrome.storage.local and restores them on reload', async t => {
  const storageMap = new Map();
  const makePage = () => {
    const dom = new JSDOM(
      '<div id="BH_background"><div class="videoframe"><div id="ani_video"><video></video></div></div></div>',
      { url: 'https://ani.gamer.com.tw/animeVideo.php?sn=53048', runScripts: 'outside-only' },
    );
    const w = dom.window;
    w.matchMedia = () => ({ matches: false, addEventListener() {} });
    w.fetch = async () => ({ ok: false });
    w.chrome = {
      storage: {
        local: {
          async get(key) {
            return { [key]: storageMap.get(key) };
          },
          async set(entries) {
            for (const [k, v] of Object.entries(entries)) storageMap.set(k, v);
          },
        },
      },
    };
    const video = w.document.querySelector('video');
    Object.defineProperties(video, {
      duration: { value: 1440 },
      readyState: { value: 2 },
      paused: { value: false },
    });
    w.eval(readFileSync('src/settings.js', 'utf8'));
    w.eval(source);
    return { dom, w, video };
  };

  const first = makePage();
  t.after(() => first.dom.window.close());
  first.w.eval(readFileSync('src/content.js', 'utf8'));
  first.video.currentTime = 42;
  first.video.dispatchEvent(new first.w.Event('loadedmetadata'));
  await new Promise(resolve => setImmediate(resolve));

  const external = first.w.document.createElement('button');
  external.className = 'ani-skip-intro-pill';
  external.textContent = '跳過片頭';
  external.getClientRects = () => [{ width: 90, height: 22 }];
  external.addEventListener('click', () => {
    first.video.currentTime = 132;
    first.video.dispatchEvent(new first.w.Event('seeked'));
  });
  first.video.parentElement.after(external);
  first.video.dispatchEvent(new first.w.Event('timeupdate'));
  external.click();
  await new Promise(resolve => setImmediate(resolve));

  const stored = storageMap.get('aniSkipResultsV1:chapters:53048:1440');
  assert.ok(stored?.result?.op, 'external OP jump should be persisted to chrome.storage.local');
  assert.equal(stored.result.op.endTime, 132);

  // Simulate CRX reload where localStorage was cleared or fresh, restoring from chrome.storage.local.
  const second = makePage();
  t.after(() => second.dom.window.close());
  second.w.localStorage.clear();
  second.w.AniEndingAudio.lookupSkipTimes = () => assert.fail('restored CRX chapter cache should skip lookup');
  second.w.eval(readFileSync('src/content.js', 'utf8'));
  second.video.currentTime = 50;
  second.video.dispatchEvent(new second.w.Event('loadedmetadata'));
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(second.w.document.querySelector('.ani-player-audio-status')?.textContent, '已偵測到片頭片尾資訊快取');
  assert.equal(second.w.document.querySelector('.ani-intro-action')?.textContent, '跳過片頭');
});

test('episode drawer entrance prepares offscreen before animating and exit matches curve', () => {
  const contentSource = readFileSync('src/content.js', 'utf8');
  const cssSource = readFileSync('src/ui-repairs.css', 'utf8');
  assert.match(contentSource, /epDrawer\.classList\.add\('is-preparing'\)/);
  assert.match(contentSource, /epDrawer\.classList\.add\('is-closing'\)/);
  assert.match(contentSource, /duration:\s*reducedMotion\s*\?\s*180\s*:\s*320,\s*easing:\s*'cubic-bezier\(\.25,\.65,\.3,1\)'/);
  assert.match(cssSource, /\.ani-player-episodes-drawer\.is-open\.is-preparing\s+\.ani-ep-drawer-panel\s*\{/);
  assert.match(cssSource, /\.ani-player-episodes-drawer\.is-closing,/);
  assert.match(cssSource, /\.ani-player-episodes-drawer\.is-closing\s+\.ani-ep-drawer-panel\s*\{/);
});

test('CRX saves Plus completion halfway through episode and suppresses re-conversion status on reload', async t => {
  const storageMap = new Map();
  const buildWatchDom = (progressText) => {
    const dom = new JSDOM(
      `<div id="BH_background"><div class="videoframe"><div id="ani_video"><video></video></div></div><div id="plusbox"><div class="progress_box"><div class="progress"><div>${progressText}</div></div></div></div></div>`,
      { url: 'https://ani.gamer.com.tw/animeVideo.php?sn=53048', runScripts: 'outside-only' },
    );
    const w = dom.window;
    w.matchMedia = () => ({ matches: false, addEventListener() {} });
    w.fetch = async () => ({ ok: false });
    w.chrome = {
      storage: {
        local: {
          async get(key) {
            return { [key]: storageMap.get(key) };
          },
          async set(entries) {
            for (const [k, v] of Object.entries(entries)) storageMap.set(k, v);
          },
        },
      },
    };
    const video = w.document.querySelector('video');
    Object.defineProperties(video, {
      duration: { value: 1440 },
      readyState: { value: 2 },
      paused: { value: false },
    });
    w.eval(readFileSync('src/settings.js', 'utf8'));
    w.eval(source);
    return { dom, w, video };
  };

  const first = buildWatchDom('相關段落分析完成');
  t.after(() => first.dom.window.close());
  first.w.eval(readFileSync('src/content.js', 'utf8'));
  first.video.currentTime = 300;
  first.video.dispatchEvent(new first.w.Event('loadedmetadata'));
  await new Promise(resolve => setImmediate(resolve));
  first.video.dispatchEvent(new first.w.Event('timeupdate'));
  await new Promise(resolve => setImmediate(resolve));

  const stored = storageMap.get('aniSkipResultsV1:chapters:53048:1440');
  assert.equal(stored?.result?.plusAnalyzed, true, 'Plus completion should persist even without reaching ending');

  const second = buildWatchDom('轉換中 15%');
  t.after(() => second.dom.window.close());
  second.w.localStorage.clear();
  second.w.AniEndingAudio.lookupSkipTimes = () => assert.fail('saved plusAnalyzed state should prevent duplicate lookup');
  second.w.eval(readFileSync('src/content.js', 'utf8'));
  second.video.currentTime = 310;
  second.video.dispatchEvent(new second.w.Event('loadedmetadata'));
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(second.w.document.querySelector('.ani-player-audio-status')?.textContent, '已偵測到片頭片尾資訊快取');
});
