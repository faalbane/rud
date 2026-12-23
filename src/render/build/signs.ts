/** Shop signs, advertising and the names of the landmarks: drawn once with a canvas, five layers of 1024 x 512, a quarter of that on phones. All names are invented. */
import * as THREE from 'three';

const W = 1024, H = 512, LAYERS = 5;
/** Sign i: layer i >> 4, two columns, eight rows. Advertising a: layer 2 + (a >> 2), quarters. Landmarks of the place: layer 4. */
export const HERO_SIGN = 64, ADS = 8, ADS_LAYER = 2;
const FACE = '"Barlow Condensed", "Oswald", "Arial Narrow", "Helvetica Neue", "Liberation Sans Narrow", sans-serif', SERIF = 'Georgia, "Times New Roman", serif', ROUND = '"Avenir Next", "Trebuchet MS", "DejaVu Sans", sans-serif';
export const SHOPS: readonly (readonly [string, string, string, string])[] = [
  ['BODEGA & SONS', '#c8102e', '#fff4e0', FACE], ['Mattressed', '#1d3557', '#f1faee', SERIF], ['NAILED IT', '#e8b4b8', '#5b2333', ROUND], ['BOBA BOBA', '#5e4b8b', '#ffe066', ROUND], ['Tax Panic', '#f4f1de', '#9b2226', SERIF], ['SUDS LAUNDROMAT', '#0077b6', '#ffffff', FACE], ['BAGELISH', '#e9c46a', '#3d2b1f', FACE], ['PHO REAL', '#2a6f4e', '#f7f3e3', FACE],
  ['Third Opinion Dental', '#e6eef2', '#1b4965', ROUND], ['AXE BAR', '#22223b', '#f2e9e4', FACE], ['LOANS?', '#ffb703', '#14213d', FACE], ['Noodle Theory', '#7f1d1d', '#fde68a', SERIF], ['GYM (MAYBE)', '#111111', '#e5383b', FACE], ['WIGS & MORE WIGS', '#6a4c93', '#f8edeb', SERIF], ['STORAGE', '#f77f00', '#ffffff', FACE], ['Slice of Life Pizza', '#264653', '#e9c46a', ROUND],
  ['PROMPTLY', '#0b132b', '#5bc0be', FACE], ['DELI', '#fefae0', '#bc6c25', FACE], ['Salad Club', '#588157', '#f1f5e8', ROUND], ['PICKLED', '#386641', '#f2e8cf', FACE], ['VAPE NOOK', '#3d405b', '#81b29a', FACE], ['Grand-ish Hotel', '#2b2d42', '#edf2f4', SERIF], ['COFFEE, STRONG', '#3e2723', '#f3e9dc', FACE], ['KEYS CUT, NO QUESTIONS', '#ffd60a', '#1a1a1a', FACE],
  ['Sunk Cost Furniture', '#e0e1dd', '#1b263b', SERIF], ['KARAOKE', '#b5179e', '#ffffff', FACE], ['PARKING', '#1f5fa8', '#ffffff', FACE], ['RAMEN', '#b91c1c', '#ffffff', FACE], ['OPTICIAN-ISH', '#edf6f9', '#006d77', ROUND], ['HARDWARE', '#8d0801', '#f4d58d', FACE], ['Oops Bank', '#14532d', '#ecfdf5', SERIF], ['BOOKS, MOSTLY', '#582f0e', '#ede0d4', SERIF],
];
type Ctx = CanvasRenderingContext2D;
const fit = (g: Ctx, t: string, w: number, px: number, font: string, weight = 800): void => { g.font = `${weight} ${px}px ${font}`; const m = g.measureText(t).width; if (m > w) g.font = `${weight} ${Math.floor((px * w) / m)}px ${font}`; };
function shop(g: Ctx, i: number, x: number, y: number): void {
  const [t, back, ink, font] = SHOPS[i]; g.fillStyle = back; g.fillRect(x, y, 512, 64); g.strokeStyle = ink; g.globalAlpha = 0.55; g.lineWidth = 2; if (i % 3 === 0) g.strokeRect(x + 6, y + 6, 500, 52); else if (i % 3 === 1) { g.beginPath(); g.moveTo(x, y + 60); g.lineTo(x + 512, y + 60); g.stroke(); } g.globalAlpha = 1; g.fillStyle = ink; fit(g, t, 452, 44, font, font === SERIF ? 700 : 800); g.fillText(t, x + 256, y + 34);
  g.fillStyle = 'rgba(0,0,0,0.10)'; for (let k = 0; k < 9; k++) g.fillRect(x + ((k * 131 + i * 57) % 505), y, 2 + (k % 3), 20 + ((k * 37) % 44)); // rain has been at it
}
const ADVERTS: ((g: Ctx, w: number, h: number) => void)[] = [
  (g, w, h) => { const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, '#2a6f97'); s.addColorStop(1, '#a9d6e5'); g.fillStyle = s; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; fit(g, 'GRAVITY', w - 60, 110, FACE); g.fillText('GRAVITY', w / 2, h * 0.42); fit(g, 'Are you covered?', w - 120, 44, SERIF, 500); g.fillText('Are you covered?', w / 2, h * 0.76); },
  (g, w, h) => { g.fillStyle = '#ffd60a'; g.fillRect(0, 0, w, h); g.fillStyle = '#111'; fit(g, 'INJURED BY DEBRIS?', w - 40, 66, FACE); g.fillText('INJURED BY DEBRIS?', w / 2, h * 0.27); g.fillStyle = '#b00020'; fit(g, '1-800-IT-FELL', w - 40, 92, FACE); g.fillText('1-800-IT-FELL', w / 2, h * 0.62); g.fillStyle = '#111'; fit(g, 'Fell & Fell, Attorneys', w - 160, 30, SERIF, 600); g.fillText('Fell & Fell, Attorneys', w / 2, h * 0.88); },
  (g, w, h) => { g.fillStyle = '#7a1f3d'; g.fillRect(0, 0, w, h); g.fillStyle = '#f6bd60'; g.beginPath(); g.ellipse(w * 0.24, h * 0.52, 84, 84, 0, 0, 7); g.fill(); g.fillStyle = '#7a1f3d'; g.beginPath(); g.ellipse(w * 0.24, h * 0.52, 30, 30, 0, 0, 7); g.fill(); g.fillStyle = '#fff'; fit(g, 'A DONUT', w * 0.5, 84, FACE); g.fillText('A DONUT', w * 0.69, h * 0.38); fit(g, 'It is round.', w * 0.44, 44, SERIF, 500); g.fillText('It is round.', w * 0.69, h * 0.68); },
  (g, w, h) => { g.fillStyle = '#10141f'; g.fillRect(0, 0, w, h); g.fillStyle = '#e63946'; g.fillRect(0, h * 0.78, w, h * 0.22); g.fillStyle = '#f1faee'; fit(g, 'YOUR ROOF HERE', w - 60, 84, FACE); g.fillText('YOUR ROOF HERE', w / 2, h * 0.36); fit(g, 'Skyfall Roofing. We come after.', w - 60, 34, ROUND, 600); g.fillText('Skyfall Roofing. We come after.', w / 2, h * 0.9); },
  (g, w, h) => { g.fillStyle = '#e8f1f2'; g.fillRect(0, 0, w, h); g.fillStyle = '#13293d'; fit(g, 'THIS SPACE', w - 60, 80, FACE); g.fillText('THIS SPACE', w / 2, h * 0.34); fit(g, 'WAS VERY EXPENSIVE', w - 60, 60, FACE); g.fillText('WAS VERY EXPENSIVE', w / 2, h * 0.68); },
  (g, w, h) => { const s = g.createLinearGradient(0, 0, w, h); s.addColorStop(0, '#f4a261'); s.addColorStop(1, '#e76f51'); g.fillStyle = s; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; fit(g, 'Moonside Condos', w - 60, 74, SERIF, 700); g.fillText('Moonside Condos', w / 2, h * 0.38); fit(g, 'From the low 900s. No air.', w - 90, 36, ROUND, 600); g.fillText('From the low 900s. No air.', w / 2, h * 0.7); },
  (g, w, h) => { g.fillStyle = '#0b6e4f'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4f1bb'; fit(g, 'PICKLEBALL', w - 40, 96, FACE); g.fillText('PICKLEBALL', w / 2, h * 0.36); fit(g, 'It is happening whether you like it or not', w - 40, 32, ROUND, 600); g.fillText('It is happening whether you like it or not', w / 2, h * 0.74); },
  (g, w, h) => { g.fillStyle = '#f7f7f2'; g.fillRect(0, 0, w, h); g.fillStyle = '#c1121f'; fit(g, 'BLORB', w * 0.6, 120, ROUND); g.fillText('BLORB', w * 0.5, h * 0.42); g.fillStyle = '#222'; fit(g, 'You will know when you need it', w - 100, 32, SERIF, 500); g.fillText('You will know when you need it', w / 2, h * 0.8); },
];
let sheet: { g: Ctx; r: THREE.WebGLRenderer; w: number; h: number } | null = null, tex: THREE.DataArrayTexture;
interface GlState { activeTexture(n: number): void; bindTexture(t: number, h: WebGLTexture): void; unbindTexture(): void; pixelStorei(k: number, v: number | boolean): void }
/** What the canvas shows goes to a layer on the card, by hand and turned over (canvas rows run down, texture rows up): three.js would want ten megabytes of all five layers to stay in the page for the sake of the one that changes. */
function keep(layer: number, last = false): void {
  const { g, r, w, h } = sheet!, px = new Uint32Array(g.getImageData(0, 0, w, h).data.buffer), row = new Uint32Array(w); for (let y = 0; y < h >> 1; y++) { const a = y * w, b = (h - 1 - y) * w; row.set(px.subarray(a, a + w)); px.copyWithin(a, b, b + w); px.set(row, b); }
  const gl = r.getContext() as WebGL2RenderingContext, S = r.state as unknown as GlState, T = gl.TEXTURE_2D_ARRAY, t = (r.properties as unknown as { get(o: object): { __webglTexture: WebGLTexture } }).get(tex).__webglTexture;
  S.activeTexture(gl.TEXTURE0); S.bindTexture(T, t); S.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); S.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); S.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage3D(T, 0, 0, 0, layer, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer)); if (last) gl.generateMipmap(T); S.unbindTexture();
}
/** A layer per frame: fonts and measuring take their time. */
export async function signs(r: THREE.WebGLRenderer, breath: () => Promise<void>, small = 1): Promise<THREE.DataArrayTexture> {
  const w = W / small, h = H / small, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!; g.scale(1 / small, 1 / small); g.textAlign = 'center'; g.textBaseline = 'middle'; tex = new THREE.DataArrayTexture(null, w, h, LAYERS); tex.name = 'build signs'; tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = Math.min(8, r.capabilities.getMaxAnisotropy());
  tex.source.dataReady = false; tex.needsUpdate = true; r.initTexture(tex); sheet = { g, r, w, h }; // only the room for it
  for (let l = 0; l < 2; l++) { g.clearRect(0, 0, W, H); for (let i = 0; i < 16; i++) shop(g, l * 16 + i, (i & 1) * 512, (7 - (i >> 1)) * 64); keep(l); await breath(); }
  for (let l = 0; l < 2; l++) { g.clearRect(0, 0, W, H); for (let a = 0; a < 4; a++) { g.save(); g.beginPath(); g.rect((a & 1) * 512, (1 - (a >> 1)) * 256, 512, 256); g.clip(); g.translate((a & 1) * 512, (1 - (a >> 1)) * 256); ADVERTS[l * 4 + a](g, 512, 256); g.restore(); } keep(ADS_LAYER + l); await breath(); }
  g.clearRect(0, 0, W, H); keep(4, true); return tex;
}
/** The names on the landmarks of this place, up to sixteen, dark letters or light ones on a clear ground. */
export function heroSigns(names: readonly string[]): void {
  if (!sheet) return; const { g } = sheet; g.clearRect(0, 0, W, H);
  names.slice(0, 16).forEach((t, i) => { const x = (i & 1) * 512, y = (7 - (i >> 1)) * 64; g.fillStyle = '#ffffff'; fit(g, t.toUpperCase(), 496, 54, FACE); g.lineWidth = 3; g.strokeStyle = 'rgba(20,22,26,0.9)'; g.strokeText(t.toUpperCase(), x + 256, y + 34); g.fillText(t.toUpperCase(), x + 256, y + 34); });
  keep(4, true);
}
