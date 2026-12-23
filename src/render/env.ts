/**
 * Bridge between the light everything new stands in (render/light) and what three's own materials know: importing this file replaces three's
 * fog chunks, so EVERY material with fog:true fades into the sky of rudSky(), and makes sun and sky of the current preset available as three lights.
 * New materials do not need any of this: use rudMaterial() from ./light/index.ts.
 */
import * as THREE from 'three';
import { AIR_GLSL } from './light/glsl.ts';
import { LIGHT, light, onLight } from './light/state.ts';

/** Direction towards the sun, its colour and strength. Live: they change with setLight(). */
export const SUN_DIR = LIGHT.uSunDir.value;
export const SUN_COLOR = new THREE.Color(1, 1, 1);
export const SUN_INTENSITY = 1;
export const SKY_AMBIENT = new THREE.Color();
export const GROUND_AMBIENT = new THREE.Color();
export const AMBIENT_INTENSITY = 1;

/** Uniforms any custom ShaderMaterial can spread in: { ...ENV_UNIFORMS } (shared by reference). */
export const ENV_UNIFORMS = { ...LIGHT, uFogDensity: { value: 1 } };

/** GLSL: vec3 rudSky(vec3 dir) - sky radiance without clouds. vec3 rudFog(vec3 color, vec3 worldPos, vec3 camPos, float density) - aerial perspective. Needs ENV_UNIFORMS (or LIGHT). */
export const SKY_GLSL = AIR_GLSL;

THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vRudView;\n#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG\n vRudView = mvPosition.xyz;\n#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogDensity; varying vec3 vRudView;\n${SKY_GLSL}\n#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG\n { vec3 rudW = cameraPosition + (vec4(vRudView, 0.0) * viewMatrix).xyz; gl_FragColor.rgb = rudFog(gl_FragColor.rgb, rudW, cameraPosition, fogDensity); }\n#endif`;

/** Set as scene.fog; density is a multiplier (1 = normal). */
export const makeFog = () => new THREE.FogExp2(0x000000, 1);

/** Three's idea of the same sun and sky, for its own materials. The engine owns shadow configuration. */
export function makeLights(): { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight } { return { sun: new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY), hemi: new THREE.HemisphereLight(SKY_AMBIENT, GROUND_AMBIENT, AMBIENT_INTENSITY) }; }
const follow = (): void => { const s = LIGHT.uSH.value; SUN_COLOR.copy(LIGHT.uSunColor.value); SKY_AMBIENT.setRGB(s[0].x + s[1].x - s[8].x - s[6].x, s[0].y + s[1].y - s[8].y - s[6].y, s[0].z + s[1].z - s[8].z - s[6].z); GROUND_AMBIENT.setRGB(Math.max(0, s[0].x - s[1].x), Math.max(0, s[0].y - s[1].y), Math.max(0, s[0].z - s[1].z)); };
follow(); onLight.push(follow); void light;

/**
 * Three's materials include our fog chunk but know nothing of its uniforms: hand them over (by reference). The engine calls this for everything that is added to the scene.
 */
export function shareLight(root: THREE.Object3D): void {
  root.traverse((o) => { for (const k of ['material', 'customDepthMaterial'] as const) { const m = (o as THREE.Mesh)[k as 'material']; for (const x of Array.isArray(m) ? m : m ? [m] : []) share(x); } });
}
const SHARED = new WeakSet<THREE.Material>();
function share(m: THREE.Material): void {
  if (SHARED.has(m)) return; SHARED.add(m);
  const own = (m as THREE.ShaderMaterial).uniforms as Record<string, THREE.IUniform> | undefined;
  if ((m as THREE.ShaderMaterial).isShaderMaterial && own) { for (const [k, u] of Object.entries(LIGHT)) own[k] ??= u; return; }
  const old = m.onBeforeCompile, key = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? null : old.toString();
  m.onBeforeCompile = function (s, r) { for (const [k, u] of Object.entries(LIGHT)) s.uniforms[k] ??= u; old.call(m, s, r); };
  if (key !== null) m.customProgramCacheKey = () => key; // three tells programs apart by the text of onBeforeCompile, and all of ours now read the same
}

/**
 * Outside the (tight, camera-following) shadow box three would treat everything as sunlit, which with a low sun is badly wrong for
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
