/** What moves in the vertex shader, and the one program that draws the shadows of all of it: rubble in flight and the ship with its fins and engines. A program costs the player more than anything else we could save here. */
import * as THREE from 'three';
import { GRAVITY } from '../../config.ts';
import { rudDepth } from '../light/index.ts';

/** The flight of a piece of rubble as it was worked out when it was thrown: air, one bounce, a skid, rest. */
export const FLIGHT = /* glsl */ `
attribute vec4 d0, d1, d2, d3, d4, d5, d6; uniform highp sampler2D tShape; uniform float uClock, uLeast;
/** World position of this corner; local = the same point on the piece itself, side = what this side of it is made of. False when there is nothing to draw. */
bool debris(out vec3 wp, out vec3 local, out float side) { side = 0.0;
  float t = uClock - d0.w, T1 = d2.w, T2 = d3.w, T3 = max(d4.z, 0.01), k = d1.w; vec3 p; if (d0.w < -0.5 || t < 0.0) return false;
  if (t < T1) { vec3 vt = vec3(d4.w * 3.0, -${GRAVITY.toFixed(1)} / k, d4.w * 1.5); p = d0.xyz + vt * t + (d1.xyz - vt) * (1.0 - exp(-k * t)) / k; }
  else { float s = min(t - T1, T2); p = d2.xyz + d3.xyz * s; p.y -= ${(GRAVITY / 2).toFixed(1)} * s * s; float q = clamp(t - T1 - T2, 0.0, T3); p.xz += d4.xy * (q - q * q / (2.0 * T3)); }
  vec3 size = d5.yzw; float big = max(size.x, size.z), far = distance(p, cameraPosition); if (big < uLeast || projectionMatrix[1][1] * 500.0 * big < far * 0.9) return false; size *= min(1.0, far * 0.12 / big); // what flies past the lens never fills more than a tenth of the picture
  float shape = mod(d5.x, 64.0), kind = floor(d5.x / 64.0 + 0.001), left = max(T1 + T2 + T3 * 0.6 - t, 0.0), a = left * (4.0 + 9.0 * fract(d6.w * 7.7)) * (fract(d6.w * 3.3) < 0.5 ? -1.0 : 1.0) + (fract(d6.w * 5.1) - 0.5) * (kind > 4.5 ? 2.8 : kind > 2.5 && kind < 3.5 ? 0.9 : 0.3), y = d6.w * 6.2832;
  vec4 corner = texelFetch(tShape, ivec2(gl_VertexID, int(shape + 0.5)), 0); local = corner.xyz * size; side = corner.w; vec3 ax = normalize(vec3(sin(d6.w * 40.0), 0.35, cos(d6.w * 40.0))), v = local; float c = cos(a), s = sin(a);
  v = v * c + cross(ax, v) * s + ax * dot(ax, v) * (1.0 - c); v = vec3(v.x * cos(y) + v.z * sin(y), v.y, v.z * cos(y) - v.x * sin(y)); wp = p + v; wp.y += size.y * 0.42 * step(left, 0.0); return true;
}`;
/** Lattice fins fold and turn about their hinge, engines swivel; the same movement for the picture and for the shadow. Hinges as in tools/ship/ship.py. */
export const MOVE = /* glsl */ `attribute float aPart; uniform float uFold; uniform vec4 uFin; uniform vec2 uGimbal;
vec3 spin(vec3 p, vec3 k, float a) { float c = cos(a), s = sin(a); return p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c); }
void pose(inout vec3 p, inout vec3 n) { float id = floor(aPart * 32767.0 + 0.5);
  if (id > 4.5) { float a = radians(60.0 * id - 330.0); vec3 h = vec3(id < 5.5 ? vec2(0.0) : 0.90 * vec2(cos(a), sin(a)), 9.75), g = vec3(uGimbal, 0.0); p += cross(g, p - h); n += cross(g, n); }
  else if (id > 0.5) { float a = radians(90.0 * id - 45.0), d = uFin[int(id) - 1], f = -1.5708 * uFold; vec3 e = vec3(cos(a), sin(a), 0.0), t = vec3(-e.y, e.x, 0.0), h = e * 1.5 + vec3(0.0, 0.0, -4.9); p = spin(spin(p - h, e, d), t, f) + h; n = spin(spin(n, e, d), t, f); } }`;

const VERT = `${FLIGHT}${MOVE} uniform float uShip;
void main() {
  if (uShip > 0.5) { vec3 p = position * 13.0, n = normal; pose(p, n); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0); }
  else { vec3 w, l; float side; gl_Position = debris(w, l, side) ? projectionMatrix * viewMatrix * vec4(w, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }
}`;
/** The ship has no table of shapes, but the program they share asks for one: without this it reads whatever another material has left in that place, and the card refuses the draw when that is of another kind. */
const none = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType); none.needsUpdate = true;
export function caster(ship: boolean, uniforms: object): THREE.ShaderMaterial { return rudDepth('fx depth', VERT, { tShape: { value: none }, ...uniforms, uShip: { value: ship ? 1 : 0 } } as Record<string, THREE.IUniform>); }
