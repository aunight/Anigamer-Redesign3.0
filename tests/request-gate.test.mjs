import test from 'node:test';
import assert from 'node:assert/strict';
import { evalSrc, makeDom } from './helpers.mjs';
test('extension enrichment deduplicates, caps concurrency and stops queued requests after 429',async()=>{
 const dom=makeDom('', 'https://ani.gamer.com.tw/'),w=dom.window;
 let calls=0,active=0,max=0;
 w.fetch=async(input,init)=>{if(input==='/limited')assert.equal(init.signal.aborted,false);calls++;active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,5));active--;return {status:calls===2?429:200};};
 evalSrc(w, ['fetch-gate.js']);
 const first=w.AniAmbientFetch('/a'),duplicate=w.AniAmbientFetch('/a');await Promise.all([first,duplicate]);assert.equal(calls,1);
 const results=await Promise.allSettled([w.AniAmbientFetch('/limited',{timeoutMs:100}),w.AniAmbientFetch('/queued')]);assert.equal(results[0].value.status,429);assert.equal(results[1].status,'rejected');assert.equal(calls,2);assert(max<=4);assert(Number(w.sessionStorage.getItem('aniRequestCooldown'))>Date.now());w.close();
});
test('distinct requests run in parallel up to the in-flight cap',async()=>{
 const dom=makeDom('', 'https://ani.gamer.com.tw/'),w=dom.window;
 let active=0,max=0;
 w.fetch=async()=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,400));active--;return {status:200,ok:true,clone(){return this;}};};
 evalSrc(w, ['fetch-gate.js']);
 await Promise.all([0,1,2,3,4,5].map(i=>w.AniAmbientFetch('/p'+i)));
 assert(max>1&&max<=4,`max in flight ${max}`);w.close();
});
test('settled responses are evicted so bodies are not retained',async()=>{
 const dom=makeDom('', 'https://ani.gamer.com.tw/'),w=dom.window;
 let calls=0;
 w.fetch=async()=>({status:200,ok:true,clone(){return this;},n:++calls});
 evalSrc(w, ['fetch-gate.js']);
 assert.equal((await w.AniAmbientFetch('/ok')).n,1);
 assert.equal((await w.AniAmbientFetch('/ok')).n,2);
 assert.equal(calls,2);w.close();
});
test('failed responses are evicted so the same URL can retry',async()=>{
 const dom=makeDom('', 'https://ani.gamer.com.tw/'),w=dom.window;
 let calls=0;
 w.fetch=async()=>({status:++calls===1?500:200,ok:calls>1,clone(){return this;}});
 evalSrc(w, ['fetch-gate.js']);
 assert.equal((await w.AniAmbientFetch('/flaky')).status,500);
 assert.equal((await w.AniAmbientFetch('/flaky')).status,200);
 assert.equal(calls,2);w.close();
});
test('full-page HTML fetches cap at 2 in flight while API JSON uses the full cap',async()=>{
 const dom=makeDom('', 'https://ani.gamer.com.tw/'),w=dom.window;
 let heavyActive=0,heavyMax=0,apiActive=0,apiMax=0;
 w.fetch=async(input)=>{const heavy=!String(input).includes('api.gamer.com.tw');
  if(heavy){heavyActive++;heavyMax=Math.max(heavyMax,heavyActive);}else{apiActive++;apiMax=Math.max(apiMax,apiActive);}
  await new Promise(r=>setTimeout(r,400));
  if(heavy)heavyActive--;else apiActive--;
  return {status:200,ok:true,clone(){return this;}};};
 evalSrc(w, ['fetch-gate.js']);
 await Promise.all([
  ...[0,1,2,3].map(i=>w.AniAmbientFetch('animeVideo.php?sn='+i)),
  ...[0,1].map(i=>w.AniAmbientFetch('https://api.gamer.com.tw/anime/v1/video.php?videoSn='+i)),
 ]);
 assert.equal(heavyMax,2,`heavy max in flight ${heavyMax}`);
 assert.ok(apiMax>=1,`api max in flight ${apiMax}`);w.close();
});
