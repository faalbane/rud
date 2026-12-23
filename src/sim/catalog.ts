import type { Material, PropType, SatelliteType, StructStyle, VehicleSpec, VehicleType, AirborneType, VisitorType } from '../types.ts';

/** Everything that can be billed. Values in dollars, dimensions in metres, mass in tonnes. */
export const VEHICLES: Record<VehicleType, VehicleSpec> = {
  sedan:     { type: 'sedan',     label: 'Sedan',              l: 4.8,  w: 1.86, h: 1.45, mass: 1.6, value: 34_500,  weight: 26 },
  hatch:     { type: 'hatch',     label: 'Hatchback',          l: 4.1,  w: 1.78, h: 1.5,  mass: 1.3, value: 24_900,  weight: 16 },
  suv:       { type: 'suv',       label: 'SUV',                l: 4.95, w: 2.0,  h: 1.82, mass: 2.3, value: 61_200,  weight: 20 },
  taxi:      { type: 'taxi',      label: 'Taxi',               l: 4.9,  w: 1.88, h: 1.62, mass: 1.7, value: 41_300,  weight: 13 },
  sports:    { type: 'sports',    label: 'Supercar',           l: 4.55, w: 2.0,  h: 1.18, mass: 1.5, value: 428_000, weight: 4 },
  pickup:    { type: 'pickup',    label: 'Pickup',             l: 5.6,  w: 2.02, h: 1.9,  mass: 2.4, value: 58_800,  weight: 12 },
  van:       { type: 'van',       label: 'Delivery Van',       l: 5.9,  w: 2.05, h: 2.5,  mass: 2.7, value: 52_750,  weight: 9 },
  police:    { type: 'police',    label: 'Police Cruiser',     l: 5.0,  w: 1.92, h: 1.6,  mass: 1.9, value: 78_400,  weight: 3 },
  limo:      { type: 'limo',      label: 'Stretch Limo',       l: 8.6,  w: 1.92, h: 1.5,  mass: 2.9, value: 187_000, weight: 1.2 },
  bus:       { type: 'bus',       label: 'City Bus',           l: 12.2, w: 2.55, h: 3.15, mass: 12,  value: 672_000, weight: 4.5 },
  schoolbus: { type: 'schoolbus', label: 'Empty School Bus',   l: 11.0, w: 2.45, h: 3.05, mass: 10,  value: 148_000, weight: 1.4 },
  boxtruck:  { type: 'boxtruck',  label: 'Box Truck',          l: 8.2,  w: 2.45, h: 3.4,  mass: 7,   value: 96_400,  weight: 6 },
  semi:      { type: 'semi',      label: 'Big Rig',            l: 17.0, w: 2.6,  h: 4.0,  mass: 24,  value: 268_000, weight: 4.5 },
  tanker:    { type: 'tanker',    label: 'Fuel Tanker',        l: 16.0, w: 2.55, h: 3.7,  mass: 26,  value: 512_000, weight: 2.4, explosive: { power: 2.6, radius: 26 } },
  mixer:     { type: 'mixer',     label: 'Cement Mixer',       l: 8.8,  w: 2.5,  h: 3.8,  mass: 18,  value: 214_000, weight: 2.4 },
  garbage:   { type: 'garbage',   label: 'Garbage Truck',      l: 9.0,  w: 2.5,  h: 3.5,  mass: 15,  value: 389_000, weight: 2 },
  foodtruck: { type: 'foodtruck', label: 'Artisanal Grilled Cheese Truck', l: 7.0, w: 2.4, h: 3.2, mass: 5, value: 184_000, weight: 1.6, explosive: { power: 0.7, radius: 10 } },
  icecream:  { type: 'icecream',  label: 'Ice Cream Truck',    l: 6.2,  w: 2.3,  h: 3.1,  mass: 4,   value: 92_000,  weight: 1.4 },
  rv:        { type: 'rv',        label: 'Motorhome',          l: 9.4,  w: 2.5,  h: 3.4,  mass: 8,   value: 164_000, weight: 1.8 },
  forklift:  { type: 'forklift',  label: 'Forklift (certified)', l: 3.6, w: 1.4, h: 2.2,  mass: 4,   value: 38_000,  weight: 0 },
};

export const PAINTS = [0xd9dbdd, 0x16181b, 0x8d9297, 0x4a4f56, 0xf4f5f3, 0x9b1c22, 0x173a6b, 0x274d3c, 0xb8742a, 0x5d1f2c, 0x2f7f8a, 0xc9b48a] as const;

