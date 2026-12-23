/** The flip-books on the card: four pictures woven into two textures, so that a pixel of smoke costs two reads per frame of the book, and a tile of fine billows worked out on the spot. */
import * as THREE from 'three';
import { turn } from '../../boot/warm.ts';
import { load, sheet } from '../../boot/webp/load.ts';
import type { Pixels } from '../../boot/webp/read.ts';

export interface Sheets { /** right, left, top, opacity */ a: THREE.Texture; /** bottom, front, back, fire */ b: THREE.Texture; /** motion */ m: THREE.Texture; /** billow height, slope x, slope y, wisps */ n: THREE.Texture; /** pickup symbols, distance to the edge */ signs: THREE.Texture }
const VERT = 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const WEAVE = 'uniform sampler2D tC, tG; varying vec2 v; void main() { gl_FragColor = vec4(texture2D(tC, v).rgb, max(texture2D(tG, v).r - 0.012, 0.0) / 0.988); }';
/** Cauliflower: inverted cells in cells in cells, repeating at the edges; wisps: noise warped by its own slope. */
const BILLOW = /* glsl */ `varying vec2 v;
vec2 h2(vec2 p, float n) { p = mod(p, n); vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + n * 0.137); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float cells(vec2 p, float n) { vec2 i = floor(p), f = p - i; float d = 1.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), r = g + h2(i + g, n) * 0.86 + 0.07 - f; d = min(d, dot(r, r)); } return d; }
float value(vec2 p, float n) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i, n).x, h2(i + vec2(1.0, 0.0), n).x, f.x), mix(h2(i + vec2(0.0, 1.0), n).x, h2(i + 1.0, n).x, f.x), f.y); }
float lobes(vec2 u) { float a = 0.0, w = 0.56, n = 5.0; for (int i = 0; i < 4; i++) { a += w * sqrt(max(0.0, 1.0 - cells(u * n, n) * 1.25)); w *= 0.52; n *= 2.0; } return a / 1.09; }
void main() {
  float e = 1.0 / 256.0, h = lobes(v); vec2 w = v + (vec2(value(v * 6.0, 6.0), value(v * 6.0 + 3.3, 6.0)) - 0.5) * 0.16; float s = 0.0, a = 0.55, n = 8.0;
  for (int i = 0; i < 4; i++) { s += a * abs(value(w * n + 7.7, n) * 2.0 - 1.0); a *= 0.5; n *= 2.0; }
  gl_FragColor = vec4(h, clamp((lobes(v + vec2(e, 0.0)) - h) * 7.0 + 0.5, 0.0, 1.0), clamp((lobes(v + vec2(0.0, e)) - h) * 7.0 + 0.5, 0.0, 1.0), clamp(1.0 - s * 1.35, 0.0, 1.0));
}`;
/** Rows that go up in one piece. A whole sheet at once would stop the picture for a tenth of a second on a real machine. */
const ROWS = 128;
/** The card has got through all it was sent. A first draw asks it questions, and whoever asks earlier stands still until there is an answer. */
const idle = async (gl: WebGL2RenderingContext): Promise<void> => {
  const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t = performance.now(); if (!f) return turn(); gl.flush();
  do await (document.hidden ? turn() : new Promise<void>((ok) => setTimeout(ok, 4))); while (!gl.isContextLost() && performance.now() - t < 15_000 && gl.clientWaitSync(f, 0, 0) === gl.TIMEOUT_EXPIRED); gl.deleteSync(f);
};

const get = (url: string): Promise<Pixels> => load(url, { flip: true, how: { priority: 'low' } });
const texture = (p: Pixels, mips = false): THREE.Texture => sheet(p, false, 1, mips);
/** Rows y to y + h of it. */ const strip = (p: Pixels, y: number, h: number): THREE.Texture => texture({ data: p.data.subarray(y * p.width * 4, (y + h) * p.width * 4), width: p.width, height: h });

/** files: settles when it is our turn to load. */
export async function loadSheets(renderer: THREE.WebGLRenderer, small: boolean, files?: () => Promise<void>): Promise<Sheets> {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), eye = new THREE.Camera(), gl = renderer.getContext() as WebGL2RenderingContext; quad.frustumCulled = false;
  const target = (w: number, h: number, wrap: THREE.Wrapping): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: wrap, wrapT: wrap, colorSpace: THREE.NoColorSpace });
  /** Fills rows y..y + h; the last call also makes the smaller sizes. */
  const paint = (rt: THREE.WebGLRenderTarget, y: number, h: number, mat: THREE.Material): void => { const old = renderer.getRenderTarget(); rt.viewport.set(0, y, rt.width, h); rt.scissor.set(0, y, rt.width, h); rt.scissorTest = true; rt.texture.generateMipmaps = y + h >= rt.height; quad.material = mat; renderer.setRenderTarget(rt); renderer.render(quad, eye); renderer.setRenderTarget(old); };
  const flat = (frag: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms, vertexShader: VERT, fragmentShader: frag });
  // The driver hears of both programs before the files are on their way, and is asked for them when it has them: behind Direct3D they stand in a queue with a whole town, for seconds, and whoever draws earlier stops the page until then.
  const tile = target(256, 256, THREE.RepeatWrapping), cloth = flat(WEAVE, { tC: { value: null }, tG: { value: null } }), billow = flat(BILLOW, {}), old = renderer.getRenderTarget(); renderer.setRenderTarget(tile);
  const known = Promise.all([cloth, billow].map((mat) => { quad.material = mat; return renderer.compileAsync(quad, eye); })).then(() => idle(gl)); renderer.setRenderTarget(old);
  await files?.(); const at = `${import.meta.env.BASE_URL}assets/fx3/`, s = small ? '-s' : '', [a, b, o, e, m, signs] = await Promise.all([`a${s}`, `b${s}`, `o${s}`, `e${s}`, 'm', 'signs'].map((n) => get(`${at}${n}.webp`))); await known;
  const weave = async (c: Pixels, g: Pixels): Promise<THREE.Texture> => {
    const { width: W, height: H } = c, rt = target(W, H, THREE.ClampToEdgeWrapping); let last = Promise.resolve();
    for (let y = 0; y < H; y += ROWS) { const h = Math.min(ROWS, H - y), [p, q] = [c, g].map((x) => { const k = x.height / H; return strip(x, y * k, h * k); }); cloth.uniforms.tC.value = p; cloth.uniforms.tG.value = q; paint(rt, y, h, cloth); p.dispose(); q.dispose(); await last; last = idle(gl); } // one strip on the card, one on the way
    return rt.texture;
  };
  const A = await weave(a, o), B = await weave(b, e); paint(tile, 0, 256, billow); billow.dispose(); cloth.dispose(); quad.geometry.dispose(); return { a: A, b: B, m: texture(m), n: tile.texture, signs: texture(signs, true) };
}
