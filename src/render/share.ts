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
/** What three.js calls to hang a texture in, by the type of the sampler. */
const HANG: Record<number, 'setTexture2D' | 'setTexture3D' | 'setTexture2DArray'> = { 0x8b5e: 'setTexture2D', 0x8b62: 'setTexture2D', 0x8dd2: 'setTexture2D', 0x8dca: 'setTexture2D', 0x8b5f: 'setTexture3D', 0x8dc1: 'setTexture2DArray', 0x8dc4: 'setTexture2DArray' };
type Units = { allocateTextureUnit: () => number } & Record<(typeof HANG)[number], (t: unknown, unit: number) => void>; type Entry = { x: number; y: number; z: number; w: number; r: number; g: number; b: number; isColor?: boolean };
type Uniform = { id: string; addr: WebGLUniformLocation; type: number; size?: number; shared?: boolean; setValue(gl: WebGL2RenderingContext, v: unknown, t: Units): void };

/** Writes `v` into `a` and says whether anything was different. `had`: the same numbers, unrounded. */
function changed(a: Float32Array, had: Float64Array, v: ArrayLike<number> | readonly Entry[], wide: number): boolean {
  let c = false; const n = a.length; if (typeof v[0] === 'number') { for (let i = 0; i < n; i++) { const x = v[i] as number; if (had[i] !== x) { had[i] = a[i] = x; c = true; } } return c; }
  for (let i = 0, o = 0; o < n; i++, o += wide) {
    const e = v[i] as Entry, k = e.isColor, x = k ? e.r : e.x, y = k ? e.g : e.y, z = wide < 3 ? 0 : k ? e.b : e.z, w = wide < 4 ? 0 : e.w;
    if (had[o] === x && had[o + 1] === y && (wide < 3 || had[o + 2] === z) && (wide < 4 || had[o + 3] === w)) continue; c = true; had[o] = a[o] = x; had[o + 1] = a[o + 1] = y; if (wide > 2) had[o + 2] = a[o + 2] = z; if (wide > 3) had[o + 3] = a[o + 3] = w;
  }
  return c;
}
function share(u: Uniform): void {
  if (u.shared) return; u.shared = true; const at = UNIT.get(u.id), wide = WIDE[u.type], hang = HANG[u.type], was = u.setValue;
  if (at !== undefined && u.size === undefined && hang) { let told = false; u.setValue = (gl, v, t) => { if (!v) { was.call(u, gl, v, t); told = false; return; } if (!told) { gl.uniform1i(u.addr, at); told = true; } t[hang](v, at); }; }
  else if (u.size !== undefined && wide) { const n = u.size * wide, a = new Float32Array(n), had = new Float64Array(n).fill(NaN), send = wide === 2 ? 'uniform2fv' : wide === 3 ? 'uniform3fv' : 'uniform4fv'; u.setValue = (gl, v) => { if (changed(a, had, v as ArrayLike<number>, wide)) gl[send](u.addr, a); }; }
}
const seen = new WeakSet<object>();
/** Uniforms that hold pictures our own code writes (tables of cars, of what is broken, lists of what to draw), and the meshes that ask for them. */
const written = new Map<THREE.IUniform<THREE.Texture | null>, Set<THREE.Object3D>>();
const inSight = (o: THREE.Object3D | null): boolean => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
/**
 * Sends everything that has been written since the last picture. three.js would do it when the first mesh asks for a texture, in the middle of a pass. The cards of phones and of Apple's computers draw a picture
 * tile by tile and cannot copy anything meanwhile: they put the half finished picture away, copy, and fetch it again. That happened four to eight times a picture.
 * So: first all copies, then the first draw. (Buffers three sends before it draws, but after a clear() of ours; hence autoClear wherever something is drawn.)
 * What only hidden things need is left alone: the tables of a town that is being loaded are the business of the backlog (boot/warm.ts).
 */
export function sendTextures(r: THREE.WebGLRenderer): void {
  for (const [u, users] of written) { const t = u.value; if (!t || t.version === 0 || (r.properties.get(t) as { __version?: number }).__version === t.version) continue; for (const o of users) if (inSight(o)) { r.initTexture(t); break; } }
}
/** Goes through the materials below `o` that have been drawn with at least once. New ones turn up for as long as the game runs, so look again now and then. */
export function shareUniforms(r: THREE.WebGLRenderer, o: THREE.Object3D, more: readonly THREE.Material[] = []): void {
  const one = (m: THREE.Material | undefined, by: THREE.Object3D | null): void => {
    const list = m && (r.properties.get(m) as { uniformsList?: Uniform[] }).uniformsList; if (!list) return; if (!seen.has(list)) { seen.add(list); list.forEach(share); } if (!by) return;
    for (const u of Object.values((m as THREE.ShaderMaterial).uniforms ?? {})) { const t = u.value as { isDataTexture?: boolean; isData3DTexture?: boolean; isDataArrayTexture?: boolean } | null; if (!t || !(t.isDataTexture || t.isData3DTexture || t.isDataArrayTexture)) continue; const k = u as THREE.IUniform<THREE.Texture>, w = written.get(k); if (w) w.add(by); else written.set(k, new Set([by])); }
  };
  o.traverse((x) => { const m = x as THREE.Mesh, a = m.material; if (!a) return; if (Array.isArray(a)) for (const k of a) one(k, x); else one(a, x); one(m.customDepthMaterial, x); }); for (const m of more) one(m, null);
}
