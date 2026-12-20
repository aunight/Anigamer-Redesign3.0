// Shared test boot: one JSDOM setup + src eval in manifest load order.
// Default scripts mirror manifest content_scripts (fetch-gate first, then
// settings/content); pass `scripts` for page-specific subsets. `setup(w)`
// runs before eval so tests can install fetch/chrome/observer mocks.
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

export const readSrc = name => fs.readFileSync(`src/${name}`, 'utf8');

export function makeDom(html, url = 'https://ani.gamer.com.tw/', opts = {}) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true, ...opts });
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {} });
  return dom;
}

export function evalSrc(w, files) {
  for (const file of files) w.eval(readSrc(file));
}

export function boot(html, { url, scripts = ['fetch-gate.js', 'settings.js', 'content.js'], setup } = {}) {
  const dom = makeDom(html, url);
  setup?.(dom.window);
  evalSrc(dom.window, scripts);
  return dom;
}

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Poll until fn() returns truthy (returning that value); throws after timeout.
// Use instead of a fixed sleep before asserting async DOM state. Yields once
// before the first check so pending microtask handlers settle first; the
// condition must still cover every downstream assert that needs async work.
export async function waitFor(fn, { timeout = 2000, interval = 5 } = {}) {
  const deadline = Date.now() + timeout;
  await sleep(0);
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() >= deadline) throw new Error(`waitFor timed out after ${timeout}ms`);
    await sleep(interval);
  }
}
