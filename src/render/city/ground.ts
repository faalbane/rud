/**
 * Streets and land at y = 0. One analytic, derivative-filtered surface shader (shared with terrain.ts), fed by maps that are
 * baked on the GPU on the first update():
 *   tLight  rgb = irradiance of every street light, storefront and floodlight; a = sky visibility (ambient occlusion)
 *   tCity   r = roof height / 256, g = lit-window density, b = warm..cool, a = sun visibility (long building shadows)
 *   tDamage r = scorch, g = crater/rubble dust, b = water, a = embers (fade)
 *   tSpill  r = metres inside a fuel pool / 8 + 0.5, g = heat of the burning fuel; redrawn from SimView.pools while they change
 * Tyre marks, scrapes and glass litter are one instanced decal draw on top.
 * water.ts reuses tCity to mirror the skyline.
 */
import * as THREE from 'three';
import { CITY, SIM_DT } from '../../config.ts';
import { cellIndex } from '../../sim/city.ts';
import { hash2 } from '../../sim/rng.ts';
import type { BlockKind, CityLayout, FuelPool, Quality, SimEvent, SimView, StructureDef } from '../../types.ts';
import { ENV_UNIFORMS, SKY_GLSL, SUN_DIR } from '../env.ts';
import type { FrameCtx, RenderModule } from '../module.ts';

/** World rectangle covered by the baked maps. */
export const MAP = { x0: -576, z0: -480, w: 1152, d: 960 } as const;
const KINDS: BlockKind[] = ['city', 'park', 'stadium', 'refinery', 'port', 'lot', 'suburb', 'plaza', 'substation'];

// ───────────────────────────── Blast lights (explosions reflected by street and sea) ─────────────────────────────

const BLASTS = 3;
export const BLAST = {
  uBlastPos: { value: Array.from({ length: BLASTS }, () => new THREE.Vector4(0, -1e4, 0, 1)) }, // xyz, w = source radius
  uBlastCol: { value: Array.from({ length: BLASTS }, () => new THREE.Vector3()) },
};
const blast = { external: false, stamp: -1, life: new Float32Array(BLASTS), peak: Array.from({ length: BLASTS }, () => new THREE.Vector3()) };

/** Drive the explosion light yourself (slot 0), intensity in candela like THREE.PointLight (about 1e5 for a big fireball). Once called, the automatic event-driven light is off until reset. */
export function setBlast(pos: THREE.Vector3, color: THREE.Color, intensity: number): void {
  if (!blast.external) for (const c of BLAST.uBlastCol.value) c.set(0, 0, 0);
  blast.external = true;
  BLAST.uBlastPos.value[0].set(pos.x, pos.y, pos.z, Math.min(40, Math.max(5, Math.sqrt(Math.max(intensity, 0)) * 0.07)));
  BLAST.uBlastCol.value[0].set(color.r, color.g, color.b).multiplyScalar(intensity);
}
function fireBlast(x: number, y: number, z: number, power: number, radius: number) {
  if (blast.external) return;
  let k = 0; for (let i = 1; i < BLASTS; i++) if (blast.life[i] * blast.peak[i].x < blast.life[k] * blast.peak[k].x) k = i;
  blast.life[k] = 1; blast.peak[k].set(1, 0.42, 0.12).multiplyScalar(80000 * power);
  BLAST.uBlastPos.value[k].set(x, Math.max(y, 6), z, radius * 0.5);
}
function clearBlast() { blast.external = false; blast.life.fill(0); for (const c of BLAST.uBlastCol.value) c.set(0, 0, 0); }

// ───────────────────────────── Scars: what is left of a crash outside the baked maps ─────────────────────────────

const SCARS = 8;
/** x, z, radius of the hole, time it was made. tDamage ends at the edge of town; beyond it the ground works these out per pixel, and the plants per plant. */
export const SCAR = { uScar: { value: Array.from({ length: SCARS }, () => new THREE.Vector4()) }, uScars: { value: 0 } }; let nextScar = 0;
export function addScar(x: number, z: number, r: number, time: number): void {
  const L = SCAR.uScar.value; for (let i = 0; i < SCAR.uScars.value; i++) { const s = L[i]; if (Math.hypot(s.x - x, s.y - z) < Math.max(s.z, r) * 0.8) { if (r > s.z) s.set(x, z, r, time); return; } } // the same bang, reported twice
  L[nextScar].set(x, z, r, time); nextScar = (nextScar + 1) % SCARS; SCAR.uScars.value = Math.min(SCARS, SCAR.uScars.value + 1);
}
export function clearScars(): void { SCAR.uScars.value = nextScar = 0; }
export const SCAR_GLSL = `\n#ifndef RUD_SCAR\n#define RUD_SCAR\nuniform vec4 uScar[${SCARS}]; uniform int uScars;\n#endif\n`;
/** Needs tFbm, tDetail and uTime. Changes colour and slope; out: x = soot, y = heat (emitted light: scarFire). */
export const SCAR_PAINT_GLSL = /* glsl */ `${SCAR_GLSL}
vec2 scars(vec2 p, float fm, inout vec3 alb, inout vec2 bump, inout float rough) {
  vec2 o = vec2(0.0); for (int i = 0; i < uScars; i++) {
    vec4 s = uScar[i]; vec2 v = p - s.xy; float d = length(v), r = s.z; if (d > r * 4.4) continue; vec2 dir = v / max(d, 0.01); vec4 n = texture2D(tFbm, p / 7.0), m = texture2D(tFbm, p / 23.0 + 0.4), e = texture2D(tDetail, p / 6.0);
    float ray = textureLod(tFbm, dir * 0.31 + s.xy * 0.013, 2.0).g * 0.6 + textureLod(tFbm, dir * 0.95 + s.xy * 0.007, 2.0).r * 0.4, reach = r * (1.45 + 5.5 * max(0.0, ray - 0.40)), q = d + (n.r - 0.5) * r * 0.45;
    float throw_ = smoothstep(reach * 1.55, reach * 0.6, q), soot = smoothstep(reach * 1.25, reach * 0.55, q + (m.g - 0.5) * r * 0.7), bowl = smoothstep(r * 0.98, r * 0.70, q), lip = smoothstep(r * 0.34, 0.0, abs(q - r));
    alb = mix(alb, vec3(0.150, 0.118, 0.088) * (0.55 + 0.9 * n.b), throw_ * 0.75); alb = mix(alb, vec3(0.011, 0.010, 0.009) * (0.6 + 1.2 * m.b), soot * (0.90 - 0.35 * lip)); alb = mix(alb, vec3(0.040, 0.031, 0.024) * (0.35 + 1.3 * n.b * e.b) * mix(0.35, 1.0, smoothstep(0.0, r * 0.8, d)), bowl);
    bump += dir * (1.25 * smoothstep(r * 0.25, r * 0.85, d) * smoothstep(r * 1.02, r * 0.88, d) - 0.95 * smoothstep(r * 1.5, r * 1.02, d) * smoothstep(r * 0.92, r * 1.02, d)) + (n.rg - 0.5) * 0.45 * throw_ + (e.rg - 0.5) * 0.8 * max(bowl, throw_ * 0.4) * clamp(1.4 - fm * 2.0, 0.0, 1.0); rough = mix(rough, 0.9, throw_);
    float age = uTime - s.w, hot = exp(-age / 14.0) * smoothstep(r * 1.5, r * 0.3, q); o = max(o, vec2(max(soot, bowl), hot)); }
  return o;
}
vec3 scarFire(vec2 p, float hot) { if (hot < 0.004) return vec3(0.0); vec4 dt = texture2D(tDetail, p / 6.0); return vec3(9.0, 1.9, 0.22) * hot * (0.02 + 0.6 * smoothstep(0.50, 0.72, texture2D(tFbm, p / 13.0).r)) * (0.05 + 1.1 * smoothstep(0.25, 0.7, dt.a) + 1.7 * pow(smoothstep(0.50, 0.85, texture2D(tFbm, p / 1.9).b), 2.0)) * (0.8 + 0.2 * sin(uTime * 5.0 + dt.b * 40.0)); }
`;

// ───────────────────────────── GLSL shared by every ground-like material ─────────────────────────────

/** Sphere test against the camera frustum, no allocation. */
/** three's shared default shadow material picks its program by whatever was drawn before it, so the warm-up cannot reach every variant; own ones always can. */
export const plainDepth = () => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });

export class Culler {
  private p = new Float32Array(24); private m = new THREE.Matrix4(); x = 0; y = 0; z = 0;
  /** Distances are multiplied by this: a long lens needs better LODs. */ zoom = 1;
  update(c: THREE.PerspectiveCamera) {
    const e = this.m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements; this.x = c.position.x; this.y = c.position.y; this.z = c.position.z; this.zoom = 1.7320508 / c.projectionMatrix.elements[5];
    for (let i = 0; i < 6; i++) { const r = i >> 1, s = i & 1 ? 1 : -1, o = i * 4, a = e[3] + s * e[r], b = e[7] + s * e[4 + r], d = e[11] + s * e[8 + r], w = e[15] + s * e[12 + r], l = 1 / Math.sqrt(a * a + b * b + d * d); this.p[o] = a * l; this.p[o + 1] = b * l; this.p[o + 2] = d * l; this.p[o + 3] = w * l; }
  }
  /** Metres to the camera, in view or not. */
  distance(x: number, y: number, z: number): number { return Math.hypot(x - this.x, y - this.y, z - this.z); }
  /** Zoom-corrected distance to the camera, or -1 when out of view. */
  see(x: number, y: number, z: number, r: number): number {
    const p = this.p; for (let i = 0; i < 24; i += 4) if (p[i] * x + p[i + 1] * y + p[i + 2] * z + p[i + 3] < -r) return -1;
    const dx = x - this.x, dy = y - this.y, dz = z - this.z; return Math.sqrt(dx * dx + dy * dy + dz * dz) * this.zoom;
  }
}

export const NOISE_GLSL = /* glsl */ `
#ifndef RUD_NOISE
#define RUD_NOISE
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** Box-filtered |d| < hw, w = filter width. */
float bar(float d, float hw, float w) { return max(0.0, min(d + 0.5 * w, hw) - max(d - 0.5 * w, -hw)) / w; }
/** Box-filtered periodic dash: 'on' metres every 'per'. */
float dash(float s, float per, float on, float w) { vec2 e = vec2(s + 0.5 * w, s - 0.5 * w); e = floor(e / per) * on + min(mod(e, per), on); return (e.x - e.y) / w; }
#endif
`;

/** Mirror rays against the baked skyline. Returns emitted light and hit flag. */
export const TRACE_GLSL = /* glsl */ `
uniform sampler2D tCity;
vec2 mapUV(vec2 p) { return (p - vec2(${MAP.x0}.0, ${MAP.z0}.0)) / vec2(${MAP.w}.0, ${MAP.d}.0); }
/** soft: 0 = individual windows, 1 = blurred average. */
vec3 facadeGlow(vec3 p, vec3 c, float soft) {
  vec2 m = mapUV(p.xz), px = 2.0 / vec2(1152.0, 960.0); // which way does the wall run?
  float gx = abs(textureLod(tCity, m + vec2(px.x, 0.0), 0.0).r - textureLod(tCity, m - vec2(px.x, 0.0), 0.0).r), gz = abs(textureLod(tCity, m + vec2(0.0, px.y), 0.0).r - textureLod(tCity, m - vec2(0.0, px.y), 0.0).r);
  float u = gx > gz ? p.z : p.x, fl = floor(p.y / 3.7), bay = floor(u / 3.1);
  vec2 col = vec2(h21(vec2(bay, floor(c.b * 9.0))), h21(vec2(bay + 1.0, floor(c.b * 9.0)))); float cr = mix(col.x, col.y, smoothstep(0.25, 0.75, fract(u / 3.1))); // vertical streak per bay
  float r = h21(vec2(bay, fl * 7.0 + floor(c.b * 9.0)));
  float lit = step(r, c.g) * step(0.12, fract(u / 3.1)) * step(0.25, fract(p.y / 3.7));
  float e = mix(lit * (0.5 + 2.6 * fract(r * 57.0)), c.g * (0.25 + 1.7 * cr * cr), soft);
  vec3 tint = mix(vec3(1.0, 0.55, 0.22), vec3(0.62, 0.8, 1.0), smoothstep(0.35, 0.9, c.b + (mix(fract(r * 91.0), cr, soft) - 0.5) * 0.4));
  vec3 e3 = tint * e * 2.1;
  float shop = mix(1.0 - smoothstep(3.4, 5.2, p.y), exp(-p.y * 0.14), soft) * step(0.08, c.g);
  float sr = mix(h21(vec2(floor(u / 7.5), floor(c.b * 31.0))), h21(vec2(floor(u / 7.5) + 1.0, floor(c.b * 31.0))), smoothstep(0.7, 1.0, fract(u / 7.5)));
  e3 = mix(e3, mix(vec3(1.0, 0.62, 0.3), vec3(0.45, 0.85, 1.0), smoothstep(0.70, 0.78, sr)) * (0.4 + 3.2 * sr), shop * 0.85);
  return e3 + vec3(0.02, 0.024, 0.042);
}
vec4 cityTrace(vec3 ro, vec3 rd, int steps, float t0, float grow, float soft) {
  float t = t0, tp = 0.0;
  for (int i = 0; i < steps; i++) {
    vec3 p = ro + rd * t;
    if (p.y > 246.0) break;
    vec2 uv = mapUV(p.xz);
    if (uv.y < 0.0 || abs(uv.x - 0.5) > 0.5) break;
    if (uv.y < 1.0) {
      vec4 c = textureLod(tCity, uv, 0.0);
      if (p.y < c.r * 256.0 - 0.6) {
        float a = tp, b = t;
        for (int k = 0; k < 5; k++) { float m = 0.5 * (a + b); vec3 q = ro + rd * m; vec4 cm = textureLod(tCity, mapUV(q.xz), 0.0); if (q.y < cm.r * 256.0 - 0.6) b = m; else a = m; }
        p = ro + rd * b; c = textureLod(tCity, mapUV(p.xz + normalize(rd.xz) * 2.5), 0.0); // colour from inside the wall, not its filtered edge
        return vec4(facadeGlow(p, c.rgb, max(soft, smoothstep(50.0, 160.0, b))), 1.0);
      }
    }
    tp = t; t += t0 + t * grow;
  }
  return vec4(0.0);
}
`;

/** Explosion light: diffuse irradiance and an elongated wet highlight. */
export const BLAST_GLSL = /* glsl */ `
uniform vec4 uBlastPos[${BLASTS}]; uniform vec3 uBlastCol[${BLASTS}];
vec3 blastDiffuse(vec3 wp, vec3 n) {
  vec3 e = vec3(0.0);
  for (int i = 0; i < ${BLASTS}; i++) { vec3 l = uBlastPos[i].xyz - wp; float d2 = dot(l, l) + uBlastPos[i].w * uBlastPos[i].w; e += uBlastCol[i] * max(dot(n, l) / sqrt(d2), 0.0) / d2; }
  return e;
}
/** Reflection of glowing balls: angular distance between mirror ray and ball, stretched vertically by roughness. */
vec3 blastMirror(vec3 wp, vec3 r, float rough) {
  vec3 e = vec3(0.0);
  for (int i = 0; i < ${BLASTS}; i++) {
    vec3 l = uBlastPos[i].xyz - wp; float d = length(l); vec3 ld = l / d;
    float az = length(cross(normalize(vec3(r.x, 1e-4, r.z)), normalize(vec3(ld.x, 0.0, ld.z))));
    float ang = uBlastPos[i].w / d, sx = ang + rough * 0.10, sy = ang + rough * 0.55;
    float x = az / sx, y = (r.y - ld.y) / sy;
    e += uBlastCol[i] * exp(-x * x - y * y) * step(0.0, dot(r.xz, ld.xz)) * 0.03 / (uBlastPos[i].w * uBlastPos[i].w) * (ang / sx) * smoothstep(1.0, 0.7, d / 2600.0);
  }
  return e;
}
`;

