/** What the air, or the lack of it, does around the ship: exhaust, glowing shock layer, vapour cone. One program marches a dozen steps through whichever of the three a mesh stands for. */
import * as THREE from 'three';
import { AIR_GLSL, LIGHT } from '../light/index.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending, LAYER_FX } from '../passes.ts';

const VERTEX = /* glsl */ `uniform vec3 uBox; varying vec3 vP, vV; void main() { vP = vec3(position.xy * uBox.x, mix(uBox.y, uBox.z, position.z)); vec4 v = modelViewMatrix * vec4(vP, 1.0); vV = v.xyz; gl_Position = projectionMatrix * v; }`;
const FRAGMENT = /* glsl */ `${AIR_GLSL} ${DEPTH_GLSL} uniform vec3 uBox, uEye, uSH[9]; uniform mat4 uAt; uniform vec4 uLook; uniform float uKind, uT; varying vec3 vP, vV;
float sq(float x) { return x * x; } // never pow(x, 2.0): for x < 0 that is not a number on a Mac, and one such pixel turns the whole picture black
float h1(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h1(i), h1(i + vec3(1, 0, 0)), f.x), mix(h1(i + vec3(0, 1, 0)), h1(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h1(i + vec3(0, 0, 1)), h1(i + vec3(1, 0, 1)), f.x), mix(h1(i + vec3(0, 1, 1)), h1(i + 1.0), f.x), f.y), f.z); }
// uLook = strength, air pressure 0..1, second colour, seed
vec4 plume(vec3 p, float r) { float d = p.z - 12.0; if (d < 0.0) return vec4(0.0);
  float air = uLook.y, L = 2.7 * uLook.x + 0.5, ph = 6.2832 * d / L, fall = exp(-d / 6.5), rc = 1.15 - 0.24 * (0.5 - 0.5 * cos(ph)) * fall + 0.022 * d, n = noise(vec3(p.xy * 1.5, d * 0.8 - uT * 34.0)), m = noise(vec3(p.xy * 0.7, d * 0.35 - uT * 21.0 + 9.0));
  float core = exp(-sq(r / (rc * 0.62))) * fall, disc = pow(max(0.0, 0.5 + 0.5 * cos(ph)), 5.0) * exp(-sq(r / (rc * 0.50))) * exp(-d / 5.2) * smoothstep(0.6, 1.8, d), skin = exp(-sq((r - rc * (0.80 + 0.40 * (m - 0.5))) / (0.22 + 0.035 * d))) * exp(-d / 6.5) * (0.25 + 1.5 * n * n + 0.4 * m);
  vec3 a = vec3(1.0, 0.60, 0.30) * core * 1.9 + vec3(0.80, 0.88, 1.0) * disc * 7.0 + mix(vec3(1.0, 0.44, 0.09), vec3(1.0, 0.36, 0.06), smoothstep(2.0, 12.0, d)) * skin * 2.7; // in air: a narrow flame with a bright disc at every shock
  float rv = 1.1 + 2.2 * sqrt(d) + 0.10 * d, q = r / rv, k = exp(-d * 1.1), v = exp(-q * q * 2.6) / (1.0 + d * d * 0.06), rim = exp(-sq((q - 0.92) / 0.12)) * exp(-d / 12.0); vec3 b = mix(vec3(0.42, 0.56, 1.0), vec3(2.2, 1.54, 0.99), k) * (v * 0.13 * (0.7 + 0.6 * n) + 0.030 * rim) * (1.0 - smoothstep(uBox.x * 0.6, uBox.x * 0.97, r)); // in space: nothing holds it together, it opens like a flower and is gone
  float hot = exp(-sq(r / (1.7 + 0.075 * d))) * exp(-d / 9.0) * (0.22 + 2.2 * n * m); b += mix(vec3(1.0, 0.46, 0.16), vec3(1.0, 0.84, 0.62), exp(-d * 0.30)) * hot * 0.62; // but what comes out of the bells is still a fire, in strands that show how fast it leaves
  float an = atan(p.x, p.y) + 0.5236, se = an - floor(an / 1.0472) * 1.0472 - 0.5236; vec2 o = r * vec2(sin(se), cos(se)) - vec2(0.0, 0.90); float w = 0.27 + 0.075 * d, jet = exp(-min(r * r, dot(o, o)) / (w * w)) * exp(-d / 6.0) * (0.45 + 1.1 * n) * (0.8 + 0.7 * pow(0.5 + 0.5 * cos(d * 2.6), 4.0)); // seven bells, seven jets: one in the middle, six round it
  b += mix(vec3(1.0, 0.90, 0.72) * 2.4, vec3(1.0, 0.40, 0.11), smoothstep(0.0, 4.0, d)) * jet * 1.7;
  return vec4(mix(b, a, air), (core * 0.8 + skin * 1.5) * air) * uLook.x; } // full of soot: what lies behind it does not shine through
vec4 sheath(vec3 p, float r) { float d = p.z + 13.1; vec2 o = p.xy / max(r, 1e-3); if (d < 0.0) return vec4(0.0);
  float rs = min(sqrt(d * 1.05), 1.75 + 0.040 * d), w = 0.15 + 0.022 * d, n = noise(vec3(o * 2.6, d * 0.16 - uT * 11.0 + uLook.w)), m = noise(vec3(o * 8.0, d * 0.30 - uT * 25.0));
  float l = exp(-sq((r - rs * (0.92 + 0.22 * n)) / w)) * (0.10 + 2.4 * n * n * m) * exp(-d / 9.0) * (1.0 - smoothstep(14.0, 29.0, d)), front = exp(-sq((r - rs) / (w * 0.8))) * exp(-d * 0.62); // tongues that tear off, not a tube of light
  return vec4(mix(vec3(1.0, 0.34, 0.10), vec3(1.0, 0.32, 0.30), smoothstep(4.0, 18.0, d)) * l * 4.2 + vec3(1.0, 0.62, 0.34) * front * 7.0, l * 0.35) * uLook.x; }
vec4 cone(vec3 p, float r) { float d = p.z + 7.2; if (d < 0.0) return vec4(0.0);
  vec2 o = p.xy / max(r, 1e-3); float n = noise(vec3(o * 2.4, d * 0.7 - uT * 5.0)), m = noise(vec3(p * 1.7 - vec3(0.0, 0.0, uT * 17.0))), rs = 1.35 + d * (0.86 + 0.06 * n), w = 0.12 + 0.13 * d, s = exp(-sq((r - rs + w) / w)) * smoothstep(0.1, 1.0, d) * (1.0 - smoothstep(3.0, 7.2, d + 2.6 * n));
  return vec4(vec3(0.0), s * (0.30 + m) * 0.8) * uLook.x; }
void main() {
  vec3 dir = normalize(vP - uEye); float A = dot(dir.xy, dir.xy), B = dot(uEye.xy, dir.xy), C = dot(uEye.xy, uEye.xy) - uBox.x * uBox.x, D = B * B - A * C, t1 = length(vP - uEye), t0 = D > 0.0 && A > 1e-6 ? max(0.0, (-B - sqrt(D)) / A) : 0.0; // the back wall is what is drawn; the front one follows from the shape
  if (abs(dir.z) > 1e-5) t0 = max(t0, min((uBox.y - uEye.z) / dir.z, (uBox.z - uEye.z) / dir.z)); t1 = min(t1, rudSceneZ() / max(-vV.z, 1e-3) * length(vV)); if (t1 <= t0) discard;
  float step_ = (t1 - t0) / float(STEPS), t = t0 + step_ * (0.25 + 0.5 * h1(vec3(gl_FragCoord.xy, 3.0))); vec3 glow = vec3(0.0); float through = 1.0;
  for (int i = 0; i < STEPS; i++) { vec3 p = uEye + dir * t; float r = length(p.xy), near = smoothstep(5.0, 28.0, t); vec4 e = (uKind < 0.5 ? plume(p, r) : uKind < 1.5 ? sheath(p, r) : cone(p, r)) * near; float k = exp(-e.a * step_); glow += through * e.rgb * step_; through *= k; t += step_; }
  float a = 1.0 - through; if (uKind > 1.5) { vec3 w = (uAt * vec4(vP, 1.0)).xyz; float up = 0.75 + 0.25 * normalize(w - cameraPosition).y; vec3 l = (uSunColor * 0.26 + uSH[0] * 0.30 * up) * 1.1; glow = mix(l, vec3(dot(l, vec3(0.30, 0.50, 0.20))) * vec3(0.98, 1.0, 1.03), 0.75) * a; } // water, not dust: white in any light
  else glow = glow / (1.0 + max(max(glow.r, glow.g), glow.b) * 0.045); // bright, never a white hole in the picture
  gl_FragColor = vec4(glow, a); }`;

