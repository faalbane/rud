/**
 * Bridge between the light everything new stands in (render/light) and three's own materials. Importing this file rewrites a few of three's shader chunks:
 * EVERY material with fog:true fades into the sky of rudSky(), and every lit one gets our shadows, sky light and bounce instead of three's.
 * New materials do not need any of this: use rudMaterial() from ./light/index.ts.
 */
import * as THREE from 'three';
import { AIR_GLSL, CODE_GLSL, PARTS_GLSL } from './light/glsl.ts';
import { LIGHT, onLight } from './light/state.ts';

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

const C = THREE.ShaderChunk;
C.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vRudView;\n#endif`;
C.fog_vertex = `#ifdef USE_FOG\n vRudView = mvPosition.xyz;\n#endif`;
C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogDensity; varying vec3 vRudView;\n${SKY_GLSL}\n#endif\n#ifdef RUD_CODE_ON\n${CODE_GLSL}\n#endif`;
C.fog_fragment = `#ifdef USE_FOG\n { vec3 rudW = cameraPosition + (vec4(vRudView, 0.0) * viewMatrix).xyz; gl_FragColor.rgb = rudFog(gl_FragColor.rgb, rudW, cameraPosition, fogDensity); }\n#endif\n#ifdef RUD_CODE_ON\n gl_FragColor.rgb = rudEncode(gl_FragColor.rgb);\n#endif`;
{
  const patch = (k: 'lights_pars_begin' | 'lights_fragment_begin', from: string, to: string): void => { if (!C[k].includes(from)) console.warn(`[env] three's ${k} changed; its materials stand in the sun without shadows`); else C[k] = C[k].replace(from, to); };
  // Only for materials share() has handed our uniforms to (RUD_SUNLIT, not to be confused with the macro RUD_LIT in light/glsl.ts): other people's scenes keep three's own light.
  C.lights_pars_begin = `#ifdef RUD_SUNLIT\n${PARTS_GLSL}\n#endif\n${C.lights_pars_begin}`;
  patch('lights_fragment_begin', 'getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		#ifdef RUD_SUNLIT
		directLight.color *= rudShadow(cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz, (vec4(geometryNormal, 0.0) * viewMatrix).xyz);
		#endif`);
  patch('lights_fragment_begin', 'irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );', `
		#ifdef RUD_SUNLIT
		irradiance += rudAmbient(cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz, (vec4(geometryNormal, 0.0) * viewMatrix).xyz);
		#else
		irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		#endif`);
}

/** Set as scene.fog; density is a multiplier (1 = normal). */
export const makeFog = () => new THREE.FogExp2(0x000000, 1);

/** Three's idea of the same sun and sky, for its own materials. */
export function makeLights(): { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight } { return { sun: new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY), hemi: new THREE.HemisphereLight(SKY_AMBIENT, GROUND_AMBIENT, AMBIENT_INTENSITY) }; }
const follow = (): void => { const s = LIGHT.uSH.value; SUN_COLOR.copy(LIGHT.uSunColor.value); SKY_AMBIENT.setRGB(s[0].x + s[1].x - s[8].x - s[6].x, s[0].y + s[1].y - s[8].y - s[6].y, s[0].z + s[1].z - s[8].z - s[6].z); GROUND_AMBIENT.setRGB(Math.max(0, s[0].x - s[1].x), Math.max(0, s[0].y - s[1].y), Math.max(0, s[0].z - s[1].z)); };
follow(); onLight.push(follow);

/** Three's materials include our chunks but know nothing of their uniforms: hand them over (by reference). The engine calls this for everything that is added to the scene. */
export function shareLight(root: THREE.Object3D): void {
  root.traverse((o) => { for (const k of ['material', 'customDepthMaterial'] as const) { const m = (o as THREE.Mesh)[k as 'material']; for (const x of Array.isArray(m) ? m : m ? [m] : []) share(x); } });
}
const SHARED = new WeakSet<THREE.Material>();
/** Pictures a shader names but nobody gives it. Three then sets nothing, the sampler looks at whatever lies in the first texture unit, and if that is a table of whole numbers the driver refuses the draw: the ship, which shares the shadow program of the rubble, had no shadow. An empty value is one, too. */
const SAMPLER = /uniform\s+(?:\w+p\s+)?[iu]?sampler\w+\s+([^;[\]]+);/g;
function share(m: THREE.Material): void {
  if (SHARED.has(m)) return; SHARED.add(m);
  const own = (m as THREE.ShaderMaterial).uniforms as Record<string, THREE.IUniform> | undefined;
  if ((m as THREE.ShaderMaterial).isShaderMaterial && own) {
    for (const [k, u] of Object.entries(LIGHT)) own[k] ??= u;
    const { vertexShader: v, fragmentShader: f } = m as THREE.ShaderMaterial; for (const text of [v, f]) for (const [, names] of text.matchAll(SAMPLER)) for (const n of names.split(',')) own[n.trim()] ??= { value: null };
    return;
  }
  if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial) m.defines = { ...m.defines, RUD_SUNLIT: 1 };
  const old = m.onBeforeCompile, key = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? null : old.toString();
  m.onBeforeCompile = function (s, r) { for (const [k, u] of Object.entries(LIGHT)) s.uniforms[k] ??= u; old.call(m, s, r); };
  if (key !== null) m.customProgramCacheKey = () => key; // three tells programs apart by the text of onBeforeCompile, and all of ours now read the same
}
