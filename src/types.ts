/**
 * THE CONTRACT. Every module codes against this file. The simulation is pure and deterministic; everything
 * visual/audible is a consumer of SimView + SimEvent and must never write back into the sim.
 */
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

// ───────────────────────────── City layout (static level data) ─────────────────────────────

export type StructStyle =
  | 'glass' | 'concrete' | 'brick' | 'deco' | 'brutalist' | 'retail' | 'warehouse' | 'parking'
  | 'stadium' | 'deck' | 'tank' | 'container' | 'billboard' | 'canopy' | 'house' | 'crane' | 'ship' | 'greenhouse'
  /** cooling = hyperboloid tower, a 3x3 ring of cells per level with a hollow middle. dome = reactor containment. silo = one very solid cylinder. */
  | 'cooling' | 'dome' | 'silo';

/**
 * navy: grey patrol ship (style 'ship', bow towards local -X, no flags, no guns to speak of). hangar, watchtower: the desert base.
 * lattice: riveted iron tower on four splayed legs, the mask gives the taper (style 'crane'). spire: needle on top of a tower. pylon: stone or steel bridge tower with an arch. cable: main cable and hangers
 * of a suspension bridge, one cell = one hanger bay. statue: large green robed figure on a plinth, generic. collider: experiment hall over a shaft, corrugated, painted with a large detector cross-section.
 * mansard: six-storey limestone block with zinc roof, dormers and iron balconies. brownstone: row house with stoop, cornice and fire escape. walkup: tenement with fire escapes and a water tank.
 * jet: parked aircraft, 3 x 1 x 3 cells, nose along local -X, plain white or grey, no markings. saucer: parked disc, about 18 m across. bunker: earth-covered concrete arch with a steel door. sphere: spherical pressure
 * tank on legs (style 'tank'). monument: big stone arch with one opening, the mask says where.
 * neon: narrow Tokyo building, every floor another sign (invented words). tiled: low house with a tiled roof. mission: white stucco, red tiles, arches. hall: iron and glass market hall. terminal: long low airport or cruise terminal.
 */
export type StructLook = 'navy' | 'hangar' | 'watchtower' | 'lattice' | 'spire' | 'pylon' | 'cable' | 'statue' | 'collider' | 'mansard' | 'brownstone' | 'walkup' | 'neon' | 'tiled' | 'mission' | 'hall' | 'terminal'
  | 'jet' | 'saucer' | 'bunker' | 'sphere' | 'monument';

/** What things are made of. Decides how they break and what they do to whatever they land on. */
export type Material = 'steel' | 'glass' | 'concrete' | 'brick' | 'wood' | 'fuel' | 'asphalt' | 'dough';

export type ExplosionKind =
  | 'impact' | 'crashbreaker' | 'tank' | 'gas' | 'vehicle' | 'transformer' | 'fireworks' | 'satellite' | 'propane'
  /** tnt: the factory. reactor: the biggest bang in town. fuel: a pool catching fire (comes with 'ignite', does no damage of its own). lunar: anything on the Moon. core: the alien power core. */
  | 'tnt' | 'reactor' | 'fuel' | 'lunar' | 'core'
  /** A piece of satellite arriving. */
  | 'orbital'
  /** A small white craft over the harbour, up close. */
  | 'mint';

/** A destructible structure = a grid of box cells. Cells are what break. */
export interface StructureDef {
  id: number;
  style: StructStyle;
  mat: Material;
  /** Billing name shown in labels & on the invoice. */
  name: string;
  /** Optional joke line for the invoice. */
  note?: string;
  x: number; y: number; z: number;     // centre of the footprint, y = base height
  yaw: number;
  nx: number; ny: number; nz: number;  // cells
  sx: number; sy: number; sz: number;  // cell size (m)
  /** 1 = cell exists. Index = ix + nx*(iz + nz*iy). Undefined = solid grid. */
  mask?: Uint8Array;
  /** Dollars per cell. */
  cellValue: number;
  /** Energy needed to break a cell (arbitrary "toughness" units, 1 = normal office cell). */
  hp: number;
  /** Detonates when any cell breaks. */
  /** lights: fuses, gas mains, ring tunnels: when this one goes off, structure `id` goes off `after` seconds later, however far away it is (nothing happens if that one is gone already). */
  explosive?: { kind: ExplosionKind; power: number; radius: number; delay: number; lights?: readonly { readonly id: number; readonly after: number }[] };
  tint: Vec3;           // linear-ish 0..1 base colour of the facade
  seed: number;         // integer
  hero: boolean;        // named landmark: gets a label in the world and priority in the tally tour
  /** What it looks like beyond its style. */
  look?: StructLook;
  cell0: number;        // index of this structure's first cell in the global cell arrays
  cells: number;        // nx*ny*nz
}

