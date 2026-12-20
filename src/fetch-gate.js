(() => {
  'use strict';

  // Only extension-owned enrichment requests use this gate; native requests are untouched.
  // Loaded before hero-banner.js and content.js (manifest document_start entry,
  // build core order) so both share this single implementation.
  // Up to 4 requests in flight, starts spaced at least 150ms apart (a caller
  // can ask for wider spacing via getInterval). The old fully-serial 400ms
  // queue made hero metadata + per-card scores take seconds to settle.
  globalThis.AniAmbientFetch ||= (() => {
    const pending = new Map(), waiters = [];
    let startTail = Promise.resolve(), last = 0, blockedUntil = 0, active = 0;
    try { blockedUntil = Number(sessionStorage.getItem('aniRequestCooldown') || 0); } catch {}
    return (input, init, getInterval) => {
      const key = String(input);
      if (pending.has(key)) return pending.get(key).then(r => r.clone ? r.clone() : r);
      const task = (async () => {
        // Serialize only the start decision (slot + spacing), not the fetch.
        let releaseStart;
        const myTurn = new Promise(resolve => { releaseStart = resolve; });
        const prev = startTail;
        startTail = myTurn;
        await prev.catch(() => {});
        while (active >= 4) await new Promise(resolve => waiters.push(resolve));
        let delay;
        while ((delay = Math.max(150, getInterval?.() || 0) - (Date.now() - last)) > 0) {
          await new Promise(resolve => setTimeout(resolve, Math.min(delay, 100)));
        }
        last = Date.now();
        active++;
        releaseStart();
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
          waiters.shift()?.();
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
