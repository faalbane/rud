/** Rigid bodies (Rapier): who becomes one, what hits what and how hard, crash damage, blasts, the donut, street furniture. */
import type * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import { GRAVITY, SHIP, SIM_DT, WATER_Y } from '../config.ts';
import type { BodyKind, BodyState, Dent, Material, Quat, StructureDef, Vec3, VehicleSpec } from '../types.ts';
import { HURT, VEHICLES } from './catalog.ts';
import { inTunnel, laneX } from './city.ts';
import { articulated, bendOf, blow, boxes, CAB, dent, flatten, HITCH, PART, strip, tyres } from './cars.ts';
import { clamp, dcos, dsin } from './dmath.ts';
import type { RudSim } from './sim.ts';
import { TILE, type Grid, type StaticCity } from './static.ts';
import type { Terrain } from './terrain.ts';
import { FOREVER, RUBBLE, Tiles } from './tiles.ts';
import { Traffic, type Driver } from './traffic.ts';
import { copy3, copy4, len3, segDist2 } from './vec.ts';

let R: typeof Rapier;
let ready: Promise<void> | null = null;
/** Loads the WASM physics engine once; if the line was dead, the next call tries again. */
export function initPhysics(): Promise<void> {
  return (ready ??= import('@dimforge/rapier3d-deterministic-compat').then(async (m) => { const mod = ((m as unknown as { default?: typeof Rapier }).default ?? m); await mod.init(); R = mod; }).catch((e) => { ready = null; throw e; }));
}
export const physicsReady = () => R !== undefined;
/** Browsers compile the engine piece by piece, at first use, and first use would be the moment of impact. So let a few crates fall first, where nobody sees them. (dive.ts rehearse() does this and more, in slices.) */
export function rehearsePhysics(): void { for (const g = crates(); !g.next().done; ); }
export function* crates(): Generator<void, void, void> {
  const w = new R.World({ x: 0, y: -GRAVITY, z: 0 }), D = R.ColliderDesc; w.createCollider(D.heightfield(4, 4, new Float32Array(25), { x: 60, y: 1, z: 60 })); w.createCollider(D.cuboid(2, 3, 2).setTranslation(4, 3, 0));
  for (let i = 0; i < 40; i++) {
    const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation((i % 5) * 1.6 - 3, 1 + Math.floor(i / 5) * 1.5, (i % 3) - 1).setLinvel(i % 7, -30, 0).setCcdEnabled(i % 4 === 0));
    w.createCollider(i % 3 ? D.cuboid(0.7, 0.5, 0.9) : i % 2 ? D.cylinder(0.6, 0.5) : D.roundCylinder(0.5, 0.4, 0.1), b);
  }
  for (let i = 0; i < 30; i++) { yield; w.step(); } w.free();
}

// membership << 16 | filter. Chunks ignore each other (cheap); a fast wreck ignores building colliders because plough() already breaks them; what floats or drowns ignores the ground.
const G_GROUND = 0x0020ffff, G_STATIC = 0x0001ffff, G_VEHICLE = 0x0002ffff, G_CHUNK = 0x0004fffb, G_ROCKET = 0x0008fff7, G_GHOST = 0x0008ffe7, G_ROLLING = 0x0002ffeb, G_BUILDING = 0x0010ffff, NO_GROUND = ~0x20;
const MAX_ACTIVE = 340, MAX_CHUNKS = 200, CHUNKS_PER_TICK = 12;
/** A column of a building, as far as anybody can bump into it. */
interface Wall { mat: Material; S: StructureDef; column: number }
/** How much of a blow the bodywork has to swallow, by what it was hit with. */
const SOFT: Record<Material, number> = { steel: 1, concrete: 1.1, brick: 1, asphalt: 0.45, fuel: 1, wood: 0.6, glass: 0.15, dough: 0.5 };
export interface Reach { cars: number[]; props: number[] }
/** What totals vehicles, for the balance sheet. */
export type Fate = 'wreck' | 'blast' | 'crash' | 'crush' | 'fire' | 'water';

export class Body implements BodyState {
  pos: Vec3; prev: Vec3; quat: Quat; prevQuat: Quat; vel: Vec3;
  asleep = false; burning = false; hidden = false; cell = -1;
  rb: Rapier.RigidBody | null = null;
  /** Velocity after the previous step: sudden changes are crashes. */
  lx = 0; ly = 0; lz = 0;
  dmg = 0; slow = 0; tile = -1; kicked = -100; wet = false; afloat = false; /** Floats: the nose, for as long as somebody can steer it. */ keel = false; spec: VehicleSpec | null = null; ghost = false; groups = 0; hitAt = -100; ramAt = -100;
  mat: Material = 'steel'; crumple = 0; squash = 1; readonly dents: Dent[] = []; lost = 0;
  /** Angular velocity now and after the previous step; how much of its weight something is carrying; tyres on the road. */
  wx = 0; wy = 0; wz = 0; ox = 0; oy = 0; oz = 0; load = 1; grip = false;
  /** Moved by traffic.ts, not by the engine, for as long as somebody is driving. */ driver: Driver | null = null;
  /** The front of an articulated truck, a body of its own that is not in the list; bend = the angle between the two, + = nose to the left, hinge HITCH behind the bumper. */ cab: Body | null = null; bend = 0; /** And the other way round: what this is the front of. */ truck: Body | null = null;
  /** A beam that stands in the street, or sticks in this vehicle. */ planted = false; stuckIn: Body | null = null;
  /** For the invoice: what became of it. */ how = ''; /** Steps the wheels stay locked. */ locked = false;
  constructor(public id: number, public kind: BodyKind, public ref: number, public mass: number, public hx: number, public hy: number, public hz: number, x: number, y: number, z: number, q: Quat) {
    this.pos = [x, y, z]; this.prev = [x, y, z]; this.quat = [q[0], q[1], q[2], q[3]]; this.prevQuat = [q[0], q[1], q[2], q[3]]; this.vel = [0, 0, 0];
  }
}

export class Physics {
  /** Only where there is ground to stand on: up in space nobody needs the physics engine, and it may still be loading. */
  world!: Rapier.World;
  bodies: Body[] = [];
  /** vehicle id -> body */
  car: (Body | null)[]; wrecked: Uint8Array; awake: Uint8Array; propGone: Uint8Array;
  donut: Body | null = null; activeCount = 0; chunks = 0; private spears = 0;
  private chunkBudget = 0; private contactBudget = 0;
  private columns: (Rapier.Collider | null)[]; private structOn: Uint8Array; private tileOn: Uint8Array; private T: Grid;
  private dirty: number[] = []; private dirtyFlag: Uint8Array;
  readonly tiles: Tiles; readonly traffic: Traffic; /** Vehicles totalled, by what did it. */ readonly fates: Record<Fate, number> = { wreck: 0, blast: 0, crash: 0, crush: 0, fire: 0, water: 0 };
  private specs: VehicleSpec[]; private tv = { x: 0, y: 0, z: 0 }; private tq = { x: 0, y: 0, z: 0, w: 1 };
  private propTile: Int32Array;
  /** Collider -> what it belongs to: a body, or part of a building. */
  private owner = new Map<number, Body | Wall>(); private other: Body | Wall | null = null;

