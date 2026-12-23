/** One material for everything that was built or left behind: city, saucers, heritage, boulders. It also knows how to fall apart. */
import * as THREE from 'three';
import { HERITAGE_GLSL, MOON_GLSL, type Shared, shared, WAVE_SPEED } from './common.ts';

/** In vacuum with a sixth of the weight, but nobody wants to wait for the real thing. */
export const SHARD_G = 7.5;

const VERT = (slots: number) => /* glsl */ `${MOON_GLSL}
attribute vec4 aM; attribute vec4 aC; 
#ifdef TRAFFIC
attribute vec4 aLane; attribute vec4 aWho; uniform vec2 uTown;
#else
attribute vec4 aS; uniform vec4 uHit[${slots}]; uniform vec4 uHitO[${slots}]; uniform float uPow[${slots}];
#endif
varying vec3 vP; varying vec3 vN; varying vec2 vU; varying vec4 vC; flat varying vec4 vM; varying vec2 vS; // vS: power, time since it broke
mat3 turn(vec3 a, float t) { float c = cos(t), s = sin(t); vec3 k = a * (1.0 - c); return mat3(k.x * a.x + c, k.x * a.y + s * a.z, k.x * a.z - s * a.y, k.y * a.x - s * a.z, k.y * a.y + c, k.y * a.z + s * a.x, k.z * a.x + s * a.y, k.z * a.y - s * a.x, k.z * a.z + c); }
void main() {
  vec4 what = aM * 255.0; vec3 p = position, n = normal; vU = uv; vC = aC; vM = what; vS = vec2(1.0, -1.0);
#ifdef TRAFFIC
  // lane: kind, fixed coordinate, height, speed. who: phase, size, hue, seed
  float L = aLane.x < 0.5 ? uTown.x - uTown.y : 1500.0, q = fract(aWho.x + uT * abs(aLane.w) / L) * L; float dir = sign(aLane.w); vec3 c = aLane.x < 0.5 ? vec3(aLane.y, aLane.z, dir > 0.0 ? uTown.y + q : uTown.x - q) : vec3(dir * (q - 750.0), aLane.z, aLane.y);
  c.y += sin(uT * 0.9 + aWho.w * 40.0) * 3.0; c.x += aLane.x < 0.5 ? sin(uT * 0.4 + aWho.w * 60.0) * 9.0 : 0.0; if (uWave.x >= 0.0) { float t = uWave.x - length(c.xz - uCore.xz) / ${WAVE_SPEED.toFixed(1)}; if (t > 0.0) { vec2 o = normalize(c.xz - uCore.xz); c.xz += o * t * 170.0; c.y += t * 60.0 - t * t * 16.0; vS.x = step(fract(t * 7.0 + aWho.w * 9.0), exp(-t * 0.7)); } }
  vec3 away = c - uShip; float d = length(away); float duck = smoothstep(190.0, 40.0, d); c += away / max(d, 1.0) * duck * vec3(70.0, 46.0, 70.0) + vec3(0.0, 1.0, 0.0) * duck * 22.0; // they do look
  c.y = max(c.y, fieldAt(c.xz).r + 9.0); float bank = clamp(cos(uT * 0.4 + aWho.w * 60.0) * 0.25, -0.4, 0.4) + duck * sign(away.x) * 0.7; mat3 R = turn(vec3(0.0, 0.0, 1.0), bank); p = R * (p * aWho.y) + c; n = R * n; vM.y = what.y < 0.5 ? aWho.z : what.y; vM.w = aWho.w * 255.0; float r0 = length(c - uEye); if (r0 < 14.0) p = vec3(1e5);
#else
  int id = int(aS.w + 0.5); vec4 h = uHit[id]; vec3 o = uHitO[id].xyz; float big = uHitO[id].w, t = uT - h.x, zap = 0.0; vS.x = uPow[id];
  if (id == ${slots - 1}) { big = 40.0; o = uCore.xyz; t = uWave.x < 0.0 ? -1.0 : uWave.x - length(aS.xz - uCore.xz) / ${WAVE_SPEED.toFixed(1)}; h.yzw = vec3(normalize(aS.xz - uCore.xz), 1.0); vS.x = t < 0.0 ? uWave.z * awake(aS.z) : 1.0; }
  if (uWave.x >= 0.0) { float w = uWave.x - length(aS.xz - uCore.xz) / ${WAVE_SPEED.toFixed(1)}; vS.x *= 1.0 + 3.5 * exp(-w * w * 9.0) + step(w, 0.0) * 0.8 * uWave.w * (0.5 + 0.5 * sin(uT * 40.0 + aS.x)); }
  if (abs(what.x - 11.0) < 0.5) { float k = uv.y * 0.24; p.x += sin(uT * 5.0 - k * 4.0) * k * 1.1 + sin(uT * 8.3 - k * 7.0) * k * 0.4; p.z += cos(uT * 4.1 - k * 3.4) * k * 0.9; }
  if (t > 0.0) {
    vec3 c = aS.xyz, r = h33(c * 0.317 + 7.0), r2 = h33(c * 0.171 + 3.0); vec3 out1 = c - o; out1.y = max(out1.y, 0.0) * 0.6; out1 = normalize(out1 + (r - 0.5) * 8.0 + 1e-3); float sz = sqrt(max(big, 3.0));
    vec3 v = out1 * sz * (0.9 + 3.4 * r2.x * r2.x) * h.w + vec3(h.y, 0.0, h.z) * sz * (0.8 + 3.2 * r.y) * h.w + vec3(0.0, sz * (1.0 + 2.9 * r.x) * (0.6 + 0.4 * h.w), 0.0);
    float gy = fieldAt(c.xz).r + 0.8, T = (v.y + sqrt(v.y * v.y + 2.0 * ${SHARD_G.toFixed(1)} * max(c.y - gy, 0.0))) / ${SHARD_G.toFixed(1)}, tt = min(t, T), slide = 1.0 - exp(-max(t - T, 0.0) * 2.4);
    vec3 pos = c + v * tt - vec3(0.0, 0.5 * ${SHARD_G.toFixed(1)} * tt * tt, 0.0); pos.xz += v.xz * 0.22 * slide; float g2 = fieldAt(pos.xz).r + 0.5; pos.y = max(pos.y, g2); mat3 R = turn(normalize(r - 0.5 + 1e-3), (r2.y - 0.5) * 3.4 * (tt + slide * 0.3) * (1.0 + 6.0 / sz));
    p = pos + R * (p - c) * (1.0 - 0.10 * smoothstep(0.0, 0.3, t)); p.y = max(p.y, g2 - 0.4); n = R * n; vS = vec2(vS.x * (1.0 + 1.6 * exp(-t * 5.0)) * exp(-t * (0.16 + r.z * r.z * 1.3)) * step(r2.z * 0.55 * min(1.0, t), fract(sin(floor(uT * 22.0) + c.x) * 4375.5) + 0.35), t);
  }
#endif
  vP = p; vN = n;
#ifdef SHADOW
  vec3 d = p - uEye; float E = uTown.x; vec3 Ld = uShip, U = normalize(vec3(-Ld.x * Ld.y, 1.0 - Ld.y * Ld.y, -Ld.z * Ld.y)), Rr = cross(U, Ld); vS.y = dot(d, Ld); gl_Position = vec4(dot(d, Rr) / E, dot(d, U) / E, -vS.y / (E * 4.0), 1.0); if (abs(aS.w - uTown.y) > 0.5 || what.x > 9.5 && what.x < 10.5) gl_Position = vec4(9.0, 9.0, 9.0, 1.0);
#else
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
#endif
}`;

