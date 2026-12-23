/**
 * Sky of a place: sun, high thin clouds, stars for the evening, and a broken layer of cumulus between 1,250 and 1,850 m that one can look up to, look
 * along and fall through. The cumulus is a tile of distances (bake/sky.py), so a ray jumps through clear air and only works where there is a cloud; fine
 * billows eat into its skin, and how much sun reaches every part of it is worked out once per light. It is marched at a quarter of the size
 * into a picture of its own and laid over the scene as the first of the effects.
 * Two programs: `sky` (dome and that overlay), `sky clouds` (sunlight in the tile, the march).
 */
import * as THREE from 'three';
import type { PlaceLayout } from '../../types.ts';
import { AIR, AIR_GLSL, CLOUD_GLSL, CODE_GLSL, LIGHT, light, onLight, PRESETS, setTown, sunVector } from '../light/index.ts';
import type { FrameCtx, PlaceModule, StageCtx } from '../module.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending, LAYER_FX } from '../passes.ts';
import url from './sky.webp?url';

const TILE = 6144, BASE = 1250, TALL = 600, FLOORS = 16;
const VERT = /* glsl */ `varying vec3 vD; varying vec2 vQ; varying float vHere; uniform float uVeil; ${AIR_GLSL}${CLOUD_GLSL}
void main() { vQ = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); vD = transpose(mat3(viewMatrix)) * vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0); vHere = uVeil > 0.5 && uCloudB.w > 0.5 ? smoothstep(10.0, 60.0, rudCloudIn(cameraPosition)) * 0.03 : 0.0; }`;
const FRAG = /* glsl */ `varying vec3 vD; varying vec2 vQ; varying float vHere; uniform float uVeil; uniform sampler2D tHigh, tClouds; ${AIR_GLSL}${CLOUD_GLSL}${CODE_GLSL}${DEPTH_GLSL}uniform vec4 uPlanet; uniform float uTime;
float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
void main() {
  float len = length(vD); vec3 d = vD / len;
  if (uVeil > 0.5) { // the cumulus over the scene: behind whatever stands in front of the layer; what is near and inside a cloud with us fades into it
    vec4 c = texture2D(tClouds, vQ); float z = rudSceneZ() * len, gap = cameraPosition.y < uCloudB.x ? (uCloudB.x - cameraPosition.y) / max(d.y, 1e-3) : max(cameraPosition.y - uCloudB.x - 1.0 / uCloudB.y, 0.0) / max(-d.y, 1e-3);
    if (z < 160.0) { float a = 1.0 - exp(-vHere * z); gl_FragColor = vec4(c.rgb / max(c.a, 0.02), 1.0) * a; } else gl_FragColor = c * smoothstep(gap * 0.98, gap * 1.0 + 1.0, z); return; }
  vec3 c = rudSky(d); float s = dot(d, uSunDir), up = max(d.y, 0.0);
  if (uAir.z > 0.3 && d.y > 0.0) { // stars, and the glow of a town over its roofs
    vec3 q = d * 210.0, i = floor(q), o = vec3(h31(i), h31(i + 7.1), h31(i + 13.7)); float m = h31(i + 3.3), r = length(fract(q) - 0.2 - 0.6 * o); c += mix(vec3(1.0, 0.8, 0.6), vec3(0.75, 0.85, 1.0), o.x) * (step(0.986, m) * smoothstep(0.17, 0.05, r) * (0.05 + 1.3 * pow(o.y, 9.0)) * smoothstep(0.04, 0.4, up) * smoothstep(0.3, 1.0, uAir.z));
    c += vec3(0.10, 0.062, 0.034) * uAir.z * exp(-up * 9.0); }
  if (d.y > 0.02) { vec2 p = d.xz / (d.y + 0.10); float k = smoothstep(0.02, 0.22, d.y), t = texture2D(tHigh, p * 0.105 + 0.13).r * 0.75 + texture2D(tHigh, p.yx * 0.29 + 0.41).r * texture2D(tHigh, p * 0.105 + 0.13).r * 0.9; // cirrus: ice, lets the sun through and glows around it
    float g = max(s, 0.0); c = mix(c, c * 0.35 + uSunColor * (0.13 + 0.10 * pow(g, 12.0)) + uSky[1] * 0.2, clamp(t * k * 0.75, 0.0, 0.8)); }
  c += uSunColor * (smoothstep(0.999955, 0.99998, s) * 34.0 + exp((s - 1.0) * 5200.0) * 0.35) * step(-0.01, d.y); // the disc, half a degree across, and the bright haze right around it
  if (uPlanet.w > 0.5) { vec4 k = rudCloudFlat(cameraPosition.xz, d); c = c * (1.0 - k.a) + k.rgb; }
  gl_FragColor = vec4(rudEncode(c), 1.0);
}`;
const CLOUDS = /* glsl */ `precision highp float; precision highp int; ${AIR_GLSL}${CLOUD_GLSL} in vec2 vP; out vec4 oC;
uniform sampler3D tFine, tLit; uniform float uMode, uFloor; uniform vec3 uCam, uGround; uniform mat4 uRay; uniform vec4 uSH0;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float fine(vec3 p) { return textureLod(tFine, p, 0.0).r; }
void main() {
  if (uMode < 0.5) { // one floor of the tile: how much cloud lies between here and the sun
    vec3 p = vec3((vP.x * 0.5 + 0.5 - uCloudA.z) / uCloudA.x, uCloudB.x + uFloor / uCloudB.y, (vP.y * 0.5 + 0.5 - uCloudA.w) / uCloudA.x); float s = 22.0, sum = 0.0, t = 12.0;
    for (int i = 0; i < 12; i++) { vec3 q = p + uSunDir * t; if (q.y > uCloudB.x + 1.0 / uCloudB.y) break; sum += smoothstep(-6.0, 34.0, rudCloudIn(q) - 14.0) * s * step(uCloudB.x, q.y); t += s; s *= 1.28; }
    oC = vec4(sum, 0.0, 0.0, 1.0); return; }
  vec3 d = normalize((uRay * vec4(vP, 1.0, 1.0)).xyz); float top = uCloudB.x + 1.0 / uCloudB.y, a = (uCloudB.x - uCam.y) / d.y, b = (top - uCam.y) / d.y, t0 = max(min(a, b), 0.0), t1 = min(max(a, b), 15000.0); oC = vec4(0.0);
  if (uCam.y > uCloudB.x && uCam.y < top) { t0 = 0.0; if (abs(d.y) < 1e-3) t1 = 15000.0; } if (t1 <= t0 || t0 > 14000.0) return;
  float t = t0 + ign(gl_FragCoord.xy) * (8.0 + t0 * 0.004), T = 1.0, far = 0.0, w = 0.0, g = dot(d, uSunDir); vec3 L = vec3(0.0), up = vec3(uSH0.rgb);
  // Forward peak for silver linings, a little back scatter, and two weaker, wider copies that stand for light that has been scattered several times (Wrenninge 2013).
  #define HG(k) ((1.0 - (k) * (k)) / pow(1.0 + (k) * (k) - 2.0 * (k) * g, 1.5) * 0.0796)
  vec3 ph = vec3(mix(HG(0.78), HG(-0.25), 0.35), mix(HG(0.42), HG(-0.15), 0.4) * 0.72, 0.0796 * 0.62);
  for (int i = 0; i < 72; i++) {
    if (t > t1 || T < 0.015) break; vec3 p = uCam + d * t; float m = rudCloudIn(p), least = 9.0 + t * 0.0045; if (m < -4.0) { t += max(-m * 0.8, least); continue; }
    float h = clamp((p.y - uCloudB.x) * uCloudB.y, 0.0, 1.0), near = smoothstep(9000.0, 2500.0, t), f = fine(p / 330.0); f = mix(0.55, f, 0.35 + 0.65 * near); if (near > 0.0) f = mix(f, fine(p / 97.0 + 0.37), 0.34 * near);
    float den = smoothstep(0.0, 26.0, m - (1.0 - f) * mix(30.0, 92.0, min(h * 3.0, 1.0)) + 6.0);
    if (den > 0.0) {
      float od = den * 0.055 * least, k = 1.0 - exp(-od), sh = textureLod(tLit, vec3(p.xz * uCloudA.x + uCloudA.zw, h), 0.0).r * 0.030 + den * 0.5; vec3 e = exp(-sh * vec3(1.0, 0.32, 0.085));
      vec3 c = uSunColor * (dot(e, ph) * 5.0) + up * mix(0.34, 1.0, h) * 0.30 + uGround * (1.0 - h) * 0.55; L += T * k * c; far += T * k * t; w += T * k; T *= 1.0 - k; }
    t += least; }
  if (w < 0.004) return; float al = 1.0 - T; al = smoothstep(0.0, 0.97, al); vec3 c = L / w; far /= w; oC = vec4(rudFog(c, uCam + d * far, uCam, 0.8), 1.0) * al * smoothstep(14500.0, 9000.0, far);
}`;

