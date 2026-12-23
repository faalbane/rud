/** Light of explosions and fires on everything around them: four moving sources, kept by the effects, read by whoever draws a surface. No dependencies, no texture reads. */
import * as THREE from 'three';

export const LAMPS = 4;
export const BLAST = {
  /** xyz, w = size of the source in metres: a cloud of fire is no point, close to it the light stops growing. */
  uBlastPos: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -1e4, 0, 1)) },
  /** Irradiance it would give one metre away, linear. The first is the strongest; black = off. */
  uBlastCol: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
};
export const BLAST_GLSL = /* glsl */ `
#ifndef RUD_BLAST
#define RUD_BLAST
uniform vec4 uBlastPos[${LAMPS}]; uniform vec3 uBlastCol[${LAMPS}];
/** Irradiance of the moving lights on a surface: add albedo / PI times this. Fire is wide, so its light wraps a little round corners. */
vec3 rudBlast(vec3 wp, vec3 n) {
  vec3 e = vec3(0.0); if (uBlastCol[0].r + uBlastCol[0].g + uBlastCol[0].b <= 0.0) return e;
  for (int i = 0; i < ${LAMPS}; i++) { vec3 d = uBlastPos[i].xyz - wp; float r2 = dot(d, d), s = uBlastPos[i].w; e += uBlastCol[i] * max(dot(d, n) / sqrt(r2 + 1e-3) * 0.8 + 0.2, 0.0) / (r2 + s * s); }
  return e / (1.0 + max(e.r, max(e.g, e.b)) * 0.22); // close by at most as strong as the sun: what stands next to a fire is lit, not wiped out
}
#endif
`;
