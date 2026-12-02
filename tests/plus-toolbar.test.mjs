import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

test('Plus playback switches independently control automatic skips and the ending screen', async t => {
  const dom = new JSDOM(`<div id="BH_background"><div class="container-player">
    <section class="player"><div id="ani_video"><video></video></div><div class="subtitle">
      <div class="ani-tabs"><a class="ani-tabs-link" href="#ani-tab-content-1">彈幕列表</a>
        <a class="ani-tabs-link" href="#plusbox">動畫瘋·Plus</a></div>
      <div class="ani-tab-content"><div id="ani-tab-content-1" class="ani-tab-content__item"></div>
        <div id="plusbox" class="ani-tab-content__item plus-settings-section">
          <div class="plus-header">動畫瘋·Plus</div>
          <div class="ani-setting-section"><div class="ani-setting-item"><span>跳過片頭曲</span><input id="detect" type="checkbox" checked></div></div>
          <div class="ani-setting-section"><div class="ani-plus-cap-heading">截圖錄影附加項目</div></div>
        </div>
      </div>
    </div></section><div class="anime-title"><div class="anime_name"><h1>測試作品 [1]</h1></div></div>
  </div></div>`, {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const d = w.document;
  const video = d.querySelector('video');
  const player = d.querySelector('#ani_video');
  let ended = false;
  Object.defineProperties(video, {
    duration: { value: 1440 }, readyState: { value: 2 }, paused: { value: false },
    ended: { get: () => ended },
  });
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.fetch = async () => ({ ok: false });
  w.AbortSignal = AbortSignal;
  w.AbortController = AbortController;
  w.AniEndingAudio = {
    lookupSkipTimes: async () => ({
      op: { startTime: 10, endTime: 95 },
      ed: { startTime: 1330, endTime: 1415, hasFollowingScene: true },
    }),
    analyzeAudio: async () => null,
  };
  for (const file of ['settings.js', 'content.js']) w.eval(fs.readFileSync('src/' + file, 'utf8'));
  const playback = d.querySelector('.ani-plus-playback-options');
  assert.equal(playback.previousElementSibling.querySelector('.ani-plus-cap-heading').textContent, '截圖錄影附加項目');
  const detect = d.getElementById('detect');
  assert.equal(detect.getAttribute('aria-label'), '開啟偵測跳過片頭／片尾');
  assert.equal(playback.querySelector('input'), detect, 'the original detector is the first switch in the playback group');
  assert.equal(playback.querySelectorAll('input[type="checkbox"]').length, 4);
  const intro = playback.querySelector('[data-setting="autoSkipIntro"]');
  const ending = playback.querySelector('[data-setting="autoSkipEnding"]');
  const screen = playback.querySelector('[data-setting="showEndingScreen"]');
  assert.deepEqual([intro.checked, ending.checked, screen.checked], [false, false, true]);
  assert.match(ending.previousElementSibling.title, /部分片尾.*彩蛋.*手動/);

  const playAt = time => {
    video.currentTime = time;
    video.dispatchEvent(new w.Event('timeupdate'));
  };
  playAt(12);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(video.currentTime, 12);
  intro.click();
  assert.equal(video.currentTime, 95);
  playAt(1331);
  assert.equal(video.currentTime, 1331);
  assert.ok(player.querySelector('.ani-ending-action'));
  ending.click();
  assert.equal(video.currentTime, 1415, 'automatic skipping lands before the post-credits scene');
  assert.equal(player.querySelector('.ani-ending-action'), null);
  detect.click();
  playAt(12);
  assert.equal(video.currentTime, 12, 'the detector master gates the automatic switches');

  screen.click();
  ended = true;
  video.dispatchEvent(new w.Event('ended'));
  assert.equal(player.querySelector('.ani-postplay'), null);
  assert.ok(player.classList.contains('ani-ending-screen-disabled'));
  await new Promise(resolve => w.setTimeout(resolve, 380));
  const saved = JSON.parse(w.localStorage.getItem('aniAmbientSettingsV1'));
  assert.deepEqual([saved.autoSkipIntro, saved.autoSkipEnding, saved.showEndingScreen], [true, true, false]);
});

test('the keyboard shortcut moves to the top toolbar row with or without Plus', async t => {
  const dom = new JSDOM(`<div id="BH_background"><div class="image_tool"></div>
    <div id="ani_video"><div class="top-tool-bar"><div class="tools"><button class="shortcut-button"></button></div></div></div>
    <div class="anime-title"><div class="anime_name"><h1>測試作品 [1]</h1><button>收藏</button></div></div>
  </div>`, {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const d = w.document;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  const shortcut = d.querySelector('.shortcut-button');
  const player = d.getElementById('ani_video');
  for (const file of ['settings.js', 'content.js']) w.eval(fs.readFileSync('src/' + file, 'utf8'));
  assert.equal(d.querySelector('.anime_name h1').textContent, '測試作品 EP.1');
  assert.equal(d.querySelector('.anime_name h1').hasAttribute('data-ani-display-title'), false);
  assert.equal(shortcut.parentElement, player);
  assert(shortcut.classList.contains('ani-shortcut-in-player'));
  assert.equal(d.querySelector('.anime_name .shortcut-button'), null);
  assert.equal(shortcut.getAttribute('aria-label'), '鍵盤快捷鍵');

  const drawer = d.createElement('section');
  drawer.className = 'ani-player-settings-drawer';
  drawer.innerHTML = '<div class="ani-drawer-toggles"><button class="ani-player-settings-toggle"></button></div><div class="ani-player-settings-body"><div class="ani-settings-anim-inner"></div></div>';
  const drawerToggles = drawer.querySelector('.ani-drawer-toggles');
  d.getElementById('BH_background').append(drawer);
  await new Promise(resolve => w.setTimeout(resolve, 230));
  assert.equal(shortcut.parentElement, drawerToggles);
  assert(shortcut.classList.contains('ani-shortcut-in-toolbar'));
  assert(!shortcut.classList.contains('ani-shortcut-in-player'));

  const toolbar = d.createElement('div');
  toolbar.className = 'plus_imagetool_box';
  d.querySelector('.image_tool').append(toolbar);
  await new Promise(resolve => w.setTimeout(resolve, 230));
  assert.equal(shortcut.parentElement, toolbar);
  assert(shortcut.classList.contains('ani-shortcut-in-toolbar'));
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  shortcut.click();
  assert(d.querySelector('#ani-shortcut-modal').open);
  assert.equal(shortcut.querySelectorAll('.ani-shortcut-btn-glyph').length, 1);

  player.classList.add('vjs-fullwindow');
  await new Promise(resolve => w.setTimeout(resolve, 40));
  assert.equal(d.body.classList.contains('ani-is-fullwindow'), true);
  assert.equal(d.body.classList.contains('ani-is-fullscreen'), false);

  const contentCss = fs.readFileSync('src/content.css', 'utf8');
  const repairsCss = fs.readFileSync('src/ui-repairs.css', 'utf8');
  assert.doesNotMatch(contentCss, /\.vjs-fullwindow[^{]*\{[^}]*position:\s*fixed/i);
  assert.match(repairsCss, /:not\(\.ani-is-fullscreen,\s*\.ani-is-fullwindow\)\s+#BH_background\s+section\.player:has\(>\s*\.videoframe\):has\(>\s*\.subtitle\)/);
  assert.match(repairsCss, /ani-is-fullwindow:not\(\.ani-is-fullscreen\)[^{]*section\.player\s*>\s*\.subtitle\s*\{[^}]*position:\s*relative\s*!important;/);
  assert.match(repairsCss, /ani-is-fullwindow:not\(\.ani-is-fullscreen\)[^{]*\.videoframe\s+:is\(\.video,\s*#video-container\)\s*\{[^}]*position:\s*relative\s*!important;/);
});

test('late Plus toolbar buttons get tooltips and stay mounted across player updates', async t => {
  const dom = new JSDOM('<div id="BH_background"><div class="image_tool"></div></div>', {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  for (const file of ['settings.js', 'content.js']) {
    w.eval(fs.readFileSync('src/' + file, 'utf8'));
  }
  const host = w.document.querySelector('.image_tool');
  host.innerHTML = `<div class="plus_imagetool_box">
    <div id="fusion" class="plus_button_box"><button class="plus_button">圖像融合</button></div>
    <div id="reconstruct" class="plus_button_box"><button class="plus_button">映像重構</button></div>
    <div class="plus_button_box"><button class="plus_button">截圖</button></div>
  </div>`;
  await new Promise(resolve => w.setTimeout(resolve, 0));
  const toolbar = host.querySelector('.plus_imagetool_box');
  const fusion = toolbar.querySelector('#fusion');
  const reconstruct = toolbar.querySelector('#reconstruct');
  const originalButton = fusion.querySelector('button');
  let clicked = 0;
  originalButton.onclick = () => clicked++;

  const mutations = [];
  const observer = new w.MutationObserver(records => mutations.push(...records));
  observer.observe(toolbar, { childList: true });
  host.append(w.document.createElement('span'));
  await new Promise(resolve => w.setTimeout(resolve, 0));
  assert(!mutations.some(record => [...record.removedNodes].some(node => node === fusion || node === reconstruct)),
    'player updates must not remove and reinsert the two Plus controls');
  assert.match(fusion.dataset.aniPlusTip, /^圖像融合：/);
  assert.match(reconstruct.dataset.aniPlusTip, /^映像重構：/);
  assert.equal(fusion.querySelector('button'), originalButton);
  originalButton.click();
  assert.equal(clicked, 1);
});

test('player settings toggle and drawer avoid backdrop-filter resize stalls and horizontal padding thrash', () => {
  const repairsCss = fs.readFileSync('src/ui-repairs.css', 'utf8');
  const contentJs = fs.readFileSync('src/content.js', 'utf8');

  assert.match(
    repairsCss,
    /:is\(\.plus_imagetool_box,\s*\.ani-drawer-toggles\)\s+\.ani-player-settings-toggle\s*\{[^}]*display:\s*inline-grid\s*!important;[^}]*grid-template-columns:\s*20px\s+0fr\s+0px\s*!important;[^}]*backdrop-filter:\s*none\s*!important;/,
  );
  assert.match(
    repairsCss,
    /\.plus_imagetool_box\s+:is\(\.ani-tools-toggle-btn,\s*\.shortcut-button,\s*\.plus_button_box,\s*\.ani-player-settings-toggle\)\s*\{[^}]*backdrop-filter:\s*none\s*!important;/,
  );
  assert.match(
    repairsCss,
    /#BH_background\s+\.ani-player-settings-body\s*\{[^}]*padding:\s*0\s*!important;[^}]*contain:\s*layout style\s*!important;/,
  );
  assert.match(
    contentJs,
    /if \(panelEl\.dataset\.aniDecorated === '1' && panelEl\.dataset\.aniNeedsDecorate !== '1'\) return;/,
  );
});

test('capture preview card restores 4 circular icon buttons and enlarges thumbnail even without episode-number caption text', async t => {
  const dom = new JSDOM(`<div id="BH_background">
    <div id="ani_video"><video></video></div>
    <ul id="sub_list"><li class="sub-list-li"><button type="button" class="edit">複製</button></li></ul>
    <div class="anime-title"><div class="anime_name"><h1>世界最強的魔女，就此開始 [8]</h1></div></div>
    <div class="image_tool">
      <div class="plus_imagetool_box"></div>
      <div class="cap-item">
        <img src="data:image/png;base64,iVBORw0KGgo=" alt="capture" />
        <div class="cap-actions">
          <button type="button" title="播放"><i class="material-icons">play_arrow</i></button>
          <button type="button" title="儲存"><i class="material-icons">save</i></button>
          <button type="button" title="複製"><i class="material-icons">content_copy</i></button>
          <button type="button" title="刪除"><i class="material-icons">delete</i></button>
        </div>
        <div class="cap-caption">12/02 21:00世界最強的魔女，就此開始</div>
      </div>
    </div>
  </div>`, {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  for (const file of ['settings.js', 'content.js']) {
    w.eval(fs.readFileSync('src/' + file, 'utf8'));
  }
  await new Promise(resolve => w.setTimeout(resolve, 60));

  const card = w.document.querySelector('.image_tool .cap-item');
  const actions = w.document.querySelector('.image_tool .cap-actions');
  const btns = [...actions.querySelectorAll('.ani-plus-capture-btn')];
  assert(card.classList.contains('ani-plus-capture-card'));
  assert(actions.classList.contains('ani-plus-capture-actions'));
  assert.equal(btns.length, 4);
  assert.equal(btns.filter(b => b.querySelector('.ani-capture-glyph')).length, 4);
  assert(btns[3].classList.contains('is-delete'));
  assert.equal(btns[2].querySelector('path').getAttribute('d'),
    w.document.querySelector('.ani-danmu-action-icon path').getAttribute('d'));
  assert(btns.every(btn => btn.querySelector('svg').getAttribute('fill') === 'currentColor'));

  const repairsCss = fs.readFileSync('src/ui-repairs.css', 'utf8');
  assert.match(
    repairsCss,
    /#BH_background\s+\.image_tool\s+\.ani-plus-capture-card[^}]*width:\s*clamp\(340px,\s*30vw,\s*480px\)\s*!important;/,
  );
});

test('theater mode hides left nav rail, renders full-bleed 100dvh player, and pushes 3-tab subtitle panel below on the right', () => {
  const contentCss = fs.readFileSync('src/content.css', 'utf8');
  const repairsCss = fs.readFileSync('src/ui-repairs.css', 'utf8');
  const contentJs = fs.readFileSync('src/content.js', 'utf8');
  assert.match(
    contentCss,
    /body\.ani-layout-nav\.ani-is-fullwindow\s+#BH_background[\s\S]*?padding-left:\s*0\s*!important;/,
  );
  assert.match(
    contentCss,
    /body\.ani-layout-nav\.ani-is-fullwindow\s+:is\(\.top_sky,\s*\.mainmenu,\s*\.mainmenu > \.container-player > ul\)\s*\{[^}]*display:\s*none\s*!important;/,
  );
  assert.match(
    repairsCss,
    /ani-is-fullwindow:not\(\.ani-is-fullscreen\)\s+:is\(\.top_sky,\s*\.mainmenu,\s*\.mainmenu > \.container-player > ul\)\s*\{\s*display:none !important;\s*\}/,
  );
  assert.match(
    repairsCss,
    /ani-is-fullwindow:not\(\.ani-is-fullscreen\)\s+#BH_background > \.container-player:has\(> section\.player\)\s*\{\s*display:grid !important;[^}]*grid-template-columns:0 minmax\(0,1fr\) var\(--ani-watch-sidebar-width\) 0 !important;/,
  );
  assert.match(
    contentJs,
    /theaterToggled[\s\S]*?!matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches[\s\S]*?animation\.id = 'ani-theater-motion'/,
  );
  assert.match(
    repairsCss,
    /ani-is-fullwindow:not\(\.ani-is-fullscreen\)\s+#BH_background > \.container-player:has\(> section\.player\) > section\.player > \.subtitle\s*\{\s*grid-column:3 !important;\s*grid-row:2 \/ auto !important;[^}]*position:absolute !important;/,
  );
  assert.match(
    repairsCss,
    /ani-is-fullwindow:not\(\.ani-is-fullscreen\)\s+#BH_background > \.container-player:has\(> section\.player\) > :not\(section\.player\)\s*\{\s*grid-column:2 !important;/,
  );
});
