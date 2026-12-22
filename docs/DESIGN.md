# R.U.D. — Rapid Unscheduled Disassembly

**Pitch:** Burnout 3's Crash Mode, but the car is an orbital rocket. Fall from orbit, dodge/hit satellites, punch through
the clouds, aim at a city at dusk, and cause the most expensive accident in history. The camera then tours the wreckage with
floating price tags, and you are handed an itemised **invoice**. Browser game, no login, made to be clipped and posted on X.

Tone: deadpan corporate/insurance satire. Never cruel, **never any people**: the city is evacuated ("The city has been evacuated.
The parking has not."). No visible humans, no casualties, no real brands/companies/people, no flags, nothing resembling a real
attack or a real skyline. It is slapstick property damage.

## Loop (≈22 s to impact, instant retry)
1. **ORBIT** (~8 s) corridor run at 900 m/s: weave (WASD) through satellites (hitting one = money) and multiplier rings.
2. **ENTRY** (~3.4 s): plasma, shake, whiteout → punch through the cloud deck. Hard cut in scenery is hidden by the whiteout.
3. **APPROACH** (~8 s): dive on the city from the south over the harbour. SPACE burns fuel to go faster (290→520 m/s). Pickups,
   blimp, drones. Pick a target.
4. **CRASH**: *Impact Time* slow-mo. **Aftertouch**: WASD still shoves the burning wreck. Damage fills the **Crashbreaker** meter; SPACE
   detonates remaining fuel, launching the wreck into the air so you can steer it into a second target. Up to 3. *Fuel is speed now or boom later.*
5. **TOUR**: camera flies the wreckage; Burnout-style labels on leader lines (“Big Rig $268,000”), total counts up.
6. **INVOICE**: itemised statement of damages, rank title, share clip / post to X / leaderboard / retry (R or tap).

Rank titles by total: <$1M "Perfect Safety Record" · <$50M "Minor Anomaly" · <$250M "Hard Landing" · <$750M "Engine-Rich Combustion" ·
<$2B "Lithobraking Specialist" · <$5B "Rapid Unscheduled Disassembly" · <$12B "Urban Renewal" · <$25B "Uninsurable" · ≥$25B "Act of God (Pending Litigation)".

## Art direction
- **Dusk.** Low sun ahead-left, deep blue zenith, orange horizon, cool shadows. Lit windows, headlights, wet asphalt. Explosions are the brightest thing
  in frame. Target look: a modern console game captured in photo mode. Physically plausible scale, dense detail, no flat untextured boxes, no cartoon look, no default-three.js look.
- Shared sky/fog/sun live in `src/render/env.ts`. Import it before making materials. Linear HDR everywhere; **do not tone-map in modules** (post does it).
  Reference radiances: sunlit white wall ≈ 1.5–3, sky horizon ≈ 1, lit windows 1.5–5, headlights 8+, fire core 15–60, engine flame core 20–40.
- **UI**: two voices. (a) *Telemetry*: thin white Barlow Light numerals, small units, hairlines – calm mission-control. (b) *Damage*: Barlow Condensed
  Black Italic, gold→orange vertical gradient with dark outline, slammed onto the screen – pure Burnout. Invoice: IBM Plex Mono on off-white paper.
  Text must be legible on a phone. No emoji in UI. No rounded-glassmorphism-card look.

## Architecture
- `src/sim/**` pure deterministic TypeScript: no DOM, no three.js, no Date/Math.random, and **no Math.sin/cos/tan/exp/pow/atan2/hypot/log** (use `dmath.ts`). Runs identically in browser, worker and Node.
- `src/render/**` consumes `SimView` + `SimEvent[]` (see `src/types.ts`, `src/render/module.ts`). Never mutates the sim.
- `src/ui`, `src/audio`, `src/clip`, `src/net` likewise. `src/game.ts` wires it all.
- City data: `src/sim/city.ts` (`buildCity()`, `cellCenter()`, `laneX()`, `inTunnel()`); prices/labels/dimensions: `src/sim/catalog.ts`; constants: `src/config.ts`.
- Coordinates: metres, +Y up, +X east, +Z south. Vehicles' and rocket's nose = local −Z. yaw rotates about +Y. Approach travels towards −Z (north).
- Land: y=0 for z < 456 (SHORE_Z), |x|<900. Harbour south of that at y=−3. City grid x∈[−480,480], z∈[−384,384], pitch 96 m, roads 20 m wide centred on grid lines.
- Phase spaces: during `orbit`/`entry` rocket.pos is in orbit space (x, y, −s); from `approach` on it is in city space.

## Performance budget (hard)
60 fps on a 2020 laptop iGPU at `medium`, 30+ fps on a 3-year-old phone at `low`. ≤ 250 draw calls, ≤ 1.5M triangles (low: 400k), zero per-frame allocation in hot
loops, instancing everywhere, no synchronous shader compile hitches mid-run (warm up at load). Total download ≤ 12 MB, first paint < 2 s on broadband.
Initial JS+assets needed for the menu should load first; the rest behind a progress bar.

## Working rules
- The container has 4 CPU cores and **no GPU**. WebGL runs on SwiftShader. Use `node tools/shot.mjs /dev/<page>.html shots/<module>/<name>.png --eval "..."` and then **look at the image** (Read tool). Default 960×540.
  Dev pages live in `dev/`, set `window.__ready = true` when loaded. Headless screenshot runs are queued (2 at a time); keep each under ~60 s.
- Only edit files you own. If the contract (`types.ts`, `config.ts`, `city.ts`, `catalog.ts`, `env.ts`, `module.ts`) blocks you, make the smallest additive change and say so in your report.
- `npx tsc --noEmit` must be clean for your files. No TODOs, no stubs, no placeholder art in the final state. Comments only where the code can't say it.
- Scratch output goes to `shots/` (git-ignored). Do not run git commands; the lead commits. Python with Blender (`bpy` 5.3), numpy, numba, scipy, pillow: `/tmp/claude-0/s/756485946467/scratchpad/venv/bin/python`. ffmpeg is installed.
- Licences: only your own work or CC0/MIT/OFL. No downloaded models or textures of unclear origin.
