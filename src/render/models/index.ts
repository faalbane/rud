/**
 * Model library + the one material that draws all of it.
 * Geometry attributes: position, normal, color (linear albedo rgb, a = baked AO), aSurf (paint mask, roughness, metalness, emissive code).
 * Per instance: instanceColor (paint) and, for makeSurfMaterial({crumple:true}), aState (crumple, burnt, lights on, random seed).
 */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { ENV_UNIFORMS, SKY_GLSL } from '../env.ts';
import type { AirborneType, PropType, SatelliteType, VehicleType } from '../../types.ts';

export type DebrisKind = 'slab' | 'rebar' | 'glass' | 'beam' | 'panel' | 'wheel' | 'brick';
export type RooftopKind = 'ac' | 'watertank' | 'antenna' | 'dish' | 'vent' | 'helipad' | 'skylight';
export type ShipPart = 'hab' | 'cargo' | 'drive' | 'hub' | 'spoke' | 'latch';
export interface RocketModel {
  /** Whole intact rocket, nose = -Z, centred on z = 0. */
  body: THREE.BufferGeometry;
  /** Nose, tank, engine section, each centred on its own origin, torn at the cuts. */
  sections: THREE.BufferGeometry[];
  /** Local z of each section's origin on the intact rocket. */
  sectionOffsets: number[];
}
/** All getters return shared geometries: clone() before adding per-instance attributes. */
export interface ModelLibrary {
  vehicle(type: VehicleType, lod: 0 | 1): THREE.BufferGeometry;
  prop(type: PropType, lod: 0 | 1): THREE.BufferGeometry;
  /** r = SatelliteDef.r: a small 'station' is the hotel (a wheel), a big one the truss station. For 'ringship' see shipPart(). */
  satellite(type: SatelliteType, r?: number): THREE.BufferGeometry;
  /** The ring ship comes as a kit, see RingShip in space/ringship.ts. */
  shipPart(part: ShipPart, lod: 0 | 1): THREE.BufferGeometry;
  airborne(type: AirborneType): THREE.BufferGeometry;
  donut(): THREE.BufferGeometry;
  rocket(): RocketModel;
  debris(kind: DebrisKind, variant: 0 | 1 | 2): THREE.BufferGeometry;
  rooftop(kind: RooftopKind): THREE.BufferGeometry;
  craneTop(): THREE.BufferGeometry;
  /** Every mesh by its key, for tools. */
  readonly all: ReadonlyMap<string, THREE.BufferGeometry>;
}

const PACKS = { rocket: 0.2, space: 0.15, orbit: 0.15, city: 0.5 } as const; // file -> share of the progress bar

export async function loadModels(onProgress?: (p: number) => void): Promise<ModelLibrary> {
  await MeshoptDecoder.ready;
  const all = new Map<string, THREE.BufferGeometry>(), done: Record<string, number> = {};
  const extras = new Map<string, { offset?: number }>(); let turn: Promise<void> = Promise.resolve(); // unpacked one at a time
  await Promise.all((Object.keys(PACKS) as (keyof typeof PACKS)[]).map(async (name) => {
    const report = (p: number) => { done[name] = Math.max(done[name] ?? 0, Math.min(p, 1)); onProgress?.(Object.entries(PACKS).reduce((s, [k, w]) => s + w * (done[k] ?? 0), 0)); };
    const load = async (how?: RequestInit): Promise<ArrayBuffer> => {
      const res = await fetch(`${import.meta.env.BASE_URL}assets/models/${name}.glb`, how); if (!res.ok) throw new Error(`models/${name}.glb: HTTP ${res.status}`);
      const size = +(res.headers.get('content-length') ?? 0), chunks: Uint8Array[] = []; let got = 0;
      for (const rd = res.body!.getReader(); ;) { const { done: end, value } = await rd.read(); if (end) break; chunks.push(value); got += value.length; if (size) report(got / size * 0.95); }
      return new Blob(chunks as BlobPart[]).arrayBuffer();
    };
    // A connection that breaks off half-way through counts as well: once more, past the cache.
    const buf = await load().catch(() => load({ cache: 'reload' })); await (turn = turn.then(async () => { parseGlb(buf, all, extras); report(1); await new Promise((ok) => setTimeout(ok)); }));
  }));
  const get = (k: string) => { const g = all.get(k); if (!g) throw new Error(`model "${k}" missing`); return g; };
  const parts = ['nose', 'tank', 'engine'];
  const rocket: RocketModel = { body: get('rocket:body'), sections: parts.map((p) => get('rocket:' + p)), sectionOffsets: parts.map((p) => extras.get('rocket:' + p)?.offset ?? 0) };
  return {
    all, vehicle: (t, l) => get(`${t}@${l}`), prop: (t, l) => get(`p_${t}@${l}`), satellite: (t, r) => get(t === 'ringship' ? 'k_hub@1' : t === 'station' && (r ?? 26) > 20 ? 's_truss' : 's_' + t), shipPart: (p, l) => get(`k_${p}@${l}`), airborne: (t) => get('a_' + t), donut: () => get('donut'),
    rocket: () => rocket, debris: (k, v) => get(`d_${k}${v}`), rooftop: (k) => get('r_' + k), craneTop: () => get('cranetop'),
  };
}

