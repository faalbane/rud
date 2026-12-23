# One fall: from orbit to the street without a seam

*Concept of 23 December 2026, 18:00, written before the work began; kept as it was, so that one can see what was meant. State of the work: [STATUS.md](../STATUS.md), branch `season-4`.*

The wish: no transition when the ship enters the atmosphere, one continuous way down to the ground.

## What one sees in season 3 (filmed, one picture every 0.1 s: `tools/remote/shots/fall.json`)
1. The ground rushes up FIFTY times in 1.2 seconds (585 km -> 1.1 km), then stands nearly still: for two seconds the ship seems to hang over the town (1,110 m -> 740 m).
   As a rate, how fast the height shrinks (d ln h / dt): 0.7 per second on the globe, 3 to 5 in the entry, 0.2 afterwards. That jump IS the transition.
2. White lines from the middle of the picture in all directions, like a jump to hyperspace, exactly while it happens.
3. Between 8 km and 2.6 km the town dissolves into the picture as a cloud of dots, from its middle outwards. It was "too large" until then (city metres against real metres), so the Earth lay over it like a lid.
4. At 'arrive' everything on the screen changes at once: globe, tank, place signs go, town title and "GOLD $6 BILLION" slide in, the numbers move; the camera's lens goes 69 -> 62 -> 58 degrees.
5. The music is cut (low-pass 9000 -> 420 Hz) and comes back; the entry has a loop of its own.
6. Pink plasma, then for two seconds a beige ball of dust round the nose (the vapour cone), which looks dirty.
7. If the town is not built yet, time stands still (game.ts airborne(), brake()).

## What it shall be
**One unbroken fall in one world.** From the moment the nose goes down until the wreck stops the picture is one shot: the coast grows, the town is a spot on the coast, the spot becomes blocks, the blocks become
houses, the houses have windows. The hand is on the stick the whole time and it always does the same thing. The black sky turns blue because the air gets thicker, not because a phase begins. Nobody should be
able to say in which picture the "game changes levels". Nothing covers the picture, nothing is switched on or off, nothing stops.

### The idea that makes it simple: true coordinates
A ship 1,400 m over a town at 409 real metres per city metre is the same picture as a ship 71.7 km over the same town at 8 real metres per city metre. So: **from 'arrive' on `scale` is `def.squeeze`, once and for
all, and the ship is where it really is: 573 km / 8 = 71.7 km above the town, in city metres.** The town stands at its true place and size on the Earth from the first moment. No scale that runs, no lid, no
growing rim, no clouds that have to be hidden, no blend. ARRIVE_SCALE, UNITS, `fade`, `uGrow`, the lid (`over`, `uncover`) can go. What remains to be done is speed, eye, air and the first pixels of the town.

### Speed (src/sim/flight.ts)
With D = distance to the place, V/D is what the eye feels. On the globe at the entry height it is 0.7 per second (900 m/s of the globe = 71.7 km/s of the town at about 100 km). From there:
- up to about 1.5 to 1.9 within half a second (it pulls), then steadily down to about 0.5 at 1,400 m (the air brakes), about 0.5 down to 500 or 600 m, then today's constant 330 m/s. No step anywhere, also not
  in its rate. From the entry height to 1,400 m in 3 to 3.5 s, from there to the ground about 3.5 to 4 s. BURN shortens all of it in proportion (this.speed / DIVE.SPEED). Below 500 m nothing changes: the crash
  physics, the cushion, the lanes, the tallest houses (340 m) are met exactly as today.
- High up the ship falls TOWARDS THE PLACE and flies along its nose as well: P' = V * ((1 - g) * nose + g * towards the place), g = 1 up high, 0 below roughly 1.5 to 2 km, so that what lies under the nose stays
  under the nose when it counts. A hand on the stick turns the ship as before and decides which quarter of the town it will be. Whoever looks away by 30 degrees must still come down in or at the town, never
  40 km beside it. Limits, TURN_BACK, lanes, cushion only apply down there.
