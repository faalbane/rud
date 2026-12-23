# R.U.D.: Rapid Unscheduled Disassembly

**Pitch:** Burnout 3's Crash Mode, but the car is an orbital rocket and the junction is the real Earth. Fly free around the globe, dive on a real place, cause the
most expensive accident in history, steer the burning wreck into more of it, and get an itemised **invoice**. Browser game, no login, made to be clipped and posted.

Tone: deadpan corporate/insurance satire. Never cruel, **never any people**: the city is evacuated ("The city has been evacuated. The parking has not."). No visible
humans, no casualties, no real brands, companies or people, no flags. Places are real (name, coastline, light), what stands in them is generic look-alike architecture
with invented names. No memorials, no aircraft into towers, no places of recent mass death or war. It is slapstick property damage.

## One run
1. **Home** is already the first scene of the flight: the ship over a sunlit Atlantic. LAUNCH lifts the title away; there is no loading between the two.
   The run is counted in while the camera swings into its seat: 3, 2, 1, GO, under two seconds (START in src/config.ts), a little over one after a RETRY. Time stands still until then, so nothing is hit
   before somebody is in control; what the hands hold at GO counts from the first step on. Only the ship, the Earth and the figure are in the picture; what can be flown to turns up with the 1.
2. **Free flight.** No rails, no corridor, nobody is forced down. A D turn, W S raise and lower the nose, space burns; the ship goes where the nose points. **Fuel is the
   only limit**: coasting is free and keeps its height, burning is not. Real places carry a beam of light and introduce themselves when the nose points at them. There are
   satellites to ram, fuel, multipliers, a very large ring ship with a docking port and ten tanks, and the Moon. When the tank runs dry the ship falls, slowly at first,
   and still steers all the way down.
3. **Entry**, 1.2 s: planet to city in one zoom, steering all the time. No white screen, no cut. Within 8 degrees of a place you come down there, elsewhere in the sea, on
   a plain, in a desert or on ice, which is worth almost nothing and says so.
4. **Dive** from about 1,400 m. The target stands in the middle and grows until the hit. Speed is damage. Pull out and you can race down an avenue.
5. **Crash**, 15 s on the clock: impact time in slow motion, then **aftertouch** at full strength for as long as it lasts. Holding the stick slows the world to a third.
   Every vehicle and building wrecked counts towards the **crashbreaker**. Eight pickups that never move, most of them only within reach of the wreck; three waves of
   traffic that brake too late. Two thirds of what hits something should come from things hitting things.
6. **Tour** past the damage with floating price tags while the total counts up, then the **invoice** with the goal that was missed by how much. Retry works from the first
   contact on, is in the picture within 0.2 s, at the top of the same dive, and counts 3, 2, 1 in 1.2 s.

7. **What leaves the house**: a link that holds the whole run (`#r=`), a picture (the crash, the number, the bill), a clip (20 s: HOW TO LAND A ROCKET, the crash, the
   number and BEAT THIS). X takes no picture from a link, so the picture goes onto the clipboard or through the share sheet, and the post panel shows beforehand what will be said.
   Most visitors arrive inside another app's browser, where no window opens and nothing can be downloaded (`boxed()` in `src/ui/share.ts`). Whoever follows a link sees the
   crash first, and LAUNCH then leads to the same place.

**Two leaderboards.** Dollars (overall and per place), and *Total Loss*: a handful of routes end the planet, and those are ranked by how fast it happened. The game says
that they exist and nothing more. Please keep it that way in the interface, in share texts and here.

Rank titles by total: <$1M "Perfect Safety Record" · <$50M "Minor Anomaly" · <$250M "Hard Landing" · <$750M "Engine-Rich Combustion" ·
<$2B "Lithobraking Specialist" · <$5B "Rapid Unscheduled Disassembly" · <$12B "Urban Renewal" · <$25B "Uninsurable" · ≥$25B "Act of God (Pending Litigation)".

## Art direction
- **Daylight, and close.** Every place has its own hour (`src/render/light/presets.ts`). Readable in a tenth of a second: what is a car, what is a street, where is the
  target. Average brightness 35 to 50 %, no more than a quarter of the picture dark. Sharp: nothing is blurred except by the lens in replays.