/**
 * groundSurf(): the whole land surface as a function of (district-local) position. Requires NOISE_GLSL.
 * Every marking is integrated over the pixel footprint, every texture is mip-mapped: no shimmer from 2 m to 2 km.
 */
export const GROUND_GLSL = /* glsl */ `
uniform sampler2D tDetail, tFbm; uniform highp sampler2D tBlocks; uniform vec4 uPond;
struct Surf { vec3 alb; float rough; float puddle; vec2 n; float metal; float road; };
const vec2 ORG = vec2(${CITY.X0}.0, ${CITY.Z0}.0);
const vec2 STAD = vec2(-288.0, -96.0), DINER = vec2(3.0, 5.0); // the latter: which park has the donuts
const float PORT_X = -236.0; // containers west of it, a promenade east
float gDamp, gZone = -1.0; // gZone: 0 road, 1 pavement, 2 plot (set per triangle so MSAA smooths the boundary), -1 = work it out
float gSouth; // 1 = the harbour front exists in this district
int blockKind(vec2 id) {
  if (id.x >= 0.0 && id.x < ${CITY.COLS}.0 && id.y >= 0.0 && id.y < ${CITY.ROWS}.0) return int(texelFetch(tBlocks, ivec2(id), 0).r * 255.0 + 0.5);
  float h = h21(id + 3.7); return h < 0.07 ? 1 : h < 0.4 ? 6 : h < 0.55 ? 5 : 0;
}
float roundBox(vec2 q, float r) { q += r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float puddles(vec2 p, float bias) {
  float f = texture2D(tFbm, p / 83.0).r * 0.6 + texture2D(tFbm, p / 21.0 + 0.37).g * 0.4;
  gDamp = smoothstep(0.42, 0.63, f + bias); return smoothstep(0.60, 0.68, f + bias);
}
Surf asphalt(vec2 p) {
  vec4 d = texture2D(tDetail, p / 2.6), m = texture2D(tFbm, p / 13.0), c = texture2D(tDetail, p / 17.0 + 0.21), big = texture2D(tFbm, p / 140.0);
  Surf s;
  float v = 0.050 + 0.030 * (d.b - 0.5) + 0.030 * (m.r - 0.5) + 0.035 * (big.g - 0.5);
  // resurfaced rectangles and trench cuts
  vec2 pc = floor(p / vec2(11.0, 17.0)), pf = fract(p / vec2(11.0, 17.0)); float ph = h21(pc);
  if (ph < 0.17) { vec2 q = abs(pf - 0.5) - vec2(0.16 + 0.3 * h21(pc + 9.1), 0.12 + 0.34 * h21(pc + 4.7)); float e = max(q.x * 11.0, q.y * 17.0); float in_ = smoothstep(0.05, -0.05, e); v = mix(v, v * (ph < 0.09 ? 0.62 : 1.35), in_); v *= 1.0 - 0.45 * exp(-abs(e) * 14.0); }
  v *= 1.0 - 0.62 * smoothstep(0.35, 0.8, c.a);
  v *= 1.0 - 0.35 * smoothstep(0.62, 0.8, m.g) * smoothstep(0.4, 0.7, texture2D(tFbm, p / 31.0).b); // oil
  s.alb = v * vec3(1.0, 0.98, 1.01); s.rough = 0.46 - 0.16 * m.b + 0.12 * (d.b - 0.5); s.n = (d.rg - 0.5) * 0.42 + (texture2D(tDetail, p / 9.0).rg - 0.5) * 0.12; s.metal = 0.0; s.road = 1.0; s.puddle = 0.0;
  return s;
}
/** Square paving slabs of size 'z' with recessed, slightly tilted joints. */
void slabs(out Surf s, vec2 p, vec2 fw, vec2 z, vec3 col, float vary, float joint) {
  vec2 id = floor(p / z); float h = h21(id), j = 1.0 - (1.0 - dash(p.x + joint, z.x, joint * 2.0, fw.x)) * (1.0 - dash(p.y + joint, z.y, joint * 2.0, fw.y));
  float fade = clamp(1.4 - max(fw.x / z.x, fw.y / z.y) * 1.6, 0.0, 1.0);
  vec4 m = texture2D(tFbm, p / 9.0), d = texture2D(tDetail, p / 1.9);
  s.alb = col * (1.0 + vary * (h - 0.5) * fade) * (0.78 + 0.44 * m.r) * (0.9 + 0.2 * d.b) * (1.0 - 0.55 * j);
  s.alb *= 1.0 - 0.14 * smoothstep(0.5, 0.75, texture2D(tFbm, p / 4.3 + 0.5).g);
  s.n = (d.rg - 0.5) * 0.16 + (vec2(h, h21(id + 7.7)) - 0.5) * 0.035 * fade; s.rough = 0.50 - 0.16 * m.b; s.road = 0.0; s.metal = 0.0; s.puddle = 0.0;
}
void grass(out Surf s, vec2 p) {
  vec4 d = texture2D(tFbm, p / 2.3), m = texture2D(tFbm, p / 17.0), l = texture2D(tFbm, p / 71.0);
  s.alb = mix(vec3(0.020, 0.036, 0.011), vec3(0.052, 0.068, 0.022), d.b * 0.6 + m.r * 0.5) * (0.65 + 0.7 * l.r);
  s.n = (d.rg - 0.5) * 0.7; s.rough = 0.72; s.puddle = 0.0; s.road = 0.0; s.metal = 0.0;
}
float gWear; // what is left of the paint here
float wear(vec2 p) { return smoothstep(0.24, 0.52, texture2D(tFbm, p / 3.7).r * 0.7 + texture2D(tDetail, p / 2.6).b * 0.35) * (1.0 - 0.8 * smoothstep(0.4, 0.7, texture2D(tDetail, p / 17.0 + 0.21).a)); }
void paint(inout Surf s, vec3 c, float k) {
  k *= 0.25 + 0.75 * gWear; s.alb = mix(s.alb, c, k); s.rough = mix(s.rough, 0.34, k); s.n *= 1.0 - 0.6 * k;
}
const vec3 WHITE = vec3(0.56, 0.56, 0.54), YELLOW = vec3(0.60, 0.36, 0.045);

/** a = (metres right of the centre line when driving away from the junction, metres from the junction centre). */
void roadMarks(inout Surf s, vec2 a, vec2 fw, vec2 p, float seed) {
  float ax = abs(a.x), al = abs(a.y), body = smoothstep(16.0, 16.0 + fw.y, al), side = a.x * a.y > 0.0 ? 1.0 : 0.0; // side: approaching lanes
  float w = bar(ax - 3.43, 0.065, fw.x) * dash(a.y + 96.0, 8.0, 3.0, fw.y) * body;
  w += bar(ax - 7.4, 0.05, fw.x) * body * 0.85;
  float t = min(min(abs(a.y - 16.2), 1e3), 1e3); // parking bay ticks
  if (al > 16.0) { float k = a.y < 0.0 ? a.y + 96.0 : a.y; float bay = mod(k - 16.2 + 3.8, 7.6) - 3.8; w += bar(bay, 0.05, fw.y) * smoothstep(7.4, 7.4 + fw.x, ax) * step(k, 79.0) * step(16.0, k) * 0.85; }
  w += bar(al - 12.8, 1.5, fw.y) * dash(a.x + 60.0, 1.2, 0.6, fw.x) * smoothstep(9.7, 9.6, ax);
  w += bar(al - 15.35, 0.22, fw.y) * side * step(ax, 7.4) * step(0.3, ax);
  // arrows: left turn inside, straight/right outside
  if (side > 0.5 && al > 18.0 && al < 27.0) {
    float lane = ax < 3.43 ? 1.72 : 5.35; vec2 q = vec2(ax - lane, al - 22.0); float f = max(fw.x, fw.y);
    float shaft = bar(q.x, 0.07, f) * bar(q.y - 0.7, 1.6, f), head; // q.y < 0 is towards the junction
    if (ax < 3.43) { vec2 r = vec2(q.x + 0.62, q.y + 0.9); head = clamp(0.5 - (max(abs(r.y) - (r.x + 0.42) * 0.85, r.x - 0.12)) / f, 0.0, 1.0); shaft += bar(q.x + 0.25, 0.32, f) * bar(q.y + 0.9, 0.08, f); }
    else { vec2 r = vec2(q.x, q.y + 1.6); head = clamp(0.5 - (max(abs(r.x) - (r.y + 0.55) * 0.62, r.y - 0.5)) / f, 0.0, 1.0); }
    w += min(shaft + head, 1.0);
  }
  float y = (bar(ax - 0.17, 0.055, fw.x)) * body;
  paint(s, WHITE, min(w, 1.0)); paint(s, YELLOW, min(y, 1.0));
  // polished wheel tracks, rubber before the stop line, oil down the middle of the lane
  float lx = ax < 3.43 ? ax - 1.75 : ax - 5.1, tr = exp(-pow((abs(lx) - 0.78) * 3.2, 2.0)) * step(ax, 7.3), brake = side * smoothstep(34.0, 16.0, al) * step(10.0, al);
  s.alb *= 1.0 - tr * (0.12 + 0.35 * brake); s.rough -= tr * 0.07; s.alb *= 1.0 - 0.35 * exp(-lx * lx * 5.0) * (0.3 + brake) * step(ax, 7.3) * texture2D(tFbm, p / 5.0).g;
  // manholes and gully grates
  float m = h21(vec2(seed, 3.0)), my = 20.0 + 24.0 * fract(m * 17.0); vec2 mq = vec2(a.x - (m < 0.5 ? 1.75 : -5.1), al - my); float mr = length(mq), mf = max(fw.x, fw.y);
  if (mr < 1.4) { float k = clamp(0.5 - (mr - 0.36) / mf, 0.0, 1.0), ring = bar(mr - 0.36, 0.035, mf); float tread = dash(mq.x + 4.0, 0.07, 0.035, mf) * dash(mq.y + 4.0, 0.07, 0.035, mf);
    s.alb = mix(s.alb, vec3(0.10) * (0.6 + 0.8 * tread), k); s.alb *= 1.0 - 0.8 * ring; s.metal = k * 0.7; s.rough = mix(s.rough, 0.32, k); s.alb *= 1.0 - 0.3 * smoothstep(1.2, 0.4, mr) * (1.0 - k); }
  vec2 gq = vec2(ax - 9.62, al - 30.0); float gr = bar(gq.x, 0.24, fw.x) * bar(gq.y, 0.5, fw.y); s.alb = mix(s.alb, vec3(0.012) + 0.05 * dash(gq.y + 4.0, 0.1, 0.045, fw.y), gr);
}

// These finish what groundDetail() has laid. s = the ground, g = the paving that goes on it, wet = puddles
void parkSurf(inout Surf s, Surf g, float wet, vec2 b, vec2 p, vec2 fw, vec2 id) {
  bool diner = id == DINER, glassh = id == vec2(0.0, 1.0);
  vec2 wob = (texture2D(tFbm, p / 60.0).rg - 0.5) * 9.0; float f = max(fw.x, fw.y), r;
  r = abs(length((b + wob * 0.6) * vec2(1.0, 1.08)) - 24.0) - 1.6;                             // loop
  r = min(r, abs(b.x - b.y + wob.x * 0.7) * 0.7071 - 1.3);                                     // diagonal
  if (glassh) r = min(min(abs(abs(b.x) - 11.0) - 2.2, abs(abs(b.y) - 27.5) - 2.0), 9.0);
  if (diner) r = min(r, roundBox(abs(b - vec2(0.0, 9.0)) - vec2(19.0, 14.5), 4.0));
  float k = clamp(0.5 - r / f, 0.0, 1.0), edge = bar(r - 0.08, 0.09, f);
  s.alb = mix(s.alb, g.alb, k); s.rough = mix(s.rough, g.rough, k); s.n = mix(s.n, g.n, k); s.alb = mix(s.alb, vec3(0.24), edge * 0.7);
  s.puddle = k * wet;
  // pond
  vec2 pq = (p - uPond.xy) / uPond.zw; float pr = (length(pq) - 1.0) * min(uPond.z, uPond.w) + wob.x * 0.25;
  float w = clamp(0.5 - pr / f, 0.0, 1.0), rim = bar(pr - 0.35, 0.35, f);
  s.alb = mix(s.alb, vec3(0.22, 0.2, 0.18) * (0.6 + 0.6 * h21(floor(p * 1.4))), rim); s.alb = mix(s.alb, vec3(0.006, 0.012, 0.012), w); s.rough = mix(s.rough, 0.05, w); s.puddle = max(s.puddle * (1.0 - rim), w); s.n *= 1.0 - w;
}
void stadiumSurf(inout Surf s, vec2 q, vec2 p, vec2 fw) {
  float e = length(q / vec2(62.0, 50.0)), f = max(fw.x, fw.y);
  if (e < 1.04) {
    s.alb = mix(vec3(0.17, 0.045, 0.03), s.alb, smoothstep(1.0 - f * 0.02, 1.0 + f * 0.02, e)); s.rough = 0.6; s.puddle = 0.0;  // running track colour surround
    float trk = dash((1.0 - e) * 50.0, 1.25, 0.09, f); s.alb = mix(s.alb, vec3(0.5), trk * step(0.88, e) * step(e, 1.0) * 0.6);
    vec2 h = vec2(45.0, 28.5); float g = roundBox(abs(q) - h, 2.0), gk = clamp(0.5 - g / f, 0.0, 1.0);
    if (gk > 0.0) {
      Surf t = s; vec4 lawn = texture2D(tFbm, p / 2.3); float st = dash(q.x + 180.0, 11.25, 5.625, fw.x), st2 = dash(q.y + 180.0, 11.4, 5.7, fw.y);
      t.alb = vec3(0.045, 0.115, 0.026) * (0.72 + 0.36 * st + 0.16 * st2) * (0.8 + 0.4 * lawn.b); t.n = (lawn.rg - 0.5) * 0.7 * 0.35; t.rough = 0.6;
      vec2 a = abs(q); vec2 L = vec2(42.0, 26.0); float ln = 0.0, lw = 0.07;
      float ins = step(a.x, L.x + 0.1) * step(a.y, L.y + 0.1);
      ln += (bar(a.x - L.x, lw, fw.x) + bar(a.y - L.y, lw, fw.y) + bar(q.x, lw, fw.x)) * ins;
      ln += bar(length(q) - 7.5, lw, f) + clamp(0.5 - (length(q) - 0.25) / f, 0.0, 1.0);
      vec2 bx = vec2(L.x - 13.5, 16.5); ln += bar(a.x - bx.x, lw, fw.x) * step(a.y, bx.y) + bar(a.y - bx.y, lw, fw.y) * step(bx.x, a.x) * step(a.x, L.x);
      vec2 b5 = vec2(L.x - 4.5, 7.5); ln += bar(a.x - b5.x, lw, fw.x) * step(a.y, b5.y) + bar(a.y - b5.y, lw, fw.y) * step(b5.x, a.x) * step(a.x, L.x);
      ln += bar(length(vec2(a.x - (L.x - 9.0), q.y)) - 7.5, lw, f) * step(a.x, bx.x);
      t.alb = mix(t.alb, vec3(0.62), min(ln, 1.0) * 0.9);
      s.alb = mix(s.alb, t.alb, gk); s.n = mix(s.n, t.n, gk);
    }
  }
}
void yard(inout Surf s, vec2 b, vec2 p, vec2 fw, int kind) { // refinery, port and substation concrete
  float st = texture2D(tFbm, p / 27.0).r * texture2D(tFbm, p / 7.0).g; s.alb *= mix(1.0, 0.35, smoothstep(0.26, 0.40, st)); s.rough -= 0.15 * smoothstep(0.26, 0.4, st);
  s.alb *= 1.0 - 0.5 * smoothstep(0.35, 0.8, texture2D(tDetail, p / 23.0).a); s.road = 0.6;
  if (kind == 3) { // bund walls and hazard hatching around the tank bays
    vec2 q = abs(mod(b + 48.0, 32.0) - 16.0); float e = 14.6 - max(q.x, q.y); float wall = bar(e, 0.18, max(fw.x, fw.y));
    s.alb = mix(s.alb, vec3(0.30, 0.285, 0.25), wall); s.alb *= 1.0 - 0.45 * exp(-max(e, 0.0) * 1.6) * step(0.18, e);
    float hz = bar(e + 0.75, 0.35, max(fw.x, fw.y)) * dash(p.x + p.y, 1.4, 0.7, fw.x + fw.y); paint(s, YELLOW, hz);
  }
  if (kind == 4) { // slot grid and straddle lanes
    float g = max(dash(b.x + 48.0, 18.5, 0.12, fw.x), dash(b.y + 48.0, 12.6, 0.12, fw.y)); paint(s, WHITE, g * 0.8);
    paint(s, YELLOW, (bar(mod(b.x + 48.0, 18.5) - 9.2, 0.09, fw.x) + bar(mod(b.x + 48.0, 18.5) - 11.6, 0.09, fw.x)));
    float tr = dash(b.x + 49.0, 18.5, 1.2, fw.x); s.alb *= 1.0 - 0.35 * tr * texture2D(tFbm, p / 11.0).g * 1.6;
  }
  if (kind == 8) { float gv = texture2D(tFbm, p / 1.7).b; s.alb = mix(vec3(0.10, 0.10, 0.105), vec3(0.24, 0.235, 0.23), gv) * (0.7 + 0.5 * texture2D(tFbm, p / 19.0).r); s.n = (texture2D(tFbm, p / 1.7).rg - 0.5) * 0.9; s.rough = 0.7; s.puddle = 0.0; s.road = 0.0; }
}
void lotSurf(inout Surf s, vec2 b, vec2 fw) {
  s.alb *= 1.2; s.road = 0.8;
  float row = mod(b.y + 48.0, 17.0) - 8.5; // double-loaded bays, 2.7 m stalls
  float l = dash(b.x + 48.0 + 0.05, 2.7, 0.1, fw.x) * bar(abs(row) - 2.6, 2.6, fw.y) + bar(row, 0.05, fw.y);
  l *= step(abs(b.x), 32.0) * step(abs(b.y), 32.0); paint(s, WHITE, min(l, 1.0) * 0.85);
}
void suburbSurf(inout Surf s, Surf c, float wet, vec2 b, vec2 fw) {
  s.alb *= 1.25; float f = max(fw.x, fw.y);
  float mow = dash(b.x + b.y * 0.2 + 48.0, 1.6, 0.8, f); s.alb *= 0.9 + 0.2 * mow;
  vec2 h = vec2(mod(b.x + 37.5, 25.0) - 12.5, b.y); // houses at x = -25, 0, 25, z = -18, 18
  float dr = roundBox(abs(vec2(h.x - 9.3, abs(b.y) - 25.0)) - vec2(1.75, 10.5), 0.2); // drive to the street
  float pa = roundBox(abs(vec2(h.x - 0.5, abs(b.y) - 29.0)) - vec2(0.6, 6.0), 0.1);
  float k = clamp(0.5 - dr / f, 0.0, 1.0) * step(abs(b.x), 37.5), k2 = clamp(0.5 - pa / f, 0.0, 1.0);
  s.alb = mix(s.alb, c.alb, max(k, k2)); s.rough = mix(s.rough, c.rough, max(k, k2)); s.n = mix(s.n, c.n, max(k, k2)); s.puddle = max(k, k2) * wet;
  float hedge = bar(abs(h.x) - 12.5, 0.45, fw.x) * step(abs(b.y), 33.0) + bar(b.y, 0.5, fw.y); s.alb = mix(s.alb, vec3(0.012, 0.022, 0.008), clamp(hedge, 0.0, 1.0));
}
/** Freeway shadow, promenade and quay. q.y = metres south of the last street's centre line. */
void waterfront(inout Surf s, vec2 q, vec2 p, vec2 fw) {
  float z = q.y;
  if (z < 14.5) return;
  if (z < 49.0) { // service road and lot below the deck
    s.alb *= 0.95;
    float l = dash(p.x + 600.05, 2.8, 0.1, fw.x) * (bar(z - 20.0, 2.5, fw.y) + bar(z - 44.0, 2.5, fw.y)); paint(s, WHITE, min(l, 1.0) * 0.8); return;
  }
  if (p.x < PORT_X) { float r = bar(abs(z - 63.0) - 3.6, 0.045, fw.y); s.alb = mix(s.alb, vec3(0.32), r); s.metal = r * 0.8; s.rough = mix(s.rough, 0.25, r); paint(s, YELLOW, bar(z - 69.6, 0.2, fw.y) * dash(p.x + 600.0, 3.0, 2.0, fw.x)); }
  else { vec2 tq = vec2(mod(p.x + 552.0, 24.0) - 12.0, z - 59.0); float pit = roundBox(abs(tq) - 1.1, 0.2); s.alb = mix(vec3(0.03, 0.025, 0.018), s.alb, clamp(0.5 + pit / max(fw.x, fw.y), 0.0, 1.0)); }
  float cope = smoothstep(70.9, 70.9 + fw.y, z); s.alb = mix(s.alb, vec3(0.30, 0.29, 0.27) * (0.85 + 0.3 * h21(vec2(floor(p.x / 2.4), 1.0))) * (1.0 - 0.6 * dash(p.x + 600.0, 2.4, 0.03, fw.x)), cope);
}

float gKd;
Surf groundDetail(vec2 p, vec2 fw) {
  vec2 g = p - ORG, id = floor(g / 96.0), b = g - (id + 0.5) * 96.0, e = 48.0 - abs(b);
  int kind = blockKind(id); Surf s; float f = max(fw.x, fw.y);
  bool south = gSouth > 0.5 && g.y > ${(CITY.ROWS * CITY.PITCH).toFixed(1)};
  float kd = kind == 2 ? -roundBox(abs(p - STAD) - 86.0, 3.0) : -roundBox(abs(b) - 38.0, 3.0);
  vec2 off = vec2(b.x > 0.0 ? b.x - 48.0 : b.x + 48.0, b.y > 0.0 ? b.y - 48.0 : b.y + 48.0); // signed offsets from the nearest road lines
  if (south) { kd = off.y - 10.0; if (b.y > 0.0) kd = 90.0; }
  gKd = kd;
  if (gZone > -0.5 && !south) kd = gZone < 0.5 ? min(kd, -1e-3) : gZone < 1.5 ? clamp(kd, 0.0, 4.5) : max(kd, 6.1);
  // What it is laid with. Compilers copy a function to every place that calls it, so there is one place for slabs, one for grass, one for puddles, and the plots only say what kind they want.
  // The offset of the tarmac belongs to the whole block, pavement included: a jump between two neighbouring pixels would blur its texture.
  bool street = kd < 0.0, walk = !street && !south && (kd < 4.6 || (kind == 2 && kd < 6.0)), green = !street && !south && !walk && (kind == 1 || kind == 6), city = kind < 1 || kind > 8, diner = kind == 1 && id == DINER;
  float z = off.y, damp, tarAt = south ? 7.0 : kind == 5 ? 31.0 : 53.0, vary = 0.24, joint = 0.013; vec2 size = vec2(1.5); vec3 col = vec3(0.205, 0.198, 0.19); bool nx = e.x < 10.0, nz = e.y < 10.0, tar = !street && !walk && (south ? z >= 14.5 && z < 49.0 : kind == 5 || city), port = south && z >= 49.0 && p.x < PORT_X;
  if (street) damp = 0.075 * exp(-min(-kd, 9.0) * 0.8) - 0.012 * smoothstep(3.0, 0.0, min(nx ? e.x : 99.0, nz ? e.y : 99.0));
  else if (walk) damp = -0.02;
  else if (tar) damp = south ? -0.05 : 0.02;
  else if (port || (!south && (kind == 3 || kind == 4 || kind == 8))) { damp = 0.025; size = vec2(6.0); col = !south && kind == 4 ? vec3(0.115, 0.112, 0.108) : vec3(0.150, 0.140, 0.125); vary = 0.34; joint = 0.03; }
  else if (south) { bool strip = z < 56.0 || z > 62.5; if (z < 14.5) { damp = -0.01; col = vec3(0.20, 0.195, 0.19); vary = 0.22; } else { damp = 0.012; size = strip ? vec2(1.8, 0.9) : vec2(0.9); col = strip ? vec3(0.225, 0.20, 0.17) : vec3(0.135, 0.125, 0.12); vary = 0.35; } joint = 0.014; }
  else if (kind == 1) { damp = 0.02; size = vec2(0.9, 0.6); col = diner ? vec3(0.20, 0.15, 0.13) : vec3(0.21, 0.185, 0.15); vary = 0.5; joint = 0.012; }
  else if (kind == 2) { damp = 0.0; size = vec2(2.4); col = vec3(0.20, 0.195, 0.19); vary = 0.25; joint = 0.02; }
  else if (kind == 6) { damp = 0.0; size = vec2(3.5, 3.0); col = vec3(0.23, 0.22, 0.205); vary = 0.2; joint = 0.012; }
  else { damp = 0.02; size = vec2(1.2); col = vec3(0.24, 0.225, 0.21); vary = 0.3; joint = 0.012; }
  Surf pave; if (street) s = asphalt(p); else if (tar) s = asphalt(p + tarAt); else { slabs(pave, p, fw, size, col, vary, joint); if (green) grass(s, p); else s = pave; }
  float wet = puddles(p, damp); if (!green) s.puddle = wet; gWear = street || tar || port || kind == 3 || kind == 4 ? wear(p) : 0.0;
  if (kd < 0.0) {
    if (!(nx && nz)) { bool ns = nx; vec2 a = ns ? off : vec2(-off.y, off.x); if (!(south || (gSouth > 0.5 && g.y > 766.0 && ns))) roadMarks(s, a, ns ? fw : fw.yx, p, h21(id + (ns ? 0.3 : 0.6) + step(0.0, a.y) * 11.0)); }
    else { vec2 q = abs(off); float arc = abs(length(off - vec2(10.0, -10.0)) - 13.0); s.alb *= 1.0 - 0.3 * exp(-arc * arc * 1.5) * texture2D(tFbm, p / 6.0).r - 0.12 * smoothstep(6.0, 0.0, min(q.x, q.y)); }
    float gut = bar(kd + 0.22, 0.2, f); s.alb = mix(s.alb, vec3(0.17, 0.165, 0.155), gut * 0.75); s.alb *= 1.0 - 0.45 * exp(kd * 7.0);
    return s;
  }
  if (port || (!south && !walk && (kind == 3 || kind == 4 || kind == 8))) yard(s, b, p, fw, south ? 0 : kind);
  if (south) waterfront(s, off, p, fw);
  else if (walk) {
    float tz = mod(b.y + 48.0 - 20.0 + 8.5, 17.0) - 8.5; vec2 tq = vec2(b.x - 35.8, tz); // tree pits on the west side of each street
    if (kind != 2 && b.y > -30.0 && b.y < 26.0 + 2.0) { float pit = roundBox(abs(tq) - 0.75, 0.05); float k = clamp(0.5 - pit / f, 0.0, 1.0); s.alb = mix(s.alb, vec3(0.022, 0.018, 0.012) + 0.05 * dash(length(tq), 0.16, 0.08, f), k); s.rough = mix(s.rough, 0.8, k); }
    vec2 cq = abs(b) - vec2(36.4); float tac = roundBox(vec2(max(cq.x, cq.y), 0.0), 0.0) ; // tactile corners
    vec2 cr = abs(b) - 33.5; if (min(cr.x, cr.y) > 0.0) { float tk = bar(kd - 0.75, 0.32, f); s.alb = mix(s.alb, vec3(0.42, 0.29, 0.06) * (0.7 + 0.5 * dash(p.x, 0.12, 0.06, fw.x) * dash(p.y, 0.12, 0.06, fw.y)), tk); }
  }
  else if (kind == 1) parkSurf(s, pave, wet, b, p, fw, id);
  else if (kind == 2) stadiumSurf(s, p - STAD, p, fw);
  else if (kind == 5) lotSurf(s, b, fw);
  else if (kind == 6) suburbSurf(s, pave, wet, b, fw);
  else if (kind == 7) { float r = max(abs(b.x), abs(b.y)); float band = dash(r, 7.0, 1.2, f); s.alb *= mix(1.0, 0.42, band); s.rough -= 0.12; }
  else if (city) { // service yards between buildings
    s.alb *= 1.15; s.road = 0.7;
    vec2 sl = abs(mod(b, 3.4) - 1.7); s.alb *= 1.0 - 0.25 * (bar(sl.x - 1.7, 0.03, fw.x) + bar(sl.y - 1.7, 0.03, fw.y));
    float l = dash(b.x + 48.0 + 0.05, 3.5, 0.1, fw.x) * bar(abs(b.y) - 24.0, 2.6, fw.y); paint(s, WHITE, min(l, 1.0) * 0.7);
  }
  if (kind != 2 || kd < 6.0) { float ks = clamp((0.22 - kd) / f + 0.5, 0.0, 1.0); if (!south || kd < 1.0) { s.alb = mix(s.alb, vec3(0.27, 0.262, 0.25) * (1.0 - 0.5 * max(dash(p.x, 1.8, 0.025, fw.x) * step(e.y, 11.0), dash(p.y, 1.8, 0.025, fw.y) * step(e.x, 11.0))), ks); s.puddle *= 1.0 - ks; } }
  return s;
}
/** From altitude the hard class edges (street, pavement, plot) would alias: replace them by their pixel coverage, then by the district average. */
Surf groundSurf(vec2 p, vec2 fw) {
  Surf s = groundDetail(p, fw); float f = max(fw.x, fw.y), k = smoothstep(1.0, 3.5, f);
  if (k > 0.0) {
    float r = clamp(0.5 - gKd / f, 0.0, 1.0), w = clamp(0.5 - (gKd - 4.5) / f, 0.0, 1.0) - r; vec3 plot = gKd > 4.5 ? s.alb : vec3(0.075, 0.072, 0.068);
    s.alb = mix(s.alb, vec3(0.052) * r + vec3(0.17, 0.165, 0.155) * max(w, 0.0) + plot * (1.0 - r - max(w, 0.0)), k); s.puddle *= 1.0 - 0.8 * k;
    float a = smoothstep(14.0, 50.0, f); s.alb = mix(s.alb, vec3(0.074, 0.070, 0.064) * (0.6 + 0.8 * texture2D(tFbm, p / 1900.0).r), a); s.rough = mix(s.rough, 0.8, max(a, k * 0.5)); s.metal *= 1.0 - k;
  }
  return s;
}
/** Analytic street-light glow for land outside the baked map: the same lamp lattice, evaluated in closed form. */
vec3 latticeLight(vec2 p, float f) {
  vec2 g = p - ORG, id = floor(g / 96.0), b = g - (id + 0.5) * 96.0; vec2 off = vec2(b.x > 0.0 ? b.x - 48.0 : b.x + 48.0, b.y > 0.0 ? b.y - 48.0 : b.y + 48.0);
  float e = 0.0, H = 64.0 + f * f; vec2 q = abs(vec2(off.x, abs(b.y) - 19.2));
  for (int i = 0; i < 2; i++) { float s = i == 0 ? 8.8 : -8.8; vec2 d = vec2(q.x - s, q.y); e += pow(64.0 / (H + dot(d, d)), 1.5); d = vec2(b.x, abs(off.y) - s); e += pow(64.0 / (H + dot(d, d)), 1.5); }
  e = mix(e * sqrt(H / 64.0), 0.3, smoothstep(25.0, 90.0, f));
  float hue = h21(floor(id / 3.0) + 5.0); vec3 c = hue < 0.6 ? vec3(1.0, 0.52, 0.19) : vec3(1.0, 0.8, 0.56);
  return c * e * (0.7 + 0.6 * h21(id + 1.9));
}
`;

