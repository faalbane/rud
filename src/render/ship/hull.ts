/** The ship's shape and skin. Model and paint come from tools/ship (own work); one material draws the whole ship and the three pieces it breaks into. */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { free, once } from '../../boot/once.ts';
import { turn } from '../../boot/warm.ts';
import { load, sheet } from '../../boot/webp/load.ts';
import { MOVE } from '../fx3/caster.ts';
import { rudMaterial } from '../light/index.ts';

export const FILE = (name: string): string => `${import.meta.env.BASE_URL}assets/ship/${name}`;
/** Where the origin of each piece sits on the whole ship (MIDS in tools/ship/ship.py). */
export const MIDS = [-7.45, 1, 8.45] as const;

/** Lists of triangles over the same corners, one behind the other in the index: where one begins, how long it is, how far it is from the finest at most, metres (tools/ship/levels.mjs). */
type Levels = [start: number, count: number, err: number][];
/** Draws the shortest list that nobody can tell from the finest where `err` metres cannot be seen. */
export function pick(g: THREE.BufferGeometry, err: number): void { const l = g.userData.levels as Levels | undefined; if (!l) return; let k = l.length - 1; while (k && l[k][2] > err) k--; g.setDrawRange(l[k][0], l[k][1]); }
/** Puts shorter lists behind what is there: those of the whole ship come with the file of its pieces. */
export function refine(g: THREE.BufferGeometry, lists: [Uint16Array, number][]): void {
  const own = (g.userData.finest ?? g.index!.array) as Uint16Array, levels: Levels = [[0, own.length, 0]], all = new Uint16Array(lists.reduce((n, l) => n + l[0].length, own.length)); let at = own.length; all.set(own); delete g.userData.finest; for (const [l, err] of lists) { all.set(l, at); levels.push([at, l.length, err]); at += l.length; }
  g.setIndex(new THREE.BufferAttribute(all, 1)); once(g); g.userData.levels = levels; pick(g, 0);
}
export interface Shapes { shapes: THREE.BufferGeometry[]; /** Shorter lists for the whole ship. */ ship: [Uint16Array, number][] }

