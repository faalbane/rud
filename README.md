# R.U.D. — Rapid Unscheduled Disassembly

**Crash a rocket. Get the invoice.** → **[faalbane.github.io/rud](https://faalbane.github.io/rud/)**

You are in orbit. The city below has been evacuated; its insurance has not. Fall through a field of satellites, punch through the
clouds, pick a target, and cause the most expensive accident in history. Then get billed for it.

A love letter to *Burnout 3*'s Crash Mode, in a browser tab. No install, no login, works on phones.

| | Keyboard | Touch |
|---|---|---|
| Steer (and shove the wreck after impact) | `W` `A` `S` `D` / arrows | drag, left half |
| Burn: faster now, less boom later | `Space` | right button |
| Crashbreaker, once you've done enough damage | `Space` | right button |
| Retry | `R` | tap |

**Fuel is speed now or boom later.** Everything else you can learn by crashing.

## How it works

- **The simulation is deterministic.** Physics ([Rapier](https://rapier.rs), cross-platform deterministic build), building collapse, traffic and
  scoring run in plain TypeScript with its own trig functions, so the same inputs give the same crash on every machine.
  A replay is just your inputs, small enough to live in a link: anyone who opens it watches *your* crash, re-simulated live.
- **The leaderboard has no server.** A submission is a signed [Nostr](https://nostr.com) event containing the replay, sent to a handful of public relays.
  A [GitHub Action](.github/workflows/board.yml) collects them, **re-simulates each one**, throws out any whose score doesn't match, and commits
  the result to the [`data`](../../tree/data) branch. Lying about your score means lying to physics.
- **Clips are rendered, not recorded.** The exporter replays your crash frame by frame and encodes an MP4 in the browser.
- **Rendering** is three.js / WebGL2. Models are scripted in Blender (`tools/models`), fire and smoke come from a small fluid solver (`tools/fxbake`), and
  the soundtrack is synthesised (`tools/audio`). No stock assets.

## Privacy

Nothing is sent anywhere unless you press submit. Submitting publishes the name you typed and your replay to public relays, where it is visible to
anyone and can't reliably be deleted. No analytics, no cookies.

## Development

```bash
npm ci
npm run dev        # http://127.0.0.1:5173
npm test
npm run build
```

Changing anything that affects the simulation (physics, city layout, prices)? Bump `SIM_VERSION` in `src/config.ts`: it starts a new leaderboard season, because old
replays no longer produce the same crash. To hide a player, run or name from the board, add it to `moderation.json`.

`docs/DESIGN.md` has the design and architecture.

## Credits

Made by [Frank Albanese](https://github.com/faalbane). If it made you laugh, you can [buy me a coffee](https://buymeacoffee.com/faalbane).

Code is MIT. Not affiliated with any space company, city, or insurer. No residents were harmed; all 8 million were at a mandatory company picnic.