/** Reads the GLBs written by tools/models/pack.mjs (one primitive per mesh, shared meshopt views, uniform dequantisation in the node). */
function parseGlb(buf: ArrayBuffer, all: Map<string, THREE.BufferGeometry>, extras: Map<string, object>) {
  const n = new DataView(buf).getUint32(12, true), g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), bin = 28 + n;
  const views: Uint8Array[] = g.bufferViews.map((v: { extensions: { EXT_meshopt_compression: { byteOffset: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string } } }) => {
    const e = v.extensions.EXT_meshopt_compression, t = new Uint8Array(e.count * e.byteStride);
    MeshoptDecoder.decodeGltfBuffer(t, e.count, e.byteStride, new Uint8Array(buf, bin + e.byteOffset, e.byteLength), e.mode, e.filter); return t;
  });
  for (const node of g.nodes) {
    const mesh = g.meshes[node.mesh], prim = mesh.primitives[0], A = prim.attributes, acc = (i: number) => g.accessors[i], pa = acc(A.POSITION), count: number = pa.count, s: number = node.scale[0] / 32767, t: number[] = node.translation;
    const i16 = (a: { bufferView: number; byteOffset?: number }) => new Int16Array(views[a.bufferView].buffer, a.byteOffset ?? 0, count * 4), u8 = (a: { bufferView: number; byteOffset?: number }) => new Uint8Array(views[a.bufferView].buffer, a.byteOffset ?? 0, count * 4).slice();
    const P = i16(pa), pos = new Float32Array(count * 3); for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = P[i * 4 + k] * s + t[k];
    const ia = acc(prim.indices), geo = new THREE.BufferGeometry(); geo.name = node.name;
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(i16(acc(A.NORMAL)).slice(), 4), 3, 0, true));
    geo.setAttribute('color', new THREE.BufferAttribute(u8(acc(A.COLOR_0)), 4, true)); geo.setAttribute('aSurf', new THREE.BufferAttribute(u8(acc(A._SURF)), 4, true));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(views[ia.bufferView].buffer, ia.byteOffset ?? 0, ia.count).slice(), 1)); geo.computeBoundingBox(); geo.computeBoundingSphere();
    all.set(node.name, geo); if (mesh.extras) extras.set(node.name, mesh.extras);
  }
}

// ───────────────────────────── Material ─────────────────────────────

const CRUMPLE_GLSL = /* glsl */ `
vec3 rudH3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0; }
vec3 rudN3(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rudH3(i), rudH3(i + vec3(1, 0, 0)), f.x), mix(rudH3(i + vec3(0, 1, 0)), rudH3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(rudH3(i + vec3(0, 0, 1)), rudH3(i + vec3(1, 0, 1)), f.x), mix(rudH3(i + vec3(0, 1, 1)), rudH3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
/** Coherent mangling: position only, so split normals never open cracks. c 0..1, seed 0..1, k = feature size in metres. */
vec3 rudCrumple(vec3 p, float c, float seed, float k) {
  if (c < 0.002) return p;
  vec3 o = vec3(seed * 91.7, seed * 47.3, seed * 71.9), q = p / k + o;
  vec3 a = rudN3(q * 0.55), b = rudN3(q * 1.45 + 17.0), d = rudN3(q * 3.9 + 5.0);
  float up = smoothstep(0.0, 1.4 * k, p.y); // keeps wheels near the road
  p.y *= 1.0 - c * (0.18 + 0.30 * (0.5 + 0.5 * a.y)) * up;
  p += c * k * (a * vec3(0.30, 0.12, 0.36) + (b - 0.35 * abs(b)) * 0.24 + abs(d) * d * 0.17) * mix(0.35, 1.0, up);
  p.xz += c * p.y * (rudH3(o + 3.0).xz) * 0.16;
  return p;
}
`;

