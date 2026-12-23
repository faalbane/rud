/**
 * The shading language of the game:
 *   AIR_GLSL    rudSky(dir), rudFog(color, worldPos, camPos, density): sky and haze, for anything, vertex or fragment shader (rudHaze: without the air of the fall).
 *   LIGHT_GLSL  AIR_GLSL plus rudShade(): one complete surface - sun, shadow, sky light, bounce, explosions, reflections, clear coat, haze - in one call.
 *   CODE_GLSL   how colours are written to the opaque buffer; the engine puts it at the end of every shader of layer 0 (encode.ts).
 * Uniforms: { ...LIGHT } (state.ts). Everything is world space, metres, linear HDR.
 */
import { BLAST_GLSL } from '../fx3/lamps.ts';

export const AIR_GLSL = /* glsl */ `
#ifndef RUD_AIR
#define RUD_AIR
uniform vec3 uSunDir, uSunColor; uniform vec3 uSky[4]; uniform vec4 uAir, uVeil; uniform float uThin;
#define RUD_SUN uSunDir
/** Radiance of the clear sky. Below the horizon: the horizon, dimmer. The sun disc itself is not in it. */
vec3 rudSky(vec3 d) {
  float h = max(d.y, 0.0), s = dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5)) * 0.5 + 0.5, s2 = s * s, g = max(dot(d, uSunDir), 0.0), g8 = g * g; g8 *= g8; g8 *= g8;
  vec3 hor = mix(uSky[1], uSky[2], s2 * s2), mid = mix(hor, uSky[0], 0.58), c = mix(hor, mix(mid, uSky[0], smoothstep(0.02, 0.8, h)), 1.0 - exp(-h * (7.5 - 2.5 * s)));
  float g64 = g8 * g8; g64 *= g64; g64 *= g64; c += uSky[3] * (g8 * 0.12 + g64 * 0.5) + vec3(0.10, 0.062, 0.034) * (uAir.z * exp(-h * 9.0)); // the last: a town's lamps on its own haze
  return c * mix(1.0, 0.7, smoothstep(0.0, -0.3, d.y));
}
/** Aerial perspective: what is far away takes on the colour of the sky behind it. density 1 = the light preset's own haze. Beyond the town a map is folded up, every metre there stands for eight: so haze thickens with distance (as far as there is any: from high up that is the bottom of the way). Right at any height, up to the edge of space, where uThin takes it away. This is the air of the town alone; everybody but the Earth itself calls rudFog(). */
vec3 rudHaze(vec3 color, vec3 wp, vec3 cam, float density) {
  vec3 v = wp - cam; float dist = length(v); vec3 d = v / max(dist, 1e-3); float a = max(cam.y, 0.0) / uAir.y, b = max(a + v.y / uAir.y, -3.0); // heights of the two ends, in heights of the haze
  float od = uAir.x * density * dist * (abs(b - a) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a)) * (1.0 + min(dist, 3.0 * uAir.y / max(abs(d.y), 1e-4)) * 2.5e-4), f = 1.0 - exp(-max(od, 0.0)), flat_ = exp(min(d.y, 0.0) * 4.0); vec3 s = rudSky(normalize(vec3(d.x, max(d.y, 0.0), d.z)));
  return mix(color, mix(vec3(dot(s, vec3(0.3, 0.5, 0.2))), s, 0.5 + 0.5 * flat_) * mix(0.55, 1.0, flat_), clamp(f * mix(0.6, 1.0, flat_), 0.0, 1.0) * (1.0 - uThin)); // looking down there is less of it and it is paler: a blue veil over grass and roofs is teal
}
/** The same, and while the ship falls out of space also the air of the whole Earth between it and the ground (uVeil: light added, share swallowed; filled by the space package, zero at all other times). */
vec3 rudFog(vec3 color, vec3 wp, vec3 cam, float density) { vec3 c = rudHaze(color, wp, cam, density); float far_ = clamp(length(wp - cam) * 0.002 - 0.1, 0.0, 1.0); return c * (1.0 - uVeil.a * far_) + uVeil.rgb * far_; }
#endif
`;

