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

/** Atlas of 28 rows of 64 px: 12 rows of 4:1 signs in 4 columns, 4 rows of 1:4 blades, 4 more rows of signs, then one-off artwork. */
const ROWS = 28, W = 1024, H = ROWS * 64;
export const ROW_SIGNS = [
  'PROMPTLY', 'RUGG', 'SYNERGY', 'OOPS BANK', 'PERMITS', 'THE CLOUD', 'BOOM-O-RAMA', 'DONUTS',
  'VROOM', 'MALL', 'JPEGS', 'GAS', 'SUSHI-ISH', 'SALAD CLUB', 'PARKING', 'STADIUM',
  'MATTRESSED', 'NAILED IT', 'BOBA BOBA', 'PHO REAL', 'SUDS', 'BAGELISH', 'TAX PANIC', 'YOGA-ISH',
  'BODEGA', 'AXE BAR', 'VAPE NOOK', 'PICKLED', 'LOANS?', 'SLICE', 'NOODLE', 'WIGS',
  'DELI', 'KARAOKE', 'TACO TAXES', 'GYM (MAYBE)', 'STORAGE', 'FULFILLED', 'SWOLE', 'SAFETY 1ST',
  'EXIT 12', 'DETOUR', 'BLORB LINE', 'MEHBOX', 'SUNK COST', 'OPEN LATE', 'COFFEE³', 'GRAND-ISH',
  'SAFETY 2ND', 'KABOOM & SONS', 'NO SMOKING', 'FISSION-ISH', 'SPIN ROOM', 'A BARN', 'GRAIN ONLY', 'CHILL',
] as const;
/** One-off artwork, x y w h in atlas pixels. Index = kit sign seed - 80. */
const ART = { board: [0, 1280, 512, 256], boardZero: [0, 1536, 512, 256], grain: [512, 1280, 256, 192], chill: [768, 1280, 128, 512], tnt: [896, 1280, 128, 384], trefoil: [512, 1536, 256, 256], crate: [896, 1664, 128, 128] } as const;
export const artSign = (k: keyof typeof ART): number => 80 + Object.keys(ART).indexOf(k);
export const ART_GLSL = /* glsl */ `
#ifndef RUD_ART
#define RUD_ART
#define SIGN_V ${(1 / ROWS).toFixed(8)}
const vec4 ART[7] = vec4[7](${Object.values(ART).map(([x, y, w, h]) => `vec4(${[x / W, y / H, w / W, h / H].map((v) => v.toFixed(6)).join(', ')})`).join(', ')});
#endif
`;
export const BLADES = ['HOTEL', 'BAR', 'PAWN', 'JAZZ', 'PIZZA', 'DINER', 'TATTOO', 'KEYS', 'LOFTS', 'BOOKS', 'GRILL', 'ARCADE', 'OPTIC', 'RAMEN', 'CLUB', 'PARK'] as const;
const NEON = ['#ff4d6a', '#39e6ff', '#ffd23f', '#7dff8a', '#ff8a2b', '#c58bff', '#fff3d6', '#5aa2ff'];
const FACE = '"Barlow Condensed", "Oswald", "Impact", "Arial Narrow", sans-serif';

