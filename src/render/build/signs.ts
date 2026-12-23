/** Shop signs, advertising and the names of the landmarks on the card. What is written on them is painted by a worker (painter.ts); where there are none, by the page. */
import * as THREE from 'three';
import { work } from '../../boot/crew.ts';
import { breath } from '../../boot/warm.ts';
import { faces } from '../../ui/fonts.ts';
import { H, LAYERS, paint, W, type Board, type Boards } from './painter.ts';

export { ADS, ADS_LAYER, HERO_SIGN, SHOPS } from './painter.ts';

let sheet: { r: THREE.WebGLRenderer; tex: THREE.DataArrayTexture; small: number } | null = null, turn = 0;
interface GlState { activeTexture(n: number): void; bindTexture(t: number, h: WebGLTexture): void; unbindTexture(): void; pixelStorei(k: number, v: number | boolean): void }
/** A layer goes to the card by hand: three.js would want ten megabytes of all five layers to stay in the page for the sake of the one that changes. */
function hang({ layer, data }: Board, last: boolean): void {
  const { r, tex, small } = sheet!, gl = r.getContext() as WebGL2RenderingContext, S = r.state as unknown as GlState, T = gl.TEXTURE_2D_ARRAY, t = (r.properties as unknown as { get(o: object): { __webglTexture: WebGLTexture } }).get(tex).__webglTexture;
  S.activeTexture(gl.TEXTURE0); S.bindTexture(T, t); S.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); S.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); S.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage3D(T, 0, 0, 0, layer, W / small, H / small, 1, gl.RGBA, gl.UNSIGNED_BYTE, data); if (last) gl.generateMipmap(T); S.unbindTexture();
}
async function painted(names: readonly string[] | null): Promise<Board[]> {
  const o: Boards = { small: sheet!.small, names, faces: faces('Barlow Condensed') }; let all: Board[] = [];
  await work('signs', o, (b) => { all.push(b); }).catch((e: unknown) => { console.warn('[build] signs', e); all = []; return paint(o, (b) => { all.push(b); }, breath); }); return all;
}
export async function signs(r: THREE.WebGLRenderer, small = 1): Promise<THREE.DataArrayTexture> {
  const tex = new THREE.DataArrayTexture(null, W / small, H / small, LAYERS); tex.name = 'build signs'; tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; tex.anisotropy = Math.min(8, r.capabilities.getMaxAnisotropy());
  tex.source.dataReady = false; tex.needsUpdate = true; r.initTexture(tex); sheet = { r, tex, small }; // only the room for it
  const all = await painted(null); for (const b of all) { hang(b, b === all[all.length - 1]); await breath(); } return tex;
}
/** The names on the landmarks of this place. They hang there a moment later; whoever cannot wait (photographs) asks for `named`. */
export function heroSigns(names: readonly string[]): void {
  if (!sheet) return; const me = ++turn; named = painted(names).then((all) => { if (me === turn) for (const b of all) hang(b, true); }, (e: unknown) => console.warn('[build] names', e));
}
export let named: Promise<void> = Promise.resolve();
