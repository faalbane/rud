/**
 * Everything the flight display draws with, drawn once where nobody looks. Chrome builds a pipeline for each kind of drawing the first time it is seen, 0.1 to
 * 0.5 s on a Mac, on the thread that also shows the picture; while the opening screen is up, that goes unnoticed. One kind per turn, and none after
 * LAUNCH: from there on the display needs them itself.
 */
import { COND, PAINT, SANS } from './fonts.ts';

const FIRST = 700, GAP = 220;

export function rehearse(): void {
  const sheet = document.createElement('canvas'); sheet.width = sheet.height = 360; const c = sheet.getContext('2d'); if (!c) return;
  const sprite = document.createElement('canvas'); sprite.width = sprite.height = 48; sprite.getContext('2d', PAINT)?.fillRect(6, 6, 36, 36);
  const box = () => { c.beginPath(); c.moveTo(20, 200); c.lineTo(120, 200); c.lineTo(110, 240); c.lineTo(10, 240); c.closePath(); };
  const kinds: (() => void)[] = [
    () => { c.fillStyle = 'rgba(3,11,28,.5)'; c.strokeStyle = 'rgba(3,11,28,.5)'; c.lineJoin = 'round'; c.lineWidth = 3; c.fillRect(0, 0, 90, 20); },
    () => { c.globalAlpha = 0.7; c.drawImage(sprite, 10, 60, 90, 70); c.globalAlpha = 1; },
    () => { c.font = `500 17px ${SANS}`; c.strokeText('7,800 m/s', 4, 40); c.fillText('7,800 m/s', 4, 40); c.font = `600 40px ${COND}`; c.fillText('FUEL', 130, 60); },
    () => { c.beginPath(); c.arc(60, 160, 24, 0, 7); c.fill(); c.stroke(); c.beginPath(); c.roundRect(130, 90, 60, 30, 5); c.fill(); c.stroke(); },
    () => { box(); c.fill(); c.stroke(); },
    () => { c.save(); box(); c.clip(); c.transform(1, 0, -0.2, 1, 0, 0); c.fillRect(0, 190, 200, 60); c.restore(); },
  ];
  const next = () => { const kind = kinds.shift(); if (!kind || document.querySelector('#home.going')) return; kind(); createImageBitmap(sheet).then((b) => { b.close(); setTimeout(next, GAP); }, () => undefined); }; // the copy makes the card draw now, not sometime
  setTimeout(next, FIRST);
}
