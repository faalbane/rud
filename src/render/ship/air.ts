/** What the air, or the lack of it, does around the ship: exhaust, glowing shock layer, vapour cone. One program marches a dozen steps through whichever of the three a mesh stands for. */
import * as THREE from 'three';
import { AIR_GLSL, LIGHT } from '../light/index.ts';
import { DEPTH_GLSL, DEPTH_UNIFORMS, fxBlending, LAYER_FX } from '../passes.ts';

const VERTEX = /* glsl */ `uniform vec3 uBox; varying vec3 vP, vV; void main() { vP = vec3(position.xy * uBox.x, mix(uBox.y, uBox.z, position.z)); vec4 v = modelViewMatrix * vec4(vP, 1.0); vV = v.xyz; gl_Position = projectionMatrix * v; }`;
const FRAGMENT = /* glsl */ `${AIR_GLSL} ${DEPTH_GLSL} uniform vec3 uBox, uEye; uniform mat4 uAt; uniform vec4 uLook; uniform float uKind, uT; varying vec3 vP, vV;
float h1(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h1(i), h1(i + vec3(1, 0, 0)), f.x), mix(h1(i + vec3(0, 1, 0)), h1(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h1(i + vec3(0, 0, 1)), h1(i + vec3(1, 0, 1)), f.x), mix(h1(i + vec3(0, 1, 1)), h1(i + 1.0), f.x), f.y), f.z); }
// uLook = strength, air pressure 0..1, second colour, seed
vec4 plume(vec3 p, float r) { float d = p.z - 12.0; if (d < 0.0) return vec4(0.0);
  float air = uLook.y, L = 2.7 * uLook.x + 0.5, ph = 6.2832 * d / L, fall = exp(-d / 7.5), rc = 1.15 - 0.20 * (0.5 - 0.5 * cos(ph)) * fall + 0.035 * d, n = noise(vec3(p.xy * 1.5, d * 0.8 - uT * 34.0)), m = noise(vec3(p.xy * 0.7, d * 0.35 - uT * 21.0 + 9.0));
  float core = exp(-pow(r / (rc * 0.62), 2.0)) * fall, disc = pow(0.5 + 0.5 * cos(ph), 7.0) * exp(-pow(r / (rc * 0.42), 2.0)) * fall * smoothstep(0.6, 1.8, d), skin = exp(-pow((r - rc * (0.86 + 0.35 * (m - 0.5))) / (0.20 + 0.055 * d), 2.0)) * exp(-d / 9.5) * (0.35 + 1.1 * n);
  vec3 a = vec3(1.0, 0.74, 0.50) * core * 2.2 + vec3(0.85, 0.90, 1.0) * disc * 9.0 + mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.24, 0.05), smoothstep(2.0, 14.0, d)) * skin * 2.1;
  float rv = 1.1 + 2.6 * sqrt(d) + 0.10 * d, q = r / rv, v = exp(-q * q * 2.2) * 1.6 / (1.0 + d * d * 0.045) + 0.10 * exp(-pow((q - 0.95) / 0.10, 2.0)) * exp(-d / 14.0); vec3 b = mix(vec3(0.62, 0.74, 1.0), vec3(1.0, 0.72, 0.52), exp(-d * 0.5)) * v * (0.75 + 0.5 * n);
  return vec4(mix(b * 0.55, a, air), (core * 0.5 + skin * 0.35) * air) * uLook.x; }
vec4 sheath(vec3 p, float r) { float d = p.z + 13.1; if (d < 0.0) return vec4(0.0);
  float rs = min(sqrt(d * 1.15), 1.95 + 0.055 * d), w = 0.10 + 0.030 * d, a = atan(p.y, p.x), n = noise(vec3(cos(a) * 3.2, sin(a) * 3.2, d * 0.22 - uT * 13.0 + uLook.w)), m = noise(vec3(cos(a) * 9.0, sin(a) * 9.0, d * 0.55 - uT * 27.0));
  float l = exp(-pow((r - rs * (0.94 + 0.16 * n)) / w, 2.0)) * (0.25 + 1.5 * n * m) * exp(-d / 10.0), front = exp(-pow((r - rs) / (w * 0.7), 2.0)) * exp(-d * 0.75);
  return vec4(mix(vec3(1.0, 0.36, 0.13), vec3(0.95, 0.40, 0.62), smoothstep(3.0, 16.0, d)) * l * 5.5 + vec3(1.0, 0.70, 0.46) * front * 6.5, l * 0.25) * uLook.x; }
vec4 cone(vec3 p, float r) { float d = p.z + 7.2; if (d < 0.0) return vec4(0.0);
  float a = atan(p.y, p.x), n = noise(vec3(cos(a) * 2.4, sin(a) * 2.4, d * 0.7 - uT * 5.0)), m = noise(vec3(p * 1.7 - vec3(0.0, 0.0, uT * 17.0))), rs = 1.35 + d * (0.86 + 0.06 * n), w = 0.12 + 0.13 * d, s = exp(-pow((r - rs + w) / w, 2.0)) * smoothstep(0.1, 1.0, d) * smoothstep(7.2, 3.4, d + 2.2 * n);
  float k = s * (0.45 + 0.9 * m) * 1.05; return vec4(vec3(0.0), k) * uLook.x; }
void main() {
  vec3 dir = normalize(vP - uEye); float A = dot(dir.xy, dir.xy), B = dot(uEye.xy, dir.xy), C = dot(uEye.xy, uEye.xy) - uBox.x * uBox.x, D = B * B - A * C, t1 = length(vP - uEye), t0 = D > 0.0 && A > 1e-6 ? max(0.0, (-B - sqrt(D)) / A) : 0.0; // the back wall is what is drawn; the front one follows from the shape
  if (abs(dir.z) > 1e-5) t0 = max(t0, min((uBox.y - uEye.z) / dir.z, (uBox.z - uEye.z) / dir.z)); t1 = min(t1, rudSceneZ() / max(-vV.z, 1e-3) * length(vV)); if (t1 <= t0) discard;
  float step_ = (t1 - t0) / float(STEPS), t = t0 + step_ * (0.25 + 0.5 * h1(vec3(gl_FragCoord.xy, 3.0))); vec3 glow = vec3(0.0); float through = 1.0;
  for (int i = 0; i < STEPS; i++) { vec3 p = uEye + dir * t; float r = length(p.xy), near = smoothstep(4.0, 20.0, t); vec4 e = (uKind < 0.5 ? plume(p, r) : uKind < 1.5 ? sheath(p, r) : cone(p, r)) * near; float k = exp(-e.a * step_); glow += through * e.rgb * step_; through *= k; t += step_; }
  float a = 1.0 - through; if (uKind > 1.5) { vec3 w = (uAt * vec4(vP, 1.0)).xyz; float up = 0.75 + 0.25 * normalize(w - cameraPosition).y; glow = (uSunColor * 0.26 + uSH[0] * 0.30 * up) * a; }
  else glow = glow / (1.0 + max(max(glow.r, glow.g), glow.b) * 0.045); // bright, never a white hole in the picture
  gl_FragColor = vec4(glow, a); }`;