  constructor(private sim: RudSim, private st: StaticCity, private land: Terrain) {
    const L = st.layout; this.tiles = new Tiles(L); this.T = st.tileGrid; this.tileOn = new Uint8Array(st.tileGrid.n);
    this.car = new Array<Body | null>(L.vehicles.length).fill(null); this.wrecked = new Uint8Array(L.vehicles.length); this.awake = new Uint8Array(L.vehicles.length);
    this.propGone = new Uint8Array(L.props.length); this.specs = L.vehicles.map((v) => VEHICLES[v.type]);
    this.columns = new Array<Rapier.Collider | null>(st.columns).fill(null); this.structOn = new Uint8Array(L.structures.length); this.dirtyFlag = new Uint8Array(st.columns);
    this.propTile = Int32Array.from(L.props, (p) => this.tiles.at(p.x, p.z)); this.traffic = new Traffic(sim, this, this.tiles);
    if (!L.def.n) return; if (!R) throw new Error('await initPhysics() before anybody arrives anywhere');
    const w = (this.world = new R.World({ x: 0, y: -GRAVITY, z: 0 })), d = L.donut; w.timestep = SIM_DT; w.numSolverIterations = 2; land.lay(R, w, G_GROUND);
    if (!d) return; this.donut = new Body(1, 'donut', 0, 42, d.R + d.r, d.R + d.r, d.r, d.x, d.y, d.z, [0, dsin(d.yaw / 2), 0, dcos(d.yaw / 2)]);
    this.donut.asleep = true; this.donut.mat = 'dough'; this.bodies.push(this.donut);
  }
  free(): void { this.world?.free(); }

  // ───────────── bodies ─────────────
  private spawn(b: Body, desc: Rapier.ColliderDesc | Rapier.ColliderDesc[], vx: number, vy: number, vz: number, ax: number, ay: number, az: number, groups: number, ccd = false): void {
    const rd = R.RigidBodyDesc.dynamic().setTranslation(b.pos[0], b.pos[1], b.pos[2]).setRotation({ x: b.quat[0], y: b.quat[1], z: b.quat[2], w: b.quat[3] })
      .setLinvel(vx, vy, vz).setAngvel({ x: ax, y: ay, z: az }).setAngularDamping(0.5).setLinearDamping(0.05).setCcdEnabled(ccd);
    b.rb = this.world.createRigidBody(rd); b.groups = groups; for (const d of Array.isArray(desc) ? desc : [desc]) this.owner.set(this.world.createCollider(d.setCollisionGroups(groups), b.rb).handle, b);
    b.vel[0] = b.lx = vx; b.vel[1] = b.ly = vy; b.vel[2] = b.lz = vz; b.wx = b.ox = ax; b.wy = b.oy = ay; b.wz = b.oz = az; b.asleep = false; this.activeCount++;
    this.visit(b);
  }
  private box(m: number, hx: number, hy: number, hz: number, friction: number, bounce: number): Rapier.ColliderDesc { return R.ColliderDesc.cuboid(hx, hy, hz).setMass(m).setFriction(friction).setRestitution(bounce); }
  private nextId = 2;
  private add(b: Body): Body { this.bodies.push(b); return b; }
  /** A body somebody else moves. */
  loose(kind: BodyKind, ref: number, mass: number, hx: number, hy: number, hz: number, x: number, y: number, z: number, q: Quat, mat: Material): Body { const b = this.add(new Body(this.nextId++, kind, ref, mass, hx, hy, hz, x, y, z, q)); b.mat = mat; return b; }

