/** Thumbs on glass. An iPhone numbers its fingers from a random start (arc4random in WebKit's WKTouchEventsGestureRecognizer), so half of all sessions have negative numbers from beginning to end. */
import assert from 'node:assert/strict';
import test from 'node:test';

const win = new EventTarget(), G = globalThis as unknown as Record<string, unknown>;
class El extends EventTarget { style = { setProperty() {} }; closest() { return null; } }
Object.assign(G, { addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), document: Object.assign(new EventTarget(), { hidden: false }), Element: El, HTMLElement: El, innerWidth: 390, matchMedia: () => ({ matches: true }) });
const { createInput } = await import('../src/ui/input.ts');
const root = new El(), input = createInput(root as unknown as HTMLElement);
const touch = (type: string, pointerId: number, clientX: number, clientY = 600) => { const e = Object.assign(new Event(type), { pointerId, clientX, clientY, pointerType: 'touch' }); if (type === 'pointerdown') root.dispatchEvent(e); else win.dispatchEvent(e); };

for (const first of [1, 0, -1, -2, 2147483647, -2147483648, -1574638392]) test(`stick and BURN work when the fingers are number ${first} and the next`, () => {
  const burn = first, stick = (first + 1) | 0;
  assert.deepEqual(input.read(), { sx: 0, sy: 0, burn: false, boom: false });
  touch('pointerdown', burn, 320); let f = input.read(); assert.equal(f.burn, true, 'pressed'); assert.equal(f.boom, true); f = input.read(); assert.equal(f.burn, true, 'held'); assert.equal(f.boom, false);
  touch('pointerdown', stick, 90); touch('pointermove', stick, 144); f = input.read(); assert.equal(f.sx, 7); assert.equal(f.burn, true, 'both thumbs');
  touch('pointerdown', (first + 2) | 0, 100); touch('pointermove', (first + 2) | 0, 40); assert.equal(input.read().sx, 7, 'a third finger changes nothing'); touch('pointerup', (first + 2) | 0, 40);
  touch('pointerup', stick, 144); f = input.read(); assert.equal(f.sx, 0); assert.equal(f.burn, true, 'the other thumb is still down');
  touch('pointercancel', burn, 320); assert.equal(input.read().burn, false, 'let go');
});
