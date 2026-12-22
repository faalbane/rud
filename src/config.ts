/** Single source of truth for shared constants. World units are metres, +Y up, +X east, +Z south. */
export const GAME = {
  /** Bump whenever ANY sim behaviour, city layout or catalogue value changes: old replays stop matching. */
  SIM_VERSION: 1,
  TITLE: 'R.U.D.',
  SUBTITLE: 'Rapid Unscheduled Disassembly',
  GITHUB_USER: 'faalbane',
  GITHUB_REPO: 'rud',
  COFFEE_URL: 'https://buymeacoffee.com/faalbane',
  GITHUB_URL: 'https://github.com/faalbane',
} as const;

export const SIM_DT = 1 / 60;
/** Steering/burn input is sampled every N sim steps (keeps replays tiny). */
export const INPUT_EVERY = 3;
export const GRAVITY = 14;
export const WATER_Y = -3;

export const CITY = {
  SEED: 90210,
  PITCH: 96,        // block + road
  ROAD: 20,         // road width kerb to kerb
  COLS: 10,         // blocks along X
  ROWS: 8,          // blocks along Z
  X0: -480,         // centre of westmost road
  Z0: -384,         // centre of northmost road
  FREEWAY_Z: 420,   // centreline of the elevated freeway (runs E-W)
  FREEWAY_Y: 10,    // deck top
  FREEWAY_W: 26,
  SHORE_Z: 456,     // land ends, harbour begins
  LAND_HALF_X: 900, // physical ground extents
  LAND_NORTH: -1100,
} as const;

/** Rocket: slender booster. Local axes: nose points to -Z, +Y is up, engines at +Z. Origin = centre of mass. */
export const ROCKET = { LENGTH: 46, RADIUS: 2.3, DRY_MASS: 26000, FUEL_MASS: 60000 } as const;

export const ORBIT = {
  /** Orbit stage is a corridor. rocket.pos = (x, y, -s): it flies towards -Z in "orbit space". */
  LENGTH: 7200, SPEED: 900, HALF_W: 150, HALF_H: 95, ALT_START_KM: 408, ALT_END_KM: 84,
} as const;
export const ENTRY = { DURATION: 3.4, ALT_START_KM: 84, ALT_END_KM: 2.1 } as const;
/** City-space start of the final approach. */
export const APPROACH = { X: 0, Y: 1900, Z: 2700, PITCH: -0.6, SPEED: 290, BURN_SPEED: 520, MIN_SPEED: 240 } as const;
