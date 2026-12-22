/** Procedural source textures for the buildings: tiling noise, the "which windows are lit" map and the sign atlas. */
import * as THREE from 'three';
import { Rng } from '../../sim/rng.ts';

const wrapTex = (data: Uint8Array<ArrayBuffer>, n: number, mag: THREE.MagnificationTextureFilter): THREE.DataTexture => {
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = mag; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
};

/** R: soft fbm (dirt, stains) · G: fine fbm (grain) · B: cell edges (cracks, broken stone) · A: white noise. 256² tiling, mipmapped, so it never shimmers. */
export function makeNoiseTexture(): THREE.DataTexture {
  const N = 256, r = new Rng(7), out = new Uint8Array(N * N * 4), lat = new Float32Array(N * N);
  for (let i = 0; i < lat.length; i++) lat[i] = r.next();
  const fbm = (dst: Float32Array, f0: number, oct: number, gain: number, off: number) => {
    let amp = 1, tot = 0;
    for (let o = 0, f = f0; o < oct && f <= N; o++, f *= 2, amp *= gain) {
      tot += amp; const s = N / f;
      for (let y = 0; y < N; y++) {
        const fy = y / s, y0 = Math.floor(fy), ty = fy - y0, wy = ty * ty * (3 - 2 * ty), ya = (y0 % f) * N, yb = ((y0 + 1) % f) * N;
        for (let x = 0; x < N; x++) {
          const fx = x / s, x0 = Math.floor(fx), tx = fx - x0, wx = tx * tx * (3 - 2 * tx), xa = (x0 % f) + off * (o + 1), xb = ((x0 + 1) % f) + off * (o + 1), m = N * N - 1;
          const a = lat[(ya + xa) & m], b = lat[(ya + xb) & m], c = lat[(yb + xa) & m], d = lat[(yb + xb) & m];
          dst[y * N + x] += amp * (a + (b - a) * wx + (c - a) * wy + (a - b - c + d) * wx * wy);
        }
      }
    }
    for (let i = 0; i < dst.length; i++) dst[i] /= tot;
  };
  const R = new Float32Array(N * N), G = new Float32Array(N * N);
  fbm(R, 4, 6, 0.55, 3001); fbm(G, 32, 4, 0.8, 7013);
  const C = 14, px: number[] = [], py: number[] = [];
  for (let i = 0; i < C * C; i++) { px.push(((i % C) + r.range(0.1, 0.9)) / C); py.push((Math.floor(i / C) + r.range(0.1, 0.9)) / C); }
  for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
    const u = x / N, v = y / N, cx = Math.floor(u * C), cy = Math.floor(v * C); let d1 = 9, d2 = 9;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) {
      const gx = cx + a, gy = cy + b, k = ((gx + C) % C) + C * ((gy + C) % C), wx = gx < 0 ? -1 : gx >= C ? 1 : 0, wy = gy < 0 ? -1 : gy >= C ? 1 : 0;
      const d = Math.hypot(px[k] + wx - u, py[k] + wy - v); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    const spread = (v: number, k: number) => Math.max(0, Math.min(255, ((v - 0.5) * k + 0.5) * 255));
    out[i * 4] = spread(R[i], 1.9); out[i * 4 + 1] = spread(G[i], 1.8); out[i * 4 + 2] = Math.min(255, (d2 - d1) * C * 300); out[i * 4 + 3] = lat[i] * 255;
  }
  return wrapTex(out, N, THREE.LinearFilter);
}

/** One texel per window. R: office light (whole runs of a floor stay on) · G: apartment light (independent) · B: warm..cool · A: random. */
export function makeWindowTexture(): THREE.DataTexture {
  const N = 128, r = new Rng(41), d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    let run = 0, on = false, cool = 0.6; const busy = r.next();
    for (let x = 0; x < N; x++) {
      if (run-- <= 0) { run = r.int(1, 9); on = r.chance(0.2 + 0.5 * busy); cool = r.chance(0.3) ? r.range(0.05, 0.35) : r.range(0.45, 1); }
      const i = (y * N + x) * 4, lit = on ? !r.chance(0.12) : r.chance(0.07);
      d[i] = lit ? 255 * r.range(0.55, 1) : r.chance(0.12) ? 22 : 0;
      d[i + 1] = r.chance(0.43) ? 255 * Math.pow(r.next(), 0.7) * 0.85 + 34 : 0;
      d[i + 2] = 255 * cool; d[i + 3] = 255 * r.next();
    }
  }
  return wrapTex(d, N, THREE.NearestFilter);
}

