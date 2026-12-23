/** Textures drawn once on the GPU at load: nothing to download, sharp at any quality tier. */
import * as THREE from 'three';
import type { Easel } from '../../boot/warm.ts';
import { HASH, lcg, SUN_AZ } from './common.ts';

const FULL = 'varying vec2 vQ; void main() { vQ = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const triangle = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); return g; };
const target = (n: number, type: THREE.TextureDataType, mips: boolean) => { const t = new THREE.WebGLRenderTarget(n, n, { type, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); return t; };

/** Render something into something without disturbing whoever is using the renderer. */
export function offscreen(r: THREE.WebGLRenderer, t: THREE.WebGLRenderTarget, scene: THREE.Object3D, cam: THREE.Camera, clear: number | null = 0, color = new THREE.Color(0, 0, 0)): void {
  const was = r.getRenderTarget(), auto = r.autoClear, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), shadows = r.shadowMap.enabled; r.shadowMap.enabled = false;
  r.autoClear = false; r.setRenderTarget(t); if (clear !== null) { r.setClearColor(color, clear); r.clear(true, true, false); } r.render(scene, cam);
  r.setRenderTarget(was); r.autoClear = auto; r.setClearColor(cc, ca); r.shadowMap.enabled = shadows;
}

/**
 * Something painted once, into a picture of its own. Whoever builds programs ahead finds it by `stand`, a mesh nobody ever sees, and does the painting while he is at it (Easel in boot/warm.ts): otherwise all these
 * programs would be compiled in the first frame on the Moon. If nobody came by, do() paints then. brief: nobody paints with it again, over() throws it away.
 */
export class Once {
  readonly stand: THREE.Mesh; private done = false;
  constructor(name: string, scene: THREE.Scene, camera: THREE.Camera, into: THREE.WebGLRenderTarget, like: THREE.Mesh, private readonly paint: (r: THREE.WebGLRenderer) => void, private readonly brief = false) {
    const s = (this.stand = new THREE.Mesh(like.geometry, like.material)); s.visible = false; s.layers.set(31); s.name = name; s.userData.easel = { scene, camera, into, dab: (r) => this.do(r) } satisfies Easel;
  }
  do(r: THREE.WebGLRenderer): void { if (this.done) return; this.done = true; this.paint(r); }
  over(): void { const s = this.stand; s.removeFromParent(); if (this.brief) { s.geometry.dispose(); (s.material as THREE.Material).dispose(); } }
}