export async function createSky({ renderer: r }: StageCtx): Promise<PlaceModule> {
  const volume = (n: number, f: number, data: Uint8Array): THREE.Data3DTexture => { const t = new THREE.Data3DTexture(data, n, n, f); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  const px = await pixels(), cut = (n: number, f: number, x0: number, y0: number): Uint8Array => { const o = new Uint8Array(n * n * f); for (let k = 0; k < f; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) o[(k * n + j) * n + i] = px[((y0 + Math.floor(k / 8) * n + j) * 1024 + x0 + (k % 8) * n + i) * 4]; return o; };
  const shape = cut(128, 32, 0, 0), tile = volume(128, 32, shape), fine = volume(32, 32, cut(32, 32, 512, 512)); fine.wrapR = THREE.RepeatWrapping;
  const high = (() => { const o = new Uint8Array(512 * 512); for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) o[j * 512 + i] = px[((512 + j) * 1024 + i) * 4]; const t = new THREE.DataTexture(o, 512, 512, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; })();
  const half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false } as const;
  const lit = new THREE.WebGL3DRenderTarget(128, 128, FLOORS, half); lit.texture.wrapS = lit.texture.wrapT = THREE.RepeatWrapping; const pic = new THREE.WebGLRenderTarget(4, 4, half);
  const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), view = new THREE.Camera(), u = <T>(value: T) => ({ value }), size = new THREE.Vector2();
  const both = { ...LIGHT, ...DEPTH_UNIFORMS, tHigh: u(high), tClouds: u(pic.texture) };
  const dome = new THREE.Mesh(tri, new THREE.ShaderMaterial({ name: 'sky', vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...both, uVeil: u(0) }, depthWrite: false, toneMapped: false })); dome.material.userData.encoded = true; dome.renderOrder = 1000; // last of the opaque things: only where nothing else is
  const veil = new THREE.Mesh(tri, new THREE.ShaderMaterial({ name: 'sky', vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...both, uVeil: u(1) }, toneMapped: false })); fxBlending(veil.material); veil.layers.set(LAYER_FX); veil.renderOrder = -1000;
  for (const m of [dome, veil]) { m.frustumCulled = false; m.matrixAutoUpdate = false; }
  const mat = new THREE.RawShaderMaterial({ name: 'sky clouds', glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; out vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: CLOUDS, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    uniforms: { ...AIR, tCloud: LIGHT.tCloud, uCloudA: LIGHT.uCloudA, uCloudB: LIGHT.uCloudB, tFine: u(fine), tLit: u<THREE.Texture>(lit.texture), uMode: u(0), uFloor: u(0), uCam: u(new THREE.Vector3()), uGround: u(new THREE.Vector3()), uRay: u(new THREE.Matrix4()), uSH0: u(new THREE.Vector4()) } }), quad = new THREE.Mesh(tri, mat); quad.frustumCulled = false; quad.name = 'sky clouds';
  const object = new THREE.Group(); object.name = 'sky'; object.add(dome, veil); LIGHT.tCloud.value = tile;
  const draw = (to: THREE.WebGLRenderTarget, layer = 0): void => { const was = r.getRenderTarget(); mat.uniformsNeedUpdate = true; r.setRenderTarget(to, layer); r.render(quad, view); r.setRenderTarget(was); };
  const U = mat.uniforms, B = LIGHT.uCloudB.value, A = LIGHT.uCloudA.value; let floor = FLOORS, preset = '', dirty = true;
  const bake = (): boolean => { if (floor >= FLOORS) return false; U.uMode.value = 0; U.uFloor.value = (floor + 0.5) / FLOORS; U.tLit.value = null; draw(lit, floor++); U.tLit.value = lit.texture; return true; };
  onLight.push(() => { dirty = true; });

  /** Lays the tile so that the sun stands free over the town, and so does the hole through which one falls into it. */
  const arrange = (l: PlaceLayout): void => {
    const p = PRESETS[l.def.light], sun = sunVector(p), grow = B.z, inside = (x: number, z: number, y: number): number => { const i = ((Math.floor(x / TILE * 128) % 128) + 128) % 128, j = ((Math.floor(z / TILE * 128) % 128) + 128) % 128, k = Math.min(31, Math.max(0, Math.floor((y - BASE) / TALL * 32))); return (shape[(k * 128 + j) * 128 + i] / 255 - 0.5) * 320 + grow; };
    let best = -1e9, bx = 0, bz = 0; for (let n = 0; n < 256; n++) {
      const ox = ((n * 0.7548776662) % 1) * TILE, oz = ((n * 0.5698402909) % 1) * TILE; let s = 0;
      for (let a = 0; a < 13; a++) { const q = a ? (a % 2 ? 480 : 240) : 0, x = Math.cos(a * 1.047) * q, z = Math.sin(a * 1.047) * q; for (const y of [BASE + 60, BASE + 220]) { const t = y / Math.max(0.12, sun.y); s -= Math.max(0, inside(ox + x + sun.x * t, oz + z + sun.z * t, y) + 60) * (a ? 0.6 : 1.4); s -= Math.max(0, inside(ox + x, oz + z, y) + 40) * 0.8; } }
      // But not an empty sky: there should be something to see around the hole.
      let some = 0; for (let a = 0; a < 16; a++) if (inside(ox + Math.cos(a * 0.3927) * 1500, oz + Math.sin(a * 0.3927) * 1500, BASE + 90) > 0) some++; s += Math.min(some, 7) * 30; if (s > best) { best = s; bx = ox; bz = oz; }
    }
    A.set(1 / TILE, 0, bx / TILE, bz / TILE);
  };

  return {
    object,
    *load(l: PlaceLayout) { setTown(l.bounds); preset = l.def.light; B.set(BASE, 1 / TALL, (PRESETS[l.def.light].clouds - 0.4) * 150, 1); yield; arrange(l); yield; floor = 0; dirty = false; while (bake()) yield; },
    update(f: FrameCtx) {
      const on = f.sim.world === 'city'; object.visible = on; if (!on) return; if (dirty) { dirty = false; floor = 0; } bake();
      const c = f.camera, s = LIGHT.uSH.value, p = light.now, day = Math.max(LIGHT.uSunDir.value.y, 0), n = LIGHT.uSunColor.value; void preset; veil.visible = B.w > 0.5; if (!veil.visible) return;
      size.copy(DEPTH_UNIFORMS.uFxSize.value).multiplyScalar(0.5).round(); if (pic.width !== size.x || pic.height !== size.y) pic.setSize(Math.max(1, size.x), Math.max(1, size.y));
      c.updateMatrixWorld(); U.uMode.value = 1; U.uCam.value.setFromMatrixPosition(c.matrixWorld); const m = c.projectionMatrix.elements, w = c.matrixWorld.elements, k = U.uRay.value as THREE.Matrix4; k.set(w[0] / m[0], w[4] / m[5], -w[8], 0, w[1] / m[0], w[5] / m[5], -w[9], 0, w[2] / m[0], w[6] / m[5], -w[10], 0, 0, 0, 0, 1);
      U.uSH0.value.set(s[0].x + s[1].x - s[6].x - s[8].x, s[0].y + s[1].y - s[6].y - s[8].y, s[0].z + s[1].z - s[6].z - s[8].z, 0); U.uGround.value.set(p.ground[0] * n.r * day, p.ground[1] * n.g * day, p.ground[2] * n.b * day); draw(pic);
    },
  };
}

async function pixels(): Promise<Uint8ClampedArray> { const b = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none' }), c = new OffscreenCanvas(1024, 1024), g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(b, 0, 0); b.close(); return g.getImageData(0, 0, 1024, 1024).data; }