export type VehicleType =
  | 'sedan' | 'hatch' | 'suv' | 'taxi' | 'sports' | 'pickup' | 'van' | 'police' | 'limo' | 'bus' | 'schoolbus'
  | 'boxtruck' | 'semi' | 'tanker' | 'mixer' | 'garbage' | 'foodtruck' | 'icecream' | 'rv' | 'forklift';

export interface VehicleSpec {
  type: VehicleType; label: string;
  l: number; w: number; h: number;     // full extents: length along local Z (nose = -Z), width X, height Y
  mass: number;                        // tonnes
  value: number;                       // dollars when totalled
  weight: number;                      // spawn weight in ordinary traffic
  explosive?: { power: number; radius: number };
}

export interface VehicleDef {
  id: number; type: VehicleType;
  /** 0 = parked, 1 = drives a lane at constant speed and wraps, 2 = crawling freeway jam. */
  mode: 0 | 1 | 2;
  x: number; y: number; z: number; yaw: number;   // pose at t=0 (y = wheel contact height)
  /** Lane motion for mode 1/2: pos(t) = start + dir*speed*t, wrapped into [lo,hi] along the axis. */
  axis: 0 | 2; dir: 1 | -1; speed: number; lo: number; hi: number;
  color: number;                        // 0xRRGGBB paint
  onDeck: boolean;                      // on the elevated freeway
}

export type PropType =
  | 'lamp' | 'tree' | 'palm' | 'signal' | 'hydrant' | 'hotdog' | 'mailbox' | 'bench' | 'meter' | 'trash' | 'tubeman'
  | 'umbrella' | 'portapotty' | 'billboardpost' | 'planter' | 'scooter';

export interface PropDef { id: number; type: PropType; x: number; y: number; z: number; yaw: number; scale: number; value: number; label: string; }

/** x4 replaces an x2. heartbreaker: halves the damage so far and cancels the multiplier. crashbreaker: goes off at once, whatever the count says. (x3, x5, half: up in space.) */
export type PickupType = 'x2' | 'x3' | 'x5' | 'half' | 'fuel' | 'cash' | 'x4' | 'heartbreaker' | 'crashbreaker';
export interface PickupDef { id: number; stage: 'orbit' | 'approach' | 'crash'; type: PickupType; x: number; y: number; z: number; r: number; label: string; value: number; }

export type SatelliteType = 'comsat' | 'spy' | 'telescope' | 'cubesat' | 'station' | 'dish' | 'roadster' | 'toolbag'
  /** A slowly turning ring of modules around a hub, axis along the flight path, docking port facing the player. See SatelliteDef.ring. */
  | 'ringship';
/** Orbit-space obstacles; hitting them pays out. Also used for the approach stage airborne targets (blimp, balloon, drone). */
export interface SatelliteDef { id: number; type: SatelliteType; x: number; y: number; z: number; r: number; spin: Vec3; value: number; label: string; note?: string; /** Under way: x/y/z is where it is at time 0. Use satelliteAt(def, sim.time, out) from src/sim/orbital.ts. */ vel?: Vec3; /** Only for 'ringship'. */ ring?: RingDef; }
/**
 * Ring in the plane z = const through (x, y, z): major radius R, tube radius tube, `modules` modules, `spokes` spokes (half width 1.5 m) at angles k * 2PI / spokes + spin[2] * time
 * in the XY plane, hub radius hub. The docking port is on the axis, port metres in front of the centre (towards +Z, where the player comes from).
 * Docked, the ring sits on the nose of the rocket: centre at rocket.pos + quat * (0, 0, -(ROCKET.LENGTH / 2 + port)), axis along the rocket.
 */
export interface RingDef { R: number; tube: number; hub: number; port: number; modules: number; spokes: number; }
export type AirborneType = 'blimp' | 'weatherballoon' | 'drone' | 'banner';
export interface AirborneDef { id: number; type: AirborneType; x: number; y: number; z: number; r: number; yaw: number; value: number; label: string; note?: string; }

/** ufo: flat disc, about 18 m across. mint: smooth white capsule, about 13 m long, no wings, no windows. */
export type VisitorType = 'ufo' | 'mint';
/** Extremely fast flying object. Position: visitorAt(def, sim.time, out) from src/sim/visitors.ts (pure function of time, city space). r = hit radius. */
export interface VisitorDef { id: number; type: VisitorType; r: number; value: number; label: string; note?: string; /** Closed loop of points; leg = seconds per hop, dash = share of the hop spent moving, phase = offset in hops. */ path: Vec3[]; leg: number; dash: number; phase: number; }
/** The secret desert base: on a dry lake (flat, y = 0, radius r) inside the dry hills. Hangars and tower are ordinary structures with a `look`; runway and fence are scenery. yaw as everywhere: long side along local Z. */
export interface BaseDef { x: number; z: number; r: number; label: string; note: string; runway: { x: number; z: number; yaw: number; length: number; width: number }; fence: { x: number; z: number; w: number; d: number }; }
/** Stands in the wooded hills at (x, y, z), facing yaw, until somebody lands within r. Then ('biped' event) it walks off towards yaw = event.yaw. Never gets hurt. */
export interface BipedDef { x: number; y: number; z: number; yaw: number; r: number; value: number; label: string; note: string; }

