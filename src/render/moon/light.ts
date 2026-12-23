/** What the rest of the game needs to light a guest correctly up here: key light by position, and something for its hull to reflect. */
import * as THREE from 'three';
import type { LunarLayout } from '../../types.ts';
import { EARTH_DIR, EARTHSHINE, PALETTE, smooth, SUN_AZ, SUN_POWER, SUN_WHITE, sunTan } from './common.ts';

export interface MoonSun {
  /** Direction TOWARDS the key light, its linear colour and intensity (three DirectionalLight units). Sun by day, the glow of the city by night. */
  readonly dir: THREE.Vector3; readonly color: THREE.Color; intensity: number;
  /** For the HemisphereLight. */
  readonly sky: THREE.Color; readonly ground: THREE.Color; ambient: number;
  /** What the city lights up all round the horizon by night: without it a wreck in the valley is a hole in the picture. */ readonly glow: THREE.Color;
  /** 1 on the sunlit side, 0 in town. */
  day: number;
  /** Re-aims everything for a position in moon space and returns this same object. update() calls it for the ship every frame. */
  at(p: { x: number; y: number; z: number }): MoonSun;
}

export function makeSun(L: LunarLayout, shadowAt: (x: number, z: number) => number, surge: () => number): MoonSun {
  const core = L.targets[L.core], town = new THREE.Vector3(), day = new THREE.Vector3(), teal = new THREE.Color(...PALETTE[0]), violet = new THREE.Color(...PALETTE[2]), night = new THREE.Color(), shine = EARTHSHINE.clone().multiplyScalar(0.55);
  return {
    dir: new THREE.Vector3(SUN_AZ.x, 0.4, SUN_AZ.y).normalize(), color: SUN_WHITE.clone(), intensity: SUN_POWER * 0.62, sky: new THREE.Color(), ground: new THREE.Color(), glow: new THREE.Color(), ambient: 0.4, day: 1,
    at(p) {
      const tan = sunTan(p.z, L.terminatorZ), seen = tan > 0 ? smooth(-3, 6, p.y - shadowAt(p.x, p.z)) * smooth(0, 0.05, tan) : 0, gone = 1 - smooth(L.terminatorZ - 420, L.terminatorZ - 40, p.z), near = Math.exp(-Math.hypot(p.x - core.x, p.z - core.z) / 420);
      day.set(SUN_AZ.x, tan, SUN_AZ.y).normalize(); town.set(core.x - p.x, core.y + 30 - p.y, core.z - p.z).normalize().multiplyScalar(0.25 + near).add(day.clone().set(-0.35, 0.55, -0.45)).normalize(); this.day = seen;
      this.dir.lerpVectors(town, day, seen).normalize(); night.copy(teal).multiplyScalar(0.55).lerp(violet, Math.min(1, near * 1.5 + 0.25)); this.color.copy(night).lerp(SUN_WHITE, seen); this.intensity = (3.2 + 1.3 * near) * gone * surge() * (1 - seen) + SUN_POWER * 0.62 * seen + 0.05;
      this.sky.copy(EARTHSHINE).multiplyScalar(0.5); this.ground.setRGB(0.36, 0.34, 0.31).multiplyScalar(seen).lerp(night, (1 - seen) * 0.6 * gone); this.ambient = 0.30 + 0.34 * seen + 0.5 * gone; this.glow.copy(teal).lerp(violet, 0.3).multiplyScalar(2.4 * gone * surge()).add(shine).multiplyScalar(1 - seen); return this;
    },
  };
}

/** Reflections for the ship: bright regolith below by day, neon horizon by night. night: 0 or 1. */
export function makeMoonEnv(r: THREE.WebGLRenderer, night: number): THREE.Texture {
  const s = new THREE.Scene(), m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { uE: { value: EARTH_DIR }, uS: { value: new THREE.Vector3(SUN_AZ.x, 0.34, SUN_AZ.y).normalize() }, uN: { value: night } }, vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `varying vec3 vD; uniform vec3 uE, uS; uniform float uN; float sq(float x) { return x * x; } void main() { vec3 d = normalize(vD); float g = smoothstep(0.02, -0.10, d.y), back = max(dot(d.xz / max(length(d.xz), 1e-4), -normalize(uS.xz)), 0.0); vec3 day = vec3(0.46, 0.44, 0.40) * g * (0.65 + 0.55 * back) + vec3(0.002) + vec3(1.0, 0.96, 0.9) * 60.0 * smoothstep(0.990, 0.998, dot(d, uS));
      float a = atan(d.x, d.z), bands = 0.5 + 0.5 * sin(a * 5.0 + sin(a * 2.0) * 2.0), town = exp(-sq((d.y - 0.04) / 0.13)); vec3 night = mix(vec3(0.05, 0.95, 0.82), vec3(1.0, 0.1, 0.52), bands) * town * (0.35 + 0.6 * pow(0.5 + 0.5 * sin(a * 23.0), 4.0)) + vec3(0.02, 0.10, 0.11) * g + vec3(0.66, 0.46, 1.0) * 5.0 * smoothstep(0.93, 1.0, dot(d, normalize(vec3(0.2, 0.0, -1.0))));
      vec3 c = mix(day, night, uN); float e = dot(d, uE); c += vec3(0.30, 0.55, 1.0) * smoothstep(0.985, 0.992, e) * 2.2 + vec3(0.05, 0.09, 0.2) * smoothstep(0.7, 1.0, e); gl_FragColor = vec4(c, 1.0); }` });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m)); const p = new THREE.PMREMGenerator(r), t = p.fromScene(s, 0.01, 0.1, 100).texture; p.dispose(); m.dispose(); return t;
}
