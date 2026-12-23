/**
 * Sky of a place: sun, high thin clouds, stars for the evening, and a broken layer of cumulus between 1,250 and 1,850 m that one can look up to, look
 * along and fall through. The cumulus is a tile of distances (bake/sky.py), so a ray jumps through clear air and only works where there is a cloud; fine
 * billows eat into its skin, and how much sun reaches every part of it is worked out once per place, here and not on the card: 10 ms while loading
 * instead of a program that holds up the picture when it is first used. It is the first of the effects: half size, and where a house stands in front of
 * it, it costs nothing. Two programs, the dome behind everything and the cumulus, because they draw into two formats.
 */
import * as THREE from 'three';
import { load } from '../../boot/webp/load.ts';
import { LOOK, past } from '../../descent.ts';
import { realHeight } from '../../fall.ts';
import type { PlaceLayout } from '../../types.ts';
import { AIR_GLSL, CLOUD_GLSL, CODE_GLSL, LIGHT, light, onLight, PRESETS, setTown, sunVector } from '../light/index.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending, LAYER_FX } from '../passes.ts';
import url from './sky.webp?url';

const TILE = 6144, BASE = 1250, TALL = 600, FLOORS = 16;
const VERT = /* glsl */ `in vec3 position; uniform mat4 viewMatrix, projectionMatrix; out vec3 vD;
void main() { gl_Position = vec4(position.xy, 1.0, 1.0); vD = transpose(mat3(viewMatrix)) * vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0); }`;
const FRAG = /* glsl */ `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
#define texture2D texture
in vec3 vD; out highp vec4 oC; uniform sampler2D tHigh; uniform sampler3D tFine, tLit; uniform vec3 cameraPosition, uGround, uSH[9]; uniform vec4 uPlanet; ${AIR_GLSL}${CLOUD_GLSL}
#if PART == 0
${CODE_GLSL}
float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
vec3 dome(vec3 d) {
  vec3 c = rudSky(d); float s = dot(d, uSunDir), up = max(d.y, 0.0);
  if (uAir.z > 0.3 && d.y > 0.0) { // stars
    vec3 q = d * 210.0, i = floor(q), o = vec3(h31(i), h31(i + 7.1), h31(i + 13.7)); float m = h31(i + 3.3), r = length(fract(q) - 0.2 - 0.6 * o); c += mix(vec3(1.0, 0.8, 0.6), vec3(0.75, 0.85, 1.0), o.x) * (step(0.986, m) * smoothstep(0.17, 0.05, r) * (0.05 + 1.3 * pow(o.y, 9.0)) * smoothstep(0.04, 0.4, up) * smoothstep(0.3, 1.0, uAir.z)); }
  if (d.y > 0.02) { // cirrus: ice, lets the sun through and glows around it
    vec2 p = d.xz / (d.y + 0.10); float a = texture2D(tHigh, p * 0.105 + 0.13).r, t = a * (0.75 + 0.9 * texture2D(tHigh, p.yx * 0.29 + 0.41).r); c = mix(c, c * 0.35 + uSunColor * (0.13 + 0.10 * pow(max(s, 0.0), 12.0)) + uSky[1] * 0.2, clamp(t * smoothstep(0.02, 0.22, d.y) * 0.75, 0.0, 0.8)); }
  c += uSunColor * (smoothstep(0.999955, 0.99998, s) * 34.0 + exp((s - 1.0) * 5200.0) * 0.35) * step(-0.01, d.y); // the disc, half a degree across, and the bright haze right around it
  if (uPlanet.w > 0.5) { vec4 k = rudCloudFlat(cameraPosition.xz, d); c = c * (1.0 - k.a) + k.rgb; }
  return c;
}
void main() { oC = vec4(rudEncode(dome(normalize(vD))), 1.0); }
#else
${DEPTH_GLSL}
uniform float uThere;
/** Through the layer, as far as nothing stands in the way (z metres). Premultiplied. */
vec4 cumulus(vec3 o, vec3 d, float z) {
  float top = uCloudB.x + 1.0 / uCloudB.y, a = (uCloudB.x - o.y) / d.y, b = (top - o.y) / d.y, t0 = max(min(a, b), 0.0), t1 = min(max(a, b), 15000.0); if (o.y > uCloudB.x && o.y < top) { t0 = 0.0; if (abs(d.y) < 1e-3) t1 = 15000.0; }
  t1 = min(t1, z); if (t1 <= t0 || t0 > 14000.0) return vec4(0.0);
  float t = t0 + fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * (4.0 + t0 * 0.004), T = 1.0, far = 0.0, w = 0.0, g = dot(d, uSunDir); vec3 L = vec3(0.0), up = max(uSH[0] + uSH[1] - uSH[6] - uSH[8], 0.0), low = uGround * uSunColor * max(uSunDir.y, 0.0);
  vec3 sun = mix(uSunColor, vec3(dot(uSunColor, vec3(0.30, 0.55, 0.15))), 0.45); // less air above it than above the streets: whiter
  // Forward peak for silver linings, a little back scatter, and two weaker, wider copies that stand for light that has been scattered several times (Wrenninge 2013).
  #define HG(k) ((1.0 - (k) * (k)) / pow(1.0 + (k) * (k) - 2.0 * (k) * g, 1.5) * 0.0796)
  vec3 ph = vec3(mix(HG(0.78), HG(-0.25), 0.35), mix(HG(0.42), HG(-0.15), 0.4) * 0.72, 0.0796 * 0.62);
  for (int i = 0; i < 80; i++) {
    if (t > t1 || T < 0.015) break; vec3 p = o + d * t; float m = rudCloudIn(p) - 95.0 * (1.0 - uThere), least = 5.0 + t * 0.0045; if (m < -4.0) { t += max(-m * 0.8, least); continue; }
    float h = clamp((p.y - uCloudB.x) * uCloudB.y, 0.0, 1.0), near = smoothstep(9000.0, 2500.0, t), f = mix(0.55, textureLod(tFine, p / 330.0, 0.0).r, 0.35 + 0.65 * near); if (near > 0.0) f = mix(f, textureLod(tFine, p / 97.0 + 0.37, 0.0).r, 0.34 * near);
    // what the billows leave of a thin part is a veil, not a crumb: density grows slowly from the skin inwards
    float in_ = m - (1.0 - f) * mix(26.0, 78.0, min(h * 3.0, 1.0)) + 10.0, den = smoothstep(0.0, 74.0, in_); den *= 0.25 + 0.75 * den;
    if (den > 0.0) {
      float k = 1.0 - exp(-den * 0.075 * least), sh = textureLod(tLit, vec3(p.xz * uCloudA.x + uCloudA.zw, h), 0.0).r * 0.026 + den * 0.45; vec3 e = exp(-sh * vec3(1.0, 0.30, 0.10));
      vec3 c = sun * (dot(e, ph) * 3.1) * (0.60 + 0.80 * smoothstep(0.30, 0.78, f)) + up * mix(0.42, 0.85, h) * (0.55 + 0.65 * f) * 0.32 + low * (1.0 - h) * 0.20; L += T * k * c; far += T * k * t; w += T * k; T *= 1.0 - k; }
    t += least; }
  if (w < 0.004) return vec4(0.0); float al = smoothstep(0.0, 0.97, 1.0 - T); far /= w; return vec4(rudFog(L / w, o + d * far, o, 0.35), 1.0) * al * smoothstep(14500.0, 9000.0, far);
}
void main() { float len = length(vD); oC = cumulus(cameraPosition, vD / len, rudSceneZ() * len) * min(1.0, uThere * 4.0); }
#endif`;