/** Named areas for the radar, target markers and captions. */
export interface Zone { id: string; name: string; hint: string; x: number; z: number; r: number; heat: number; icon: 'tower' | 'fuel' | 'car' | 'star' | 'boom' | 'port' | 'stadium' | 'donut' | 'tnt' | 'atom' | 'grain'; }

/** Ring-shaped hill you have to hop over. The ground height is lunarHeight() in src/sim/moon.ts. */
export interface CraterDef { x: number; z: number; r: number; depth: number; rim: number; }
/** Solid obstacle: an upright cone (boulder, h ~ r) or spire (h >> r). Touching it ends the flight. */
export interface RockDef { id: number; type: 'boulder' | 'spire'; x: number; z: number; r: number; h: number; }
export type LunarTargetType =
  | 'rover' | 'golfballs' | 'deeds' | 'lander' | 'reflector' | 'monolith' | 'condos' | 'garage' | 'dish' | 'tower' | 'mall' | 'saucers' | 'pylon' | 'mothership' | 'core';
/** Upright cylinder: radius r, height h, standing y above the ground there (lunarHeight). Only the core has its y measured from 0. */
export interface LunarTargetDef {
  id: number; type: LunarTargetType; x: number; y: number; z: number; r: number; h: number; yaw: number;
  value: number; label: string; note?: string; hero: boolean;
  /** Share of the momentum needed to knock the Moon out of orbit that a direct hit delivers, at walking pace and at full speed. */
  nudge: [number, number];
}
export interface LunarLayout {
  length: number;
  /** Sunlit for z > terminatorZ, dark side beyond. */
  terminatorZ: number;
  craters: CraterDef[]; rocks: RockDef[]; targets: LunarTargetDef[];
  /** Index of the power core in targets. */
  core: number;
}

/** Version 2's one city, a place with everything in it. On its way out: new code takes a PlaceLayout, and SpaceLayout for what is up there. */
export interface CityLayout extends PlaceLayout {
  satellites: SatelliteDef[]; base: BaseDef; biped: BipedDef; lunar: LunarLayout;
  donut: { x: number; y: number; z: number; yaw: number; R: number; r: number; value: number; label: string };
}
export type BlockKind = 'city' | 'park' | 'stadium' | 'refinery' | 'port' | 'lot' | 'suburb' | 'plaza' | 'substation';

// ───────────────────────────── Version 3: a real globe with places on it ─────────────────────────────

export type PlaceId = 'losangeles' | 'newyork' | 'sandiego' | 'nevada' | 'cern' | 'paris' | 'tokyo' | 'sea' | 'plain' | 'desert' | 'ice';
export type KitId = 'refinery' | 'tnt' | 'fireworks' | 'reactor' | 'grain' | 'substation' | 'datacentre' | 'stadium' | 'port' | 'navy' | 'airbase' | 'dealership' | 'gas' | 'collider' | 'lattice' | 'spire' | 'suspension' | 'market' | 'statue';
export type Turn = 0 | 1 | 2 | 3;
/** Time of day; the presets are in src/render/light/presets.ts. */
export type LightName = 'gold' | 'crisp' | 'bay' | 'desert' | 'winter' | 'sunset' | 'blue' | 'dusk';

/** What a person writes to make a place. */
export interface PlaceDef {
  id: PlaceId;
  /** Goes into replay codes and the board. 1..239 places, 240.. nowhere in particular (sea, plain, desert, ice). Never changed, never reused. */
  n: number;
  name: string; /** One dry line for the card. */ hint: string;
  /** Degrees. Centre of the local map: local (0, 0). */
  lat: number; lon: number;
  /** Degrees clockwise from north to local -Z, so that the real main streets run along the axes (Manhattan: 29). */
  turn: number;
  /** Real metres per game metre in the picture and the coast: 7 to 9. Buildings are never squeezed. */
  squeeze: number;
  seed: number; light: LightName;
  /** Rows from local north (-Z) to south, one character per block of 96 m. At most 16 x 16. '~' water, ',' shore, '#' reserved for a kit, the rest: legend. */
  blocks: readonly string[];
  legend: Readonly<Record<string, BlockRecipe>>;
  kits: readonly KitUse[];
  /** What the grid does not give: bridges, elevated roads, runways. */
  roads: readonly RoadUse[];
  /** Price level, 1 = version 2. */
  prices: number;
  traffic: { density: number; left: boolean; mix: Partial<Record<VehicleType, number>> };
  /** Dollars for bronze, silver, gold. Written by scripts/medals.ts, never by hand. */
  medals: readonly [number, number, number];
}
export interface BlockRecipe { kind: BlockKind; /** Style, its share and what it looks like. */ mix: readonly (readonly [StructStyle, number, StructLook?])[]; /** Storeys, low to high. */ floors: readonly [number, number]; /** Share of the block that is built on. */ cover: number; tints: readonly Vec3[]; }
export interface KitUse { kit: KitId; col: number; row: number; turn?: Turn; name?: string; note?: string; /** Factor on the kit's own prices. */ worth?: number; }
export interface RoadUse { kind: 'bridge' | 'elevated' | 'runway'; axis: 0 | 2; line: number; lo: number; hi: number; y: number; width: number; lanes: number; name?: string; }
/** What a structure is to the rest of the world: decides the consequences of losing it. */
export type Role = 'power' | 'comms' | 'cooling' | 'paperwork' | 'silo';

