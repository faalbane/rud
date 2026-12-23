/** Everything written on signs, sterns and doors, in one atlas. Names come from the layout, so nothing here has to be kept in step with it. */
import * as THREE from 'three';
import type { CityLayout } from '../../types.ts';

/** Atlas rectangle u0 v0 u1 v1, and width / height. */
export type Print = readonly [number, number, number, number, number];
type Ctx = CanvasRenderingContext2D;
const SIZE = 1024, FONT = '"Barlow Condensed", "Arial Narrow", Impact, sans-serif';

export interface Prints { tex: THREE.CanvasTexture; signs: Print[]; gate: Print; digits: Print[]; doors: Print[]; balloon: Print; names: Print[]; numbers: Print[]; gun: Print; pad: Print; camp: Print[]; tower: Print }

export function makePrints(layout: CityLayout, scale: number): Prints {
  const cv = document.createElement('canvas'); cv.width = cv.height = SIZE * scale; const c = cv.getContext('2d')!; c.scale(scale, scale); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  const jobs: { w: number; h: number; draw: (c: Ctx, w: number, h: number) => void; to: number[] }[] = [], put = (w: number, h: number, draw: (c: Ctx, w: number, h: number) => void): Print => { const to = [0, 0, 1, 1, w / h]; jobs.push({ w, h, draw, to }); return to as unknown as Print; };
  /** Shelf packing, tallest first. */
  const pack = () => {
    let X = 2, Y = 2, H = 0; jobs.sort((a, b) => b.h - a.h || b.w - a.w); const left = jobs.slice(); while (left.length) {
      let i = left.findIndex((q) => X + q.w + 2 <= SIZE); if (i < 0) { X = 2; Y += H + 4; H = 0; i = 0; } const { w, h, draw, to } = left.splice(i, 1)[0]; if (Y + h > SIZE) console.warn('[oddities] sign atlas is full'); const x = X, y = Y; X += w + 4; H = Math.max(H, h);
      c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, w, h); c.clip(); draw(c, w, h); c.restore(); to[0] = (x + 1) / SIZE; to[1] = 1 - (y + h - 1) / SIZE; to[2] = (x + w - 1) / SIZE; to[3] = 1 - (y + 1) / SIZE;
    }
  };
  const text = (s: string, x: number, y: number, px: number, fill: string, max: number, weight = 900) => { c.fillStyle = fill; c.font = `${weight} ${px}px ${FONT}`; c.fillText(s, x, y, max); };
  const board = (bg: string, rim: string) => (_: Ctx, w: number, h: number) => { c.fillStyle = bg; c.fillRect(0, 0, w, h); c.strokeStyle = rim; c.lineWidth = 5; c.strokeRect(6, 6, w - 12, h - 12); c.fillStyle = 'rgba(20,16,12,.55)'; for (const [a, b] of [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]]) { c.beginPath(); c.arc(a, b, 3, 0, 7); c.fill(); } };
  const sign = (head: string, bar: string, lines: [string, number][], small?: string): Print => put(236, 160, (_, w, h) => {
    board('#ece7da', '#1c1a17')(c, w, h); c.fillStyle = bar; c.fillRect(9, 9, w - 18, 40); text(head, w / 2, 31, 36, '#f6f2e6', w - 34); const top = 55, room = h - top - (small ? 32 : 14), sum = lines.reduce((s, l) => s + l[1], 0); let y = top;
    for (const [s, k] of lines) { const lh = (room * k) / sum; text(s, w / 2, y + lh / 2 + 2, lh * 0.98, '#191713', w - 30); y += lh; } if (small) text(small, w / 2, h - 23, 18, '#3a352c', w - 30, 600);
  });
  const stencil = (s: string, w: number, h: number, fill: string, weight = 900, ch = 0.98) => put(w, h, () => text(s, w / 2, h * 0.54, h * ch, fill, w - 6, weight));

  const signs = [
    sign('NOTICE', '#1f4f86', [['NOTHING', 1.25], ['TO SEE HERE.', 1.05]], 'PLEASE LOOK ELSEWHERE.'),
    sign('WARNING', '#b3261c', [['THIS IS A', 0.7], ['WEATHER STATION', 1.1]], 'THE WEATHER IS CLASSIFIED.'),
    sign('RESTRICTED AREA', '#b3261c', [['THE AREA IS FINE.', 1], ['YOU ARE RESTRICTED.', 1]]),
    sign('NO PHOTOGRAPHY', '#1c1a17', [['NO SKETCHING.', 1], ['NO REMEMBERING.', 1]]),
    sign('CAUTION', '#c98a12', [['LOW-FLYING', 1], ['NOTHING', 1.3]], 'NEXT 12 MILES'),
    sign('NOTICE', '#1f4f86', [['BY READING THIS SIGN', 0.8], ['YOU AGREE', 1.2]], 'THAT YOU DID NOT READ THIS SIGN.'),
  ];
  const gate = put(420, 160, (_, w, h) => { board('#1f3f33', '#e8e2cf')(c, w, h); text(layout.base?.label.toUpperCase() ?? 'WEATHER STATION', w / 2, 52, 46, '#efe9d6', w - 36); text((layout.base?.note ?? '').toUpperCase() + '.', w / 2, 92, 28, '#d9c77f', w - 36, 700); text('ALL VISITORS MUST REPORT TO THE DESK. THERE IS NO DESK.', w / 2, 127, 20, '#efe9d6', w - 36, 600); });
  const digits = ['1', '2', '3'].map((d) => stencil(d, 78, 124, '#ece6d6')), doors = ['WEATHER', 'MORE WEATHER', 'PLEASE STOP ASKING'].map((s) => stencil(s, 330, 44, '#e9e2cf'));
  const balloon = put(400, 84, (_, w, h) => { text('WEATHER BALLOON', w / 2, h * 0.36, 58, '#26303a', w - 8); text('(THE ACTUAL ONE)', w / 2, h * 0.8, 28, '#26303a', w - 8, 700); });
  const ships = layout.structures.filter((s) => s.look === 'navy');
  const names = ships.map((s) => put(460, 84, (_, w, h) => { text(s.name.toUpperCase(), w / 2, h * 0.36, 56, '#f0efe8', w - 8); text('HOME PORT: UNDER REVIEW', w / 2, h * 0.82, 24, '#dcdad0', w - 8, 700); })), numbers = ships.map((_, i) => stencil(['404', 'N/A', 'TBD', '1 OF 1'][i % 4], 210, 104, '#eceade'));
  const gun = put(236, 70, (_, w, h) => { board('#ece7da', '#1c1a17')(c, w, h); text('THIS IS NOT A GUN', w / 2, h / 2 + 2, 38, '#191713', w - 34); });
  const pad = put(220, 220, (_, w) => { c.strokeStyle = '#e8e6da'; c.lineWidth = 9; c.beginPath(); c.arc(w / 2, w / 2, w / 2 - 8, 0, 7); c.stroke(); text('H?', w / 2, w / 2 + 6, 150, '#e8e6da', w); });
  const camp = [
    put(300, 180, (_, w, h) => { board('#e9dfc4', '#3a2a18')(c, w, h); text('LARGE BIPED', w / 2, 38, 44, '#2b2014', w - 30); text('RESEARCH CAMP', w / 2, 76, 44, '#2b2014', w - 30); text('DAYS WITHOUT A CLEAR PHOTO', w / 2, 112, 23, '#2b2014', w - 30, 700); c.fillStyle = '#fbf7ea'; c.fillRect(w / 2 - 52, 128, 104, 38); text('20,214', w / 2, 149, 38, '#a3211a', 96); }),
    put(236, 90, (_, w, h) => { board('#e9dfc4', '#3a2a18')(c, w, h); text('PLEASE DO NOT FEED.', w / 2, 32, 32, '#2b2014', w - 26); text('HE LEAVES REVIEWS.', w / 2, 63, 28, '#a3211a', w - 26); }),
  ];
  const tower = stencil('CLOUDS', 300, 88, '#2a2723');
  pack(); const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  return { tex, signs, gate, digits, doors, balloon, names, numbers, gun, pad, camp, tower };
}
/** The part of a print a Geo card needs. */
export const uvOf = (p: Print): readonly number[] => p.slice(0, 4);