/** Metres of cloud between every part of the tile and the sun, handed down from floor to floor along the sun's way, starting at the top. */
function* sunlit(shape: Uint8Array, sun: THREE.Vector3, grow: number, out: Uint16Array): Generator<void, void, void> {
  const N = 128, rise = TALL / FLOORS / Math.max(sun.y, 0.06), steps = Math.ceil(rise / 60), s = rise / steps, dx = sun.x * s / TILE * N, dz = sun.z * s / TILE * N, ax = Math.floor(dx), az = Math.floor(dz), fx = dx - ax, fz = dz - az, mx = Math.round(dx / 2), mz = Math.round(dz / 2);
  const own = Float32Array.from({ length: 256 }, (_, v) => THREE.MathUtils.smoothstep((v / 255 - 0.5) * 320 + grow, 8, 48) * s); let above = new Float32Array(N * N), here = new Float32Array(N * N);
  for (let k = FLOORS; k-- > 0;) {
    for (let j = steps; j-- > 0;) {
      const y = Math.min(30.999, Math.max(0, (k + 0.5 + (j + 0.5) / steps) / FLOORS * 32 - 0.5)), f = y % 1, floor = Math.floor(y) * N * N;
      for (let q = 0; q < N; q++) {
        const a = ((q + az) & 127) * N, b = ((q + az + 1) & 127) * N, m = floor + ((q + mz) & 127) * N;
        for (let p = 0; p < N; p++) { const l = (p + ax) & 127, r = (p + ax + 1) & 127, c = m + ((p + mx) & 127); here[q * N + p] = (above[a + l] * (1 - fx) + above[a + r] * fx) * (1 - fz) + (above[b + l] * (1 - fx) + above[b + r] * fx) * fz + own[shape[c]] * (1 - f) + own[shape[c + N * N]] * f; }
      }
      [above, here] = [here, above];
    }
    for (let i = 0; i < N * N; i++) out[k * N * N + i] = THREE.DataUtils.toHalfFloat(above[i]); yield;
  }
}

