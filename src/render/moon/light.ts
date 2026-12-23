/** What the rest of the game needs to light a guest correctly up here: key light by position. */
import * as THREE from 'three';
import type { LunarLayout } from '../../types.ts';
import { EARTHSHINE, PALETTE, smooth, SUN_AZ, SUN_POWER, SUN_WHITE, sunTan } from './common.ts';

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