const VERT_PARS = /* glsl */ `
attribute vec4 aSurf;
#ifndef USE_COLOR_ALPHA
attribute vec4 color;
#endif
uniform vec3 uPaint; uniform float uFeature;
varying vec4 vRTint; varying vec4 vRSurf; varying vec3 vRObj;
#ifdef RUD_CRUMPLE
  #ifdef USE_INSTANCING
    attribute vec4 aState;
  #else
    uniform vec4 uState;
  #endif
  varying vec4 vRState;
  ${CRUMPLE_GLSL}
#endif
`;
const VERT_MAIN = /* glsl */ `
{
  vec3 paint = uPaint;
  #if defined(USE_INSTANCING_COLOR) && defined(RUD_PAINT)
    paint *= instanceColor.rgb;
  #endif
  vRTint = vec4(color.rgb * mix(vec3(1.0), paint, aSurf.x), color.a); vRSurf = aSurf; vRObj = position;
}
#ifdef RUD_CRUMPLE
  #ifdef USE_INSTANCING
    vRState = aState;
  #else
    vRState = uState;
  #endif
#endif
`;
const FRAG_PARS = /* glsl */ `
${SKY_GLSL}
varying vec4 vRTint; varying vec4 vRSurf; varying vec3 vRObj; uniform float uRudTime; uniform float uFeature;
#ifdef RUD_CRUMPLE
varying vec4 vRState;
#endif
float rudH1(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float rudN1(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rudH1(i), rudH1(i + vec3(1, 0, 0)), f.x), mix(rudH1(i + vec3(0, 1, 0)), rudH1(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(rudH1(i + vec3(0, 0, 1)), rudH1(i + vec3(1, 0, 1)), f.x), mix(rudH1(i + vec3(0, 1, 1)), rudH1(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;
const FRAG_COLOR = /* glsl */ `
diffuseColor.rgb = vRTint.rgb;
float rRough = vRSurf.y, rMetal = vRSurf.z, rCode = vRSurf.w, rLit = 1.0, rCrush = 0.0, rBurn = 0.0, rPhase = 0.0;
bool rGlass = vRSurf.y < 0.065 && vRSurf.x < 0.5 && rMetal < 0.5 && rCode < 0.1;
vec3 rEmit = vec3(0.0);
float rN = rudN1(vRObj * 2.3 / uFeature) * 0.6 + rudN1(vRObj * 7.7 / uFeature) * 0.4;
rRough = clamp(rRough * mix(1.0, 0.72 + 0.56 * rN, rMetal * 0.8 + 0.2), 0.035, 1.0);
#ifdef RUD_CRUMPLE
  rCrush = vRState.x; rBurn = vRState.y; rLit = vRState.z; rPhase = vRState.w * 6.283;
  if (rGlass && rCrush > 0.05) {
    // some panes craze white, some are simply gone
    vec3 gp = vRObj / uFeature + vRState.w * 50.0; float g = rudN1(gp * 1.7) * 0.75 + rudN1(gp * 9.0) * 0.25, hit = smoothstep(0.0, 0.06, rCrush * 1.1 - g), gone = smoothstep(0.50, 0.53, rudN1(gp * 1.1 + 31.0) + 0.12 * rudN1(gp * 14.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.10 + 0.42 * pow(rudN1(gp * 31.0), 2.0)), vec3(0.004), gone), hit); rRough = mix(rRough, mix(0.4, 0.95, gone), hit);
  }
  diffuseColor.rgb *= 1.0 - 0.3 * rCrush * smoothstep(0.35, 0.75, rN);
  rRough = mix(rRough, min(1.0, rRough + 0.25), rCrush * rN);