/**
 * Where a run begins. drop = false: the launch over the Atlantic (GLOBE.START), nose towards `place`; where you go from there is up to you. drop = true: in the middle of the fall onto `place`
 * (retry, or a place you have been to before), GLOBE.DROP.HEIGHT over its roofs, on the line from the launch; phase 'entry' from the start.
 */
export interface Start { readonly drop: boolean; readonly place: number; }

/** What grows or stands on the land, index into LandField.cover. */
export const COVER = ['sea', 'town', 'trees', 'grass', 'field', 'bare', 'ice'] as const;
/** Coast and hills around a place, cut from real data, frozen in the repo. n x n samples, `cell` metres apart, sample (i, j) at x = (i - (n - 1) / 2) * cell, z likewise with j; index i + n * j. Read it with src/sim/places/land.ts. */
export interface LandField { readonly n: number; readonly cell: number; /** Metres to the shore / 2, land positive, -127..127. */ readonly shore: Int8Array; /** Height of the ground / 2 m, 0 under the block map. */ readonly height: Uint8Array; /** Index into COVER. */ readonly cover: Uint8Array; }
/** The street grid: vertical road i runs along x = x0 + i * pitch (i = 0..cols), horizontal road j along z = z0 + j * pitch (j = 0..rows); block (col, row) lies between them. */
export interface GridDef { x0: number; z0: number; cols: number; rows: number; pitch: number; road: number; }
export interface Box { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; }

/** Everything there is to break in one place. Pure function of its PlaceDef. */
export interface PlaceLayout {
  def: PlaceDef; land: LandField; grid: GridDef; /** Everything that can break is in here. */ bounds: Box; roads: readonly RoadUse[];
  /** Everything at full price: the "INSURED FOR" on the pin. */ worth: number;
  /** Structure ids per role. */ roles: Partial<Record<Role, number[]>>;
  seed: number; structures: StructureDef[]; totalCells: number; vehicles: VehicleDef[]; props: PropDef[]; /** Stage 'approach' or 'crash'. */ pickups: PickupDef[]; airborne: AirborneDef[]; visitors: VisitorDef[]; zones: Zone[];
  tunnels: { axis: 0 | 2; line: number; lo: number; hi: number }[];
  /** Block usage, index col + grid.cols * row. */ blocks: BlockKind[];
  donut?: { x: number; y: number; z: number; yaw: number; R: number; r: number; value: number; label: string }; base?: BaseDef; biped?: BipedDef;
}
/** What flies around the world. Positions are in ball space at time 0: centre of the Earth = 0, radius GLOBE.R, x = cos lat sin lon, y = sin lat, z = cos lat cos lon. `orbit` = axis and rate (rad/s) of a circle around the Earth; without it the thing stands still. */
export interface SpaceLayout { satellites: (SatelliteDef & { orbit?: { axis: Vec3; rate: number } })[]; pickups: PickupDef[]; /** Unit vector: where the Moon is. */ moon: Vec3; lunar: LunarLayout; }

/** SimView.globe: where the ship is on the globe. rocket.pos, vel and quat are in the LEVEL FRAME meanwhile: +Y away from the Earth, y = height above the ground, x and z simply add up. The centre of the Earth is at (rocket.pos[0], -GLOBE.R, rocket.pos[2]) in it, so local = centre + inverse(frame) * ball. */
export interface GlobeView {
  /** The ship in ball space, height included. */ readonly at: Vec3; readonly atPrev: Vec3;
  /** Turns level-frame vectors into ball space. */ readonly frame: Quat; readonly framePrev: Quat;
  /** Unit vectors in ball space: away from the Earth, and where the nose points along the ground. */ readonly up: Vec3; readonly ahead: Vec3;
  readonly height: number; /** Degrees. */ readonly lat: number; readonly lon: number;
  /** Degrees of flight left: engine first, then the fall. The ring on the little globe. */ readonly range: number;
  /** The tank is dry and the ship is coming down, wherever that is. Steering still works. */ readonly falling: boolean;
  /** The place we are heading for. angle: degrees to go; bearing: radians, right positive; eta: seconds at this speed. */
  /** The Endurable in ball space: it turns its docking port (local +Z) towards whoever comes near, so where it points is state, not a function of time. null = gone or docked. (Filled by the flight package.) */
  readonly ring?: null | { readonly at: Vec3; readonly quat: Quat };
  readonly lock: null | { readonly place: number; readonly angle: number; readonly bearing: number; readonly eta: number; readonly reach: boolean };
}

