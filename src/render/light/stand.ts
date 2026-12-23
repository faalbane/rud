/**
 * A grey town in plain daylight colours to stand in while the real one is being built, and to judge light by: known colours, known roughness, no tricks.
 *   dev/place.html?p=1&only=cars   --eval "(await import('/src/render/light/stand.ts')).stand(E, layout)"
 */
import * as THREE from 'three';
import type { Engine } from '../engine.ts';
import type { PlaceLayout } from '../../types.ts';
import { rudMaterial } from './material.ts';

const VERTEX = /* glsl */ `varying vec3 vW, vN, vL, vC; varying vec3 vS;
void main() { mat4 m = modelMatrix;
#ifdef USE_INSTANCING
  m = m * instanceMatrix;
#endif
  vC = vec3(1.0);
#ifdef USE_INSTANCING_COLOR
  vC = instanceColor;
#endif
  vS = vec3(length(m[0].xyz), length(m[1].xyz), length(m[2].xyz)); vL = position * vS; vec4 w = m * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(m) * (normal / (vS * vS))); gl_Position = projectionMatrix * viewMatrix * w; }`;
const HASH = 'float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }\nfloat vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }\n';
const WALL = `varying vec3 vW, vN, vL, vC; varying vec3 vS;${HASH}
void main() { vec3 n = normalize(vN); Surf s = rudSurf(vC * (0.92 + 0.08 * vn(vW.xz * 0.6 + vW.y)), n);
  if (abs(n.y) < 0.5) { vec2 u = vec2(abs(n.x) > 0.5 ? vL.z : vL.x, vW.y) / vec2(3.2, 3.6), f = fract(u), w = smoothstep(vec2(0.12, 0.22), vec2(0.13, 0.23), f) * smoothstep(vec2(0.88, 0.86), vec2(0.87, 0.85), f), a = fwidth(u);
    float k = mix(w.x * w.y, 0.48, clamp(max(a.x, a.y) * 1.6 - 0.4, 0.0, 1.0)) * step(1.0, vW.y) * step(vW.y, vS.y - 1.0), id = h21(floor(u)); s.albedo = mix(s.albedo, vec3(0.03, 0.034, 0.04), k); s.rough = mix(0.85, 0.07, k); s.emit = vec3(1.0, 0.72, 0.38) * step(0.6, id) * k * uAir.z * 0.9; }
  else { s.albedo *= 0.55; s.rough = 0.95; }
  gl_FragColor = vec4(rudShade(s, vW), 1.0); }`;
const GROUND = `varying vec3 vW, vN, vL, vC; varying vec3 vS; uniform vec4 uGrid;${HASH}
void main() { vec2 q = mod(vW.xz - uGrid.xy, uGrid.z), d = min(q, uGrid.z - q); float road = 1.0 - smoothstep(-0.02, 0.02, min(d.x, d.y) - uGrid.w), walk = 1.0 - smoothstep(-0.02, 0.02, min(d.x, d.y) - uGrid.w - 3.5), n1 = vn(vW.xz * 0.35), n2 = vn(vW.xz * 6.0);
  vec2 inTown = step(abs(vW.xz - vec2(0.0, 0.0)), vec2(480.0, 384.0)); float t = inTown.x * inTown.y; vec3 grass = vec3(0.075, 0.105, 0.035) * (0.7 + 0.6 * n1), lot = vec3(0.32, 0.30, 0.27) * (0.85 + 0.2 * n1), side = vec3(0.42, 0.40, 0.37) * (0.92 + 0.12 * n2), tar = vec3(0.075, 0.076, 0.08) * (0.8 + 0.35 * n1 + 0.15 * n2);
  float line = max((1.0 - smoothstep(0.06, 0.08, min(abs(d.x), abs(d.y)))) * step(0.5, fract((d.x < d.y ? vW.z : vW.x) / 9.0)), 0.0) * step(uGrid.w, max(d.x, d.y));
  Surf s = rudSurf(mix(grass, mix(mix(lot, side, walk), mix(tar, vec3(0.72), line * 0.85), road), t), vec3(0.0, 1.0, 0.0)); s.rough = mix(0.95, 0.82, road); float puddle = smoothstep(0.45, 0.62, vn(vW.xz * 0.13) * 0.7 + n1 * 0.3) * uAir.w * t; s.albedo *= 1.0 - 0.45 * uAir.w * t; s.rough = mix(mix(s.rough, 0.45, uAir.w * t), 0.04, puddle);
  gl_FragColor = vec4(rudShade(s, vW), 1.0 - puddle); }`;