const FRAG = /* glsl */ `${MOON_GLSL}${HERITAGE_GLSL}
uniform sampler2D uSigns; varying vec3 vP; varying vec3 vN; varying vec2 vU; varying vec4 vC; flat varying vec4 vM; varying vec2 vS;
/** Thin film: colour walks with the angle, the way a beetle does it. */
vec3 film(float c, float th) { return 0.5 + 0.5 * cos(6.2831853 * (th * (0.55 + 0.45 * c) + vec3(0.02, 0.34, 0.62))); }
/** What a polished shell sees around it: town glow along the horizon, a blue planet, nothing above. */
vec3 around(vec3 r, vec3 p) { float up = 0.22 + 0.78 * awake(p.z); vec3 g = cityGlow(p.xz + normalize(r.xz + 1e-3) * 130.0, 3.0) * 1.1 + vec3(0.010, 0.020, 0.026) * up; float h = r.y; vec3 c = g * exp(-abs(h + 0.03) * 3.0) + vec3(0.003, 0.005, 0.011) * (1.0 + h); float e = dot(r, uEarth); return c + EARTHSHINE * up * (1.6 * smoothstep(0.955, 0.985, e) + 0.10 * smoothstep(0.55, 1.0, e)); }
void main() {
  float code = floor(vM.x + 0.5), hue = floor(vM.y + 0.5), par = vM.z / 255.0, seed = vM.w / 255.0, pw = vS.x; vec3 p = vP, V = uEye - p; float dist = length(V); V /= dist; vec3 N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
  vec3 col, em = vec3(0.0); float foot = 1.0; float px = max(fwidth(vU.x), fwidth(vU.y)), nv = clamp(dot(N, V), 0.0, 1.0);
  float dark = darkSide(p.z), st = sunTan(p.z); vec3 L = normalize(vec3(uAz.x, st, uAz.y)); vec2 F = fieldAt(p.xz); float sun = smoothstep(0.0, 0.05, st) * smoothstep(-1.0, 1.4, p.y - F.g);
  vec3 glow = cityGlow(p.xz, 1.0), sky = EARTHSHINE * 0.085 * (max(dot(N, uEarth), 0.0) + 0.25) * mix(0.4, 0.3 + 0.7 * awake(p.z), dark);
  vec3 under = glow * exp(-max(p.y - F.r, 0.0) / 46.0) * (0.62 - 0.38 * N.y) + cityGlow(p.xz, 4.0) * (0.35 - 0.15 * N.y);
  if (code < 1.5 || code == 3.0 || code == 5.0 || code == 9.0) {
    // CARAPACE
    vec4 k = texture2D(uCells, vU / 34.0 + seed), k2 = texture2D(uCells, vU.yx / 9.0 + seed * 3.0); float line = smoothstep(0.045 + px * 0.02, 0.02, k.r), th = 0.66 + 0.42 * seed + 0.10 * k2.b + 0.14 * k.g + vU.y * 0.0016; vec3 fc = film(nv, th * 1.6), R = reflect(-V, N);
    float fr = 0.10 + 0.90 * pow(1.0 - nv, 4.0); vec3 base = vec3(0.046, 0.040, 0.072) * (0.6 + 0.9 * k.b) * (1.0 - 0.55 * line);
    col = base * (under * 2.6 + sky * 3.0) * 2.2 + around(R, p) * fc * fr * 4.0 * (0.55 + 0.45 * k2.b) + fc * (under * 0.24 + sky * 0.8) * (0.30 + 0.70 * pow(1.0 - nv, 1.5));
    col += SUN * sun * max(dot(N, L), 0.0) * (0.030 + fc * 0.05) + SUN * sun * pow(max(dot(R, L), 0.0), 40.0) * 0.5 * fc;
    float seam = smoothstep(0.022 + px * 0.012, 0.006, abs(k.r - 0.016)) * step(0.60, k.g); em += pal(hue) * seam * (0.5 + 0.5 * sin(uT * 1.7 + k.g * 30.0 + vU.y * 0.12)) * 0.9;
    if (code == 1.0) { // rooms, all of them vacant, all of them lit
      vec2 cell = vec2(1.9, 2.5) * (0.65 + par * 0.95), w = vU / cell; w.x += 0.5 * mod(floor(w.y), 2.0); vec2 i = floor(w), q = fract(w) - 0.5; float h = h21(i + seed * 91.0), fine = smoothstep(0.55, 0.16, px / cell.x), m = 1.0 - smoothstep(0.34, 0.34 + px / cell.x + 0.05, length(q * vec2(1.0, 1.12)));
      float on = step(0.30, h), bri = (0.45 + 1.5 * h * h) * (0.88 + 0.12 * sin(uT * (0.6 + 4.0 * h) + h * 40.0)); vec3 wc = mix(pal(hue), h > 0.80 ? pal(3.0) : pal(4.0), step(0.62, h) * 0.75); vec3 lit = wc * bri * mix(on * 0.40, on * m, fine) * (0.65 + 0.55 * (0.5 - q.y));
      em += lit * 2.1; col *= 1.0 - 0.7 * m * fine; foot = smoothstep(0.0, 13.0, p.y - F.r); em *= foot; }
    if (code < 0.5) foot = smoothstep(-3.0, 8.0, p.y - F.r); col *= 0.30 + 0.70 * foot;
    if (code == 3.0) { float in1 = pow(nv, 1.5); em += pal(hue) * (0.10 + 0.50 * in1 * (0.5 + 0.8 * k.b)) * (0.8 + 0.2 * sin(uT * 1.3 + seed * 20.0)); col += around(R, p) * fr * 1.6; }
    else if (code == 5.0) { // rings of light that go round and round because that is what they are for
      float u = vU.x, n = 18.0 + floor(par * 60.0), sp = (seed - 0.5) * 1.1, a = fract(u * n - uT * sp * n * 0.12), slot = floor(u * n - uT * sp * n * 0.12), hh = h11(mod(slot, n) + seed * 77.0), seg = smoothstep(0.06, 0.13, a) * smoothstep(0.94, 0.87, a), chase = pow(0.5 + 0.5 * sin(u * 6.2831853 * 3.0 - uT * 5.0 * sign(sp)), 6.0), v = smoothstep(0.02, 0.18, vU.y) * smoothstep(0.98, 0.82, vU.y);
      em += mix(pal(hue), pal(4.0), chase * 0.75) * seg * v * (0.55 + 5.5 * chase + 0.6 * hh); }
    else if (code == 9.0) { em *= 0.0; vec2 q = abs(fract(vU / vec2(7.0, 11.0)) - 0.5); em += pal(hue) * smoothstep(0.035 + px * 0.1, 0.012, min(q.x * 1.0, q.y)) * 0.5; }
  } else if (code == 2.0) { // light that travels
    float run = par > 0.01 ? pow(0.5 + 0.5 * sin(vU.x * 0.35 * par * 4.0 - uT * 4.0 + seed * 6.28), 4.0) : 0.4; em = pal(hue) * (1.3 + 4.2 * run) * (0.6 + 0.4 * nv); col = vec3(0.004);
  } else if (code == 4.0) { // signage
    float d = texture2D(uSigns, vU).r, blur = texture2D(uSigns, vU, 3.0).r, fl = seed > 0.7 ? step(0.12, fract(sin(floor(uT * 13.0) + seed * 77.0) * 431.3)) : 1.0; em = (mix(pal(hue), vec3(1.0), 0.35) * smoothstep(0.35, 0.65, d) * 4.6 + pal(hue) * (blur * 0.85 + 0.05)) * fl; col = vec3(0.004);
  } else if (code == 14.0) { // the thing in the middle
    vec3 q = N * 2.2 + seed * 9.0; vec2 w = vec2(uT * 0.21, -uT * 0.33); float a1 = texture2D(uCells, q.xy * 0.21 + w).a, a2 = texture2D(uCells, q.zy * 0.33 - w.yx).r, boil = texture2D(uCells, q.xz * 0.12 + w * 0.6).b, vein = exp(-min(a1, a2) * 16.0), beat = 0.72 + 0.28 * sin(uT * 5.2) * sin(uT * 1.7 + 1.0);
    em = (pal(hue) * (2.2 + 3.0 * boil) + mix(pal(hue), vec3(1.0), 0.75) * (vein * 13.0 + 2.0 * pow(nv, 3.0))) * mix(0.55, beat, par); col = vec3(0.01);
  } else if (code == 12.0) { // proportioned one by four by nine, and not talking
    vec3 R = reflect(-V, N); float fr = 0.02 + 0.98 * pow(1.0 - nv, 5.0); col = vec3(0.0018) + around(R, p) * fr * 0.5 + SUN * max(dot(N, L), 0.0) * sun * 0.0022 + SUN * vec3(0.12) * smoothstep(0.04, -0.12, R.y) * fr * 0.6 * step(p.z, uTermZ + 4000.0);
  } else {
    // OURS: plain lit things under a plain hard sun
    vec3 alb = vC.rgb * vC.rgb; float gl = vC.a, metal = 0.0;
    if (code == 10.0) { vec3 an = abs(N); vec2 q = an.y > max(an.x, an.z) ? p.xz : an.x > an.z ? p.zy : p.xy; vec4 t = texture2D(uTile, q / 34.0), t2 = texture2D(uTile, q / 7.5 + 0.3); vec3 T = an.y > max(an.x, an.z) ? vec3(1, 0, 0) : an.x > an.z ? vec3(0, 0, 1) : vec3(1, 0, 0), B = an.y > max(an.x, an.z) ? vec3(0, 0, 1) : vec3(0, 1, 0); N = normalize(N - T * (t.r * 0.8 + t2.r * 0.7) - B * (t.g * 0.8 + t2.g * 0.7)); alb = vec3(0.125, 0.121, 0.114) * (0.8 + 0.5 * vC.r) * (1.0 + t.a * 0.5 + t2.a * 0.4); alb *= mix(1.0, 1.55, smoothstep(0.55, 0.95, N.y)); gl = 0.0; }
    if (code == 8.0) { alb = texture2D(uSigns, vU).rgb; alb *= alb; gl = 0.2; }
    if (code == 11.0) { alb = pal(hue) * 0.3; em = pal(hue) * (0.5 + 0.5 * sin(vU.y * 2.4 - uT * 9.0)) * 0.9; }
    if (code == 7.0) { metal = 1.0; vec4 c = texture2D(uCells, vU / 1.7 + seed), c2 = texture2D(uCells, vU.yx / 0.6 + seed); N = normalize(N + (vec3(c.b, c2.b, c.g) - 0.5) * 1.15); } // crinkled foil
    if (code == 13.0) { vec2 q = fract(vU * 2.0) - 0.5; float m = smoothstep(0.42, 0.38, length(q)); alb = mix(vec3(0.55), vec3(0.10, 0.13, 0.17), m); metal = m; gl = 0.95; N = normalize(N + vec3(q.x, 0.0, q.y) * m * 1.3); }
    vec3 R = reflect(-V, N); float nl = max(dot(N, L), 0.0), vis = sun; if (dark < 0.99 && vis * nl > 0.0) vis *= shipShadow(p, L) * (code == 10.0 ? 1.0 : heritageShadow(p, 0.22));
    float g = acos(clamp(dot(L, V), -1.0, 1.0)), pw2 = mix(12.0, 420.0, gl * gl); if (code == 10.0) nl = nl / (nl + max(nv, 0.05)) * 0.55 + nl * 0.75;
    vec3 ground = SUN * 0.115 * sunTan(p.z) * smoothstep(0.0, 0.1, st) * (0.5 - 0.5 * N.y) * (1.0 - dark); // light off the regolith
    vec3 F0 = mix(vec3(0.04 * gl), alb, metal), mirror = mix(SUN * 0.115 * max(st, 0.0) * 1.5 * (1.0 - dark) * mix(smoothstep(0.05, -0.1, R.y), 0.18 + 0.82 * smoothstep(0.75, -0.25, R.y), metal), around(R, p), dark) + EARTHSHINE * smoothstep(0.95, 0.99, dot(R, uEarth)) * 1.4;
    float lobe = pow(max(dot(R, L), 0.0), pw2) * (pw2 + 2.0) * 0.045; vec3 fr = F0 + (1.0 - F0) * pow(1.0 - nv, 5.0) * gl * 0.7;
    col = alb * (1.0 - metal) * (SUN * nl * vis * (0.62 + 0.5 * exp(-g * 1.3)) * 0.72 + ground + sky + under * 1.8) + fr * (SUN * lobe * vis * 0.55 + mirror);
  }
  if (vS.y > 0.0) { vec4 cr = texture2D(uCells, vU / 15.0 + 0.4); float hot = exp(-min(cr.r, cr.a * 1.7) * 36.0) * 1.4 + 0.10 * smoothstep(0.6, 0.95, cr.b); em += mix(vec3(1.0, 0.33, 0.07), vec3(1.0, 0.42, 0.55), dark * 0.6) * hot * 4.0 * exp(-vS.y * 1.05) / max(pw, 0.25); }
  col += (code < 6.0 ? 0.05 : 0.5) * lamps(p, N) + (code < 6.0 ? lamps(p, reflect(-V, N)) * 0.06 : vec3(0.0));
  gl_FragColor = vec4(col + em * pw, 1.0);
}`;

