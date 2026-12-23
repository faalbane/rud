/** The ship's shape and skin. Model and paint come from tools/ship (own work); one material draws the whole ship and the three pieces it breaks into. */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { BLAST, BLAST_GLSL } from '../fx3/lamps.ts';
import { rudDepth, rudMaterial } from '../light/index.ts';

export const FILE = (name: string): string => `${import.meta.env.BASE_URL}assets/ship/${name}`;
/** Where the origin of each piece sits on the whole ship (MIDS in tools/ship/ship.py). */
export const MIDS = [-7.45, 1, 8.45] as const;

/** Meshes of one of our glb files: position, part number, normal, texture coordinate / 2, root of the colour + openness, surface (roughness, metal, 0 plain | .5 bell | 1 hull, near a torn edge). */
export async function loadShapes(name: string, low = false): Promise<THREE.BufferGeometry[]> {
  const get = async (how?: RequestInit): Promise<ArrayBuffer> => { const r = await fetch(FILE(name), how); if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`); return r.arrayBuffer(); }, how: RequestInit = low ? { priority: 'low' } : {};
  const [buf] = await Promise.all([get(how).catch(() => get({ ...how, cache: 'reload' })), MeshoptDecoder.ready]), n = new DataView(buf).getUint32(12, true), g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n)));
  const views: Uint8Array[] = g.bufferViews.map((v: { extensions: { EXT_meshopt_compression: { byteOffset: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string } } }) => { const e = v.extensions.EXT_meshopt_compression, t = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(t, e.count, e.byteStride, new Uint8Array(buf, 28 + n + e.byteOffset, e.byteLength), e.mode, e.filter); return t; });
  return g.nodes.map((node: { mesh: number }) => {
    const p = g.meshes[node.mesh].primitives[0], A = p.attributes, acc = (i: number) => g.accessors[i], count: number = acc(A.POSITION).count, part = (i: number, w: number): ArrayBuffer => { const a = acc(i), v = views[a.bufferView]; return v.buffer.slice(v.byteOffset + (a.byteOffset ?? 0), v.byteOffset + (a.byteOffset ?? 0) + a.count * w) as ArrayBuffer; };
    const o = new THREE.BufferGeometry(); const at = new THREE.InterleavedBuffer(new Int16Array(part(A.POSITION, 8)), 4); o.setAttribute('position', new THREE.InterleavedBufferAttribute(at, 3, 0, true)); o.setAttribute('aPart', new THREE.InterleavedBufferAttribute(at, 1, 3, true)); o.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(part(A.NORMAL, 4)), 4, true)); o.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(part(A.TEXCOORD_0, 4)), 2, true));
    o.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(part(A.COLOR_0, 4)), 4, true)); o.setAttribute('aSurf', new THREE.BufferAttribute(new Uint8Array(part(A._SURF, 4)), 4, true)); o.setIndex(new THREE.BufferAttribute(new Uint16Array(part(p.indices, 2)), 1)); o.boundingSphere = new THREE.Sphere(new THREE.Vector3(), count ? 14 : 0); return o;
  });
}

/** One grey pixel until the picture is there. */
export function picture(colour = false): THREE.Texture { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; }
export async function loadPicture(name: string, colour: boolean, aniso: number): Promise<THREE.Texture> {
  const get = (how?: RequestInit) => fetch(FILE(name), how).then((r) => { if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`); return r.blob(); }), b = await createImageBitmap(await get().catch(() => get({ cache: 'reload' })), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const t = new THREE.Texture(b as unknown as HTMLImageElement); t.flipY = false; t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.needsUpdate = true; return t;
}

/** Lattice fins fold and turn about their hinge, engines swivel; the same movement for the picture and for the shadow. Hinges as in tools/ship/ship.py. */
const MOVE = /* glsl */ `attribute float aPart; uniform float uFold; uniform vec4 uFin; uniform vec2 uGimbal;
vec3 spin(vec3 p, vec3 k, float a) { float c = cos(a), s = sin(a); return p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c); }
void pose(inout vec3 p, inout vec3 n) { float id = floor(aPart * 32767.0 + 0.5);
  if (id > 4.5) { float a = radians(60.0 * id - 330.0); vec3 h = vec3(id < 5.5 ? vec2(0.0) : 0.90 * vec2(cos(a), sin(a)), 9.75), g = vec3(uGimbal, 0.0); p += cross(g, p - h); n += cross(g, n); }
  else if (id > 0.5) { float a = radians(90.0 * id - 45.0), d = uFin[int(id) - 1], f = -1.5708 * uFold; vec3 e = vec3(cos(a), sin(a), 0.0), t = vec3(-e.y, e.x, 0.0), h = e * 1.5 + vec3(0.0, 0.0, -4.9); p = spin(spin(p - h, e, d), t, f) + h; n = spin(spin(n, e, d), t, f); } }`;
