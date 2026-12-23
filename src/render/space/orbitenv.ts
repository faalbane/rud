import * as THREE from 'three';
import { ENV_UNIFORMS } from '../env.ts';

export const EARTH_BOUNCE = new THREE.Color(0.10, 0.19, 0.40);

/** Reflections in orbit: black sky, blue earth below, warm limb under the sun, one soft fill behind the camera so backlit hulls still read. */
let cached: THREE.Texture | null = null;
export function makeOrbitEnv(r: THREE.WebGLRenderer): THREE.Texture {
  if (cached) return cached;
  const s = new THREE.Scene(), m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uSunDir: ENV_UNIFORMS.uSunDir }, vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `varying vec3 vD; uniform vec3 uSunDir; float sq(float x) { return x * x; } void main() { vec3 d = normalize(vD); float s = dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz)) * 0.5 + 0.5, g = smoothstep(-0.10, -0.22, d.y);
      vec3 earth = mix(vec3(0.035, 0.065, 0.15), vec3(0.75, 0.62, 0.50), s * s * s * s) + vec3(0.05, 0.11, 0.24) * smoothstep(-0.2, -1.0, d.y); vec3 limb = mix(vec3(0.05, 0.13, 0.42), vec3(1.6, 1.25, 1.0), pow(max(s, 0.0), 6.0)) * exp(-sq((d.y + 0.15) / 0.045)) * 1.6;
      vec3 c = mix(vec3(0.006, 0.008, 0.014), earth, g) + limb; c += vec3(0.50, 0.58, 0.72) * smoothstep(0.72, 0.98, dot(d, normalize(vec3(0.55, 0.62, 0.72)))) * 1.5 + vec3(0.30, 0.36, 0.5) * smoothstep(0.86, 0.99, dot(d, normalize(vec3(-0.75, 0.55, 0.45))));
      c += vec3(1.0, 0.9, 0.78) * smoothstep(0.985, 0.998, dot(d, uSunDir)) * 40.0; gl_FragColor = vec4(c, 1.0); }`,
  });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m)); const p = new THREE.PMREMGenerator(r), t = p.fromScene(s, 0.01, 0.1, 100).texture; p.dispose(); return (cached = t);
}