/** Meshes of one of our glb files: position, part number, normal, texture coordinate / 2, root of the colour + openness, surface (roughness, metal, 0 plain | .5 bell | 1 hull, near a torn edge). */
export async function loadShapes(name: string, low = false): Promise<Shapes> {
  const get = async (how?: RequestInit): Promise<ArrayBuffer> => { const r = await fetch(FILE(name), how); if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`); return r.arrayBuffer(); }, how: RequestInit = low ? { priority: 'low' } : {};
  const [buf] = await Promise.all([get(how).catch(() => get({ ...how, cache: 'reload' })), MeshoptDecoder.ready]), n = new DataView(buf).getUint32(12, true), g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n)));
  const views: Uint8Array[] = g.bufferViews.map((v: { extensions: { EXT_meshopt_compression: { byteOffset: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string } } }) => { const e = v.extensions.EXT_meshopt_compression, t = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(t, e.count, e.byteStride, new Uint8Array(buf, 28 + n + e.byteOffset, e.byteLength), e.mode, e.filter); return t; });
  const acc = (i: number) => g.accessors[i], part = (i: number, w: number): ArrayBuffer => { const a = acc(i), v = views[a.bufferView]; return v.buffer.slice(v.byteOffset + (a.byteOffset ?? 0), v.byteOffset + (a.byteOffset ?? 0) + a.count * w) as ArrayBuffer; }, lists = (l: [number, number][] = []): [Uint16Array, number][] => l.map(([i, err]) => [new Uint16Array(part(i, 2)), err]);
  const out: Shapes = { ship: lists(g.extras?.ship), shapes: g.nodes.map((node: { mesh: number }) => {
    const p = g.meshes[node.mesh].primitives[0], A = p.attributes, count: number = acc(A.POSITION).count;
    const o = new THREE.BufferGeometry(); const at = new THREE.InterleavedBuffer(new Int16Array(part(A.POSITION, 8)), 4); o.setAttribute('position', new THREE.InterleavedBufferAttribute(at, 3, 0, true)); o.setAttribute('aPart', new THREE.InterleavedBufferAttribute(at, 1, 3, true)); o.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(part(A.NORMAL, 4)), 4, true)); o.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(part(A.TEXCOORD_0, 4)), 2, true));
    o.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(part(A.COLOR_0, 4)), 4, true)); o.setAttribute('aSurf', new THREE.BufferAttribute(new Uint8Array(part(A._SURF, 4)), 4, true)); o.setIndex(new THREE.BufferAttribute(new Uint16Array(part(p.indices, 2)), 1)); o.boundingSphere = new THREE.Sphere(new THREE.Vector3(), count ? 14 : 0); if (p.extras?.levels) refine(o, lists(p.extras.levels)); else o.userData.finest = (o.index!.array as Uint16Array).slice(); return once(o);
  }) };
  free(buf, ...views); return out;
}

/** One grey pixel until the picture is there. */
export function picture(colour = false): THREE.Texture { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; }
const dress = (p: Parameters<typeof sheet>[0], colour: boolean, aniso: number): THREE.Texture => { const t = sheet(p, colour, aniso); t.wrapT = THREE.RepeatWrapping; return t; };
export async function loadPicture(name: string, colour: boolean, aniso: number): Promise<THREE.Texture> { return dress(await load(FILE(name)), colour, aniso); }
/** The large version, fetched when nothing else is waiting and sent to the card in strips, so that no frame has to stop for it. */
export async function sharpen(renderer: THREE.WebGLRenderer, name: string, colour: boolean, aniso: number): Promise<THREE.Texture> {
  const { data, width: W, height: H } = await load(FILE(name), { how: { priority: 'low' } }), t = dress({ data: null, width: W, height: H }, colour, aniso), gl = renderer.getContext() as WebGL2RenderingContext, S = renderer.state, T = gl.TEXTURE_2D; t.source.dataReady = false; await turn(); renderer.initTexture(t);
  const id = (renderer.properties.get(t) as { __webglTexture: WebGLTexture }).__webglTexture; // three's own copy asks the card a question for every strip, and the answer waits in line behind everything else
  for (let y = 0; y < H; y += 128) {
    const h = Math.min(128, H - y); await new Promise((ok) => setTimeout(ok, 16));
    S.bindTexture(T, id); S.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); S.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); S.pixelStorei(gl.UNPACK_ALIGNMENT, 4); S.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); S.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); S.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.texSubImage2D(T, 0, 0, y, W, h, gl.RGBA, gl.UNSIGNED_BYTE, data, y * W * 4); if (y + h >= H) gl.generateMipmap(T); S.unbindTexture();
  }
  free(data); return t;
}

const VERTEX = /* glsl */ `attribute vec4 color; attribute vec4 aSurf; varying vec3 vW, vN, vO; varying vec2 vU; varying vec4 vC, vS; ${MOVE}
void main() { vec3 p = position * 13.0, n = normal; pose(p, n); vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; vN = mat3(modelMatrix) * n; vO = p; vU = uv * 2.0; vC = color; vS = aSurf; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAGMENT = /* glsl */ `uniform sampler2D tSkin, tForm, tMask; uniform float uHeat, uChar, uGlow, uFlame, uShift; varying vec3 vW, vN, vO; varying vec2 vU; varying vec4 vC, vS;
void main() {
  vec3 n = normalize(gl_FrontFacing ? vN : -vN), skin = texture2D(tSkin, vU).rgb, mask = texture2D(tMask, vU).rgb; vec2 f = (texture2D(tForm, vU).rg * 255.0 - 128.0) / 127.0; float t = step(0.25, vS.z), z = vO.z + uShift;
  { vec3 dx = dFdx(vW), dy = dFdy(vW), a = cross(dy, n), b = cross(n, dx), T = a * dFdx(vU.x) + b * dFdy(vU.x), B = a * dFdx(vU.y) + b * dFdy(vU.y); float l = max(dot(T, T), dot(B, B)); if (t > 0.5 && l > 0.0) n = normalize(n * sqrt(max(0.05, 1.0 - dot(f, f) * 0.5)) + (T * f.x + B * f.y) * (0.72 * inversesqrt(l))); }
  Surf s = rudSurf(vC.rgb * vC.rgb * mix(vec3(1.0), skin, t), n); s.rough = mix(mix(vS.x, mask.r, t), 0.85, t * (1.0 - vC.g * vC.g)); // white paint is stored as white: what is darker is soot, towards the torn edge
  s.metal = mix(vS.y, mask.g, t); s.ao = vC.a * mix(1.0, mask.b, t);
  float lead = smoothstep(-6.0, -11.8, z), burnt = uChar * clamp(lead * 1.1 + 0.55 * smoothstep(0.0, -6.0, z) * (0.4 + mask.r), 0.0, 1.0); s.albedo *= mix(vec3(1.0), vec3(0.20, 0.17, 0.15), burnt * 0.8); s.rough = mix(s.rough, 0.8, burnt * 0.6);
  float hot = uHeat * (lead * 0.95 + 0.30 * smoothstep(2.0, -9.0, z)) * (0.75 + 0.5 * mask.r), torn = uGlow * pow(max(vS.w, 0.0), 14.0) * (0.25 + skin.g + 0.8 * mask.r) * (uShift == 0.0 ? mix(0.46, 1.30, smoothstep(12.0, 10.7, z)) : 1.0); // the nose in the air stream; the last hand's breadth of a torn edge, or the inside of the bells: white at the bottom, red at the rim
  s.emit = vec3(1.0, 0.19, 0.03) * (hot * hot * 5.0 + torn * 3.0) + vec3(1.0, 0.62, 0.28) * (pow(hot, 5.0) * 12.0 + pow(min(torn, 1.6), 4.0) * 1.8);
  gl_FragColor = vec4(rudShade(s, vW) + s.albedo * vec3(1.35, 0.72, 0.32) * uFlame * smoothstep(7.0, 10.5, z), 1.0); }`;

export interface HullState { uFold: { value: number }; uFin: { value: THREE.Vector4 }; uGimbal: { value: THREE.Vector2 }; uHeat: { value: number }; uChar: { value: number }; uFlame: { value: number }; tSkin: { value: THREE.Texture }; tForm: { value: THREE.Texture }; tMask: { value: THREE.Texture } }
/** glow: torn edges of a piece, inside of the bells of the whole ship. shift: where a piece belongs on the whole. */
export function hullMaterial(u: HullState, glow: { value: number }, shift: number): THREE.ShaderMaterial { return rudMaterial({ name: 'ship', vertex: VERTEX, fragment: FRAGMENT, uniforms: { ...u, uGlow: glow, uShift: { value: shift } } as unknown as Record<string, THREE.IUniform>, rest: { side: THREE.DoubleSide } }); }
