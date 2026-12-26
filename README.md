# R.U.D.: Rapid Unscheduled Disassembly

**Crash a rocket. Get the invoice.** → **[faalbane.github.io/rud](https://faalbane.github.io/rud/)**

[![How to land a rocket: nose up, on a city bus, in front of a fireball. $4,338,774,954.](public/assets/og.jpg)](https://faalbane.github.io/rud/)

You are in orbit around the real Earth, and nobody is stopping you. Fly wherever you like: New York, Paris, a particle accelerator near Geneva, a dry lake in Nevada
where nothing happens. Dive, pick a street, and cause the most expensive accident in history. Then steer the burning wreck into the rest of it, and get billed for all of it.
Every place has been evacuated. Its insurance has not.

A love letter to *Burnout 3*'s Crash Mode, in a browser tab. No install, no login, no waiting, works on phones.

| | Keyboard | Touch |
|---|---|---|
| Fly where the nose points; after impact, shove the wreck | `W` `A` `S` `D` / arrows | drag, left half |
| Burn | `Space` | right button |
| Crashbreaker, once you have wrecked enough | `Space` | right button |
| Retry, from the moment you hit something | `R` | tap |

**Fuel is the only limit.** Coasting is free. When the tank runs dry, gravity has the controls and you have the steering. There is a very large ship up there with ten more tanks;
people say it could reach the Moon. Everything else you can learn by crashing.

There are two leaderboards. One counts dollars. The other is called *Total Loss*, is ranked by the clock, and has a handful of ways onto it. We are not
going to tell you what they are.

## How it works

- **The simulation is deterministic.** Physics ([Rapier](https://rapier.rs), cross-platform deterministic build), building collapse, traffic and
  scoring run in plain TypeScript with its own trig functions, so the same inputs give the same crash on every machine.
  A replay is just your inputs, small enough to live in a link: anyone who opens it watches *your* crash, re-simulated live.
- **The leaderboard flies your run again.** A submission is a name, a claimed score and your inputs, stored in a Firebase database that only accepts new
  entries ([rules](database.rules.json)). Every score is **re-simulated** before it ranks, in your browser within seconds, and again by a
  [GitHub Action](.github/workflows/board.yml) that publishes the checked list to the [`data`](../../tree/data) branch. Lying about your score means lying to physics.
- **Clips are rendered, not recorded.** The exporter flies your crash again, frame by frame, with better cameras, and encodes an MP4 in the browser: 20 seconds, wide or tall, with sound.
- **The Earth is the Earth.** Satellite pictures, relief, night lights and coastlines are real (see credits); places stand where they stand, with their own light. What is built on
  them is invented: generic architecture with invented names, assembled by code from the real street plan's proportions.
- **Rendering** is three.js / WebGL2 with a small shading library of its own instead of a pile of patched standard materials, which is why it starts in a moment: the browser builds
  about a dozen short shader programs before you can launch, and the rest while you fly. Models are scripted in Blender (`tools/models`, `tools/build`, `tools/cars`), fire and smoke come from
  a small fluid solver (`tools/fxbake`), and the soundtrack is baked by a script (`tools/audio`): music, engines and signals are
  synthesised, the crash is layered from synthesis and public domain recordings.

## Privacy

No account, no analytics, no cookies. Your settings, name and best score stay in your browser. Showing the leaderboard reads it from GitHub and Firebase,
which see your IP address as any website does. Nothing about you or your run is sent unless you press *File it*. Filing publishes the name you typed, your
replay and a random number that stands for your browser, where anyone can see them. To have an entry hidden, open an issue.

## Development

```bash
npm ci
npm run dev        # http://127.0.0.1:5173
npm test
npm run build
```

Changing anything that affects the simulation (physics, an existing place, prices)? Bump `SIM_VERSION` in `src/config.ts`: it starts a new leaderboard season, because old
replays no longer produce the same crash. To hide a player, run or name from the board, add it to `moderation.json`.

Picking this up? [`AGENTS.md`](AGENTS.md) is the way in, for people and for agents: how to run, test and ship it, what must not happen, and where the work stands today ([`docs/STATUS.md`](docs/STATUS.md)).
`docs/DESIGN.md` has the design and architecture, `docs/TESTING.md` what is checked where, and how.

## Credits

Made by [Frank Albanese](https://github.com/faalbane). If it made you laugh, you can [buy me a coffee](https://buymeacoffee.com/faalbane).

Earth imagery: NASA Earth Observatory (Blue Marble Next Generation, Black Marble 2016). Close-ups: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021)
processed by ESA WorldCover consortium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), colours adjusted. Relief: USGS GMTED2010, NOAA ETOPO1. Clouds: NASA Earth Observatory.
Made with Natural Earth. None of them endorses this, understandably.

Fonts: Barlow and IBM Plex Mono (OFL). The AAC encoder is our own; its Huffman tables are the standard's, taken in numeric form from FFmpeg. The edge-following upscaler follows
[AMD FidelityFX Super Resolution 1.0](https://github.com/GPUOpen-Effects/FidelityFX-FSR) (Copyright (c) 2021 Advanced Micro Devices, Inc., MIT licence). Pictures are read by the decoder of
[libwebp](https://chromium.googlesource.com/webm/libwebp) 1.5.0, compiled to WebAssembly (Copyright (c) 2010, Google Inc., [BSD licence](src/boot/webp/LICENSE.txt); recipe in `tools/webp`).

Sound: music, signals, radio and everything electronic are our own. Engines, wind, fire, water, the crash and the paperwork are built from recordings as well, all of them CC0 (public domain) from OpenGameArt: by
rubberduck, qubodup, Cassie of Orbit Games, StarNinjas, EZduzziteh, themightyglider, Thimras, AntumDeluge, Black Lodge Games, GGBotNet, IgnasD, Rango Mango, bart, Cleyton Kauffman, Joth, Kutejnikov, laleksic,
Longor, Musheran, PWL, Spring Spring, theMinesAreShakin, TinyWorlds, TyberiusGames, Vinrax, YCbCr and yd. Every file with author and checksum: [`tools/audio/recordings.tsv`](tools/audio/recordings.tsv).

Code is MIT. Not affiliated with any space company, city, or insurer. No residents were harmed. Every last one of them was at a mandatory company picnic.

---

## Agent Onboarding & Contributor Reference

> **Agent Quick Start:** Read this `README.md` before editing code. Also review `AGENTS.md` and `CLAUDE.md` for existing project-specific agent instructions.

### Overview & Live Status
- **Repository:** `faalbane/rud` (Public, default branch `main`)
- **Primary Stack:** Node.js / JavaScript / TypeScript, Shell scripts
- **Live URLs / Domains:** Use only endpoints explicitly documented in this repository or its workflows (none fabricated).

### Repository Map
| Path | Role |
|---|---|
| `AGENTS.md` | Universal agent execution instructions |
| `CLAUDE.md` | Claude Code repository instructions |
| `LICENSE` | Repository directory or file |
| `README.md` | Primary repository overview and agent onboarding |
| `database.rules.json` | Configuration or data manifest |
| `dev` | Repository directory or file |
| `docs` | Project documentation and design notes |
| `index.html` | Repository directory or file |
| `moderation.json` | Configuration or data manifest |
| `package-lock.json` | Configuration or data manifest |
| `package.json` | Node.js manifest, dependencies, and scripts |
| `public` | Static web assets served to clients |
| `scripts` | Utility, build, or operational scripts |
| `src` | Primary application source code |
| `tests` | Automated test suite |
| `tools` | Developer and lab tooling |
| `tsconfig.json` | Configuration or data manifest |
| `vite.config.ts` | Repository directory or file |

### Local Setup & Verification
```bash
npm ci
npm run dev  # vite --host 127.0.0.1 --port 5173
npm run build  # tsc --noEmit && vite build
npm run typecheck  # tsc --noEmit
npm run test  # node --test --import tsx tests/*.test.ts
```

### Environment & Secrets (Names Only)
Never commit, print, echo, or paste real secret values.

**GitHub Actions Secret Names:**
- None currently configured in GitHub Actions secrets (`gh secret list` returned none).

**Detected Environment Variable Names:**
- None detected in top-level manifests or `.env.example`.

### CI/CD, Deployment & Rollback
- `anywhere.yml` (Anywhere): triggers on workflow_dispatch.
- `board.yml` (Leaderboard): triggers on workflow_dispatch, schedule, workflow_run.
- `check.yml` (Check): triggers on workflow_dispatch.
- `deploy.yml` (Deploy): triggers on push, workflow_dispatch.
- `lab.yml` (Shader lab): triggers on workflow_dispatch.
- `mac.yml` (Mac probe): triggers on workflow_dispatch.
- `studio.yml` (Photo studio): triggers on workflow_dispatch.
- **Rollback:** Never force-push `main`. Roll back by reverting the offending commit on `main` (`git revert --no-edit <sha> && git push origin main`).

### Persistent State Guardrails & Contributor Rules
- Never commit `.env` files, API keys, credentials, or production user data.
- Keep persistent state outside deploy/build output directories when deploying to hosts or VMs.
- Run local verification checks before pushing, and update this `README.md` whenever architecture, commands, workflows, or env/secret names change.
- Keep documentation and user-facing text free of em dashes and en dashes.
