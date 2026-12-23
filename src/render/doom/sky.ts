/** What is left to look at behind the wreck: stars and the Milky Way, same recipe as in orbit. */
import * as THREE from 'three';
import type { Quality } from '../../types.ts';
import { makeStars } from '../space/stars.ts';
import { loadMap, screenPass, VIEW_RAY_VERT } from '../space/util.ts';
import cloudTileUrl from '../space/assets/cloudtile.webp?url';

export function makeBackdrop(sun: THREE.Vector3, q: Quality): { group: THREE.Group; dim: THREE.IUniform } {
  const dim = { value: 1 }, m = new THREE.ShaderMaterial({
    uniforms: { uTile: { value: loadMap(cloudTileUrl) }, uDim: dim }, vertexShader: VIEW_RAY_VERT, depthWrite: false, toneMapped: false,
    fragmentShader: /* glsl */ `varying vec3 vDir; uniform sampler2D uTile; uniform float uDim; float sq(float x) { return x * x; } void main() { vec3 d = normalize(vDir), n = normalize(vec3(0.34, 0.80, -0.50)), x = normalize(cross(n, vec3(0.0, 0.0, 1.0))); float b = dot(d, n), l = atan(dot(d, x), dot(d, cross(n, x)));
      float w1 = texture2D(uTile, vec2(l * 0.35, b * 0.8 + 0.2)).r, w2 = texture2D(uTile, vec2(l * 0.9 + 0.3, b * 2.1)).r, band = exp(-sq((b + 0.16 + (w1 - 0.5) * 0.10) / 0.17)), rift = smoothstep(0.42, 0.62, w1 * 0.6 + w2 * 0.4 + 0.22 * exp(-sq((b + 0.14) / 0.035)) - 0.02);
      gl_FragColor = vec4(mix(vec3(0.020, 0.024, 0.040), vec3(0.052, 0.040, 0.034), exp(-l * l * 0.8)) * band * (0.15 + w2 * w2 * 1.5) * (1.0 - 0.85 * rift) * 0.8 * uDim, 1.0); }`,
  });
  const group = new THREE.Group(), stars = makeStars(q.tier === 'low' ? 1800 : 4500, 901, { uDip: { value: 3 }, uFade: dim, uSunO: { value: sun }, uTilt: { value: new THREE.Vector2(0, 1) } });
  group.add(screenPass(m, 900), stars); return { group, dim };
}