#endif
if (rCode > 0.9) { // rotating beacon
  float ph = uRudTime * 9.0 + rPhase + (vRObj.x > 0.0 ? 3.14159 : 0.0); rEmit = vRTint.rgb * 16.0 * pow(max(0.0, sin(ph)), 4.0) + vRTint.rgb * 0.35;
} else if (rCode > 0.6) rEmit = vRTint.rgb * 12.0 * vRSurf.y;
else if (rCode > 0.4) rEmit = vRTint.rgb * 4.0 * (0.12 + 0.88 * rLit);
else if (rCode > 0.1) rEmit = vRTint.rgb * vec3(10.0, 9.4, 8.4) * (0.03 + 0.97 * rLit);
if (rCode > 0.1) { rRough = 0.25; diffuseColor.rgb *= 0.4; }
#ifdef RUD_CRUMPLE
  if (rBurn > 0.002) {
    float n2 = rudN1(vRObj * 4.1 / uFeature + 9.0 + rPhase), b = clamp(rBurn * 1.5 - (1.0 - rBurn) * n2 * 0.9, 0.0, 1.0);
    float soot = rudN1(vRObj * 13.0 / uFeature + rPhase);
    vec3 ch = mix(vec3(0.010, 0.0095, 0.0095), vec3(0.085, 0.080, 0.076), smoothstep(0.5, 0.95, rN) * soot); ch = mix(ch, vec3(0.070, 0.026, 0.012), smoothstep(0.62, 0.92, n2) * 0.5 * soot);
    diffuseColor.rgb = mix(diffuseColor.rgb, ch, b); rRough = mix(rRough, 0.93, b); rMetal = mix(rMetal, 0.15, b); rEmit *= 1.0 - b;
    // a few smouldering patches, brightest in crevices, broken up by grain; never brighter than a tail light
    float e = smoothstep(0.66, 0.92, n2) * smoothstep(0.45, 0.70, rudN1(vRObj * 0.9 / uFeature + 3.0 + rPhase)) * smoothstep(0.35, 0.8, soot) * mix(1.0, 0.25, vRTint.a) * (0.65 + 0.35 * sin(uRudTime * 2.1 + n2 * 20.0));
    rEmit += vec3(1.0, 0.13, 0.015) * e * b * 0.8;
  }
#endif
`;
const FRAG_NORMAL = /* glsl */ `
#ifdef RUD_CRUMPLE
  if (rCrush > 0.01) { vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); normal = normalize(mix(normal, fn, min(rCrush * 1.6, 0.85))); }
#endif
`;
const FRAG_AO = /* glsl */ `
{
  float ao = vRTint.a, nv = saturate(dot(geometryNormal, geometryViewDir));
  reflectedLight.indirectDiffuse *= ao; reflectedLight.directDiffuse *= mix(0.55, 1.0, ao);
  reflectedLight.indirectSpecular *= clamp(pow(nv + ao, exp2(-16.0 * material.roughness - 1.0)) - 1.0 + ao, 0.0, 1.0);
}
`;
/** Without scene.environment metals would be black, so fall back to an analytic sky/ground reflection. */
const FRAG_ENV = /* glsl */ `
#include <lights_fragment_maps>
#ifndef USE_ENVMAP
{
  vec3 r = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); float rr = material.roughness;
  vec3 up = rudSky(normalize(vec3(r.x, max(r.y, 0.02) + rr * 0.25, r.z))); radiance += mix(vec3(0.035, 0.03, 0.032), up, smoothstep(-0.05 - rr * 0.5, 0.04 + rr * 0.5, r.y));
}
#endif
`;

export interface SurfOptions {
  /** Needs per-instance aState vec4 (crumple, burnt, lights, seed) when instanced; otherwise material.userData.uState. */
  crumple?: boolean;
  /** Multiply the paint mask by instanceColor. */
  instancedPaint?: boolean;
  /** Size in metres of dents and surface mottling: 1 for vehicles, ~3 for the rocket. */
  feature?: number;
}
const TIME = ENV_UNIFORMS.uTime;

/** The material for every mesh in the library. `material.color` is the paint for non-instanced use. */
export function makeSurfMaterial(o: SurfOptions = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 });
  const uState = { value: new THREE.Vector4(0, 0, 1, 0.5) }, uFeature = { value: o.feature ?? 1 };
  m.userData.uState = uState.value; m.defines = { STANDARD: '', ...(o.crumple && { RUD_CRUMPLE: '' }), ...(o.instancedPaint && { RUD_PAINT: '' }) };
  m.customProgramCacheKey = () => `surf${+!!o.crumple}${+!!o.instancedPaint}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uPaint = { value: m.color }; s.uniforms.uRudTime = TIME; s.uniforms.uState = uState; s.uniforms.uFeature = uFeature;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS).replace('#include <color_vertex>', VERT_MAIN);
    if (o.crumple) s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = rudCrumple(position, vRState.x, vRState.w, uFeature);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS).replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = rMetal;')
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += rEmit;')
      .replace('#include <lights_fragment_maps>', FRAG_ENV).replace('#include <aomap_fragment>', FRAG_AO);
  };
  return m;
}
/** Shadow caster that crumples along with makeSurfMaterial({crumple:true}); assign to mesh.customDepthMaterial. */
export function makeSurfDepthMaterial(o: Pick<SurfOptions, 'feature'> = {}): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), f = (o.feature ?? 1).toFixed(3);
  m.customProgramCacheKey = () => 'surfdepth' + f;
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aState;\n${CRUMPLE_GLSL}`).replace('#include <begin_vertex>', `vec3 transformed = rudCrumple(position, aState.x, aState.w, ${f});`); };
  return m;
}
