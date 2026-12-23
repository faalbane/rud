/** Self-hosted latin subsets. Registered from JS (not CSS) so canvas text can never be drawn before the faces exist. */
import barlow300 from '@fontsource/barlow/files/barlow-latin-300-normal.woff2?url';
import barlow500 from '@fontsource/barlow/files/barlow-latin-500-normal.woff2?url';
import cond600 from '@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2?url';
import cond700i from '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-italic.woff2?url';
import cond900i from '@fontsource/barlow-condensed/files/barlow-condensed-latin-900-italic.woff2?url';
import plex400 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url';
import plex600 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2?url';

export const SANS = '"Barlow", "Helvetica Neue", Arial, sans-serif';
export const COND = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif';
export const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace';
/** For canvases that are painted once and then only copied: a context that never sees the graphics card. Every new kind of drawing there (gradient,
 *  outline, soft shadow, blend) builds a pipeline first, 0.2 to 0.6 s on a Mac, on the thread that also shows the picture. */
export const PAINT: CanvasRenderingContext2DSettings = { willReadFrequently: true };

export type Face = readonly [family: string, url: string, weight: string, style: string];
const FACES: readonly Face[] = [
  ['Barlow', barlow300, '300', 'normal'], ['Barlow', barlow500, '500', 'normal'],
  ['Barlow Condensed', cond600, '600', 'normal'], ['Barlow Condensed', cond700i, '700', 'italic'], ['Barlow Condensed', cond900i, '900', 'italic'],
  ['IBM Plex Mono', plex400, '400', 'normal'], ['IBM Plex Mono', plex600, '600', 'normal'],
];

/** The faces of a family, for a worker: it does not have what the page has loaded, and an address there starts from somewhere else. */
export const faces = (family: string): Face[] => FACES.filter((f) => f[0] === family).map(([f, url, w, s]) => [f, new URL(url, location.href).href, w, s]);

let loading: Promise<void> | undefined;
/** Await once before the first HUD draw. Never rejects: a missing font falls back instead of blocking the game. */
export function loadFonts(): Promise<void> {
  return loading ??= Promise.all(FACES.map(async ([family, url, weight, style]) => {
    const face = new FontFace(family, `url(${JSON.stringify(url)}) format("woff2")`, { weight, style, display: 'swap' });
    document.fonts.add(face);
    await face.load().catch(async () => { // a lost one is not asked for again by the browser, by our fetch it is (boot/net.ts)
      document.fonts.delete(face); const again = new FontFace(family, await (await fetch(url)).arrayBuffer(), { weight, style, display: 'swap' }); document.fonts.add(again); await again.load();
    }).catch(() => undefined);
  })).then(() => document.fonts.ready).then(() => undefined);
}