// ───────────────────────────── Simulation ─────────────────────────────

/** orbit: on the globe. entry: from the edge of the air (72 km of the town's metres) to GLOBE.TOP, the town pulls the ship. approach: from there on it goes where the nose points. docking: the mini-game at the ring ship, in orbit space, back to 'orbit' afterwards. lunar: the secret branch out of orbit (flight to and over the Moon). doom: the planet is breaking up (DOOM_SHOW seconds). */
export type Phase = 'orbit' | 'entry' | 'approach' | 'crash' | 'settled' | 'lunar' | 'doom' | 'docking';
/** Which space rocket.pos and every event position is in. */
export type World = 'orbit' | 'city' | 'moon';
export type DoomCause = 'silo' | 'donut' | 'moon';
export type FailsafeId = 'warning' | 'power' | 'comms' | 'cooling' | 'paperwork';

/** steer: -7..7 integers. sx>0 = right, sy>0 = nose up. burn = held. boom = edge-triggered crashbreaker. */
export interface InputFrame { sx: number; sy: number; burn: boolean; boom: boolean; }

export interface RocketState {
  pos: Vec3; prev: Vec3;
  vel: Vec3;
  quat: Quat; prevQuat: Quat;
  yaw: number; pitch: number; roll: number;
  speed: number;                // m/s
  mach: number;                 // speed / Mach 1 where there is air (approach and crash in the city), else 0
  fuel: number;                 // 0..SimView.fuelMax, in normal tanks
  burning: boolean;
  heat: number;                 // 0..1 re-entry plasma
  altKm: number;                // for the telemetry readout (orbit altitude, then real altitude)
  /** true once it has hit something solid; from then on pos/quat follow the steerable wreck. */
  wrecked: boolean;
  /** Steerable wreck still moving? */
  live: boolean;
}

/** One blow a vehicle has taken, in its own axes (nose = -Z, origin = centre of the undamaged body): where, which way the metal was pushed (unit vector), and how deep, metres. */
export interface Dent { x: number; y: number; z: number; nx: number; ny: number; nz: number; depth: number; }

/** Dynamic rigid bodies (vehicles, chunky debris, rocket sections, the donut). */
/** ring: the ring ship on the loose, one body: ref = satellite id, hx = hy = outer radius, hz = tube radius, axle along local Z. */
export type BodyKind = 'vehicle' | 'chunk' | 'rocket' | 'donut' | 'container' | 'ring';
export interface BodyState {
  id: number;                  // unique, never reused
  kind: BodyKind;
  ref: number;                 // vehicle id | structure id (chunk) | section index (rocket)
  cell: number;                // global cell index for chunks, else -1
  hx: number; hy: number; hz: number; // half extents
  pos: Vec3; prev: Vec3; quat: Quat; prevQuat: Quat;
  vel: Vec3;
  asleep: boolean;
  burning: boolean;            // on fire -> FX
  mat: Material;
  /** Vehicles: 0 = showroom, 0.5 = written off, up to ~1.3 = cube. Keeps growing with every further hit. */
  crumple: number;
  /** Vehicles: height left after something flattened it, 1 = full, 0.35 = pancake. hy already includes it. */
  squash: number;
  /** Vehicles: the deepest blows so far, at most four; a deeper one replaces the shallowest. Same array object for the life of the body, so compare lengths and depths, not identity. */
  dents?: readonly Dent[];
  /** Vehicles: bit 0..3 = wheel gone (front left, front right, rear left, rear right), 4 = bonnet, 5 = boot, 6 = front bumper, 7 = rear bumper, 8 = left door, 9 = right door. */
  lost?: number;
  /** Articulated trucks: how far the tractor is turned against the trailer, radians, + = nose to the left seen from above; it turns 5.2 m behind the front bumper. Position and turn are the trailer's. */
  bend?: number;
  hidden: boolean;             // sank / removed
}

/** A detached upper part of a building falling as one rigid piece. */
export interface ClusterState {
  id: number; struct: number;
  /** Global cell indices that still belong to it (shrinks as it crushes). */
  cells: number[];
  /** Rigid transform applied to the ORIGINAL world-space cell positions: p' = pos + q * (p - origin). */
  origin: Vec3;
  pos: Vec3; prev: Vec3; quat: Quat; prevQuat: Quat;
  vel: Vec3;
  done: boolean;
}

export interface LedgerItem {
  key: string;                 // 's12' structure, 'm13' lunar target (kind 'structure', pos in lunar space), 'v88' vehicle, 'p3' prop, 'o1' satellite (pos in orbit space), 'r1' its wreckage landing (kind 'satellite', pos in the city), 'a1' airborne, 'u1' visitor (kind 'airborne'), 'b:quake' bonus, 'b:biped' bonus, 'b:pileup' bonus, 'b:ship' the player's own rocket (every crash)
  kind: 'structure' | 'vehicle' | 'prop' | 'satellite' | 'airborne' | 'bonus' | 'donut';
  label: string; note?: string;
  value: number;               // dollars before multiplier
  pos: Vec3;                   // where to hang the label
  step: number;                // when first hit
  hero: boolean;
}