// ───────────────────────────── Baked maps ─────────────────────────────

const FULL_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }';
/** Tileable noise. Pass 0 -> tDetail (rg = asphalt normal, b = aggregate, a = cracks), pass 1 -> tFbm (four fields). */
const NOISE_FS = /* glsl */ `
varying vec2 vUv; uniform float uPass;
uint uh(uvec2 v) { v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; return v.x; }
float hh(vec2 i, float per, float s) { i = mod(i, per); return float(uh(uvec2(i + s * 131.0)) >> 8u) / 16777215.0; }
float vn(vec2 p, float per, float s) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(hh(i, per, s), hh(i + vec2(1, 0), per, s), f.x), mix(hh(i + vec2(0, 1), per, s), hh(i + 1.0, per, s), f.x), f.y); }
float fbm(vec2 uv, float per, float s, int oct) { float a = 0.5, r = 0.0, n = 0.0; for (int i = 0; i < oct; i++) { r += a * vn(uv * per, per, s + float(i)); n += a; a *= 0.53; per *= 2.0; } return clamp((r / n - 0.5) * 1.75 + 0.5, 0.0, 1.0); }
vec2 vor(vec2 uv, float per, float s) { vec2 p = uv * per, i = floor(p), f = fract(p); float a = 9.0, b = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = vec2(hh(i + g, per, s), hh(i + g, per, s + 7.0)); float d = length(g + o - f); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return vec2(a, b); }
float agg(vec2 uv) { vec2 v = vor(uv, 128.0, 3.0), w = vor(uv, 60.0, 5.0); return clamp(1.0 - v.x * 1.15, 0.0, 1.0) * 0.6 + clamp(1.0 - w.x * 1.5, 0.0, 1.0) * 0.5; }
void main() {
  if (uPass < 0.5) {
    float e = 1.0 / 512.0, h = agg(vUv); vec2 n = vec2(h - agg(vUv + vec2(e, 0)), h - agg(vUv + vec2(0, e)));
    vec2 q = vUv + (vec2(fbm(vUv, 8.0, 11.0, 4), fbm(vUv, 8.0, 17.0, 4)) - 0.5) * 0.12; vec2 v = vor(q, 5.0, 21.0), v2 = vor(q, 17.0, 27.0);
    float gate = smoothstep(0.45, 0.62, fbm(vUv, 3.0, 31.0, 3));
    float c = max(1.0 - smoothstep(0.0, 0.035, v.y - v.x), (1.0 - smoothstep(0.0, 0.07, v2.y - v2.x)) * gate * 0.9);
    gl_FragColor = vec4(n * 1.6 + 0.5, h, c * (0.35 + 0.65 * smoothstep(0.35, 0.6, fbm(vUv, 6.0, 37.0, 3))));
  } else gl_FragColor = vec4(fbm(vUv, 4.0, 41.0, 7), fbm(vUv, 5.0, 53.0, 7), fbm(vUv, 24.0, 61.0, 4), fbm(vUv, 2.0, 71.0, 5));
}`;

