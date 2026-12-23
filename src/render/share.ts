/**
 * three.js tells a program everything anew whenever it turns to it: a dozen textures, bound to other units than the program before had them on, and every list of vectors, changed or not. That was half
 * of a thousand calls a picture, and on a phone each of them is a message to another process. So textures that many programs share get a unit of their own, above those three.js deals out, and stay there;
 * and a list is sent when a number in it is another one than this program was told last.
 */
import type * as THREE from 'three';

/** WebGL 2 promises 32 units. No program may use two of these names for textures it needs at the same time in one place, and none does. */
const UNIT = new Map(['tShadow', 'tEnv', 'tStreet', 'tVolume', 'tTown', 'uSceneDepth', 'tNoise', 'tHurt', 'tCover', 'tForm', 'tMask', 'tGroundNear', 'tGroundWide', 'tN', 'tStruct', 'tCell'].map((n, i) => [n, 16 + i]));
/** Numbers in one entry of a list, by its type in GL: vec2, vec3, vec4. */
const WIDE: Record<number, number> = { 0x8b50: 2, 0x8b51: 3, 0x8b52: 4 };
type Units = { allocateTextureUnit: () => number }; type Entry = { x: number; y: number; z: number; w: number; r: number; g: number; b: number; isColor?: boolean };
type Uniform = { id: string; addr: WebGLUniformLocation; type: number; size?: number; shared?: boolean; setValue(gl: WebGL2RenderingContext, v: unknown, t: Units): void };
let unit = 0; const fixed = (): number => unit;

/** Writes `v` into `a` and says whether anything was different. */
function changed(a: Float32Array, v: ArrayLike<number> | readonly Entry[], wide: number): boolean {
  let c = false; const put = (i: number, x: number): void => { x = Math.fround(x); if (a[i] !== x) { a[i] = x; c = true; } };
  if (typeof v[0] === 'number') { for (let i = 0; i < a.length; i++) put(i, v[i] as number); return c; }
  for (let i = 0, o = 0; o < a.length; i++, o += wide) { const e = v[i] as Entry; if (e.isColor) { put(o, e.r); put(o + 1, e.g); put(o + 2, e.b); } else { put(o, e.x); put(o + 1, e.y); if (wide > 2) put(o + 2, e.z); if (wide > 3) put(o + 3, e.w); } } return c;
}
function share(u: Uniform): void {
  if (u.shared) return; u.shared = true; const at = UNIT.get(u.id), wide = WIDE[u.type], was = u.setValue;
  if (at !== undefined && u.size === undefined) u.setValue = (gl, v, t) => { const deal = t.allocateTextureUnit; unit = at; t.allocateTextureUnit = fixed; was.call(u, gl, v, t); t.allocateTextureUnit = deal; };
  else if (u.size !== undefined && wide) { const a = new Float32Array(u.size * wide).fill(NaN), send = wide === 2 ? 'uniform2fv' : wide === 3 ? 'uniform3fv' : 'uniform4fv'; u.setValue = (gl, v) => { if (changed(a, v as ArrayLike<number>, wide)) gl[send](u.addr, a); }; }
}
const seen = new WeakSet<object>();
/** Uniforms that hold pictures our own code writes: tables of cars, of what is broken, lists of what to draw. */
const written = new Set<THREE.IUniform<THREE.Texture | null>>();
/**
 * Sends everything that has been written since the last picture. three.js would do it when the first mesh asks for a texture, in the middle of a pass. The cards of phones and of Apple's computers draw a picture
 * tile by tile and cannot copy anything meanwhile: they put the half finished picture away, copy, and fetch it again. That happened four to eight times a picture and cost up to a third of it.
 * So: first all copies, then the first draw. (Buffers three sends before it draws, but after a clear() of ours; hence autoClear wherever something is drawn.)
 */
export function sendTextures(r: THREE.WebGLRenderer): void { for (const u of written) { const t = u.value; if (t && t.version > 0 && (r.properties.get(t) as { __version?: number }).__version !== t.version) r.initTexture(t); } }
/** Goes through the materials below `o` that have been drawn with at least once. New ones turn up for as long as the game runs, so look again now and then. */
export function shareUniforms(r: THREE.WebGLRenderer, o: THREE.Object3D, more: readonly THREE.Material[] = []): void {
  const one = (m: THREE.Material | undefined): void => {
    const list = m && (r.properties.get(m) as { uniformsList?: Uniform[] }).uniformsList; if (!list || seen.has(list)) return; seen.add(list); list.forEach(share);
    for (const u of Object.values((m as THREE.ShaderMaterial).uniforms ?? {})) { const t = u.value as { isDataTexture?: boolean; isData3DTexture?: boolean; isDataArrayTexture?: boolean } | null; if (t && (t.isDataTexture || t.isData3DTexture || t.isDataArrayTexture)) written.add(u as THREE.IUniform<THREE.Texture>); }
  };
  o.traverse((x) => { const m = x as THREE.Mesh, a = m.material; if (!a) return; if (Array.isArray(a)) a.forEach(one); else one(a); one(m.customDepthMaterial); }); more.forEach(one);
}
