/**
 * The colour of the real ground at a point of a town, for the near terrain (land package): the last hundred metres of theirs turn into this, and nobody finds
 * the edge of the picture. Same maps, same formula as the Earth itself (earth.ts). Import nothing else from this folder.
 */
import * as THREE from 'three';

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
