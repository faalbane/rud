> **Start here:** Read `README.md` first for project overview, repo map, setup, environment/secret names, CI/CD, and rollback. Do not duplicate `README.md` facts here.

# Start here

For whoever picks up work on R.U.D., person or agent, knowing nothing yet. Five minutes to read; everything else is linked from here.

**What it is.** A browser game, live at <https://faalbane.github.io/rud/>: the Crash Mode of *Burnout 3: Takedown*, but the car is a rocket and the junction is the real Earth. Free flight round a real
globe with limited fuel, a dive on a real place, the crash, steering the burning wreck into more of it, a fly-through past the damage with price tags, an itemised invoice, two leaderboards, replays in a
link, clips for X. No install, no login, no tracking. Most people open it on a phone, often inside another app.

| Read | For |
|---|---|
| **[docs/STATUS.md](docs/STATUS.md)** | **Where we are**: what is live, what waits on `main`, what is being built on which branch, what comes next. Always read this second |
| [docs/DESIGN.md](docs/DESIGN.md) | What the game is, its tone, how it is put together |
| [docs/TESTING.md](docs/TESTING.md) | What is checked where, and how |
| [docs/areas/](docs/areas/) | One guide per part of the code: how it works, its knobs, its traps, its loose ends |
| [docs/concepts/](docs/concepts/) | The two large pieces under construction: one unbroken fall, and the crash physics on a processor core of its own |
| [tools/remote/](tools/remote/README.md) | How to borrow GitHub's machines (Linux, Windows, Mac, iPhone simulator) for tests and photographs |

## Run it

```bash
npm ci
npm run dev            # http://127.0.0.1:5173, the pages in dev/ show one thing at a time
npx tsc --noEmit
node --import tsx --test tests/guard.test.ts     # 0.2 s, before every commit
npm test               # 4 minutes
npx vite build         # dist/, what the browser tools want
```

`window.__rud` (src/hooks.ts) drives the game from a script or the console. Places: 1 Los Angeles, 2 New York, 3 San Diego, 4 Nevada, 5 CERN, 6 Paris, 7 Tokyo.

```js
await __rud.all(2);                     // everything of New York is built
__rud.dropIn(2, 'downtown');            // top of the dive, with a pilot
__rud.until('crash');                   // 'orbit' 'entry' 'approach' 'crash' 'settled' ... or a function
__rud.skip(1.2); __rud.sheet(24, 0.1, 6)   // one contact sheet: 24 moments, 0.1 s apart. The best way to judge motion
```

Address: `?q=low|medium|high|ultra`, `?place=N`, `?freeze` (time only moves when a script says so).

## How we ship

- Straight to `main`, no pull requests unless the owner asks for one.
- **Every push to `main` goes live** (tests, build, Pages: about two minutes), unless the message of its **last** commit contains `[skip ci]`. So `main` may be ahead of the live page: docs/STATUS.md says by what.
- Work that is not finished lives on a branch and is listed in docs/STATUS.md. Update that file whenever you hand something over or release.
- Small finished commits. The message says what is different for a player, then why.
- Before a release: `check.yml` green, `tools/trouble.mjs` in Safari's engine and Firefox, `tools/thumbs.mjs`, pictures of all seven places looked at, a look at the news (nothing may read as a joke about something that has just happened in one of the places). After it: the live page, looked at.
- A release changes file names, and GitHub Pages lets browsers keep a page for ten minutes. `scripts/keep.mjs` keeps the files of earlier releases for two days, so an open page does not break.

## What must not happen

1. **Nobody writes to the live leaderboard but players.** No test, script or agent files a run from faalbane.github.io, and rows cannot be deleted. Other hosts use the board `v0` by themselves. Looking is fine.
2. **`src/sim` is the season.** A run is its inputs, and everybody flies it again: any change there that changes a result makes every recorded run and link of the season worthless. `tests/same.test.ts` notices.
   Either take it back, or end the season on purpose (steps in docs/STATUS.md). In `src/sim`: no `Math.sin`, `Math.random`, `Date`, no reading of anything outside.
3. **Tone.** Deadpan insurance satire about property. Every place has been evacuated: no people, nobody hurt, no animals. No real brands, companies or persons, no flags, no memorials, no aircraft into towers,
   nothing at places of recent mass death or war, and no tower being hit in the default share picture or clip. Real place names, generic look-alike buildings. Texts short and dry.
4. **The ways onto the *Total Loss* board are a secret.** The game says that a handful exist and nothing more. Not in the interface, not in share texts, not in these documents.
5. **No third parties.** The game talks to its own files and its own Firebase database, nothing else (a content security policy enforces it). No secrets, keys or private data in the repository: it is public.
6. Material is our own work or CC0, MIT, OFL; pictures of the Earth as listed in the README.

## What the owner wants

Said over the first two days, in the order in which it seems to matter. When in doubt, decide in this direction.

- **The crash is the game.** High fidelity, close, readable: materials that break as what they are, cars that hit other cars, compound damage, chain reactions, the wreck in the middle of the picture. Cars as dots of light from far above were the low point.
- **Quality of a large studio, in a browser, at once.** The opening screen is there immediately; nobody waits ten seconds for anything; nothing is blurred.
- **Phones count as much as computers.** The owner plays on a large iPhone, often in Low Power Mode. No lag, both thumbs work, nothing covers anything.
- **A quick 3, 2, 1, and then the player is in control.** Nothing may be hit before somebody touches a control.
- **One continuous fall** from orbit to the street, without a transition.
- **Freedom.** A real globe, no forced corridor; fuel is the limit; out of fuel the ship falls and can still be steered. The Moon is reached only by way of the ring ship.
- Loved, please keep: the fly-throughs, the amounts, the animations, slow motion.
- Landing in a field costs next to nothing outside the ship. Scores appear at once. Firebase, no other service. A discreet link to the author and to the tip page.

## Traps that have cost us hours

- **Long lines are on purpose, `//` in the middle of one is not**: it swallows the rest. Use `/* */`. `tests/guard.test.ts` catches it; tools/remote/join.py and conflicts.py help with merges in long lines.
- WebKit numbers fingers with random signed 32-bit values. Never use a number for "no finger".
- No `crossorigin` on preload links of our own files: Safari then loads everything twice. Code that comes later goes through `sure('path', () => import(...))` (src/boot/net.ts), never a bare `import()`.
- Never draw with a shader program that has just been made: `await renderer.compileAsync(...)` first, or the whole page stands still on Windows.
- GLSL loops only as `for (int i = 0; i < NUMBER; i++)`: any other end costs milliseconds per picture on Apple's cards.
- Nothing is sent to the graphics card in the middle of a pass (see docs/areas/rendering.md).
- 2D canvases whose pixels go into WebGL or a video need `PAINT` (src/ui/fonts.ts), or Safari paints them black or slowly.
- Pictures in `public/assets` may have a twin of half the size for phones (`<name>-s.webp`): change one, make the other with `python3 tools/webp/half.py <name>`.
- GitHub's Linux machines have no graphics card (about 20 times slower) and no sound card (two sound checks fail there in Firefox, always). Apple's iPhone simulator draws shadows wrongly: a black ship there is the simulator's own.
- Numbers from GitHub's virtual Macs vary by 20 to 50 percent from run to run. Compare two versions in one run (`tools/bench.mjs`, `tools/lab/pair.mjs`, `tools/lab/phone.mjs --dists`).
