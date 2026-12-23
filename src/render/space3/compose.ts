/**
 * From files to finished texture levels, away from the main thread: several grey or coloured pictures become the channels of one RGBA texture (each
 * compressed on its own, so that a coastline never leaks into a cloud), mipmaps included. Runs in maps.worker.ts, or on the page where workers cannot draw.
 */
export interface Part {
  url: string; /** Channels it fills: 'rgb', or one of them from the picture's red. */ to: 'rgb' | 'r' | 'g' | 'b' | 'a';
  /** Horizontal band of a stacked picture: which, out of how many. */ band?: readonly [number, number];
}
export interface Job { id: number; w: number; h: number; channels: 1 | 4; parts: readonly Part[]; /** The red channel is a height: fill green and blue with its slopes (it repeats in both directions). */ slopes?: number; }
export interface Made { id: number; levels: Uint8Array[]; bytes: number; error?: string; }

type Any2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const pictures = new Map<string, Promise<ImageBitmap>>();
/** Bands of one file are asked for one after the other: fetch and decode it once. */
function picture(url: string, last: boolean): Promise<ImageBitmap> {
  let p = pictures.get(url);
  if (!p) { p = fetch(url).then((r) => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.blob(); }).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })); pictures.set(url, p); }
  if (last) pictures.delete(url); return p;
}
export async function compose(j: Job, canvas: (w: number, h: number) => Any2D, bytesOf: (url: string) => void = () => {}): Promise<Made> {
  const { w, h, channels: n } = j, base = new Uint8Array(w * h * n); let bytes = 0; if (n === 4) base.fill(255);
  for (let i = 0; i < j.parts.length; i++) {
    const p = j.parts[i], pic = await picture(p.url, !j.parts.slice(i + 1).some((q) => q.url === p.url)); bytesOf(p.url); bytes++;
    const c = canvas(w, h), [k, of] = p.band ?? [0, 1], bh = pic.height / of; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(pic, 0, k * bh, pic.width, bh, 0, 0, w, h);
    const d = c.getImageData(0, 0, w, h).data;
    if (p.to === 'rgb') for (let q = 0; q < d.length; q += 4) { base[q] = d[q]; base[q + 1] = d[q + 1]; base[q + 2] = d[q + 2]; }
    else for (let q = 0, o = n === 1 ? 0 : 'rgba'.indexOf(p.to); q < d.length; q += 4, o += n) base[o] = d[q];
  }
  if (j.slopes) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = (a: number, b: number) => base[(((b + h) % h) * w + ((a + w) % w)) * 4], o = (y * w + x) * 4;
    base[o + 1] = 127.5 + j.slopes * (at(x + 1, y) - at(x - 1, y)); base[o + 2] = 127.5 + j.slopes * (at(x, y + 1) - at(x, y - 1));
  }
  const levels = [base];
  for (let lw = w, lh = h, s = base; lw > 1 || lh > 1;) {
    const nw = Math.max(1, lw >> 1), nh = Math.max(1, lh >> 1), t = new Uint8Array(nw * nh * n), dx = lw > 1 ? n : 0, dy = lh > 1 ? lw * n : 0;
    for (let y = 0, o = 0; y < nh; y++) for (let x = 0, q = y * 2 * lw * n; x < nw; x++, q += 2 * n) for (let c = 0; c < n; c++, o++) t[o] = (s[q + c] + s[q + dx + c] + s[q + dy + c] + s[q + dx + dy + c] + 2) >> 2;
    levels.push(t); s = t; lw = nw; lh = nh;
  }
  return { id: j.id, levels, bytes };
}