/** Cumulus. Needs AIR_GLSL and LIGHT. */
export const CLOUD_GLSL = /* glsl */ `
#ifndef RUD_CLOUD
#define RUD_CLOUD
precision highp sampler3D; uniform sampler3D tCloud; uniform vec4 uCloudA, uCloudB;
/** Metres inside the rough shape of a cloud; negative in clear air: at least that far to the next one. */
float rudCloudIn(vec3 p) { return (textureLod(tCloud, vec3(p.xz * uCloudA.x + uCloudA.zw, clamp((p.y - uCloudB.x) * uCloudB.y, 0.016, 0.984)), 0.0).r - 0.5) * 320.0 + uCloudB.z; }
/** The clouds as a mirror shows them, without their depth. Premultiplied; seen from near the ground at xz = o. */
vec4 rudCloudFlat(vec2 o, vec3 d) {
  if (d.y < 0.03 || uCloudB.w < 0.5) return vec4(0.0); float t = (uCloudB.x + 90.0) / d.y, m = rudCloudIn(vec3(o.x + d.x * t, uCloudB.x + 90.0, o.y + d.z * t)), a = smoothstep(5.0, 60.0, m) * smoothstep(0.03, 0.12, d.y) * 0.95;
  vec3 lit = uSunColor * 0.26 + rudSky(vec3(0.0, 1.0, 0.0)) * 0.5, c = mix(lit, lit * 0.34, smoothstep(20.0, 140.0, m) * 0.8); return vec4(rudFog(c, vec3(d.x, 0.0, d.z) * t + vec3(0.0, uCloudB.x, 0.0), vec3(0.0), 0.4) * a, a);
}
#endif
`;

/** Ten bits per channel hold what the eye can tell apart, if they are spent the way the eye spends them. Averaging four samples of a pixel in this space gives smooth edges in front of the sky, which averaging light does not. */
export const CODE_GLSL = /* glsl */ `
#ifndef RUD_CODE
#define RUD_CODE
float rudGrain() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5; }
vec3 rudEncode(vec3 c) { c = min(max(c, 0.0), 500.0); return sqrt(c / (1.0 + c)) + rudGrain() / 1023.0; }
#endif
`;
export const DECODE_GLSL = /* glsl */ `vec3 rudDecode(vec3 e) { e = min(e, 0.999); e *= e; return e / (1.0 - e); }`;

/**
 * One read of the shadow map. Windows only: Direct3D's compiler flattens every branch around a read that needs derivatives, and is slow enough without that;
 * the map has a single level, so the read without them returns the same. Everywhere else the plain one, with which all measurements on real machines were made.
 */
