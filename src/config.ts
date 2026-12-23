/** Single source of truth for shared constants. World units are metres, +Y up, +X east, +Z south. */
export const GAME = {
  /** Bump whenever ANY sim behaviour, city layout or catalogue value changes: old replays stop matching. */
  SIM_VERSION: 3,
  TITLE: 'R.U.D.',
  SUBTITLE: 'Rapid Unscheduled Disassembly',
  GITHUB_USER: 'faalbane',
  GITHUB_REPO: 'rud',
  COFFEE_URL: 'https://buymeacoffee.com/faalbane',
  GITHUB_URL: 'https://github.com/faalbane',
  /** Leaderboard: a Firebase Realtime Database, rules in database.rules.json. Public by design; empty = scores stay in the browser. */
  DB_URL: 'https://rud-board-55814e-default-rtdb.firebaseio.com',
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
  LENGTH: 7200, SPEED: 900, BURN_SPEED: 1900, HALF_W: 150, HALF_H: 95, ALT_START_KM: 408, ALT_END_KM: 84,
} as const;
export const ENTRY = { DURATION: 1.7, ALT_START_KM: 84, ALT_END_KM: 2.1 } as const;
/** City-space start of the final approach. */
export const APPROACH = { X: 0, Y: 2240, Z: 3200, PITCH: -0.62, SPEED: 330, BURN_SPEED: 1100, MIN_SPEED: 260 } as const;
/** How the ship answers the stick. RATE: degrees per second at full deflection; SNAP: 1/s, how fast the turn rate reaches what the stick asks for and the flight path follows the nose (24 = 90% of both in about 0.15 s). Nothing else turns the ship. */
export const STEER = { RATE: 16, SNAP: 24, SLIDE_X: 138, SLIDE_Y: 108, STACK_RATE: 14 } as const;
/** Speed of sound, m/s. */
export const MACH1 = 343;
/** The other place you can end up. Lunar space: rocket.pos is local, flies towards -Z, ground around y = 0 (see lunarHeight in src/sim/moon.ts). */
export const LUNAR = {
  /** Seconds of the transfer cut ("3 days later") at the start of phase 'lunar'; the ship is on rails until then. */
  TRANSFER: 2.5,
  LENGTH: 7000, SPEED: 700, BURN_SPEED: 1500, HALF_W: 250, CEILING: 300, START_Y: 120, GRAVITY: 1.62,
} as const;
/** Seconds the end of the world stays on screen before the invoice. */
export const DOOM_SHOW = 7;
/** Bits of SimView.failsafes. */
export const FAILSAFE = { warning: 1, power: 2, comms: 4, cooling: 8, paperwork: 16 } as const;
/** What the tank is good for (rocket.fuel: 1 = one normal tank). Coasting is free everywhere. */
export const FUEL = {
  /** Seconds of burn in a full tank: over the city and the Moon, and in orbit. */
  BURN_TIME: 11, ORBIT_BURN_TIME: 9,
  /** Share of the tank per second of full lateral or vertical thrust in orbit. */
  RCS: 0.022,
} as const;
/** The docking mini-game. sx = roll thrusters, sy > 0 = close faster, sy < 0 = slower (like aftertouch: forward / back), burning = regret. */
export const DOCK = {
  /** Starts within this distance of the port, this close to the axis, drifting slower than this, not burning. */
  RANGE: 330, OFF_AXIS: 15, DRIFT: 45,
  /** Metres to go and closing speed once the ship has braked. */
  HOLD: 62, CLOSING: 16,
  CLOSING_MIN: 5, CLOSING_MAX: 10, ROLL_MAX: 0.2,
  ROLL_THRUST: 1.5, CLOSE_THRUST: 16,
} as const;
/** Rocket plus ring ship. MASS in kg, RADIUS = outer radius of the ring, FUEL in normal tanks, TLI_COST = what the way to the Moon takes, BURN_SPEED = top speed on the way down to the city. */
export const STACK = { MASS: 150_000, RADIUS: 41, FUEL: 10, TLI_COST: 5, BURN_SPEED: 1700 } as const;

// ───────────────────────────── Version 3 ─────────────────────────────

/** The ship from version 3 on: small enough for the camera to be close to the street. Same axes as ROCKET. */
export const SHIP = { LENGTH: 24, RADIUS: 1.4 } as const;
/** The globe. Ball space: see SpaceLayout in types.ts. Metres, seconds, degrees. */
export const GLOBE = {
  R: 10_000, /** Real metres per game metre. */ REAL: 637.1, /** Where a run begins (lat, lon, height). */ START: [30, -42, 2_000],
  SPEED: 900, BURN_SPEED: 1_900, ACCEL: 700, /** Seconds of burn in a full tank. */ BURN_TIME: 12,
  /** Highest you can climb. */ CEILING: 30_000, /** Below this height the dive begins. */ ENTRY: 900,
  /** Within this many degrees of a place you come down there, and nowhere in particular elsewhere. */ CAPTURE: 8, /** A place is announced from here on. */ LOCK: 14,
} as const;
/** The most a place may have; modules allocate for this once. */
export const LIMITS = { BLOCKS: 256, STRUCTURES: 300, CELLS: 17_000, VEHICLES: 1_500, PROPS: 1_500, HEIGHT: 340 } as const;
/** An ordinary launch: Start in types.ts. */
export const LAUNCH = { drop: false, place: 2 } as const;
/** The crash. Seconds are the player's, not those of the slowed-down world. */
export const CRASH = {
  /** On the clock at first contact. */ SECONDS: 15, /** At most this much longer while something big is still coming down. */ GRACE: 3,
  /** The slow part right after the hit: how slow, from when to when in seconds of the world. */ SLOW: 1 / 6, SLOW_FROM: 0.05, SLOW_TO: 0.4,
  /** While somebody holds the stick, and for the first BOOM_SECONDS of a crashbreaker. */ STEER_SLOW: 1 / 3, BOOM_SLOW: 1 / 4, BOOM_SECONDS: 0.9,
  /** The wreck answers less and less beyond LEASH metres from the hit and gets no further than FENCE. */ LEASH: 170, FENCE: 285,
  /** Crashbreakers per crash; each one takes twice as many wrecks as the one before. */ BOOMS: 3,
  /** 800 m/s in the new dive do what 1,100 m/s did in version 2. */ ENERGY: 1.89,
  /** When traffic arrives, and how early it is announced. */ WAVES: [2, 6, 10], WAVE_NOTICE: 1.6,
} as const;
