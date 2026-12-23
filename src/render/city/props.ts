/**
 * About 1340 pieces of street furniture: instanced per type with LODs, one draw for every lamp halo, signal glow and their reflections in the wet
 * road, and a small cosmetic rigid-body sim for whatever gets knocked over. (Hydrant jets are drawn by fx, wet patches by ground.ts.)
 */
import * as THREE from 'three';
import { SIM_DT } from '../../config.ts';
import { hash2 } from '../../sim/rng.ts';
import type { CityLayout, PropType, Quality, SimEvent } from '../../types.ts';
import { ENV_UNIFORMS, SUN_DIR } from '../env.ts';
import { makeSurfMaterial, type ModelLibrary } from '../models/index.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, LAYER_FX, fxBlending } from '../passes.ts';
import { Culler, cityMaps, lampColor } from './ground.ts';
import { FOG_T_GLSL } from './terrain.ts';
import { Bucket, STREAK_GLSL } from './traffic.ts';

/** Height, contact radius when lying down, and how far away the model is worth drawing at all. */
const SHAPE: Record<PropType, { h: number; r: number; far: number }> = {
  lamp: { h: 8.6, r: 0.2, far: 420 }, tree: { h: 7.4, r: 1.5, far: 2200 }, palm: { h: 9, r: 1.0, far: 1600 }, signal: { h: 8, r: 0.3, far: 420 }, hydrant: { h: 0.8, r: 0.18, far: 110 }, hotdog: { h: 2.3, r: 0.85, far: 300 }, mailbox: { h: 1.15, r: 0.28, far: 150 }, bench: { h: 0.9, r: 0.35, far: 170 },
  meter: { h: 1.4, r: 0.08, far: 110 }, trash: { h: 0.9, r: 0.28, far: 130 }, tubeman: { h: 6.6, r: 0.4, far: 800 }, umbrella: { h: 2.5, r: 0.7, far: 320 }, portapotty: { h: 2.5, r: 0.6, far: 300 }, billboardpost: { h: 3, r: 0.35, far: 350 }, planter: { h: 0.9, r: 0.4, far: 150 }, scooter: { h: 1.1, r: 0.15, far: 110 },
};
const LOD0: Record<Quality['tier'], number> = { low: 15, medium: 38, high: 60, ultra: 90 }, LOD1: typeof LOD0 = { low: 60, medium: 140, high: 200, ultra: 320 };
/** 8 s cycle from city.ts: north-south platoons cross in the first four seconds, east-west in the last four. */
const SIGNAL_GLSL = /* glsl */ `
uniform float uCycle;
vec3 signalOn(bool ew) { float t = mod(uCycle + (ew ? 4.0 : 0.0), 8.0); return vec3(step(4.0, t), step(3.15, t) * step(t, 4.0), step(t, 3.15)); } // red, amber, green
const vec3 SIG_R = vec3(1.0, 0.045, 0.02), SIG_A = vec3(1.0, 0.36, 0.02), SIG_G = vec3(0.03, 1.0, 0.42);
`;
const enum K { Plain, Lamp, Signal, Foliage, Tube }
const KIND: Partial<Record<PropType, K>> = { lamp: K.Lamp, signal: K.Signal, tree: K.Foliage, palm: K.Foliage, tubeman: K.Tube };
/** Shared by the visible and the shadow pass. aState: x = dead or alive (1 = standing), z = lights on, w = seed. */
const MOVE_GLSL = /* glsl */ `
uniform float uKind, uWind;
vec3 propMove(vec3 p, vec4 st) {
  float s = st.w * 40.0, live = 1.0 - st.x;
  if (uKind == 3.0) { // trees lean with the gusts, leaves flutter
    float k = smoothstep(1.5, 8.0, p.y), g = sin(uWind * 0.55 + s) * 0.6 + sin(uWind * 1.27 + s * 1.7) * 0.4; p.x += k * live * (0.10 + 0.13 * g); p.z += k * live * 0.09 * sin(uWind * 0.8 + s * 2.3);
    p += smoothstep(2.4, 3.6, p.y) * 0.028 * sin(uWind * vec3(3.1, 2.3, 2.7) + p.yzx * 2.7 + s);
  } else if (uKind == 4.0) { // inflatable tube man: a travelling wave up the body, flailing arms, sudden folds
    float y = max(p.y - 0.7, 0.0), h = y / 5.8, fold = smoothstep(0.55, 0.95, sin(uWind * 1.1 + s)) * live, arm = smoothstep(0.35, 1.5, abs(p.x)) * smoothstep(3.6, 4.4, p.y);
    float a = live * h * (0.45 * sin(uWind * 3.4 - y * 0.9 + s) + 0.32 * sin(uWind * 5.7 - y * 1.7)) + fold * h * h * 1.1, b = live * h * (0.35 * sin(uWind * 2.7 - y * 1.1 + s * 2.0) + fold * 0.8 * h);
    p.y += arm * live * sin(uWind * 8.3 + p.x * 1.8 + s) * 0.55; p.z += arm * live * sin(uWind * 7.1 + p.x * 2.4) * 0.5; p.x += y * sin(a) * 0.8; p.z += y * sin(b) * 0.8; p.y -= y * (2.0 - cos(a) - cos(b)) * 0.6; if (st.x > 0.5) p.y = mix(p.y, 0.7 + y * 0.8, 0.7);
  }
  return p;
}`;