const PAINT = 'varying vec3 vW, vN, vL, vC; varying vec3 vS;\nvoid main() { vec3 n = normalize(vN); Surf s = rudSurf(vC, n); s.rough = 0.45; s.coat = 1.0; if (vL.y > 0.1 && abs(n.y) < 0.6) { s.albedo = vec3(0.02); s.rough = 0.06; s.coat = 0.0; } gl_FragColor = vec4(rudShade(s, vW), 1.0); }';
const LEAF = `varying vec3 vW, vN, vL, vC; varying vec3 vS;${HASH}\nvoid main() { vec3 n = normalize(vN + (vec3(vn(vW.xy * 3.0), vn(vW.yz * 3.0), vn(vW.zx * 3.0)) - 0.5) * 1.4); Surf s = rudSurf(vC * (0.6 + 0.8 * vn(vW.xz * 2.0 + vW.y * 2.0)), n); s.rough = 0.75; s.ao = 0.55 + 0.45 * n.y; gl_FragColor = vec4(rudShade(s, vW), 1.0); }`;

export function stand(E: Engine, l: PlaceLayout, o: { cars?: boolean } = {}): string {
  const G = new THREE.Group(), box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), t = new THREE.Object3D(), c = new THREE.Color(); G.name = 'stand-in';
  const many = (g: THREE.BufferGeometry, name: string, fragment: string, n: number, set: (i: number) => void, uniforms = {}) => { const m = new THREE.InstancedMesh(g, rudMaterial({ name, vertex: VERTEX, fragment, uniforms }), Math.max(1, n)); m.count = n; m.castShadow = true; for (let i = 0; i < n; i++) { t.position.set(0, 0, 0); t.rotation.set(0, 0, 0); t.scale.set(1, 1, 1); set(i); t.updateMatrix(); m.setMatrixAt(i, t.matrix); m.setColorAt(i, c); } G.add(m); return m; };
  const S = l.structures, hue = [[0.62, 0.55, 0.45], [0.45, 0.42, 0.38], [0.72, 0.68, 0.6], [0.5, 0.3, 0.22], [0.36, 0.38, 0.41], [0.66, 0.6, 0.55]], g = l.grid;
  many(box, 'stand walls', WALL, S.length, (i) => { const s = S[i], h = hue[i % hue.length]; t.position.set(s.x, s.y, s.z); t.rotation.y = s.yaw; t.scale.set(s.nx * s.sx, s.ny * s.sy, s.nz * s.sz); c.setRGB(h[0], h[1], h[2]); });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), rudMaterial({ name: 'stand ground', vertex: VERTEX, fragment: GROUND, uniforms: { uGrid: { value: new THREE.Vector4(g?.x0 ?? -480, g?.z0 ?? -384, g?.pitch ?? 96, (g?.road ?? 20) / 2) } } })); G.add(ground);
  if (o.cars !== false) {
    const V = l.vehicles.filter((v) => v.y < 1), paint = [[0.75, 0.75, 0.74], [0.02, 0.02, 0.022], [0.5, 0.02, 0.015], [0.03, 0.08, 0.3], [0.35, 0.36, 0.38], [0.6, 0.4, 0.05]];
    for (const top of [0, 1]) many(box, 'stand cars', PAINT, V.length, (i) => { const v = V[i], p = paint[i % paint.length]; t.position.set(v.x, top ? 0.85 : 0.28, v.z); t.rotation.y = v.yaw; t.scale.set(top ? 1.55 : 1.85, top ? 0.6 : 0.6, top ? 2.3 : 4.5); c.setRGB(p[0], p[1], p[2]); });
  }
  const T = l.props.filter((p) => /tree|palm/.test(p.type)).slice(0, 700), ball = new THREE.IcosahedronGeometry(1, 2);
  many(ball, 'stand leaves', LEAF, T.length, (i) => { const p = T[i]; t.position.set(p.x, 5.2, p.z); t.scale.set(2.6, 2.4, 2.6); c.setRGB(0.09, 0.15, 0.035); }); many(box, 'stand cars', PAINT, T.length, (i) => { const p = T[i]; t.position.set(p.x, 0, p.z); t.scale.set(0.3, 4, 0.3); c.setRGB(0.12, 0.08, 0.05); });
  E.add({ object: G, update() {} }); return `stand-in: ${S.length} houses, ${T.length} trees`;
}