/** Burning piece of a knocked-out satellite (sat = satellite id) on its way down to the city. City space; vel is steady until it lands, then it stays where it hit. */
export interface OrbitalPiece { id: number; sat: number; pos: Vec3; prev: Vec3; vel: Vec3; r: number; landed: boolean; }

/** Fuel on the ground. */
export interface FuelPool { id: number; x: number; y: number; z: number; r: number; state: 'wet' | 'burning' | 'out'; /** Step of the last state change. */ since: number; }

export type CellFate = 'dust' | 'chunk' | 'crush';

export type SimEvent =
  | { t: 'phase'; phase: Phase }
  | { t: 'pickup'; id: number; type: PickupType; pos: Vec3; label: string; /** Id in space.pickups instead of layout.pickups. */ space?: boolean }
  | { t: 'satellite'; id: number; pos: Vec3; vel: Vec3; value: number; label: string }
  /** Comes with 'satellite': this many pieces will reach the city (0 if the sky is full). */
  | { t: 'deorbit'; sat: number; pieces: number; pos: Vec3 }
  /** Piece `id` of satellite `sat` struck something (city space). An 'explosion' of kind 'orbital' comes with it unless it fell in the water; a piece that hit a tower carries on down to the street and only then is `landed`. energy in joules. */
  | { t: 'orbitalHit'; id: number; sat: number; pos: Vec3; energy: number }
  /** Visitor `id` was hit in flight; the rocket flies on. 'ufo': the multiplier goes up and a 'quake' follows. 'mint': an 'explosion' of kind 'mint' follows. */
  | { t: 'visitor'; id: number; type: VisitorType; pos: Vec3; vel: Vec3; value: number; label: string; multiplier: number }
  /** The ground shakes all over town for `seconds`, starting now and spreading from pos: loose facades and fragile things come down (as 'cell', 'cluster', 'prop' events). strength 0..1. */
  | { t: 'quake'; pos: Vec3; strength: number; seconds: number }
  /** Landed next to the large biped at pos. It leaves, annoyed, in direction yaw. */
  | { t: 'biped'; pos: Vec3; yaw: number }
  | { t: 'airborne'; id: number; pos: Vec3; vel: Vec3; value: number; label: string }
  /** First contact with anything solid. */
  | { t: 'impact'; pos: Vec3; vel: Vec3; energy: number; surface: 'building' | 'ground' | 'water' | 'vehicle' }
  /** Rocket/wreck smashing or bouncing afterwards. */
  | { t: 'slam'; pos: Vec3; vel: Vec3; strength: number }
  /** A building cell broke. dir*speed = ejecta velocity. */
  | { t: 'cell'; s: number; c: number; pos: Vec3; vel: Vec3; energy: number; fate: CellFate }
  | { t: 'cluster'; id: number; s: number; cells: number; pos: Vec3 }
  | { t: 'clusterHit'; id: number; pos: Vec3; vel: Vec3; crushed: number }
  | { t: 'clusterEnd'; id: number; pos: Vec3 }
  | { t: 'explosion'; kind: ExplosionKind; pos: Vec3; radius: number; power: number }
  | { t: 'vehicle'; id: number; body: number; pos: Vec3; vel: Vec3; impulse: number; first: boolean; crumple: number }
  | { t: 'prop'; id: number; pos: Vec3; vel: Vec3 }
  /** Rigid-body contact worth sparks/sound. */
  | { t: 'contact'; pos: Vec3; strength: number; mat: 'metal' | 'concrete' | 'glass'; /** Material of the body that felt it, and of what it hit. */ a: Material; b: Material; /** Vehicle into vehicle. */ ram: boolean }
  /** Falling glass took out the windows of a vehicle (id = vehicle, whether or not it is a body). */
  | { t: 'shards'; id: number; pos: Vec3 }
  | { t: 'spill'; id: number; pos: Vec3; radius: number }
  /** Pool `id` caught fire. */
  | { t: 'ignite'; id: number; pos: Vec3; radius: number; seconds: number }
  /** Crossed Mach n, going up. */
  | { t: 'mach'; n: number; pos: Vec3 }
  /** Shock wave of something supersonic at low altitude passing over the city. */
  | { t: 'sonic'; pos: Vec3; radius: number; mach: number }
  /** The reactor goes in `in` seconds. */
  | { t: 'meltdown'; in: number; pos: Vec3 }
  | { t: 'silo'; state: 'dented' | 'launch'; pos: Vec3; failsafes: number }
  | { t: 'failsafe'; id: FailsafeId; label: string; down: number }
  /** Docking mini-game: begins | port touched and latched | port rammed (a 'satellite' event for the ring ship follows). */
  | { t: 'dock'; state: 'start' | 'contact' | 'failed'; pos: Vec3 }
  /** Left Earth orbit for the Moon, ring ship and all. */
  | { t: 'tli' }
  /** Pushed for the Moon long enough, but with nothing to get there with. At most once per run. */
  | { t: 'tliDenied' }
  /** A lunar target was destroyed. */
  | { t: 'lunarHit'; id: number; pos: Vec3; value: number; label: string }
  /** moonMeter rose to value. */
  | { t: 'moonNudge'; value: number; add: number }
  | { t: 'doom'; cause: DoomCause; pos: Vec3 }
  | { t: 'splash'; pos: Vec3; strength: number }
  | { t: 'firework'; pos: Vec3; vel: Vec3; hue: number; fuse: number }
  | { t: 'damage'; key: string; label: string; add: number; value: number; pos: Vec3; first: boolean }
  | { t: 'boomReady' }
  | { t: 'boom'; pos: Vec3; power: number; left: number }
  | { t: 'settled'; total: number }
  /** On the globe: this place is now the one we are heading for (0 = none). */
  | { t: 'lock'; place: number }
  /** The ship is at the edge of the air: from now on positions are in the space of the town `place`, which is a true piece of the world (globe.ts). A direction v of the level frame is turn * v there (its up is not quite the town's: the Earth is round),
   *  headings grow by yaw; lengths next to the ship stay what they were, the ship was at `from` and is at `to`. Nothing that anybody can see happens in this moment. */
  | { t: 'arrive'; place: number; from: Vec3; to: Vec3; yaw: number; turn: Quat }
  /** The tank ran dry on the globe. */
  | { t: 'dry' }
  | { t: 'medal'; tier: 1 | 2 | 3 }
  /** More traffic is on its way into the crash: n vehicles, led by `lead` (a vehicle id, already a body), from pos, there in `eta` seconds. */
  | { t: 'wave'; lead: number; n: number; pos: Vec3; eta: number; label: string };