/** Row signs are 4:1 (4 columns × 12 rows), blades are 1:4 along the bottom quarter. */
export const ROW_SIGNS = [
  'PROMPTLY', 'RUGG', 'SYNERGY', 'OOPS BANK', 'PERMITS', 'THE CLOUD', 'BOOM-O-RAMA', 'DONUTS',
  'VROOM', 'MALL', 'JPEGS', 'GAS', 'SUSHI-ISH', 'SALAD CLUB', 'PARKING', 'STADIUM',
  'MATTRESSED', 'NAILED IT', 'BOBA BOBA', 'PHO REAL', 'SUDS', 'BAGELISH', 'TAX PANIC', 'YOGA-ISH',
  'BODEGA', 'AXE BAR', 'VAPE NOOK', 'PICKLED', 'LOANS?', 'SLICE', 'NOODLE', 'WIGS',
  'DELI', 'KARAOKE', 'TACO TAXES', 'GYM (MAYBE)', 'STORAGE', 'FULFILLED', 'SWOLE', 'SAFETY 1ST',
  'EXIT 12', 'DETOUR', 'BLORB LINE', 'MEHBOX', 'SUNK COST', 'OPEN LATE', 'COFFEE³', 'GRAND-ISH',
] as const;
export const BLADES = ['HOTEL', 'BAR', 'PAWN', 'JAZZ', 'PIZZA', 'DINER', 'TATTOO', 'KEYS', 'LOFTS', 'BOOKS', 'GRILL', 'ARCADE', 'OPTIC', 'RAMEN', 'CLUB', 'PARK'] as const;
const NEON = ['#ff4d6a', '#39e6ff', '#ffd23f', '#7dff8a', '#ff8a2b', '#c58bff', '#fff3d6', '#5aa2ff'];
const FACE = '"Barlow Condensed", "Oswald", "Impact", "Arial Narrow", sans-serif';

/** Alpha holds nothing; RGB is display colour, multiplied by an HDR gain in the shader. */
export function makeSignAtlas(): THREE.CanvasTexture {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!, r = new Rng(99);
  g.fillStyle = '#050507'; g.fillRect(0, 0, S, S); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const fit = (t: string, w: number, px: number, weight: string) => { g.font = `${weight} ${px}px ${FACE}`; const m = g.measureText(t).width; return m > w ? px * w / m : px; };
  ROW_SIGNS.forEach((t, i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 64, col = NEON[(i * 5 + (i >> 3)) % NEON.length], road = i === 40 || i === 41, paint = i >= 42 && i <= 44;
    g.save(); g.beginPath(); g.rect(x, y, 256, 64); g.clip();
    const mode = i < 16 ? 0 : r.int(0, 2);
    g.fillStyle = road ? '#0b5a34' : paint ? '#000' : mode === 1 ? col : mode === 2 ? '#14161c' : '#07080a'; g.fillRect(x, y, 256, 64);
    if (road) { g.strokeStyle = '#e8f2ea'; g.lineWidth = 3; g.strokeRect(x + 5, y + 5, 246, 54); }
    if (mode === 2 && !paint && !road) { g.strokeStyle = col; g.lineWidth = 3; g.strokeRect(x + 6, y + 6, 244, 52); }
    g.font = `800 ${fit(t, 226, 50, '800')}px ${FACE}`;
    const ink = road || paint ? '#f2f6f2' : mode === 1 ? '#0a0a0c' : mode === 2 ? '#fff6e4' : col;
    if (!road && !paint && mode !== 1) { g.shadowColor = col; g.shadowBlur = 12; }
    g.fillStyle = ink; g.fillText(t, x + 128, y + 35); if (mode === 0 && !paint) { g.shadowBlur = 0; g.lineWidth = 1.4; g.strokeStyle = '#ffffff'; g.globalAlpha = 0.75; g.strokeText(t, x + 128, y + 35); }
    g.restore();
  });
  BLADES.forEach((t, i) => {
    const x = i * 64, y = 768, col = NEON[(i * 3 + 1) % NEON.length], n = t.length, step = 224 / n;
    g.save(); g.fillStyle = '#08090c'; g.fillRect(x, y, 64, 256); g.strokeStyle = col; g.lineWidth = 3; g.shadowColor = col; g.shadowBlur = 8; g.strokeRect(x + 5, y + 5, 54, 246);
    g.font = `800 ${Math.min(48, step * 1.1)}px ${FACE}`; g.fillStyle = i % 2 ? '#fff4dc' : col;
    for (let k = 0; k < n; k++) g.fillText(t[k], x + 32, y + 16 + step * (k + 0.55));
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
/** uv rect (x, y, w, h) with v growing downwards, for the kit shader. */
export const rowSign = (i: number): number => i;
export const bladeSign = (i: number): number => 64 + i;
