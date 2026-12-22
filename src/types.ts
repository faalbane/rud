/**
 * THE CONTRACT. Every module codes against this file. The simulation is pure and deterministic; everything
 * visual/audible is a consumer of SimView + SimEvent and must never write back into the sim.
 */
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

// ───────────────────────────── City layout (static level data) ─────────────────────────────

export type StructStyle =
  | 'glass' | 'concrete' | 'brick' | 'deco' | 'brutalist' | 'retail' | 'warehouse' | 'parking'
  | 'stadium' | 'deck' | 'tank' | 'container' | 'billboard' | 'canopy' | 'house' | 'crane' | 'ship' | 'greenhouse';

export type ExplosionKind =
  | 'impact' | 'crashbreaker' | 'tank' | 'gas' | 'vehicle' | 'transformer' | 'fireworks' | 'satellite' | 'propane';

/** A destructible structure = a grid of box cells. Cells are what break. */
export interface StructureDef {
  id: number;
  style: StructStyle;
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
  explosive?: { kind: ExplosionKind; power: number; radius: number; delay: number };
  tint: Vec3;           // linear-ish 0..1 base colour of the facade
  seed: number;         // integer
  hero: boolean;        // named landmark: gets a label in the world and priority in the tally tour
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

export type PickupType = 'x2' | 'x3' | 'x5' | 'half' | 'fuel' | 'cash';
export interface PickupDef { id: number; stage: 'orbit' | 'approach'; type: PickupType; x: number; y: number; z: number; r: number; label: string; value: number; }

export type SatelliteType = 'comsat' | 'spy' | 'telescope' | 'cubesat' | 'station' | 'dish' | 'roadster' | 'toolbag';
/** Orbit-space obstacles; hitting them pays out. Also used for the approach stage airborne targets (blimp, balloon, drone). */
export interface SatelliteDef { id: number; type: SatelliteType; x: number; y: number; z: number; r: number; spin: Vec3; value: number; label: string; note?: string; }
export type AirborneType = 'blimp' | 'weatherballoon' | 'drone' | 'banner';
export interface AirborneDef { id: number; type: AirborneType; x: number; y: number; z: number; r: number; yaw: number; value: number; label: string; note?: string; }

/** Named areas for the radar, target markers and captions. */
export interface Zone { id: string; name: string; hint: string; x: number; z: number; r: number; heat: number; icon: 'tower' | 'fuel' | 'car' | 'star' | 'boom' | 'port' | 'stadium' | 'donut'; }

export interface CityLayout {
  seed: number;
  structures: StructureDef[];
  totalCells: number;
  vehicles: VehicleDef[];
  props: PropDef[];
  pickups: PickupDef[];
  satellites: SatelliteDef[];
  airborne: AirborneDef[];
  zones: Zone[];
  /** Road underpasses (below the stadium): lane vehicles inside are hidden and cannot be hit. */
  tunnels: { axis: 0 | 2; line: number; lo: number; hi: number }[];
  /** Special physics toy: the giant donut that rolls. */
  donut: { x: number; y: number; z: number; yaw: number; R: number; r: number; value: number; label: string };
  /** Block usage map for ground texturing: index col + COLS*row. */
  blocks: BlockKind[];
}
export type BlockKind = 'city' | 'park' | 'stadium' | 'refinery' | 'port' | 'lot' | 'suburb' | 'plaza' | 'substation';

// ───────────────────────────── Simulation ─────────────────────────────

export type Phase = 'orbit' | 'entry' | 'approach' | 'crash' | 'settled';

/** steer: -7..7 integers. sx>0 = right, sy>0 = nose up. burn = held. boom = edge-triggered crashbreaker. */
export interface InputFrame { sx: number; sy: number; burn: boolean; boom: boolean; }

export interface RocketState {
  pos: Vec3; prev: Vec3;
  vel: Vec3;
  quat: Quat; prevQuat: Quat;
  yaw: number; pitch: number; roll: number;
  speed: number;                // m/s
  fuel: number;                 // 0..1
  burning: boolean;
  heat: number;                 // 0..1 re-entry plasma
  altKm: number;                // for the telemetry readout (orbit altitude, then real altitude)
  /** true once it has hit something solid; from then on pos/quat follow the steerable wreck. */
  wrecked: boolean;
  /** Steerable wreck still moving? */
  live: boolean;
}

/** Dynamic rigid bodies (vehicles, chunky debris, rocket sections, the donut). */
export type BodyKind = 'vehicle' | 'chunk' | 'rocket' | 'donut' | 'container';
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
  key: string;                 // 's12' structure, 'v88' vehicle, 'p3' prop, 'o1' satellite, 'a1' airborne, 'b:pileup' bonus
  kind: 'structure' | 'vehicle' | 'prop' | 'satellite' | 'airborne' | 'bonus' | 'donut';
  label: string; note?: string;
  value: number;               // dollars before multiplier
  pos: Vec3;                   // where to hang the label
  step: number;                // when first hit
  hero: boolean;
}

export type CellFate = 'dust' | 'chunk' | 'crush';

export type SimEvent =
  | { t: 'phase'; phase: Phase }
  | { t: 'pickup'; id: number; type: PickupType; pos: Vec3; label: string }
  | { t: 'satellite'; id: number; pos: Vec3; vel: Vec3; value: number; label: string }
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
  | { t: 'vehicle'; id: number; body: number; pos: Vec3; vel: Vec3; impulse: number; first: boolean }
  | { t: 'prop'; id: number; pos: Vec3; vel: Vec3 }
  /** Rigid-body contact worth sparks/sound. */
  | { t: 'contact'; pos: Vec3; strength: number; mat: 'metal' | 'concrete' | 'glass' }
  | { t: 'splash'; pos: Vec3; strength: number }
  | { t: 'firework'; pos: Vec3; vel: Vec3; hue: number; fuse: number }
  | { t: 'damage'; key: string; label: string; add: number; value: number; pos: Vec3; first: boolean }
  | { t: 'boomReady' }
  | { t: 'boom'; pos: Vec3; power: number; left: number }
  | { t: 'settled'; total: number };

export interface SimView {
  readonly layout: CityLayout;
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
  readonly total: number;      // Math.round(damage*multiplier): THE SCORE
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
  readonly pickupTaken: Uint8Array;
  readonly satelliteHit: Uint8Array;
  readonly airborneHit: Uint8Array;
  readonly stats: RunStats;
}

export interface RunStats {
  topSpeed: number; impactSpeed: number; impactPlace: string;
  vehicles: number; structures: number; collapsed: number; props: number; booms: number; satellites: number;
  biggestChain: number; airtime: number; donutMetres: number;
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
