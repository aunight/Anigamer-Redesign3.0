import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

test('related anime, square merchandise and news share a row with native links and images', async t => {
  const storeLink = id => 'https://buy.gamer.com.tw/atmItem.php?sn=' + id;
  const ids = ['38008', '36915', '43204', '40502', '42254'];
  const card = (id, title) => `<li class="product-card"><a href="${storeLink(id)}">
    <img class="products-card-img" data-src="https://example.com/${id}-square.jpg" srcset="https://example.com/${id}-square.jpg 1x">
    <div class="products-name"><p>${title}</p></div>
    <div class="products-price-area"><p class="products-price">NT$530</p><div class="btn-buy-now">立即購買</div></div>
  </a></li>`;
  const dom = new JSDOM(`<div id="BH_background"><div class="container-player">
    <section class="player"></section><div class="anime-title"></div>
    <div class="old_list"><ul class="theme-list-block">
      <li class="theme-list-main"><a href="/animeVideo.php?sn=124">第一部</a></li>
      <li class="theme-list-main"><a href="/animeVideo.php?sn=125">第二部</a></li>
      <li class="theme-list-main" hidden><a href="/animeVideo.php?sn=126">隱藏項目</a></li>
    </ul></div>
    <div class="store"><h2>相關商品</h2><div class="store_wrapper"><ul>
      ${card(ids[0], '《BLEACH 魂魄覺醒》中文一般版')}
      ${card(ids[1], '《佐佐木與文鳥小嗶》文鳥小嗶造型枕 A 款')}
      ${card(ids[2], '《藥師少女的獨語 ～真假皇弟～》中文一般版')}
      ${card(ids[3], '另一款遊戲')}
      ${card(ids[4], '《The Duskbloods》中文一般版')}
      <li class="more"><a href="//buy.gamer.com.tw/search.php?dc_c1=24714&amp;dc_c2=1" target="_blank">更多商品</a></li>
    </ul></div></div>
    <section class="animate-theme-list"><div class="theme-extend-block"><a class="extend-card" href="https://gnn.gamer.com.tw/detail.php?sn=1">相關文章</a></div></section>
  </div></div>`, {
    url: 'https://ani.gamer.com.tw/animeVideo.php?sn=123',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.fetch = async () => ({ ok: false });
  for (const file of ['settings.js', 'content.js']) {
    w.eval(fs.readFileSync(new URL('../src/' + file, import.meta.url), 'utf8'));
  }
  await new Promise(resolve => setImmediate(resolve));
  const cards = [...w.document.querySelectorAll('.ani-merch-card')];
  const row = w.document.querySelector('.ani-watch-related-row');
  assert.equal(row.style.getPropertyValue('--ani-related-anime-count'), '2');
  assert.equal(row.style.getPropertyValue('--ani-related-merch-count'), '5');
  const grid = row.querySelector('.ani-watch-related-grid');
  assert.deepEqual([...grid.children].map(col => col.className), [
    'ani-watch-col ani-watch-col-related',
    'ani-watch-col ani-watch-col-merch',
    'ani-watch-col ani-watch-col-news',
  ]);
  assert.equal(grid.querySelector('.ani-watch-col-news .extend-card').href, 'https://gnn.gamer.com.tw/detail.php?sn=1');
  const merchHeader = grid.querySelector('.ani-watch-col-merch .ani-merch-fold-header');
  const merchToggle = merchHeader.querySelector('button[data-ani-region="merch"]');
  const moreLink = merchHeader.querySelector(':scope > a.ani-merch-more-link');
  const merchRegion = w.document.getElementById(merchToggle.getAttribute('aria-controls'));
  assert.equal(moreLink.href, 'https://buy.gamer.com.tw/search.php?dc_c1=24714&dc_c2=1');
  assert.equal(moreLink.target, '_blank');
  assert.equal(merchRegion.querySelector('.store_wrapper li.more'), null);
  merchToggle.click();
  assert.equal(merchRegion.hidden, true);
  assert.equal(merchHeader.contains(moreLink), true);
  merchToggle.click();
  assert.equal(merchRegion.hidden, false);
  for (const [index, card] of cards.entries()) {
    const image = card.querySelector('.ani-merch-image img');
    assert.equal(image.dataset.src, 'https://example.com/' + ids[index] + '-square.jpg');
    assert.equal(image.getAttribute('srcset'), 'https://example.com/' + ids[index] + '-square.jpg 1x');
    assert.equal(card.querySelector('a').href, storeLink(ids[index]));
    assert.equal(card.querySelector('.ani-merch-copy .ani-merch-buy-btn').getAttribute('aria-label'), '立即購買');
  }
});