export interface Volume { mesh: THREE.Mesh; /** Radius, from, to. */ box: THREE.Vector3; look: THREE.Vector4; time: { value: number }; eye: THREE.Vector3 }
const shape = (): THREE.BufferGeometry => { const g = new THREE.CylinderGeometry(1, 1, 1, 20, 1); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.5); return g; };
let tube: THREE.BufferGeometry | null = null;
/** kind 0 = exhaust, 1 = glowing shock layer, 2 = vapour. box = radius, from, to along the ship. */
export function volume(kind: 0 | 1 | 2, box: readonly [number, number, number], low: boolean): Volume {
  const size = new THREE.Vector3(...box), look = new THREE.Vector4(0, 1, 0, 0), time = { value: 0 }, eye = new THREE.Vector3(), m = new THREE.ShaderMaterial({ name: 'ship air', vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { STEPS: low ? 9 : 22 }, side: THREE.BackSide, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { ...LIGHT, ...DEPTH_UNIFORMS, uBox: { value: size }, uEye: { value: eye }, uAt: { value: null }, uLook: { value: look }, uKind: { value: kind }, uT: time } }); fxBlending(m);
  const mesh = new THREE.Mesh((tube ??= shape()), m); m.uniforms.uAt.value = mesh.matrixWorld; mesh.layers.set(LAYER_FX); mesh.frustumCulled = false; mesh.renderOrder = 20 + kind; mesh.visible = false; return { mesh, box: size, look, time, eye };
}
