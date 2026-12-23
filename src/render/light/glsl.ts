/**
 * The shading language of the game. Two chunks:
 *   AIR_GLSL    rudSky(dir), rudFog(color, worldPos, camPos, density): sky and haze, for anything, vertex or fragment shader.
 *   LIGHT_GLSL  AIR_GLSL plus rudShade(): one complete surface - sun, shadow, sky light, reflections, clear coat, haze - in one call.
 * Uniforms: { ...LIGHT } (state.ts). Everything is world space, metres, linear HDR.
 */
export const AIR_GLSL = /* glsl */ `
#ifndef RUD_AIR
#define RUD_AIR
uniform vec3 uSunDir, uSunColor; uniform vec3 uSky[4]; uniform vec4 uAir;
#define RUD_SUN uSunDir
/** Radiance of the clear sky. Below the horizon: the horizon, dimmer. The sun disc itself is not in it. */
vec3 rudSky(vec3 d) {
  float h = max(d.y, 0.0), s = dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5)) * 0.5 + 0.5, s2 = s * s, g = max(dot(d, uSunDir), 0.0), g8 = g * g; g8 *= g8; g8 *= g8;
  vec3 hor = mix(uSky[1], uSky[2], s2 * s2), mid = mix(hor, uSky[0], 0.58), c = mix(hor, mix(mid, uSky[0], smoothstep(0.02, 0.8, h)), 1.0 - exp(-h * (7.5 - 2.5 * s)));
  float g64 = g8 * g8; g64 *= g64; g64 *= g64; c += uSky[3] * (g8 * 0.12 + g64 * 0.5);
  return c * mix(1.0, 0.7, smoothstep(0.0, -0.3, d.y));
}
/** Aerial perspective: what is far away takes on the colour of the sky behind it. density 1 = the light preset's own haze. */
vec3 rudFog(vec3 color, vec3 wp, vec3 cam, float density) {
  vec3 v = wp - cam; float dist = length(v); vec3 d = v / max(dist, 1e-3); float a = d.y / uAir.y;
  float od = uAir.x * density * exp(-max(cam.y, 0.0) / uAir.y) * (abs(a * dist) < 1e-3 ? dist : (1.0 - exp(-a * dist)) / a), f = 1.0 - exp(-max(od, 0.0));
  return mix(color, rudSky(normalize(vec3(d.x, max(d.y, 0.0), d.z))) * mix(0.55, 1.0, exp(min(d.y, 0.0) * 4.0)), clamp(f, 0.0, 1.0));
}
#endif
`;