  /** A vehicle leaves its place in the layout and becomes a body. Not one for the engine yet: see solid(). */
  make(v: number, x: number, y: number, z: number, yaw: number): Body {
    const s = this.specs[v], b = this.add(new Body(this.nextId++, 'vehicle', v, s.mass, s.w / 2, s.h / 2, s.l / 2, x, y + s.h / 2 + 0.02, z, [0, dsin(yaw / 2), 0, dcos(yaw / 2)]));
    b.spec = s; this.car[v] = b; this.awake[v] = 1; if (this.sim.hazard.glass[v]) { b.dmg = 0.12; b.crumple = 0.06; } b.locked = (v * 7919) % 5 < 2; return b;
  }
  /** Hands a vehicle over to the engine, at the speed it has. */
  solid(b: Body): Body {
    if (b.rb || b.hidden || !b.spec) return b; b.driver = null; const s = b.spec, v = b.vel; this.spawn(b, boxes(R, s), v[0], v[1], v[2], 0, 0, 0, G_VEHICLE, b.pos[1] > 6); b.rb!.setAngularDamping(0.25);
    if (articulated(s.type)) {
      const c = (b.cab = new Body(0, 'vehicle', b.ref, s.mass * 0.32, b.hx, b.hy * 0.86, CAB / 2, b.pos[0], b.pos[1], b.pos[2], b.quat)), z = CAB / 2 - s.l / 2, q = b.quat; c.truck = b; c.spec = { ...s, type: 'boxtruck', l: CAB, h: s.h * 0.86, mass: c.mass };
      c.pos[0] += 2 * q[1] * q[3] * z; c.pos[1] -= s.h * 0.07; c.pos[2] += (1 - 2 * q[1] * q[1]) * z; copy3(c.prev, c.pos); this.spawn(c, boxes(R, c.spec), v[0], v[1], v[2], 0, 0, 0, G_VEHICLE);
      const y = -s.h * 0.2, J = this.world.createImpulseJoint(R.JointData.revolute({ x: 0, y, z: HITCH - s.l / 2 }, { x: 0, y: y + s.h * 0.07, z: HITCH - CAB / 2 }, { x: 0, y: 1, z: 0 }), b.rb!, c.rb!, true) as Rapier.RevoluteImpulseJoint; J.setLimits(-1.6, 1.6); J.setContactsEnabled(false);
    }
    if (this.activeCount > MAX_ACTIVE) this.rest(b); return b;
  }
  /** Out of its lane or parking space, with a push. */
  wake(v: number, vx: number, vy: number, vz: number, ax: number, ay: number, az: number): Body {
    let b = this.car[v]; if (!b) { const d = this.st.layout.vehicles[v], a = d.mode ? laneX(d, this.sim.time) : 0; b = this.make(v, d.mode && d.axis === 0 ? a : d.x, d.y, d.mode && d.axis === 2 ? a : d.z, d.yaw); if (d.mode) b.vel[d.axis] = d.speed * d.dir; }
    if (b.rb || b.hidden) return b; b.vel[0] += vx; b.vel[1] += vy; b.vel[2] += vz; this.solid(b); if (ax || ay || az) this.spin(b, ax, ay, az); return b;
  }
  /** Something the size of a house came down on it. */
  buried(b: Body): void { if (!b.how) b.how = 'flattened'; this.total(b, 60, 'crush'); flatten(b, 0.6); this.push(b, 0, -6, 0, 1); }
  /** Part of a building came down on it. k = 1 is about as much as a car can take. */
  pelt(b: Body, k: number): void {
    const s = b.spec!, r = this.sim.rng, hard = (0.45 + 0.55 * k) * r.range(0.7, 1.2) / (0.8 + s.mass * 0.03), p = b.pos; if (b.hidden) return; if (!b.how) b.how = 'hit by a building';
    dent(b.dents, { x: r.range(-0.4, 0.4) * s.w, y: b.hy * 0.9, z: r.range(-0.4, 0.4) * s.l, nx: 0, ny: -1, nz: 0, depth: Math.min(0.9, 0.55 * hard) }); flatten(b, 0.22 * hard); this.push(b, 0, -3, 0, 1.2);
    if (!this.sim.hazard.glass[b.ref]) this.sim.hazard.shatter(b.ref, p[0], p[1] + b.hy, p[2]); this.damage(b, hard, 9 * b.mass, 'crush');
    if (this.contactBudget > 0) { this.contactBudget--; this.sim.emit({ t: 'contact', pos: [p[0], p[1] + b.hy, p[2]], strength: Math.min(1, 0.5 * hard), mat: 'metal', a: 'steel', b: 'concrete', ram: false }); }
  }
  chunk(s: StructureDef, c: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, energy: number): boolean {
    if (this.chunkBudget <= 0 || this.chunks >= MAX_CHUNKS || this.activeCount > MAX_ACTIVE - 70) return false;
    this.chunkBudget--; this.chunks++; const r = this.sim.rng, box = s.style === 'container';
    // buildings come apart into what they are made of: panes, beams and slabs
    const pick = r.next(), mat: Material = box ? 'steel' : s.mat === 'glass' ? (pick < 0.34 ? 'glass' : pick < 0.66 ? 'steel' : 'concrete') : s.mat === 'concrete' ? (pick < 0.2 ? 'steel' : 'concrete') : s.mat === 'fuel' ? 'steel' : s.mat;
    const beam = mat === 'steel' && !box, pane = mat === 'glass', k = box ? 1 : r.range(0.24, 0.44);
    const hx = beam ? r.range(0.2, 0.34) : s.sx / 2 * k, hy = beam ? 0.28 : pane ? 0.07 : s.sy / 2 * (box ? 1 : r.range(0.2, 0.4)), hz = beam ? r.range(2.4, 4.8) : s.sz / 2 * (box ? 1 : r.range(0.24, 0.46));
    const m = beam ? hz * 0.75 : pane ? 0.35 : Math.min(16, 0.5 * 8 * hx * hy * hz), a = r.range(0, 6);
    const b = this.add(new Body(this.nextId++, box ? 'container' : 'chunk', s.id, m, hx, hy, hz, x + r.range(-1, 1), Math.max(y, hy + 0.2), z + r.range(-1, 1), box ? [0, dsin(s.yaw / 2), 0, dcos(s.yaw / 2)] : [0, dsin(a / 2), 0, dcos(a / 2)]));
    b.cell = c; b.mat = mat; b.burning = !pane && energy > 2.2 && r.next() < 0.3;
    this.spawn(b, this.box(m, hx, hy, hz, beam ? 0.5 : 0.8, beam ? 0.25 : 0.08), vx * r.range(0.6, 1.2), vy + r.range(0, 5), vz * r.range(0.6, 1.2), r.range(-3, 3), r.range(-2, 2), r.range(-3, 3), G_CHUNK);
    return true;
  }
  rocketPart(i: number, mass: number, hz: number, x: number, y: number, z: number, q: Quat, vx: number, vy: number, vz: number, ax: number, ay: number, az: number): Body {
    const b = this.add(new Body(this.nextId++, 'rocket', i, mass, SHIP.RADIUS, SHIP.RADIUS, hz, x, y, z, q)); b.burning = true;
    this.spawn(b, R.ColliderDesc.cylinder(hz, SHIP.RADIUS).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setMass(mass).setFriction(0.6).setRestitution(0.22), vx, vy, vz, ax, ay, az, G_ROCKET, true);
    b.rb!.setAngularDamping(1.1); return b;
  }
  /** Ghosts pass through buildings (but not ground, deck or cars). */
  setGhost(b: Body, on: boolean): void { if (b.ghost === on || !b.rb || b.wet) return; b.ghost = on; b.groups = b === this.donut ? (on ? G_ROLLING : G_VEHICLE) : on ? G_GHOST : G_ROCKET; if (b.keel && b.afloat) b.groups &= NO_GROUND; b.rb.collider(0).setCollisionGroups(b.groups); }
  /** Whoever hits it first decides where it goes: for a second after the ship did, nobody else has a say. */
  wakeDonut(vx: number, vy: number, vz: number, hit = false): void {
    const b = this.donut; if (!b || b.hidden || (!hit && b.rb && this.sim.step - b.kicked < 60)) return;
    if (!b.rb) {
      this.spawn(b, R.ColliderDesc.roundCylinder(b.hz - 0.8, b.hx - 0.8, 0.8).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setMass(b.mass).setFriction(1).setRestitution(0.3), 0, 0, 0, 0, 0, 0, G_VEHICLE, true);
      b.rb!.setAngularDamping(0.02); b.rb!.setLinearDamping(0.01);
      this.sim.donutHit(b);
    }
    this.push(b, vx, vy, vz);
  }
  push(b: Body, vx: number, vy: number, vz: number, spin = 0): void {
    if (!b.rb) return; if (b.planted) { if (vx * vx + vy * vy + vz * vz < 64) return; b.planted = false; b.rb.setBodyType(R.RigidBodyType.Dynamic, true); }
    b.vel[0] += vx; b.vel[1] += vy; b.vel[2] += vz; b.lx += vx; b.ly += vy; b.lz += vz;
    const t = this.tv; t.x = b.vel[0]; t.y = b.vel[1]; t.z = b.vel[2]; b.rb.setLinvel(t, true); b.asleep = false; b.slow = 0;
    if (spin) { const r = this.sim.rng; this.spin(b, r.range(-spin, spin), r.range(-spin, spin), r.range(-spin, spin)); }
    if (b.cab) this.push(b.cab, vx, vy, vz);
  }
  /** Turn it, without anybody mistaking that for a collision. */
  spin(b: Body, x: number, y: number, z: number): void { if (!b.rb) return; const t = this.tv; b.wx += x; b.wy += y; b.wz += z; b.ox += x; b.oy += y; b.oz += z; t.x = b.wx; t.y = b.wy; t.z = b.wz; b.rb.setAngvel(t, true); }
  setVel(b: Body, vx: number, vy: number, vz: number): void { this.push(b, vx - b.vel[0], vy - b.vel[1], vz - b.vel[2]); }

  // ───────────── static world ─────────────
  /** Switch on the colliders of every structure around a body when it enters a new map tile. */
  private visit(b: Body): void {
    const T = this.T, tx = Math.floor((b.pos[0] - T.x0) / TILE), tz = Math.floor((b.pos[2] - T.z0) / TILE);
    if (tx < 0 || tz < 0 || tx >= T.nx || tz >= T.nz) return;
    const t = tx + T.nx * tz; if (t === b.tile) return; b.tile = t;
    if (this.tileOn[t]) return; this.tileOn[t] = 1;
    for (const s of this.st.tiles[t]) if (!this.structOn[s]) { this.structOn[s] = 1; const S = this.st.layout.structures[s], c0 = this.st.info[s].col0; for (let k = 0; k < S.nx * S.nz; k++) this.setColumn(S, c0 + k); }
  }
  columnChanged(S: StructureDef, c: number): void {
    if (!this.structOn[S.id]) return;
    const k = this.st.info[S.id].col0 + (c - S.cell0) % (S.nx * S.nz);
    if (!this.dirtyFlag[k]) { this.dirtyFlag[k] = 1; this.dirty.push(k, S.id); }
  }
  /** One box per cell column, as tall as its unbroken run from the bottom. */
  private setColumn(S: StructureDef, k: number): void {
    const f = this.st.info[S.id], n = S.nx * S.nz, i = k - f.col0, alive = this.sim.destruct.alive; let run = 0;
    while (run < S.ny && alive[S.cell0 + i + n * run]) run++;
    const old = this.columns[k]; if (old) { this.owner.delete(old.handle); this.world.removeCollider(old, true); this.columns[k] = null; }
    if (!run) return;
    const c = S.cell0 + i, h = run * S.sy / 2;
    const d = R.ColliderDesc.cuboid(f.hx, h, f.hz).setTranslation(this.st.cx[c], S.y + h, this.st.cz[c]).setCollisionGroups(S.style === 'deck' || S.style === 'silo' ? G_STATIC : G_BUILDING).setFriction(0.6);
    if (S.yaw !== 0) d.setRotation({ x: 0, y: dsin(S.yaw / 2), z: 0, w: dcos(S.yaw / 2) });
    this.owner.set((this.columns[k] = this.world.createCollider(d)).handle, { mat: S.mat, S, column: i });
  }

