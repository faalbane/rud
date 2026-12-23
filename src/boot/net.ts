/** Everything about files that can go wrong on the way here. */
import { isMobile } from '../render/quality.ts';
import type { QualityTier } from '../types.ts';

/**
 * One dropped connection must not ground the flight: every file of our own (models, physics, planet maps) that does not arrive
 * is asked for once more, whichever module wanted it. Requests to anybody else are left alone.
 */
export function secondChance(): void {
  const ask = window.fetch.bind(window);
  window.fetch = async (what, how) => {
    const url = new URL(what instanceof Request ? what.url : what, document.baseURI), ours = url.origin === location.origin && (how?.method ?? 'GET') === 'GET' && !(what instanceof Request);
    if (!ours) return ask(what, how);
    try { const r = await ask(what, how); if (r.ok || r.status < 408) return r; } catch (e) { if (how?.signal?.aborted) throw e; }
    await new Promise((ok) => setTimeout(ok, 700)); return ask(what, { ...how, cache: 'reload' });
  };
}

/** Ask for a file before anybody needs it. The later request for the same URL finds it already here. */
export function preload(url: string, as: 'image' | 'fetch', priority: 'high' | 'low' | 'auto' = 'auto'): void {
  const l = document.createElement('link'); l.rel = 'preload'; l.as = as; l.crossOrigin = 'anonymous'; l.fetchPriority = priority; l.href = url; document.head.append(l);
}

/** Fire and smoke, in the size this tier uses. Same rule as preload() in src/render/fx/index.ts. */
export const atlasUrls = (tier: QualityTier): string[] => ['a', 'b', 'm', 'o', 'e'].map((k) => `${import.meta.env.BASE_URL}assets/fx/${k}${tier === 'low' || isMobile() ? '-s' : ''}.webp`);
