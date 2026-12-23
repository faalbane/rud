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

/** A run is counted in: 3, 2, 1, GO. Seconds per figure, from the opening screen and after a RETRY. Presentation only, a run's own clock begins at GO. */
export const START = { BEAT: 0.6, AGAIN: 0.4 } as const;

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
/**
 * One steering law everywhere (src/sim/helm.ts): the ship goes where the nose points, turns TURN degrees per second at most and pulls SIDE_G m/s2 at most, so letting go of the engine tightens the turn.
 * IN, OUT: 1/s, how fast a turn builds up and how fast it stops. Up and down is the same at PITCH of the rate.
 */
export const STEER = {
  GLOBE: { TURN: 70, SIDE_G: 1_100, IN: 12, OUT: 18 }, DIVE: { TURN: 60, SIDE_G: 420, IN: 12, OUT: 18 },
  /** The same with 150 tonnes of ring ship on the nose. */ GLOBE_STACK: { TURN: 44, SIDE_G: 800, IN: 5, OUT: 6 }, DIVE_STACK: { TURN: 27, SIDE_G: 190, IN: 4, OUT: 5 },
  PITCH: 0.8, /** Degrees of lean in a full turn, looks only. */ BANK: 50,
  /** Help comes in when an axis has not been touched for IDLE seconds, and turns the nose towards what you are pointing at by MAGNET deg/s at most. */ IDLE: 0.3, MAGNET: 8,
  /** Version 2, for the old modules that still ask. */ RATE: 16, SNAP: 24, SLIDE_X: 138, SLIDE_Y: 108, STACK_RATE: 14,
} as const;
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
  /** Begins this close to the port (from any side, it turns it towards you), with the nose this many degrees off at most, no faster than this, not burning. */
  REACH: 450, CONE: 35, SPEED: 1_300,
  /** Version 2, for the old gauges that still ask. */ RANGE: 330, OFF_AXIS: 15, DRIFT: 45,
  /** Metres to go and closing speed once the ship has braked. */
  HOLD: 62, CLOSING: 16,
  CLOSING_MIN: 5, CLOSING_MAX: 10, ROLL_MAX: 0.25,
  ROLL_THRUST: 1.5, CLOSE_THRUST: 16,
} as const;
/** Rocket plus ring ship. MASS in kg, RADIUS = outer radius of the ring, FUEL in normal tanks, TLI_COST = what the way to the Moon takes, BURN_SPEED = top speed on the way down to the city. */
export const STACK = { MASS: 150_000, RADIUS: 41, FUEL: 10, TLI_COST: 5, BURN_SPEED: 1700 } as const;

// ───────────────────────────── Version 3 ─────────────────────────────

/** The ship from version 3 on: small enough for the camera to be close to the street. Same axes as ROCKET. */
export const SHIP = { LENGTH: 24, RADIUS: 1.4 } as const;
/** The globe. Ball space: see SpaceLayout in types.ts. Metres, seconds, degrees. */
export const GLOBE = {
  R: 10_000, /** Real metres per game metre. */ REAL: 637.1, /** Where a run begins (lat, lon, height). */ START: [30, -32, 2_000],
  SPEED: 900, BURN_SPEED: 1_900, ACCEL: 700, /** Seconds of burn in a full tank. */ BURN_TIME: 12,
  /** m/s2 along the path when it points straight up or down: climbing costs speed, diving gains it. */ PULL: 270,
  /** Highest you can climb. */ CEILING: 30_000, /** The edge of the air: below this height the ship belongs to a town (72 km over it, in its metres). */ ENTRY: 900, /** From this height over the town on, in its metres, the ship goes where its nose points and nothing pulls it. */ TOP: 1_400,
  /** Within this many degrees of a place you come down there, and nowhere in particular elsewhere. */ CAPTURE: 8, /** A place is announced from here on, degrees off the nose. */ LOCK: 14,
  /** The nose can be raised and lowered this far. */ NOSE: 85,
  /** Tank empty: downward pull in m/s2, and where the nose goes by itself. */ FALL: 5, FALL_NOSE: -25,
  /** Seconds after which the tank begins to leak (with the ring ship on), and how long it then lasts: a run has to fit into a link. */ PATIENCE: 150, PATIENCE_STACK: 240, LEAK: 30,
  /** A drop-in begins this high over the town, in its metres (two seconds before TOP, on the line somebody from the launch comes down on), with this much in the tank. */ DROP: { HEIGHT: 8_000, FUEL: 0.75 },
} as const;
/** The dive, city metres. */
export const DIVE = {
  /** Coasting downhill and uphill; what burning gets you to, and how hard it pushes. */ SPEED: 330, SLOW: 230, BURN_SPEED: 800, THRUST: 70, STACK_SPEED: 900,
  /** Below this speed the nose sinks. */ STALL: 200, /** With an empty tank it can be held DRY_NOSE degrees up at first, DRY_SINK less every second, until it has to point down. */ DRY_NOSE: 30, DRY_SINK: 4, DRY_LEAST: -45,
  /** Seconds of flight below GLOBE.TOP before the tank begins to leak, and how long it then lasts. */ PATIENCE: 20, LEAK: 5,
  /** From this height on the nose can be raised less and less, a degree for every five metres: the game is down there. */ ROOF: 1_450,
  /** Metres outside the map, for how many seconds, before the nose is pulled back at up to TURN_BACK deg/s. */ OUTSIDE: 700, STRAY: 3, TURN_BACK: 20,
  /** The cushion over a street: pulling up below CUSHION m levels out LEVEL m above it. */ CUSHION: 170, LEVEL: 14,
} as const;
/** The most a place may have; modules allocate for this once. */
export const LIMITS = { BLOCKS: 256, STRUCTURES: 300, CELLS: 17_000, VEHICLES: 1_500, PROPS: 1_500, HEIGHT: 340 } as const;
/** An ordinary launch: Start in types.ts. */
export const LAUNCH = { drop: false, place: 2 } as const;
/** The crash. Seconds are the player's, not those of the slowed-down world. */
export const CRASH = {
  /** On the clock at first contact. */ SECONDS: 15, /** At most this much longer while something big is still coming down. */ GRACE: 3,
  /** The slow part right after the hit: how slow, from when to when in seconds of the world. */ SLOW: 1 / 6, SLOW_FROM: 0.05, SLOW_TO: 0.4,
  /** At the first touch of the stick; whoever holds on for STEER_EASE seconds gets more and more of the world back, up to STEER_EASY. (Slow all the way, less happened to those who steer than to those who do not.) */ STEER_SLOW: 0.4, STEER_EASY: 0.7, STEER_EASE: 2.4,
  /** For the first BOOM_SECONDS of a crashbreaker. */ BOOM_SLOW: 1 / 4, BOOM_SECONDS: 0.9,
  /** The wreck answers less and less beyond LEASH metres from the hit and gets no further than FENCE. */ LEASH: 170, FENCE: 285,
  /** Crashbreakers per crash; each one takes twice as many wrecks as the one before. */ BOOMS: 3,
  /** 800 m/s in the new dive do what 1,100 m/s did in version 2. */ ENERGY: 1.89,
  /** When traffic arrives, and how early it is announced. */ WAVES: [2, 6, 10], WAVE_NOTICE: 1.6,
} as const;
