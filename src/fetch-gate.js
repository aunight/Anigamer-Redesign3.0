(() => {
  'use strict';

  // Only extension-owned enrichment requests use this gate; native requests are untouched.
  // Loaded before hero-banner.js and content.js (manifest document_start entry,
  // build core order) so both share this single implementation.
  // Up to 4 requests in flight, starts spaced at least 150ms apart (a caller
  // can ask for wider spacing via getInterval). Full-page HTML fetches
  // (episode pages for scores/metadata) are capped at 2 in flight: four
  // page bodies plus DOMParser trees at once was a visible memory peak on
  // the watch page, while small API JSON stays at the full cap.
  globalThis.AniAmbientFetch ||= (() => {
    const pending = new Map(), waiters = new Set();
    let last = 0, blockedUntil = 0, active = 0, heavyActive = 0;
    try { blockedUntil = Number(sessionStorage.getItem('aniRequestCooldown') || 0); } catch {}
    const isHeavy = (key) => !key.includes('api.gamer.com.tw');
    const wake = () => {
      for (const resolve of [...waiters]) resolve();
      waiters.clear();
    };
    return (input, init, getInterval) => {
      const key = String(input);
      if (pending.has(key)) return pending.get(key).then(r => r.clone ? r.clone() : r);
      const heavy = isHeavy(key);
      const task = (async () => {
        // Claim a slot atomically (no await between check and claim) so a
        // queued heavy request never blocks light API requests behind it.
        for (;;) {
          const spacingWait = Math.max(150, getInterval?.() || 0) - (Date.now() - last);
          if (active < 4 && (!heavy || heavyActive < 2) && spacingWait <= 0) {
            last = Date.now();
            active++;
            if (heavy) heavyActive++;
            break;
          }
          await new Promise(resolve => {
            waiters.add(resolve);
            setTimeout(resolve, Math.min(Math.max(spacingWait, 10), 100));
          });
        }
        try {
          if (blockedUntil > Date.now()) throw new Error('Extension requests paused after rate limit');
          const { timeoutMs, ...requestInit } = init || {};
          if (timeoutMs) requestInit.signal = AbortSignal.timeout(timeoutMs);
          const response = await globalThis.fetch(input, requestInit);
          if (response.status === 429 || response.status === 503) {
            blockedUntil = Date.now() + 10 * 60 * 1000;
            try { sessionStorage.setItem('aniRequestCooldown', String(blockedUntil)); } catch {}
          }
          return response;
        } finally {
          active--;
          if (heavy) heavyActive--;
          wake();
        }
      })();
      pending.set(key, task);
      // Dedup is in-flight only: retaining settled responses kept every
      // fetched page body (scores, hero metadata) alive for the page's life.
      // Callers keep their own caches where reuse matters.
      const forget = () => { if (pending.get(key) === task) pending.delete(key); };
      task.then(forget, forget);
      return task.then(r => r.clone ? r.clone() : r);
    };
  })();
})();
