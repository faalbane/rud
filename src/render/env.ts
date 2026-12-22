/**
 * Shared look: one dusk sky, one sun, one atmosphere. Import this for its side effect before creating any material:
 * it replaces three's fog chunks so EVERY material with fog:true gets the same aerial perspective, whose colour is the
 * sky colour in that direction. That is what glues all modules together visually. All values are linear HDR;
 * tone mapping/grading happen once, in post.
 */
import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(-0.62, 0.15, -0.77).normalize(); // direction TOWARDS the sun: low in the north-west, ahead-left of the approach
export const SUN_COLOR = new THREE.Color(1.0, 0.56, 0.3);
export const SUN_INTENSITY = 3.6;
export const SKY_AMBIENT = new THREE.Color(0.32, 0.42, 0.7);
export const GROUND_AMBIENT = new THREE.Color(0.16, 0.12, 0.13);
export const AMBIENT_INTENSITY = 0.75;

/** Uniforms any custom ShaderMaterial can spread in: { ...ENV_UNIFORMS } (shared by reference). */
export const ENV_UNIFORMS = {
  uSunDir: { value: SUN_DIR },
  uSunColor: { value: SUN_COLOR.clone().multiplyScalar(SUN_INTENSITY) },
  uTime: { value: 0 },          // seconds, advanced by the engine with *scaled* time (slow-mo slows everything)
  uFogDensity: { value: 1 },    // global multiplier
};

/** GLSL: vec3 rudSky(vec3 dir) - dusk sky radiance without clouds. vec3 rudFog(vec3 color, vec3 worldPos, vec3 camPos) - aerial perspective. */
export const SKY_GLSL = /* glsl */ `
#ifndef RUD_SKY
#define RUD_SKY
const vec3 RUD_SUN = vec3(${SUN_DIR.x.toFixed(6)}, ${SUN_DIR.y.toFixed(6)}, ${SUN_DIR.z.toFixed(6)});
vec3 rudSky(vec3 d) {
  float h = d.y;
  float s = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(RUD_SUN.x, 0.0, RUD_SUN.z))), -1.0) * 0.5 + 0.5;
  float up = clamp(h, 0.0, 1.0);
  vec3 zenith = vec3(0.010, 0.022, 0.070);
  vec3 mid = mix(vec3(0.030, 0.045, 0.125), vec3(0.085, 0.095, 0.19), s);
  vec3 hor = mix(vec3(0.075, 0.068, 0.145), vec3(0.95, 0.34, 0.12), s * s * s * s);
  vec3 c = mix(mid, zenith, smoothstep(0.05, 0.75, up));
  c = mix(hor, c, 1.0 - exp(-up * mix(9.0, 5.5, s)));
  float g = max(dot(d, RUD_SUN), 0.0);
  c += vec3(1.0, 0.5, 0.2) * (pow(g, 8.0) * 0.12 + pow(g, 64.0) * 0.7);
  c *= mix(1.0, 0.55, smoothstep(0.0, -0.25, h)); // below horizon
  return c;
}
vec3 rudFog(vec3 color, vec3 wp, vec3 cam, float density) {
  vec3 v = wp - cam; float dist = length(v); vec3 d = v / max(dist, 1e-3);
  const float H = 520.0; const float RHO = 0.00026;
  float a = d.y / H; float od = RHO * density * exp(-max(cam.y, 0.0) / H) * (abs(a * dist) < 1e-3 ? dist : (1.0 - exp(-a * dist)) / a);
  float f = 1.0 - exp(-max(od, 0.0));
  vec3 fd = normalize(vec3(d.x, max(d.y, 0.0), d.z)); // meets the sky exactly at the horizon
  return mix(color, rudSky(fd) * mix(0.42, 1.0, exp(min(d.y, 0.0) * 5.0)), clamp(f, 0.0, 1.0)); // the glow lives at the horizon: looking down, haze is thin and dim
}
#endif
`;

THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vRudView;\n#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG\n vRudView = mvPosition.xyz;\n#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogDensity; varying vec3 vRudView;\n${SKY_GLSL}\n#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG\n { vec3 rudW = cameraPosition + (vec4(vRudView, 0.0) * viewMatrix).xyz; gl_FragColor.rgb = rudFog(gl_FragColor.rgb, rudW, cameraPosition, fogDensity); }\n#endif`;

/** Set as scene.fog; density is a multiplier (1 = normal). */
export const makeFog = () => new THREE.FogExp2(0x000000, 1);

/** The standard sun + ambient rig. The engine owns shadow configuration. */
export function makeLights(): { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight } {
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  sun.position.copy(SUN_DIR).multiplyScalar(1000);
  const hemi = new THREE.HemisphereLight(SKY_AMBIENT, GROUND_AMBIENT, AMBIENT_INTENSITY);
  return { sun, hemi };
}

/**
 * Outside the (tight, camera-following) shadow box three would treat everything as sunlit, which at a 9 degree sun is badly wrong for
 * streets. Fall back to a statistical guess instead: inside the city only what rises above the neighbours sees the sun. The box edge fades into it.
 */
{
  const C = THREE.ShaderChunk, patch = (k: 'shadowmap_pars_vertex' | 'shadowmap_vertex' | 'shadowmap_pars_fragment', from: string, to: string) => {
    if (!C[k].includes(from)) console.warn(`[env] three's ${k} changed; far-shadow fallback disabled`); else C[k] = C[k].replace(from, to);
  };
  patch('shadowmap_pars_vertex', '#ifdef USE_SHADOWMAP', '#ifdef USE_SHADOWMAP\n varying vec3 vRudShadowW;');
  patch('shadowmap_vertex', '#if defined( USE_SHADOWMAP )', '#if defined( USE_SHADOWMAP )\n vRudShadowW = worldPosition.xyz;');
  patch('shadowmap_pars_fragment', '#ifdef USE_SHADOWMAP', `#ifdef USE_SHADOWMAP
  varying vec3 vRudShadowW;
  float rudFarShadow() {
    vec2 c = 1.0 - smoothstep(vec2(500.0, 430.0), vec2(640.0, 560.0), abs(vRudShadowW.xz - vec2(30.0, 40.0)));
    return mix(1.0, smoothstep(12.0, 62.0, vRudShadowW.y), c.x * c.y);
  }`);
  patch('shadowmap_pars_fragment', 'return mix( 1.0, shadow, shadowIntensity );', `
    vec2 rudE = abs(shadowCoord.xy * 2.0 - 1.0);
    shadow = mix(shadow, rudFarShadow(), frustumTest ? smoothstep(0.84, 1.0, max(rudE.x, rudE.y)) : 1.0);
    return mix( 1.0, shadow, shadowIntensity );`);
}