/** Instanced splats into map space: aRect = centre, half extents incl. margin; aA = type, p, q, seed; aCol = rgb, yaw. */
const SPLAT_VS = /* glsl */ `
attribute vec4 aRect, aA, aCol; varying vec2 vL; varying vec4 vA; varying vec3 vC; varying vec2 vH;
void main() { vL = position.xy * 2.0 * aRect.zw; float c = cos(aCol.w), s = sin(aCol.w); vec2 p = aRect.xy + vec2(vL.x * c + vL.y * s, -vL.x * s + vL.y * c);
  vA = aA; vC = aCol.rgb; vH = aRect.zw; gl_Position = vec4((p - vec2(${MAP.x0}.0, ${MAP.z0}.0)) / vec2(${MAP.w}.0, ${MAP.d}.0) * 2.0 - 1.0, 0.0, 1.0); }`;
const LIGHT_FS = /* glsl */ `
${NOISE_GLSL}
varying vec2 vL, vH; varying vec4 vA; varying vec3 vC;
void main() {
  vec3 c = vec3(0.0); float edge = smoothstep(1.0, 0.72, max(abs(vL.x) / vH.x, abs(vL.y) / vH.y));
  if (vA.x < 0.5) { float h2 = vA.y * vA.y; c = vC * pow(h2 / (h2 + dot(vL, vL)), 1.5) * smoothstep(1.0, 0.6, length(vL) / vH.x); }        // lamp at height p
  else if (vA.x < 1.5) { // storefronts around a footprint p x q
    vec2 q = abs(vL) - vA.yz; float d = length(max(q, 0.0)); float u = q.x > q.y ? vL.y : vL.x, side = (q.x > q.y ? sign(vL.x) : 2.0 * sign(vL.y));
    float bay = floor(u / 6.5), r = h21(vec2(bay + side * 13.0, vA.w)), k = fract(u / 6.5); float on = step(0.34, r) * smoothstep(0.0, 0.35, k) * smoothstep(1.0, 0.65, k); on = mix(on, 0.5, smoothstep(1.0, 7.0, d));
    vec3 t = r > 0.9 ? vec3(1.0, 0.16, 0.42) : r > 0.82 ? vec3(0.16, 0.8, 1.0) : r > 0.6 ? vec3(1.0, 0.86, 0.68) : vec3(1.0, 0.62, 0.32);
    c = vC * mix(t, vec3(1.0, 0.66, 0.4), smoothstep(1.0, 9.0, d)) * on * (0.5 + r) * exp(-d / 3.4) * edge; }
  else if (vA.x < 2.5) { vec2 q = abs(vL) - vA.yz; float d = length(max(q, 0.0)); c = vC * exp(-d / 4.5) * edge; }                             // soft rectangle
  else { float r = length(vL / vH); c = vC * smoothstep(1.0, 0.55, r) * (0.8 + 0.2 * cos(vL.x * 0.09) * cos(vL.y * 0.12)); }                 // floodlit ellipse
  gl_FragColor = vec4(c, 0.0);
}`;
/** Per-column heights (MAX blended). */
const HEIGHT_FS = 'varying vec4 vA; varying vec3 vC; void main() { gl_FragColor = vec4(vA.y / 256.0, vC.xy, 1.0); }';
/** Sun visibility: march the height field towards the sun; also the freeway deck. */
const SUN_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tH; uniform vec3 uSun; uniform float uStep;
void main() {
  vec4 c = texture2D(tH, vUv); vec2 size = vec2(${MAP.w}.0, ${MAP.d}.0), p = vUv * size, dir = normalize(uSun.xz); float slope = uSun.y / length(uSun.xz), y0 = 0.3, vis = 1.0, t = 1.0;
  if (c.r < 0.004) for (int i = 0; i < 220; i++) {
    vec2 uv = (p + dir * t) / size; float y = y0 + slope * t; if (y > 246.0 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
    vis = min(vis, 0.5 + (y - texture2D(tH, uv).r * 256.0) / (0.55 + t * 0.035)); if (vis <= 0.0) break; t += min(1.0 + t * 0.06, 7.0) * uStep;
  }
  vec2 w = p + vec2(${MAP.x0}.0, ${MAP.z0}.0); // deck: where does the ray cross 7..10 m?
  for (int i = 0; i < 4; i++) { float ty = (7.0 + float(i)) / slope; vec2 q = w + dir * ty; if (abs(q.y - ${CITY.FREEWAY_Z}.0) < 13.0 && abs(q.x) < 560.0) vis = min(vis, 0.0); }
  gl_FragColor = vec4(c.rgb, clamp(vis, 0.0, 1.0));
}`;
/** Sky visibility from 10 horizon directions, written into the alpha of the light map. */
const AO_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tH;
void main() {
  vec2 size = vec2(${MAP.w}.0, ${MAP.d}.0); float a = 0.0;
  for (int k = 0; k < 10; k++) { float g = (float(k) + 0.5) * 0.628318; vec2 d = vec2(cos(g), sin(g)) / size; float m = 0.0, t = 1.2;
    for (int i = 0; i < 9; i++) { vec2 uv = vUv + d * t; if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) m = max(m, texture2D(tH, uv).r * 256.0 / t); t = t * 1.55 + 0.6; }
    a += 1.0 - m / sqrt(1.0 + m * m); }
  vec2 w = vUv * size + vec2(${MAP.x0}.0, ${MAP.z0}.0); float dz = abs(w.y - ${CITY.FREEWAY_Z}.0) - 13.0; float deck = abs(w.x) < 560.0 ? mix(0.14, 1.0, smoothstep(-7.0, 9.0, dz)) : 1.0;
  gl_FragColor = vec4(0.0, 0.0, 0.0, pow(a / 10.0, 0.8) * deck);
}`;
/** Damage stamps. type 0 scorch blast, 1 crater, 2 skid/scrape, 3 dust, 4 water, 5 a big one: soot thrown outwards in streaks. */
const STAMP_FS = /* glsl */ `
${NOISE_GLSL}
varying vec2 vL, vH; varying vec4 vA; varying vec3 vC; uniform sampler2D tFbm;
void main() {
  vec2 q = vL / vH; float r = length(q), an = atan(q.y, q.x), sd = vA.w, k = vA.y; vec4 o = vec4(0.0);
  vec4 n = texture2D(tFbm, vL / 26.0 + sd), n2 = texture2D(tFbm, vec2(an * 1.27324, r * 0.35 + sd)); // rays
  float jag = r * (0.78 + 0.5 * n2.g) + (n.r - 0.5) * 0.25;
  if (vA.x < 0.5) { float s = smoothstep(1.0, 0.12, jag); o = vec4(s, 0.0, 0.0, vA.z * smoothstep(0.75, 0.0, jag)); }
  else if (vA.x < 1.5) { float c = smoothstep(0.62, 0.42, jag), dust = smoothstep(1.0, 0.45, jag) * 0.5; o = vec4(smoothstep(1.0, 0.2, jag) * 0.8, max(c, dust), 0.0, vA.z * smoothstep(0.6, 0.0, jag)); }
  else if (vA.x < 2.5) { float w = smoothstep(1.0, 0.45, abs(q.x) + (n.g - 0.5) * 0.5) * smoothstep(1.0, 0.8, abs(q.y)); o = vec4(w * (0.55 + 0.6 * n.b), 0.18 * w, 0.0, vA.z * w); }
  else if (vA.x < 3.5) { o.g = smoothstep(1.0, 0.0, jag) * 0.55; }
  else if (vA.x < 4.5) { o.b = smoothstep(1.0, 0.6, jag); }
  else { vec4 n3 = texture2D(tFbm, vec2(an * 0.477465, r * 0.10 + sd * 3.0)); float ray = smoothstep(0.38, 0.72, n3.g * 0.62 + n2.g * 0.40), reach = mix(0.40, 1.0, ray * ray), s = smoothstep(reach, reach * 0.25, r + (n.r - 0.5) * 0.12); // long streaks between clean gaps
    o = vec4(s * (0.75 + 0.5 * n.b), max(smoothstep(0.26, 0.16, jag), 0.42 * smoothstep(0.95, 0.35, r) * (1.0 - 0.7 * ray)), 0.0, vA.z * smoothstep(0.42, 0.0, jag) * 0.8); }
  gl_FragColor = clamp(o, 0.0, 1.0) * k;
}`;

/** Fuel pools. aA = -, radius now, heat, seed. Lobed, with one tongue running off to wherever the street falls. */
const SPILL_FS = /* glsl */ `
varying vec2 vL, vH; varying vec4 vA; uniform sampler2D tFbm;
void main() {
  float an = atan(vL.y, vL.x), r = length(vL), g = vA.w * 6.2832; vec4 n = texture2D(tFbm, vec2(cos(an), sin(an)) * 0.11 + vA.w), m = texture2D(tFbm, vL / 21.0 + vA.w * 7.0);
  float sd = vA.y * (0.62 + 0.62 * n.r) - r; vec2 d = vec2(cos(g), sin(g)), q = vec2(dot(vL, d), dot(vL, vec2(-d.y, d.x)) + 1.4 * sin(dot(vL, d) * 0.45 + g)); float w = 1.0 - length(vec2(q.x - clamp(q.x, 0.0, vA.y * 1.5), q.y)); sd = max(sd, w);
  sd += (m.g - 0.5) * 1.6; 
  gl_FragColor = vec4(clamp(0.5 + sd / 8.0, 0.0, 1.0), vA.z * step(0.0, sd + 0.6), 0.0, 1.0);
}`;

const LAMP_ARM = 2.3, LAMP_H = 8;
const WARM = [1.0, 0.5, 0.17], LED = [1.0, 0.82, 0.58];
/** Street lights are sodium in old districts and LED downtown; shared with the halo sprites in props.ts. */
export function lampColor(x: number, z: number, id: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const d = Math.hypot(x - 40, z + 20) / 520, led = hash2(Math.floor((x + 900) / 192), Math.floor((z + 900) / 192)) > d * 0.95 ? 1 : 0, j = 0.85 + 0.3 * hash2(id, 77);
  for (let i = 0; i < 3; i++) out[i] = (led ? LED[i] : WARM[i]) * j;
  return out;
}

export interface CityMaps {
  uniforms: Record<'tDetail' | 'tFbm' | 'tBlocks' | 'tLight' | 'tCity' | 'tDamage' | 'tSpill' | 'uPond', THREE.IUniform>;
  /** Bakes on the first call, then flushes queued stamps and extinguished lamps. Cheap when idle. */
  sync(r: THREE.WebGLRenderer, sim: SimView | null): void;
  lampOut(propId: number): void;
  stamp(type: number, x: number, z: number, hx: number, hz: number, yaw: number, strength: number, ember: number, seed: number): void;
  /** Redraw the fuel pools. Call every frame; does nothing while they do not change. */
  spill(r: THREE.WebGLRenderer, pools: readonly FuelPool[] | undefined, step: number): void;
  cityDirty(): void;
  reset(): void;
}
let cached: { layout: CityLayout; maps: CityMaps } | null = null;
/** Shared by ground.ts and water.ts. */
export function cityMaps(layout: CityLayout, quality: Quality): CityMaps {
  if (cached?.layout === layout) return cached.maps;
  const maps = buildMaps(layout, quality); cached = { layout, maps }; return maps;
}

function splatMesh(cap: number, fs: string, blend: Partial<THREE.ShaderMaterialParameters>, uniforms: Record<string, THREE.IUniform> = {}) {
  const g = new THREE.InstancedBufferGeometry(); g.index = new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0]), 3));
  const mk = (n: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
  const rect = mk('aRect'), a = mk('aA'), col = mk('aCol'); g.instanceCount = 0;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: SPLAT_VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, ...blend }));
  m.frustumCulled = false; const scene = new THREE.Scene(); scene.add(m);
  return {
    scene, cap, get n() { return g.instanceCount; }, set n(v: number) { g.instanceCount = v; },
    push(x: number, z: number, hx: number, hz: number, yaw: number, type: number, p: number, q: number, seed: number, r: number, gr: number, b: number) {
      const i = g.instanceCount; if (i >= cap) return; g.instanceCount = i + 1;
      rect.setXYZW(i, x, z, hx, hz); a.setXYZW(i, type, p, q, seed); col.setXYZW(i, r, gr, b, yaw); rect.needsUpdate = a.needsUpdate = col.needsUpdate = true;
    },
    height(i: number, h: number) { a.setY(i, h); a.needsUpdate = true; },
  };
}

