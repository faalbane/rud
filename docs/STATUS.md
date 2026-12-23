# Where we are

**As of 23 December 2026, 19:30 UTC.** Whoever changes the situation (hands over, merges, releases) changes this file in the same push. Times are UTC. Older than a day? Trust `git log` first.

| | Commit | What it is |
|---|---|---|
| Live | `73d84ef`, since 18:34 | Version 3, season 3 |
| `main` | everything of the **next update**, no new season | Finished and tested, waits for a last review. Not live: its last commits say `[skip ci]` |
| [`season-4`](https://github.com/faalbane/rud/tree/season-4) | `main` plus one unbroken fall from orbit to the street | First complete state, being polished. Changes results: new season |
| [`physics-worker`](https://github.com/faalbane/rud/tree/physics-worker) | `main` plus the crash physics on a processor core of its own | Runs, tests in browsers and numbers are missing. Meant to go out with season 4 |

A Claude Code session is still working on all four. If the branches have commits newer than this file, that work has gone on; if nothing has moved for some hours, it is free to be taken over.

## What the owner asked for last (17:46, after playing on an iPhone) and what became of it

1. **"A really quick countdown, 3, 2, 1, and then the user is in control."** Live. 1.8 s from the opening screen, 1.2 s after RETRY (`START` in src/config.ts).
2. **No lag on phones.** First part on `main`, second part on `physics-worker`, more below.
3. **One continuous fall, no transition at the edge of the air.** On `season-4`.

---

## The next update (on `main`, season 3)

**What is in it, for a player:** pictures at an even pace, also in Low Power Mode (src/boot/pacer.ts); the camera asks only what is near (a third of the time); the letters of the display are painted by a worker; less work
for the graphics card on phones (shadows, glow, triangles, one pass less); real rubble instead of sand under fallen houses; better stops in the fly-through; satellites, ring and Moon built without standstills; Safari no longer
waits for painted letters at the start (1.5 to 4.5 s of the first seconds); half as many shader programs at a time on PCs with many cores; whoever hammers the crashbreaker as the wreck comes to rest no longer skips the
fly-through; "Copy performance report" in the settings (nothing is sent, it goes onto the clipboard: ask the owner for one when a phone still lags).

**Checked on `b707c8f`:** `check.yml` green, fingerprints as released; `tools/trouble.mjs` in Safari's engine without a single failure (all cases but `honest`, which was still running); two thumbs, upright and
sideways, 56 of 56; Firefox (only the two sound checks that always fail on machines without a sound card); pictures of all seven places on phone and desktop looked at. Windows, frames over 50 ms after LAUNCH: 6, 16 and 18,
longest 145 to 194 ms (live version on the same machines: 30 and 25, longest 454 and 384).

**What is left to do:**
1. Take in `9c2e46f` from `season-4` (`git cherry-pick 9c2e46f`: src/boot/echo.ts, game.ts and a test). Without it a phone that draws every second picture is held back further by the ear for slow cards.
2. A review of the whole difference to the live version by five readers was under way (loop and pacing, camera, display, picture, everything else). Its results belong here. Nothing found yet.
3. `npm test`, `check.yml`, `trouble.mjs` and `thumbs.mjs` once more on the final state, then push to `main` with a last commit **without** `[skip ci]`.
4. Afterwards: `node tools/thumbs.mjs --url https://faalbane.github.io/rud/` (reads only), and the log of the workflow *Leaderboard*, which runs after every release.

## Season 4: one unbroken fall (branch `season-4`)

Concept: [docs/concepts/one-fall.md](concepts/one-fall.md). Before: the ground came fifty times closer in 1.2 seconds, everything on the screen changed at once. Now the town lies where it really lies, a
small patch under the clouds from 60 km up, and grows until one is between the towers.

**In:** simulation (a town is a true piece of the Earth from the edge of the air down; src/sim/{flight,globe,orbit}.ts), eye and camera as one, light, clouds, stars and air by height (`LOOK` in src/descent.ts), instruments,
signs, glow, sound and music by height, clips that show the fall; three repairs of the simulation that had to wait for a new season (a wreck in the water can still be steered; a late pull over water skips; the ship comes down in
the place the display names).

**Facts one has to know there:** the space of a town is entered about 72 km up (573 km real). It is a flat frame that touches the Earth in the middle of the town, and the ground is a ball: far out `pos[1]` is **not** the height,
use `realHeight(sim)` (src/fall.ts) or `rocket.altKm`. `r.vel` is the real velocity (up to 200,000 m/s), `r.speed` stays the ship's own (330 to 800). Phase `entry` lasts from the edge of the air to 1,400 m (3.2 s, burning 2.2).

**Left to do, in this order:**
1. Look at the fall in all seven places and one empty one (`tools/remote/pics.sh fall tools/remote/shots/fall.json`; New York, Paris and Tokyo have been seen and are right). Known: **Tokyo is far too dark** all the way down (a
   carpet of light is what one expects); New York from 10 km could show water, parks and blocks more clearly.
2. No hitch on the way down: first draws of shader programs belong before the fall (area guide *loading*), the picture of the air is painted anew nearly every frame (src/render/space3/air.ts, threshold and size), and on a slow
   PC the fall outruns the houses: slow the world down a little while the town is not ready, never in films.
3. Merge `physics-worker`.
4. End the season (below).
5. Everything under "Before a release" in AGENTS.md, and a film of every place.

**How a season ends.** `GAME.SIM_VERSION` 3 → 4 in src/config.ts; the keys `.v3` in index.html (tests/guard.test.ts says which); `npx tsx scripts/solve.ts` (its dials are season 3's, and two of the thirty recorded runs use them);
`npx tsx scripts/same.ts --write` (records tests/fixtures/runs.json anew); `node --import tsx scripts/fingerprint.ts --write` only if a place has changed on purpose; medals (`scripts/medals.ts`: in New York somebody who touches
nothing gets gold today, which is too easy); `node src/boot/bake.mjs --atlas` if prices, medals or hints have changed; numbers in docs/TESTING.md, the paragraph *Entry* and the one about the globe in docs/DESIGN.md. Old links
then say "older laws of physics" (tests/fixtures/old-links.json tries one), the leaderboard starts empty by itself, and the owner should be told so. Then the same runs in other browsers: `node tools/same.mjs --browser firefox,webkit`.

## The crash on a core of its own (branch `physics-worker`)

Concept: [docs/concepts/crash-on-its-own-core.md](concepts/crash-on-its-own-core.md). Why: on a phone one core counts the crash and draws it; more than half of the time lost through late pictures was the physics. A worker flies the
same run from the same inputs; at the hit the page stops counting and shows what the worker sends. No worker, a late one or a dead one: the page does it itself, as today.

**In:** src/twin/ (tape, packing, mirror, relay, worker), tests/twin.test.ts (every field of `SimView`, bit for bit, thirty runs), tests/relay.test.ts (a worker that is quick, slow, late, or dies). `?twin=no` switches it off.

**Left to do:** `tools/twin.mjs` in three browsers; numbers before and after with `tools/lab/phone.mjs --query "q=low&twin=4"` against `twin=no` (goal: under 2 ms a picture for the physics on the page at four times slower, a third
of the late pictures); memory in the iPhone simulator with `tools/phone.mjs` (at most 40 MB more); the merge with `season-4` (a new field of `SimView` needs a line in src/twin/tape.ts, `tsc` says so); the search for film
moments (src/clip/scout.ts) into a worker as well.

## What else is open, most important first

- **First draws in Safari.** With an empty shader cache, which is what a phone has after every release, the first draw of a program stops the picture for up to a second in orbit and a quarter of a second in the fall. Probably what
  the owner felt. `tools/lab/phone.mjs --cold` shows it.
- Frame rate on phones in town and crash (area guide *rendering* has the table); computers at medium: 22 to 26 ms on a virtual M1, goal 16.
- A slow PC on a first visit falls into streets whose houses are not there yet.
- Total Loss is nearly out of reach for people with hands (area guide *board and tests*): widen the tolerance with a new season.
- Never checked, because nobody here can: a real iPhone, sound by ear, the upload of a clip to X, Firefox with a sound card, PCs with more than four cores.
- A trailer of 20 to 30 seconds for the owner's own post, made with the game's own clip machinery (src/clip), once season 4 is live.
- Files of version 2 that nothing uses any more (src/render/{city,fx,space}, some pictures in public/assets/fx): delete them once the branches above are merged.

## Numbers to beat

| | Where | Now |
|---|---|---|
| LAUNCH works | live page, good line | 2.1 s; virtual Mac at 50 Mbit/s 3.5 s; Windows 1.8 to 3.7 s |
| Transferred before LAUNCH | | about 2.3 MB, goal 1.5 |
| Memory of the page, iPhone simulator, tier low | everything built / at the bill | 300 / 380 to 390 MB (this morning 689 / 811) |
| Late pictures, Mac 2.5 times slower at 30 a second | orbit, fall, dive, crash, tour, bill | 10, 12, 9, 6, 6, 8 percent |
| A picture on the graphics card, virtual M1, tier low at 1510 x 828 | dive, low, crash, tour | 13.6, 12.4, 11.8, 10.7 ms (before 19 to 21) |

## Where the leaderboard stands

Empty: nobody has filed a claim yet. The database is a Firebase Realtime Database that belongs to the owner; its address is in src/config.ts, its rules in database.rules.json, the script that made it in scripts/create-database.sh.
Nobody but the owner can get into its console. Rows can be added and never changed or deleted by the rules.
