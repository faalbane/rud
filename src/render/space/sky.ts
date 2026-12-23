/** The dusk dome over the city: rudSky plus two painterly cloud sheets lit from below, sun disc and glare, first stars, searchlights. */
import * as THREE from 'three';
import type { CityLayout, Quality } from '../../types.ts';
import { ENV_UNIFORMS, SKY_GLSL, SUN_DIR } from '../env.ts';
import type { FrameCtx, RenderModule } from '../module.ts';
import cirrusUrl from './assets/cirrus.webp?url';
import cloudTileUrl from './assets/cloudtile.webp?url';
import { makeFlare } from './flare.ts';
import { makeStars } from './stars.ts';
import { dusk, fxMaterial, fxMesh, loadMap, noiseVolume, screenPass, smoothstep, VIEW_RAY_VERT, worldOf } from './util.ts';

const SKY_FRAG = /* glsl */ `${SKY_GLSL}
varying vec3 vDir; uniform sampler2D uCirrus, uTile; uniform float uTime; uniform vec3 uCam;
/** Cloud sheet density on a gently curved shell at height h (m). */
vec2 sheet(vec3 d, float h) { const float R = 340000.0; float b = R * d.y; return uCam.xz + d.xz * (sqrt(b * b + 2.0 * R * h + h * h) - b); }
float high(vec2 p) { vec2 q = p / 46000.0; float a = texture2D(uCirrus, q * vec2(0.8, 1.0) + vec2(0.10, 0.62) + uTime * 0.00004).r, b = texture2D(uTile, p / 7200.0).r; return smoothstep(0.06, 0.9, a * (0.72 + 0.62 * b)); }
float mid(vec2 p) { float a = texture2D(uTile, p / 61000.0 + vec2(0.12, 0.33) + uTime * 0.00006).r, b = texture2D(uTile, p.yx / 13500.0).r, c = texture2D(uTile, p / 3900.0).r; return smoothstep(0.54, 0.92, a * 0.72 + b * 0.36 + (c - 0.5) * 0.20); }
void main() {
  vec3 d = normalize(vDir), c = rudSky(d); float g = max(dot(d, RUD_SUN), 0.0), s = dot(normalize(d.xz + 1e-5), normalize(RUD_SUN.xz)) * 0.5 + 0.5; vec2 sd = normalize(RUD_SUN.xz);
  if (d.y > 0.004) {
    float near = smoothstep(0.012, 0.13, d.y); vec3 base = c;
    { vec2 p = sheet(d, 9500.0); float a = high(p), l = high(p - sd * 900.0); // cirrus: thin, catches the sun long after the ground has lost it
      vec3 lit = mix(vec3(0.50, 0.24, 0.30), vec3(1.25, 0.50, 0.22), s * s) * (0.55 + 0.9 * clamp(a - l + 0.35, 0.0, 1.0)) * (0.45 + 0.9 * pow(s, 3.0)) + vec3(1.6, 0.72, 0.3) * pow(g, 12.0);
      c = mix(c, lit, a * 0.55 * near); }
    { vec2 p = sheet(d, 3900.0); float a = mid(p); if (a > 0.003) { float f = mid(p + sd * 420.0), f2 = mid(p + sd * 1300.0); // altocumulus: dark bellies, burning edges on the sun side
      float edge = clamp((a - f) * 1.5 + 0.30, 0.0, 1.0), thin = 1.0 - a; vec3 belly = mix(vec3(0.030, 0.034, 0.075), vec3(0.17, 0.075, 0.085), s * s), fire = mix(vec3(0.38, 0.17, 0.22), vec3(1.7, 0.60, 0.20), s * s * s);
      vec3 col = belly + fire * edge * (0.35 + 0.9 * thin) * exp(-f2 * 0.8) + vec3(2.4, 1.0, 0.38) * pow(g, 9.0) * thin * 0.8; c = mix(c, mix(base, col, smoothstep(0.02, 0.24, d.y) * 0.45 + 0.5), a * 0.88 * near); } }
  }
  float sa = acos(clamp(dot(d, RUD_SUN), -1.0, 1.0)); c += vec3(1.0, 0.62, 0.30) * (70.0 * smoothstep(0.0125, 0.0085, sa) + 2.2 * exp(-sa * 34.0) + 0.35 * exp(-sa * 9.0));
  gl_FragColor = vec4(c, 1.0);
}`;

