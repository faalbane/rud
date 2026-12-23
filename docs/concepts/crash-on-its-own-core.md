# The crash on a core of its own

*Concept of 23 December 2026, 18:15, written before the work began. State of the work: [STATUS.md](../STATUS.md), branch `physics-worker`; the code calls it the twin (src/twin/).*

## Why
On an iPhone in Low Power Mode it lagged a little. Measured on a real Mac with the page made four times slower, at 30 pictures a second (`tools/lab/phone.mjs`):
in the crash the page's own work is 73 ms a picture where 33 are allowed; of all the time lost through late pictures the physics takes 26,000 of 47,000 ms. A step costs 9.8 ms there and a picture needs two or three of them.
The phone has six cores and we use one of them for physics AND drawing. The physics belongs on another one: the page then only draws what comes back.

## The idea: a twin
The simulation is deterministic (same start, same inputs, same result in every browser: 240 of 240; the leaderboard rests on it). So nothing has to be moved over: a worker flies THE SAME run from the same `Start` with
the same recorded inputs, is there when the ship hits, and from then on only the worker counts and the page shows its results.
1. **In flight** the page's own simulation goes on as today (it is cheap, and steering must not get slower by a single picture). The worker hears the inputs as they are recorded (one per INPUT_EVERY = 3 steps) and follows. It is started when there is
   nothing more urgent: not before the first picture, not while the opening screen loads; at the latest when a dive on a place is certain. It builds the place's layout and the physics itself, away from the page.
2. **At the hit** the page's simulation stops at that very step. From the next picture on the page asks for n more steps with the inputs of the hands and, while it draws picture k, the worker computes the steps of picture k+1 (a pipeline: one picture later, not more;
   the blow of the hit, where time stands still for 0.1 s, hides the change-over). If the worker is not ready at that moment, or does not exist, everything stays as it is today, with no gap.
3. **What comes back** is what `SimView` (src/types.ts) promises, nothing else: scalars, rocket, bodies (pos, prev, quat, prevQuat, vel, asleep, burning, crumple, squash, dents, lost, bend, hidden, new ones), clusters, cells that changed, vehicles, props, glass, pools, orbital pieces, ledger entries
   that changed, stats, the events in their order, the recorded inputs. Packed into typed arrays whose buffers travel back and forth (transfer, no copies, no garbage), unpacked into objects that live as long as the run: render modules keep references and compare identities (`dents` and `cells` are "same array for the life of the body").
   The picture never writes to the simulation, so nobody else has to change. `prev`/`alpha` keep working: a snapshot holds the last two steps of everything that moves.
4. **Time.** The speed of the show (timeScale, blow, breath, films) stays with the page; the worker is asked for whole steps. If it falls behind, the world gets slower, as today with MAX_TICKS, never jerky: it must not show the same state twice and then two at once. If it has not answered for 400 ms (killed, frozen), the page goes on by itself from its own simulation (it still
   has it; a run is its inputs) or gives the run a clean end; nothing may ever hang.
5. **Watching** (a film, REPLAY, a run from the leaderboard, a dare): all inputs are known, so the worker can count ahead by several pictures and there is no delay at all. The scout of the films (src/clip/scout.ts, which runs a whole crash on the page in slices) belongs into a worker as well if that is easy. Clips are made step by step, picture by picture: they may keep the page's own simulation, or wait for the worker. Do the live run first.
6. **Memory** counts on an iPhone (the page and its workers share one limit): one physics world at a time if possible. Let the page's own world go once the worker has taken over and has proved itself, or build the page's world without what only the crash needs (the flight asks it for `vehicleAt` and nothing else: src/sim/flight.ts:146, src/sim/dive.ts:18). After the invoice the worker sleeps or goes.
   WebKit does not collect the garbage of an idle worker (see src/boot/crew.ts). The code of the simulation is in the chunk of src/sim/verify.worker.ts already; do not load Rapier twice over the line, and do not make the first load bigger.
7. **Tests stay as they are**: `__rud.step`, `?freeze`, the autopilot, clips and every script that steps the game by hand use the page's own simulation, synchronously. The twin only serves the live loop (requestAnimationFrame). `?twin=no` switches it off, for comparisons; `__rud.state()` says whether it is at work.

## Files
src/session.ts, src/twin/ (worker, packing, mirror), tests/twin.test.ts, tests/relay.test.ts, tools/twin.mjs; in src/game.ts only the lines that make, advance, end and free a session. Nothing in src/sim changes a result; reading
access for the packing is fine. The packing follows `SimView` and fails a test when somebody adds a field to it and forgets the twin.

## Proof
- tests/twin.test.ts (Node, worker_threads or the same code without a thread): for the recorded runs in tests/fixtures/runs.json the mirror equals the plain simulation in every field of `SimView` at every picture, with 1, 2, 3 and 6 steps a picture, with inputs that arrive late, and the final hash, ledger, stats and code are the same.
- tools/twin.mjs in Chromium, WebKit, Firefox (the built page, real time): a run with real keys, hit, shove, crashbreaker, tour, invoice, RETRY in the middle of the crash, home in the middle, back to another tab, the end of the world, the Moon, water, a field, a second town right after; no errors, the same total as re-flying the code gives.
- Numbers before and after with `tools/lab/phone.mjs`: time of the page per picture in the crash, late pictures, at 2.5 and 4 times slower, 30 and 60 Hz, Chrome and WebKit on a real Mac (macos-26). Goal: `sim` below 2 ms a picture on the page at four times slower, late pictures in the crash at most a third of before.
- Delay from a key to the picture, before and after (steps between the input and the first picture that shows it): at most one picture more.
- Memory with tools/phone.mjs in Apple's iPhone simulator (macos-26): at most 40 MB more at the worst moment, better none.