export async function createSky(c?: StageCtx): Promise<PlaceModule> {
  const u = <T>(value: T) => ({ value }), uGround = u(new THREE.Vector3()), tHigh = u<THREE.Texture | null>(null), tFine = u<THREE.Texture | null>(null), tLit = u<THREE.Texture | null>(null), uThere = u(1), tri = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const part = (n: number, layer: number, order: number): THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial> => {
    const m = new THREE.Mesh(tri, new THREE.RawShaderMaterial({ name: n ? 'sky clouds' : 'sky', glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...LIGHT, ...DEPTH_UNIFORMS, tHigh, tFine, tLit, uGround, uThere }, defines: { PART: n }, transparent: true, blending: THREE.NoBlending, depthWrite: false, toneMapped: false }));
    m.layers.set(layer); m.renderOrder = order; m.frustumCulled = false; m.matrixAutoUpdate = false; return m;
  };
  // The dome comes after everything solid, only where nothing is, and before the windows of cars.
  const dome = part(0, 0, -1000), veil = part(1, LAYER_FX, -1000), object = new THREE.Group(); dome.material.userData.encoded = true; fxBlending(veil.material); object.name = 'sky'; object.add(dome, veil); c?.early?.(object); await c?.files?.();
  const volume = (n: number, f: number, data: Uint8Array | Uint16Array): THREE.Data3DTexture => { const t = new THREE.Data3DTexture(data, n, n, f); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  const { shape: all, small, cirrus } = await pictures(), shape = all.slice(), tile = volume(128, 32, shape), fine = volume(32, 32, small); fine.wrapR = THREE.RepeatWrapping;
  const high = new THREE.DataTexture(cirrus, 512, 512, THREE.RedFormat); high.wrapS = high.wrapT = THREE.RepeatWrapping; high.minFilter = THREE.LinearMipmapLinearFilter; high.magFilter = THREE.LinearFilter; high.generateMipmaps = true; high.needsUpdate = true;
  const shade = new Uint16Array(128 * 128 * FLOORS), lit = volume(128, FLOORS, shade); lit.type = THREE.HalfFloatType;
  tHigh.value = high; tFine.value = fine; tLit.value = lit; LIGHT.tCloud.value = tile; const B = LIGHT.uCloudB.value, A = LIGHT.uCloudA.value;

  /** Fewer clouds are not smaller clouds: whole ones stay, others go. Leaves this share of the sky's area as it is and takes the rest away with a slope of one in three. */
  const pick = function* (share: number): Generator<void, void, void> {
    const N = 128, w = new Float32Array(N * N), count = new Uint32Array(256), t = (Math.PI * 2) / N; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = i * t, z = j * t, v = 0.5 + 0.17 * (Math.cos(x + 1.3 + 0.8 * Math.sin(z)) + Math.cos(z + 2.1 + 0.9 * Math.sin(x)) + 0.9 * Math.cos(2 * x - z + 0.4) + 0.7 * Math.cos(x + 2 * z + 4)); w[j * N + i] = v; count[Math.min(255, Math.max(0, Math.floor(v * 256)))]++; }
    let edge = 256, sum = 0; while (edge > 0 && sum < share * N * N) sum += count[--edge]; const cut_ = new Uint8Array(N * N); for (let i = 0; i < cut_.length; i++) cut_[i] = Math.min(255, Math.max(0, (edge / 256 - w[i]) * 900)); yield;
    for (let k = 0; k < 32; k++) { for (let i = 0, o = k * N * N; i < N * N; i++) shape[o + i] = Math.max(0, all[o + i] - cut_[i]); if (k % 8 === 7) yield; } tile.needsUpdate = true;
  };
  /** Lays the tile so that the sun stands free over the town, and so does the way there from where the ship is. */
  const arrange = (l: PlaceLayout, x0: number, y0: number, z0: number): void => {
    const p = PRESETS[l.def.light], sun = sunVector(p), grow = B.z, inside = (x: number, z: number, y: number): number => { const i = ((Math.floor(x / TILE * 128) % 128) + 128) % 128, j = ((Math.floor(z / TILE * 128) % 128) + 128) % 128, k = Math.min(31, Math.max(0, Math.floor((y - BASE) / TALL * 32))); return (shape[(k * 128 + j) * 128 + i] / 255 - 0.5) * 320 + grow; };
    const high = Math.min(y0, BASE + TALL), way: number[] = []; for (let k = 0; k < 7; k++) { const y = high + (BASE - high) * k / 6, t = 1 - y / Math.max(y0, 1); way.push(x0 * (1 - t), y, z0 * (1 - t)); }
    let best = -1e9, bx = 0, bz = 0; for (let n = 0; n < 384; n++) {
      const ox = ((n * 0.7548776662) % 1) * TILE, oz = ((n * 0.5698402909) % 1) * TILE; let s = 0;
      for (let a = 0; a < 13; a++) { const q = a ? (a % 2 ? 480 : 240) : 0, x = Math.cos(a * 1.047) * q, z = Math.sin(a * 1.047) * q; for (const y of [BASE + 60, BASE + 220]) { const t = y / Math.max(0.12, sun.y); s -= Math.max(0, inside(ox + x + sun.x * t, oz + z + sun.z * t, y) + 60) * (a ? 0.6 : 1.4); } }
      if (y0 > BASE) for (let k = 0; k < way.length; k += 3) for (let a = 0; a < 5; a++) s -= Math.max(0, inside(ox + way[k] + (a ? Math.cos(a * 1.571) * 130 : 0), oz + way[k + 2] + (a ? Math.sin(a * 1.571) * 130 : 0), way[k + 1]) + 50) * 2;
      // But not an empty sky: there should be something to see on both sides.
      let some = 0; for (let a = 0; a < 16; a++) if (inside(ox + way[9] + Math.cos(a * 0.3927) * 900, oz + way[11] + Math.sin(a * 0.3927) * 900, BASE + 90) > 0) some++; s += Math.min(some, 8) * 40; if (s > best) { best = s; bx = ox; bz = oz; }
    }
    A.set(1 / TILE, 0, bx / TILE, bz / TILE);
  };

  /** The clouds have not been laid out for this flight yet. */
  let due = true;
  return {
    object,
    *load(l: PlaceLayout) { due = true; setTown(l.bounds); B.set(BASE, 1 / TALL, 0, 1); yield* pick(Math.min(1, PRESETS[l.def.light].clouds * 1.5)); arrange(l, 0, BASE + 250, 1300); yield* sunlit(shape, sunVector(PRESETS[l.def.light]), B.z, shade); lit.needsUpdate = true; },
    reset() { due = true; },
    update(f: FrameCtx) {
      const on = f.sim.world === 'city'; object.visible = on; if (!on) return; const h = realHeight(f.sim), p = f.sim.rocket.pos;
      if (due) { due = false; if (f.sim.sinceImpact < 0) { arrange(f.sim.layout, p[0], p[1], p[2]); for (const g of onLight) g(light.now); } } // out of the way that this ship takes
      dome.visible = past(h, LOOK.sky) > 0; uThere.value = past(h, LOOK.cumulus); veil.visible = B.w > 0.5 && uThere.value > 0; uGround.value.fromArray(light.now.ground);
    },
  };
}