const LIT = typeof navigator === 'object' && /Windows/.test(navigator.userAgent) ? 'textureGrad(tShadow, q, vec2(0.0), vec2(0.0))' : 'texture(tShadow, q)';
/** Sun, shadow, sky light and reflections one by one. Everything but the finished surface: env.ts hands this to materials that shade themselves. */
export const PARTS_GLSL = /* glsl */ `${AIR_GLSL}
#ifndef RUD_PARTS
#define RUD_PARTS
precision highp sampler3D; precision highp sampler2DArrayShadow;
uniform vec3 uSH[9]; uniform samplerCube tEnv, tStreet; uniform vec2 uEnv; uniform vec4 uStreet; uniform sampler3D tVolume; uniform highp sampler2D tTown; uniform vec3 uVolA, uVolB;
uniform sampler2DArrayShadow tShadow; uniform mat3 uShadowM; uniform vec4 uShadowC[2], uShadowD[2];
/** Irradiance of the open sky and the lit ground on a surface facing n. */
vec3 rudSH(vec3 n) { return max(uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * (n.x * n.y) + uSH[5] * (n.y * n.z) + uSH[6] * (3.0 * n.z * n.z - 1.0) + uSH[7] * (n.x * n.z) + uSH[8] * (n.x * n.x - n.y * n.y), 0.0); }

// ── the town: how much sky, how much bounced sun, which way it is open ──
/** x share of the sky, y sunlit surroundings, zw which way it is open. */
vec4 rudTown(vec3 wp, vec3 n) {
  vec3 q = (wp + n * 2.5) * uVolA + uVolB; vec2 e = abs(q.xz - 0.5); float k = max(e.x, e.y); if (k > 0.5 || q.y > 1.0) return vec4(1.0, 0.0, 0.0, 0.0);
  return mix(textureLod(tVolume, vec3(q.x, q.z, sqrt(max(q.y, 0.0))), 0.0), vec4(1.0, 0.0, 0.0, 0.0), smoothstep(0.46, 0.5, k));
}
/** The share a surface with this normal gets: a wall that faces the open side sees more of the sky than the one across the street. */
float rudShare(vec4 t, vec3 n) { return clamp(t.x + 0.785 * dot(t.zw, n.xz), 0.0, 1.0); }
/** r = share of the sky this point sees, g = sunlit surroundings; (1, 0) in the open. */
vec2 rudOpen(vec3 wp, vec3 n) { vec4 t = rudTown(wp, n); return vec2(rudShare(t, n), t.y); }
/** Colour of the light that comes back from walls and streets, as a share of the sun's. */
#define RUD_BOUNCE vec3(0.38, 0.33, 0.28)
/** What stands in the way of the sky is not black: walls in the shade send back a good third of what they get, and that again. In the evening they also send back what lamps and windows give, so a street is warm at the bottom while the roofs are blue. */
vec3 rudFill(vec3 n, float share, float sunlit) { return rudSH(n) * mix(0.36, 1.0, share) + uSunColor * RUD_BOUNCE * sunlit + vec3(0.55, 0.42, 0.24) * (uAir.z * (1.0 - share)); }
/** Light from everywhere but the sun. */
vec3 rudAmbient(vec3 wp, vec3 n) { vec2 o = rudOpen(wp, n); return rudFill(n, o.x, o.y); }

// ── the sun ──
/** Is it above the shadows? h = how far up they reach here, metres. Water counts as street, or the quays and its own waves would shade it; and open ground, which lies a hand's breadth above its own shadow when the sun is low, is in the light. */
float rudAbove(float y, float h, float soft) { return smoothstep(-soft, 0.3, max(y, 0.0) - h); }
/** Sun on a point of the town by the map of heights alone: one read, about 2 m soft, works in vertex shaders. Clouds included. */
float rudSunAt(vec3 wp) { vec2 q = wp.xz * uVolA.xz + uVolB.xz, e = abs(q - 0.5); vec4 t = textureLod(tTown, q, 0.0); return mix(1.0, rudAbove(wp.y, t.r, 1.5) * t.g, smoothstep(0.5, 0.47, max(e.x, e.y))); }
#define RUD_LIT(q) ${LIT}
/** One map: 3 x 3 texels under a tent, in four hardware-filtered reads (Castano 2013). t = texels from the centre, z = height towards the sun. (Depth is kept as a float on most cards, so nobody else cuts off what lies behind the map.) */
float rudPcf(int i, vec2 t, float z) {
  float half_ = uShadowC[i].w, px = 0.5 / half_, r = min((uShadowD[i].x - z) * uShadowD[i].y, 0.9999); vec2 u = t + half_, b = floor(u + 0.5), f = u + 0.5 - b; b -= 0.5;
  vec2 w0 = 3.0 - 2.0 * f, w1 = 1.0 + 2.0 * f, a = (b + (2.0 - f) / w0 - 1.0) * px, c = (b + f / w1 + 1.0) * px; float l = float(i);
  return (w0.x * w0.y * RUD_LIT(vec4(a, l, r)) + w1.x * w0.y * RUD_LIT(vec4(c.x, a.y, l, r)) + w0.x * w1.y * RUD_LIT(vec4(a.x, c.y, l, r)) + w1.x * w1.y * RUD_LIT(vec4(c, l, r))) * 0.0625;
}
/** 0 in the shadow of the sun, 1 in the light. The crisp map if the point lies in it, else the wide one, else the heights of the town. One map is read, not two that are blended: noise breaks up the borders between them. */
float rudShadow(vec3 wp, vec3 n) {
  vec2 q = (wp.xz + n.xz * 3.0) * uVolA.xz + uVolB.xz, e = abs(q - 0.5); vec4 h = textureLod(tTown, q, 0.0); float in_ = smoothstep(0.5, 0.47, max(e.x, e.y)), cloud = mix(1.0, h.g, in_);
  if (uShadowD[0].z < 0.5) return cloud;
  vec3 p = uShadowM * wp, m = uShadowM * n; m *= sqrt(max(1.0 - m.z * m.z, 0.0)) * 1.6 + 0.15; float k = 0.88 + 0.1 * fract(dot(fract(wp * 7.31), vec3(13.7, 17.1, 15.3))); int i = 0;
  vec3 a = p + m * uShadowD[0].w; a.xy = (a.xy - uShadowC[0].xy) * uShadowC[0].z;
  float rel = (uShadowD[0].x - a.z) * uShadowD[0].y; if (max(abs(a.x), abs(a.y)) > uShadowC[0].w * k || rel < 0.0 || rel > 1.0) { i = 1; /* beside the crisp box, or in front of it or behind it */ a = p + m * uShadowD[1].w; a.xy = (a.xy - uShadowC[1].xy) * uShadowC[1].z; if (uShadowD[1].z < 0.5 || max(abs(a.x), abs(a.y)) > uShadowC[1].w * k) return mix(1.0, rudAbove(wp.y, h.r, 1.0), in_) * cloud; }
  return rudPcf(i, a.xy, a.z) * cloud;
}

// ── reflections ──
/** What a mirror of this roughness shows in direction r. t = rudTown() of the place. */
vec3 rudMirror(vec3 wp, vec3 r, float rough, vec4 t) {
  float lod = sqrt(rough) * uEnv.y; vec3 d = wp - uStreet.xyz; float near = uStreet.w * smoothstep(75.0, 40.0, length(d)); vec3 c = vec3(0.0);
  if (near < 1.0) { // the sky, as far as the roofs leave any of it
    c = textureLod(tEnv, r, lod).rgb * uEnv.x; float roofs = 1.0 - t.x - dot(t.zw, normalize(r.xz + 1e-4)), w = 0.05 + 0.5 * rough;
    c = mix((max(uSH[0] - uSH[2] * r.z - uSH[3] * r.x, 0.0) * (0.35 + 0.65 * t.x) + uSunColor * t.y * 0.4) * 0.09, c, smoothstep(roofs - w, roofs + w, abs(r.y) + 0.02));
  }
  if (near > 0.0) { float b = dot(d, r), k = -b + sqrt(max(b * b + 1600.0 - dot(d, d), 1.0)); c = mix(c, textureLod(tStreet, d + r * k, lod).rgb, near); } // seen from where the picture was taken, on a ball of 40 m
  return c;
}
vec3 rudReflect(vec3 wp, vec3 r, float rough) { return rudMirror(wp, r, rough, rudTown(wp, vec3(0.0))); }
/** Reflectance of sky light, scale and offset for F0 (after Karis 2014). */
vec2 rudBrdf(float rough, float nv) { vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04); float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; return vec2(-1.04, 1.04) * a + r.zw; }
float rudGgx(float rough, float nh, float nl, float nv) { float a = max(rough * rough, 0.0025), a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0, k = a * 0.5; return a2 / (3.14159265 * d * d) * 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)); }

#endif
`;