/** Two slow beams from the stadium and two from the port: volumetric cones, additive. */
function makeBeams() {
  const cone = new THREE.CylinderGeometry(1, 0.045, 1, 28, 1, true).translate(0, 0.5, 0), g = new THREE.InstancedBufferGeometry(); g.index = cone.index; g.setAttribute('position', cone.attributes.position);
  const at = [[-288, -144, 0], [-250, -144, 1.7], [560, -300, 3.1], [-520, 330, 4.4]]; g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at.flat()), 3)); g.instanceCount = at.length;
  return fxMesh(g, fxMaterial({
    side: THREE.BackSide, uniforms: { uNoise: { value: noiseVolume() } },
    vertexShader: /* glsl */ `attribute vec3 aAt; uniform float uTime; varying vec3 vW; varying float vH; varying vec3 vA; varying vec3 vB; varying float vZ;
void main() { float t = uTime * 0.16 + aAt.z * 2.0; vec3 up = normalize(vec3(sin(t) * 0.42, 1.0, cos(t * 0.83 + aAt.z) * 0.42)), x = normalize(cross(up, vec3(0.0, 0.0, 1.0))), z = cross(x, up); vA = vec3(aAt.x, 12.0, aAt.y); vB = up;
  vec3 p = vA + x * position.x * 34.0 + z * position.z * 34.0 + up * position.y * 900.0; vH = position.y; vW = p; vec4 v = viewMatrix * vec4(p, 1.0); vZ = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise; uniform float uTime; varying vec3 vW; varying float vH; varying vec3 vA; varying vec3 vB; varying float vZ;
float sq(float x) { return x * x; } void main() { vec3 rd = normalize(vW - cameraPosition), w = cameraPosition - vA; float b = dot(rd, vB), k = 1.0 - b * b, d = dot(w, rd), e = dot(w, vB), h = clamp((e - b * d) / max(k, 1e-3), 0.0, 900.0), t = max(b * h - d, 0.0); // closest approach of the view ray to the axis
  float off = length(w + rd * t - vB * h), rad = mix(1.6, 34.0, h / 900.0), n = texture(uNoise, vec3((vA + vB * h).xz * 0.004, h * 0.004 - uTime * 0.02)).r;
  float a = exp(-sq(off / (rad * 0.42))) * exp(-h / 330.0) * (0.55 + 0.9 * n) * 0.075 * smoothstep(0.0, 26.0, h) * smoothstep(0.0, 60.0, rudSceneZ() - vZ * t / max(length(vW - cameraPosition), 1.0)); gl_FragColor = vec4(vec3(0.72, 0.82, 1.0) * a, 0.0); }`,
  }), 1);
}

export function createSky(_layout: CityLayout, quality: Quality): RenderModule {
  const object = new THREE.Group(); object.name = 'sky'; const low = quality.tier === 'low', cam = { value: new THREE.Vector3() };
  const mat = new THREE.ShaderMaterial({ uniforms: { uCirrus: { value: loadMap(cirrusUrl, { aniso: low ? 1 : 4 }) }, uTile: { value: loadMap(cloudTileUrl, { aniso: low ? 1 : 4 }) }, ...ENV_UNIFORMS, uCam: cam }, vertexShader: VIEW_RAY_VERT, fragmentShader: SKY_FRAG, depthWrite: false, depthFunc: THREE.LessEqualDepth, toneMapped: false });
  const fade = { value: 0.35 }, dip = { value: -0.10 }, tilt = { value: new THREE.Vector2(0, 1) }, stars = makeStars(low ? 500 : 1100, 901, { uDip: dip, uFade: fade, uSunO: { value: SUN_DIR }, uTilt: tilt }), flare = makeFlare({ value: SUN_DIR }, 90), beams = makeBeams();
  flare.tint.value.setRGB(1, 0.58, 0.3); flare.gain.value = 0.75; flare.dip.value = 1.6; beams.visible = !low; object.add(screenPass(mat, 900), stars, flare.mesh, beams);
  return {
    object,
    update(f: FrameCtx) { object.visible = worldOf(f.sim) === 'city'; if (!object.visible) return; cam.value.copy(f.camera.position); fade.value = 0.22 + 0.2 * smoothstep(300, 1800, f.camera.position.y); },
  };
}

/** PMREM of the dusk sky (sheets left out: they average away), warm city glow below the horizon. Use as scene.environment. */
export function makeEnvMap(r: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene(), m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { ...ENV_UNIFORMS }, vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `${SKY_GLSL} varying vec3 vD; void main() { vec3 d = normalize(vD); float s = dot(normalize(d.xz + 1e-5), normalize(RUD_SUN.xz)) * 0.5 + 0.5; vec3 c = rudSky(d);
      float band = smoothstep(0.03, 0.10, d.y) * (1.0 - smoothstep(0.22, 0.55, d.y)); c += mix(vec3(0.05, 0.03, 0.05), vec3(0.50, 0.20, 0.09), s * s * s) * band * 0.5; // the lit cloud sheets
      vec3 ground = mix(vec3(0.030, 0.026, 0.032), vec3(0.085, 0.055, 0.040), s) + vec3(0.09, 0.055, 0.028) * exp(-abs(d.y + 0.08) * 14.0); c = mix(ground, c, smoothstep(-0.03, 0.015, d.y)); c += vec3(1.0, 0.56, 0.28) * 14.0 * smoothstep(0.9965, 0.9990, dot(d, RUD_SUN)); gl_FragColor = vec4(c, 1.0); }` });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 48), m)); const p = new THREE.PMREMGenerator(r), t = p.fromScene(s, 0, 0.1, 100).texture; p.dispose(); dusk.map = t; return t;
}
