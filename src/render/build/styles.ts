/** Which facade module stands where, and in what colours. A plan is four rows (ground floor, first floor, all others, top) of eight columns (seven of a repeating pattern, the eighth for the ends of a wall). */
import type { StructureDef, StructStyle, Vec3 } from '../../types.ts';
import type { Bay } from './assets.ts';

/** The shader's dice (glsl.ts). */
export function dice(x: number, y: number, z: number): number { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1103515245)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return (h ^ (h >>> 16)) >>> 0; }
export const d0 = (h: number): number => (h & 1023) / 1023, d1 = (h: number): number => ((h >>> 10) & 1023) / 1023, d2 = (h: number): number => ((h >>> 20) & 1023) / 1023;

/** 'a' or 'a|b:30' = a, but b in 30 of 100 bays. */
type Row = readonly string[];
interface PlanDef { g: Row; s?: Row; t: Row; top?: Row; /** End bays; default = pattern. */ c?: readonly [string, string]; }
const PLANS = {
  grid: { g: ['lobby'], t: ['glass_grid'] }, skin: { g: ['lobby'], t: ['glass_skin'] }, fins: { g: ['lobby'], t: ['glass_fins'] },
  office: { g: ['conc_shop'], t: ['conc_office'], c: ['conc_shop', 'conc_blank'] }, flats: { g: ['conc_shop', 'lobby', 'conc_shop'], t: ['conc_balcony', 'conc_flat', 'conc_flat'], c: ['conc_blank', 'conc_flat'] },
  brick: { g: ['brick_shop'], t: ['brick_sash'], c: ['brick_blank', 'brick_sash'] }, loft: { g: ['brick_shop|brick_loft:35'], t: ['brick_loft'], c: ['brick_blank', 'brick_blank'] }, walkup: { g: ['brick_shop'], t: ['brick_sash|brick_blank:8'], c: ['brick_blank', 'brick_sash'] },
  deco: { g: ['deco_base'], s: ['deco_base'], t: ['deco_shaft'] }, brutal: { g: ['conc_shop|conc_blank:45'], t: ['brut_coffer'], c: ['conc_blank', 'conc_blank'] },
  retail: { g: ['retail_front', 'retail_front|retail_shut:40', 'retail_front'], s: ['retail_band'], t: ['conc_flat'], top: ['retail_band'], c: ['retail_front', 'retail_band'] },
  shed: { g: ['shed_door|shed_wall:35', 'shed_wall', 'shed_wall'], t: ['shed_wall', 'shed_window'], s: ['shed_window', 'shed_wall'], c: ['shed_wall', 'shed_wall'] }, bare: { g: ['shed_wall'], t: ['shed_wall'] }, park: { g: ['park_deck'], t: ['park_deck'] },
  house: { g: ['house_window', 'house_door', 'house_window', 'house_wall'], s: ['house_window|house_wall:30'], t: ['house_window|house_wall:30'], top: ['house_window|house_wall:30'], c: ['house_window', 'house_window'] }, stucco: { g: ['stucco_window', 'stucco_window|house_door:30'], t: ['stucco_window'] }, mission: { g: ['stucco_arch'], t: ['stucco_window', 'stucco_window', 'stucco_window|stucco_arch:20'], c: ['retail_band', 'stucco_window'] },
  paris: { g: ['paris_shop|lobby:15'], s: ['paris_window'], t: ['paris_window'], c: ['paris_shop', 'paris_window'] }, brown: { g: ['brown_base'], s: ['brown_window'], t: ['brown_window'] }, tokyo: { g: ['tokyo_shop'], t: ['tokyo_floor'] },
  hall: { g: ['hall_glass'], t: ['hall_glass'] }, terminal: { g: ['panel_glass'], t: ['panel_glass'] }, blank: { g: ['conc_blank'], t: ['conc_blank'] }, wall: { g: ['retail_band'], t: ['retail_band'] },
} satisfies Record<string, PlanDef>;
export type PlanName = keyof typeof PLANS;
export const PLAN_NAMES = Object.keys(PLANS) as PlanName[];
/** Writes the plans as texels (layer, other layer, its share, -), 32 per plan. */
export function writePlans(out: Float32Array, at: number, stride: number, bay: Map<string, number>): void {
  PLAN_NAMES.forEach((name, p) => {
    const d: PlanDef = PLANS[name], put = (r: number, c: number, s: string): void => { const [a, rest] = s.split('|'), [b, k] = rest ? rest.split(':') : [a, '0'], o = at + p * stride + (r * 8 + c) * 4, A = bay.get(a), B = bay.get(b); if (A === undefined || B === undefined) throw new Error('no bay ' + s); out[o] = A; out[o + 1] = B; out[o + 2] = +k / 100; };
    [d.g, d.s ?? d.t, d.t, d.top ?? d.t].forEach((row, r) => { for (let c = 0; c < 8; c++) put(r, c, c === 7 ? (d.c ? d.c[r === 0 ? 0 : 1] : row[0]) : row[c % row.length]); });
  });
}
export const PERIOD: Partial<Record<PlanName, number>> = { flats: 3, retail: 3, shed: 3, house: 4, stucco: 2, mission: 3 };

