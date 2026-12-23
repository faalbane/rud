# What is checked, where, and how

Three questions, in this order: does a run give the same result everywhere, does the game survive what browsers do to it, and does it look and feel right. The first two have an answer of yes or no. The third needs somebody who looks at pictures.

| Question | Where the answer comes from | Time |
|---|---|---|
| Rules of the crash, the flight, the places, the board, links, codecs, fingers | `npm test` (Node, no browser) | 4 min |
| The same run, the same result, in every browser, at 30 to 144 pictures a second | `npx tsx scripts/same.ts`, `node tools/same.mjs --browser firefox` | 2 min each |
| Everything a browser can do to a visitor | `node tools/trouble.mjs --browser chrome,firefox,webkit` | 10 min each |
| A whole run with two thumbs, upright and on its side, and a docking with one | `node tools/thumbs.mjs` | 3 min |
| Does anything pile up after twenty runs in one page | `node tools/leaks.mjs` | 5 min on a Mac |
| A line that loses files | `node tools/badline.mjs` | 1 min |
| What it holds on the graphics card, and who asked for it | `node tools/memory.mjs` | 1 min |
| How it runs on a real card, second by second | `node tools/mac-probe.mjs`, one frame taken apart: `node tools/bench.mjs` | 5 min |
| An iPhone | `node tools/phone.mjs` (Apple's simulator, needs a Mac with Xcode) | 10 min |
| An iPhone, for a whole evening: seven crashes in four towns, a clip, and what the page holds in memory after each | `node tools/phone.mjs --query q=low --steps tools/phone-evening.json --limit 1500` | 25 min |
| How it looks | `node tools/studio.mjs`, the pages in `dev/` | 1 min a picture |

The tools for browsers want a finished build (`npx vite build`) and Playwright. Nobody has all these machines at home, so four workflows lend out GitHub's, by hand: `check.yml` (all tests, types, build), `anywhere.yml` (any command on Linux, Windows or a Mac), `mac.yml` (plays the game there), `studio.yml` (photographs).

    gh workflow run check.yml -f commit=<branch>
    gh workflow run anywhere.yml -f os=windows-latest -f build=yes -f run='node tools/trouble.mjs --browser msedge'

**A season.** A score counts because anybody can fly the run again and get the same dollar amount. So nothing in `src/sim` may use a clock, luck, or the browser's own sines (`src/sim/dmath.ts` has ours). `tests/fixtures/runs.json` holds thirty runs through all places, the ring ship, the Moon, water, desert and both kinds of ending, with the state after every second. If `tests/same.test.ts` fails after a change, that change ends the season: either take it back, or raise `GAME.SIM_VERSION`, record the runs anew (`npx tsx scripts/same.ts --write`) and accept that all old links stop working. `tests/places.json` does the same for the layout of the towns (`scripts/fingerprint.ts --write`).

**The leaderboard.** The database takes a run from anybody and gives nothing back; what a run is worth is found out by flying it. A referee does that (`scripts/referee.ts`, `board.yml`) and writes short lists to the branch `data`, which is all most visitors ever read. Whatever is newer, every browser flies itself. The tests use a stand-in for the database (`tests/database.ts`) with the same rules as the real one: fakes, copies, junk, ten thousand rows in a night, two people at once, no answer at all. **No test and no script writes to the real board**, and `src/net/feed.ts` refuses if one tries. Any host other than the real site uses the board `v0`.

**What a browser can do** (`tools/trouble.mjs`, one line per thing checked): the first ten seconds with sound, a clip, one in a browser that has to record it at normal speed, one cancelled half-way, a graphics driver that dies at the first touch or later, another tab in front, windows of every shape, no network, no storage, two tabs, a gamepad pulled out, the back button, paper, reload, a page that is being translated, a clock that is wrong by a year or ticks ten times a second, a phone that throws the page away while the invoice is up, all endings, links that are old, cut off, edited or sixty thousand letters long, no WebGL 2, and a hostile board. The case `honest` flies 54 runs in one page, by hand, as replays and as films, and compares every amount on the screen with what Node makes of the same run. Names and codes come from strangers, so they only ever reach the page as text; a content security policy (`vite.config.ts`) forbids the rest.

**Sound.** `node tools/audio/render.mjs '{"bot":"New York"}' ny.wav` flies a scripted player through the real mixer without a loudspeaker (`"small":true`: the mix for telephones), `python tools/audio/loud.py ny.png ny.wav` measures and draws it, and `tools/audio/listen.mjs` brings back what the finished game plays in a real browser, or with `--clip <code>` what its clip plays. A run is about -17 LUFS, peaks stay under -2 dB, a tenth of a second of near silence comes before the hit, and the loudest 0.4 seconds of the hit are at -7 to -8. One blow wants one low body: a second one under it makes both quieter, because the limiter follows the peaks. `python tools/audio/real.py` fetches the recordings that some sounds are made of, `python tools/audio/bake.py sfx --only=<names>` renders sounds and writes whole packs anew, so bake once, at the end. None of this replaces ears.

**Goals.** `npx tsx scripts/solve.ts` looks for the ways to end the planet and prints one as a link for each. `--skilled 24` lets people try who know the trick but have a keyboard and nerves. `scripts/medals.ts` says what the places are worth to four kinds of player, `scripts/playtest.ts --random 50` what beginners get, `scripts/camera.ts` what a viewer would complain about.

**Before a release:** `check.yml` green, `trouble.mjs` in Chrome, Firefox, Safari and Edge, one flight by hand on a phone. After it: the opening screen of the real site, looked at, never written to.