function propMaterials(kind: K, u: { uCycle: THREE.IUniform; uWind: THREE.IUniform }) {
  const mat = makeSurfMaterial({ crumple: true, instancedPaint: true }), base = mat.onBeforeCompile, uKind = { value: kind as number };
  mat.customProgramCacheKey = () => 'prop';
  mat.onBeforeCompile = (s, r) => {
    base.call(mat, s, r); Object.assign(s.uniforms, u, { uKind });
    // props are not crumpled: aState.x means "knocked over" here
    s.vertexShader = s.vertexShader.replace('#include <uv_pars_vertex>', `#include <uv_pars_vertex>\n${MOVE_GLSL}\nvarying vec3 vPTint;`).replace('vec3 transformed = rudCrumple(position, vRState.x, vRState.w, uFeature);', 'vec3 transformed = propMove(position, aState); vPTint = instanceColor.rgb; vRState.xy = vec2(0.0, vRState.y);');
    s.fragmentShader = s.fragmentShader.replace('#include <uv_pars_fragment>', `#include <uv_pars_fragment>\nuniform float uKind; varying vec3 vPTint;\n${SIGNAL_GLSL}`).replace('totalEmissiveRadiance += rEmit;', /* glsl */ `
      if (uKind == 1.0) rEmit *= vPTint * (0.02 + 0.98 * rLit) * 1.25;
      else if (uKind == 3.0) { diffuseColor.rgb *= vPTint; }
      else { rEmit *= 0.02 + 0.98 * rLit; }
      if (uKind == 2.0) { // three heads; the lens under this pixel decides which lamp it belongs to
        bool side = vRObj.y < 4.5; vec2 q = side ? vec2(vRObj.z, vRObj.y - 3.5) : vRObj.x < -5.2 ? vec2(vRObj.x + 7.0, vRObj.y - 6.58) : vec2(vRObj.x + 3.5, vRObj.y - 6.45);
        float i = clamp(floor((0.51 - q.y) / 0.34), 0.0, 2.0), d = length(vec2(q.x, q.y - 0.34 + i * 0.34)), lens = smoothstep(0.128, 0.115, d) * (side ? step(vRObj.x, -0.40) * step(2.9, vRObj.y) : step(0.285, vRObj.z));
        if (lens > 0.0) { vec3 on = signalOn(side), c = i < 0.5 ? SIG_R : i < 1.5 ? SIG_A : SIG_G; float k = (i < 0.5 ? on.x : i < 1.5 ? on.y : on.z) * rLit; vec2 led = fract(q / 0.03) - 0.5; rEmit = mix(rEmit, c * (0.03 + 7.0 * k * (0.75 + 0.5 * smoothstep(0.35, 0.2, length(led)))), lens); diffuseColor.rgb = mix(diffuseColor.rgb, c * 0.05, lens); }
      }
      totalEmissiveRadiance += rEmit;`);
  };
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); depth.customProgramCacheKey = () => 'propdepth';
  depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, u, { uKind }); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aState;\n${MOVE_GLSL}`).replace('#include <begin_vertex>', 'vec3 transformed = propMove(position, aState);'); };
  return { mat, depth };
}

/** Distant trees: a lumpy crown (or a few fronds) in the average colours of the real model. */
function farFoliage(src: THREE.BufferGeometry, palm: boolean): THREE.BufferGeometry {
  const sp = src.getAttribute('position'), sc = src.getAttribute('color'), lo = [0, 0, 0, 0], hi = [0, 0, 0, 0], cut = palm ? 6 : 3.2; for (let i = 0; i < sp.count; i++) { const o = sp.getY(i) > cut ? hi : lo; o[0] += sc.getX(i); o[1] += sc.getY(i); o[2] += sc.getZ(i); o[3]++; }
  const P: number[] = [], N: number[] = [], C: number[] = [], S: number[] = [], tri = (v: number[][], n: number[][], c: number[]) => { for (let i = 0; i < 3; i++) { P.push(...v[i]); N.push(...n[i]); C.push(c[0] / (c[3] || 1), c[1] / (c[3] || 1), c[2] / (c[3] || 1), c === hi ? 0.55 + 0.4 * Math.max(0, n[i][1]) : 0.7); S.push(0, 0.8, 0, 0); } };
  const top = palm ? 8 : 3.6, w = palm ? 0.2 : 0.16; for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3, b = a + (Math.PI * 2) / 3, A = [Math.sin(a), 0, Math.cos(a)], B = [Math.sin(b), 0, Math.cos(b)], q = (d: number[], y: number) => [d[0] * w, y, d[2] * w]; tri([q(A, 0), q(B, 0), q(B, top)], [A, B, B], lo); tri([q(A, 0), q(B, top), q(A, top)], [A, B, A], lo); }
  if (palm) for (let i = 0; i < 9; i++) { const a = i * 0.7 + 0.2, s = Math.sin(a), c = Math.cos(a), k = 0.42, u = [0, 1, 0], m = 8.6 + (i % 3) * 0.25; for (const d of [1, -1]) { tri([[0, 8, 0], [s * 1.3 + c * k * d, m, c * 1.3 - s * k * d], [s * 2.5, m - 1.3, c * 2.5]], [u, u, [s * 0.7, 0.7, c * 0.7]], hi); } }
  else for (const [x, y, z, r, h] of [[0, 5.2, 0, 2.25, 2.1], [0.9, 4.6, 0.8, 1.7, 1.4], [-1.0, 4.8, -0.6, 1.6, 1.5]]) { const g = new THREE.IcosahedronGeometry(1, 0), p = g.getAttribute('position'); for (let i = 0; i < p.count; i += 3) { const v = [0, 1, 2].map((j) => [p.getX(i + j), p.getY(i + j), p.getZ(i + j)]); tri(v.map((q) => [x + q[0] * r, y + q[1] * h, z + q[2] * r]), v, hi); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4)); g.setAttribute('aSurf', new THREE.Float32BufferAttribute(S, 4)); return g;
}

/** Halo + wet-road reflection for every lamp and signal head. Static buffers; only `on` ever changes. */
function haloMesh(layout: CityLayout, u: { uCycle: THREE.IUniform }, tFbm: THREE.IUniform) {
  const P: number[] = [], C: number[] = [], D: number[] = [], slots = new Map<number, number[]>(); let n = 0;
  const put = (id: number, x: number, y: number, z: number, r: number, g: number, b: number, kind: number, dx: number, dz: number) => { P.push(x, y, z, 1); C.push(r, g, b, kind); D.push(dx, dz); const s = slots.get(id); if (s) s.push(n); else slots.set(id, [n]); n++; };
  for (const p of layout.props) {
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), at = (lx: number, lz: number): [number, number] => [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
    if (p.type === 'lamp') { const [x, z] = at(2.12, 0), k = lampColor(p.x, p.z, p.id); put(p.id, x, 8.5, z, k[0], k[1], k[2], 0, 0, 0); }
    else if (p.type === 'signal') { for (const [lx, y] of [[-3.5, 6.45], [-7, 6.58]]) { const [x, z] = at(lx, 0.36); put(p.id, x, y, z, 1, 1, 1, 1, s, c); } const [x, z] = at(-0.48, 0); put(p.id, x, 3.5, z, 1, 1, 1, 2, -c, s); }
  }
  const g = new THREE.InstancedBufferGeometry(), V: number[] = [], I: number[] = []; for (let q = 0; q < 2; q++) { for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) V.push(x, y, q); I.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 2, q * 4 + 1, q * 4 + 3); }
  const aP = new THREE.InstancedBufferAttribute(new Float32Array(P), 4); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(I); g.setAttribute('iP', aP); g.setAttribute('iC', new THREE.InstancedBufferAttribute(new Float32Array(C), 4)); g.setAttribute('iD', new THREE.InstancedBufferAttribute(new Float32Array(D), 2)); g.instanceCount = n;
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...ENV_UNIFORMS, ...DEPTH_UNIFORMS, ...u, tFbm },
    vertexShader: /* glsl */ `${FOG_T_GLSL}${SIGNAL_GLSL}
      attribute vec4 iP, iC; attribute vec2 iD; uniform vec2 uFxSize; varying vec2 vQ; varying vec3 vC, vRay; varying float vK, vZ;
      void main() {
        bool mir = position.z > 0.5, lamp = iC.w < 0.5; vec3 p = iP.xyz, c = iC.rgb; float pw = 1.0;
        if (!lamp) { vec3 on = signalOn(iC.w > 1.5); c = SIG_R * on.x + SIG_A * on.y + SIG_G * on.z; p.y += 0.34 * (on.x - on.z); }
        if (mir) p.y = -p.y; vec3 v = cameraPosition - p; float d = length(v); v /= d; if (!lamp) pw = smoothstep(-0.05, 0.5, dot(v.xz, iD) / max(length(v.xz), 0.2));
        float minPx = 1.5, px = projectionMatrix[1][1] * uFxSize.y * 0.5 / max(d, 1.0), r = max(lamp ? 1.15 : 0.62, min(d * (lamp ? 0.0085 : 0.0055), lamp ? 6.5 : 4.5)), grow = max(1.0, minPx / (r * px)); r *= grow;
        vec2 ext = mir ? vec2(r * 0.36 + 0.12, (lamp ? 2.4 : 1.6) + d * 0.045) : vec2(r); vec4 mv = viewMatrix * vec4(p, 1.0); mv.xy += position.xy * ext; mv.z += mir ? 0.0 : 0.3; vec3 wp = (vec4(mv.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;
        float under = lamp ? 0.45 + 0.55 * smoothstep(0.25, -0.35, v.y) : 1.0; // the housing hides the light source from above
        vC = c * iP.w * pw * (mir ? (lamp ? 1.25 : 1.5) * pow(1.0 - clamp(abs(v.y), 0.0, 1.0), 3.0) : (lamp ? 3.1 : 2.3) * under) / (grow * grow * 0.8 + 0.2) * smoothstep(1.0, 6.0, d);
        vC *= rudT(iP.xyz, cameraPosition); vQ = position.xy; vK = mir ? 1.0 : 0.0; vZ = -mv.z; vRay = (wp - cameraPosition) / vZ; gl_Position = dot(vC, vec3(1.0)) < 0.002 || (mir && d > 900.0) ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `${DEPTH_GLSL}${STREAK_GLSL}
      varying vec2 vQ; varying vec3 vC, vRay; varying float vK, vZ; uniform sampler2D tFbm;
      void main() {
        float k, r = dot(vQ, vQ);
        if (vK < 0.5) { if (r > 1.0) discard; k = (exp(-r * 30.0) * 4.0 + exp(-r * 5.5) * 0.35 * (1.0 - r)) * clamp((rudSceneZ() - vZ) / (0.6 + vZ * 0.004) + 1.0, 0.0, 1.0); }
        else { vec3 g = cameraPosition + vRay * rudSceneZ(); vec4 n = texture2D(tFbm, g.xz / 2.1); float pud = smoothstep(0.42, 0.66, texture2D(tFbm, g.xz / 83.0).r * 0.6 + texture2D(tFbm, g.xz / 21.0 + 0.37).g * 0.4), x = vQ.x + (n.r - 0.5) * 0.6; k = exp(-x * x * 5.0) * exp(-vQ.y * vQ.y * 2.4) * smoothstep(1.0, 0.7, abs(vQ.y)) * (0.4 + 0.9 * n.g) * (0.3 + 0.7 * pud) * onGround(vRay, 0.0); }
        gl_FragColor = vec4(vC * k, 0.0);
      }` });
  fxBlending(m); const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.layers.set(LAYER_FX); mesh.renderOrder = -9;
  return { mesh, set(id: number, on: number) { const s = slots.get(id); if (!s) return; for (const i of s) (aP.array as Float32Array)[i * 4 + 3] = on; aP.needsUpdate = true; }, reset() { const a = aP.array as Float32Array; for (let i = 3; i < a.length; i += 4) a[i] = 1; aP.needsUpdate = true; } };
}

