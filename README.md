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
- **The leaderboard flies your run again.** A submission is a name, a claimed score and your inputs, stored in a Firebase database that only accepts new
  entries ([rules](database.rules.json)). Every score is **re-simulated** before it ranks, in your browser within seconds, and again by a
  [GitHub Action](.github/workflows/board.yml) that publishes the checked list to the [`data`](../../tree/data) branch. Lying about your score means lying to physics.
- **Clips are rendered, not recorded.** The exporter replays your crash frame by frame and encodes an MP4 in the browser.
- **Rendering** is three.js / WebGL2. Models are scripted in Blender (`tools/models`), fire and smoke come from a small fluid solver (`tools/fxbake`), and
  the soundtrack is synthesised (`tools/audio`). No stock assets.

## Privacy

No account, no analytics, no cookies. Your settings, name and best score stay in your browser. Showing the leaderboard reads it from GitHub and Firebase,
which see your IP address as any website does. Nothing about you or your run is sent unless you press submit. Submitting publishes the name you typed, your
replay and a random number that stands for your browser, where anyone can see them. To have an entry hidden, open an issue.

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

Fonts: Barlow and IBM Plex Mono (OFL). The AAC encoder is our own; its Huffman tables are the standard's, taken in numeric form from FFmpeg. The edge-following upscaler follows
[AMD FidelityFX Super Resolution 1.0](https://github.com/GPUOpen-Effects/FidelityFX-FSR) (Copyright (c) 2021 Advanced Micro Devices, Inc., MIT licence).

Code is MIT. Not affiliated with any space company, city, or insurer. No residents were harmed; all 8 million were at a mandatory company picnic.
