/** The flip-books on the card: four pictures woven into two textures, so that a pixel of smoke costs two reads per frame of the book, and a tile of fine billows worked out on the spot. */
import * as THREE from 'three';

export interface Sheets { /** right, left, top, opacity */ a: THREE.Texture; /** bottom, front, back, fire */ b: THREE.Texture; /** motion */ m: THREE.Texture; /** billow height, slope x, slope y, wisps */ n: THREE.Texture }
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
const pause = (): Promise<void> => new Promise((r) => setTimeout(r));

async function picture(url: string): Promise<THREE.Texture> {
  const r = await fetch(url, { priority: 'low' } as RequestInit); if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const t = new THREE.Texture(await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t;
}

export async function loadSheets(renderer: THREE.WebGLRenderer, small: boolean): Promise<Sheets> {
  const at = `${import.meta.env.BASE_URL}assets/fx3/`, s = small ? '-s' : '', [a, b, o, e, m] = await Promise.all([`a${s}`, `b${s}`, `o${s}`, `e${s}`, 'm'].map((n) => picture(`${at}${n}.webp`)));
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), eye = new THREE.Camera(); quad.frustumCulled = false;
  const paint = (w: number, h: number, frag: string, c: THREE.Texture | null, g: THREE.Texture | null, wrap: THREE.Wrapping): THREE.Texture => {
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: wrap, wrapT: wrap, colorSpace: THREE.NoColorSpace }), old = renderer.getRenderTarget();
    const mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { tC: { value: c }, tG: { value: g } }, vertexShader: VERT, fragmentShader: frag }); quad.material = mat;
    renderer.setRenderTarget(rt); renderer.render(quad, eye); renderer.setRenderTarget(old); mat.dispose(); for (const t of [c, g]) if (t) { (t.image as ImageBitmap).close(); t.dispose(); } return rt.texture;
  };
  const { width: W, height: H } = a.image as ImageBitmap, C = THREE.ClampToEdgeWrapping, A = paint(W, H, WEAVE, a, o, C); await pause();
  const B = paint(W, H, WEAVE, b, e, C); await pause(); const n = paint(256, 256, BILLOW, null, null, THREE.RepeatWrapping); quad.geometry.dispose(); return { a: A, b: B, m, n };
}
