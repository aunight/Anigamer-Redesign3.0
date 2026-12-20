import test from 'node:test';
import assert from 'node:assert/strict';
import { evalSrc, makeDom } from './helpers.mjs';
test('extension enrichment deduplicates, serializes and stops queued requests after 429',async()=>{
 const dom=makeDom('', 'https://ani.gamer.com.tw/'),w=dom.window;
 let calls=0,active=0,max=0;
 w.fetch=async(input,init)=>{if(input==='/limited')assert.equal(init.signal.aborted,false);calls++;active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,5));active--;return {status:calls===2?429:200};};
 evalSrc(w, ['fetch-gate.js']);
 const first=w.AniAmbientFetch('/a'),duplicate=w.AniAmbientFetch('/a');await Promise.all([first,duplicate]);assert.equal(calls,1);
 const results=await Promise.allSettled([w.AniAmbientFetch('/limited',{timeoutMs:100}),w.AniAmbientFetch('/queued')]);assert.equal(results[0].value.status,429);assert.equal(results[1].status,'rejected');assert.equal(calls,2);assert.equal(max,1);assert(Number(w.sessionStorage.getItem('aniRequestCooldown'))>Date.now());w.close();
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