/** All three from one picture: 32 floors of cumulus in four rows of eight, below them the cirrus and 32 small floors of fine noise. Taken apart in sixteen strips with a breath after each, because somebody is flying meanwhile. */
async function pictures(): Promise<{ shape: Uint8Array<ArrayBuffer>; small: Uint8Array<ArrayBuffer>; cirrus: Uint8Array<ArrayBuffer> }> {
  const { data } = await load(url), all = new Uint32Array(data.buffer), shape = new Uint8Array(128 * 128 * 32), small = new Uint8Array(32 ** 3), cirrus = new Uint8Array(512 * 512);
  for (let r = 0; r < 1024; r++) {
    if (r % 64 === 0) await new Promise((go) => { setTimeout(go); });
    cut(r, all, r * 1024, shape, small, cirrus);
  }
  return { shape, small, cirrus };
}
/** Row r of the picture; what is stored is the lowest byte of a pixel, red. */
function cut(r: number, p: Uint32Array, at: number, shape: Uint8Array, small: Uint8Array, cirrus: Uint8Array): void {
  if (r < 512) { for (let k = 0; k < 8; k++, at += 128) { const to = (((r >> 7) * 8 + k) * 128 + (r & 127)) * 128; for (let i = 0; i < 128; i++) shape[to + i] = p[at + i]; } return; }
  const q = r - 512; for (let i = 0; i < 512; i++) cirrus[q * 512 + i] = p[at + i]; if (q > 127) return; at += 512;
  for (let k = 0; k < 8; k++, at += 32) { const to = (((q >> 5) * 8 + k) * 32 + (q & 31)) * 32; for (let i = 0; i < 32; i++) small[to + i] = p[at + i]; }
}