/** A knocked prop is a thin rod with a round end: enough to tumble, bounce on its ends, roll and lie down. */
interface Loose { id: number; h: number; r: number; p: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; q: THREE.Quaternion; age: number; rest: boolean; m: THREE.Matrix4 }

export function createProps(layout: CityLayout, models: ModelLibrary, quality: Quality): RenderModule {
  const P = layout.props, N = P.length, object = new THREE.Group(); object.name = 'props'; let q = quality;
  const u = { uCycle: { value: 0 }, uWind: { value: 0 } }, types = [...new Set(P.map((p) => p.type))], sets = new Map<K, ReturnType<typeof propMaterials>>();
  const buckets: Bucket[] = [], distant: (Bucket | null)[] = [], sharp = quality.tier === 'high' || quality.tier === 'ultra', big = types.map((t) => SHAPE[t].h > 2.2);
  types.forEach((t, i) => { const k = KIND[t] ?? K.Plain; let s = sets.get(k); if (!s) sets.set(k, (s = propMaterials(k, u))); const n = P.filter((p) => p.type === t).length; for (const l of [0, 1] as const) { const b = new Bucket(models.prop(t, l), s.mat, n, true, !l || (quality.tier !== 'low' && (t === 'tree' || t === 'palm')), s.depth); b.mesh.name = `${t}@${l}`; buckets.push(b); object.add(b.mesh); }
    const leafy = t === 'tree' || t === 'palm', b = leafy ? new Bucket(farFoliage(models.prop(t, 1), t === 'palm'), s.mat, n, true, sharp, s.depth) : null; if (b) object.add(b.mesh); distant.push(b); });
  const maps = cityMaps(layout, quality), halos = haloMesh(layout, u, maps.uniforms.tFbm); object.add(halos.mesh);

  // static instance data
  const mats = new Float32Array(N * 16), cols = new Float32Array(N * 3).fill(1), kind = new Uint8Array(N), seed = new Float32Array(N), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), T = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  P.forEach((p, i) => {
    M.compose(T.set(p.x, p.y, p.z), Q.setFromAxisAngle(Y, p.yaw), S.setScalar(p.scale)); mats.set(M.elements, i * 16); kind[i] = types.indexOf(p.type); seed[i] = hash2(p.id, 5);
    if (p.type === 'lamp') cols.set(lampColor(p.x, p.z, p.id), i * 3); else if (p.type === 'tree') { const a = seed[i], b = hash2(p.id, 6), warm = b > 0.78 ? 1 : 0; cols.set([0.85 + 0.35 * a + warm * 1.1, 0.85 + 0.3 * b + warm * 0.05, 0.75 + 0.3 * a - warm * 0.3], i * 3); }
  });
  const loose = new Map<number, Loose>(), pool: Loose[] = []; let clock = 0; const order: number[] = [];
  const cull = new Culler(), slope = Math.hypot(SUN_DIR.x, SUN_DIR.z) / SUN_DIR.y, sx = -SUN_DIR.x / Math.hypot(SUN_DIR.x, SUN_DIR.z), sz = -SUN_DIR.z / Math.hypot(SUN_DIR.x, SUN_DIR.z);

  const axis = new THREE.Vector3(), arm = new THREE.Vector3(), vc = new THREE.Vector3(), j = new THREE.Vector3(), dq = new THREE.Quaternion();
  const place = (o: Loose) => { const s = P[o.id].scale; axis.set(0, 1, 0).applyQuaternion(o.q); o.m.compose(T.copy(o.p).addScaledVector(axis, -o.h / 2), o.q, S.setScalar(s)); };
  const step = (o: Loose, dt: number) => {
    o.age += dt; o.v.y -= 9.81 * 1.5 * dt; o.p.addScaledVector(o.v, dt); const w = o.w.length(); if (w > 1e-4) o.q.premultiply(dq.setFromAxisAngle(T.copy(o.w).divideScalar(w), w * dt)).normalize();
    const wet = o.p.z > 456, floor = wet ? -3.4 : 0.02, I = (o.h * o.h) / 12 + 0.4 * o.r * o.r; axis.set(0, 1, 0).applyQuaternion(o.q); let touch = 0;
    for (const s of [-1, 1]) {
      arm.copy(axis).multiplyScalar(s * (o.h / 2 - o.r)); arm.y -= o.r; const y = o.p.y + arm.y - floor; if (y > 0) continue; touch++; o.p.y -= y * 0.6; vc.crossVectors(o.w, arm).add(o.v); if (wet) { o.v.multiplyScalar(0.9); o.w.multiplyScalar(0.9); }
      if (vc.y >= 0) continue; const lever = arm.x * arm.x + arm.z * arm.z, jn = (-(vc.y < -2.5 ? 1.32 : 1) * vc.y) / (1 + lever / I), t = Math.hypot(vc.x, vc.z), jt = t > 1e-3 ? Math.min(jn * 0.55, t / (1 + (arm.y * arm.y + lever) / I)) / t : 0;
      j.set(-vc.x * jt, jn, -vc.z * jt); o.v.add(j); o.w.addScaledVector(vc.crossVectors(arm, j), 1 / I);
    }
    if (touch) { const k = Math.exp(-dt * (touch > 1 ? 3.2 : 0.8)); o.w.multiplyScalar(k); o.v.x *= k; o.v.z *= k; } o.w.clampLength(0, 14);
    if (o.age > 1 && touch && o.v.lengthSq() < 0.12 && o.w.lengthSq() < 0.06 && (Math.abs(axis.y) < 0.25 || o.age > 7)) o.rest = true; if (o.age > 14) o.rest = true;
  };
  const knock = (id: number, vx: number, vy: number, vz: number) => {
    const p = P[id]; if (!p || loose.has(id)) return; const sh = SHAPE[p.type], o = pool.pop() ?? { id: 0, h: 1, r: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3(), q: new THREE.Quaternion(), age: 0, rest: false, m: new THREE.Matrix4() };
    o.id = id; o.h = sh.h * p.scale; o.r = Math.min(sh.r * p.scale, o.h * 0.45); o.age = 0; o.rest = false; o.p.set(p.x, p.y + o.h / 2 + 0.05, p.z); o.q.setFromAxisAngle(Y, p.yaw);
    const h1 = hash2(id, 21) - 0.5, h2 = hash2(id, 22) - 0.5, sp = Math.hypot(vx, vz), lim = Math.min(1, 45 / (sp + 0.01)); o.v.set(vx * lim + h1 * 3, Math.min(26, Math.abs(vy)) + 2 + 2 * (h1 + 0.5), vz * lim + h2 * 3); // hit low: the top falls back towards whatever hit it, or is swept along
    const top = hash2(id, 23) < 0.35 ? -1 : 1, k = Math.min(9, (1.5 + sp * 0.35) / Math.sqrt(o.h)) * top; o.w.set((o.v.z / (sp + 1)) * k + h2, h1 * 5, (-o.v.x / (sp + 1)) * k + h1); loose.set(id, o); order.push(id); halos.set(id, 0); place(o);
  };

  return {
    object,
    update(f: FrameCtx) {
      object.visible = f.phase !== 'orbit' && (f.sim.world ?? 'city') === 'city'; if (!object.visible) return;
      clock += f.dt; u.uWind.value = (u.uWind.value + f.dt) % 3600; u.uCycle.value = (f.sim.time - SIM_DT * (1 - f.alpha) + 8) % 8;
      const h = Math.min(f.dt, 0.05); if (h > 0) for (const id of order) { const o = loose.get(id)!; if (o.rest) continue; const n = h > 0.017 ? 2 : 1; for (let k = 0; k < n; k++) step(o, h / n); place(o); }
      cull.update(f.camera); const near = LOD0[q.tier], middle = LOD1[q.tier], range = q.tier === 'low' ? 0.6 : 1;
      for (let i = 0; i < N; i++) {
        const p = P[i], t = kind[i], sh = SHAPE[p.type], o = loose.get(i); let d: number;
        if (o) d = cull.see(o.p.x, o.p.y, o.p.z, o.h); else { const H = sh.h * p.scale, L = big[t] ? Math.min(H * slope, 60) / 2 : 0; if (cull.see(p.x + sx * L, H / 2, p.z + sz * L, L + H / 2 + 1) < 0) continue; const dx = p.x - cull.x, dy = H / 2 - cull.y, dz = p.z - cull.z; d = Math.sqrt(dx * dx + dy * dy + dz * dz) * cull.zoom; }
        if (d < 0 || d > sh.far * range) continue;
        const B = (d > middle && distant[t]) || buckets[t * 2 + (d > near ? 1 : 0)], n = B.n++, m = B.m, e = n * 16, s = B.s!, c = B.c; if (o) { const E = o.m.elements; for (let k = 0; k < 16; k++) m[e + k] = E[k]; } else { const b = i * 16; for (let k = 0; k < 16; k++) m[e + k] = mats[b + k]; }
        c[n * 3] = cols[i * 3]; c[n * 3 + 1] = cols[i * 3 + 1]; c[n * 3 + 2] = cols[i * 3 + 2]; s[n * 4] = o ? 1 : 0; s[n * 4 + 1] = 0; s[n * 4 + 2] = o ? (o.age < 0.5 && Math.sin(o.age * 70 + i) > 0.2 ? 0.7 : 0) : 1; s[n * 4 + 3] = seed[i];
      }
      for (const b of buckets) b.flush(); for (const b of distant) b?.flush();
    },
    onEvents(ev: readonly SimEvent[], f: FrameCtx) { if ((f.sim.world ?? 'city') === 'city') for (const e of ev) if (e.t === 'prop') knock(e.id, e.vel[0], e.vel[1], e.vel[2]); },
    reset() { for (const o of loose.values()) pool.push(o); loose.clear(); order.length = 0; halos.reset(); },
    setQuality(n) { q = n; },
  };
}