function buildMaps(layout: CityLayout, quality: Quality): CityMaps {
  const low = quality.tier === 'low', L = low ? 1024 : 2048, W = low ? 576 : 1152, D = low ? 480 : 960;
  const rt = (w: number, h: number, type: THREE.TextureDataType, mips: boolean, wrap: THREE.Wrapping = THREE.ClampToEdgeWrapping) => new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: wrap, wrapT: wrap, anisotropy: mips ? (low ? 2 : 8) : 1 });
  const detail = rt(512, 512, THREE.UnsignedByteType, true, THREE.RepeatWrapping), fbm = rt(512, 512, THREE.UnsignedByteType, true, THREE.RepeatWrapping);
  const light = rt(L, L, THREE.HalfFloatType, true), heightRT = rt(W, D, THREE.UnsignedByteType, false), city = rt(W, D, THREE.UnsignedByteType, false), damage = rt(L, L, THREE.UnsignedByteType, true), spillRT = rt(L, L, THREE.UnsignedByteType, false);
  const blocks = new THREE.DataTexture(Uint8Array.from(layout.blocks, (k) => KINDS.indexOf(k)), CITY.COLS, CITY.ROWS, THREE.RedFormat); blocks.needsUpdate = true;

  const cam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, -1, 1);
  const quad = (fs: string, uniforms: Record<string, THREE.IUniform>, blend: Partial<THREE.ShaderMaterialParameters> = { blending: THREE.NoBlending }) => { const s = new THREE.Scene(), m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: FULL_VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...blend })); m.frustumCulled = false; s.add(m); return s; };
  const pass = { value: 0 }, noise = quad(NOISE_FS, { uPass: pass });
  const add = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
  const lights = splatMesh(1700, LIGHT_FS, add), lampOff = splatMesh(64, LIGHT_FS, add);
  let cols = 0; for (const s of layout.structures) if (s.style !== 'deck' && s.style !== 'ship') cols += s.nx * s.nz;
  const heights = splatMesh(cols, HEIGHT_FS, { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const sun = quad(SUN_FS, { tH: { value: heightRT.texture }, uSun: { value: SUN_DIR }, uStep: { value: low ? 2 : 1 } });
  const ao = quad(AO_FS, { tH: { value: heightRT.texture } }, { blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor });
  const stamps = splatMesh(256, STAMP_FS, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }, { tFbm: { value: fbm.texture } });
  const spills = splatMesh(24, SPILL_FS, { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }, { tFbm: { value: fbm.texture } }); let spillKey = -1;
  const cool = quad('void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, 2.0 / 255.0); }', {}, { blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });

  collectLights(layout, lights);
  // one quad per column of cells, so setbacks, damage and collapses all show up in reflections and shadows
  const colOf: { s: StructureDef; ix: number; iz: number }[] = [];
  const colHeight = (s: StructureDef, ix: number, iz: number, alive: Uint8Array | null) => { for (let iy = s.ny - 1; iy >= 0; iy--) { const c = cellIndex(s, ix, iy, iz); if ((!s.mask || s.mask[c]) && (!alive || alive[s.cell0 + c])) return s.y + (iy + 1) * s.sy; } return 0; };
  for (const s of layout.structures) {
    if (s.style === 'deck' || s.style === 'ship') continue;
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw), [dens, hue] = glowOf(s);
    for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) {
      const lx = (ix + 0.5 - s.nx / 2) * s.sx, lz = (iz + 0.5 - s.nz / 2) * s.sz;
      heights.push(s.x + lx * c + lz * n, s.z - lx * n + lz * c, s.sx / 2 + 0.05, s.sz / 2 + 0.05, s.yaw, 0, colHeight(s, ix, iz, null), 0, 0, dens, hue, 0); colOf.push({ s, ix, iz });
    }
  }

  let baked = false, dirtyCity = false, lastCity = 0, lightDirty = false, lastCool = 0, ember = 0; const dark = new Set<number>();
  const lampSplat = (to: ReturnType<typeof splatMesh>, id: number, k: number) => { const p = layout.props[id], [r, g, b] = lampColor(p.x, p.z, id); to.push(p.x + Math.cos(p.yaw) * LAMP_ARM, p.z - Math.sin(p.yaw) * LAMP_ARM, 30, 30, 0, 0, LAMP_H, 0, 0, r * k, g * k, b * k); };
  for (const p of layout.props) if (p.type === 'lamp') lampSplat(lights, p.id, LAMP_E);

  const draw = (r: THREE.WebGLRenderer, scene: THREE.Scene, target: THREE.WebGLRenderTarget, clear = false) => {
    const prev = r.getRenderTarget(), auto = r.autoClear, sh = r.shadowMap.autoUpdate; r.autoClear = false; r.shadowMap.autoUpdate = false; r.setRenderTarget(target);
    if (clear) { const a = r.getClearAlpha(); r.getClearColor(tmpC); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(tmpC, a); }
    r.render(scene, cam); r.setRenderTarget(prev); r.autoClear = auto; r.shadowMap.autoUpdate = sh;
  };
  const tmpC = new THREE.Color(), empty = new THREE.Scene();
  const bakeCity = (r: THREE.WebGLRenderer, sim: SimView | null) => {
    if (sim) for (let i = 0; i < colOf.length; i++) heights.height(i, colHeight(colOf[i].s, colOf[i].ix, colOf[i].iz, sim.cellAlive));
    draw(r, heights.scene, heightRT, true); draw(r, sun, city);
  };
  /** These private scenes are out of reach of the engine's warm-up, so each program draws once here (into a map that is cleared next) and not at the first bang. */
  let warmed = false; const warm = (r: THREE.WebGLRenderer) => { if (warmed) return; warmed = true; for (const s of [stamps, spills]) { const n = s.n; s.n = 1; draw(r, s.scene, damage); s.n = n; } draw(r, cool, damage); };
  const bakeLight = (r: THREE.WebGLRenderer) => { light.texture.generateMipmaps = false; draw(r, lights.scene, light, true); light.texture.generateMipmaps = true; draw(r, ao, light); };

  return {
    uniforms: { tDetail: { value: detail.texture }, tFbm: { value: fbm.texture }, tBlocks: { value: blocks }, tLight: { value: light.texture }, tCity: { value: city.texture }, tDamage: { value: damage.texture }, tSpill: { value: spillRT.texture }, uPond: { value: findPond(layout) } },
    sync(r, sim) {
      const t = ENV_UNIFORMS.uTime.value;
      if (!baked) { baked = true; pass.value = 0; draw(r, noise, detail); pass.value = 1; draw(r, noise, fbm); bakeCity(r, null); bakeLight(r); warm(r); draw(r, empty, damage, true); draw(r, empty, spillRT, true); spillKey = -1; }
      if (lightDirty) { lightDirty = false; bakeLight(r); }
      if (lampOff.n) { draw(r, lampOff.scene, light); lampOff.n = 0; }
      if (stamps.n) { draw(r, stamps.scene, damage); stamps.n = 0; }
      if (ember > 0 && t - lastCool > 0.2) { ember -= t - lastCool; lastCool = t; draw(r, cool, damage); }
      if (dirtyCity && Math.abs(t - lastCity) > (low ? 2.5 : 1.2)) { dirtyCity = false; lastCity = t; bakeCity(r, sim); }
    },
    lampOut(id) { if (!dark.has(id)) { dark.add(id); lampSplat(lampOff, id, -LAMP_E); } },
    stamp(type, x, z, hx, hz, yaw, strength, emb, seed) { stamps.push(x, z, hx, hz, yaw, type, strength, emb, seed, 0, 0, 0); if (emb > 0) { if (ember <= 0) lastCool = ENV_UNIFORMS.uTime.value; ember = 27; } },
    spill(r, pools, step) {
      let key = 0; if (pools) for (const p of pools) if (p.state !== 'out' && p.y < 5) { const age = step - p.since; key += (p.id + 1) * (p.state === 'burning' ? 7919 + age : Math.min(age, SPREAD)); } // settled pools do not change the key
      if (key === spillKey || !baked) return; spillKey = key; spills.n = 0;
      if (pools) for (const p of pools) if (p.state !== 'out' && p.y < 5) { const R = poolRadius(p, step); spills.push(p.x, p.z, R * 2.2 + 3, R * 2.2 + 3, 0, 0, R, poolHeat(p, step), hash2(p.id, 61), 0, 0, 0); }
      draw(r, spills.n ? spills.scene : empty, spillRT, true); spills.n = 0;
    },
    cityDirty() { dirtyCity = true; },
    reset() {
      if (dark.size) lightDirty = true; dark.clear(); lampOff.n = stamps.n = 0; ember = 0; dirtyCity = false; lastCity = -1e3;
      if (baked) { baked = false; } // everything re-renders on the next sync: about a millisecond of GPU work
    },
  };
}
const LAMP_E = 8.5;
/** Steps a spill keeps spreading. */
const SPREAD = 260;
const poolRadius = (p: FuelPool, step: number) => { const a = (step - p.since) * SIM_DT; return p.state === 'burning' ? p.r * (0.82 + 0.22 * smooth01(a / 0.7) - 0.75 * smooth01((a - 2.6) / 2.2)) : p.r * (0.2 + 0.8 * (1 - Math.exp(-a / 0.6))); };
const poolHeat = (p: FuelPool, step: number) => { if (p.state !== 'burning') return 0; const a = (step - p.since) * SIM_DT; return Math.min(1, a / 0.35) * (1 - 0.8 * smooth01((a - 2.8) / 1.8)); };
const smooth01 = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

/** Window density and hue used for reflections: [0..1, 0 warm .. 1 cool]. */
function glowOf(s: StructureDef): [number, number] {
  const h = hash2(s.seed, 5);
  switch (s.style) {
    case 'glass': return [0.34 + 0.2 * h, 0.45 + 0.5 * h]; case 'concrete': return [0.3 + 0.16 * h, 0.12 + 0.3 * h]; case 'deco': return [0.36 + 0.1 * h, 0.1 + 0.15 * h];
    case 'brick': return [0.3 + 0.14 * h, 0.08 + 0.2 * h]; case 'brutalist': return [0.22, 0.5]; case 'retail': return [0.6, 0.2 + 0.6 * h]; case 'parking': return [0.7, 0.75];
    case 'stadium': return [0.5, 0.6]; case 'greenhouse': return [0.7, 0.2]; case 'house': return [0.35, 0.1]; case 'canopy': return [0.8, 0.8]; case 'warehouse': return [0.07, 0.3]; default: return [0.02, 0.2];
  }
}

function collectLights(layout: CityLayout, m: ReturnType<typeof splatMesh>) {
  const pool = (x: number, z: number, h: number, r: number, k: number, c: readonly number[]) => m.push(x, z, r, r, 0, 0, h, 0, 0, c[0] * k, c[1] * k, c[2] * k);
  const SPILL: Partial<Record<StructureDef['style'], number>> = { retail: 8, glass: 4.5, deco: 4.5, concrete: 2.6, brick: 2.8, brutalist: 1.8, parking: 3, warehouse: 1.1, stadium: 3, house: 1.2, greenhouse: 3.4 };
  for (const s of layout.structures) {
    const hx = s.nx * s.sx / 2, hz = s.nz * s.sz / 2;
    if (s.name === 'Gas Station') { m.push(s.x, s.z, hx + 16, hz + 16, s.yaw, 2, hx - 1, hz - 1, 0, 15, 15.5, 14.5); continue; }
    const e = SPILL[s.style]; if (!e || s.y > 1) continue;
    m.push(s.x, s.z, hx + 14, hz + 14, s.yaw, 1, hx, hz, s.seed % 997, e, e, e);
  }
  m.push(-288, -96, 64, 52, 0, 3, 0, 0, 0, 12.5, 13, 13.5); // floodlit pitch
  const cool = [0.9, 0.95, 1.0], pale = [1.0, 0.86, 0.6];
  for (let r = 0; r < CITY.ROWS; r++) for (let c = 0; c < CITY.COLS; c++) {
    const x = CITY.X0 + (c + 0.5) * 96, z = CITY.Z0 + (r + 0.5) * 96, k = layout.blocks[c + CITY.COLS * r];
    if (k === 'port') for (const [a, b] of [[-27, -30], [27, -30], [-27, 30], [27, 30]]) pool(x + a, z + b, 18, 60, 4.2, pale);
    else if (k === 'refinery') for (let i = 0; i < 7; i++) pool(x - 32 + hash2(c * 31 + i, r) * 64, z - 32 + hash2(r * 17 + i, c + 9) * 64, 7, 28, 5.5, i % 4 === 0 ? cool : WARM);
    else if (k === 'lot') for (const [a, b] of [[-30, 2], [30, 2], [0, 32], [-26, 30]]) pool(x + a, z + b, 9, 34, 6.5, cool);
    else if (k === 'plaza') for (let i = 0; i < 12; i++) { const g = (i / 12) * Math.PI * 2; pool(x + Math.cos(g) * 29, z + Math.sin(g) * 29, 4, 15, 5, LED); }
    else if (k === 'park') for (let i = 0; i < 9; i++) { const g = (i / 9) * Math.PI * 2 + r; pool(x + Math.cos(g) * 24, z + Math.sin(g) * 22, 4, 17, 4.4, i % 3 ? WARM : LED); }
    else if (k === 'substation') { pool(x - 20, z, 10, 32, 5, cool); pool(x + 20, z, 10, 32, 5, cool); }
  }
  for (let x = -540; x <= 540; x += 24) { pool(x + 12, 451, 4, 18, x < -236 ? 0 : 5.2, LED); if (x % 48 === 12 || x % 48 === -36) pool(x, 420, 6, 24, 4.6, WARM); }
  for (let x = -460; x < -236; x += 44) pool(x, 441, 20, 62, 4.4, pale);
}

