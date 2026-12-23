/** One picture of a wind sea that repeats without a seam: r, g = slope, b = height, a = crests. Worked out once at start: random waves of every length (after Phillips), one Fourier transform. */
import * as THREE from 'three';
import { hash } from './height.ts';

const N = 256;
function fft(re: Float32Array, im: Float32Array, o: number, step: number): void { // in place, inverse, not scaled
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const a = o + i * step, c = o + j * step; let t = re[a]; re[a] = re[c]; re[c] = t; t = im[a]; im[a] = im[c]; im[c] = t; } }
  for (let len = 2; len <= N; len <<= 1) { const h = len >> 1, w = (2 * Math.PI) / len; for (let k = 0; k < h; k++) { const c = Math.cos(w * k), s = Math.sin(w * k); for (let i = k; i < N; i += len) { const a = o + i * step, b = a + h * step, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } } }
}
export async function waveTexture(turn: () => Promise<void>): Promise<THREE.DataTexture> {
  const re = new Float32Array(N * N), im = new Float32Array(N * N), M = N - 1;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const kx = i < N / 2 ? i : i - N, ky = j < N / 2 ? j : j - N, k = Math.hypot(kx, ky); if (k < 1.5 || k > 92) continue;
    const along = (kx * 0.88 + ky * 0.47) / k, a = (Math.exp(-7 / (k * k)) / (k * k)) * (0.25 + 0.75 * along * along) * Math.exp(-((k / 70) ** 2)), u = Math.sqrt(-2 * Math.log(Math.max(1e-6, hash(i * 3 + 1, j * 7 + 2)))), p = 2 * Math.PI * hash(i * 5 + 11, j * 3 + 4); re[i + j * N] = a * u * Math.cos(p); im[i + j * N] = a * u * Math.sin(p);
  }
  await turn(); for (let j = 0; j < N; j++) fft(re, im, j * N, 1); await turn(); for (let i = 0; i < N; i++) fft(re, im, i, N); await turn();
  const d = new Uint8Array(N * N * 4), at = (i: number, j: number) => re[(i & M) + (j & M) * N]; let s2 = 0, h2 = 0, c2 = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { s2 += (at(i + 1, j) - at(i - 1, j)) ** 2; h2 += at(i, j) ** 2; c2 += (4 * at(i, j) - at(i + 1, j) - at(i - 1, j) - at(i, j + 1) - at(i, j - 1)) ** 2; }
  const n = N * N, ks = 38 / Math.sqrt(s2 / n), kh = 40 / Math.sqrt(h2 / n), kc = 46 / Math.sqrt(c2 / n), b = (v: number) => Math.max(0, Math.min(255, 127.5 + v));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (i + j * N) * 4; d[o] = b((at(i + 1, j) - at(i - 1, j)) * ks); d[o + 1] = b((at(i, j + 1) - at(i, j - 1)) * ks); d[o + 2] = b(at(i, j) * kh); d[o + 3] = b((4 * at(i, j) - at(i + 1, j) - at(i - 1, j) - at(i, j + 1) - at(i, j - 1)) * kc); }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