const VERTEX = /* glsl */ `attribute vec4 color; attribute vec4 aSurf; varying vec3 vW, vN, vO; varying vec2 vU; varying vec4 vC, vS; ${MOVE}
void main() { vec3 p = position * 13.0, n = normal; pose(p, n); vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; vN = mat3(modelMatrix) * n; vO = p; vU = uv * 2.0; vC = color; vS = aSurf; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAGMENT = /* glsl */ `uniform sampler2D tSkin, tForm, tMask; uniform float uHeat, uChar, uGlow, uFlame, uShift; varying vec3 vW, vN, vO; varying vec2 vU; varying vec4 vC, vS; ${BLAST_GLSL}
void main() {
  vec3 n = normalize(gl_FrontFacing ? vN : -vN), skin = texture2D(tSkin, vU).rgb, mask = texture2D(tMask, vU).rgb; vec2 f = (texture2D(tForm, vU).rg * 255.0 - 128.0) / 127.0; float t = step(0.25, vS.z), z = vO.z + uShift;
  { vec3 dx = dFdx(vW), dy = dFdy(vW), a = cross(dy, n), b = cross(n, dx), T = a * dFdx(vU.x) + b * dFdy(vU.x), B = a * dFdx(vU.y) + b * dFdy(vU.y); float l = max(dot(T, T), dot(B, B)); if (t > 0.5 && l > 0.0) n = normalize(n * sqrt(max(0.05, 1.0 - dot(f, f) * 0.5)) + normalize(T) * f.x * 0.72 + normalize(B) * f.y * 0.72); }
  Surf s = rudSurf(mix(vC.rgb * vC.rgb, skin, t), n); s.rough = mix(vS.x, mask.r, t); s.metal = mix(vS.y, mask.g, t); s.ao = vC.a * mix(1.0, mask.b, t);
  float lead = smoothstep(-6.0, -11.8, z), burnt = uChar * clamp(lead * 1.1 + 0.55 * smoothstep(0.0, -6.0, z) * (0.4 + mask.r), 0.0, 1.0); s.albedo *= mix(vec3(1.0), vec3(0.20, 0.17, 0.15), burnt * 0.8); s.rough = mix(s.rough, 0.8, burnt * 0.6);
  float hot = uHeat * (lead * 0.95 + 0.30 * smoothstep(2.0, -9.0, z)) * (0.75 + 0.5 * mask.r), torn = uGlow * vS.w * vS.w * (0.5 + skin.g + 0.5 * mask.r); // the nose in the air stream; torn edges, or the inside of the bells
  s.emit = vec3(1.0, 0.19, 0.03) * (hot * hot * 5.0 + torn * 4.5) + vec3(1.0, 0.62, 0.28) * (pow(hot, 5.0) * 12.0 + pow(min(torn, 1.6), 4.0) * 5.0);
  vec3 c = rudShade(s, vW), aft = normalize(vec3(vO.xy * 0.4, 14.5 - z)); s.albedo *= 0.3183; c += s.albedo * rudBlast(vW, n) + s.albedo * vec3(1.0, 0.66, 0.40) * uFlame * smoothstep(7.0, 10.5, z) * 9.0;
  gl_FragColor = vec4(c, 1.0); }`;

export interface HullState { uFold: { value: number }; uFin: { value: THREE.Vector4 }; uGimbal: { value: THREE.Vector2 }; uHeat: { value: number }; uChar: { value: number }; uFlame: { value: number }; tSkin: { value: THREE.Texture }; tForm: { value: THREE.Texture }; tMask: { value: THREE.Texture } }
/** glow: torn edges of a piece, inside of the bells of the whole ship. shift: where a piece belongs on the whole. */
export function hullMaterial(u: HullState, glow: { value: number }, shift: number): THREE.ShaderMaterial { return rudMaterial({ name: 'ship', vertex: VERTEX, fragment: FRAGMENT, uniforms: { ...BLAST, ...u, uGlow: glow, uShift: { value: shift } } as unknown as Record<string, THREE.IUniform>, rest: { side: THREE.DoubleSide } }); }
export function hullDepth(u: HullState): THREE.ShaderMaterial { return rudDepth('ship depth', `${MOVE} void main() { vec3 p = position * 13.0, n = normal; pose(p, n); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0); }`, u as unknown as Record<string, THREE.IUniform>, 'void main() { gl_FragColor = vec4(1.0); }'); }