export const LIGHT_GLSL = /* glsl */ `${AIR_GLSL}
#ifndef RUD_LIGHT
#define RUD_LIGHT
precision highp sampler3D; precision highp sampler2DShadow;
uniform vec3 uSH[9]; uniform samplerCube tEnv; uniform vec2 uEnv; uniform sampler3D tVolume; uniform vec3 uVolA, uVolB;
uniform sampler2DShadow tShadow; uniform mat4 uShadowM; uniform vec4 uShadowP;
/** A point of a surface. Start from rudSurf() and change what you know. */
struct Surf {
  vec3 albedo;   // base colour, linear. Asphalt 0.05-0.10, concrete 0.30-0.45, white paint 0.75
  vec3 normal;   // world space, unit
  float rough;   // 0.05 mirror .. 1 chalk
  float metal;   // 0 or 1
  float ao;      // 1 = open; from textures or vertices
  vec3 emit;     // light of its own (multiply lamps and windows by uAir.z)
  float coat;    // 0..1 clear lacquer on top (car paint)
};
Surf rudSurf(vec3 albedo, vec3 n) { return Surf(albedo, n, 0.8, 0.0, 1.0, vec3(0.0), 0.0); }
/** Irradiance of the open sky and the lit ground on a surface facing n. */
vec3 rudSH(vec3 n) { return max(uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * (n.x * n.y) + uSH[5] * (n.y * n.z) + uSH[6] * (3.0 * n.z * n.z - 1.0) + uSH[7] * (n.x * n.z) + uSH[8] * (n.x * n.x - n.y * n.y), 0.0); }
/** r = share of the sky this point sees, g = sunlit surroundings; (1, 0) in the open. */
vec2 rudOpen(vec3 wp, vec3 n) { vec3 q = (wp + n * 2.5) * uVolA + uVolB; vec3 e = abs(q - 0.5); return max(e.x, max(e.y, e.z)) > 0.5 ? vec2(1.0, 0.0) : texture(tVolume, q).rg; }
/** Light from everywhere but the sun. */
vec3 rudAmbient(vec3 wp, vec3 n) { vec2 o = rudOpen(wp, n); return rudSH(n) * o.r + uSunColor * vec3(0.30, 0.27, 0.24) * o.g; }
float rudIgn(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
/** 0 in the shadow of the sun, 1 in the light. */
float rudShadow(vec3 wp, vec3 n) {
  if (uShadowP.w < 0.5) return 1.0;
  vec4 q = uShadowM * vec4(wp + n * uShadowP.y, 1.0); vec3 p = q.xyz / q.w; vec2 e = abs(p.xy * 2.0 - 1.0); float edge = smoothstep(0.86, 0.99, max(e.x, e.y));
  if (edge >= 1.0 || p.z >= 1.0) return 1.0;
  float a = rudIgn(gl_FragCoord.xy) * 6.2831853, s = 0.0; vec2 t = vec2(cos(a), sin(a)) * uShadowP.x; p.z -= uShadowP.z;
  s += texture(tShadow, vec3(p.xy + t * 0.7, p.z)); s += texture(tShadow, vec3(p.xy + vec2(-t.y, t.x) * 1.2, p.z)); s += texture(tShadow, vec3(p.xy - t * 1.7, p.z)); s += texture(tShadow, vec3(p.xy + vec2(t.y, -t.x) * 2.2, p.z));
  return mix(s * 0.25, 1.0, edge);
}
/** What a mirror of this roughness shows in direction r. */
vec3 rudReflect(vec3 wp, vec3 r, float rough) { return textureLod(tEnv, r, sqrt(rough) * uEnv.y).rgb * uEnv.x; }
/** Reflectance of sky light, scale and offset for F0 (after Karis 2014). */
vec2 rudBrdf(float rough, float nv) { vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04); float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; return vec2(-1.04, 1.04) * a + r.zw; }
float rudGgx(float rough, float nh, float nl, float nv) { float a = max(rough * rough, 0.0025), a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0, k = a * 0.5; return a2 / (3.14159265 * d * d) * 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)); }
/** The whole surface, haze included. */
vec3 rudShade(Surf s, vec3 wp) {
  vec3 V = normalize(cameraPosition - wp), N = s.normal, H = normalize(V + uSunDir); float nv = max(dot(N, V), 1e-3), nl = max(dot(N, uSunDir), 0.0), vh = max(dot(V, H), 0.0);
  vec3 f0 = mix(vec3(0.04), s.albedo, s.metal), kd = s.albedo * (1.0 - s.metal), sun = uSunColor * (nl > 0.0 ? rudShadow(wp, N) : 0.0); vec2 open = rudOpen(wp, N);
  float fr = pow(1.0 - vh, 5.0), so = clamp(pow(nv + s.ao, exp2(-16.0 * s.rough - 1.0)) - 1.0 + s.ao, 0.0, 1.0) * mix(1.0, 0.35 + 0.65 * open.r, s.rough);
  vec3 c = kd * 0.3183099 * (sun * nl + (rudSH(N) * open.r + uSunColor * vec3(0.30, 0.27, 0.24) * open.g) * s.ao);
  c += sun * nl * min(rudGgx(s.rough, max(dot(N, H), 0.0), nl, nv), 60.0) * (f0 + (1.0 - f0) * fr);
  vec2 ab = rudBrdf(s.rough, nv); vec3 R = reflect(-V, N); c += rudReflect(wp, R, s.rough) * (f0 * ab.x + ab.y) * so;
  if (s.coat > 0.0) { float f = (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * s.coat; c = c * (1.0 - f) + rudReflect(wp, R, 0.04) * f * so + sun * nl * min(rudGgx(0.09, max(dot(N, H), 0.0), nl, nv), 400.0) * (0.04 + 0.96 * fr) * s.coat; }
  return rudFog(c + s.emit, wp, cameraPosition, 1.0);
}
#endif
`;