/** For the docking reticle. Metres, m/s, rad/s; rates are clockwise-positive as seen by the player, like sx. */
export interface DockView {
  distance: number;
  closing: number; /** Contact above this is a collision. */ closingMax: number;
  rollRate: number; targetRate: number; /** targetRate - rollRate. */ rollError: number; /** Contact with a bigger |rollError| is a collision. */ rollMax: number;
  offAxis: number;
  state: 'approach' | 'docked' | 'failed';
}

export interface SimView {
  readonly layout: CityLayout;
  readonly space: SpaceLayout;
  /** Number of the place we are at; 0 on the globe. */ readonly place: number;
  /** null from 'entry' on. */ readonly globe: GlobeView | null;
  /** Degrees: the point of the Earth that is (0, 0) of the city space, and how its axes are turned (PlaceDef.turn). For a real place the same as in layout.def, for "nowhere in particular" wherever the ship came down. */
  readonly origin?: { readonly lat: number; readonly lon: number; readonly turn: number };
  /** During the crash: the yaw of the aftertouch, after the wreck has been turned along its street. "Stick up" pushes towards (-sin aim, -cos aim). The camera stands behind it, otherwise up is not away. */ readonly aim?: number;
  /** Real metres per game metre: 637.1 on the globe, def.squeeze in a town. */ readonly scale: number;
  readonly start: Start;
  /** Seconds on the crash clock (15 at first contact, then 0), -1 before and after. Counts in seconds of the player, not of the slowed-down world. */ readonly crashLeft: number;
  /** Vehicles and buildings still to be wrecked before the next crashbreaker is ready; 0 = ready (boomReady), -1 = there will not be another. */ readonly boomIn: number;
  /** How many it took for this one, for a strip that fills up. */ readonly boomOf: number;
  /** Best medal of layout.def.medals reached so far. */ readonly medal: 0 | 1 | 2 | 3;
  readonly step: number;       // steps since start
  readonly time: number;       // step * SIM_DT
  readonly phase: Phase;
  readonly phaseTime: number;
  /** Steps since first impact, -1 before. */
  readonly sinceImpact: number;
  /** Presentation speed the game loop should run the sim at (1 = realtime, 0.2 = impact time). Deterministic. */
  readonly timeScale: number;
  readonly rocket: RocketState;
  readonly multiplier: number; // 1..8 or 0.5 steps
  readonly damage: number;     // sum of ledger, before multiplier
  readonly total: number;      // Math.round(damage*multiplier): THE SCORE. Once doom is set: doomScore(doom.step), see src/sim/score.ts
  readonly ledger: ReadonlyMap<string, LedgerItem>;
  readonly boomMeter: number;  // 0..1
  readonly boomReady: boolean;
  readonly boomsUsed: number;
  /** 1 = cell intact in place. 0 = gone or in a cluster. */
  readonly cellAlive: Uint8Array;
  /** 0 = not in a cluster, else cluster id. */
  readonly cellCluster: Uint16Array;
  readonly clusters: readonly ClusterState[];
  readonly bodies: readonly BodyState[];
  /** Per vehicle: 0 = still following its lane/parked, 1 = is a rigid body (see bodies). */
  readonly vehicleAwake: Uint8Array;
  readonly vehicleWrecked: Uint8Array;
  readonly propGone: Uint8Array;
  /** Per layout.pickups. */ readonly pickupTaken: Uint8Array;
  /** Per space.pickups. */ readonly spaceTaken: Uint8Array;
  readonly satelliteHit: Uint8Array;
  readonly airborneHit: Uint8Array;
  readonly visitorHit: Uint8Array;
  /** 1 when the quake starts, falling to 0 as it ends. For shaking cameras, lamps and water. */
  readonly quake: number;
  /** Step at which the biped had enough, -1 = still standing there. */
  readonly bipedAt: number;
  readonly stats: RunStats;
  readonly world: World;
  /** The planet is lost. step = when it became inevitable; that is what the run is ranked by. */
  readonly doom: null | { readonly cause: DoomCause; readonly step: number };
  /** Bitmask of FAILSAFE values (config.ts) knocked out so far. */
  readonly failsafes: number;
  /** Seconds until the reactor goes, -1 if it is not going to. */
  readonly meltdownIn: number;
  /** Seconds from the silo opening ('silo' event, state 'launch') to phase 'doom'; -1 otherwise. The crash goes on meanwhile. */
  readonly launchIn: number;
  /** Only during phase 'docking'. */
  readonly dock: null | DockView;
  /** The ring ship is attached to the nose (stays true for the rest of the run; after the impact it is a body of kind 'ring'). */
  readonly docked: boolean;
  /** What rocket.fuel can hold: 1, or STACK.FUEL (10) from docking until the impact, when the ring ship leaves with its share. */
  readonly fuelMax: number;
  /** 0..1: how long you have been pushing for the Moon; 1 = phase 'lunar'. Stays 0 unless docked. */
  readonly tli: number;
  /** 0..1: how much of the momentum needed to knock the Moon out of orbit has been delivered. */
  readonly moonMeter: number;
  /** Per lunar target: 1 = destroyed. */
  readonly lunarHit: Uint8Array;
  /** Satellite wreckage over the city: filled when 'approach' begins, lands after the rocket has. Never shrinks. */
  readonly orbital: readonly OrbitalPiece[];
  /** Fuel spills, oldest first. */
  readonly pools: readonly FuelPool[];
  /** Per vehicle: 1 = windows gone. Also set for vehicles that never became a body. */
  readonly vehicleGlass: Uint8Array;
}