/** A tileable crater field following the real size law (halve the size, quadruple the number), a few of them fresh, most of them worn. */
export function bakeCraters(N: number): { map: THREE.Texture; work: Once[] } {
  const rnd = lcg(31337), a: number[] = [], put = (x: number, y: number, R: number, fresh: number, kind: number) => { const e = R * 2.4; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (x + i + e > 0 && x + i - e < 1 && y + j + e > 0 && y + j - e < 1) a.push(x + i, y + j, R, fresh + kind * 2); };
  for (let R0 = 0.105; R0 > 2.2 / N; R0 *= 0.5) { const n = Math.min(5200, Math.round(0.085 / (R0 * R0))); for (let k = 0; k < n; k++) put(rnd(), rnd(), R0 * (0.62 + 0.76 * rnd()), 0.14 + 0.84 * rnd() ** 3.2, 0); }
  for (let k = 0; k < 1500; k++) put(rnd(), rnd(), 0.0016 + 0.0050 * rnd() ** 4, rnd() * 0.99, 1); // stones
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(a), 4)); g.instanceCount = a.length / 4;
  const pits = new THREE.Mesh(g, new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false,
    vertexShader: 'attribute vec4 aC; varying vec2 vQ; varying vec3 vK; void main() { vQ = position.xy * 2.4; vK = vec3(aC.z, mod(aC.w, 2.0), floor(aC.w * 0.5)); gl_Position = vec4((aC.xy + position.xy * 2.4 * aC.z) * 2.0 - 1.0, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `varying vec2 vQ; varying vec3 vK; void main() { float d = length(vQ), h, al = 0.0, f = vK.y;
      if (vK.z > 0.5) { h = max(0.0, 1.0 - d * d * 1.2); h = sqrt(h) * vK.x * (0.7 + 0.6 * f); al = 0.22 * step(0.05, h / vK.x); }
      else { float soft = mix(2.0, 3.4, f), in1 = -0.36 + 0.46 * pow(min(d, 1.0), soft), out1 = 0.10 * pow(max(d, 1.0), -3.6); h = (d < 1.0 ? in1 : out1) * vK.x * (0.15 + 0.85 * f) * smoothstep(2.4, 1.7, d); al = f * f * f * (0.55 * exp(-abs(d - 0.95) * 2.4) + 0.2) * smoothstep(2.4, 1.2, d); }
      gl_FragColor = vec4(h, al, 0.0, 0.0); }` }));
  pits.frustumCulled = false; const s = new THREE.Scene(), s2 = new THREE.Scene(), cam = new THREE.Camera(); s.add(pits); const height = target(N, THREE.HalfFloatType, false);
  const out = target(N, THREE.HalfFloatType, true), m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tH: { value: height.texture }, uA: { value: SUN_AZ } }, vertexShader: FULL, fragmentShader: /* glsl */ `${HASH} varying vec2 vQ; uniform sampler2D tH; uniform vec2 uA;
      float H(vec2 p) { return texture2D(tH, p).r; }
      void main() { float e = ${(1 / N).toFixed(8)}; vec2 c = texture2D(tH, vQ).rg; vec2 g = vec2(H(vQ + vec2(e, 0.0)) - H(vQ - vec2(e, 0.0)), H(vQ + vec2(0.0, e)) - H(vQ - vec2(0.0, e))) / (2.0 * e);
        float T = -0.3, t = e * 1.5; for (int i = 0; i < 40; i++) { T = max(T, (H(vQ + uA * t) - c.r) / t); t = t * 1.13 + e * 0.35; if (t > 0.24) break; }
        gl_FragColor = vec4(g, T, c.g + (h21(vQ * 977.0) - 0.5) * 0.14); }` });
  const all = new THREE.Mesh(triangle(), m); all.frustumCulled = false; s2.add(all);
  return { map: out.texture, work: [new Once('craters', s, cam, height, pits, (r) => offscreen(r, height, s, cam), true), new Once('slopes', s2, cam, out, all, (r) => { offscreen(r, out, s2, cam); height.dispose(); }, true)] };
}

/** Cell walls at two scales, a hash per cell, and soft noise: streets, cracks, carapace plates and dust all read from this. */
export function bakeCells(N: number): { map: THREE.Texture; work: Once[] } {
  const out = target(N, THREE.UnsignedByteType, true), s = new THREE.Scene(), m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, vertexShader: FULL, fragmentShader: /* glsl */ `${HASH} varying vec2 vQ;
      vec2 cell(vec2 p, float n) { p *= n; vec2 i = floor(p), f = fract(p), mr = vec2(0.0), mg = vec2(0.0); float md = 9.0; // Quilez: exact distance to the border
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), q = mod(i + g, n), o = vec2(h21(q + 3.1), h21(q + 47.7)) * 0.86 + 0.07, d = g + o - f; float l = dot(d, d); if (l < md) { md = l; mr = d; mg = g; } }
        md = 9.0; for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 g = mg + vec2(x, y), q = mod(i + g, n), o = vec2(h21(q + 3.1), h21(q + 47.7)) * 0.86 + 0.07, d = g + o - f; if (dot(mr - d, mr - d) > 1e-5) md = min(md, dot(0.5 * (mr + d), normalize(d - mr))); }
        return vec2(md, h21(mod(i + mg, n) + 9.0)); }
      float vn(vec2 p, float n) { p *= n; vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(h21(mod(i, n)), h21(mod(i + vec2(1, 0), n)), f.x), mix(h21(mod(i + vec2(0, 1), n)), h21(mod(i + 1.0, n)), f.x), f.y); }
      void main() { vec2 w = vec2(vn(vQ, 6.0), vn(vQ + 0.37, 6.0)) - 0.5; vec2 a = cell(vQ + w * 0.05, 5.0); float b = cell(vQ + w * 0.02, 17.0).x, n = 0.0, k = 0.5; for (float f = 5.0; f < 170.0; f *= 2.0) { n += k * vn(vQ + f * 0.013, f); k *= 0.55; }
        gl_FragColor = vec4(min(a.x * 1.4, 1.0), a.y, clamp((n / 1.09 - 0.5) * 1.7 + 0.5, 0.0, 1.0), min(b * 1.4, 1.0)); }` });
  const q = new THREE.Mesh(triangle(), m); q.frustumCulled = false; s.add(q); const cam = new THREE.Camera(); return { map: out.texture, work: [new Once('cells', s, cam, out, q, (r) => offscreen(r, out, s, cam), true)] };
}
