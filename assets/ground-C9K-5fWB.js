import{n as e}from"./rolldown-runtime-BLXQ4ufn.js";import{on as t,rt as n}from"./game-Da1kRAsZ.js";var r=e({ALBEDO_GLSL:()=>o,GROUND:()=>a,GROUND_GLSL:()=>s}),i=new n(new Uint8Array([92,92,78,128]),1,1);i.needsUpdate=!0;var a={tGroundNear:{value:i},tGroundWide:{value:i},uGroundNear:{value:new t(1,.5,-1,.5)},uGroundWide:{value:new t(1,.5,-1,.5)},uGroundAt:{value:new t(1e-6,0,.6,.8)},uGroundK:{value:new t(0,1,1,1)}},o=`
vec3 rudAlbedo(vec3 c) { return c * 2.5 / (1.0 + 1.55 * c); }
/** Longitude and latitude from the place, radians, of a point q = (east, north, up) from it in radii of the Earth. Exact, and exact to a metre close by. lat = sine, cosine of the place's latitude. */
vec2 rudAway(vec3 q, vec2 lat) {
  float x = (1.0 + q.z) * lat.y - q.y * lat.x, t = q.x / x, s = q.y - lat.x * q.x * q.x / (sqrt(x * x + q.x * q.x) + x);
  return vec2(t * (1.0 - t * t * (0.3333333 - 0.2 * t * t)), s * (1.0 + s * s * (0.1666667 + 0.075 * s * s)));
}
/** 1 inside a picture, fading over the outer 8 %. */
float rudInside(vec2 w) { vec2 a = min(w, 1.0 - w); return smoothstep(0.0, 0.08, min(a.x, a.y)); }
/** How much of a spot is streets and houses: whatever grows is green, and the coarser the picture (kilometres per pixel), the more green is mixed into every town. */
float rudBuilt(vec3 c, float km) { float s = 0.13 * smoothstep(0.02, 0.1, km) + 0.17 * smoothstep(0.1, 0.8, km); return mix(smoothstep(0.62 + s, 0.38 + s, 1.0 - min(c.r, min(c.g, c.b)) / max(max(c.r, max(c.g, c.b)), 1e-4)), 1.0, smoothstep(0.8, 3.0, km)); }
float rudDice(vec2 i) { return fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453); }
/** The lamps of a town at a point of it, game metres: quarters whose streets are turned against each other, main roads between them, a few bright blocks, no two streets alike. What is finer than a pixel is there as its mean. dx, dy = how p changes from pixel to pixel. Light of its own: times uAir.z. */
vec3 rudLamps(vec2 p, vec2 dx, vec2 dy) {
  p += vec2(64.0, 52.0) * sin(p.yx / vec2(270.0, 340.0) + vec2(1.3, 4.1)); vec2 c = p / vec2(760.0, 540.0); c.x += 0.5 * mod(floor(c.y), 2.0);
  vec2 e = (0.5 - abs(fract(c) - 0.5)) * vec2(760.0, 540.0); float h = rudDice(floor(c)), a = h * 1.5708, k = fract(h * 57.31), w = mix(46.0, 82.0, k); mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 q = m * p, f = abs(m * dx) + abs(m * dy), b = clamp(f, vec2(3.5), vec2(w * 0.5)), i = floor(q / w), j = floor(q / w + 0.5), on = 3.5 / b * smoothstep(b, vec2(0.0), (0.5 - abs(fract(q / w) - 0.5)) * w) * (0.15 + 1.7 * vec2(rudDice(vec2(j.x, i.y) + h * 9.0), rudDice(vec2(i.x, j.y) + h * 23.0))); float g = max(f.x, f.y), far_ = smoothstep(0.35, 0.9, g / w), r = clamp(g, 5.0, 270.0);
  return 0.16 * (vec3(1.0, 0.58, 0.25) * mix(on.x + on.y, 7.0 / w, far_) * (0.5 + 0.9 * k) + vec3(1.0, 0.68, 0.36) * mix(5.0 / r * smoothstep(r, 0.0, min(e.x, e.y)), 0.016, smoothstep(100.0, 270.0, g)) + vec3(1.0, 0.82, 0.58) * mix(0.03 + 0.34 * smoothstep(0.80, 1.0, rudDice(i + h * 40.0)), 0.064, far_));
}
`,s=`
#ifndef RUD_GROUND
#define RUD_GROUND
uniform sampler2D tGroundNear, tGroundWide; uniform vec4 uGroundNear, uGroundWide, uGroundAt, uGroundK;${o}
/** rgb = albedo, a = game metres to the shoreline, land positive (saturates). Two reads. */
vec4 rudGroundAt(vec2 p) {
  vec2 o = vec2(p.x * uGroundAt.x - p.y * uGroundAt.y, -p.x * uGroundAt.y - p.y * uGroundAt.x), m = rudAway(vec3(o, -0.5 * dot(o, o)), uGroundAt.zw), a = m * uGroundNear.xz + uGroundNear.yw, b = m * uGroundWide.xz + uGroundWide.yw;
  vec4 n = texture2D(tGroundNear, a), w = texture2D(tGroundWide, b); n.a = (n.a * 255.0 - 128.0) * uGroundK.y; w.a = (w.a * 255.0 - 128.0) * uGroundK.w;
  vec4 c = mix(w, n, uGroundK.x * rudInside(a)); return vec4(rudAlbedo(c.rgb), c.a);
}
vec3 rudGround(vec2 p) { return rudGroundAt(p).rgb; }
float rudGroundShore(vec2 p) { return rudGroundAt(p).a; }
#endif
`;export{a as n,r,o as t};