/** Largest gap between the trees of the central park. */
function findPond(layout: CityLayout): THREE.Vector4 {
  const cx = CITY.X0 + 3.5 * 96, cz = CITY.Z0 + 4.5 * 96, trees = layout.props.filter((p) => p.type === 'tree' && Math.abs(p.x - cx) < 40 && Math.abs(p.z - cz) < 40);
  let best = -1, bx = cx, bz = cz;
  for (let dx = -16; dx <= 16; dx += 2) for (let dz = -18; dz <= 18; dz += 2) { let m = 1e9; for (const t of trees) m = Math.min(m, Math.hypot((t.x - cx - dx) / 1.35, t.z - cz - dz)); if (m > best) { best = m; bx = cx + dx; bz = cz + dz; } }
  const r = Math.min(Math.max(best - 1.2, 6), 12); return new THREE.Vector4(bx, bz, r * 1.35, r);
}

// ───────────────────────────── Ground material ─────────────────────────────

const LIGHTS_BEGIN = () => THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= gSun;');

/**
 * MeshStandardMaterial (so shadows, scene lights and fog just work) whose surface comes from groundSurf().
 * FAR: land outside the baked maps (terrain.ts) which passes its own 'pre' GLSL that sets gP (district-local position), gSouth and may discard. 'skip' = where the
 * street surface would be painted over completely; scars take the place of tDamage.
 */
