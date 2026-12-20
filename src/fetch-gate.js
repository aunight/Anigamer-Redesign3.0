(() => {
  'use strict';

  // Only extension-owned enrichment requests use this gate; native requests are untouched.
  // Loaded before hero-banner.js and content.js (manifest document_start entry,
  // build core order) so both share this single implementation.
  globalThis.AniAmbientFetch ||= (() => {
    const pending = new Map(); let tail = Promise.resolve(), last = 0, blockedUntil = 0;
    try { blockedUntil = Number(sessionStorage.getItem('aniRequestCooldown') || 0); } catch {}
    return (input, init, getInterval) => {
      const key = String(input);
      if (pending.has(key)) return pending.get(key).then(r => r.clone ? r.clone() : r);
      const task = tail.catch(() => {}).then(async () => {
        if (blockedUntil > Date.now()) throw new Error('Extension requests paused after rate limit');
        let delay;
        while ((delay = Math.max(400, getInterval?.() || 0) - (Date.now() - last)) > 0) {
          await new Promise(resolve => setTimeout(resolve, Math.min(delay, 100)));
        }
        last = Date.now();
        const { timeoutMs, ...requestInit } = init || {};
        if (timeoutMs) requestInit.signal = AbortSignal.timeout(timeoutMs);
        const response = await globalThis.fetch(input, requestInit);
        if (response.status === 429 || response.status === 503) {
          blockedUntil = Date.now() + 10 * 60 * 1000;
          try { sessionStorage.setItem('aniRequestCooldown', String(blockedUntil)); } catch {}
        }
        return response;
      });
      pending.set(key, task); tail = task.then(() => {}, () => {});
      task.then(response => {
        if (!response.ok) pending.delete(key);
      }, () => pending.delete(key));
      return task.then(r => r.clone ? r.clone() : r);
    };
  })();
})();