  // ───────────── per tick ─────────────
  step(): void {
    const sim = this.sim; this.chunkBudget = CHUNKS_PER_TICK; this.contactBudget = 12;
    if (this.dirty.length) { const S = this.st.layout.structures; for (let i = 0; i < this.dirty.length; i += 2) { this.dirtyFlag[this.dirty[i]] = 0; this.setColumn(S[this.dirty[i + 1]], this.dirty[i]); } this.dirty.length = 0; }
    // world.step() without its housekeeping for soft bodies, which walks through every collider there is
    const w = this.world; w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver);
    // the more there is going on, the sooner whatever hardly moves is left lying
    const crowd = clamp((this.activeCount - 150) / 120, 0, 1), still = 0.6 + 0.9 * crowd, wait = 24 - 16 * crowd, bodies = this.bodies; let active = 0;
    for (let i = 0, n = bodies.length; i < n; i++) {
      const b = bodies[i], rb = b.rb; if (!rb || b.planted) continue;
      if (rb.isSleeping() && (!b.cab || b.cab.rb!.isSleeping())) { if (!b.asleep) this.settle(b, i); continue; }
      if (b.asleep) { b.asleep = false; b.slow = 0; } active++;
      const dv = this.read(b), v = b.vel, sp = len3(v[0], v[1], v[2]); if (!(b.pos[1] > -200 && Math.abs(b.pos[0]) < 3000 && Math.abs(b.pos[2]) < 3000 && sp < 1500)) { this.retire(b); continue; }
      if (dv > 3.2) this.crashed(b, J[0], J[1], J[2], dv); if (!b.rb) continue;
      if (b.spec) this.wheels(b); else if (b.kind === 'chunk' && b.mat === 'steel' && v[1] < -6) this.nose(b, v, sp); if (b.cab) this.haul(b); if (b.planted) continue;
      if (sp < still && len3(b.wx, b.wy, b.wz) < 1.2) { if (++b.slow > wait) this.rest(b); } else b.slow = b.slow > 1 ? b.slow - 2 : 0;
      if (b.keel) this.float(b); else if (b.pos[1] < b.hy + 1.6 && this.land.wet(b.pos[0], b.pos[2])) this.sink(b, sp); if (!b.rb) continue;
      if ((i & 1) === (sim.step & 1) || sp > 25) this.mark(b, i, sim.step); this.visit(b);
      if (b.spec) { if (sp > 1) this.bump(b, i); if (b.pos[1] < 7 && (b.squash > 0.4 || !this.wrecked[b.ref])) { const t = this.tiles.at(b.pos[0], b.pos[2]); if (t >= 0 && this.tiles.crush[t] >= sim.step - 1 && this.tiles.crush[t] > 0) this.buried(b); } }
    }
    this.activeCount = active;
    if (this.donut?.rb) this.rollDonut(this.donut);
    if (sim.impactStep >= 0) { this.traffic.step(); this.furniture(); }
  }
  /** What the engine made of it. Leaves the unexplained change of speed in J and returns its size. */
  private read(b: Body): number {
    const rb = b.rb!, t = this.tv, q = this.tq, v = b.vel, g = GRAVITY * SIM_DT; copy3(b.prev, b.pos); copy4(b.prevQuat, b.quat);
    rb.translation(t); b.pos[0] = t.x; b.pos[1] = t.y; b.pos[2] = t.z; rb.rotation(q); b.quat[0] = q.x; b.quat[1] = q.y; b.quat[2] = q.z; b.quat[3] = q.w; rb.linvel(t); v[0] = t.x; v[1] = t.y; v[2] = t.z;
    const fall = b.kind === 'rocket' ? g * rb.gravityScale() : g; J[0] = v[0] - b.lx; J[1] = v[1] - b.ly + fall; J[2] = v[2] - b.lz; b.lx = v[0]; b.ly = v[1]; b.lz = v[2];
    if (b.spec) { b.ox = b.wx; b.oy = b.wy; b.oz = b.wz; rb.angvel(t); b.wx = t.x; b.wy = t.y; b.wz = t.z; b.load += (clamp(J[1] / g, 0, 2) - b.load) * 0.25; }
    return len3(J[0], J[1], J[2]);
  }
  private wheels(b: Body): void {
    const s = this.sim, gone = this.wrecked[b.ref] === 1; tyres(b, gone ? (b.locked ? 1 : 0.35) : this.st.layout.vehicles[b.ref].mode ? 0 : 1, gone ? 4.5 : 8.5, this.st.layout.grid, b.pos[1] < 4 && s.land.streets(b.pos[0], b.pos[2]), this.tv);
  }
  /** The tractor of an articulated truck: hits things on its own, and what happens to it happens to the truck. */
  private haul(b: Body): void {
    const c = b.cab!, dv = this.read(c), n = c.dents.length; if (dv > 3.2) { const z = b.hz - c.hz; this.crashed(b, J[0], J[1], J[2], dv, c); if (!b.rb) return; for (let k = 0; k < c.dents.length; k++) { const d = c.dents[k]; if (k >= n) b.dents.length < 4 ? b.dents.push({ ...d, z: d.z - z }) : Object.assign(b.dents[3], d, { z: d.z - z }); } b.lost |= c.lost & (PART.front | PART.bonnet | PART.left | PART.right | 3); }
    c.lost = b.lost & 3; this.wheels(c); this.tq.x = c.quat[0]; this.tq.y = c.quat[1]; this.tq.z = c.quat[2]; this.tq.w = c.quat[3]; b.bend = bendOf(b, this.tq);
  }
  /** Beams fall like arrows. They do not, but they should. */
  private nose(b: Body, v: Vec3, sp: number): void {
    if (b.stuckIn) return; const q = b.quat, w = this.tv; let x = 2 * (q[0] * q[2] + q[3] * q[1]), y = 2 * (q[1] * q[2] - q[3] * q[0]), z = 1 - 2 * (q[0] * q[0] + q[1] * q[1]); if (x * v[0] + y * v[1] + z * v[2] < 0) { x = -x; y = -y; z = -z; }
    const k = 5 / sp; w.x = (y * v[2] - z * v[1]) * k; w.y = (z * v[0] - x * v[2]) * k; w.z = (x * v[1] - y * v[0]) * k; b.rb!.setAngvel(w, true);
  }
  /** One that comes down steeply stays where it goes in. */
  private plant(b: Body): void {
    const t = this.tv; t.x = b.pos[0]; t.y = b.pos[1] - Math.min(1.5, b.hz * 0.35); t.z = b.pos[2]; b.rb!.setTranslation(t, false); b.rb!.setBodyType(R.RigidBodyType.Fixed, false); b.pos[1] = t.y; b.planted = true; this.settle(b, this.bodies.indexOf(b));
  }
  /** In through the roof, and it is not coming out again. */
  private impale(car: Body, beam: Body): void {
    if (this.spears >= 8 || beam.stuckIn || beam.planted || car.cab || !beam.rb || !car.rb) return; this.spears++; beam.stuckIn = car; const s = car.spec!, a = beam.quat, q = car.quat, x = 2 * (a[0] * a[2] + a[3] * a[1]), y = 2 * (a[1] * a[2] - a[3] * a[0]), z = 1 - 2 * (a[0] * a[0] + a[1] * a[1]);
    const dx = car.pos[0] - beam.pos[0], dy = car.pos[1] - beam.pos[1], dz = car.pos[2] - beam.pos[2], end = x * dx + y * dy + z * dz < 0 ? -1 : 1, tip = end * beam.hz * 0.8, px = beam.pos[0] + x * tip - car.pos[0], py = beam.pos[1] + y * tip - car.pos[1], pz = beam.pos[2] + z * tip - car.pos[2];
    // where the tip is in the car, and how the beam lies in it: both turned back by the car's own rotation
    const ux = -q[0], uy = -q[1], uz = -q[2], w = q[3], cx = 2 * (uy * pz - uz * py), cy = 2 * (uz * px - ux * pz), cz = 2 * (ux * py - uy * px), lx = px + w * cx + uy * cz - uz * cy, ly = py + w * cy + uz * cx - ux * cz, lz = pz + w * cz + ux * cy - uy * cx;
    const J = this.world.createImpulseJoint(R.JointData.fixed({ x: clamp(lx, -s.w * 0.3, s.w * 0.3), y: clamp(ly, -s.h * 0.3, s.h * 0.2), z: clamp(lz, -s.l * 0.4, s.l * 0.4) }, { x: w * a[0] + ux * a[3] + uy * a[2] - uz * a[1], y: w * a[1] - ux * a[2] + uy * a[3] + uz * a[0], z: w * a[2] + ux * a[1] - uy * a[0] + uz * a[3], w: w * a[3] - ux * a[0] - uy * a[1] - uz * a[2] }, { x: 0, y: 0, z: tip }, { x: 0, y: 0, z: 0, w: 1 }), car.rb, beam.rb, true); J.setContactsEnabled(false);
  }
  private rest(b: Body): void { b.rb!.sleep(); b.cab?.rb!.sleep(); }
  private settle(b: Body, i: number): void { b.asleep = true; copy3(b.prev, b.pos); copy4(b.prevQuat, b.quat); b.vel[0] = b.vel[1] = b.vel[2] = b.lx = b.ly = b.lz = b.wx = b.wy = b.wz = b.ox = b.oy = b.oz = 0; this.mark(b, i, FOREVER); }
  private mark(b: Body, i: number, stamp: number): void { const q = b.quat; this.tiles.occupy(i, b.pos[0], b.pos[1], b.pos[2], 2 * (q[0] * q[2] + q[3] * q[1]), 1 - 2 * (q[0] * q[0] + q[1] * q[1]), Math.max(b.hz, b.kind === 'donut' ? b.hx : 0), stamp); }
  /** Whoever it is about to touch and is not in the engine yet, goes there now. */
  private bump(b: Body, self: number): void {
    const T = this.tiles, S = T.standing, up = b.pos[1] > 6.5 ? T.N : 0, step = this.sim.step, r = b.hz > 4 ? 8 : 4; if (b.pos[1] > 16) return;
    for (let x = -r; x <= r; x += 4) for (let z = -r; z <= r; z += 4) {
      const t = T.at(b.pos[0] + x, b.pos[2] + z); if (t < 0) continue;
      if (!up) for (let k = S.head[t]; k >= 0; k = S.next[k]) { const v = S.id[k]; if (this.awake[v]) continue; const d = this.st.layout.vehicles[v], s = this.specs[v]; if (b.pos[1] - b.hy < s.h && this.reach(b, d.x, d.z, dsin(d.yaw), dcos(d.yaw), s)) this.wake(v, 0, 0, 0, 0, 0, 0); }
      const w = T.when[up + t] >= step - 3 ? T.who[up + t] - 1 : -1; if (w < 0 || w === self) continue; const o = this.bodies[w]; if (o.driver && b.pos[1] - b.hy < o.pos[1] + o.hy && this.reach(b, o.pos[0], o.pos[2], 2 * o.quat[1] * o.quat[3], 1 - 2 * o.quat[1] * o.quat[1], o.spec!)) this.solid(o);
    }
  }
  /** Will b touch a vehicle at (x, z) that points along (lx, lz) within a tick or two? */
  private reach(b: Body, x: number, z: number, lx: number, lz: number, s: VehicleSpec): boolean {
    const dx = b.pos[0] - x, dz = b.pos[2] - z, q = b.quat, c = 2 * (q[0] * q[2] + q[3] * q[1]), n = 1 - 2 * (q[0] * q[0] + q[1] * q[1]), par = Math.min(1, Math.abs(c * lx + n * lz)), per = Math.sqrt(1 - par * par), gap = 0.25 + (Math.abs(b.vel[0]) + Math.abs(b.vel[2])) * SIM_DT * 1.5;
    return Math.abs(dx * lx + dz * lz) < s.l / 2 + b.hz * par + b.hx * per + gap && Math.abs(dx * lz - dz * lx) < s.w / 2 + b.hx * par + b.hz * per + gap;
  }
  private retire(b: Body): void { const c = b.cab; if (c?.rb) this.world.removeRigidBody(c.rb); if (c) { c.rb = null; c.hidden = true; } b.cab = null; if (b.rb) this.world.removeRigidBody(b.rb); b.rb = null; b.driver = null; b.hidden = true; b.asleep = true; copy3(b.prev, b.pos); b.vel[0] = b.vel[1] = b.vel[2] = 0; }
  /** Over water there is nothing to stand on. */
  private sink(b: Body, sp: number): void {
    if (!b.afloat) { b.afloat = true; b.groups &= NO_GROUND; for (const o of [b, b.cab]) if (o?.rb) for (let k = o.rb.numColliders() - 1; k >= 0; k--) o.rb.collider(k).setCollisionGroups(b.groups); } if (b.pos[1] > WATER_Y) return;
    if (!b.wet) { b.wet = true; b.burning = false; this.sim.emit({ t: 'splash', pos: [b.pos[0], WATER_Y, b.pos[2]], strength: Math.min(2, 0.15 + b.mass * 0.02 + sp * 0.01) }); if (b.spec) { if (!b.how) b.how = 'swimming'; this.total(b, 20, 'water'); } if (b.rb) { b.rb.setLinearDamping(2.5); b.rb.setAngularDamping(2); } }
    if (b.pos[1] < WATER_Y - 5) this.retire(b);
  }
  /** The nose is the one thing that floats. Fast and flat it skips across the water, slow it lies low in it and can be pushed about, and where the bank comes up it leaps ashore on its own wave. */
  private float(b: Body): void {
    const L = this.land, p = b.pos, v = b.vel, y = p[1], over = L.wet(p[0], p[2]); if (!over && !b.afloat) return; if (over && !b.afloat) { if (y < b.hy + 1.6) this.footing(b, false); else return; }
    const g = GRAVITY * b.rb!.gravityScale(), sp = Math.sqrt(v[0] * v[0] + v[2] * v[2]), low = WATER_Y + 0.9, wash = (k: number) => { if (this.sim.step - b.hitAt < 12) return; b.hitAt = this.sim.step; this.sim.emit({ t: 'splash', pos: [p[0], WATER_Y, p[2]], strength: k }); };
    if (!over) { if (y > 1.45) this.footing(b, true); else this.push(b, 0, Math.max(0, (1.9 - y) * 12 - v[1]), 0); return; }
    const T = 0.3; if (y < 2 && sp > 3 && !L.wet(p[0] + v[0] * T, p[2] + v[2] * T)) { const up = (2.2 - y) / T + g * T * 0.5; if (v[1] < up) { this.push(b, 0, up - v[1], 0); wash(0.8); } return; }
    if (y > low) return; if (v[1] < -4 && sp > 38) { wash(Math.min(2, 0.5 + sp * 0.012)); this.push(b, -v[0] * 0.12, Math.min(11, 4 - v[1] * 0.35) - v[1], -v[2] * 0.12); return; }
    const k = Math.min(1, 1.3 * SIM_DT); if (sp > 9) wash(Math.min(0.7, 0.1 + sp * 0.012)); this.push(b, -v[0] * k, clamp((low - y) * 4 - v[1], -1.5, 2.5) + g * SIM_DT, -v[2] * k);
  }
  /** Ground under it, or none. */
  private footing(b: Body, on: boolean): void { b.afloat = !on; b.groups = on ? b.groups | ~NO_GROUND : b.groups & NO_GROUND; b.rb!.collider(0).setCollisionGroups(b.groups); }
  /** part: the body that felt it, if that is only the front of b. */
  private crashed(b: Body, dx: number, dy: number, dz: number, dv: number, part: Body = b): void {
    const sim = this.sim, p = part.pos, car = b.spec !== null, o = car || (this.contactBudget > 0 && dv > 5) ? this.touching(part) : null, body = o instanceof Body && (o.truck ?? o) !== b ? o.truck ?? o : null, wall = o instanceof Body ? null : o, om: Material = body ? body.mat : wall ? wall.mat : 'asphalt';
    let ram = false; if (!o && b.kind === 'chunk' && b.mat === 'steel' && !b.stuckIn && dv > 9 && b.pos[1] < b.hz + 0.8) { const q = b.quat; if (Math.abs(q[1] * q[2] - q[3] * q[0]) > 0.33) this.plant(b); }
    if (car) {
      let k = HURT[om]; if (body) k *= 1 + Math.min(0.7, body.mass / b.mass * 0.08);
      const spear = body !== null && body.kind === 'chunk' && om === 'steel' && dv > 6; if (spear) { k *= 1.7; if (!this.wrecked[b.ref]) b.how = 'skewered'; if (dv > 8) this.impale(b, body); } // a beam goes in one side and out the other
      if (wall && p[1] < 6 && this.enter(b, wall, dx, dz, dv)) k *= 0.6;
      if ((om === 'glass' || dv > 7) && !sim.hazard.glass[b.ref]) sim.hazard.shatter(b.ref, p[0], p[1] + b.hy, p[2]);
      blow(part, dx, dy, dz, dv, SOFT[om], sim.rng); this.damage(b, (dv - 2) / 4.5 * k, dv * b.mass, om === 'asphalt' || !body || body.kind !== 'rocket' ? 'crash' : 'wreck');
      if (body && body.mass > 2.2 && om !== 'glass' && body.kind !== 'rocket' && body.pos[1] > p[1] + b.hy * 0.8) flatten(b, Math.min(0.5, dv * body.mass * 0.004));
      if (body && body.spec && dv > 5 && sim.step - b.ramAt > 30) {
        ram = true; b.ramAt = body.ramAt = sim.step; if (!sim.over) sim.stats.rams++; if (b.burning !== body.burning && sim.rng.next() < 0.35) sim.hazard.flame(b.burning ? body : b, 1);
        if (dv > 8 && b.mass < 5 && b.grip && sim.rng.next() < 0.45) { const h = Math.sqrt(dx * dx + dz * dz) + 1e-6; this.push(b, -dx * 0.25, 2 + dv * 0.22, -dz * 0.25); this.spin(b, -dz / h * 2.4, 0, dx / h * 2.4); } // up and over
      }
    }
    if (this.contactBudget > 0 && dv > 5) {
      this.contactBudget--; const k = Math.max(b.hx, part.hz) * 0.8 / dv;
      sim.emit({ t: 'contact', pos: [p[0] - dx * k, Math.max(0.1, p[1] - dy * k), p[2] - dz * k], strength: Math.min(1, dv * Math.sqrt(b.mass) / 60), mat: b.mat === 'glass' ? 'glass' : b.mat === 'steel' ? 'metal' : 'concrete', a: b.mat, b: om, ram });
    }
    if (b.kind === 'rocket' && dv > 14) sim.wreckHit(b, dv);
  }
  /** Through the shop window: a vehicle with enough behind it takes the ground floor bay along and carries on inside. */
  private enter(b: Body, w: Wall, dx: number, dz: number, dv: number): boolean {
    const S = w.S, c = S.cell0 + w.column; if (S.style === 'silo' || S.style === 'deck' || !this.sim.destruct.alive[c]) return false; const e = 0.5 * b.mass * dv * dv / (w.mat === 'glass' || w.mat === 'wood' ? 210 : 420); if (e < 0.12) return false;
    if (!this.sim.destruct.hurt(c, e, -dx * 0.3, 2, -dz * 0.3, 1.2, 'rocket')) return false; this.push(b, -dx * 0.65, 0, -dz * 0.65); if (!b.how) b.how = 'now indoors'; return true;
  }
  /** The heaviest thing in contact with a body: another body, or part of a building, or nothing but the street. */
  private touching(b: Body): Body | Wall | null {
    this.other = null; for (let k = b.rb!.numColliders() - 1; k >= 0; k--) this.world.narrowPhase.contactPairsWith(b.rb!.collider(k).handle, this.consider); return this.other;
  }
  private consider = (h: number): void => {
    const o = this.owner.get(h), was = this.other; if (!o) return; if (o instanceof Body) { if (!(was instanceof Body) || o.mass > was.mass) this.other = o; } else if (!(was instanceof Body)) this.other = o;
  };
  /**
   * Accumulate crash damage. Bills in steps: scratched, written off "economically", wrecked - and then on, with diminishing returns,
   * to +150% for as long as things keep hitting it.
   */
  damage(b: Body, d: number, impulse: number, by: Fate): void {
    if (d <= 0) return; const gone = this.wrecked[b.ref], step = this.sim.step;
    if (gone) { if (step - b.hitAt < 8) return; d = Math.min(1.6, d) * 0.6; }
    b.hitAt = step; const was = b.dmg; b.dmg += d; if (!gone && b.dmg > 1) b.dmg = 1 + Math.min(0.4, (b.dmg - 1) * 0.25);
    b.crumple = b.dmg < 1 ? b.dmg * 0.5 : 0.5 + 0.8 * (b.dmg - 1) / (b.dmg + 0.6);
    const f0 = share(was), f1 = share(b.dmg); if (!gone && b.dmg >= 1) { this.wrecked[b.ref] = 1; if (!this.sim.over) this.fates[by]++; }
    if (f1 > f0) this.sim.vehicleHurt(b, f0, f1, impulse); if (!gone && b.dmg >= 1) this.sim.vehicleTotalled(b);
  }
  total(b: Body, impulse: number, by: Fate): void { this.damage(b, this.wrecked[b.ref] ? 0.9 : 1.05, impulse, by); }
  /** Windows gone, paint gone. Works on vehicles that are still driving, too. */
  scratch(v: number, x: number, y: number, z: number): void {
    const b = this.car[v]; if (b) { if (b.dmg < 0.12) this.damage(b, 0.12 - b.dmg + 1e-9, 0, 'crash'); } else this.sim.vehicleScratched(v, this.specs[v], x, y, z);
  }
  private furniture(): void {
    const P = this.st.layout.props, { crush, when, who } = this.tiles, step = this.sim.step;
    for (let i = step & 3; i < P.length; i += 4) {
      if (this.propGone[i]) continue; const t = this.propTile[i]; if (t < 0) continue;
      if (crush[t] >= step - 4 && crush[t] > 0) { this.knock(i, 0, 1, 0); continue; }
      if (when[t] < step - 4 || when[t] === FOREVER) continue; const w = who[t]; if (w <= 0) continue; const b = this.bodies[w - 1];
      const dx = P[i].x - b.pos[0], dz = P[i].z - b.pos[2], r = b.hx + b.hz * 0.6 + 0.4;
      if (dx * dx + dz * dz < r * r && len3(b.vel[0], 0, b.vel[2]) > 2) this.knock(i, b.vel[0] * 0.8, 3 + Math.abs(b.vel[1]) * 0.3, b.vel[2] * 0.8);
    }
  }
  knock(i: number, vx: number, vy: number, vz: number): void { if (this.propGone[i]) return; this.propGone[i] = 1; this.sim.propHit(i, vx, vy, vz); }

  // ───────────── blasts and bowling ─────────────
  /** What an explosion can reach before it is over: vehicles still in their lanes (they may come closer meanwhile) and street furniture. */
  within(x: number, z: number, R: number): Reach {
    const L = this.st.layout, V = L.vehicles, P = L.props, t = this.sim.time, cars: number[] = [], props: number[] = [], r = R + 24, q = R + 1;
    for (let i = 0; i < V.length; i++) { if (this.awake[i]) continue; const d = V[i], a = d.mode ? laneX(d, t) : 0, dx = (d.mode && d.axis === 0 ? a : d.x) - x, dz = (d.mode && d.axis === 2 ? a : d.z) - z; if (dx < r && dx > -r && dz < r && dz > -r) cars.push(i); }
    for (let i = 0; i < P.length; i++) { const dx = P[i].x - x, dz = P[i].z - z; if (!this.propGone[i] && dx < q && dx > -q && dz < q && dz > -q) props.push(i); } return { cars, props };
  }
  /** Expanding shell r0..r1 of an explosion against vehicles, loose bodies, the donut and street furniture. */
  blast(x: number, y: number, z: number, r0: number, r1: number, power: number, RR: number, near = this.within(x, z, RR)): void {
    const sim = this.sim, L = this.st.layout, V = L.vehicles, t = sim.time, rng = sim.rng, outer = r1 + 1;
    for (const i of near.cars) {
      if (this.awake[i]) continue; const d = V[i];
      const a = d.mode ? laneX(d, t) : 0, vx = d.mode && d.axis === 0 ? a : d.x, vz = d.mode && d.axis === 2 ? a : d.z, dx = vx - x, dz = vz - z;
      if (dx > outer || dx < -outer || dz > outer || dz < -outer) continue;
      const dy = d.y + 1 - y, q = Math.sqrt(dx * dx + dy * dy + dz * dz); if (q < r0 || q >= r1 || (d.mode === 1 && inTunnel(L, d, a))) continue;
      const f = 1 - q / RR, b = this.wake(i, 0, 0, 0, 0, 0, 0); this.fling(b, dx, dy, dz, q, f, power, rng.next());
    }
    for (let i = 0, n = this.bodies.length; i < n; i++) {
      const b = this.bodies[i]; if (b.hidden || b.kind === 'rocket' || b === this.donut || b.kind === 'ring') continue;
      const dx = b.pos[0] - x, dy = b.pos[1] - y, dz = b.pos[2] - z, q = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (q < r0 || q >= r1 || b.kicked === sim.step) continue; if (!b.rb) this.solid(b); this.fling(b, dx, dy, dz, q, 1 - q / RR, power, rng.next());
    }
    if (this.donut) { const b = this.donut, dx = b.pos[0] - x, dy = b.pos[1] - y, dz = b.pos[2] - z, q = Math.sqrt(dx * dx + dy * dy + dz * dz); if (q >= r0 && q < r1) { const k = Math.min(34, 13 * power * (1 - q / RR) + 6) / (q + 0.1); this.wakeDonut(dx * k, Math.min(16, 4 + power * 3), dz * k); } }
    const P = L.props; for (const i of near.props) {
      if (this.propGone[i]) continue; const p = P[i], dx = p.x - x, dz = p.z - z; if (dx > outer || dx < -outer || dz > outer || dz < -outer) continue;
      const dy = p.y + 1 - y, q = Math.sqrt(dx * dx + dy * dy + dz * dz); if (q < r0 || q >= r1 || q > RR * 0.85) continue;
      const k = 30 * (1 - q / RR) / (q + 0.1); this.knock(i, dx * k, 6 + 14 * (1 - q / RR), dz * k);
    }
  }
  private fling(b: Body, dx: number, dy: number, dz: number, q: number, f: number, power: number, r: number): void {
    const s = Math.min(46, 24 * power * f * f * (0.7 + 0.6 * r)) / (0.75 + b.mass * 0.06), k = s / (q + 0.5); b.kicked = this.sim.step;
    if (s > 0.8) this.push(b, dx * k, Math.max(dy * k, 0) + s * 0.55, dz * k, Math.min(7, s * 0.22));
    if (!b.spec) return; if (s > 9) strip(b, this.sim.rng, Math.min(0.7, s * 0.022)); this.damage(b, power * f * 2, s * b.mass, 'blast');
  }
  /** Who is near a ploughing body, looked up again after 16 steps or 24 m: nobody gets from out there into its way in that time. who: 0 to 2 = section of the ship, 3 = the ring. */
  private around(who: number, x: number, z: number): number[] {
    const N = this.crowd[who], step = this.sim.step, ex = x - N.x, ez = z - N.z; if (step - N.at < 16 && ex * ex + ez * ez < 24 * 24) return N.ids; N.at = step; N.x = x; N.z = z; N.ids.length = 0;
    const V = this.st.layout.vehicles, t = this.sim.time; for (let i = 0; i < V.length; i++) { const c = this.car[i], d = V[i], a = c || !d.mode ? 0 : laneX(d, t), dx = (c ? c.pos[0] : d.mode && d.axis === 0 ? a : d.x) - x, dz = (c ? c.pos[2] : d.mode && d.axis === 2 ? a : d.z) - z; if (dx * dx + dz * dz < 85 * 85) N.ids.push(i); } return N.ids;
  }
  private readonly crowd = [0, 1, 2, 3].map(() => ({ at: -100, x: 0, z: 0, ids: [] as number[] }));
  /** A fast wreck ploughs along a segment: everything in the way is a bowling pin. Returns tonnes hit. The nose (who = 0) is what the player steers. */
  bowl(ax: number, ay: number, az: number, bx: number, by: number, bz: number, vx: number, vy: number, vz: number, r: number, who: number): number {
    const sim = this.sim, L = this.st.layout, V = L.vehicles, t = sim.time, sp = len3(vx, vy, vz) + 0.01, rng = sim.rng; let mass = 0;
    if (Math.min(ay, by) < 48) for (const i of this.around(who, ax, az)) {
      const c = this.car[i], d = V[i], s = this.specs[i]; let x: number, y: number, z: number, a = 0;
      if (c) { if (c.hidden || sim.step - c.kicked < 25) continue; x = c.pos[0]; y = c.pos[1]; z = c.pos[2]; } else { a = d.mode ? laneX(d, t) : 0; x = d.mode && d.axis === 0 ? a : d.x; z = d.mode && d.axis === 2 ? a : d.z; y = d.y + s.h / 2; }
      const q = r + s.w * 0.5 + s.l * 0.22, h = segDist2(x, y, z, ax, ay, az, bx, by, bz); if (h > q * q || (!c && d.mode === 1 && inTunnel(L, d, a))) continue;
      if (who === 0) sim.onPurpose(i, x, z); const b = this.wake(i, 0, 0, 0, 0, 0, 0), side = (x - ax) * -vz + (z - az) * vx > 0 ? 1 : -1, k = Math.min(0.42 * sp, 62) / (0.8 + s.mass * 0.035) / sp * rng.range(0.6, 1.1), l = rng.range(6, 20) * side / sp;
      this.push(b, vx * k - vz * l, Math.abs(vy) * 0.1 + rng.range(5, 17), vz * k + vx * l, 6); b.kicked = sim.step; mass += s.mass; const hard = Math.min(28, sp * 0.3); blow(b, vx / sp * hard, 0, vz / sp * hard, hard, 1, rng); if (sp > 14) this.total(b, sp * s.mass, 'wreck'); else this.damage(b, sp / 14, sp * s.mass, 'wreck');
    }
    const P = L.props; if (Math.min(ay, by) < 9) for (let i = 0; i < P.length; i++) { const p = P[i]; if (!this.propGone[i] && Math.abs(p.x - ax) < 40 && Math.abs(p.z - az) < 40 && segDist2(p.x, p.y + 2, p.z, ax, ay, az, bx, by, bz) < (r + 1.5) * (r + 1.5)) this.knock(i, vx * 0.35, 9, vz * 0.35); }
    const D = this.donut; if (D && !D.hidden && (!D.rb || sim.step - D.kicked > 30) && segDist2(D.pos[0], D.pos[1], D.pos[2], ax, ay, az, bx, by, bz) < (r + 7) * (r + 7)) { const own = sim.sinceImpact < 20 ? Math.max(sp, sim.stats.impactSpeed) : sp, k = (Math.min(48, own * 0.4) + Math.max(0, own - 330) * 0.09) / sp; this.wakeDonut(vx * k, 7 + Math.max(0, own - 330) * 0.03, vz * k, true); D.kicked = sim.step; }
    return mass;
  }
  /** Any vehicle (driving, parked or tumbling) touching a point? */
  vehicleAt(x: number, y: number, z: number, r: number): boolean {
    const L = this.st.layout, V = L.vehicles, t = this.sim.time;
    for (let i = 0; i < V.length; i++) { const d = V[i], s = this.specs[i], a = d.mode ? laneX(d, t) : 0, dx = (d.mode && d.axis === 0 ? a : d.x) - x, dz = (d.mode && d.axis === 2 ? a : d.z) - z;
      if (Math.abs(dx) > 11 || Math.abs(dz) > 11 || y < d.y - 1 || y > d.y + s.h + r) continue; const c = dcos(d.yaw), n = dsin(d.yaw);
      if (Math.abs(dx * c - dz * n) < s.w / 2 + r && Math.abs(dx * n + dz * c) < s.l / 2 + r && !(d.mode === 1 && inTunnel(L, d, a))) return true; }
    return false;
  }
  /** The deck or roof under these vehicles is gone. */
  dropFrom(S: StructureDef, c: number): void {
    const x = this.st.cx[c], z = this.st.cz[c], f = this.st.info[S.id];
    if (S.style !== 'parking') {
      const V = this.st.layout.vehicles, t = this.sim.time, y = this.st.cy[c];
      for (let i = 0; i < V.length; i++) { const d = V[i], b = this.car[i]; if (!d.onDeck || y > d.y + 2 || y < d.y - 9 || (b && !b.driver)) continue; const a = b || !d.mode ? 0 : laneX(d, t), px = b ? b.pos[0] : d.mode && d.axis === 0 ? a : d.x, pz = b ? b.pos[2] : d.mode && d.axis === 2 ? a : d.z, l = this.specs[i].l * 0.4; if (Math.abs(pz - z) < f.ez + (d.axis === 2 ? l : 1) && Math.abs(px - x) < f.ex + (d.axis === 0 ? l : 1)) this.wake(i, 0, 0, 0, 0, 0, 0); }
      if (S.style === 'deck') for (let a = -5; a <= 5; a += 5) for (let b = -4; b <= 4; b += 4) this.tiles.block(x + a, z + b, this.tiles.N);
    } else { const l = this.st.roofCars.get(c); if (l) for (const v of l) this.wake(v, 0, 0, 0, 0, 0, 0); }
  }
  /** Above a certain speed a thirty-tonne pastry does not stop for buildings. */
  private wheel(b: Body, dx: number, dz: number, sp: number): void {
    const D = this.sim.destruct, { cx, cy, cz, cs, info } = this.sim.st, S = this.sim.layout.structures, d = 6 + sp * SIM_DT * 2, x = b.pos[0] + dx * d, y = b.pos[1], z = b.pos[2] + dz * d, n = D.query(x, y, z, 8); let m = 0;
    for (let q = 0; q < n && m < 24; q++) { const c = D.hits[q]; if (cy[c] > y - 9 && S[cs[c]].style !== 'silo' && S[cs[c]].style !== 'deck') WHEELED[m++] = c; }
    if (!m) return; let k = 1;
    for (let q = 0; q < m; q++) { const c = WHEELED[q]; if (!D.alive[c]) continue; const T = S[cs[c]]; k *= 1 - Math.min(0.03, 0.004 * T.hp * info[T.id].mass / 100); D.break(c, dx * sp * 0.5 + (cx[c] - x) * 1.5, 5, dz * sp * 0.5 + (cz[c] - z) * 1.5, 1.4, 'rocket'); }
    if (k < 1) { if (sp > 34) this.sim.emit({ t: 'slam', pos: [x, y, z], vel: [b.vel[0], b.vel[1], b.vel[2]], strength: Math.min(1, sp / 110) }); this.setVel(b, b.vel[0] * k, b.vel[1], b.vel[2] * k); }
  }
  /** Keep the donut upright and pointing where it is going: a good donut wants to roll. */
  private rollDonut(b: Body): void {
    const v = b.vel, q = b.quat, sp = Math.sqrt(v[0] * v[0] + v[2] * v[2]);
    if (!b.rb || b.asleep) return;
    if (sp > 1) this.sim.donutRolled(sp * SIM_DT, sp, b);
    if (sp < 3 || !b.rb) return; this.setGhost(b, sp > WHEEL);
    if (sp > WHEEL) this.wheel(b, v[0] / sp, v[2] / sp, sp);
    const ax = 2 * (q[0] * q[2] + q[3] * q[1]), ay = 2 * (q[1] * q[2] - q[3] * q[0]), az = 1 - 2 * (q[0] * q[0] + q[1] * q[1]); // axle = local Z
    let tx = -v[2] / sp, tz = v[0] / sp; if (tx * ax + tz * az < 0) { tx = -tx; tz = -tz; }
    const k = Math.min(1, sp / 12) * 3.2, w = this.tv; b.rb.angvel(w);
    w.x += ay * tz * k * 0.5; w.y = w.y * 0.94 + (az * tx - ax * tz) * k * 0.35; w.z -= ay * tx * k * 0.5;
    b.rb.setAngvel(w, true);
  }
}
/** Scratch: the change of speed read() could not explain. */
const J = [0, 0, 0];
/** How fast the donut has to roll to go through things rather than bounce off them. */
const WHEEL = 24, WHEELED = new Int32Array(24);
/** Share of the sticker price billed at a damage level: 1 = written off, up to 2.5. */
export function share(x: number): number {
  if (x < 1) return x >= 0.5 ? 0.45 : x >= 0.12 ? 0.14 : 0;
  const e = x - 1; return 1 + Math.floor(1.5 * e / (e + 2) * 20) / 20;
}