/** The one-offs: incident board (before and after), grain plaque, murals (white on black, used as paint), trefoil, crate stencil. */
function drawArt(g: CanvasRenderingContext2D): void {
  const font = (px: number, w = 800) => { g.font = `${w} ${px}px ${FACE}`; }, clip = (k: keyof typeof ART, draw: (w: number, h: number) => void) => { const [x, y, w, h] = ART[k]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); draw(w, h); g.restore(); };
  for (const [k, n] of [['board', '3'], ['boardZero', '0']] as const) clip(k, (w, h) => {
    g.fillStyle = '#0d5a38'; g.fillRect(0, 0, w, h); g.strokeStyle = '#eef2ea'; g.lineWidth = 6; g.strokeRect(9, 9, w - 18, h - 18); g.fillStyle = '#f4f6f0'; font(42); g.fillText('THIS SITE HAS WORKED', w / 2, 46, w - 60);
    g.fillStyle = '#050505'; g.fillRect(w / 2 - 74, 74, 148, 106); g.strokeStyle = '#ffd23f'; g.lineWidth = 4; g.strokeRect(w / 2 - 74, 74, 148, 106); g.fillStyle = n === '0' ? '#ff3b1f' : '#ffb21f'; g.shadowColor = g.fillStyle; g.shadowBlur = 14; font(118); g.fillText(n, w / 2, 134); g.shadowBlur = 0; g.fillStyle = '#f4f6f0'; font(42); g.fillText('DAYS SINCE LAST INCIDENT', w / 2, 212, w - 60);
    g.fillStyle = '#ffd23f'; for (const x of [70, w - 70]) { g.beginPath(); g.moveTo(x, 92); g.lineTo(x + 48, 172); g.lineTo(x - 48, 172); g.fill(); } g.fillStyle = '#0d1a12'; font(64); for (const x of [70, w - 70]) g.fillText('!', x, 144);
  });
  clip('grain', (w, h) => {
    g.fillStyle = '#e8e3d2'; g.fillRect(0, 0, w, h); g.strokeStyle = g.fillStyle = '#2b2a26'; g.lineWidth = 5; g.strokeRect(7, 7, w - 14, h - 14); font(74); g.fillText('GRAIN', w * 0.64, h * 0.42, 140); font(25, 600); g.fillText('(DEFINITELY)', w * 0.64, h * 0.70, 140);
    g.strokeStyle = g.fillStyle = '#b0761a'; g.lineWidth = 5; g.translate(w * 0.19, h * 0.52); g.beginPath(); g.moveTo(0, 62); g.lineTo(0, -30); g.stroke(); for (let i = 0; i < 9; i++) { const k = i >> 1, side = i === 8 ? 0 : i % 2 ? 1 : -1; g.save(); g.translate(side * 14, 22 - k * 20); g.rotate(side * 0.55); g.beginPath(); g.ellipse(0, 0, 8, 16, 0, 0, 7); g.fill(); g.restore(); }
  });
  const stack = (word: string, px: number) => (w: number, h: number) => { g.fillStyle = '#fff'; font(px); const s = h / word.length; for (let i = 0; i < word.length; i++) g.fillText(word[i], w / 2, s * (i + 0.55), w - 8); };
  clip('chill', stack('CHILL', 118)); clip('tnt', stack('TNT', 138));
  clip('trefoil', (w, h) => { g.fillStyle = '#ffd23f'; g.fillRect(0, 0, w, h); g.fillStyle = '#0c0b08'; g.translate(w / 2, h / 2); for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.2832 + 0.5236; g.beginPath(); g.arc(0, 0, 104, a, a + 1.0472); g.arc(0, 0, 30, a + 1.0472, a, true); g.fill(); } g.beginPath(); g.arc(0, 0, 19, 0, 7); g.fill(); });
  clip('crate', (w, h) => { g.fillStyle = '#fff'; font(58); g.fillText('TNT', w / 2, 38); font(21, 700); g.fillText('THIS WAY UP', w / 2, 78, w - 8); g.fillText('AND OUT', w / 2, 102, w - 8); void h; });
}
/** Alpha holds nothing; RGB is display colour, multiplied by an HDR gain in the shader. */
export function makeSignAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!, r = new Rng(99);
  g.fillStyle = '#050507'; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const fit = (t: string, w: number, px: number, weight: string) => { g.font = `${weight} ${px}px ${FACE}`; const m = g.measureText(t).width; return m > w ? px * w / m : px; };
  ROW_SIGNS.forEach((t, i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4 + (i < 48 ? 0 : 4)) * 64, col = NEON[(i * 5 + (i >> 3)) % NEON.length], road = i === 40 || i === 41, paint = i >= 42 && i <= 44 || i === 55;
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
  drawArt(g);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
/** uv rect (x, y, w, h) with v growing downwards, for the kit shader. */
export const bladeSign = (i: number): number => 64 + i;
