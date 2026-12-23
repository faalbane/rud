/** Writes tools/lab/programs.json.gz: typical programs of the game's own light library, and some of version 2's for comparison (from tools/lab/dump.mjs). tsx tools/lab/make.ts [dump.json ...] */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { AIR_GLSL, LIGHT_GLSL } from '../../src/render/light/glsl.ts';

const V = `#version 300 es\n#define varying out\nprecision highp float; precision highp int;\nuniform mat4 projectionMatrix, viewMatrix, modelMatrix;\n`, F = `#version 300 es\n#define varying in\nprecision highp float; precision highp int; precision highp sampler2DArray;\nlayout(location = 0) out highp vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\n#define texture2D texture\nuniform vec3 cameraPosition;\n`;
/** A floor seen at a shallow angle, filling the screen. */
const full = `${V}varying vec3 vW, vN; varying vec2 vUv; void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); vUv = p * 0.5 + 0.5; vW = vec3(p.x * 60.0, 0.0, -p.y * 60.0); vN = vec3(0.0, 1.0, 0.0); gl_Position = vec4(p, 0.0, 1.0); }`;
const head = 'varying vec3 vW, vN; varying vec2 vUv; ', fill = { cameraPosition: [0, 40, 80], uSunDir: [0.4, 0.6, 0.69], uSunColor: [4, 3.6, 3], uAir: [0.0004, 900, 0, 0], uShadowP: [0.001, 0.1, 0.0005, 1], uShadowM: [0.01, 0, 0, 0, 0, 0.01, 0, 0, 0, 0, 0.01, 0, 0.5, 0.5, 0.4, 1], uVolA: [0.004, 0.01, 0.004], uVolB: [0.5, 0, 0.5], uEnv: [1, 6] };
const own = [
  { name: 'own: flat', vs: full, fs: `${F}${head}void main() { gl_FragColor = vec4(vUv, 0.0, 1.0); }` },
  { name: 'own: sky and haze', vs: full, fs: `${F}${AIR_GLSL}${head}void main() { gl_FragColor = vec4(rudFog(vec3(0.3), vW, cameraPosition, 1.0) + rudSky(normalize(vW - cameraPosition)), 1.0); }` },
  { name: 'own: rudShade', vs: full, fs: `${F}${LIGHT_GLSL}${head}void main() { Surf s = rudSurf(vec3(0.3), normalize(vN)); gl_FragColor = vec4(rudShade(s, vW), 1.0); }` },
  { name: 'own: rudShade, lacquer', vs: full, fs: `${F}${LIGHT_GLSL}${head}void main() { Surf s = rudSurf(vec3(0.3), normalize(vN)); s.coat = 0.5 + vUv.x * 0.5; s.rough = 0.4; gl_FragColor = vec4(rudShade(s, vW), 1.0); }` },
  { name: 'own: rudShade, 6 array reads', vs: full, fs: `${F}${LIGHT_GLSL}uniform sampler2DArray tA, tB; ${head}void main() { vec4 a = texture(tA, vec3(vUv * 8.0, 1.0)), b = texture(tB, vec3(vUv * 8.0, 2.0)), c = texture(tA, vec3(vUv * 31.0, 3.0)), d = texture(tB, vec3(vUv * 31.0, 3.0)), e = texture(tA, vec3(vUv, 4.0)), g = texture(tB, vec3(vUv, 5.0)); Surf s = rudSurf(mix(a.rgb, c.rgb, e.a) * g.rgb, normalize(vN + (b.rgb + d.rgb - 1.0) * 0.4)); s.rough = b.a; s.ao = d.a; gl_FragColor = vec4(rudShade(s, vW), 1.0); }` },
  { name: 'own: depth only', vs: `${V}in vec3 position; void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`, fs: '#version 300 es\nvoid main() {}' },
].map((x) => ({ ...x, fill: x.name.includes('depth') ? undefined : fill }));
const old = process.argv.slice(2).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as { name: string; vs: string; fs: string }[]).filter((x) => !/PMREM/.test(x.name)).sort((a, b) => b.fs.length - a.fs.length).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 14)) === 0).map((x) => ({ ...x, name: `v2: ${x.name} ${Math.round(x.fs.length / 1024)}k` }));
const z = gzipSync(JSON.stringify([...own, ...old]), { level: 9 }); writeFileSync(new URL('programs.json.gz', import.meta.url), z); console.log(`${own.length} own, ${old.length} old, ${z.length} bytes:`, old.map((x) => x.name).join(', '));
