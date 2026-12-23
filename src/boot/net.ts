/** Everything about files that can go wrong on the way here. */
import { isMobile } from '../render/quality.ts';
import type { QualityTier } from '../types.ts';
import { patience, stubborn } from './stubborn.ts';

/**
 * What index.html has asked for ahead of time is only picked up by a request that looks the same. With crossorigin on the link, Safari puts an Origin header on it that a fetch of our own files
 * does not have, and loads everything twice. So: no such attribute there, and here a fetch as a link without it would do it. Our own files stay readable either way.
 */
const SAME: RequestInit = { mode: 'no-cors', credentials: 'include' };
/** One dropped connection must not ground the flight: every file of our own (models, physics, planet maps) is asked for until it is there, whichever module wanted it. Requests to anybody else are left alone. */
export function secondChance(): void {
  const ask = window.fetch.bind(window);
  window.fetch = (what, how) => {
    const url = new URL(what instanceof Request ? what.url : what, document.baseURI), ours = url.origin === location.origin && (how?.method ?? 'GET') === 'GET' && !(what instanceof Request);
    return ours ? stubborn(url.href, { ...SAME, ...how }, ask) : ask(what, how);
  };
}

/** Files of code by the module they begin with (vite.config.ts writes them into index.html). */
const CODE = (globalThis as unknown as { __code?: Record<string, string[]> }).__code ?? {};
/**
 * Code that comes later. A browser remembers a module that did not arrive and never asks for it again, so the files are fetched by hand first, as often as it takes; then they are in the cache
 * and import() cannot miss. name: path of the module's source below src/.
 */
export async function sure<T>(name: string, get: () => Promise<T>): Promise<T> {
  await Promise.all((CODE[name] ?? []).map(async (f) => { const r = await fetch(f); await r.arrayBuffer(); })).catch(() => {}); return get().catch(() => patience(1).then(get));
}

/** Ask for a file before anybody needs it. The later request for the same URL finds it already here. */
export function preload(url: string, as: 'image' | 'fetch', priority: 'high' | 'low' | 'auto' = 'auto'): void {
  const l = document.createElement('link'); l.rel = 'preload'; l.as = as; if (new URL(url, location.href).origin !== location.origin) l.crossOrigin = 'anonymous'; l.fetchPriority = priority; l.href = url; document.head.append(l);
}

/** Fire and smoke, in the size this tier uses. Same rule as preload() in src/render/fx/index.ts. */
export const atlasUrls = (tier: QualityTier): string[] => ['a', 'b', 'm', 'o', 'e'].map((k) => `${import.meta.env.BASE_URL}assets/fx/${k}${tier === 'low' || isMobile() ? '-s' : ''}.webp`);