export function groundMaterial(maps: CityMaps, quality: Quality, far?: { pars: string; pre: string; post: string; skip: string; uniforms: Record<string, THREE.IUniform> }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }), steps = quality.tier === 'low' ? 8 : quality.tier === 'medium' ? 12 : 16, march = quality.tier === 'low' ? '3.0, 0.50' : quality.tier === 'medium' ? '2.0, 0.38' : '1.6, 0.26'; // fewer steps, longer strides: always about 200 m
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, maps.uniforms, BLAST, { uTime: ENV_UNIFORMS.uTime }, far && SCAR, far?.uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp, vWn; attribute float aZone; flat varying float vZone;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = mat3(modelMatrix) * normal; vZone = aZone - 1.0;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWp, vWn; flat varying float vZone; uniform float uTime; uniform sampler2D tLight, tDamage, tSpill;\n${SKY_GLSL}${NOISE_GLSL}${GROUND_GLSL}${TRACE_GLSL}${BLAST_GLSL}float gSun = 1.0; vec4 gLight; Surf gS; vec3 gN, gEmit, gFilm = vec3(1.0); float gScorch;\n${far ? SCAR_PAINT_GLSL + far.pars : ''}`)
      .replace('#include <map_fragment>', /* glsl */ `
        gEmit = vec3(0.0); gScorch = 0.0; gSouth = 1.0; gDamp = 0.0; gZone = vZone; vec2 gP = vWp.xz; vec2 wfw = max(abs(dFdx(vWp.xz)) + abs(dFdy(vWp.xz)), 0.002); float gFm = max(wfw.x, wfw.y);
        ${far ? far.pre : ''}
        ${far ? `if (${far.skip}) { gS.alb = vec3(0.1); gS.rough = 0.95; gS.puddle = gS.metal = gS.road = 0.0; gS.n = vec2(0.0); } else` : ''} gS = groundSurf(gP, wfw);
        vec3 gn = normalize(vWn); float flatK = smoothstep(0.55, 0.95, gn.y);
        if (gn.y < 0.6) { gS.alb = vec3(0.24, 0.232, 0.22) * (0.8 + 0.3 * texture2D(tFbm, vWp.xz / 5.0 + vWp.y).r); gS.puddle = 0.0; gS.rough = 0.55; }
        ${far ? `
        gLight = vec4(latticeLight(gP, gFm) * ${LAMP_E.toFixed(1)}, 0.62); vec2 muv = mapUV(vWp.xz); gSun = mix(0.8, 0.22, smoothstep(0.5, 6.0, gFm)); gS.rough = mix(gS.rough, 0.95, smoothstep(2.0, 12.0, gFm)); // roofs shade the streets
        ${far.post}
        if (uScars > 0) { vec2 sc = scars(vWp.xz, gFm, gS.alb, gS.n, gS.rough); gScorch = sc.x; gS.puddle *= 1.0 - sc.x; gLight.rgb *= 1.0 - 0.8 * sc.x; gEmit = gEmit * (1.0 - sc.x) + scarFire(vWp.xz, sc.y); }
        ` : `
        vec2 muv = mapUV(vWp.xz); gLight = texture2D(tLight, muv);
        { vec2 ed = min(muv, 1.0 - muv) * vec2(${MAP.w}.0, ${MAP.d}.0); if (vWp.z > 300.0) ed.y = 99.0; float k = smoothstep(4.0, 46.0, min(ed.x, ed.y)); gLight = mix(vec4(latticeLight(gP, gFm) * ${LAMP_E.toFixed(1)}, 0.62), gLight, k); gSun = texture2D(tCity, muv).a; }
        vec4 dm = texture2D(tDamage, muv);
        if (dm.r + dm.g + dm.b + dm.a > 0.004) {
          vec4 nz = texture2D(tFbm, gP / 7.0), dt = texture2D(tDetail, gP / 6.0);
          float sc = smoothstep(0.08, 0.75, dm.r + (nz.r - 0.5) * 0.5 * smoothstep(0.0, 0.3, dm.r)), cr = smoothstep(0.55, 0.85, dm.g + (nz.g - 0.5) * 0.3), du = smoothstep(0.05, 0.6, dm.g + (nz.g - 0.5) * 0.25 * smoothstep(0.0, 0.2, dm.g));
          vec2 tx = vec2(1.2) / vec2(${MAP.w}.0, ${MAP.d}.0); vec2 gr = vec2(texture2D(tDamage, muv + vec2(tx.x, 0.0)).g - dm.g, texture2D(tDamage, muv + vec2(0.0, tx.y)).g - dm.g);
          gS.alb = mix(gS.alb, vec3(0.20, 0.185, 0.165) * (0.6 + 0.8 * nz.b), du * 0.8); gS.rough = mix(gS.rough, 0.92, du);
          gS.alb = mix(gS.alb, vec3(0.055, 0.045, 0.036) * (0.5 + 1.2 * nz.b * dt.b), cr); gS.n += gr * 2.2 + (nz.rg - 0.5) * 1.5 * max(cr, du * 0.4) + (dt.rg - 0.5) * cr * 2.0;
          gS.alb *= 1.0 - 0.6 * smoothstep(0.35, 0.8, dt.a) * max(cr, sc);
          gS.alb = mix(gS.alb, vec3(0.010, 0.009, 0.009) * (0.7 + nz.b), sc * 0.93); gS.rough = mix(gS.rough, 0.8, sc); gS.puddle *= (1.0 - sc) * (1.0 - du); gScorch = max(sc, du * 0.5);
          gS.puddle = max(gS.puddle, smoothstep(0.15, 0.5, dm.b + (nz.r - 0.5) * 0.4)); gS.metal *= 1.0 - sc;
          float hot = dm.a * dm.a * (0.05 + 0.6 * smoothstep(0.53, 0.74, texture2D(tFbm, gP / 23.0).r)), fl = 0.7 + 0.3 * sin(uTime * 5.0 + nz.a * 40.0 + nz.g * 25.0); gEmit = vec3(9.0, 1.9, 0.22) * hot * fl * (0.05 + 1.1 * smoothstep(0.25, 0.7, dt.a) + 1.7 * pow(smoothstep(0.50, 0.85, texture2D(tFbm, gP / 1.9).b), 2.0)); // coals and glowing cracks, not lava
        }
        vec2 sp = texture2D(tSpill, muv).rg;
        if (sp.r > 0.30) { // spilled fuel: a black mirror with a rainbow where the film runs thin
          vec4 nz = texture2D(tFbm, gP / 7.0), sw = texture2D(tFbm, gP / 19.0 + (texture2D(tFbm, gP / 31.0).rg - 0.5) * 0.5 + vec2(uTime * 0.002, 0.0)); float sd = (sp.r - 0.5) * 8.0 + (nz.g - 0.5) * 1.3 + (texture2D(tDetail, gP / 2.6).b - 0.5) * 0.12, k = clamp(0.5 + sd / max(gFm, 0.02), 0.0, 1.0);
          gS.alb *= 1.0 - 0.5 * smoothstep(-0.5, 0.0, sd); // the asphalt soaks it up first
          vec3 V = normalize(cameraPosition - vWp); float th = 0.75 / (0.32 + max(sd, 0.0)) + sw.r * 1.5 + 0.25 / (0.3 + V.y), thin = smoothstep(0.0, 0.12, sd) * (0.85 * smoothstep(1.7, 0.1, sd) + 0.6 * smoothstep(0.50, 0.68, sw.g)); // tight bands at the rim, lazy swirls inside
          vec3 rb = mix(vec3(0.5), 0.5 + 0.5 * cos(6.2832 * (th * vec3(1.0, 1.16, 1.38) + vec3(0.0, 0.30, 0.62))), 0.8); gS.alb = mix(gS.alb, vec3(0.004) + rb * rb * 0.050 * thin, k); gFilm = mix(vec3(1.0), 0.42 + rb * thin * 1.15, k);
          gS.puddle = max(gS.puddle, k); gS.metal *= 1.0 - k; gS.road *= 1.0 - k; gScorch *= 1.0 - k; gEmit *= 1.0 - k;
          if (sp.g > 0.01) { float f1 = texture2D(tFbm, gP / 5.0 + vec2(uTime * 0.10, -uTime * 0.23)).r, f2 = texture2D(tFbm, gP / 1.9 - vec2(uTime * 0.31, uTime * 0.12)).g, fl = smoothstep(0.44, 0.80, f1 * 0.62 + f2 * 0.42) * smoothstep(0.30, 0.62, texture2D(tFbm, gP / 13.0 + uTime * 0.05).r); gEmit += k * sp.g * (vec3(1.1, 0.17, 0.015) + vec3(13.0, 3.3, 0.4) * fl * fl); gFilm *= 1.0 - 0.7 * k * sp.g; }
        }`}
        gS.puddle *= flatK; gS.alb *= 1.0 - 0.34 * gDamp * (1.0 - 0.7 * gScorch) - 0.2 * gS.puddle; gS.rough -= 0.12 * gDamp * (1.0 - gScorch); gS.rough = clamp(mix(gS.rough, 0.045, gS.puddle), 0.045, 1.0);
        { float ff = clamp(1.0 - gFm * 0.6, 0.0, 1.0); vec2 sl = gS.n * mix(1.0, 0.03, gS.puddle) * ff; gN = normalize(gn + vec3(-sl.x, 0.0, -sl.y)); gS.rough = min(1.0, gS.rough + (1.0 - ff) * 0.1); }
        diffuseColor.rgb = gS.alb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gS.rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gS.metal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);')
      .replace('#include <lights_fragment_begin>', LIGHTS_BEGIN())
      .replace('#include <lights_fragment_maps>', /* glsl */ `
        irradiance *= gLight.a; irradiance += gLight.rgb * (1.0 - 0.6 * gScorch); // explosions light the street through the scene's point lights
        { vec3 V = normalize(cameraPosition - vWp), R = reflect(-V, gN); R.y = max(abs(R.y), 0.012); R = normalize(R);
          float wet = clamp(1.25 - gS.rough * 1.5, 0.0, 1.0); vec3 sky = rudSky(R) * mix(1.0, gLight.a, 0.35 + 0.4 * gS.rough);
          ${far ? 'radiance = sky * 0.7 + gLight.rgb * 0.02;' : `vec4 tr = vec4(0.0); float dist = distance(cameraPosition, vWp);
          if (wet > 0.06 && dist < 900.0 && texture2D(tCity, muv).r < 0.012) { // (ground inside a footprint is only ever seen once the building is gone, before the next bake)
            vec2 rip = (texture2D(tFbm, vWp.xz / 5.0).rg - 0.5) * 0.05 * (1.0 - gS.puddle) + (texture2D(tFbm, vWp.xz / 1.7 + uTime * 0.013).rg - 0.5) * 0.008; // the mirror ray ignores the aggregate: that only modulates brightness
            vec3 Rs = reflect(-V, normalize(gn + vec3(rip.x, 0.0, rip.y))); Rs.y = max(abs(Rs.y), 0.01);
            tr = cityTrace(vWp + vec3(0.0, 0.05, 0.0), normalize(Rs), ${steps}, ${march}, mix(1.0, 0.6, gS.puddle)); tr.a *= smoothstep(900.0, 700.0, dist); tr.rgb *= mix(0.55 + 0.9 * texture2D(tDetail, gP / 2.6).b, 1.0, gS.puddle); }
          radiance = mix(sky, tr.rgb * 0.85, tr.a) + gLight.rgb * 0.045 * gS.rough;`}
          radiance = (radiance * wet + blastMirror(vWp, R, gS.rough) * wet * 0.6) * gFilm; }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEmit;')
      // tCity.a already holds exact building shadows, so opt out of env.ts' statistical far-shadow guess
      .replace('#include <shadowmap_pars_fragment>', () => THREE.ShaderChunk.shadowmap_pars_fragment.replace('return mix(1.0, smoothstep(12.0, 62.0, vRudShadowW.y), c.x * c.y);', 'return 1.0;'))
      // HDR alpha is otherwise unused: it carries the wetness mask for screen-space reflections
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = clamp(max(gS.puddle, 0.35 * gDamp) * (1.0 - gScorch), 0.0, 1.0);');
  };
  m.customProgramCacheKey = () => `ground-${far ? 'far' : 'near'}-${steps}`;
  return m;
}

// ───────────────────────────── Geometry ─────────────────────────────

const KERB_H = 0.15, WALK_W = 4.5;
class Soup {
  p: number[] = []; n: number[] = []; z: number[] = []; zone = -1;
  quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number) { this.tri(ax, ay, az, bx, by, bz, cx, cy, cz); this.tri(ax, ay, az, cx, cy, cz, dx, dy, dz); }
  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l; this.p.push(ax, ay, az, bx, by, bz, cx, cy, cz); for (let i = 0; i < 3; i++) { this.n.push(nx, ny, nz); this.z.push(this.zone + 1); }
  }
  geometry() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aZone', new THREE.Float32BufferAttribute(this.z, 1)); return g; }
}
/** Block outline with rounded corners: [outer x, outer z, inner x, inner z], clockwise seen from above; corners collapse on the inside. */
function blockRing(cx: number, cz: number, h: number): number[][] {
  const out: number[][] = [], r = 3, i = h - WALK_W;
  for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) for (let k = 0; k <= 4; k++) { const a = (a0 + k / 4) * Math.PI / 2; out.push([cx + sx * (h - r) + Math.cos(a) * r, cz + sz * (h - r) + Math.sin(a) * r, cx + sx * i, cz + sz * i]); }
  return out;
}
function buildGround(layout: CityLayout): THREE.BufferGeometry {
  const g = new Soup(), Y = KERB_H, flat = (x0: number, z0: number, x1: number, z1: number, y = 0) => g.quad(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0);
  const kind = (c: number, r: number) => (c >= 0 && r >= 0 && c < CITY.COLS && r < CITY.ROWS ? layout.blocks[c + CITY.COLS * r] : 'city');
  const block = (cx: number, cz: number, h: number) => {
    const ring = blockRing(cx, cz, h);
    for (let k = 0; k < ring.length; k++) {
      const [ax, az, aix, aiz] = ring[k], [bx, bz, bix, biz] = ring[(k + 1) % ring.length];
      g.zone = 1; g.quad(ax, 0, az, ax, Y, az, bx, Y, bz, bx, 0, bz);                                       // kerb face
      g.quad(ax, Y, az, aix, 0.0, aiz, bix, 0.0, biz, bx, Y, bz);                               // walk, falling gently to the plots
      g.zone = 0; if (k % 5 !== 4) { const s = Math.floor(k / 5), X = cx + (s === 0 || s === 3 ? h : -h), Z = cz + (s < 2 ? h : -h); g.tri(X, 0, Z, ax, 0, az, bx, 0, bz); } // road under the corner radius
    }
    g.zone = 2; flat(cx - h + WALK_W, cz - h + WALK_W, cx + h - WALK_W, cz + h - WALK_W); g.zone = 0;
  };
  for (let c = -1; c <= CITY.COLS; c++) for (let r = -1; r < CITY.ROWS; r++) {
    const cx = CITY.X0 + (c + 0.5) * 96, cz = CITY.Z0 + (r + 0.5) * 96, st = kind(c, r) === 'stadium', w = c === -1, e = c === CITY.COLS;
    if (st) { if (kind(c - 1, r) !== 'stadium' && kind(c, r - 1) !== 'stadium') block(cx + 48, cz + 48, 86); } else block(cx, cz, 38);
    // roads east and south of this block, unless swallowed by the stadium superblock; split where the kerb radius starts to avoid T-junctions
    const seg = (x0: number, z0: number, x1: number, z1: number, alongZ: boolean) => { const a = alongZ ? z0 : x0, b = alongZ ? z1 : x1; for (const [s, t] of [[a, a + 3], [a + 3, b - 3], [b - 3, b]]) alongZ ? flat(x0, s, x1, t) : flat(s, z0, t, z1); };
    if (!e && !(st && kind(c + 1, r) === 'stadium')) seg(cx + 38, cz - 38, cx + 58, cz + 38, true);
    if (!(st && kind(c, r + 1) === 'stadium')) seg(cx - 38, cz + 38, cx + 38, cz + 58, false);
    if (!e && !(st && kind(c + 1, r + 1) === 'stadium')) flat(cx + 38, cz + 38, cx + 58, cz + 58);
    if (w) seg(cx - 48, cz - 38, cx - 38, cz + 38, true), flat(cx - 48, cz + 38, cx - 38, cz + 58);
    if (e) seg(cx + 38, cz - 38, cx + 48, cz + 38, true), flat(cx + 38, cz + 38, cx + 48, cz + 58);
    if (r === -1) flat(cx - 48, cz - 48, cx + 48, cz - 38);
  }
  g.zone = -1; // waterfront: kerb, promenade, quay wall
  for (let x = MAP.x0; x < MAP.x0 + MAP.w; x += 48) {
    const x1 = x + 48; g.quad(x1, 0, 394, x1, Y, 394, x, Y, 394, x, 0, 394); g.quad(x, Y, 394, x, 0, 398.5, x1, 0, 398.5, x1, Y, 394); flat(x, 398.5, x1, 454.9); flat(x, 454.9, x1, CITY.SHORE_Z, 0);
    g.quad(x, 0, CITY.SHORE_Z, x, -4, CITY.SHORE_Z, x1, -4, CITY.SHORE_Z, x1, 0, CITY.SHORE_Z);
  }
  return g.geometry();
}

/** Cast-concrete portals where the avenues dive below the stadium. The black mouth is what makes cars vanish. */
function buildPortals(layout: CityLayout): THREE.Group {
  const wall = new Soup(), mouth = new Soup(), out = new THREE.Group();
  const lightStrip = new Soup();
  for (const t of layout.tunnels) for (const s of [-1, 1]) {
    const at = s < 0 ? t.lo : t.hi, P = (across: number, y: number, along: number): [number, number, number] => (t.axis === 0 ? [at + along * -s, y, t.line + across] : [t.line + across, y, at + along * -s]);
    const q = (o: Soup, a: number[], b: number[], c: number[], d: number[]) => { const A = P(a[0], a[1], a[2]), B = P(b[0], b[1], b[2]), C = P(c[0], c[1], c[2]), D = P(d[0], d[1], d[2]); o.quad(...A, ...B, ...C, ...D); o.quad(...D, ...C, ...B, ...A); };
    const box = (o: Soup, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => { q(o, [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]); q(o, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); q(o, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]); q(o, [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]); q(o, [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]); q(o, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]); };
    // along > 0 is into the tunnel
    box(wall, -11.4, -9.6, 0, 6.6, -1.2, 9); box(wall, 9.6, 11.4, 0, 6.6, -1.2, 9); box(wall, -0.45, 0.45, 0, 5.2, -0.6, 9); box(wall, -11.4, 11.4, 5.2, 6.9, -1.4, 9);
    for (const k of [-1, 1]) for (let i = 0; i < 4; i++) box(wall, k * 9.9 - 0.3 + k * 0.3, k * 9.9 + 0.3 + k * 0.3, 0, 5.4 - i * 1.25, -1.2 - (i + 1) * 3, -1.2 - i * 3);
    q(mouth, [-9.6, 0, 0.9], [9.6, 0, 0.9], [9.6, 5.2, 0.9], [-9.6, 5.2, 0.9]);
    for (const x of [-7.2, -2.6, 2.6, 7.2]) box(lightStrip, x - 1.3, x + 1.3, 5.02, 5.14, -0.9, -0.7);
  }
  const conc = new THREE.Mesh(wall.geometry(), new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.78 })); conc.castShadow = conc.receiveShadow = true; conc.customDepthMaterial = plainDepth();
  const hole = new THREE.Mesh(mouth.geometry(), new THREE.MeshBasicMaterial({ color: 0x050403 })), lit = new THREE.Mesh(lightStrip.geometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 5.2, 2.1) }));
  out.add(conc, hole, lit); return out;
}

/** Raised, torn-up rim around ground impacts. */
/** Torn rims, on the flat or, with a height function, on a hillside. */
export class Craters {
  readonly meshes: THREE.Mesh[] = []; private next = 0;
  constructor(mat: THREE.Material, n: number, private S: number, private R: number) {
    const idx: number[] = [];
    for (let i = 0; i < S; i++) for (let j = 0; j < R - 1; j++) { const a = i * R + j, b = ((i + 1) % S) * R + j; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    for (let k = 0; k < n; k++) { const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(S * R * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(S * R * 3), 3)); const m = new THREE.Mesh(g, mat); m.visible = false; m.frustumCulled = false; m.receiveShadow = true; this.meshes.push(m); }
  }
  private at: [number, number, number][] = [];
  /** Nothing much dug here yet? */
  free(x: number, z: number, r: number): boolean { return !this.at.some((c) => Math.hypot(c[0] - x, c[1] - z) < Math.max(r, c[2]) * 0.8); }
  dig(x: number, z: number, radius: number, seed: number, height?: (x: number, z: number) => number) {
    this.at[this.next % this.meshes.length] = [x, z, radius];
    const m = this.meshes[this.next++ % this.meshes.length], p = m.geometry.getAttribute('position') as THREE.BufferAttribute, { S, R } = this;
    for (let i = 0; i < S; i++) {
      const a = (i / S) * Math.PI * 2, spike = 0.65 + 0.75 * hash2(i * 13 + seed, 3), lobe = 1 + 0.16 * Math.sin(a * 3 + seed) + 0.1 * Math.sin(a * 5 + seed * 2);
      for (let j = 0; j < R; j++) {
        const u = j / (R - 1), rr = radius * lobe * (0.12 + 1.05 * u) + (hash2(i + seed * 7, j) - 0.5) * radius * 0.05, prof = Math.exp(-(((u - 0.62) / 0.15) ** 2)) + 0.25 * Math.exp(-(((u - 0.8) / 0.12) ** 2));
        const y = j === R - 1 ? -0.15 : 0.04 + prof * radius * 0.17 * spike + (hash2(i * 3 + seed, j * 5) - 0.5) * 0.09 * radius * prof;
        const X = x + Math.cos(a) * rr, Z = z + Math.sin(a) * rr; p.setXYZ(i * R + j, X, height ? y + height(X, Z) - (j === R - 1 ? 0.6 : 0) : y, Z);
      }
    }
    p.needsUpdate = true; m.geometry.computeVertexNormals(); m.visible = true;
  }
  reset() { this.next = this.at.length = 0; for (const m of this.meshes) m.visible = false; }
}

// ───────────────────────────── Litter: tyre marks, scrapes, broken glass, fuel on the freeway deck ─────────────────────────────

const enum Litter { Skid, Scrape, Glass, Fuel }
/** One draw. Every kind writes into its own ring of slots, so glass is never pushed out by tyre marks. */
class Decals {
  readonly mesh: THREE.Mesh; private a: Float32Array; private buf: THREE.InstancedInterleavedBuffer; private lo = 1e9; private hi = -1; private head: number[]; private range = { start: 0, count: 0 }; private used = 0; private g: THREE.InstancedBufferGeometry;
  constructor(maps: CityMaps, private caps: readonly number[]) {
    const n = caps.reduce((x, y) => x + y, 0), g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new Float32Array(n * 12); this.buf = new THREE.InstancedInterleavedBuffer(this.a, 12, 1); this.buf.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 3; i++) g.setAttribute('i' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); this.head = caps.map(() => 0); g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, // alpha belongs to the wetness mask
      uniforms: { ...ENV_UNIFORMS, tFbm: maps.uniforms.tFbm, tLight: maps.uniforms.tLight, tCity: maps.uniforms.tCity },
      vertexShader: /* glsl */ `attribute vec4 i0, i1, i2; varying vec2 vL, vM; varying vec3 vW; flat varying vec4 vK, vP; flat varying float vT;
        void main() { // i0 = centre, yaw; i1 = half extents, kind, strength; i2 = two wheel offsets | radius, heat; leak; seed
          float c = cos(i0.w), s = sin(i0.w); vL = position.xz * i1.xy; vec3 w = i0.xyz + vec3(vL.x * c + vL.y * s, 0.0, -vL.x * s + vL.y * c); vM = i1.xy; vT = i1.z; vK = vec4(i1.w, i2.w, 0.0, 0.0); vP = i2; vW = w;
          vec4 mv = viewMatrix * vec4(w, 1.0), near = projectionMatrix * (mv + vec4(0.0, 0.0, 0.22, 0.0)); gl_Position = i1.w < 0.01 || mv.z < -230.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv; gl_Position.z = near.z / near.w * gl_Position.w; }`, // drawn a hand's breadth closer than it is: kerbs and camber
      fragmentShader: /* glsl */ `varying vec2 vL, vM; varying vec3 vW; flat varying vec4 vK, vP; flat varying float vT; uniform sampler2D tFbm, tLight, tCity;  uniform float uTime; ${SKY_GLSL}${NOISE_GLSL}
        void main() {
          vec3 V = cameraPosition - vW; float dist = length(V), fade = smoothstep(230.0, 150.0, dist), fw = max(fwidth(vL.x), fwidth(vL.y)); V /= dist; vec2 uv = (vW.xz - vec2(${MAP.x0}.0, ${MAP.z0}.0)) / vec2(${MAP.w}.0, ${MAP.d}.0); vec4 n = texture2D(tFbm, vW.xz / 2.7), m = texture2D(tFbm, vW.xz / 11.0 + vK.y); vec4 o = vec4(0.0);
          if (vT < 0.5) { // four wheels, each with the shoulders of the tread darker than the middle
            float w = max(fw, 0.04), k = 0.0, x = abs(vL.x); for (int i = 0; i < 2; i++) { float d = x - (i == 0 ? vP.x : vP.y); k += bar(d, 0.105, w) * 0.65 + (bar(d - 0.085, 0.022, w) + bar(d + 0.085, 0.022, w)) * 0.5; }
            float oil = vP.z * smoothstep(0.58, 0.72, texture2D(tFbm, vec2(vL.x / 2.3, vW.x * 0.11 + vW.z * 0.13) + vK.y).g * 0.6 + m.r * 0.4 - x * 0.16); o.a = clamp(min(k, 1.0) * vK.x * (0.45 + 0.9 * n.b) + oil * 0.85, 0.0, 0.92); o.rgb = vec3(0.004);
          } else if (vT < 1.5) { // sheet metal on asphalt: a bundle of scratches, bright in the middle of each
            float a = texture2D(tFbm, vec2(vL.x / 1.9 + vK.y, vL.y / 60.0)).b, b = texture2D(tFbm, vec2(vL.x / 0.7, vL.y / 41.0 + vK.y)).g, e = smoothstep(vM.x, vM.x * 0.55, abs(vL.x)), s = smoothstep(0.50, 0.64, a * 0.5 + b * 0.5) * e; o.a = clamp((0.30 * e + 0.6 * s) * vK.x, 0.0, 0.85); o.rgb = (texture2D(tLight, uv).rgb * 0.02 + 0.012) * s * smoothstep(0.62, 0.70, b) * vK.x;
          } else if (vT < 2.5) { // glass: crumbs that flash when they face something bright
            float r = length(vL / vM), dens = smoothstep(1.0, 0.1, r + (m.g - 0.5) * 0.7) * vK.x; vec3 e = texture2D(tLight, uv).rgb * 0.10 + rudSky(vec3(0.0, 1.0, 0.0)) * 0.6 + uSunColor * 0.10 * texture2D(tCity, uv).a;
            for (int i = 0; i < 3; i++) { float cs = i == 0 ? 0.034 : i == 1 ? 0.072 : 0.17; vec2 c = vW.xz / cs, id = floor(c), f = fract(c) - 0.5; float h = h21(id + float(i) * 71.0), g = h21(id + 13.7), lod = clamp(1.2 - fw / cs * 1.5, 0.0, 1.0); if (lod <= 0.0) continue;
              float an = g * 6.28 + h * 50.0; vec2 q = vec2(f.x * cos(an) - f.y * sin(an), f.x * sin(an) + f.y * cos(an)); float tri = max(q.y, abs(q.x) * (0.8 + 0.9 * h) - q.y * (0.3 + 0.5 * g)), on = step(1.0 - dens * (i == 2 ? 0.13 : 0.42), h) * smoothstep(0.26, 0.20, tri) * lod, tw = pow(0.5 + 0.5 * sin(dot(V, vec3(h, g, h * g) * 190.0) + h * 40.0), 18.0);
              o.rgb = mix(o.rgb, e * (0.18 + 0.35 * g) + (e * 5.0 + uSunColor * 0.2) * tw, on); o.a = max(o.a, on * 0.7); }
            float av = dens * smoothstep(0.05, 0.30, fw) * (0.5 + n.b); o.rgb += e * av * 0.55; o.a = max(o.a, av * 0.25);
          } else { // fuel up on the deck, where the ground shader cannot go
            float sd = vP.x * (0.72 + 0.5 * m.r) - length(vL) + (n.g - 0.5) * 0.9, k = clamp(0.5 + sd / max(fw, 0.02), 0.0, 1.0), thin = smoothstep(1.4, 0.1, sd) * 0.8 + 0.6 * smoothstep(0.45, 0.65, n.r); vec3 rb = 0.5 + 0.5 * cos(6.2832 * ((0.75 / (0.32 + max(sd, 0.0)) + m.r * 1.5) * vec3(1.0, 1.16, 1.38) + vec3(0.0, 0.3, 0.62))), R = reflect(-V, normalize(vec3((n.r - 0.5) * 0.02, 1.0, (n.g - 0.5) * 0.02)));
            float F = 0.04 + 0.96 * pow(1.0 - max(V.y, 0.0), 5.0), fl = smoothstep(0.44, 0.80, texture2D(tFbm, vW.xz / 5.0 + vec2(uTime * 0.10, -uTime * 0.23)).r * 0.62 + texture2D(tFbm, vW.xz / 1.9 - uTime * 0.2).g * 0.42);
            o.rgb = (rudSky(R) * F * (0.3 + rb * (0.5 + 1.7 * thin)) + rb * rb * thin * 0.02 + vP.y * (vec3(1.5, 0.26, 0.03) + vec3(15.0, 4.4, 0.65) * fl * fl)) * k; o.a = 0.94 * k;
          }
          gl_FragColor = o * fade; }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = -20; this.mesh.name = 'litter'; this.mesh.visible = false;
  }
  put(kind: Litter, x: number, y: number, z: number, yaw: number, hx: number, hz: number, strength: number, p = 0, q = 0, leak = 0, seed = 0): void { this.set(kind, this.head[kind], x, y, z, yaw, hx, hz, strength, p, q, leak, seed); this.head[kind] = (this.head[kind] + 1) % this.caps[kind]; }
  set(kind: Litter, slot: number, x: number, y: number, z: number, yaw: number, hx: number, hz: number, strength: number, p = 0, q = 0, leak = 0, seed = 0): void {
    let i = slot; for (let k = 0; k < kind; k++) i += this.caps[k]; const a = this.a, o = i * 12; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = yaw; a[o + 4] = hx; a[o + 5] = hz; a[o + 6] = kind; a[o + 7] = strength; a[o + 8] = p; a[o + 9] = q; a[o + 10] = leak; a[o + 11] = seed; this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); this.used = Math.max(this.used, i + 1);
  }
  flush(): void {
    this.mesh.visible = this.used > 0; this.g.instanceCount = this.used; if (this.hi < 0) return;
    this.range.start = this.lo * 12; this.range.count = (this.hi - this.lo + 1) * 12; this.buf.updateRanges.length = 0; this.buf.updateRanges.push(this.range); this.buf.needsUpdate = true; this.lo = 1e9; this.hi = -1;
  }
  reset(): void { this.a.fill(0); this.head.fill(0); this.used = 0; this.lo = 0; this.hi = this.a.length / 12 - 1; }
}