- The ship is 24 m long and 1.4 m in radius. Chase camera 30 to 38 m behind it, crash camera 10 to 35 m from the wreck, 1.5 to 12 m above the street.
- Real materials at one centimetre per pixel, contact shadows under everything, one warm sun against blue sky light, bounce from sunlit walls. Physically plausible albedo;
  light is never faked with emission.
- **UI**: two voices. (a) *Telemetry*: thin white Barlow Light numerals, small units, hairlines. (b) *Damage*: Barlow Condensed Black Italic, gold to orange, slammed onto
  the screen. Invoice: IBM Plex Mono on off-white paper. Legible on a phone in the sun. No emoji, no glass cards, nothing over the middle third during the dive.

## Architecture
- `src/sim/**` pure deterministic TypeScript: no DOM, no three.js, no Date/Math.random, and **no Math.sin/cos/tan/exp/pow/atan2/hypot/log** (use `dmath.ts`). Runs
  identically in browser, worker and Node. A replay is the inputs; everybody re-simulates.
- **The globe** (`orbit.ts`, `globe.ts`): a ball of 10,000 game metres. On it `rocket.pos` is in the *level frame* (+Y away from the Earth, y = height, x and z add up); the
  state is a unit vector up, one ahead, a height and a pitch. `arrive` changes units, not place: the same dive goes on in city space, bearing and angles unchanged. `SimView.scale`
  (real metres per game metre) falls from 637 to about 8 while the picture zooms in.
- **Places** (`src/sim/places/`): a `PlaceDef` (coordinates, turn, block map, kits) becomes a `PlaceLayout`, pure and cached. Coast, hills and cover are cut from real data and
  frozen in the repository. A released place never changes (hash in `tests/places.json`); new ones may be added without a new season.
- `src/render/**` consumes `SimView` + `SimEvent[]` and never writes back. `stage.ts` owns the modules: city modules are made **once**, for the biggest place there is
  (`LIMITS`), and `load(layout)` only writes numbers, in slices of 2 ms, while you fly there.
- **One light** (`src/render/light/`): sun, sky, haze, shadow, the sky's share in the streets and reflections are shared uniforms; `rudMaterial()` + `rudShade()` make a complete
  surface. `setLight(preset)` changes the hour for everything at once.
- `src/ui`, `src/audio`, `src/clip`, `src/net` likewise consume the view. `src/game.ts` is the state machine. Interfaces: `src/types.ts`, `src/contracts.ts`, `src/render/module.ts`.
- Coordinates: metres, +Y up, +X east, −Z north of the local map (turned by `PlaceDef.turn`). Noses point to local −Z, yaw rotates about +Y.

## Performance
- **Programs are dear, pixels are cheap.** Measured on Apple chips: building a surface shader takes 0.3 s in the driver's threads, its first draw stops the picture for 50 to
  100 ms, once per target format and blend mode; a full-screen pass of the finished surface costs a millisecond. Hence few, short programs (about 40 in all, 11 for the first
  scene), and no patched `MeshStandardMaterial`. `tools/lab` measures it.
- Goals on a plain MacBook: something beautiful in 0.5 s, menu in 1 s, LAUNCH in 2 s, retry in 0.2 s, no frame above 50 ms in flight, 60 fps at 1.75 to 3.4 million pixels.
  At most 1.5 million triangles, 200 draw calls, 450 MB on the card, 1.5 MB transferred before LAUNCH. **No loading screens, disguised or not.**
- `tools/mac-probe.mjs` plays the build on real Macs in GitHub Actions (`mac.yml`).

## Working on it
- `dev/place.html` shows a place with all modules at any hour from any camera; other pages in `dev/` show one thing at a time. `node tools/shot.mjs /dev/<page>.html
  shots/<name>.png --eval "..."` takes a headless screenshot, slowly, without a graphics card.
- Assets are made by scripts in `tools/` (Python with Blender's `bpy`, numpy, numba, scipy, pillow; ffmpeg). Own work or CC0/MIT/OFL material only, with one exception: pictures
  and heights of the Earth, which are NASA, NOAA, USGS (free with credit), Natural Earth (public domain) and ESA WorldCover / Copernicus Sentinel-2 (CC BY 4.0, credit
  required, see README).