/** Per-cell defaults by structural style: value ($ per cell), hp (toughness), mass (t), material. */
export const STYLES: Record<StructStyle, { value: number; hp: number; mass: number; mat: Material }> = {
  glass:      { value: 2_350_000, hp: 0.8,  mass: 90, mat: 'glass' },
  concrete:   { value: 1_500_000, hp: 1.1,  mass: 130, mat: 'concrete' },
  brick:      { value: 890_000,   hp: 1.0,  mass: 120, mat: 'brick' },
  deco:       { value: 2_050_000, hp: 1.2,  mass: 140, mat: 'concrete' },
  brutalist:  { value: 1_150_000, hp: 1.7,  mass: 190, mat: 'concrete' },
  retail:     { value: 640_000,   hp: 0.6,  mass: 60, mat: 'wood' },
  warehouse:  { value: 520_000,   hp: 0.55, mass: 45, mat: 'steel' },
  parking:    { value: 410_000,   hp: 1.2,  mass: 120, mat: 'concrete' },
  stadium:    { value: 3_600_000, hp: 1.3,  mass: 160, mat: 'concrete' },
  deck:       { value: 1_900_000, hp: 1.3,  mass: 210, mat: 'concrete' },
  tank:       { value: 9_800_000, hp: 0.6,  mass: 70, mat: 'fuel' },
  container:  { value: 185_000,   hp: 0.35, mass: 14, mat: 'steel' },
  billboard:  { value: 260_000,   hp: 0.3,  mass: 6, mat: 'steel' },
  canopy:     { value: 340_000,   hp: 0.4,  mass: 12, mat: 'steel' },
  house:      { value: 310_000,   hp: 0.4,  mass: 30, mat: 'wood' },
  crane:      { value: 2_900_000, hp: 0.7,  mass: 40, mat: 'steel' },
  ship:       { value: 4_400_000, hp: 1.5,  mass: 220, mat: 'steel' },
  greenhouse: { value: 480_000,   hp: 0.25, mass: 14, mat: 'glass' },
  cooling:    { value: 5_200_000, hp: 1.2,  mass: 110, mat: 'concrete' },
  dome:       { value: 31_000_000, hp: 1.5, mass: 240, mat: 'concrete' },
  silo:       { value: 0,         hp: 1e9,  mass: 900, mat: 'steel' },
};

/** Falling glass scratches and shatters, slabs flatten, beams spear. Multiplies what a vehicle suffers per m/s of collision with each material. */
export const HURT: Record<Material, number> = { steel: 1.25, concrete: 1.15, brick: 1, asphalt: 0.9, fuel: 1, wood: 0.6, glass: 0.45, dough: 0.7 };

export const PROPS: Record<PropType, { value: number; label: string }> = {
  lamp:          { value: 6_400,  label: 'Street Lamp' },
  tree:          { value: 11_800, label: 'Heritage Tree' },
  palm:          { value: 14_200, label: 'Imported Palm' },
  signal:        { value: 285_000, label: 'Traffic Signal' },
  hydrant:       { value: 4_900,  label: 'Fire Hydrant' },
  hotdog:        { value: 8_750,  label: 'Hot Dog Cart' },
  mailbox:       { value: 412,    label: 'Mailbox (federal offense)' },
  bench:         { value: 2_300,  label: 'Bench (hostile architecture)' },
  meter:         { value: 1_150,  label: 'Parking Meter (you monster)' },
  trash:         { value: 890,    label: 'Trash Can' },
  tubeman:       { value: 349,    label: 'Inflatable Tube Man' },
  umbrella:      { value: 180,    label: 'Cafe Umbrella' },
  portapotty:    { value: 1_900,  label: 'Porta-Potty (vacant)' },
  billboardpost: { value: 42_000, label: 'Digital Kiosk' },
  planter:       { value: 640,    label: 'Planter' },
  scooter:       { value: 0,      label: 'E-Scooter (public service)' },
};

export const SATELLITES: Record<SatelliteType, { r: number; value: number; label: string; note?: string }> = {
  comsat:    { r: 15, value: 214_000_000,   label: 'Comms Satellite',    note: "Sports bar loses signal" },
  spy:       { r: 14, value: 480_000_000,   label: 'Weather* Satellite', note: '*not actually for weather' },
  telescope: { r: 17, value: 2_100_000_000, label: 'Space Telescope',    note: 'It was looking right at you' },
  cubesat:   { r: 8,  value: 340_000,       label: "Student CubeSat",    note: 'Somebody just lost a PhD' },
  station:   { r: 26, value: 3_600_000_000, label: 'Space Station',      note: 'Evacuated. Deposit withheld.' },
  ringship:  { r: 41, value: 3_200_000_000, label: 'The Endurable',      note: 'It was not' },
  dish:      { r: 13, value: 96_000_000,    label: 'Broadband Relay',    note: '41,000 more where that came from' },
  roadster:  { r: 9,  value: 109_000,       label: 'Somebody’s Convertible', note: 'Low mileage. Well, high mileage.' },
  toolbag:   { r: 6,  value: 100_000,       label: 'Lost Tool Bag',      note: 'Finally found it' },
};

export const VISITORS: Record<VisitorType, { r: number; value: number; label: string; note: string }> = {
  ufo:  { r: 9, value: 900_000_000, label: 'Definitely a Weather Balloon', note: 'It was going 4,000 km/h, as balloons do' },
  mint: { r: 8, value: 85_000_000,  label: 'Unidentified Breath Mint',     note: 'Refreshingly classified' },
};
export const AIRBORNE: Record<AirborneType, { r: number; value: number; label: string; note?: string }> = {
  blimp:          { r: 24, value: 21_000_000, label: 'Ad Blimp (unmanned)', note: 'Impressions: 1' },
  weatherballoon: { r: 11, value: 4_200,      label: 'Weather Balloon',     note: 'Officially a weather balloon' },
  drone:          { r: 8,  value: 1_899,      label: 'Delivery Drone',      note: 'Your package has been delayed' },
  banner:         { r: 12, value: 65_000,     label: 'Banner Drone' },
};
