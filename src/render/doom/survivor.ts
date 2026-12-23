/** The punchline: one thing that came through without a scratch, tumbling past in front of the end of the world. Built in metres, posed relative to the (unshaken) camera. */
import * as THREE from 'three';
import type { DoomCause, Quality } from '../../types.ts';
import { sharedModels } from '../space/util.ts';
import type { Slices } from '../moon/geo.ts';
import { type DoomUniforms } from './globe.ts';
import { oncePicture } from '../../boot/once.ts';

const VERT = /* glsl */ `attribute vec4 aSurf; varying vec4 vC; varying vec4 vS; varying vec3 vN; varying vec3 vW; varying vec2 vU; varying vec3 vP;
void main() { vC = color; vS = aSurf; vP = position; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vU = uv; gl_Position = projectionMatrix * viewMatrix * w; }`;
/** Sun, the burning wreck as a big soft lamp from wherever it is, a faint sky, and a made-up studio of reflections so the glaze looks wet. */
const FRAG = /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform sampler2D uMap; uniform float uPrint, uCore, uGlow; uniform vec3 uSun; varying vec4 vC; varying vec4 vS; varying vec3 vN; varying vec3 vW; varying vec2 vU; varying vec3 vP;
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW); if (!gl_FrontFacing) N = -N; vec3 alb = vC.rgb; float rough = clamp(vS.y, 0.12, 1.0), metal = vS.z, ao = vC.a;
  float gr = texture(uNoise, vP * 0.21).g - 0.5, big = texture(uNoise, vP * 0.05).r - 0.5; N = normalize(N + (texture(uNoise, vP.yzx * 0.34).rgr - 0.5) * 0.10 * rough * (1.0 - uPrint));
  if (uPrint > 0.5) { if (vU.x > -0.5) { vec4 t = texture2D(uMap, vU); alb = t.rgb * t.rgb; } } else alb *= 1.0 + (gr * 0.5 + big * 0.4) * smoothstep(0.3, 0.7, rough);
  vec3 P = -vW, L = normalize(P), R = reflect(-V, N), H = normalize(uSun + V); float nl = dot(N, uSun), nv = clamp(dot(N, V), 1e-3, 1.0), a = rough * rough, nh = max(dot(N, H), 0.0), q = nh * nh * (a * a - 1.0) + 1.0;
  vec3 F0 = mix(vec3(0.045), alb, metal), F = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - nv, 5.0), dif = alb * (1.0 - metal);
  float wrap = clamp((nl + 0.22) / 1.22, 0.0, 1.0), D = a * a / (3.14159 * q * q); vec3 sun = vec3(1.0, 0.95, 0.88) * 3.3, fire = vec3(1.0, 0.44, 0.15) * (0.9 + 1.4 * uCore) * uGlow;
  vec3 c = dif * (sun * mix(wrap * wrap, max(nl, 0.0), 0.7) * (0.35 + 0.65 * ao) + vec3(0.10, 0.13, 0.22) * (0.6 + 0.4 * N.y + uPrint * 1.6) * ao);
  c += min(D * 0.25, 12.0) * F * sun * max(nl, 0.0) / (0.4 + 0.6 * nv);
  float fl = dot(N, L); c += dif * fire * max(fl * 0.6 + 0.4, 0.0) * max(fl * 0.6 + 0.4, 0.0) * ao * 1.3; // lit from behind by what is left of home
  float fr = max(dot(R, L), 0.0), k = 2.0 / (a * a + 0.004); c += F * fire * exp((fr - 1.0) * min(k, 40.0)) * 2.4 * ao; // and mirrored in the glaze
  float box = smoothstep(0.10, 0.45, R.y - abs(R.x) * 0.15) * smoothstep(1.2, 0.5, R.y); c += F * vec3(0.55, 0.66, 0.90) * box * (1.0 - rough) * ao * 0.9;
  gl_FragColor = vec4(min(c, vec3(40.0)), 1.0);
}`;

type Build = { pos: number[]; nor: number[]; col: number[]; surf: number[]; uv: number[] };
const blank = (): Build => ({ pos: [], nor: [], col: [], surf: [], uv: [] });
/** Adds a three geometry, painted one colour; uv kept only for the printed faces. */
const put = (b: Build, g: THREE.BufferGeometry, rgb: [number, number, number], rough: number, metal: number, m?: THREE.Matrix4, print = false) => {
  const s = (g.index ? g.toNonIndexed() : g); if (m) s.applyMatrix4(m); const p = s.attributes.position, n = s.attributes.normal, t = s.attributes.uv;
  for (let i = 0; i < p.count; i++) { b.pos.push(p.getX(i), p.getY(i), p.getZ(i)); b.nor.push(n.getX(i), n.getY(i), n.getZ(i)); b.col.push(...rgb, 1); b.surf.push(0, rough, metal, 0); if (print) b.uv.push(t.getX(i), t.getY(i)); else b.uv.push(-1, -1); }
};
const geo = (b: Build) => { const g = new THREE.BufferGeometry(), at = (n: string, a: number[], k: number) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); at('position', b.pos, 3); at('normal', b.nor, 3); at('color', b.col, 4); at('aSurf', b.surf, 4); at('uv', b.uv, 2); return g; };
const rounded = (w: number, h: number, r: number, d: number, bevel = 0.05) => { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y); return new THREE.ExtrudeGeometry(s, { depth: d, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6 }); };

/** The form. Everything in capitals, one box ticked. */
function form(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = 768, H = 1024; c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true })!, ink = '#1b1c1f', t = (s: string, px: number, X: number, Y: number, w = 700, a: CanvasTextAlign = 'left') => { x.font = `${w} ${px}px "Barlow Condensed","Arial Narrow",Arial,sans-serif`; x.textAlign = a; x.fillText(s, X, Y); };
  x.fillStyle = '#efece2'; x.fillRect(0, 0, W, H); x.fillStyle = ink; x.strokeStyle = ink;
  t('R.U.D. MUTUAL', 84, 56, 176, 800); t('ORBITAL LIABILITY DIVISION', 32, 58, 220, 500); x.fillRect(56, 242, W - 112, 6);
  t('INSURED PROPERTY', 30, 56, 300, 500); t('EARTH (1)', 96, 56, 386, 800); x.lineWidth = 3; x.beginPath(); x.moveTo(56, 416); x.lineTo(W - 56, 416); x.stroke();
  t('EXTENT OF DAMAGE', 30, 56, 466, 500); ['MINOR', 'COSMETIC', 'TOTAL LOSS'].forEach((s, i) => { const Y = 530 + i * 84; x.lineWidth = 6; x.strokeRect(60, Y - 46, 50, 50); t(s, 68, 140, Y, i === 2 ? 800 : 600); });
  x.strokeStyle = '#c3341f'; x.lineWidth = 15; x.lineCap = 'round'; x.beginPath(); x.moveTo(58, 676); x.lineTo(84, 706); x.lineTo(142, 622); x.stroke(); x.beginPath(); x.ellipse(300, 676, 205, 46, -0.03, 0.2, 6.6); x.lineWidth = 7; x.stroke();
  x.strokeStyle = ink; x.lineWidth = 3; x.beginPath(); x.moveTo(56, 790); x.lineTo(W - 56, 790); x.stroke(); t('DEDUCTIBLE', 30, 56, 836, 500); t('$250', 74, 56, 906, 800); t('PAGE 1 OF 1', 26, W - 56, 980, 500, 'right'); t('SIGNED', 30, 400, 836, 500); x.beginPath(); x.moveTo(400, 906); x.lineTo(W - 56, 906); x.stroke();
  const m = oncePicture(new THREE.CanvasTexture(c)); m.anisotropy = 8; return m;
}

/** Clipboard: 11 x 15 m of pressed board, a curling form with a dog-eared corner, a chrome clip, and a very small pen on a string. */
function* clipboard(): Slices<THREE.BufferGeometry> {
  const b = blank(), M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  put(b, rounded(11, 15, 0.7, 0.26), [0.20, 0.095, 0.042], 0.55, 0, M(0, 0, -0.26));
  const sheet = (w: number, h: number, z: number, curl: number, print: boolean, dx = 0, rot = 0) => { // paper: held at the top, lifting towards the bottom corner, right corner folded over
    const g = new THREE.PlaneGeometry(w, h, 22, 30), p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { let X = p.getX(i), Y = p.getY(i); const u = X / w + 0.5, v = 0.5 - Y / h, lift = curl * Math.pow(v, 2.4) * (0.35 + 0.9 * u * u); let Z = z + lift; const f = X - w / 2 - (Y + h / 2) + 2.1; if (f > 0 && print) { X -= f; Y += f; Z += 0.10 + Math.sin(Math.min(f / 2.1, 1) * 2.2) * 0.32; } p.setXYZ(i, X, Y, Z); }
    g.computeVertexNormals(); put(b, g, [0.80, 0.78, 0.71], 0.85, 0, M(dx, -0.55, 0, 0, 0, rot), print);
  };
  yield; sheet(9.7, 12.9, 0.06, 0.25, false, -0.1, 0.012); yield; sheet(9.7, 12.9, 0.12, 1.25, true); yield;
  put(b, rounded(4.6, 1.3, 0.35, 0.34, 0.08), [0.78, 0.79, 0.82], 0.22, 1, M(0, 6.35, 0.18)); put(b, new THREE.CylinderGeometry(0.30, 0.30, 4.0, 18).rotateZ(Math.PI / 2), [0.80, 0.81, 0.84], 0.18, 1, M(0, 6.85, 0.62)); put(b, rounded(2.4, 1.2, 0.45, 0.22, 0.06), [0.78, 0.79, 0.82], 0.24, 1, M(0, 7.55, 0.42, 0.35)); put(b, new THREE.TorusGeometry(0.34, 0.09, 8, 20), [0.80, 0.81, 0.84], 0.2, 1, M(0, 8.05, 0.62, 0.35)); yield;
  const cord = new THREE.CatmullRomCurve3([[1.9, 6.7, 0.7], [3.6, 7.6, 1.6], [5.6, 6.4, 1.9], [6.4, 4.0, 1.2], [7.3, 2.7, 0.9]].map((a) => new THREE.Vector3(...a as [number, number, number]))); put(b, new THREE.TubeGeometry(cord, 40, 0.055, 5), [0.75, 0.73, 0.66], 0.8, 0); yield;
  const pen = (g: THREE.BufferGeometry, y: number, c: [number, number, number], r: number, mt: number) => put(b, g, c, r, mt, M(7.3, 2.7, 0.9, 0.2, 0, 0.35).multiply(M(0, y, 0)));
  pen(new THREE.CylinderGeometry(0.15, 0.15, 1.5, 14), -0.85, [0.03, 0.09, 0.42], 0.25, 0); pen(new THREE.CylinderGeometry(0.15, 0.035, 0.36, 14), -1.78, [0.80, 0.81, 0.84], 0.2, 1); pen(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 14), -0.12, [0.80, 0.81, 0.84], 0.2, 1);
  return geo(b);
}
/** For whoever cannot wait: all of it, now. */
const drain = <T>(job: Slices<T>): T => { for (;;) { const r = job.next(); if (r.done) return r.value; } };
/** Only seen if the model library never arrived. */
const spareDonut = () => { const b = blank(); put(b, new THREE.TorusGeometry(5.6, 3, 24, 60), [0.50, 0.24, 0.09], 0.75, 0); put(b, new THREE.TorusGeometry(5.6, 3.05, 20, 60).applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, 0.35)), [0.82, 0.24, 0.40], 0.2, 0); return geo(b); };

export interface Survivor {
  mesh: THREE.Mesh;
  /** Builds and holds whatever would otherwise be made on first sight; the engine's warm-up draw then uploads it. */
  warm(): Slices;
  /** s = seconds since it showed up, clean = camera pose without shake, core = output of the wreck behind it 0..1.5. */
  update(s: number, cause: DoomCause, clean: THREE.Matrix4, fov: number, aspect: number, core: number): void;
  dispose(): void;
}
export function makeSurvivor(u: DoomUniforms, _q: Quality): Survivor {
  let map: THREE.CanvasTexture | null = null; const own: Record<string, THREE.BufferGeometry> = {}, white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
  const m = new THREE.ShaderMaterial({ uniforms: { uSun: u.uSun, uNoise: u.uNoise, uMap: { value: white }, uPrint: { value: 0 }, uCore: { value: 1 }, uGlow: { value: 1 } }, vertexShader: VERT, fragmentShader: FRAG, vertexColors: true, defines: { USE_COLOR_ALPHA: '' }, side: THREE.DoubleSide, toneMapped: false }), mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
  mesh.name = 'survivor'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false; let have = ''; const p = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), local = new THREE.Matrix4(), axis = new THREE.Vector3(0, 0, 1);
  const get = (kind: string) => { if (kind === 'form') { map ??= form(); return own.form ??= drain(clipboard()); } return sharedModels()?.donut() ?? (own.spare ??= spareDonut()); };
  const wear = (kind: string) => { if (have === kind) return; have = kind; mesh.geometry = get(kind); m.uniforms.uPrint.value = kind === 'form' ? 1 : 0; m.uniforms.uMap.value = map ?? white; };
  return {
    mesh, *warm() { map ??= form(); yield; own.form ??= yield* clipboard(); wear('form'); },
    update(s, cause, clean, fov, aspect, core) {
      mesh.visible = s > 0; if (s <= 0) return; const kind = cause === 'donut' ? 'form' : 'donut'; wear(kind);
      // in from the right, close enough to touch, then slower and slower towards a place at the lower left where it hangs for good
      const tall = aspect < 1, h = Math.tan(fov * Math.PI / 360), k = Math.exp(-s / 1.05), far = Math.exp(-s / 2.6), w = 1 - Math.exp(-s / 6), d = (tall ? 84 : 74) - 26 * far + 3 * Math.sin(s * 0.09) * w;
      const X = (tall ? 0.02 : -0.44) + (tall ? 1.75 : 1.62) * k + 0.05 * Math.sin(s * 0.13) * w, Y = (tall ? -0.52 : -0.40) - 0.22 * k + 0.04 * Math.sin(s * 0.10 + 1) * w; p.set(X * d * h * aspect, Y * d * h, -d);
      const spin = 1.5 * (1 - Math.exp(-s / 2.2)) + 0.13 * s; if (kind === 'form') { e.set(0.30 * Math.sin(s * 0.23 + 0.4) - 0.12, -0.62 + 0.9 * Math.sin(0.10 * s + 0.55 * (1 - Math.exp(-s / 1.4))), 0.62 - 0.42 * (1 - Math.exp(-s / 1.6)) + 0.18 * Math.sin(s * 0.17)); q.setFromEuler(e); } else { e.set(-1.05 + 0.55 * Math.sin(spin * 0.55), 0.35 + 0.45 * Math.sin(spin * 0.8 + 0.5), 0); q.setFromEuler(e); q2.setFromAxisAngle(axis, spin * 0.7); q.multiply(q2); }
      local.compose(p, q, one); mesh.matrix.multiplyMatrices(clean, local); mesh.matrixWorldNeedsUpdate = true; m.uniforms.uCore.value = core;
    },
    dispose() { for (const g of Object.values(own)) g.dispose(); map?.dispose(); white.dispose(); m.dispose(); },
  };
}