export interface RunStats {
  topSpeed: number; impactSpeed: number; impactPlace: string;
  vehicles: number; structures: number; collapsed: number; props: number; booms: number; satellites: number;
  biggestChain: number; airtime: number; donutMetres: number;
  /** Vehicle-into-vehicle collisions, and vehicles that were totalled more than once. */
  rams: number; totalledTwice: number;
}

export interface Sim extends SimView {
  /** Advance exactly one SIM_DT. Input is only consulted when step % INPUT_EVERY === 0 (boom is latched). */
  tick(input: InputFrame): void;
  /** Events since the last drain. */
  drain(): SimEvent[];
  free(): void;
}

// ───────────────────────────── Replays & leaderboard ─────────────────────────────

export interface Replay {
  v: number;                   // GAME.SIM_VERSION
  name: string;                // player tag, [A-Za-z0-9_ .-]{1,16}
  score: number;               // claimed total; verified by re-simulating
  steps: number;               // sim steps until settled
  start: Start;
  /** Where it came down. A claim for quick labels; the referee works out the real one. */ place: number;
  frames: InputFrame[];        // one per INPUT_EVERY steps
}

export interface BoardEntry {
  id: string;                  // stable id (event id or 'local-…')
  name: string; score: number;
  at: number;                  // unix seconds
  code: string;                // encoded replay (what goes in the share link)
  verified: boolean;
  mine?: boolean;
  place?: string;              // impact place, only set by the verifier
  /** Number of the place (PlaceDef.n), from the code's own header until the verifier has set it. */ where?: number;
  pub?: string;                // the browser it came from, a random number
}

// ───────────────────────────── Rendering ─────────────────────────────

export type QualityTier = 'low' | 'medium' | 'high' | 'ultra';
export interface Quality {
  tier: QualityTier;
  maxPixelRatio: number;
  shadow: 0 | 1024 | 2048 | 4096;
  bloom: boolean;
  ssao: boolean;
  /** Screen-space wet reflections on the ground. */
  ssr: boolean;
  motionBlur: boolean;
  /** Multiplier for particle counts 0.25..1.5 */
  particles: number;
  /** Multiplier for draw/LOD distances. */
  lod: number;
  interiorMapping: boolean;
}

export type CameraMode = 'chase' | 'cinematic' | 'impact' | 'tour' | 'menu';
