# R.U.D. — Rapid Unscheduled Disassembly

**Pitch:** Burnout 3's Crash Mode, but the car is an orbital rocket. Fall from orbit, dodge/hit satellites, punch through
the clouds, aim at a city at dusk, and cause the most expensive accident in history. The camera then tours the wreckage with
floating price tags, and you are handed an itemised **invoice**. Browser game, no login, made to be clipped and posted on X.

Tone: deadpan corporate/insurance satire. Never cruel, **never any people**: the city is evacuated ("The city has been evacuated.
The parking has not."). No visible humans, no casualties, no real brands/companies/people, no flags, nothing resembling a real
attack or a real skyline. It is slapstick property damage.

## Loop (15 to 25 s to impact, instant retry)
1. **ORBIT** at 900 m/s, 1,900 while burning: weave through satellites. Clip one and it breaks up, comes down over the city and does damage of its own.
   Every burn and every sideways push costs fuel you could have spent below. A very large ring ship is parked up here. It has a docking port.
2. **ENTRY** (under 2 s): plasma, shake, whiteout, then through the cloud deck. The change of scenery hides in the whiteout.
3. **APPROACH**: dive on the city from the south over the harbour. Coasting is Mach 1; a full burn goes past Mach 3. Speed is damage, but it is harder to aim.
4. **CRASH**: flight ends at the first thing you touch. *Impact Time* slow motion, then **aftertouch** (WASD shoves the burning wreck) and up to three
   **crashbreakers** paid for with the fuel you kept. Damage compounds: cars ram cars, towers fall on towers, tanks spill and burn, and some districts are
   much more flammable than their paperwork says. After a few seconds the score is final.
5. **TOUR**: the camera flies the wreckage past floating price tags while the total counts up.
6. **INVOICE**: itemised statement of damages (your own ship is on it), rank title, clip, post to X, leaderboard, retry.

**Two leaderboards.** Dollars, and *Total Loss*: a handful of routes end the planet, and those are ranked by how fast it happened. The game says that they exist and
nothing more. Please keep it that way in the interface, in share texts and here.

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
loops, instancing everywhere, no synchronous shader compile hitches mid-run (warm up at load). First visit ≤ 20 MB in all, first paint < 2 s on broadband.
Initial JS+assets needed for the menu should load first; the rest behind a progress bar.

## Working on it
- Dev pages in `dev/` show one module at a time and set `window.__ready = true` when loaded. `node tools/shot.mjs /dev/<page>.html shots/<name>.png --eval "..."`
  takes a headless screenshot; it works without a GPU, slowly. In the full game, `window.__rud` can fly by itself, step frame by frame and draw contact sheets.
- Contracts between modules: `src/types.ts`, `src/contracts.ts`, `src/render/module.ts`, `src/render/passes.ts`, `src/render/env.ts`.
- Assets are made by scripts in `tools/` (Python with Blender's `bpy`, numpy, numba, scipy, pillow; ffmpeg). Only own work or CC0/MIT/OFL material goes in.
