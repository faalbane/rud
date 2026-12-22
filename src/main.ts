/** Tiny first chunk: paint, capability check, then pull in the game behind the inline loader from index.html. */
const boot = document.getElementById('boot')!, bar = document.getElementById('bar')!, note = document.getElementById('note')!;

function fail(html: string): void { boot.classList.add('dead'); note.innerHTML = html; }

async function main(): Promise<void> {
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) { fail('This crash needs <b>WebGL&nbsp;2</b>. Try a current Chrome, Edge, Firefox or Safari, and check that hardware acceleration is on.'); return; }
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  let shown = 0;
  const report = (p: number, label: string) => { shown = Math.max(shown, p); bar.style.transform = `scaleX(${shown})`; note.textContent = label; };
  report(0.02, 'Clearing the launch pad');
  const { createGame } = await import('./game.ts');
  await createGame(document.getElementById('app')!, document.getElementById('view') as HTMLCanvasElement, document.getElementById('hud') as HTMLCanvasElement, report);
  boot.classList.add('gone'); setTimeout(() => boot.remove(), 700);
  (window as unknown as { __ready: boolean }).__ready = true;
}

main().catch((e: unknown) => { console.error(e); fail('Rapid unscheduled disassembly of the web page itself. <a href="">Reload</a> usually fixes it.'); });
