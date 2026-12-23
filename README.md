# R.U.D. — Rapid Unscheduled Disassembly

**Crash a rocket. Get the invoice.** → **[faalbane.github.io/rud](https://faalbane.github.io/rud/)**

You are in orbit. The city below has been evacuated; its insurance has not. Knock a few satellites down ahead of you, punch through the
clouds at Mach 3, pick a target, and cause the most expensive accident in history. Then get billed for it.

A love letter to *Burnout 3*'s Crash Mode, in a browser tab. No install, no login, works on phones.

| | Keyboard | Touch |
|---|---|---|
| Steer (and shove the wreck after impact) | `W` `A` `S` `D` / arrows | drag, left half |
| Burn: faster now, less boom later | `Space` | right button |
| Crashbreaker, once you've done enough damage | `Space` | right button |
| Retry | `R` | tap |

**Fuel is speed now or boom later.** Everything else you can learn by crashing.

There are two leaderboards. One counts dollars. The other is called *Total Loss*, is ranked by the clock, and has a handful of ways onto it. We are not
going to tell you what they are.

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

No account, no analytics, no cookies. Your settings, name and best score stay in your browser. Showing the leaderboard reads it from GitHub and from the
public relays, which see your IP address as any website does. Nothing about you or your run is sent unless you press submit. Submitting publishes the name
you typed and your replay to public relays, where anyone can see it and it can't reliably be deleted.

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

Fonts: Barlow and IBM Plex Mono (OFL). The AAC encoder is our own; its Huffman tables are the standard's, taken in numeric form from FFmpeg.

Code is MIT. Not affiliated with any space company, city, or insurer. No residents were harmed; all 8 million were at a mandatory company picnic.
