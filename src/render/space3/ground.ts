/**
 * The colour of the real ground at a point of a town, for the near terrain (land package): the last hundred metres of theirs turn into this, and nobody finds
 * the edge of the picture. Same maps, same formula as the Earth itself (earth.ts). Import nothing else from this folder.
 */
import * as THREE from 'three';
const ease = (a: number, b: number, x: number): number => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
/** Metres from the middle of a town to where the picture of the Earth still lies over it like a lid, for k = how far the dive from the globe to the town has come (eye.k): 0 = everywhere, 1e5 = nowhere. The straight rim of the town comes last, when Earth and town have nearly the same scale. earth.ts blends the lid away along this line; land/grow.ts lets the ground, the houses and the cars begin a good way outside of it, unseen. */
export const opening = (k: number): number => k > 0.985 ? 1e5 : 1500 * ease(0.64, 0.9, k) + 3300 * ease(0.86, 0.985, k);

const grey = new THREE.DataTexture(new Uint8Array([92, 92, 78, 128]), 1, 1); grey.needsUpdate = true;
/** Shared objects: spread them into your uniforms. Filled every frame by the space module; flat grey until a picture is there. */
export const GROUND = {
  /** The two sharpest pictures of this place, near and wide. */ tGroundNear: { value: grey as THREE.Texture }, tGroundWide: { value: grey as THREE.Texture },
  /** Scale and offset of their u and v over longitude and latitude from the place, radians. */ uGroundNear: { value: new THREE.Vector4(1, 0.5, -1, 0.5) }, uGroundWide: { value: new THREE.Vector4(1, 0.5, -1, 0.5) },
  /** cosine and sine of the place's turn over the radius of the Earth in game metres; sine and cosine of its latitude. */ uGroundAt: { value: new THREE.Vector4(1e-6, 0, 0.6, 0.8) },
  /** near: how much of it is there (0..1), game metres per step of its shore distance; wide: the same. */ uGroundK: { value: new THREE.Vector4(0, 1, 1, 1) },
};
/** Satellites see the ground through air and in the shade of its own leaves; from close up it is brighter. Dark things more than twice, sand and snow hardly. */
export const ALBEDO_GLSL = /* glsl */ `
vec3 rudAlbedo(vec3 c) { return c * 2.5 / (1.0 + 1.55 * c); }
/** Longitude and latitude from the place, radians, of a point q = (east, north, up) from it in radii of the Earth. Exact, and exact to a metre close by. lat = sine, cosine of the place's latitude. */
vec2 rudAway(vec3 q, vec2 lat) {
  float x = (1.0 + q.z) * lat.y - q.y * lat.x, t = q.x / x, s = q.y - lat.x * q.x * q.x / (sqrt(x * x + q.x * q.x) + x);
  return vec2(t * (1.0 - t * t * (0.3333333 - 0.2 * t * t)), s * (1.0 + s * s * (0.1666667 + 0.075 * s * s)));
}
/** 1 inside a picture, fading over the outer 8 %. */
float rudInside(vec2 w) { vec2 a = min(w, 1.0 - w); return smoothstep(0.0, 0.08, min(a.x, a.y)); }
/** How much of a spot is streets and houses: whatever grows is green, and the coarser the picture (kilometres per pixel), the more green is mixed into every town. */
float rudBuilt(vec3 c, float km) { float s = 0.13 * smoothstep(0.02, 0.1, km) + 0.17 * smoothstep(0.1, 0.8, km); return mix(smoothstep(0.62 + s, 0.38 + s, 1.0 - min(c.r, min(c.g, c.b)) / max(max(c.r, max(c.g, c.b)), 1e-4)), 1.0, smoothstep(0.8, 3.0, km)); }
float rudDice(vec2 i) { return fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453); }
/** The lamps of a town at a point of it, game metres: quarters whose streets are turned against each other, main roads between them, a few bright blocks, no two streets alike. What is finer than a pixel is there as its mean. dx, dy = how p changes from pixel to pixel. Light of its own: times uAir.z. */
vec3 rudLamps(vec2 p, vec2 dx, vec2 dy) {
  p += vec2(26.0, 21.0) * sin(p.yx / vec2(270.0, 340.0) + vec2(1.3, 4.1)); vec2 c = p / vec2(760.0, 540.0); c.x += 0.5 * mod(floor(c.y), 2.0);
  vec2 e = (0.5 - abs(fract(c) - 0.5)) * vec2(760.0, 540.0); float h = rudDice(floor(c)), a = h * 1.5708, k = fract(h * 57.31), w = mix(46.0, 82.0, k); mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 q = m * p, f = abs(m * dx) + abs(m * dy), b = clamp(f, vec2(3.5), vec2(w * 0.5)), i = floor(q / w), j = floor(q / w + 0.5), on = 3.5 / b * smoothstep(b, vec2(0.0), (0.5 - abs(fract(q / w) - 0.5)) * w) * (0.15 + 1.7 * vec2(rudDice(vec2(j.x, i.y) + h * 9.0), rudDice(vec2(i.x, j.y) + h * 23.0)));
  float u = w / 3.0, s = w / 5.0; vec2 k2 = clamp(f.yx, vec2(3.0), vec2(u * 0.5)); on *= mix(u / k2 * smoothstep(k2, vec2(0.0), (0.5 - abs(fract(q.yx / u) - 0.5)) * u), vec2(1.0), smoothstep(vec2(0.25), vec2(0.5), f.yx / u)); // a street is a row of lamps, from far away a line
  float g = max(f.x, f.y), far_ = smoothstep(0.35, 0.9, g / w), r = clamp(g, 5.0, 270.0), yard = rudDice(floor(q / s) + h * 61.0); yard *= yard; yard *= yard * yard; // windows and yards between the streets: without them a town is a fishing net
  return 0.16 * (vec3(1.0, 0.55, 0.21) * mix(on.x + on.y, 7.0 / w, far_) * (0.7 + 1.4 * k) + vec3(1.0, 0.64, 0.30) * mix(7.0 / r * smoothstep(r, 0.0, min(e.x, e.y)), 0.022, smoothstep(100.0, 270.0, g)) + vec3(1.0, 0.74, 0.42) * mix(yard, 0.143, smoothstep(0.35, 0.9, g / s)) * mix(0.35 + 6.5 * smoothstep(0.80, 1.0, rudDice(i + h * 40.0)), 1.0, far_));
}
`;
export const GROUND_GLSL = /* glsl */ `
#ifndef RUD_GROUND
#define RUD_GROUND
uniform sampler2D tGroundNear, tGroundWide; uniform vec4 uGroundNear, uGroundWide, uGroundAt, uGroundK;${ALBEDO_GLSL}
/** rgb = albedo, a = game metres to the shoreline, land positive (saturates). Two reads. */
vec4 rudGroundAt(vec2 p) {
  vec2 o = vec2(p.x * uGroundAt.x - p.y * uGroundAt.y, -p.x * uGroundAt.y - p.y * uGroundAt.x), m = rudAway(vec3(o, -0.5 * dot(o, o)), uGroundAt.zw), a = m * uGroundNear.xz + uGroundNear.yw, b = m * uGroundWide.xz + uGroundWide.yw;
  vec4 n = texture2D(tGroundNear, a), w = texture2D(tGroundWide, b); n.a = (n.a * 255.0 - 128.0) * uGroundK.y; w.a = (w.a * 255.0 - 128.0) * uGroundK.w;
  vec4 c = mix(w, n, uGroundK.x * rudInside(a)); return vec4(rudAlbedo(c.rgb), c.a);
}
vec3 rudGround(vec2 p) { return rudGroundAt(p).rgb; }
float rudGroundShore(vec2 p) { return rudGroundAt(p).a; }
#endif
`;