export type RoofName = 'roof_tar' | 'roof_gravel' | 'roof_white' | 'roof_metal' | 'roof_pave';
/** Everything a building's walls need to know. Colours are albedo, linear. */
export interface Look { plan: PlanName; wall: Vec3; dirt: number; trim: Vec3; frame: Vec3; glass: Vec3; mirror: number; bay: number; roof: RoofName; /** Kind of parapet and corner post. */ edge: 'brick' | 'plaster' | 'concrete' | 'stone' | 'tiles' | 'metal' | 'low' | 'none'; corner: string; cornice?: string; /** One house per column of cells, each in its own colour and height. */ rows?: boolean; /** Times the colour of the roof picture. */ top: Vec3; }
const mul = (c: Vec3, k: number): Vec3 => [c[0] * k, c[1] * k, c[2] * k];
const STONE: Vec3 = [0.46, 0.42, 0.35], WHITE: Vec3 = [0.66, 0.65, 0.61], DARK: Vec3 = [0.045, 0.047, 0.05], ALU: Vec3 = [0.42, 0.43, 0.44], BRONZE: Vec3 = [0.09, 0.06, 0.04], GREEN: Vec3 = [0.05, 0.09, 0.07], CLEAR: Vec3 = [0.92, 0.97, 0.95];
const pick = <T>(a: readonly T[], k: number): T => a[k % a.length], mix = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** What people paint and build with, so that no two neighbours look alike from the air. Albedo. */
const PAINT: Vec3[] = [[0.52, 0.50, 0.45], [0.50, 0.40, 0.26], [0.46, 0.29, 0.21], [0.33, 0.38, 0.33], [0.60, 0.58, 0.54], [0.30, 0.35, 0.40], [0.54, 0.45, 0.35], [0.27, 0.27, 0.26], [0.56, 0.36, 0.27], [0.42, 0.43, 0.38]], CLAY: Vec3[] = [[0.27, 0.105, 0.07], [0.20, 0.10, 0.075], [0.40, 0.29, 0.18], [0.33, 0.15, 0.09], [0.17, 0.085, 0.07], [0.46, 0.38, 0.28], [0.36, 0.20, 0.14], [0.50, 0.47, 0.42]], LIME: Vec3[] = [[0.50, 0.45, 0.36], [0.44, 0.36, 0.26], [0.54, 0.51, 0.45], [0.38, 0.31, 0.24], [0.46, 0.37, 0.31], [0.33, 0.31, 0.28]], SHED: Vec3[] = [[0.50, 0.51, 0.50], [0.17, 0.25, 0.33], [0.42, 0.36, 0.26], [0.33, 0.10, 0.07], [0.20, 0.29, 0.22], [0.58, 0.57, 0.53]];
/** Roofs: old tar, fresh gravel, silver paint, red gravel, moss. */
const TOPS: Vec3[] = [[1, 1, 1], [0.62, 0.62, 0.65], [1.25, 1.2, 1.1], [1.15, 0.86, 0.72], [0.82, 0.94, 0.72], [0.8, 0.8, 0.78], [1.35, 1.36, 1.38]];