export interface Volume { mesh: THREE.Mesh; look: THREE.Vector4; time: { value: number }; eye: THREE.Vector3 }
const shape = (): THREE.BufferGeometry => { const g = new THREE.CylinderGeometry(1, 1, 1, 20, 1); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.5); return g; };
let tube: THREE.BufferGeometry | null = null;
/** kind 0 = exhaust, 1 = glowing shock layer, 2 = vapour. box = radius, from, to along the ship. */
export function volume(kind: 0 | 1 | 2, box: readonly [number, number, number], low: boolean): Volume {
  const look = new THREE.Vector4(0, 1, 0, 0), time = { value: 0 }, eye = new THREE.Vector3(), m = new THREE.ShaderMaterial({ name: 'ship air', vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { STEPS: low ? 9 : 14 }, side: THREE.BackSide, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { ...LIGHT, ...DEPTH_UNIFORMS, uBox: { value: new THREE.Vector3(...box) }, uEye: { value: eye }, uAt: { value: null }, uLook: { value: look }, uKind: { value: kind }, uT: time } }); fxBlending(m);
  const mesh = new THREE.Mesh((tube ??= shape()), m); m.uniforms.uAt.value = mesh.matrixWorld; mesh.layers.set(LAYER_FX); mesh.frustumCulled = false; mesh.renderOrder = 20 + kind; mesh.visible = false; return { mesh, look, time, eye };
}
