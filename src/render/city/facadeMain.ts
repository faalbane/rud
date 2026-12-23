/** GLSL: composition of each building style, roofs and broken cross-sections, plus the entry point rudShade(). */
import { ART_GLSL } from './structTextures.ts';

export const FACADE_MAIN = /* glsl */ `
${ART_GLSL}
#define ON(set, bit) ((((set) >> (bit)) & 1) == 1)
vec2 slopeN; // facade-plane drift per metre of depth
/** What gets drawn on this face: a style, but container lids and glasshouse roofs look like their walls, and a ship is a house from the second deck up. */
const int WALL = 1, SEATS = 32, ROAD = 33, ROOF = 34, UNDER = 35;
int gForm;
/** Notes from the first half of a facade (…A) to the second (…B); in between, rudShade() has worked out everything that is asked for in q…: the wall, damage, broken panes, what is behind them. */
vec3 gWall, gLook, nRev, nMetal; vec4 nLuck; vec2 nFin, nPane, nSize, nAsk, gBroke; float nOpen, nGlass, nInner, nReveal, nSpan, nBars, nMix; bool nGnd, nClere;
/** A pane that a blast may have cracked: position in it and its size in metres, its luck, where on the wall it hangs. */
void askBroken(vec2 at, vec2 size, vec4 luck, vec2 uv) { nPane = at; nSize = size; nLuck = luck; nAsk = uv; }

/** Punched windows / strips / shopfronts in a solid wall: concrete, brick, deco, brutalist, retail, house, superstructures. */
void wallA() {
  vec4 a = P(4), b = P(5), m = P(6), g = P(7), c8 = P(8), c9 = P(9);
  float bay = gCw / (gFace < 2 ? a.x : a.y), fh = gSz.y / a.z, gh = a.w, y = gUV.y, rv = b.w, mx = b.x, sill = b.y, head = b.z, mullx = m.x, mully = m.y, fw = m.z;
  int kind = int(m.w), gk = int(g.w); bool gnd = nGnd, deco = gStyle == 3, blank = false; float h0 = 0.0;
  if (gnd) {
    fh = gh; if (gk == 1) { bay = gCw / max(1.0, floor(gCw / 4.2)); mx = 0.24; sill = 0.42; head = fh - 3.35; rv = 0.35; mullx = 3.0; mully = 0.76; fw = 0.06; }
    else { bay = gCw / max(1.0, floor(gCw / 3.6)); mx = 0.5; sill = 0.2; head = 0.9; rv = 0.7; mullx = 2.0; mully = 0.6; fw = 0.07; }
  } else if (gStyle == 5 && y < gSz.y) blank = true;
  float V = y / fh, U = gUV.x / bay; vec2 w = gFp / vec2(bay, fh), sh = slopeN * rv / vec2(bay, fh);
  float x0 = mx / bay, x1 = 1.0 - x0, y0 = sill / fh, y1 = 1.0 - head / fh;
  float col = pulse(U, x0, x1, w.x), open = blank ? 0.0 : col * pulse(V, y0, y1, w.y);
  float gx = pulse(U, max(x0, x0 - sh.x), min(x1, x1 - sh.x), w.x), gy = pulse(V, max(y0, y0 - sh.y), min(y1, y1 - sh.y), w.y), glass = blank ? 0.0 : gx * gy;
  float reveal = max(open - glass, 0.0);
  // solid parts
  vec3 wall = gWall;
  if (deco && !gnd) { // recessed bronze spandrels between continuous piers
    float rec = pulse(U, max(x0, x0 - sh.x), min(x1, x1 - sh.x), w.x), sp = rec * (1.0 - pulse(V, y0, y1, w.y)), z = abs(fract(U) - 0.5) * 3.2 + fract(V / max(y0 + 1.0 - y1, 0.1) + 0.2) * 1.0;
    vec3 br = mix(c9.rgb, vec3(0.42, 0.27, 0.10), 0.35) * (0.55 + 0.6 * pulse(z * 2.0, 0.0, 0.5, max(w.x * 8.0, w.y * 5.0)));
    wall = mix(wall, br, sp); S.rough = mix(S.rough, 0.45, sp); S.metal = 0.5 * sp; S.sun *= 1.0 - 0.55 * sp; S.ao *= 1.0 - 0.35 * sp;
    wall *= 1.0 - 0.5 * (col - rec); // pier flank
    wall *= 0.86 + 0.28 * pulse(U, 0.0, 0.06, w.x) + 0.2 * pulse(U, 0.94, 1.0, w.x);
  } else if (!blank) {
    float trim = pulse(U, x0 - 0.10 / bay, x1 + 0.10 / bay, w.x) * (1.0 - open), ti = max(0.0, 1.0 - 2.0 * h0);
    float lin = trim * pulse(V, y1, y1 + 0.24 / fh, w.y) * ti, sl = trim * pulse(V, y0 - 0.13 / fh, y0, w.y) * ti, under = trim * pulse(V, y0 - 0.75 / fh, y0 - 0.13 / fh, w.y);
    if (kind == 1 || kind == 5) { vec3 st = kind == 5 ? vec3(0.78, 0.77, 0.74) : vec3(0.52, 0.47, 0.40); wall = mix(wall, st, lin); wall = mix(wall, st * 1.12, sl); if (kind == 5) { float jamb = pulse(U, x0 - 0.1 / bay, x0, w.x) + pulse(U, x1, x1 + 0.1 / bay, w.x); wall = mix(wall, st, jamb * pulse(V, y0, y1, w.y)); } }
    else if (kind != 3) wall = mix(wall, wall * 1.16, sl);
    wall *= 1.0 - under * 0.30 * smoothstep(0.3, 0.8, noiseAt(gUV * vec2(0.5, 0.02)).g);
    S.h += sl * 0.05;
  }
  if (gStyle == 4 && !gnd) { float fin = lines(U, 0.09, w.x); wall *= 0.8 + 0.3 * fin; }
  if (blank) { float cop = pulse(y / gh, 1.0, 1.0, 1.0); wall *= 1.0 - 0.25 * span(y, gh, gh + 0.5, gFp.y); }
  // recess walls: sill catches the sky, soffit is dark
  float dn = step(slopeN.y, 0.0); vec3 rev = wall * mix(0.42, 1.05, dn * (1.0 - gy));
  // glass plane, seen in parallax through the opening
  vec2 q = vec2(fract(U) + sh.x, fract(V) + sh.y), id = floor(vec2(U, V)); q = clamp(q, vec2(x0, y0), vec2(x1, y1));
  vec2 pq = (q - vec2(x0, y0)) / vec2(x1 - x0, y1 - y0), ps = vec2((x1 - x0) * bay, (y1 - y0) * fh), pw = gFp / ps;
  float fx = fw / ps.x, fy = fw / ps.y;
  float inner = span(pq.x, fx, 1.0 - fx, pw.x) * span(pq.y, fy, 1.0 - fy, pw.y);
  if (mullx > 1.0) inner *= 1.0 - lines(pq.x * mullx, 0.36 * fx * mullx, pw.x * mullx) * span(pq.x, 0.5 / mullx, 1.0 - 0.5 / mullx, pw.x);
  if (mully > 1.0) inner *= 1.0 - lines(pq.y * mully, 0.36 * fy * mully, pw.y * mully) * span(pq.y, 0.5 / mully, 1.0 - 0.5 / mully, pw.y);
  else if (mully > 0.0) inner *= 1.0 - span(pq.y, mully - 0.5 * fy, mully + 0.5 * fy, pw.y);
  vec4 r = hh4(int(id.x), int(id.y) + (gnd ? 500 : 0), gSid * 8 + gFace);
  askBroken(pq * ps, ps, r, (id + 0.5) * vec2(bay, fh)); vec2 rp = vec2(q.x * bay, q.y * fh);
  if (gnd && gk != 3) askShop(rp, vec3(bay, fh, 5.5), id, gk);
  else { vec4 wt = winTex(vec2(U, V), w); float lit = (g.y < 0.5 ? wt.r : wt.g) * g.z; if (g.y > 0.5) wt.b = 0.18 + 0.5 * wt.b * wt.b; askPane(rp, vec3(bay, fh - 0.25, 4.2 + 2.0 * r.z), id + (gnd ? 77.0 : 0.0), wt, lit, g.x, c8.rgb, 0.016); }
  gWall = wall; nRev = rev; nOpen = open; nGlass = glass; nInner = inner; nReveal = reveal;
}
void wallB() {
  int gk = int(P(7).w); float rv = P(5).w, open = nOpen, glass = nGlass, reveal = nReveal, white = gBroke.x * (1.0 - gBroke.y); vec3 rad = gLook; if (nGnd && gk != 3) rad *= 1.0 - 0.8 * gBroke.y;
  float gl = glass * nInner, frame = glass - gl; rad = mix(rad, milky(rad), white); vec3 fcol = int(P(6).w) == 5 ? vec3(0.72) : nGnd ? vec3(0.045) : P(9).rgb;
  // night lamp pools on the pavement wall
  vec3 alb = gWall * (1.0 - open) + nRev * reveal + fcol * frame + mix(vec3(0.012), vec3(0.62, 0.70, 0.72), white) * gl;
  S.emi += rad * gl; S.alb = alb; float gg = gl;
  S.rough = mix(S.rough, mix(0.07, 0.55, white), gg); S.metal *= 1.0 - open; S.env *= 1.0 - gg * (1.0 - white); gWin = open; S.n = normalize(mix(vec3(0.0, 0.0, 1.0), S.n, gg)); S.h -= open * min(rv, 0.05);
  S.ao *= 1.0 - 0.45 * reveal; S.sun *= 1.0 - 0.8 * reveal - 0.35 * frame;
  if (nGnd && gk == 1) S.emi += alb * lampColor(nLuck.y) * 0.5 * exp(-abs(gUV.y - 3.7) * 1.4) * (1.0 - glass) * mains(0.3, 0.0);
}

/** Curtain wall: coated panes, spandrel shadow boxes and projecting mullions; five flavours by gVar. */
void curtainA() {
  vec4 a = P(4), b = P(5), m = P(6), g = P(7), c8 = P(8), c9 = P(9);
  float mod1 = gCw / (gFace < 2 ? a.x : a.y), fh = gSz.y / a.z, y = gUV.y; bool lobby = y < a.w;
  float U = gUV.x / mod1, V = y / fh, wx = gFp.x / mod1, wy = gFp.y / fh, sp = b.y / fh; vec3 metal = c9.rgb;
  if (lobby) { mod1 = gCw / 2.0; U = gUV.x / mod1; wx = gFp.x / mod1; fh = a.w; V = y / fh; wy = gFp.y / fh; sp = 0.0; }
  vec2 fin = fins(U, 0.5 * m.z / mod1, lobby ? 0.3 : c8.w, mod1, slopeN.x, wx);
  float span0 = pulse(V, 0.0, sp, wy), tr = lines(V, 0.032 / fh, wy) + lines(V - sp, 0.026 / fh, wy);
  if (lobby) tr = lines(V * 2.0, 0.04 / fh, wy * 2.0);
  vec2 id = floor(vec2(U, V)); vec4 r = hh4(int(id.x), int(id.y), gSid * 8 + gFace); askBroken(vec2(fract(U) * mod1, fract(V) * fh), vec2(mod1, fh), r, (id + 0.5) * vec2(mod1, fh));
  if (lobby) askShop(fract(vec2(U, V)) * vec2(mod1, fh), vec3(mod1, fh, 7.5), id, 2);
  else {
    vec4 wt = winTex(vec2(U, V), vec2(wx, wy)); float rm = 3.0; vec2 rp = vec2(fract(U / rm) * rm * mod1, fract(V) * fh);
    // whole rooms share light: sample the texel of the room, not the pane
    vec4 rt = winTex(vec2(U, V) / vec2(rm, 1.0), vec2(wx / rm, wy)); float lit = mix(rt.r, wt.r, 0.35) * g.z; wt.b = rt.b;
    askPane(rp, vec3(rm * mod1, fh - 0.15, 5.0 + 2.0 * r.z), id, wt, lit * (1.0 - span0), g.x, c8.rgb, 0.011);
  }
  nGnd = lobby; nMetal = metal; nFin = fin; nSpan = span0; nBars = tr; nOpen = lines(U, 0.01, wx);
}
void curtainB() {
  bool lobby = nGnd; vec3 metal = nMetal, rad = gLook; vec2 fin = nFin; float span0 = nSpan, tr = nBars, y = gUV.y, broken = gBroke.y, white = gBroke.x * (1.0 - gBroke.y);
  if (lobby) rad *= mix(1.0, 0.12, broken); else rad += (P(8).rgb * 0.10 + 0.006) * span0 * 0.25; // spandrel: same coat, dull back panel
  rad = mix(rad, milky(rad), white);
  float solid = 0.0; vec3 alb = mix(vec3(0.012), vec3(0.62, 0.72, 0.75), white); alb = mix(alb, vec3(0.34, 0.31, 0.24) * (0.5 + 0.6 * noiseAt(gUV * 0.4).g), broken * span0); gWin = 1.0; // behind a lost spandrel: insulation
  if (gVar == 2 && !lobby) { solid = span0; alb = mix(alb, metal * (0.85 + 0.3 * nLuck.x) * (1.0 - 0.5 * nOpen), solid); }
  if (gVar == 3) { // white megaframe every structural bay
    float fr = max(lines(gUV.x / gCw, 0.055, gFp.x / gCw), lines(y / gSz.y, 0.055, gFp.y / gSz.y)); vec2 dd = fins(gUV.x / gCw, 0.055, 0.5, gCw, slopeN.x, gFp.x / gCw); solid = max(max(solid, fr), dd.x); alb = mix(alb, metal * (0.8 + 0.3 * noiseAt(gUV * 0.05).r), solid); fin *= 0.35; S.ao *= 1.0 - 0.3 * dd.y;
    rad *= 1.0 - 0.6 * dd.y;
  }
  float lineCov = clamp(tr, 0.0, 1.0) * (1.0 - fin.x) * (1.0 - fin.y), cov = clamp(fin.x + fin.y + lineCov, 0.0, 1.0) * (1.0 - solid);
  vec3 mcol = (metal * fin.x + metal * 0.55 * fin.y + metal * 0.7 * lineCov) / max(fin.x + fin.y + lineCov, 1e-3);
  S.emi += rad * (1.0 - cov) * (1.0 - solid); S.alb = mix(alb, mcol, cov); S.rough = mix(mix(mix(0.06, 0.5, max(white, broken)), 0.4, solid), 0.35, cov); S.metal = 0.5 * cov + 0.4 * solid; S.env *= max(max(cov, solid), white); S.h += fin.x * 0.04;
  S.n = normalize(mix(S.n, vec3(0.0, 0.0, 1.0), max(cov, solid)));
  S.n = normalize(S.n + vec3(fin.y * -sign(slopeN.x) * 0.9, 0.0, 0.0));
}

void warehouseA() {
  float y = gUV.y, cx = gUV.x / gCw, wx = gFp.x / gCw; int gk = int(P(7).w); vec3 c9 = P(9).rgb;
  vec3 wall = gWall; vec4 r = hh4(gC.x, gC.z, gSid * 8 + gFace); vec3 alb = wall;
  alb = mix(alb, vec3(0.33, 0.32, 0.31) * (0.8 + 0.4 * noiseAt(gUV * 0.08).r), 1.0 - smoothstep(0.9 - gFp.y, 0.9 + gFp.y, y)); // block plinth
  alb = mix(alb, c9, span(y, gDim.y - 1.5, gDim.y - 0.5, gFp.y) * 0.8);
  if (gC.y == 0 && gk == 3 && r.x < 0.72) { // dock door
    float f = fract(cx) * gCw, x0 = gCw * 0.5 - 1.9, x1 = gCw * 0.5 + 1.9, rv = 0.35;
    float o = span(f, x0, x1, gFp.x) * span(y, 0.15, 4.3, gFp.y), up = r.y < 0.22 ? 2.6 : 0.0;
    float in1 = span(f + slopeN.x * rv, x0, x1, gFp.x) * span(y + slopeN.y * rv, 0.15, 4.3, gFp.y) * o, frm = span(f, x0 - 0.25, x1 + 0.25, gFp.x) * span(y, 0.0, 4.6, gFp.y) - o;
    alb = mix(alb, vec3(0.62, 0.50, 0.08) * (0.4 + 0.8 * pulse((f + y) * 1.2, 0.0, 0.5, (gFp.x + gFp.y) * 1.2)), frm);
    vec3 dr = mix(vec3(0.50, 0.51, 0.52), c9, 0.3) * (0.72 + 0.4 * pulse(y / 0.30, 0.1, 0.9, gFp.y / 0.30)); float shut = step(up, y);
    askRoom(vec2(f - x0 + 1.0, y), vec3(5.8, 5.0, 9.0), r);
    alb = mix(alb, alb * 0.3, o - in1); alb = mix(alb, dr, in1 * shut); nMix = in1 * (1.0 - shut);
    S.emi += lampColor(0.1) * 6.0 * span(f, gCw * 0.5 - 0.25, gCw * 0.5 + 0.25, gFp.x) * span(y, 5.0, 5.2, gFp.y) * mains(r.z, 0.0);
    float cone = exp(-abs(f - gCw * 0.5) * 0.7) * smoothstep(5.2, 4.9, y) * smoothstep(0.0, 5.0, y); S.emi += alb * lampColor(0.1) * 1.1 * cone * mains(r.z, 0.0);
    S.h -= o * 0.05;
  } else if (gVar == 2) { // turbine hall: one tall window per bay, the big shaft turning behind it
    float W = gCw * 0.5, x = fract(gUV.x / W) * W, x0 = W * 0.17, x1 = W * 0.83, y0 = 2.2, y1 = gDim.y - 2.6; vec2 c = vec2(x - W * 0.5, y - (y1 - 1.1)); float arch = y > y1 - 1.1 ? 1.0 - smoothstep(W * 0.33 - gFp.x, W * 0.33 + gFp.x, length(c)) : span(x, x0, x1, gFp.x), o = arch * step(y0, y);
    float fr = max(lines((x - x0) / 0.62, 0.05, gFp.x / 0.62), lines((y - y0) / 0.95, 0.04, gFp.y / 0.95)); vec2 id = vec2(floor(gUV.x / W), floor(y / 0.95)); vec4 q = hh4(int(floor((x - x0) / 0.62)) + int(id.x) * 9, int(id.y), gSid * 8 + gFace); float on = mains(0.3, 0.0), iz = 1.0 / max(-gRd.z, 0.08);
    vec2 t = gUV + gRd.xy * iz * 5.0; vec3 e = vec3(1.0, 0.82, 0.55) * (0.35 + 0.75 * clamp(t.y / gDim.y, 0.0, 1.0)); float cas = length(vec2(fract(t.x / 13.0) * 13.0 - 6.5, t.y - 3.6) * vec2(0.55, 1.0)); if (cas < 3.1) e = mix(vec3(0.10, 0.34, 0.32), vec3(0.55, 0.42, 0.05), lines(t.x / 2.2, 0.06, 0.05)) * (0.4 + 0.9 * smoothstep(3.1, 0.6, length(vec2(cas * 0.6, 4.6 - t.y)))); e = mix(e, vec3(0.05), lines(t.y / 3.4 - 0.1, 0.03, 0.03) * 0.8);
    askBroken(vec2(fract((x - x0) / 0.62) * 0.62, fract((y - y0) / 0.95) * 0.95), vec2(0.62, 0.95), q, gUV); float gl = o * (1.0 - fr); askMirror(reflect(gRd, normalize(vec3((q.xy - 0.5) * 0.03, 1.0))));
    alb = mix(alb, vec3(0.70, 0.67, 0.60), clamp(span(x, x0 - 0.3, x1 + 0.3, gFp.x) * span(y, y0 - 0.35, y1 + 0.25, gFp.y) - o, 0.0, 1.0)); alb = mix(alb, vec3(0.05), o * fr); gWin = o; nGlass = gl; nRev = e * on * 1.15;
    S.rough = mix(S.rough, 0.1, gl); S.env *= 1.0 - gl;
  } else { // clerestory strip high in every level
    float cy = y - float(gC.y) * gSz.y, o = span(cy, gSz.y - 2.9, gSz.y - 1.8, gFp.y), U = gUV.x / 1.25; float pn = 1.0 - lines(U, 0.03, gFp.x / 1.25);
    vec4 wt = winTex(vec2(U, float(gC.y)), vec2(gFp.x / 1.25, 0.2)); askPane(vec2(fract(cx) * gCw, cy), vec3(gCw, gSz.y, 9.0), vec2(floor(U), gC.y), wt, 0.25 + 0.6 * wt.r, 0.05, vec3(0.4), 0.02); nLuck = r; nClere = true;
    if (gVar == 1) { // data hall: louvres and rows of status LEDs
      float lv = span(cy, 1.6, gSz.y - 1.2, gFp.y) * span(fract(cx), 0.1, 0.9, wx); alb = mix(alb, vec3(0.10, 0.11, 0.12) * (0.5 + pulse(cy / 0.24, 0.0, 0.5, gFp.y / 0.24)), lv);
      vec2 g = vec2(gUV.x / 0.42, cy / 0.72); float led = pulse(g.x, 0.42, 0.6, gFp.x / 0.42) * pulse(g.y, 0.4, 0.5, gFp.y / 0.72); vec4 k = winTex(g, gFp / vec2(0.42, 0.72));
      S.emi += mix(vec3(0.1, 0.5, 1.0), vec3(0.2, 1.0, 0.5), step(0.8, k.a)) * led * lv * (0.3 + k.g) * (0.6 + 0.4 * sin(uT * 7.0 * k.a + k.r * 40.0)) * 5.0 * mains(k.a, 0.0); S.rough = 0.5;
    } else { float gl = o * pn; alb = mix(alb, vec3(0.02), gl); nMix = gl; S.rough = mix(S.rough, 0.1, gl); S.env *= 1.0 - gl; gWin = o; }
  }
  S.alb = alb;
}
/** Turbine hall and glasshouse: nRev shines, nGlass of it is glass, the city lies on top. */
void hallB() {
  float c1 = 1.0 - clamp(-gRd.z, 0.0, 1.0), F = (0.05 + 0.95 * c1 * c1 * c1 * c1 * c1) * (1.0 - gBroke.y), gl = nGlass, white = gBroke.x * (1.0 - gBroke.y); bool green = gForm == 17;
  S.emi += (nRev * (green ? 1.0 : 1.0 - 0.7 * white) * (1.0 - F) + gLook * F) * gl * (green ? 1.0 - 0.75 * white : 1.0); if (green) S.emi += milky(vec3(0.3, 0.25, 0.2)) * white * gl * 0.7;
  S.alb = mix(S.alb, mix(vec3(0.02), vec3(0.62, 0.70, 0.72), green ? white : gBroke.x), gl);
}

void parkingFacade() {
  float fh = gSz.y * 0.5, V = gUV.y / fh, fy = fract(V) * fh, f = fract(gUV.x / gCw) * gCw; int fl = int(floor(V)); vec3 conc = gWall;
  float up = 1.05, open = pulse(V, up / fh, 1.0 - 0.28 / fh, gFp.y / fh), post = lines(gUV.x / gCw, 0.26 / gCw, gFp.x / gCw); open *= 1.0 - post;
  vec3 d = vec3(gRd.xy, -gRd.z), inv = 1.0 / max(abs(d), 1e-3); float ceilY = fh - 0.28, t = min(d.y > 0.0 ? (ceilY - fy) * inv.y : fy * inv.y, 26.0 * inv.z); vec3 q = vec3(gUV.x, fy, 0.0) + d * t;
  float on = mains(hh(int(q.x / 8.0), fl, gSid), 0.0); vec3 lamp = vec3(0.86, 0.95, 1.0) * on; float haze = exp(-t * 0.035);
  vec2 lp = vec2(q.x / 4.0, (q.z - 1.5) / 6.5), lw = vec2(max(gFp.x, 0.02) * 2.0 / 4.0, 0.05); float tube = pulse(lp.x, 0.12, 0.88, lw.x) * pulse(lp.y, 0.47, 0.53, lw.y), pool = 0.35 + 0.65 * (1.0 - smoothstep(0.0, 0.5, abs(fract(lp.y) - 0.5)));
  vec3 c; if (t >= 25.9 * inv.z) c = vec3(0.05) * lamp; else if (d.y > 0.0) c = lamp * (tube * 9.0 + 0.16 * pool); else c = lamp * 0.26 * pool;
  for (int k = 0; k < 2; k++) { // parked cars, then columns
    float tz = (k == 0 ? 1.3 : 7.9) * inv.z; if (tz > t) break; vec2 p = vec2(gUV.x, fy) + d.xy * tz; float s = p.x / 2.7 + float(k * 7), i = floor(s); vec4 h = hh4(int(i), fl, gSid + k); float x = abs(fract(s) - 0.5) * 2.7;
    float roof = x < 0.62 ? 1.46 : 1.46 - (x - 0.62) * 1.9; if (h.x < 0.66 && x < 0.93 && p.y < roof) { bool gls = p.y > 0.92 && x < 0.66; vec3 body = mix(vec3(0.03 + 0.7 * h.y * h.y), h.yzw * 0.5, h.x < 0.2 ? 0.7 : 0.08); c = lamp * (gls ? vec3(0.05, 0.07, 0.09) : body * (0.2 + 0.4 * p.y)); if (p.y > 0.6 && p.y < 0.75 && x > 0.6) c = vec3(0.7, 0.03, 0.02) * 0.4; break; }
    if (abs(fract(p.x / 8.0 + 0.5) - 0.5) < 0.04) { c = lamp * 0.22; break; }
  }
  float far = 1.0 - gNear; c = mix(c * haze, lamp * 0.42, far * 0.8);
  vec3 pan = conc * (1.0 - 0.5 * lines(gUV.x / (gCw * 0.5), 0.004, gFp.x / gCw)) * (1.0 + 0.12 * pulse(V, (up - 0.1) / fh, up / fh, gFp.y / fh));
  float hz = pulse(V, 0.42 / fh, 0.62 / fh, gFp.y / fh); pan = mix(pan, vec3(0.62, 0.42, 0.05), hz * (gVar == 0 ? 0.85 : 0.0) * (gC.y == 0 ? 0.3 : 1.0)); // painted band
  float cable = lines((fy - up) / 0.28, 0.03, gFp.y / 0.28) * step(up, fy) * step(fy, up + 0.9);
  S.alb = mix(pan, vec3(0.05), open); S.emi += c * open * (1.0 - 0.7 * cable); S.ao *= 1.0 - open; S.sun *= 1.0 - open; S.h += (1.0 - open) * 0.05; S.env *= 1.0 - open;
  S.emi += conc * vec3(0.8, 0.9, 1.0) * 0.10 * on * (1.0 - open);
}

vec3 ledWall(vec2 p, vec2 fp, float seed) { // abstract animated advertising, no words
  float t = uT * 0.35 + seed, k = floor(t); vec2 g = p * vec2(0.16, 0.22) + vec2(t * 0.2, 0.0); float a = hh(int(k), int(seed * 9.0), 1), b = hh(int(k), int(seed * 9.0), 2);
  vec3 c1 = 0.5 + 0.5 * cos(6.2832 * (a + vec3(0.0, 0.33, 0.67))), c2 = 0.5 + 0.5 * cos(6.2832 * (b + vec3(0.0, 0.33, 0.67)));
  float s = smoothstep(0.45, 0.55, a < 0.5 ? fract(g.x + g.y * (a * 6.0 - 1.5)) : length(fract(g) - 0.5) * 1.3);
  float px = mix(0.75 + 0.5 * pulse(p.x * 9.0, 0.1, 0.9, fp.x * 9.0) * pulse(p.y * 9.0, 0.1, 0.9, fp.y * 9.0), 1.15, smoothstep(0.02, 0.06, max(fp.x, fp.y)));
  return mix(mix(c1, vec3(0.5), 0.25), mix(c2, vec3(0.05), 0.4), s) * px * 1.25;
}

void stadiumFacade() {
  if (gFace == 5) { S.alb = vec3(0.03); S.emi += ledWall(gUV + float(gSid) * 17.0, gFp, 3.0) * 0.8 * mains(0.4, 0.0) * span(gUV.y, 0.25, 2.2, gFp.y); return; } // pitch-side boards
  float y = gUV.y; vec3 conc = gWall; float p = gCw * 0.25; vec2 fin = fins(gUV.x / p, 0.16 / p, 1.1, p, slopeN.x, gFp.x / p);
  float lv = y / 5.2, op = pulse(lv, 0.10, 0.80, gFp.y / 5.2) * step(y, 15.6); askShop(vec2(fract(gUV.x / 6.0) * 6.0, fract(lv) * 5.2), vec3(6.0, 4.4, 6.0), floor(vec2(gUV.x / 6.0, lv)), 2);
  vec3 mesh = gTint * (0.25 + 0.55 * pulse(gUV.x / 0.5 + gUV.y / 0.5, 0.0, 0.5, (gFp.x + gFp.y) * 2.0)) ; float rib = span(y, 16.4, 17.5, gFp.y);
  vec3 alb = mix(mix(mesh, conc, step(y, 15.6)), vec3(0.05), op); nMix = op * (1.0 - fin.x - fin.y);
  S.emi += mix(vec3(0.05, 0.35, 1.0), vec3(1.0, 0.12, 0.35), 0.5 + 0.5 * sin(gUV.x * 0.3 + float(gSid) * 1.7 + uT * 0.8)) * 3.2 * rib * mains(0.5, 0.0);
  S.alb = mix(alb, gTint * 1.15 * (0.85 + 0.2 * noiseAt(gUV * 0.05).r), min(1.0, fin.x + fin.y)) * (1.0 - 0.45 * fin.y); S.rough = 0.7; S.h += fin.x * 0.05; S.ao *= 1.0 - 0.6 * op;
}

/** Rows of seats on the rake, aisles, floodlit from the masts. */
void stadiumSeats() {
  float z = vL.z + gDim.z * 0.5, x = vL.x, w = max(gFp.x, gFp.y), row = z / 0.8, wr = gFp.y / 0.8; float aisle = lines(x / (gDim.x * 0.25), 0.055, gFp.x / (gDim.x * 0.25)); vec4 h = hh4(int(floor(x / 0.55)), int(floor(row)), gSid);
  int bl = int(floor(z / 5.4)); vec3 team = bl == 1 ? vec3(0.62, 0.64, 0.68) : vec3(0.02, 0.10, 0.42); float word = texture(uNoise, vec2((x + float(gSid) * 17.8) * 0.006, z * 0.03)).r; team = mix(team, bl == 1 ? vec3(0.02, 0.10, 0.42) : vec3(0.62, 0.64, 0.68), smoothstep(0.70, 0.72, word));
  float seat = pulse(row, 0.30, 0.92, wr) * pulse(x / 0.55, 0.08, 0.92, gFp.x / 0.55), walk = lines(z / 5.4, 0.09, gFp.y / 5.4);
  vec3 c = mix(vec3(0.34, 0.34, 0.33) * (1.0 - 0.45 * pulse(row, 0.92, 1.0, wr)), team * (0.75 + 0.4 * h.x), seat * (1.0 - aisle) * (1.0 - walk));
  S.alb = c; S.rough = 0.6; float fl = mains(0.35, 0.0); S.emi += c * vec3(0.95, 1.0, 1.1) * 0.95 * fl * (0.7 + 0.3 * smoothstep(0.0, 14.0, z)); S.emi += vec3(0.6, 0.8, 1.0) * 0.6 * aisle * lines(row, 0.08, wr) * fl;
}

void deckSide() {
  float y = gUV.y, x = gUV.x; vec3 steel = vec3(0.17, 0.23, 0.21) * (0.75 + 0.5 * noiseAt(gUV * vec2(0.03, 0.2)).r); float stiff = lines(x / 2.8, 0.022, gFp.x / 2.8), joint = lines(x / 28.0, 0.004, gFp.x / 28.0);
  vec3 c = steel * (0.75 + 0.5 * stiff); float fl = span(y, 0.0, 0.18, gFp.y) + span(y, 2.05, 2.25, gFp.y); c = mix(c, steel * 1.25, fl); c *= 1.0 - 0.5 * span(y, 1.7, 2.05, gFp.y);
  vec3 conc = gWall; c = mix(c, conc, smoothstep(2.25 - gFp.y, 2.25 + gFp.y, y)); c = mix(c, vec3(0.20, 0.09, 0.04), smoothstep(0.55, 0.85, noiseAt(vec2(x * 0.15, y * 0.02)).r) * 0.5); c *= 1.0 - 0.7 * joint;
  S.alb = c; S.rough = 0.7; S.h += stiff * 0.05 + fl * 0.05; S.ao *= 0.8;
}
void deckTop() {
  float z = vL.z, x = vL.x, az = abs(z); vec2 f = gFp; vec4 n = noiseAt(vec2(x, z) * 0.027), n2 = noiseAt(vec2(x, z) * 0.21); float lane = (az - 0.9) / 3.7;
  float wear = pulse(lane * 2.0 + 0.25, 0.0, 0.5, f.y / 1.85), dash = pulse(x / 12.0, 0.0, 0.28, f.x / 12.0); vec3 c = vec3(0.052, 0.050, 0.050) * (0.7 + 0.6 * n.r) * (0.85 + 0.3 * n2.g) * (1.0 - 0.22 * wear);
  float mk = 0.0; for (int k = 1; k < 3; k++) mk += span(az, 0.9 + 3.7 * float(k) - 0.09, 0.9 + 3.7 * float(k) + 0.09, f.y); vec3 white = vec3(0.62, 0.62, 0.58) * (0.6 + 0.5 * n2.r);
  c = mix(c, white, min(mk, 1.0) * dash * 0.9); c = mix(c, white, span(az, 12.02, 12.18, f.y)); c = mix(c, vec3(0.60, 0.40, 0.03), span(az, 0.74, 0.9, f.y));
  c *= 1.0 - 0.75 * lines(x / 28.0, 0.006, f.x / 28.0); c = mix(c, vec3(0.30, 0.29, 0.28), smoothstep(12.5, 12.6, az));
  S.alb = c; S.rough = mix(0.62, 0.22, smoothstep(0.45, 0.8, n.r)); S.h += n2.g * 0.01;
}

const vec3 BOX[8] = vec3[8](vec3(0.42, 0.06, 0.04), vec3(0.03, 0.14, 0.32), vec3(0.50, 0.22, 0.03), vec3(0.05, 0.24, 0.13), vec3(0.55, 0.54, 0.50), vec3(0.34, 0.06, 0.16), vec3(0.06, 0.26, 0.30), vec3(0.48, 0.38, 0.05));
void containerFace() {
  bool longSide = gFace < 2, top = gFace == 2; vec3 q = vL + vec3(gDim.x, 0.0, gDim.z) * 0.5; float half_ = floor(q.x / 3.05 - (gFace == 0 ? 0.01 : gFace == 1 ? -0.01 : 0.0)); half_ = clamp(half_, 0.0, 1.0);
  int id = gC.y * 37 + gC.z * 7 + int(half_); vec4 r = hh4(id, gSid, 9); vec3 base = BOX[int(r.x * 7.99)] * (0.8 + 0.4 * r.y); vec2 uv = top ? vec2(q.z, fract(q.x / 3.05) * 3.05) : vec2(longSide ? gUV.x - floor(gUV.x / gCw) * gCw : fract(q.x / 3.05) * 3.05, gUV.y - float(gC.y) * gSz.y); vec2 ext = top || longSide ? vec2(12.2, top ? 3.05 : 2.6) : vec2(3.05, 2.6);
  float per = 0.28, k = (longSide || top ? uv.x : uv.y) / per, w = (longSide || top ? gFp.x : gFp.y) / per; if (top) w = gFp.y / per;
  float hi = pulse(k, 0.0, 0.40, w), e1 = pulse(k, 0.40, 0.55, w), e2 = pulse(k, 0.85, 1.0, w), amp = longSide ? 1.0 : top ? 0.6 : 0.0; vec4 n = noiseAt(uv * 0.09 + r.zw * 9.0), st = noiseAt(vec2(uv.x * 0.9, uv.y * 0.06) + r.yz * 5.0);
  vec3 c = base * (1.0 + amp * (0.12 * hi + 0.32 * e2 - 0.38 * e1)) * (0.75 + 0.45 * n.r);
  if (longSide) { vec2 lg = (uv - vec2(2.6, 0.75)) / vec2(7.0, 1.55); if (r.z > 0.35 && all(greaterThan(lg, vec2(0.0))) && all(lessThan(lg, vec2(1.0)))) { int s = 42 + int(r.w * 2.99); vec2 at = (vec2(s % 4, s / 4) + vec2(lg.x, 1.0 - lg.y)) * vec2(0.25, SIGN_V); float ink = textureGrad(uSign, at, vec2(gFp.x / 7.0 * 0.25, 0.0), vec2(0.0, gFp.y / 1.55 * SIGN_V)).g; c = mix(c, vec3(0.70, 0.69, 0.66) * (0.8 + 0.3 * n.g), ink * 0.92); } }
  else if (!top) { float bar = 0.0; for (int i = 0; i < 4; i++) bar += span(uv.x, 0.45 + float(i) * 0.68, 0.53 + float(i) * 0.68, gFp.x); c = mix(c, vec3(0.45), min(bar, 1.0) * 0.8); c *= 1.0 - 0.7 * span(uv.x, 1.50, 1.56, gFp.x); c = mix(c, vec3(0.75, 0.74, 0.70), span(uv.x, 1.75, 2.5, gFp.x) * span(uv.y, 1.75, 2.15, gFp.y) * 0.7); }
  vec2 e = min(uv, ext - uv); float edge = 1.0 - smoothstep(0.10, 0.10 + max(gFp.x, gFp.y) + 0.01, min(e.x, e.y)); c = mix(c, base * 0.7, edge); c *= 1.0 - 0.75 * (1.0 - smoothstep(0.0, 0.02 + max(gFp.x, gFp.y), min(e.x, e.y)));
  c = mix(c, vec3(0.17, 0.07, 0.03), smoothstep(0.55, 0.95, st.r * 0.6 + n.g * 0.3 + 0.18 * smoothstep(0.5, 0.0, min(uv.y, ext.y - uv.y))) * 0.7); S.alb = c; S.rough = 0.55; S.metal = 0.15; S.h += amp * hi * 0.03; S.n = normalize(S.n + vec3(longSide ? (e1 - e2) * 0.5 : 0.0, 0.0, 0.0));
}

void shipHull() {
  float y = gUV.y; vec4 n = noiseAt(gUV * vec2(0.02, 0.05)), st = noiseAt(vec2(gUV.x * 0.12, y * 0.012)); vec3 c = gTint * (0.8 + 0.4 * n.r); float pl = lines(gUV.x / 8.0, 0.003, gFp.x / 8.0) + lines(y / 2.6, 0.006, gFp.y / 2.6);
  c = mix(vec3(0.30, 0.05, 0.03) * (0.7 + 0.5 * n.r), c, smoothstep(4.6 - gFp.y, 4.6 + gFp.y, y)); c = mix(c, vec3(0.7), span(y, 4.6, 4.95, gFp.y)); c *= 1.0 - 0.35 * min(pl, 1.0); c = mix(c, vec3(0.7), span(y, 12.3, 12.7, gFp.y));
  c = mix(c, vec3(0.20, 0.08, 0.03), smoothstep(0.52, 0.8, st.r) * 0.7 * smoothstep(1.0, 9.0, y));
  float fx = gFace == 4 ? gUV.x : gDim.x - gUV.x; vec2 lg = (vec2(gUV.x, y) - vec2(gFace == 4 ? 26.0 : gDim.x - 60.0, 6.4)) / vec2(34.0, 5.0); if (gFace > 3 && lg.x > 0.0 && lg.x < 1.0 && lg.y > 0.0 && lg.y < 1.0) { vec2 at = (vec2(0.0, 11.0) + vec2(lg.x, 1.0 - lg.y)) * vec2(0.25, SIGN_V); c = mix(c, vec3(0.62), textureGrad(uSign, at, vec2(gFp.x / 34.0 * 0.25, 0.0), vec2(0.0, gFp.y / 5.0 * SIGN_V)).g * 0.9); }
  S.alb = c; S.rough = 0.5; S.metal = 0.1; float deckLt = pulse(gUV.x / 8.0, 0.46, 0.54, gFp.x / 8.0) * span(y, 11.6, 12.0, gFp.y); S.emi += lampColor(0.2) * 5.0 * deckLt * mains(0.2, 0.0);
}

void greenhouse() {
  vec2 p = gUV / vec2(1.0, 1.5), w = gFp / vec2(1.0, 1.5); float fr = max(lines(p.x, 0.035, w.x), lines(p.y, 0.025, w.y)), big = lines(gUV.x / 4.0, 0.02, gFp.x / 4.0); fr = max(fr, big);
  vec3 d = vec3(gRd.xy, -gRd.z); vec3 c = vec3(0.0); float lit = mains(0.3, 0.0); vec3 grow = mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.42, 0.72), step(0.5, fract(gSeed * 0.37)));
  for (int i = 0; i < 3; i++) { vec2 q = gUV + d.xy / max(d.z, 0.08) * (0.4 + 1.3 * float(i)); vec4 n = noiseAt(q * 0.045 + float(i) * 0.31), m = noiseAt(q * 0.17 + float(i)); float top = 1.0 + 3.6 * n.r + 1.2 * m.g; if (q.y < top) { vec4 lf = noiseAt(q * 0.6); c = mix(vec3(0.020, 0.085, 0.022), vec3(0.10, 0.17, 0.04), m.r) * (0.15 + 1.9 * m.g * lf.g) * (0.35 + 0.65 * q.y / top) * mix(vec3(1.0), grow, 0.6) * (2.0 - 0.5 * float(i)); break; } c = grow * mix(0.30, 0.16, clamp(q.y / 6.0, 0.0, 1.0)); }
  ivec2 id = ivec2(floor(p)); askMirror(normalize(reflect(gRd, vec3((hh4(id.x, id.y, gSid).xy - 0.5) * 0.03 * gNear, 1.0)))); askBroken(fract(p) * vec2(1.0, 1.5), vec2(1.0, 1.5), hh4(id.x, id.y, gSid + gFace), gUV);
  nRev = c * lit; nGlass = 1.0 - fr; gWin = 1.0; S.alb = vec3(0.72, 0.74, 0.72); S.rough = 0.25; S.env *= fr;
}

/** Flat roofs: felt, ballast, white membrane, ponding water, walkway pads, helipads. gUV is in roof metres. */
void roofTop() {
  vec2 p = vL.xz, f = gFp; vec4 n = noiseAt(p * 0.019 + gSeed), m = noiseAt(p * 0.13 + gSeed), g = noiseAt(p * 0.9); float w = max(f.x, f.y); vec3 c; int k = gStyle;
  if (k == 7) { c = vec3(0.30, 0.295, 0.28) * (0.75 + 0.4 * n.r) * (0.85 + 0.3 * m.r); float r = pulse((p.y + 22.5) / 15.0 + 0.5, 0.33, 0.67, f.y / 15.0); c = mix(c, vec3(0.62, 0.60, 0.52), lines((p.x + 25.5) / 3.0, 0.02, f.x / 3.0) * r * 0.8); c = mix(c, vec3(0.05), 0.35 * r * smoothstep(0.55, 0.85, m.r)); c *= 1.0 - 0.6 * lines(p.x / 8.0, 0.003, f.x / 8.0); S.rough = mix(0.8, 0.3, smoothstep(0.6, 0.9, n.r)); }
  else if (k == 6) { float s = p.x / 0.6; c = mix(gTint, vec3(0.42, 0.43, 0.44), 0.6) * (0.78 + 0.35 * n.r) * (1.0 + 0.25 * lines(s, 0.05, f.x / 0.6) - 0.2 * lines(s - 0.1, 0.05, f.x / 0.6)); float sk = pulse(p.x / gSz.x + 0.5, 0.40, 0.60, f.x / gSz.x) * pulse(p.y / gSz.z + 0.5, 0.15, 0.85, f.y / gSz.z) * (gVar == 1 ? 0.0 : 1.0); vec3 lamp = lampColor(0.7) * mains(hh(gC.x, gC.z, gSid), 0.0);
    sk *= 1.0 - 0.8 * lines(p.y / 1.2, 0.03, f.y / 1.2); S.emi += lamp * 0.85 * sk; c = mix(c, vec3(0.05), sk); S.rough = 0.45; S.metal = 0.3; }
  else if (k == 13) { c = vec3(0.55, 0.55, 0.53) * (0.7 + 0.5 * n.r); S.rough = 0.8; }
  else if (k == 16) { c = gC.y < 2 ? vec3(0.22, 0.07, 0.05) * (0.7 + 0.6 * m.r) : vec3(0.55); S.rough = 0.7; }
  else {
    float kind = fract(gSeed * 0.713); c = kind < 0.35 ? vec3(0.46, 0.45, 0.43) : kind < 0.7 ? vec3(0.13, 0.125, 0.125) : vec3(0.27, 0.25, 0.23);
    c *= (0.72 + 0.5 * n.r) * (0.82 + 0.36 * m.g) * mix(0.8 + 0.4 * g.g, 1.0, smoothstep(0.05, 0.3, w)); c *= 1.0 - 0.3 * lines(p.y / 2.0 + 0.3, 0.012, f.y / 2.0) * step(0.35, kind);
    float pond = smoothstep(0.60, 0.74, n.r * 0.7 + m.r * 0.3); c *= 1.0 - 0.45 * pond; S.rough = mix(0.92, 0.12, pond);
    float pad = pulse(p.x / gDim.x + 0.5, 0.48, 0.48 + 0.7 / gDim.x, f.x / gDim.x); c = mix(c, vec3(0.34), pad * 0.6);
    if (gHeli && gC.y == gK) { float d = length(p), a = max(f.x, f.y); float ring = span(d, 5.4, 6.0, a), H = max(span(abs(p.x), 1.3, 1.9, a) * step(abs(p.y), 2.4), step(abs(p.x), 1.6) * span(abs(p.y), -0.3, 0.3, a)); c = mix(c, vec3(0.10, 0.13, 0.12), 1.0 - smoothstep(7.0, 7.0 + a, d)); c = mix(c, vec3(0.78, 0.74, 0.2), ring); c = mix(c, vec3(0.8), H); }
  }
  float e = 9.0; vec2 q = vL.xz + gDim.xz * 0.5 - vec2(gC.xz) * gSz.xz; if (ON(gExt, 0)) e = min(e, gSz.x - q.x); if (ON(gExt, 1)) e = min(e, q.x); if (ON(gExt, 4)) e = min(e, gSz.z - q.y); if (ON(gExt, 5)) e = min(e, q.y);
  S.ao *= mix(0.45, 1.0, smoothstep(0.0, 1.6, e)); c *= mix(0.7, 1.0, smoothstep(0.2, 1.1, e + m.r * 0.6)); S.alb = c; S.h += m.g * 0.01;
}

void underside() {
  vec2 p = vL.xz; vec3 c = vec3(0.30) * (0.7 + 0.5 * noiseAt(p * 0.05).r); S.ao *= 0.55;
  if (gStyle == 13) { vec2 g = p / vec2(2.67, 2.67); float l = pulse(g.x + 0.5, 0.34, 0.66, gFp.x / 2.67) * pulse(g.y + 0.5, 0.34, 0.66, gFp.y / 2.67); c = vec3(0.7) * (1.0 - 0.3 * lines(p.x / 0.33, 0.05, gFp.x / 0.33)); S.emi += vec3(1.0, 0.96, 0.88) * mains(hh(gC.x, gC.z, 4), 0.0) * (l * 9.0 + 0.75); }
  else if (gStyle == 9) { float g = pulse(p.y / 3.25, 0.42, 0.58, gFp.y / 3.25), x = lines(p.x / 7.0, 0.03, gFp.x / 7.0); c = mix(c * 0.6, vec3(0.16, 0.21, 0.19), max(g, x * 0.8)); S.ao *= mix(0.6, 1.0, g); }
  S.alb = c;
}

/** Vertical fracture through the building, and the rooms you were never meant to see: poured slabs with rebar, steel deck on beams, or timber joists between brick walls. */
void section(vec3 q) {
  bool metal = gStyle == 6 || gStyle == 11 || gStyle == 16 || gStyle == 17, frame = gMat == 1 && !metal, wood = (gMat == 3 || gMat == 4) && !metal, plain = gStyle == 7 || gStyle == 9 || gStyle == 8;
  float fh = metal || gStyle == 9 || gStyle == 8 ? gSz.y : gStyle == 7 ? gSz.y * 0.5 : gSz.y / max(P(4).z, 1.0), y = gUV.y - float(gC.y) * gSz.y, u = gFace < 2 ? (gFace == 0 ? gSz.z - q.z : q.z) : (gFace == 4 ? q.x : gSz.x - q.x);
  float fl = floor(y / fh), fy = y - fl * fh; int id = gC.y * 8 + int(fl); vec4 r = hh4(gC.x * 31 + gC.z, id, gSid), n = noiseAt(vec2(gUV.x * 0.11, float(id) * 0.37)), n2 = noiseAt(gUV * 0.33), g = noiseAt(gUV * 0.9);
  float th = metal ? 0.12 : gStyle == 9 ? 1.1 : frame ? 0.16 : wood ? 0.07 : 0.30, wob = (n2.g - 0.5) * (wood || frame ? 0.05 : 0.18), soot = smoothstep(0.55, 0.95, noiseAt(gUV * 0.045 + 0.3).r) * 0.8;
  float slab = 1.0 - span(fy, th + wob, fh - th * 0.8 + wob * 0.7, gFp.y), wall = 0.0, xp = gCw * (0.3 + 0.4 * r.x); bool parts = !metal && !plain;
  if (parts) wall = span(u, xp - 0.07, xp + 0.07, gFp.x) * step(0.18, r.y); float col = metal || wood ? 0.0 : (1.0 - span(u, (frame ? 0.20 : 0.42) + wob, gCw - (frame ? 0.20 : 0.42) + wob, gFp.x)) * step(0.35, r.z);
  if (wood) { int lo = gFace == 0 ? 4 : gFace == 1 ? 5 : gFace == 4 ? 1 : 0, hi = lo ^ 1; float t = gMat == 3 ? 0.42 : 0.16; col = max(ON(gExt, lo) ? 1.0 - smoothstep(t - gFp.x, t + gFp.x, u) : 0.0, ON(gExt, hi) ? smoothstep(gCw - t - gFp.x, gCw - t + gFp.x, u) : 0.0); } // end of the outer wall
  vec3 lamp = lampColor(fract(r.w * 7.3)) * 0.9 * mains(r.x, 0.0) * step(0.45, r.w), a, e; float x0 = parts && u > xp ? xp : 0.0, x1 = parts && u <= xp ? xp : gCw; vec3 d = vec3(gRd.xy, -gRd.z);
#ifdef RUD_LOW
  a = (wood ? vec3(0.42, 0.30, 0.22) : vec3(0.36, 0.34, 0.31)) * (0.35 + 0.5 * fract(r.y * 9.0)) * (0.4 + 0.6 * fy / fh); e = lamp * a * 0.8;
#else
  room(vec2(u - x0, fy), vec3(x1 - x0, fh, metal ? 7.0 : 2.4 + 3.6 * r.y), d, hh4(id, int(u > xp), gSid + 5), lamp, a, e); a *= wood ? mix(vec3(1.0), vec3(1.05, 0.72, 0.52), step(0.5, r.x)) : vec3(0.92);
#endif
  if (metal) { // a hall: racks of somebody's inventory under high-bay lamps
    float iz = 1.0 / max(d.z, 0.1); vec2 t = vec2(gUV.x, fy) + d.xy * iz * 3.5, k = t / vec2(1.45, 1.55), o = fract(k); vec4 pr = hh4(int(floor(k.x)) + 90, int(floor(k.y)) + 90, gSid); float inside = step(0.0, t.y) * step(t.y, fh - 2.2), goods = step(0.10, o.x) * step(o.x, 0.90) * step(o.y, 0.35 + 0.55 * pr.y) * step(0.2, pr.z) * inside;
    a = mix(vec3(0.10, 0.095, 0.09), mix(vec3(0.42, 0.30, 0.17), vec3(0.40) + 0.22 * cos(6.283 * (pr.x + vec3(0.0, 0.3, 0.6))), step(0.55, pr.w)) * 0.8, goods); a = mix(a, vec3(0.05, 0.12, 0.35), step(o.x, 0.06) * inside); a = mix(a, vec3(0.62, 0.24, 0.03), step(0.92, o.y) * inside);
    vec2 bay = vec2((fract((gUV.x + d.x * iz * 5.0) / 5.0) - 0.5) * 5.0, fy + d.y * iz * 5.0 - fh + 1.6); float on = mains(r.x, 0.0) * step(0.25, r.w); e = a * vec3(1.0, 0.80, 0.55) * (0.25 + 0.9 * clamp(t.y / fh, 0.0, 1.0)) * on + vec3(1.0, 0.85, 0.62) * 3.0 * smoothstep(0.42, 0.25, length(bay * vec2(1.0, 1.6))) * on; }
  if (metal) { a = mix(a, vec3(0.20, 0.10, 0.06), 0.25 * n.r); float tr = max(lines(u / 2.5, 0.03, gFp.x / 2.5), max(lines((u + fy) / 2.5, 0.025, gFp.x / 2.5), lines((u - fy) / 2.5, 0.025, gFp.x / 2.5)) * step(fh - 1.6, fy)); tr = max(tr, span(fy, fh - 1.75, fh - 1.5, gFp.y)); a = mix(a, vec3(0.46, 0.17, 0.075) * (0.6 + 0.6 * n2.g), tr); e *= 1.0 - tr; }
  vec3 cut = mix(vec3(0.44, 0.41, 0.37), vec3(0.72, 0.68, 0.61), smoothstep(0.1, 0.8, g.b)) * (0.55 + 0.6 * n2.g), wallc = mix(vec3(0.72, 0.70, 0.65), gTint, 0.2);
  if (wood) {
    float jz = span(fy, fh - 0.40, fh - 0.10, gFp.y), jo = lines(u / 0.42, 0.075, gFp.x / 0.42), lath = span(fy, fh - 0.46, fh - 0.40, gFp.y); vec3 tim = vec3(0.66, 0.42, 0.20) * (0.6 + 0.6 * n2.g);
    a = mix(a, vec3(0.05, 0.035, 0.025), jz); a = mix(a, tim, jz * jo); a = mix(a, vec3(0.66, 0.62, 0.55), lath); e *= 1.0 - max(jz, lath); cut = mix(tim, tim * 0.7, lines(u / 0.9 + r.x, 0.03, gFp.x / 0.9));
    if (gMat == 3) { vec2 b = vec2(gUV.x / 0.25, gUV.y / 0.085), w = gFp / vec2(0.25, 0.085); b.x += 0.5 * mod(floor(b.y), 2.0); cut = mix(cut, mix(vec3(0.56, 0.51, 0.44), mix(vec3(0.62, 0.22, 0.10), gTint * 1.3, 0.3) * (0.6 + 0.7 * g.g), pulse(b.x, 0.06, 1.0, w.x) * pulse(b.y, 0.18, 1.0, w.y)), col); }
  } else if (frame) { // composite deck on steel beams, sprayed grey, ceiling grid hanging off it
    float bm = span(fy, fh - 0.62, fh - 0.12, gFp.y), fg = max(span(fy, fh - 0.62, fh - 0.55, gFp.y), span(fy, fh - 0.19, fh - 0.12, gFp.y)), tile = span(fy, fh - 0.98, fh - 0.93, gFp.y) * step(0.3, noiseAt(vec2(gUV.x * 0.06, float(id))).r);
    a = mix(a, mix(vec3(0.30, 0.29, 0.28), vec3(0.50, 0.48, 0.45), fg) * (0.7 + 0.5 * n2.g), bm); a = mix(a, vec3(0.75), tile); e *= 1.0 - max(bm, tile); float du = length(vec2(fract(u / 5.1 + r.y) * 5.1 - 2.5, fy - fh + 1.35)); float dc = (1.0 - smoothstep(0.27 - gFp.y, 0.27 + gFp.y, du)) * step(r.z, 0.4), dl = 0.35 + 0.65 * smoothstep(0.27, -0.27, fy - fh + 1.35); a = mix(a, vec3(0.62, 0.64, 0.66) * dl, dc); e = mix(e, lamp * 0.30 * dl, dc); cut = mix(cut, vec3(0.42, 0.14, 0.06), col * 0.8);
  } else if (!metal) { float bar = pulse(gUV.x / 0.31, 0.36, 0.64, gFp.x / 0.31) * (1.0 - smoothstep(0.03, 0.07 + gFp.y, min(abs(fy - 0.08), abs(fy - fh + 0.12)))); cut = mix(cut, vec3(0.30, 0.09, 0.03), max(bar, col * lines(u / 0.21, 0.09, gFp.x / 0.21) * 0.7) * 0.9); }
  float solid = max(slab, col); a = mix(a, wallc, wall); e *= 1.0 - wall; a = mix(a, cut, solid); e *= 1.0 - solid; if (metal) a = mix(a, gTint * 0.8, slab);
  a *= mix(1.0, 0.14, soot); e *= 1.0 - 0.6 * soot; float ember = smoothstep(0.80, 0.97, n2.r * 0.55 + n.g * 0.5) * solid * exp(-max(0.0, uT - gFail) * 0.08); S.emi += e + vec3(3.4, 0.62, 0.07) * ember * step(gFail, uT) * (0.6 + 0.4 * sin(uT * 3.0 + n.r * 20.0));
  S.alb = a; S.rough = 0.95; S.h += n2.g * 0.05 * solid; S.ao *= mix(0.75, 1.0, solid);
  if (!metal && gNear > 0.0) { float cable = lines(u / 1.7 + (n2.r - 0.5) * 0.08 * fy, 0.008, gFp.x / 1.7) * step(fh * (0.25 + 0.6 * hh(int(floor(u / 1.7 + 0.5)), id, 2)), fy); S.alb *= 1.0 - 0.85 * cable * gNear; }
}
/** Horizontal fracture: a storey seen in plan. */
void planCut() {
  vec2 p = vL.xz; vec4 n = noiseAt(p * 0.045 + gSeed), m = noiseAt(p * 0.24), g = noiseAt(p * 0.9); vec4 r = hh4(gC.x, gC.z, gSid + gC.y * 3); vec2 q = p + gDim.xz * 0.5 - vec2(gC.xz) * gSz.xz; bool wood = gMat > 2;
  vec3 floor_ = wood ? vec3(0.44, 0.27, 0.13) * (0.7 + 0.5 * texture(uNoise, vec2(floor(p.x / 0.16) * 0.071, p.y * 0.04)).g) * (1.0 - 0.5 * lines(p.x / 0.16, 0.05, gFp.x / 0.16)) : r.x < 0.4 ? vec3(0.16, 0.19, 0.24) : r.x < 0.7 ? vec3(0.28, 0.20, 0.13) : vec3(0.42, 0.40, 0.37);
  vec3 raw = wood ? mix(vec3(0.05, 0.035, 0.025), vec3(0.66, 0.42, 0.20) * (0.6 + 0.6 * m.g), lines(p.y / 0.42, 0.09, gFp.y / 0.42)) : gMat == 1 ? vec3(0.52, 0.53, 0.54) * (0.65 + 0.5 * pulse(p.x / 0.3, 0.1, 0.55, gFp.x / 0.3)) * (0.7 + 0.5 * m.g) : gMat == 0 ? vec3(0.40, 0.17, 0.09) * (0.5 + 0.6 * m.g) : mix(vec3(0.60, 0.57, 0.51) * (0.5 + 0.7 * g.g), vec3(0.30, 0.09, 0.03), max(lines(p.x / 0.42, 0.07, gFp.x / 0.42), lines(p.y / 0.42, 0.07, gFp.y / 0.42)) * smoothstep(0.36, 0.30, n.r));
  vec3 c = mix(raw, floor_ * (0.8 + 0.3 * m.g), smoothstep(0.42, 0.45, n.r)); if (gMat == 0) c = raw;
  float wl = max(span(q.x, gSz.x * r.y - 0.1, gSz.x * r.y + 0.1, gFp.x), span(q.y, gSz.z * r.z - 0.1, gSz.z * r.z + 0.1, gFp.y)); c = mix(c, vec3(0.7, 0.67, 0.62), wl * step(0.4, m.b)); c *= 0.6 + 0.35 * m.g + 0.25 * smoothstep(0.02, 0.12, m.b);
  float soot = smoothstep(0.5, 0.9, noiseAt(p * 0.03 + 0.6).r); S.alb = c * mix(1.0, 0.18, soot); S.rough = 0.95; S.h += m.g * 0.06; S.ao *= 0.85;
}

/** A loose lump of whatever it was: stone with rebar, a slab of brickwork, a bale of steel, a splintered floor, office with the glazing still on. */
void chunkFace() {
  vec2 p = gUV; vec4 n = noiseAt(p * 0.06 + gSeed), m = noiseAt(p * 0.31 + 0.3), g = noiseAt(p * 1.1); float skin = smoothstep(0.50, 0.56, n.r + 0.25 * (m.g - 0.5)), fy = abs(fract(p.y / 3.7) - 0.5) * 3.7;
  vec3 raw = mix(vec3(0.40, 0.375, 0.34), vec3(0.64, 0.60, 0.54), smoothstep(0.05, 0.7, g.b)) * (0.55 + 0.7 * m.g), paint = mix(vec3(0.60, 0.57, 0.52), gTint, 0.55) * (0.8 + 0.3 * m.r); S.rough = 0.95;
  if (gMat == 3) { vec2 b = vec2(p.x / 0.25, p.y / 0.085), w = gFp / vec2(0.25, 0.085); b.x += 0.5 * mod(floor(b.y), 2.0); raw = mix(vec3(0.50, 0.46, 0.40), mix(vec3(0.60, 0.21, 0.09), gTint * 1.3, 0.35) * (0.55 + 0.8 * m.g), pulse(b.x, 0.06, 1.0, w.x) * pulse(b.y, 0.18, 1.0, w.y)); skin = 0.0; }
  else if (gMat == 4) { float bd = p.y / 0.24; raw = vec3(0.64, 0.42, 0.21) * (0.55 + 0.7 * texture(uNoise, vec2(p.x * 0.04, floor(bd) * 0.13)).g) * (1.0 - 0.55 * lines(bd, 0.05, gFp.y / 0.24)); skin *= 0.6; }
  else if (gMat == 0) { raw = gTint * 1.1 * (0.5 + 0.6 * pulse(p.x / 0.3, 0.1, 0.5, gFp.x / 0.3)); raw = mix(raw, vec3(0.62, 0.63, 0.64), smoothstep(0.62, 0.7, m.g) * 0.7); raw = mix(raw, vec3(0.30, 0.12, 0.05), smoothstep(0.5, 0.7, n.r)); skin = 0.0; S.rough = 0.45; S.metal = 0.3; }
  else { float bar = pulse(p.x / 0.42, 0.38, 0.64, gFp.x / 0.42) * (1.0 - smoothstep(0.04, 0.06 + gFp.y, min(abs(fy - 0.5), abs(fy - 0.72)))); raw = mix(raw, vec3(0.28, 0.085, 0.03), bar); if (gMat == 1) { paint = vec3(0.50, 0.60, 0.63) * (0.5 + 0.7 * (1.0 - smoothstep(0.0, 0.2, m.b))); S.rough = mix(0.95, 0.35, skin); } }
  S.alb = mix(raw, paint, skin) * (1.0 - 0.7 * (1.0 - smoothstep(0.0, 0.05, m.b))) * mix(1.0, 0.25, smoothstep(0.62, 0.9, noiseAt(p * 0.05 + 0.7).r)); S.h += textureLod(uNoise, p * 0.15, 3.0).r * 0.12;
}
float bite(float s, float k) { float a = textureLod(uNoise, vec2(s * 0.017 + k * 0.37, k * 0.613), 1.0).r, b = textureLod(uNoise, vec2(s * 0.037 + k, 0.5 + k * 0.7), 0.0).g; return max(0.0, (a - 0.36) * 2.6 + (b - 0.5) * 0.7 + 0.10); }
/** How far a hole eats into the face at position s along its edge. Every material tears its own way. */
float tear(float s, float k, bool upright) {
  if (gMat == 3) { float c = upright ? 0.51 : 0.5, i = floor(s / c), b = bite((i + 0.5) * c, k) * 1.25, st = upright ? 0.5 : 0.51; return (floor(b / st) + (upright && mod(i, 2.0) > 0.5 ? 0.5 : 0.0)) * st + 0.04; } // toothed, course by course
  if (gMat == 4) { float i = floor(s / 0.24); return bite(s, k) * 0.8 + 1.1 * hh(int(i) + 300, int(k * 999.0), 1) * hh(int(i) + 300, int(k * 999.0), 2); } // splinters
  if (gMat == 0) { float i = s / 1.1, f = fract(i); vec4 h = hh4(int(floor(i)) + 300, int(k * 999.0), 7); return h.x * h.x * 2.4 + (h.y < 0.5 ? f : 1.0 - f) * 1.3 * h.z; } // sheet by sheet, on the slant
  return bite(s, k) * (gMat == 1 ? 0.7 : 1.0);
}
/** What still sticks out past a torn edge: rebar, mullions, girts, studs. over = metres past the edge. */
bool stub(float over, float s, float k, float w, bool upright, bool skin) {
  float per = gMat == 1 ? (skin ? (upright ? gSz.y / P(4).z : gCw / (gFace < 2 ? P(4).x : P(4).y)) : 2.5) : gMat == 0 ? 1.85 : gMat == 4 ? 0.61 : 0.42, wd = gMat == 1 ? 0.07 : gMat == 0 ? 0.09 : gMat == 4 ? 0.055 : 0.035, i = s / per; if (gMat == 3) return false;
  float len = (gMat == 2 ? 0.5 : 0.9) + 1.7 * hh(int(floor(i + 0.5)) + 300, int(k * 999.0), 11); return over < len && lines(i, wd / per, w / per) > 0.42;
}

void rudShade() {
  gSid = int(vId.x & 0xffffu); gSlot = int((vId.x >> 16) & 255u); gDmg = float(vId.x >> 24) / 255.0; gFace = int(vId.y >> 24); gC = ivec3(vId.y & 255u, (vId.y >> 8) & 255u, (vId.y >> 16) & 255u); gExt = int(vId.z & 63u); gDead = int(vId.z >> 6) & 63; bool merged = ((vId.z >> 12) & 1u) == 1u;
  vec4 s1 = P(1), s2 = P(2), s3 = P(3), s13 = P(13); gCell0 = int(s13.x); gStyle = int(s1.w); gN = ivec3(s1.xyz); gSz = s2.xyz; gDim = s1.xyz * s2.xyz; gSeed = s2.w; gTint = s3.rgb; gFail = s3.w; gVar = int(P(9).w) & 15; gHeli = int(P(9).w) > 15; gK = int(s1.y) - 1; gMat = int(s13.y); gHurt = s13.w > 0.5; gWin = 0.0;
  vec3 T = gFace == 0 ? vec3(0.0, 0.0, -1.0) : gFace == 1 ? vec3(0.0, 0.0, 1.0) : gFace == 5 ? vec3(-1.0, 0.0, 0.0) : vec3(1.0, 0.0, 0.0), N = gFace == 0 ? vec3(1.0, 0.0, 0.0) : gFace == 1 ? vec3(-1.0, 0.0, 0.0) : gFace == 2 ? vec3(0.0, 1.0, 0.0) : gFace == 3 ? vec3(0.0, -1.0, 0.0) : gFace == 4 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 0.0, -1.0), B = gFace == 2 || gFace == 3 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
  vec3 half_ = vec3(gDim.x, 0.0, gDim.z) * 0.5; if (merged) { gC = clamp(ivec3(floor((vL + half_ - N * 0.05) / gSz)), ivec3(0), gN - 1); ivec4 t = cellTexel(gC); gExt = t.a & 63; gDmg = float(t.b) / 255.0; }
  vec3 dL = fwidth(vL), rd = normalize(vRay), q = vL + half_ - vec3(gC) * gSz;
  gW = gFace < 2 ? gDim.z : gDim.x; gCw = gFace < 2 ? gSz.z : gSz.x; gUV = vec2(dot(vL, T) + gW * 0.5, vL.y); gFp = vec2(dot(dL, abs(T)), dot(dL, abs(B))); if (B.z > 0.5) gUV.y = vL.z + gDim.z * 0.5;
  gRd = vec3(dot(rd, T), dot(rd, B), min(dot(rd, N), -0.02)); slopeN = gRd.xy / max(-gRd.z, 0.12); float foot = max(gFp.x, gFp.y);
#ifdef RUD_LOW
  gNear = 0.0;
#else
  gNear = 1.0 - smoothstep(0.16, 0.42, foot);
#endif
  S.alb = vec3(0.4); S.emi = vec3(0.0); S.rough = 0.9; S.metal = 0.0; S.ao = 1.0; S.sun = 1.0; S.env = 1.0; S.h = 0.0; S.n = vec3(0.0, 0.0, 1.0);
  bool facade = ON(gExt, gFace), stubs = false; float edge = 1e3, minD = 1e3; if (uChunk > 0.5 && vTorn > 0.02) facade = false;
  if (gDead != 0) { // chew every edge that borders a hole; both faces of an edge share the same profile
    for (int g = 0; g < 6; g++) {
      int ax = g >> 1, fx = gFace >> 1; if (ax == fx) continue; bool cg = ON(gDead, g); if (!(cg || (ON(gDead, gFace) && !facade && ON(gExt, g)))) continue; if (gStyle == 8 && g == 2) continue;
      float d = (g & 1) == 0 ? gSz[ax] - q[ax] : q[ax]; int along = 3 - ax - fx; ivec3 li = gC + ivec3(g == 0 || gFace == 0 ? 1 : 0, g == 2 || gFace == 2 ? 1 : 0, g == 4 || gFace == 4 ? 1 : 0); li[along] = 0;
      float k = hh(li.x + 64 * li.y, li.z + 64 * along, gSid), s = vL[along], b = tear(s, k, along == 1) * min(1.0, gSz.y / 6.0) * mix(1.0, 0.55, uChunk), ed = d - b;
      if (ed < 0.0 && !(uChunk < 0.5 && cg && stub(-ed, along == 1 ? s : s + gDim[along] * 0.5, k, along == 1 ? gFp.y : gFp.x, along == 1, facade))) discard; if (ed < 0.0) stubs = true; edge = min(edge, ed); minD = min(minD, d);
    }
  }
  gFrame = worldFrame(T, B, N);
  if (!gl_FrontFacing) { S.alb = (gMat > 2 ? vec3(0.17, 0.11, 0.07) : vec3(0.13, 0.12, 0.11)) * (0.5 + noiseAt(q.xy * 0.2 + q.z * 0.13).r); S.ao = 0.5; S.n = vec3(0.0, 0.0, 1.0); if (stubs) S.alb = vec3(0.12, 0.05, 0.025); return; }
  if (stubs) { S.alb = gMat == 1 ? P(9).rgb * 1.3 + 0.05 : gMat == 4 ? vec3(0.66, 0.43, 0.21) : vec3(0.34, 0.12, 0.045); S.rough = 0.5; S.metal = gMat == 4 ? 0.0 : 0.4; }
  else if (facade) {
    gForm = gFace == 3 ? UNDER : gFace == 2 ? (gStyle == 8 ? SEATS : gStyle == 9 ? ROAD : gStyle == 11 || gStyle == 17 ? gStyle : ROOF) : gStyle == 16 && gC.y >= 2 ? WALL : gStyle;
    if (gForm > 0 && gForm < 6 || gForm == 10 || gForm > 13 && gForm != 16 && gForm != 17 && gForm < SEATS) gForm = WALL;
    // first half: what it is made of and how it is laid out
    int skin = -1; vec3 paint = gTint; if (gForm == WALL) { nGnd = gUV.y < P(4).w && int(P(7).w) > 0; skin = int(P(6).w); if (nGnd && gStyle != 14) paint = mix(gTint, P(9).rgb, 0.55); } else if (gForm == 6) skin = gVar == 1 ? 3 : gVar == 2 ? 7 : 4; else if (gForm == 7 || gForm == 9 || (gForm == 8 && gFace != 5)) skin = 0;
    if (skin >= 0) gWall = wallMat(skin, paint);
    qLook = NOTHING; qKind = 0; qBroken = nMix = 0.0; gBroke = nSize = vec2(0.0); gLook = gHaze = vec3(0.0); nAsk = gUV; nClere = false;
    if (gForm == WALL) wallA(); else if (gForm == 0) curtainA(); else if (gForm == 6) warehouseA(); else if (gForm == 7) parkingFacade(); else if (gForm == 8) stadiumFacade(); else if (gForm == 9) deckSide(); else if (gForm == 11) containerFace(); else if (gForm == 17) greenhouse();
    else if (gForm == 12) { S.alb = vec3(0.02); S.emi = ledWall(gUV, gFp, gSeed) * mains(0.5, 0.0); }
    else if (gForm == 13) { float s = span(gUV.y, gSz.y * 0.55, gSz.y * 0.75, gFp.y); S.alb = mix(vec3(0.75), gTint, step(gUV.y, gSz.y * 0.5)); S.rough = 0.35; S.emi = gTint * 3.0 * s * mains(0.3, 0.0) + S.alb * 0.12 * mains(0.3, 0.0); }
    else if (gForm == 16) shipHull(); else if (gForm == ROOF) roofTop(); else if (gForm == UNDER) underside(); else if (gForm == SEATS) stadiumSeats(); else deckTop();
    // what it asked for
    if (gHurt && qLook != NOTHING) { float d = dmgAt(nAsk); if (nSize.x > 0.0) { gBroke = shattered(nPane, nSize, nLuck, d); if (gBroke.x > 0.0) gHaze = rudSky(normalize(gFrame * vec3(0.2, 0.5, 0.8))); qBroken = gBroke.y; } else if (nClere) qBroken = step(nLuck.y * 0.9, d); }
    if (qLook != NOTHING) gLook = look();
    // second half: put together
    if (gForm == WALL) wallB(); else if (gForm == 0) curtainB(); else if (qLook == MIRROR) hallB(); else S.emi += gLook * nMix;
    if (gHurt) { // cracks, then the skin comes off, then you see what it was made of
      float d = dmgAt(gUV);
      if (d > 0.04) {
        vec3 alb = S.alb; float gone = 0.0, h = 0.0; vec2 p = gFace == 2 || gFace == 3 ? vL.xz + 200.0 : gUV + vec2(200.0, 0.0);
        if (gMat == 2) gone = spall(p, d, gFp, alb, h); else if (gMat == 3) { if (gFace != 2) gone = unbrick(p, d, gFp, gTint, alb, h); else alb *= 1.0 - 0.8 * cracks(p, d); } else if (gMat == 0) gone = peel(p, d, gFp, alb, h, S.n); else if (gMat == 4) gone = strip(p, d, gFp, alb, h); else alb *= 1.0 - 0.6 * cracks(p, d);
        float solid = 1.0 - gWin; gone *= solid; S.alb = mix(S.alb, alb, solid); S.h += h * solid; S.emi *= 1.0 - gone; S.rough = mix(S.rough, 0.92, gone); S.metal *= 1.0 - gone; S.ao *= 1.0 - 0.2 * gone;
        float soot = smoothstep(0.62, 1.0, noiseAt(gUV * vec2(0.055, 0.02) + 0.4).r * 0.75 + d * 0.42); S.alb *= 1.0 - 0.8 * soot; S.emi *= 1.0 - 0.6 * soot * d;
      }
    }
    if (gFace != 2 && gFace != 3 && gStyle != 16) {
      S.ao *= mix(0.5, 1.0, smoothstep(0.0, 11.0, gUV.y)); float worldY = P(0).y + vL.y;
      vec4 fl = P(12); vec3 up = step(fl.xyz, vec3(gUV.y)) * exp(min(fl.xyz - gUV.y, 0.0) / 8.0); S.emi += S.alb * vec3(1.0, 0.66, 0.36) * fl.w * (up.x + up.y + up.z) * (0.55 + 0.45 * cos(gUV.x / gCw * 6.2832)) * mains(0.4, 0.0);
      S.emi += S.alb * (vec3(1.0, 0.52, 0.22) * 0.16 * exp(-worldY / 4.5) + vec3(0.7, 0.42, 0.30) * 0.030 * exp(-worldY / 38.0));
    }
  } else if (uChunk > 0.5) chunkFace(); else if (gFace == 2 || gFace == 3) planCut(); else section(q);
  float lip = 1.0 - smoothstep(0.0, 0.16 + 0.5 * foot, edge), ch = (1.0 - smoothstep(0.0, 1.0, minD - 0.4 - 1.3 * noiseAt(gUV * 0.06).r)) * smoothstep(0.42, 0.62, noiseAt(gUV * 0.031 + 0.7).r);
  S.alb *= mix(vec3(1.0), vec3(0.16, 0.13, 0.12), ch * 0.85); S.emi *= 1.0 - 0.7 * ch; S.rough = mix(S.rough, 0.95, ch); // scorched rim, in places
  if (lip > 0.0 && !stubs && uChunk < 0.5) { vec3 c = gMat == 3 ? mix(vec3(0.70, 0.27, 0.12), gTint, 0.25) : gMat == 4 ? vec3(0.74, 0.52, 0.28) : gMat == 0 ? vec3(0.62) : gMat == 1 ? vec3(0.66, 0.74, 0.76) : vec3(0.74, 0.70, 0.63); S.alb = mix(S.alb, c, lip * 0.8); S.emi *= 1.0 - lip; } // the break itself is fresh
  S.emi += S.alb * rudSky(normalize(gFrame[2] + vec3(0.0, 0.42, 0.0))) * 0.34 * S.ao; // sky glow the hemisphere light lacks
}
`;