export interface SurfaceSet { solid: THREE.ShaderMaterial; traffic: THREE.ShaderMaterial; shadow: THREE.ShaderMaterial }
export function surfaceMaterials(S: Shared, signs: THREE.Texture, town: THREE.Vector2): SurfaceSet {
  const u = shared(S), base = { fragmentShader: FRAG, side: THREE.DoubleSide, toneMapped: false } as const;
  const eye = new THREE.Vector3(), sun = new THREE.Vector3(), box = new THREE.Vector2();
  return {
    solid: new THREE.ShaderMaterial({ ...base, uniforms: { ...u, uSigns: { value: signs } }, vertexShader: VERT(S.slots) }),
    traffic: new THREE.ShaderMaterial({ ...base, uniforms: { ...u, uSigns: { value: signs }, uTown: { value: town } }, vertexShader: VERT(S.slots), defines: { TRAFFIC: 1 } }),
    // depth towards the sun, one site at a time: uEye = site centre, uShip = sun direction, uTown = (half extent, slot)
    shadow: new THREE.ShaderMaterial({ uniforms: { ...u, uEye: { value: eye }, uShip: { value: sun }, uTown: { value: box }, uHit: { value: Array.from({ length: S.slots }, () => new THREE.Vector4(1e9, 0, 0, 0)) }, uWave: { value: new THREE.Vector4(-1, 0, 1, 0) } }, vertexShader: VERT(S.slots).replace('attribute vec4 aS;', 'attribute vec4 aS; uniform vec2 uTown;'), defines: { SHADOW: 1 }, side: THREE.DoubleSide, toneMapped: false,
      fragmentShader: 'varying vec3 vP; varying vec3 vN; varying vec2 vU; varying vec4 vC; flat varying vec4 vM; varying vec2 vS; void main() { gl_FragColor = vec4(vS.y); }' }),
  };
}
