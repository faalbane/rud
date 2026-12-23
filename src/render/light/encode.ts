/** The opaque buffer has ten bits per channel and holds colours the way the eye counts them (CODE_GLSL). Every shader that draws into it gets the conversion appended here, whoever wrote it; a shader that does it itself says so with material.userData.encoded = true. */
import * as THREE from 'three';
import { CODE_GLSL } from './glsl.ts';

const done = new WeakSet<THREE.Material>();
export function encodeOutput(m: THREE.Material): void {
  if (done.has(m) || m.userData.encoded) return; done.add(m); const s = m as THREE.ShaderMaterial;
  if (s.isShaderMaterial) {
    const out = /\bgl_FragColor\b/.test(s.fragmentShader) ? 'gl_FragColor' : /\bout\s+(?:(?:high|medium|low)p\s+)?vec4\s+(\w+)\s*;/.exec(s.fragmentShader)?.[1]; if (!out) return;
    s.fragmentShader = `${s.fragmentShader.replace(/\bvoid\s+main\s*\(\s*(?:void)?\s*\)/g, 'void rudMain()')}\n${CODE_GLSL}\nvoid main() { rudMain(); ${out}.rgb = rudEncode(${out}.rgb);${m.transparent || m.alphaToCoverage ? '' : ` if (${out}.a < 0.99) ${out}.a += rudGrain() * 0.32;`} }`; // two bits of alpha say how much of a mirror a place is
  } else m.defines = { ...m.defines, RUD_CODE_ON: 1 }; // three's own: the fog chunks do it, see env.ts
  m.needsUpdate = true;
}