export function lookOf(s: StructureDef): Look {
  const k = dice(s.id, s.seed, 7), v = k >>> 4, r = d1(k), w = dice(s.id, s.seed, 19), own = (a: readonly Vec3[], much: number): Vec3 => mul(mix(mul(s.tint, 0.78), pick(a, w >>> 3), s.hero ? 0.12 : much), 0.86 + 0.24 * d2(w)); let base = mul(s.tint, 0.72);
  const L = (plan: PlanName, o: Partial<Look>): Look => ({ plan, wall: base, dirt: 0.35 + 0.35 * r, trim: STONE, frame: DARK, glass: CLEAR, mirror: 0.12, bay: 2.5, roof: 'roof_tar', edge: 'plaster', corner: 'plaster', top: pick(TOPS, w >>> 9), ...o });
  if (/anchorage|plinth/i.test(s.name)) return L('blank', { wall: [0.43, 0.39, 0.32], trim: STONE, dirt: 0.7, edge: 'stone', corner: 'rustic', cornice: 'cornice_stone', roof: 'roof_pave', top: [1, 1, 1] }); // dressed stone, no windows, no plant on top
  if (s.style === 'greenhouse') return L('hall', { wall: mul(base, 1), trim: WHITE, frame: pick<Vec3>([[0.05, 0.10, 0.085], [0.14, 0.15, 0.16]], v), glass: [0.8, 0.95, 0.9], mirror: 0.2, edge: 'low', corner: 'metal', roof: 'roof_metal' });
  switch (s.look) {
    case 'mansard': return L('paris', { wall: [0.50 + 0.06 * r, 0.44 + 0.05 * r, 0.34 + 0.04 * r], trim: [0.56, 0.51, 0.41], frame: [0.03, 0.033, 0.035], edge: 'none', corner: 'stone_s', cornice: 'cornice_stone', roof: 'roof_metal' });
    case 'brownstone': return L('brown', { wall: pick<Vec3>([[0.20, 0.105, 0.07], [0.235, 0.13, 0.085], [0.17, 0.10, 0.075], [0.30, 0.19, 0.13]], v), trim: [0.26, 0.15, 0.10], frame: pick([DARK, BRONZE, GREEN], v >> 3), rows: true, edge: 'low', corner: 'rustic_s', cornice: 'cornice_wood' });
    case 'walkup': return L('walkup', { wall: pick<Vec3>([[0.27, 0.115, 0.08], [0.22, 0.10, 0.075], [0.36, 0.25, 0.17], [0.30, 0.15, 0.10]], v), trim: pick([STONE, WHITE], v >> 2), frame: pick([DARK, WHITE, GREEN], v >> 3), rows: true, edge: 'brick', corner: 'brick', cornice: 'cornice_wood' });
    case 'neon': case 'tiled': return L('tokyo', { wall: s.look === 'neon' ? pick<Vec3>([[0.42, 0.41, 0.39], [0.20, 0.21, 0.23], [0.50, 0.46, 0.40], [0.30, 0.25, 0.22]], v) : pick<Vec3>([[0.46, 0.42, 0.36], [0.33, 0.20, 0.15], [0.52, 0.51, 0.48], [0.24, 0.27, 0.29]], v), trim: ALU, frame: pick([DARK, ALU], v >> 2), edge: 'tiles', corner: 'tiles', mirror: 0.2, roof: 'roof_white' });
    case 'mission': return L('mission', { wall: pick<Vec3>([[0.64, 0.56, 0.44], [0.60, 0.44, 0.31], [0.66, 0.62, 0.54]], v), trim: [0.50, 0.36, 0.24], frame: BRONZE, edge: 'none', corner: 'plaster', roof: 'roof_pave' });
    case 'terminal': return L('terminal', { wall: [0.60, 0.61, 0.60], trim: WHITE, frame: ALU, glass: [0.75, 0.9, 0.95], mirror: 0.35, edge: 'low', corner: 'sheet', roof: 'roof_white' });
    case 'spire': return L('fins', { wall: [0.45, 0.42, 0.37], trim: [0.40, 0.36, 0.29], frame: [0.40, 0.41, 0.42], glass: [0.75, 0.85, 0.88], mirror: 0.45, bay: 1.5, edge: 'metal', corner: 'metal' });
    case 'collider': return L('bare', { wall: [0.52, 0.53, 0.52], trim: [0.05, 0.12, 0.30], frame: DARK, edge: 'low', corner: 'sheet', roof: 'roof_metal' });
    default:
  }
  const st: StructStyle = s.style;
  switch (st) {
    case 'glass': { // three characters: dark grid, mirrored skin, steel fins of the sixties
      const c = v % 3, t = mul(s.tint, 2.6), m = Math.max(...t), g: Vec3 = [0.35 + 0.65 * t[0] / m, 0.35 + 0.65 * t[1] / m, 0.35 + 0.65 * t[2] / m];
      return c === 0 ? L('grid', { wall: mul(ALU, 0.8), trim: pick<Vec3>([[0.10, 0.11, 0.12], [0.30, 0.31, 0.32], [0.16, 0.13, 0.10]], v >> 3), frame: pick([DARK, ALU, BRONZE], v >> 4), glass: g, mirror: 0.55, bay: 1.5, edge: 'metal', corner: 'metal', roof: 'roof_gravel', dirt: 0.15 })
        : c === 1 ? L('skin', { wall: mul(ALU, 0.8), trim: mul(g, 0.10), frame: [0.03, 0.032, 0.035], glass: g, mirror: 0.9, bay: 1.5, edge: 'metal', corner: 'metal', roof: 'roof_white', dirt: 0.1 })
          : L('fins', { wall: mul(ALU, 0.7), trim: pick<Vec3>([[0.055, 0.05, 0.045], [0.13, 0.10, 0.07], [0.22, 0.23, 0.24]], v >> 3), frame: pick([DARK, BRONZE, DARK], v >> 4), glass: [0.62, 0.52, 0.40], mirror: 0.4, bay: 1.5, edge: 'metal', corner: 'metal', roof: 'roof_gravel', dirt: 0.2 });
    }
    case 'concrete': return v % 2 || /condo|apartment|hotel/i.test(s.name) ? L('flats', { wall: own(PAINT, 0.7), trim: mul(own(PAINT, 0.4), 0.75), frame: pick([DARK, ALU], v >> 3), edge: 'plaster', roof: pick(['roof_white', 'roof_gravel', 'roof_tar', 'roof_pave'] as const, w) }) : L('office', { wall: own(PAINT, 0.45), trim: pick<Vec3>([[0.20, 0.20, 0.19], [0.34, 0.30, 0.24], [0.11, 0.14, 0.15]], v >> 2), edge: 'concrete', corner: 'concrete', roof: pick(['roof_gravel', 'roof_tar', 'roof_white'] as const, w), mirror: 0.25 });
    case 'brick': return /chimney|stack/i.test(s.name) || (s.nx === 1 && s.nz === 1 && s.ny >= 5) ? L('blank', { edge: 'none', corner: 'none' }) : L(/loft|brewery|studio|warehouse/i.test(s.name) || v % 3 === 0 ? 'loft' : 'brick', { wall: own(CLAY, 0.75), trim: STONE, frame: pick([DARK, WHITE, GREEN], v >> 2), roof: pick(['roof_tar', 'roof_gravel', 'roof_tar', 'roof_white'] as const, w), edge: 'brick', corner: 'brick', cornice: v % 2 ? 'cornice_stone' : undefined });
    case 'deco': return L('deco', { wall: own(LIME, 0.6), trim: pick<Vec3>([[0.50, 0.45, 0.36], [0.30, 0.22, 0.12], [0.17, 0.21, 0.20]], v), frame: BRONZE, edge: 'stone', corner: 'stone', cornice: 'cornice_deco', roof: pick(['roof_pave', 'roof_tar', 'roof_gravel'] as const, w) });
    case 'brutalist': return L('brutal', { wall: mul(s.tint, 0.85), dirt: 0.75, trim: [0.30, 0.29, 0.27], frame: BRONZE, edge: 'concrete', corner: 'coffer', roof: 'roof_gravel' });
    case 'retail': return L('retail', { wall: own(PAINT, 0.6), trim: WHITE, frame: pick([ALU, DARK], v), edge: 'plaster', roof: pick(['roof_white', 'roof_tar', 'roof_gravel'] as const, w) });
    case 'warehouse': return L('shed', { wall: own(SHED, 0.65), dirt: 0.6, trim: [0.36, 0.36, 0.35], frame: [0.14, 0.15, 0.16], edge: 'low', corner: 'sheet', roof: 'roof_metal' });
    case 'parking': return L('park', { dirt: 0.7, frame: [0.40, 0.33, 0.06], edge: 'concrete', corner: 'none', roof: 'roof_pave' });
    case 'house': base = mul(s.tint, 0.72 + 0.3 * d2(w)); return v % 3 === 0 ? L('stucco', { wall: base, trim: WHITE, frame: pick([WHITE, BRONZE], v >> 3), edge: 'none', corner: 'plaster' }) : L('house', { wall: base, trim: WHITE, frame: WHITE, edge: 'none', corner: 'siding' });
    default: return L('blank', { edge: 'none', corner: 'none' });
  }
}
/** Bays per cell on a wall of this width, windows of about `bay` metres. */
export const baysFor = (size: number, bay: number): number => Math.max(1, Math.round(size / bay));
export const storeysFor = (sy: number): number => Math.max(1, Math.round(sy / 3.72));
export type BayTable = readonly Bay[];
