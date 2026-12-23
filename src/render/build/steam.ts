/** Mouths that steam or smoke while their cell stands. For the effects. */
import type { PlaceLayout, Vec3 } from '../../types.ts';

export interface SteamVent { struct: number; /** Global index of the top cell nearest the mouth's rim; no steam once it is gone. */ cell: number; pos: Vec3; radius: number; kind: 'steam' | 'smoke' }
export function steamVents(l: Pick<PlaceLayout, 'structures'>): SteamVent[] {
  return l.structures.filter((s) => s.style === 'cooling' || (s.style === 'brick' && s.nx === 1 && s.nz === 1 && s.ny > 4)).map((s) => {
    const steam = s.style === 'cooling'; // the narrow tower opens again to three quarters of its foot, the chimney tapers by a twentieth per cell (special.ts)
    return { struct: s.id, cell: s.cell0 + (s.nx >> 1) + s.nx * (s.nz - 1 + s.nz * (s.ny - 1)), pos: [s.x, s.y + s.ny * s.sy, s.z], radius: steam ? s.nx * s.sx * 0.37 : s.sx * 0.45 * 0.95 ** s.ny, kind: steam ? 'steam' : 'smoke' };
  });
}