- The Earth is a ball: the point under the nose must stay there (today's `entry()` does that with sightDown/farOf; keep the property, x and z stay ways along the ground).
- `r.speed` stays the ship's own speed (330 .. 800; streaks, sound, machs and the crash read it); the drawn position does the rest. `r.vel` must be what the position really does wherever somebody integrates it.
- A drop-in (RETRY) begins in the same fall, lower: with the town plainly in the picture, about 2 to 2.5 s before 1,400 m, on the line somebody from the launch would come down on, same tank. In front of
  it there is now a countdown of 1.2 s with the ship standing in the air (game.ts), so it has to be a fine picture.
- This ends season 3 (SIM_VERSION 4). That is decided; the board is empty.

### Eye (src/render/space3/eye.ts, director/chase.ts)
- The camera hangs 36 m behind the ship; on the globe that is 23 km, over the town 300 m. If that changes at 'arrive', the town jumps against the picture of the Earth. So let `scaleCam` run from 637 to nothing
  while the ship still is on the globe (between about 1,500 and 950 m of the globe): then at 'arrive' eye and scene camera are the same, and town and Earth are one picture by construction.
- near/far of the entry: the town is up to 200 km away: far enough, and near no smaller than the ship needs, or roofs and streets flicker.
- fov, distance, tilt, focus, probe: functions of height, continuous at 'arrive' and at 'approach'. The camera's `hold` on the place can probably go.

### The first pixels of the town
From 70 km the town is 20 pixels wide, a pixel is 50 m: drawing its houses there gives flicker and costs a full town. **Idea: its imprint.** When a town stands, photograph it once from straight above (orthographic,
its own materials, its own light divided out or matched) into the close-up picture of the place (`maps.close[2]`: 41 km of real ground = 5 km of town on 1024 texels), soft at the rim, new mip levels, done. Then the
Earth itself wears the town, from any height, on its coast, without a texture read more. Between about 15 and 8 km (a pixel is smaller than a house) the real thing comes in over it, in the same place, in the same
colours: a cross-fade nobody can see. When the town is late, only this moment comes later; time never stands still for it above 3 km. Prove the alignment to the pixel.
If something simpler gives the same picture, take that.

### Air, light, clouds
Everything by height (eye.km), nothing by phaseTime: uCity (look of space -> look of the town), haze over the town (rudFog/uVeil has to agree with the ground around it at EVERY height), sky, stars, exposure, the light of
the globe turning into the hour of the place, streets' lamps in Tokyo, reflections. The Earth's clouds lie at 14 km, that is 1.7 km over the town, where the town's own clouds are: they should be the same
layer. Falling past a cloud is allowed, being blinded by one is not.

### Senses
HUD, signs, sound, music, streaks, plasma, vapour: all of it by real height, in one table (src/descent.ts). `fallen(sim)` in src/fall.ts (already there, with realHeight) is what everything uses: 0 on the globe above 1,500 m .. 1 in the town at 1,400 m over the ground, smooth and monotonous in height
(natural logarithm of the height), the same in both spaces, no phase in it.

## How to know that it is good
- A strip of the fall, one picture every 0.1 s (`__rud.sheet(40, 0.1, 8, 1/30, 195)` at 390x664 q=low; 480 wide on a desktop at q=high), of all seven places and one nowhere (sea or desert): cover the numbers with a
  finger and nobody can point at the moment of the change.
- A number: per picture (1/60 s) the zoom d ln(D)/dt has no step above 15 percent from one picture to the next, and what is left of the difference between two pictures after the zoom is taken out has no peak
  at 'arrive', at 'approach', or where the town comes in.
- Somebody who steers during the fall gets what they aim at. Every place can be reached as before, from the launch and by drop-in, with and without the ring ship on the nose, also at sea, on the ice, in a field.
- Replays, films and clips of such a run are right as well. Nothing on the way costs more than the town itself does today; no hitch.
