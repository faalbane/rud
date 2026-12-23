/** The Earth seen from orbit: ray-traced sphere, baked maps + detail tiles, sky-view atmosphere, airglow, aurora, Milky Way, sun disc. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { ATMO_GLSL, Atmosphere, EARTH_R } from './atmosphere.ts';
import { HASH_GLSL, lerp, loadMap, screenPass, smoothstep, VIEW_RAY_VERT } from './util.ts';
import landUrl from './assets/land.webp?url';
import cloudsUrl from './assets/clouds.webp?url';
import lightsUrl from './assets/lights.webp?url';
import metroUrl from './assets/metro.webp?url';
import streetsUrl from './assets/streets.webp?url';
import cloudTileUrl from './assets/cloudtile.webp?url';
import { SUN_DIR } from '../env.ts';

const DEST_KM = 1390;
const FRAG = /* glsl */ `${ATMO_GLSL}${HASH_GLSL}
float sq(float x) { return x * x; } varying vec3 vDir;
uniform sampler2D uLut, uLand, uClouds, uLights, uMetro, uStreets, uTile;
uniform float uAlt, uTrack, uT, uGain; uniform vec2 uTilt; uniform vec3 uSunO; uniform vec4 uCov; // uCov: aurora, airglow, stars, heat haze
const float ML = 5120.0;
vec4 sky(vec3 d, float e) {
  vec2 a = normalize(d.xz + 1e-6), s = normalize(uSunO.xz); float az = acos(clamp(dot(a, s), -1.0, 1.0));
  return texture2D(uLut, vec2(sqrt(az / 3.14159265), skyV(e)));
}
/** Direct sunlight reaching the ground / cloud tops for a sun cosine: whitens as the sun climbs, dies past the terminator. */
vec3 sunAt(float mu) { return exp(-vec3(0.022, 0.064, 0.155) / (max(mu, 0.0) + 0.05)) * smoothstep(-0.05, 0.05, mu); }
float macroCloud(vec2 km) { vec2 q = km - vec2(0.0, ${DEST_KM.toFixed(1)}); // shifted so the big cyclone sits ahead-left at the start; thinned over the destination
  return texture2D(uClouds, (km + vec2(-600.0, 500.0)) / ML).r * (1.0 - 0.6 * exp(-dot(q, q) / 36000.0)); }
float cloudAt(vec2 km, float fine) {
  float m = macroCloud(km), d = texture2D(uTile, km / 330.0).r * 0.62 + texture2D(uTile, km.yx / 71.0 + 0.37).r * 0.38 * fine + 0.19 * (1.0 - fine);
  #ifndef LOW
  if (uAlt < 160.0) d += (texture2D(uTile, km / 17.0).r - 0.5) * 0.40 * smoothstep(160.0, 60.0, uAlt);
  #endif
  return smoothstep(0.02, 1.0, m + (d - 0.52) * 1.5 * sqrt(m) * (1.15 - m * 0.55));
}
float landAt(vec2 km) { float v = (texture2D(uLand, km / ML).r - 0.5) / 0.42; return v * abs(v); }

vec3 ground(vec3 d, vec3 n, vec2 km, float dist) {
  float mu = dot(n, uSunO), fine = 1.0 - smoothstep(0.6, 2.4, length(fwidth(km)));
  vec2 sd = normalize(vec2(uSunO.x, -uSunO.z)); vec3 sun = sunAt(mu), sunHigh = sunAt(mu + 0.045);
  float t1 = texture2D(uTile, km / 330.0).r, t2 = texture2D(uTile, km.yx / 71.0 + 0.37).r;

  // surface
  float h = landAt(km) + (t1 - 0.5) * 0.018 + (t2 - 0.5) * 0.010 * fine; float land = smoothstep(-0.002, 0.003, h);
  float h1 = landAt(km + sd * 9.0), rel = clamp((h - h1) * 9.0, -1.0, 1.0);
  float dry = smoothstep(0.35, 0.65, texture2D(uTile, km / 1900.0 + 0.2).r + (t1 - 0.5) * 0.3);
  vec3 alb = mix(vec3(0.030, 0.052, 0.020), vec3(0.19, 0.125, 0.065), dry); alb = mix(alb, vec3(0.085, 0.07, 0.055), smoothstep(0.10, 0.26, h)); alb = mix(alb, vec3(0.75), smoothstep(0.24, 0.36, h + (t2 - 0.5) * 0.12));
  vec3 sea = mix(vec3(0.004, 0.012, 0.032), vec3(0.010, 0.045, 0.055), smoothstep(-0.09, 0.0, h));
  vec3 amb = sky(vec3(uSunO.x, 0.0, uSunO.z), 0.02).rgb * 0.05 * smoothstep(-0.18, 0.12, mu) + vec3(0.0036, 0.0054, 0.0105);

  // clouds, self-shadowed by marching the thickness map towards the sun
  float c = cloudAt(km, fine), soft = 1.0 / (max(mu, 0.0) * 1.6 + 0.16);
  float r1 = cloudAt(km + sd * 4.0, fine), r2 = macroCloud(km + sd * 14.0), r3 = macroCloud(km + sd * 34.0), r4 = macroCloud(km + sd * 78.0);
  float self = clamp(0.62 + (c - r1) * 1.7 + (c - r2) * 0.55, 0.0, 1.35), shade = exp(-(max(r2 - c, 0.0) * 0.9 + max(r3 - c, 0.0) * 0.8 + max(r4 - c, 0.0) * 0.5) * soft * 0.55);
  float shg = exp(-(r1 * 0.5 + r2 * 0.6 + r3 * 0.35) * soft * 0.5);

  float muL = max(mu, 0.0); vec3 g = mix(sea, alb * (0.55 + 0.45 * t1) * (1.0 + rel * 1.6), land) * (sun * shg * (muL * 1.0 + 0.02) * 3.2 + amb * 3.0);
  // ocean glint: long GGX streak under the sun
  vec3 hv = normalize(uSunO - d); float nh = max(dot(n, hv), 0.0), a2 = mix(0.030, 0.055, t1), q = nh * nh * (a2 - 1.0) + 1.0, fr = 0.02 + 0.98 * pow(1.0 - max(dot(-d, hv), 0.0), 5.0);
  g += (1.0 - land) * sun * shg * min(a2 / (3.14159 * q * q) * fr * 0.9, 9.0);

  // night side: city lights
  float dark = 1.0 - smoothstep(-0.06, 0.05, mu);
  float li = texture2D(uLights, km / ML).r; li = pow(li, 2.5) * 2.2; float st = texture2D(uStreets, km / 160.0).r; st *= st * 3.3;
  float soft1 = texture2D(uLights, km / ML, 3.5).r; soft1 *= soft1 * 2.4;
  vec2 mk = (km - vec2(0.0, ${DEST_KM.toFixed(1)})); mk.x -= ML * floor(mk.x / ML + 0.5); float mm = 1.0 - smoothstep(78.0, 116.0, length(mk)); vec3 mt = texture2D(uMetro, mk / 240.0 + 0.5).rgb; mt *= mt * 2.4;
  vec3 halo = texture2D(uMetro, mk / 240.0 + 0.5, 5.0).rgb; halo *= halo * 2.4;
  float hue = texture2D(uTile, km / 610.0 + 0.6).r; vec3 warm = mix(vec3(1.0, 0.44, 0.13), vec3(1.0, 0.80, 0.56), clamp(smoothstep(0.05, 0.9, li) + (hue - 0.5) * 1.6, 0.0, 1.0));
  vec3 L = warm * li * mix(1.0, 0.15 + st * 1.1, 0.9) * (1.0 - mm) * 2.6 + mt * mm * 8.0, glow = warm * soft1 * (1.0 - mm) + halo * mm * 1.6;
  g += (L * uGain + glow * 0.16 * uGain) * dark;

  vec3 top = sunHigh * self * shade * (max(mu, 0.0) * 2.0 + 0.16) * 2.7 + amb * vec3(1.1, 1.3, 1.6) * 2.2 + glow * 0.5 * dark;
  return mix(g, top, c * 0.94);
}

void main() {
  vec3 d = normalize(vDir); d.yz = vec2(d.y * uTilt.y + d.z * uTilt.x, d.z * uTilt.y - d.y * uTilt.x); float ro = ER + uAlt, dip = horizonDip(uAlt), el = asin(clamp(d.y, -1.0, 1.0)), e = el + dip; vec4 at = sky(d, e);
  float px = fwidth(el), cover = smoothstep(-0.6, 0.6, -e / max(px, 1e-5)); vec3 col = vec3(0.0);
  { // everything beyond the limb
    float ht = e > dip ? uAlt : ro * cos(el) - ER, limbL = smoothstep(-0.02, 0.10, e);
    vec2 a = normalize(d.xz + 1e-6), s = normalize(uSunO.xz); float ca = dot(a, s), az = atan(a.x, -a.y); // 0 = straight ahead, + = right
    // Milky Way, from two crossed samples of the cloud tile
    vec3 mn = normalize(vec3(0.62, 0.55, 0.56)), mx = normalize(cross(mn, vec3(0.0, 1.0, 0.0))); float b = dot(d, mn), l = atan(dot(d, mx), dot(d, cross(mn, mx)));
    float w1 = texture2D(uTile, vec2(l * 0.35, b * 0.8 + 0.2)).r, w2 = texture2D(uTile, vec2(l * 0.9 + 0.3, b * 2.1)).r;
    float band = exp(-sq((b + (w1 - 0.5) * 0.10) / 0.16)), rift = smoothstep(0.42, 0.62, w1 * 0.6 + w2 * 0.4 + 0.22 * exp(-sq((b - 0.02) / 0.035)) - 0.02);
    col += mix(vec3(0.020, 0.024, 0.040), vec3(0.052, 0.040, 0.034), exp(-l * l * 0.8)) * band * (0.15 + w2 * w2 * 1.5) * (1.0 - 0.85 * rift) * 0.8 * uCov.z * limbL * (1.0 - 0.75 * smoothstep(0.5, 1.0, dot(d, uSunO)));
    // airglow: a sharp green line over a faint red veil
    float ag = exp(-sq((ht - 94.0) / (ht > 94.0 ? 5.0 : 13.0))) + 0.14 * exp(-abs(ht - 60.0) / 40.0); float night = 1.0 - 0.8 * smoothstep(0.55, 1.0, ca);
    col += (vec3(0.036, 0.058, 0.026) * ag + vec3(0.030, 0.010, 0.012) * exp(-sq((ht - 185.0) / 60.0)) * 0.5) * uCov.y * night;
    // aurora: folded curtains sitting on the limb, to the right of the flight path. Measured in limb-relative angle so it keeps its size as we sink.
    if (uCov.x > 0.001) for (int k = 0; k < 2; k++) {
      float fk = float(k), wob = texture2D(uTile, vec2(az * 0.16 + uT * 0.0016 + fk * 0.31, 0.13 + fk * 0.4)).r, env = smoothstep(0.10, 0.50, az) * (1.0 - smoothstep(0.95, 1.5, az)) * smoothstep(0.36, 0.62, wob);
      float base = 0.044 + (wob - 0.5) * 0.06 + fk * 0.016, y = (e - base) / 0.075; if (y < -0.25 || y > 3.0) continue;
      float lean = az + y * 0.012; float ray = texture2D(uTile, vec2(lean * 0.9 + wob * 0.6 + fk * 0.5, 0.31 + uT * 0.0025)).r * 0.55 + texture2D(uTile, vec2(lean * 3.1 + fk * 0.2, 0.71 - uT * 0.004)).r * 0.45; ray = smoothstep(0.38, 0.78, ray); float up = max(y, 0.0) / (0.35 + ray * 1.0);
      vec3 ac = mix(vec3(0.06, 0.52, 0.27), vec3(0.30, 0.10, 0.36), smoothstep(0.35, 1.5, max(y, 0.0) + (0.4 - ray) * 0.4)); col += ac * env * exp(-up * 2.2) * smoothstep(-0.12, 0.03, y) * (0.22 + 0.8 * ray) * uCov.x * (fk > 0.5 ? 0.25 : 0.5);
    }
    // sun
    float sa = acos(clamp(dot(d, uSunO), -1.0, 1.0)); vec3 disc = vec3(1.0, 0.95, 0.88) * (90.0 * smoothstep(0.0095, 0.0080, sa) + 1.6 * exp(-sa * 42.0) + 0.16 * exp(-sa * 9.0));
    col += disc * pow(vec3(max(at.a, 1e-4)), vec3(0.55, 1.0, 1.9));
    col = col * mix(1.0, at.a, step(0.0, e)) + at.rgb;
  }
  if (cover > 0.001) {
    float b = ro * d.y, disc = max(b * b - uAlt * (2.0 * ER + uAlt), 0.0), t = -b - sqrt(disc); vec3 n = vec3(d.x * t, ro + d.y * t, d.z * t) / ER;
    vec2 km = vec2(ER * asin(clamp(n.x, -1.0, 1.0)), ER * atan(-n.z, n.y) + uTrack);
    vec3 g = ground(d, n, km, t); vec4 ag = sky(d, min(e, -1e-4)); float tr = pow(ag.a, 0.6);
    col = mix(col, g * pow(vec3(tr), vec3(0.65, 1.0, 1.6)) + ag.rgb * 0.8, cover);
  }
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

export class Planet {
  readonly mesh: THREE.Mesh; readonly atmosphere = new Atmosphere();
  /** Direction to the orbit-phase sun: same azimuth as the city sun, but hugging the limb. */
  readonly sun = new THREE.Vector3(); readonly sunWorld = new THREE.Vector3();
  /** sin, cos of how far the local horizontal is pitched up in front of the ship: the trajectory looks down at the planet, steeply so during entry. */
  readonly tilt = new THREE.Vector2(0, 1);
  readonly mat: THREE.ShaderMaterial;
  constructor(q: Quality) {
    const an = q.tier === 'low' ? 2 : 8, m = (u: string, aniso = an) => loadMap(u, { aniso });
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uLut: { value: this.atmosphere.target.texture }, uLand: { value: m(landUrl) }, uClouds: { value: m(cloudsUrl) }, uLights: { value: m(lightsUrl) }, uMetro: { value: loadMap(metroUrl, { r8: false, wrap: false, aniso: an }) },
        uStreets: { value: m(streetsUrl) }, uTile: { value: m(cloudTileUrl) }, uAlt: { value: 408 }, uTrack: { value: 0 }, uT: { value: 0 }, uGain: { value: 1 }, uSunO: { value: this.sun }, uTilt: { value: this.tilt }, uCov: { value: new THREE.Vector4(1, 1, 1, 0) },
      },
      vertexShader: VIEW_RAY_VERT, fragmentShader: FRAG, defines: q.tier === 'low' ? { LOW: 1 } : {}, depthWrite: false, depthFunc: THREE.LessEqualDepth, toneMapped: false,
    });
    this.mesh = screenPass(this.mat, 900);
    // The sky table is a pass of its own that only runs in orbit, so the engine's warm-up would never meet its shader. The first time this mesh is drawn, which is during the warm-up, it runs too.
    this.mesh.onBeforeRender = (r) => { this.mesh.onBeforeRender = () => {}; this.atmosphere.prime(r as THREE.WebGLRenderer); };
  }
  /** altKm drives everything: sun height over the limb, ground track, atmosphere. */
  update(r: THREE.WebGLRenderer, altKm: number, time: number): void {
    const u = this.mat.uniforms, alt = Math.max(altKm, 1.5), p = smoothstep(0, 1, 1 - (alt - 84) / 324) * 0.35 + 0.65 * Math.min(1, Math.max(0, 1 - (alt - 84) / 324));
    const dip = Math.acos(EARTH_R / (EARTH_R + alt)), el = -dip + lerp(0.235, 0.12, p), az = Math.atan2(SUN_DIR.x, -SUN_DIR.z) * 0.8; // pulled a little towards the flight path so it stays in frame
    this.sun.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    u.uAlt.value = alt; u.uTrack.value = alt > 84 ? lerp(0, 1165, p) : lerp(DEST_KM - 4, 1165, alt / 84); u.uT.value = time; u.uGain.value = lerp(2.6, 1, smoothstep(25, 120, alt));
    u.uCov.value.set(smoothstep(110, 200, alt), smoothstep(100, 330, alt), smoothstep(40, 100, alt), 0);
    const tl = alt > 84 ? lerp(0.19, 0.035, p) : lerp(0.46, 0.035, smoothstep(2, 84, alt)), sn = Math.sin(tl), cs = Math.cos(tl); this.tilt.set(sn, cs); this.sunWorld.set(this.sun.x, this.sun.y * cs - this.sun.z * sn, this.sun.y * sn + this.sun.z * cs);
    this.atmosphere.update(r, alt, el);
  }
}