export const LIGHT_GLSL = /* glsl */ `${PARTS_GLSL}${BLAST_GLSL}
#ifndef RUD_LIGHT
#define RUD_LIGHT
/** Even noise per pixel (Jimenez 2014), for whatever is dithered instead of blended. */
float rudIgn(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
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
/** Shadow a surface throws on itself (relief, ledges too small for the shadow map): set it before the call, 1 = none. */
float rudSelf = 1.0;
/** The whole surface, haze included. */
vec3 rudShade(Surf s, vec3 wp) {
  vec3 V = normalize(cameraPosition - wp), N = s.normal, H = normalize(V + uSunDir); float nv = clamp(dot(N, V), 1e-3, 1.0), nl = max(dot(N, uSunDir), 0.0), nh = clamp(dot(N, H), 0.0, 1.0), vh = clamp(dot(V, H), 0.0, 1.0);
  vec3 f0 = mix(vec3(0.04), s.albedo, s.metal), kd = s.albedo * (1.0 - s.metal), sun = nl > 0.0 ? uSunColor * (nl * rudSelf * rudShadow(wp, N)) : vec3(0.0); vec4 t = rudTown(wp, N); float open = rudShare(t, N), fr = pow(1.0 - vh, 5.0);
  // Crevices of bright things are lit by the thing itself (Jimenez 2016); reflections die out in them, rough ones first (Lagarde 2014).
  vec3 ao = max(vec3(s.ao), ((s.ao * (2.0404 * s.albedo - 0.3324) + (-4.7951 * s.albedo + 0.6417)) * s.ao + (2.7552 * s.albedo + 0.6903)) * s.ao);
  float so = clamp(pow(nv + s.ao, exp2(-16.0 * s.rough - 1.0)) - 1.0 + s.ao, 0.0, 1.0);
  vec3 fill = rudFill(N, open, t.y), c = kd * 0.3183099 * (sun + fill * ao + rudBlast(wp, N)) + sun * min(rudGgx(s.rough, nh, nl, nv), 60.0) * (f0 + (1.0 - f0) * fr);
  // One look into the mirror: with lacquer it is the lacquer that shows it, and the paint below, dull as it is, only its average.
  vec2 ab = rudBrdf(s.rough, nv); vec3 own = f0 * ab.x + ab.y; float f = (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * s.coat;
  c = (c + fill * own * (0.3183099 * s.coat * so)) * (1.0 - f) + rudMirror(wp, reflect(-V, N), mix(s.rough, 0.03, s.coat), t) * (own * (1.0 - s.coat) + f) * so + sun * min(rudGgx(0.08, nh, nl, nv), 400.0) * (0.04 + 0.96 * fr) * s.coat;
  return rudFog(c + s.emit, wp, cameraPosition, 1.0);
}
#endif
`;