// ───────────────────────────── Module ─────────────────────────────

export interface GroundModule extends RenderModule { setBlast: typeof setBlast; maps: CityMaps }

export function createGround(layout: CityLayout, quality: Quality): GroundModule {
  const maps = cityMaps(layout, quality), object = new THREE.Group(), mat = groundMaterial(maps, quality);
  const base = new THREE.Mesh(buildGround(layout), mat); base.receiveShadow = true; base.frustumCulled = false;
  const low = quality.tier === 'low', craters = new Craters(mat, 5, low ? 36 : 56, low ? 8 : 13), litter = new Decals(maps, low ? [260, 60, 50, 6] : [900, 160, 150, 8]); object.add(base, buildPortals(layout), litter.mesh, ...craters.meshes); for (const m of [base, ...craters.meshes]) m.renderOrder = 2; /* the dearest surface of all comes after the buildings: what they hide is never shaded */ object.name = 'ground';
  const inMap = (x: number, z: number) => Math.abs(x) < 576 && z > -480 && z < CITY.SHORE_Z;
  const trail = { x: 1e9, z: 0 }, plough = { x: 1e9, z: 0 }, skid = new Float32Array(layout.vehicles.length * 2).fill(1e9); let seed = 1, dust = 0, panes = 0;
  const S = maps.stamp, rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, V = layout.vehicles;
  /** Something heavy dragging along the ground since the last call: a trench every few metres. */
  const drag = (o: { x: number; z: number }, x: number, z: number, step: number, width: number, strength: number, hot: number) => {
    const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz); if (d < step) return; if (d < 60) S(2, x - dx / 2, z - dz / 2, width * (0.8 + 0.4 * rnd()), d * 0.62, Math.atan2(dx, dz), strength, hot, rnd()); o.x = x; o.z = z;
  };
  /** Is there still a freeway at this spot? */
  const decks = layout.structures.filter((s) => s.style === 'deck'), deckAt = (x: number, z: number, alive: Uint8Array) => {
    for (const s of decks) { const c = Math.cos(s.yaw), n = Math.sin(s.yaw), dx = x - s.x, dz = z - s.z, ix = Math.floor((dx * c - dz * n) / s.sx + s.nx / 2), iz = Math.floor((dx * n + dz * c) / s.sz + s.nz / 2); if (ix >= 0 && ix < s.nx && iz >= 0 && iz < s.nz && alive[s.cell0 + cellIndex(s, ix, s.ny - 1, iz)]) return true; }
    return false;
  };
  const glass = (x: number, y: number, z: number, r: number, k: number) => { if (panes < 10 && y > -1) { panes++; litter.put(Litter.Glass, x, y + 0.04, z, rnd() * 6, r, r, k, 0, 0, 0, rnd()); } };

  return {
    object, maps, setBlast,
    update(f) {
      const sim = f.sim, city = (sim.world ?? 'city') === 'city'; object.visible = city; if (!city) return;
      maps.sync(f.renderer, sim); maps.spill(f.renderer, sim.pools, sim.step); dust = panes = 0;
      if (!blast.external) for (let i = 0; i < BLASTS; i++) if (blast.life[i] > 0) { blast.life[i] = Math.max(0, blast.life[i] - f.dt / 1.7); const k = blast.life[i], fl = k * k * k * (0.85 + 0.15 * Math.sin(f.time * 37 + i * 9)) + 0.06 * k; BLAST.uBlastCol.value[i].copy(blast.peak[i]).multiplyScalar(fl); }
      const r = sim.rocket; if (r.wrecked && r.pos[1] < 5 && f.phase === 'crash' && inMap(r.pos[0], r.pos[2])) drag(trail, r.pos[0], r.pos[2], 5, 2.6, 0.85, 0.5);
      if (sim.pools) { let k = 0; for (const p of sim.pools) if (p.y >= 5 && k < 6) { const R = p.state === 'out' ? 0 : poolRadius(p, sim.step); litter.set(Litter.Fuel, k++, p.x, (deckAt(p.x, p.z, sim.cellAlive) ? p.y : 0) + 0.05, p.z, 0, R * 1.5 + 1, R * 1.5 + 1, R > 0 ? 1 : 0, R, poolHeat(p, sim.step), 0, hash2(p.id, 61)); } }
      if (f.phase === 'crash') for (const b of sim.bodies) {
        if (b.asleep || b.hidden) continue; if (b.kind === 'ring') { if (b.pos[1] < 26 && inMap(b.pos[0], b.pos[2])) drag(plough, b.pos[0], b.pos[2], 7, 7, 0.9, 0.7); continue; }
        if (b.kind !== 'vehicle' || b.pos[1] > b.hy + 0.6) continue; // tyre marks while it slides on its wheels, scratches on its side or roof
        const i = b.ref * 2, dx = b.pos[0] - skid[i], dz = b.pos[2] - skid[i + 1], d = dx * dx + dz * dz; if (d < 2.6) continue;
        if (d < 200 && inMap(b.pos[0], b.pos[2])) {
          const l = Math.sqrt(d), q = b.quat, up = 1 - 2 * (q[0] * q[0] + q[2] * q[2]), cx = 1 - 2 * (q[1] * q[1] + q[2] * q[2]), cz = 2 * (q[0] * q[2] - q[1] * q[3]), side = Math.abs(cx * dz - cz * dx) / l, along = Math.sqrt(Math.max(0, 1 - side * side)), w = b.hx * 0.84 * side, z = b.hz * 0.6 * along, k = Math.min(1, Math.hypot(b.vel[0], b.vel[2]) / 11);
          if (up > 0.8) litter.put(Litter.Skid, b.pos[0] - dx / 2, 0.05, b.pos[2] - dz / 2, Math.atan2(dx, dz), w + z + 0.5, l / 2 + 0.02, 0.25 + 0.6 * k, w + z, Math.abs(w - z), b.crumple > 0.45 ? Math.min(1, b.crumple) : 0, hash2(b.ref, 9));
          else litter.put(Litter.Scrape, b.pos[0] - dx / 2, 0.05, b.pos[2] - dz / 2, Math.atan2(dx, dz), (up < -0.6 ? b.hx : b.hy) * 1.1, l / 2 + 0.05, 0.35 + 0.5 * k, 0, 0, 0, hash2(b.ref, 9));
        }
        skid[i] = b.pos[0]; skid[i + 1] = b.pos[2];
      }
      litter.flush();
    },
    onEvents(ev: readonly SimEvent[], f: FrameCtx) {
      if ((f.sim.world ?? 'city') !== 'city') return; // the Moon and the end of the world have their own coordinates
      for (const e of ev) {
        if (e.t === 'impact') {
          const [x, y, z] = e.pos; fireBlast(x, y + 8, z, 2.4, 26); maps.cityDirty();
          if (e.surface !== 'water' && inMap(x, z) && y < 14) { S(5, x, z, 46, 46, rnd() * 6, 1, 1, rnd()); S(1, x, z, 21, 21, rnd() * 6, 1, 1, rnd()); if (y < 6) craters.dig(x, z, 11, f.sim.step % 97); }
        } else if (e.t === 'slam') { const [x, y, z] = e.pos; if (y < 6 && inMap(x, z)) { const s = Math.min(e.strength, 3); S(1, x, z, 7 + s * 3, 7 + s * 3, rnd() * 6, 0.8, 0.6, rnd()); S(0, x, z, 11 + s * 4, 11 + s * 4, rnd() * 6, 0.7, 0.4, rnd()); } }
        else if (e.t === 'boom') { const [x, y, z] = e.pos; fireBlast(x, y + 6, z, 2.2, 24); if (y < 16 && inMap(x, z)) { S(5, x, z, 38, 38, rnd() * 6, 1, 1, rnd()); if (y < 5) { S(1, x, z, 19, 19, rnd() * 6, 1, 1, rnd()); craters.dig(x, z, 9.5, f.sim.step % 89); } } }
        else if (e.t === 'explosion' && e.kind !== 'lunar' && e.kind !== 'core') {
          const [x, y, z] = e.pos, R = e.radius, k = 1 - y / (R * 1.2); fireBlast(x, y + 4, z, Math.min(e.power * 0.55, 2.2), R * 0.5); if (k <= 0 || !inMap(x, z) || e.kind === 'fuel') continue;
          const big = e.kind === 'reactor' || (e.kind === 'tnt' && R > 28), hole = big ? R * 0.17 : e.kind === 'orbital' && y < 6 ? Math.min(9, R * 0.24) : 0;
          if (big) S(5, x, z, R * 1.25, R * 1.25, rnd() * 6, 1, 1, rnd()); else S(e.kind === 'orbital' || e.kind === 'tnt' ? 5 : 0, x, z, R * 0.9, R * 0.9, rnd() * 6, Math.min(1, 0.45 + k * 0.6), 0.9 * k, rnd());
          if (hole > 2.5) { S(1, x, z, hole * 1.9, hole * 1.9, rnd() * 6, 1, 1, rnd()); if (y < 14) craters.dig(x, z, hole, f.sim.step % 83 + Math.round(R)); }
        } else if (e.t === 'ignite') { const [x, y, z] = e.pos; if (y < 5 && inMap(x, z)) S(0, x, z, e.radius * 1.5, e.radius * 1.5, rnd() * 6, 1, 0.55, rnd()); }
        else if (e.t === 'clusterEnd' || e.t === 'clusterHit') { const [x, , z] = e.pos; maps.cityDirty(); if (inMap(x, z)) { S(3, x, z, 30, 30, rnd() * 6, 1, 0, rnd()); S(1, x, z, 13, 13, rnd() * 6, 0.5, 0, rnd()); } }
        else if (e.t === 'cell') {
          maps.cityDirty(); const x = e.pos[0] + e.vel[0] * 0.4, z = e.pos[2] + e.vel[2] * 0.4; if (dust >= 24 || !inMap(x, z)) continue; dust++; S(3, x, z, 11, 11, rnd() * 6, 0.32, 0, rnd());
          const st = layout.structures[e.s].style; if ((st === 'glass' || st === 'concrete' || st === 'retail') && e.c % (st === 'glass' ? 2 : 5) === 0) glass(x + e.vel[0] * 0.3, 0, z + e.vel[2] * 0.3, 5 + 5 * rnd(), 0.75);
        } else if (e.t === 'shards') { const v = V[e.id]; glass(e.pos[0], Math.max(0, v && v.y > 5 ? v.y : 0), e.pos[2], 3 + rnd(), 1); }
        else if (e.t === 'vehicle') { if (e.impulse > 0 && e.crumple > 0.3 && e.pos[1] < 3 && rnd() < 0.5) glass(e.pos[0], 0, e.pos[2], 2 + 1.5 * rnd(), 0.8); }
        else if (e.t === 'contact') { if (e.mat === 'concrete' && e.strength > 0.35 && e.pos[1] < 3 && dust < 24 && inMap(e.pos[0], e.pos[2])) { dust++; const r = 4 + 7 * Math.min(1.5, e.strength); S(3, e.pos[0], e.pos[2], r, r, rnd() * 6, 0.55, 0, rnd()); } }
        else if (e.t === 'prop') { const p = layout.props[e.id]; if (p.type === 'lamp') maps.lampOut(e.id); else if (p.type === 'hydrant') S(4, p.x, p.z, 9, 9, rnd() * 6, 1, 0, rnd()); }
      }
    },
    reset() { maps.reset(); craters.reset(); litter.reset(); clearBlast(); trail.x = plough.x = 1e9; skid.fill(1e9); seed = 1; },
  };
}
