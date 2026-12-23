/** Rigid bodies (Rapier) and everything on wheels: traffic, wake-ups, crash damage, the donut, street furniture. */
import type * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import { GRAVITY, SHIP, SIM_DT, WATER_Y } from '../config.ts';
import type { BodyKind, BodyState, Material, Quat, StructureDef, Vec3, VehicleSpec } from '../types.ts';
import { HURT, VEHICLES } from './catalog.ts';
import { inTunnel, laneX } from './city.ts';
import { dcos, dsin } from './dmath.ts';
import type { RudSim } from './sim.ts';
import { gridOver, TILE, type Grid, type StaticCity } from './static.ts';
import type { Terrain } from './terrain.ts';
import { copy3, copy4, len3, segDist2 } from './vec.ts';

let R: typeof Rapier;
let ready: Promise<void> | null = null;
/** Loads the WASM physics engine once. */
export function initPhysics(): Promise<void> {
  return (ready ??= import('@dimforge/rapier3d-deterministic-compat').then(async (m) => { const mod = ((m as unknown as { default?: typeof Rapier }).default ?? m); await mod.init(); R = mod; }));
}
export const physicsReady = () => R !== undefined;
/** Browsers compile the engine piece by piece, at first use, and first use would be the moment of impact. So let a few crates fall first, where nobody sees them. */
export function rehearsePhysics(): void {
  const w = new R.World({ x: 0, y: -GRAVITY, z: 0 }), D = R.ColliderDesc; w.createCollider(D.heightfield(4, 4, new Float32Array(25), { x: 60, y: 1, z: 60 })); w.createCollider(D.cuboid(2, 3, 2).setTranslation(4, 3, 0));
  for (let i = 0; i < 40; i++) {
    const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation((i % 5) * 1.6 - 3, 1 + Math.floor(i / 5) * 1.5, (i % 3) - 1).setLinvel(i % 7, -30, 0).setCcdEnabled(i % 4 === 0));
    w.createCollider(i % 3 ? D.cuboid(0.7, 0.5, 0.9) : i % 2 ? D.cylinder(0.6, 0.5) : D.roundCylinder(0.5, 0.4, 0.1), b);
  }
  for (let i = 0; i < 30; i++) w.step(); w.free();
}

// membership << 16 | filter. Chunks ignore each other (cheap); a fast wreck ignores building colliders because plough() already breaks them.
const G_STATIC = 0x0001ffff, G_VEHICLE = 0x0002ffff, G_CHUNK = 0x0004fffb, G_ROCKET = 0x0008fff7, G_GHOST = 0x0008ffe7, G_BUILDING = 0x0010ffff;
/** 4 m ground tiles: who is standing where (0 = nobody, RUBBLE, else index in bodies + 1). Two storeys: street and elevated deck. */
const Q = 4, RUBBLE = -1;
const FOREVER = 1e9;
const MAX_ACTIVE = 320, MAX_CHUNKS = 260, CHUNKS_PER_TICK = 14;

export class Body implements BodyState {
  pos: Vec3; prev: Vec3; quat: Quat; prevQuat: Quat; vel: Vec3;
  asleep = false; burning = false; hidden = false; cell = -1;
  rb: Rapier.RigidBody | null = null;
  /** Velocity after the previous step: sudden changes are crashes. */
  lx = 0; ly = 0; lz = 0;
  dmg = 0; slow = 0; tile = -1; kicked = -100; wet = false; spec: VehicleSpec | null = null; ghost = false; hitAt = -100; ramAt = -100;
  mat: Material = 'steel'; crumple = 0; squash = 1;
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
  donut: Body | null = null; activeCount = 0; chunks = 0;
  private chunkBudget = 0; private contactBudget = 0;
  private columns: (Rapier.Collider | null)[]; private structOn: Uint8Array; private tileOn: Uint8Array; private T: Grid;
  private dirty: number[] = []; private dirtyFlag: Uint8Array;
  private G: Grid; private QN: number; private who: Int32Array; private when: Int32Array; private crush: Int32Array;
  private specs: VehicleSpec[]; private tv = { x: 0, y: 0, z: 0 }; private tq = { x: 0, y: 0, z: 0, w: 1 };
  private propTile: Int32Array;
  /** Collider -> what it belongs to: a body, or a building of some material. */
  private owner = new Map<number, Body | Material>(); private other: Body | Material = 'asphalt';

  constructor(private sim: RudSim, private st: StaticCity, private land: Terrain) {
    const L = st.layout, G = (this.G = gridOver(L, Q, 24)); this.T = st.tileGrid; this.tileOn = new Uint8Array(st.tileGrid.n); this.QN = G.n; this.who = new Int32Array(G.n * 2); this.when = new Int32Array(G.n * 2); this.crush = new Int32Array(G.n);
    this.car = new Array<Body | null>(L.vehicles.length).fill(null); this.wrecked = new Uint8Array(L.vehicles.length); this.awake = new Uint8Array(L.vehicles.length);
    this.propGone = new Uint8Array(L.props.length); this.specs = L.vehicles.map((v) => VEHICLES[v.type]);
    this.columns = new Array<Rapier.Collider | null>(st.columns).fill(null); this.structOn = new Uint8Array(L.structures.length); this.dirtyFlag = new Uint8Array(st.columns);
    this.propTile = Int32Array.from(L.props, (p) => this.tileAt(p.x, p.z));
    if (!L.structures.length) return; if (!R) throw new Error('await initPhysics() before anybody arrives anywhere');
    const w = (this.world = new R.World({ x: 0, y: -GRAVITY, z: 0 })), d = L.donut; w.timestep = SIM_DT; w.numSolverIterations = 2; land.lay(R, w, G_STATIC);
    if (!d) return; this.donut = new Body(1, 'donut', 0, 42, d.R + d.r, d.R + d.r, d.r, d.x, d.y, d.z, [0, dsin(d.yaw / 2), 0, dcos(d.yaw / 2)]);
    this.donut.asleep = true; this.donut.mat = 'dough'; this.bodies.push(this.donut);
  }
  free(): void { this.world?.free(); }

  // ───────────── bodies ─────────────
  private spawn(b: Body, desc: Rapier.ColliderDesc, vx: number, vy: number, vz: number, ax: number, ay: number, az: number, groups: number, friction: number, bounce: number, ccd = false): void {
    const rd = R.RigidBodyDesc.dynamic().setTranslation(b.pos[0], b.pos[1], b.pos[2]).setRotation({ x: b.quat[0], y: b.quat[1], z: b.quat[2], w: b.quat[3] })
      .setLinvel(vx, vy, vz).setAngvel({ x: ax, y: ay, z: az }).setAngularDamping(0.5).setLinearDamping(0.05).setCcdEnabled(ccd);
    b.rb = this.world.createRigidBody(rd); this.owner.set(this.world.createCollider(desc.setMass(b.mass).setCollisionGroups(groups).setFriction(friction).setRestitution(bounce), b.rb).handle, b);
    b.vel[0] = b.lx = vx; b.vel[1] = b.ly = vy; b.vel[2] = b.lz = vz; b.asleep = false; this.activeCount++;
    this.visit(b);
  }
  private nextId = 2;
  private add(b: Body): Body { this.bodies.push(b); return b; }
  /** A body somebody else moves. */
  loose(kind: BodyKind, ref: number, mass: number, hx: number, hy: number, hz: number, x: number, y: number, z: number, q: Quat, mat: Material): Body { const b = this.add(new Body(this.nextId++, kind, ref, mass, hx, hy, hz, x, y, z, q)); b.mat = mat; return b; }

  wake(v: number, vx: number, vy: number, vz: number, ax: number, ay: number, az: number): Body {
    const had = this.car[v]; if (had) return had;
    const d = this.st.layout.vehicles[v], s = this.specs[v], t = this.sim.time, a = d.mode ? laneX(d, t) : 0;
    const x = d.mode && d.axis === 0 ? a : d.x, z = d.mode && d.axis === 2 ? a : d.z;
    const b = this.add(new Body(this.nextId++, 'vehicle', v, s.mass, s.w / 2, s.h / 2, s.l / 2, x, d.y + s.h / 2 + 0.03, z, [0, dsin(d.yaw / 2), 0, dcos(d.yaw / 2)]));
    b.spec = s; this.car[v] = b; this.awake[v] = 1; if (this.sim.hazard.glass[v]) { b.dmg = 0.12; b.crumple = 0.06; }
    const sp = d.mode ? d.speed * d.dir : 0;
    this.spawn(b, R.ColliderDesc.cuboid(b.hx, b.hy, b.hz), vx + (d.axis === 0 ? sp : 0), vy, vz + (d.axis === 2 ? sp : 0), ax, ay, az, G_VEHICLE, 0.55, 0.12, d.y > 5);
    if (this.activeCount > MAX_ACTIVE) { b.rb!.sleep(); }
    return b;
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
    this.spawn(b, R.ColliderDesc.cuboid(hx, hy, hz), vx * r.range(0.6, 1.2), vy + r.range(0, 5), vz * r.range(0.6, 1.2), r.range(-3, 3), r.range(-2, 2), r.range(-3, 3), G_CHUNK, beam ? 0.5 : 0.8, beam ? 0.25 : 0.08);
    return true;
  }
  rocketPart(i: number, mass: number, hz: number, x: number, y: number, z: number, q: Quat, vx: number, vy: number, vz: number, ax: number, ay: number, az: number): Body {
    const b = this.add(new Body(this.nextId++, 'rocket', i, mass, SHIP.RADIUS, SHIP.RADIUS, hz, x, y, z, q)); b.burning = true;
    this.spawn(b, R.ColliderDesc.cylinder(hz, SHIP.RADIUS).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }), vx, vy, vz, ax, ay, az, G_ROCKET, 0.6, 0.22, true);
    b.rb!.setAngularDamping(1.1); return b;
  }
  /** Ghosts pass through buildings (but not ground, deck or cars). */
  setGhost(b: Body, on: boolean): void { if (b.ghost === on || !b.rb) return; b.ghost = on; b.rb.collider(0).setCollisionGroups(on ? G_GHOST : G_ROCKET); }
  wakeDonut(vx: number, vy: number, vz: number): void {
    const b = this.donut; if (!b || b.hidden) return;
    if (!b.rb) {
      this.spawn(b, R.ColliderDesc.roundCylinder(b.hz - 0.8, b.hx - 0.8, 0.8).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }), 0, 0, 0, 0, 0, 0, G_VEHICLE, 1, 0.3, true);
      b.rb!.setAngularDamping(0.02); b.rb!.setLinearDamping(0.01);
      this.sim.donutHit(b);
    }
    this.push(b, vx, vy, vz);
  }
  push(b: Body, vx: number, vy: number, vz: number, spin = 0): void {
    if (!b.rb) return;
    b.vel[0] += vx; b.vel[1] += vy; b.vel[2] += vz; b.lx += vx; b.ly += vy; b.lz += vz;
    const t = this.tv; t.x = b.vel[0]; t.y = b.vel[1]; t.z = b.vel[2]; b.rb.setLinvel(t, true); b.asleep = false; b.slow = 0;
    if (spin) { const r = this.sim.rng; b.rb.angvel(t); t.x += r.range(-spin, spin); t.y += r.range(-spin, spin); t.z += r.range(-spin, spin); b.rb.setAngvel(t, true); }
  }
  /** Turn it, without anybody mistaking that for a collision. */
  spin(b: Body, x: number, y: number, z: number): void { if (!b.rb) return; const t = this.tv; b.rb.angvel(t); t.x += x; t.y += y; t.z += z; b.rb.setAngvel(t, true); }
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
    this.owner.set((this.columns[k] = this.world.createCollider(d)).handle, S.mat);
  }

  // ───────────── who is where ─────────────
  private tileAt(x: number, z: number): number {
    const G = this.G, i = Math.floor((x - G.x0) / Q), k = Math.floor((z - G.z0) / Q);
    return i < 0 || k < 0 || i >= G.nx || k >= G.nz ? -1 : i + G.nx * k;
  }
  crushTile(x: number, z: number): void { for (let a = -3; a <= 3; a += 3) for (let b = -3; b <= 3; b += 3) { const t = this.tileAt(x + a, z + b); if (t >= 0) this.crush[t] = this.sim.step; } }
  /** Rubble that traffic runs into for the rest of the run. */
  blockTile(x: number, z: number): void { const t = this.tileAt(x, z); if (t >= 0) { this.who[t] = RUBBLE; this.when[t] = FOREVER; } }
  private occupy(b: Body, i: number): void {
    const r = Math.max(b.hx, b.hz) * 0.8, up = b.pos[1] > 6.5 ? this.QN : 0, stamp = b.asleep ? FOREVER : this.sim.step;
    if (b.pos[1] > 20) return;
    for (let x = b.pos[0] - r; ; x += Q) { const xe = Math.min(x, b.pos[0] + r); for (let z = b.pos[2] - r; ; z += Q) { const ze = Math.min(z, b.pos[2] + r); const t = this.tileAt(xe, ze); if (t >= 0) { this.who[up + t] = i + 1; this.when[up + t] = stamp; } if (ze !== z) break; } if (xe !== x) break; }
  }

  // ───────────── per tick ─────────────
  step(): void {
    const sim = this.sim, tv = this.tv, tq = this.tq, dt = SIM_DT; this.chunkBudget = CHUNKS_PER_TICK; this.contactBudget = 10;
    if (this.dirty.length) { const S = this.st.layout.structures; for (let i = 0; i < this.dirty.length; i += 2) { this.dirtyFlag[this.dirty[i]] = 0; this.setColumn(S[this.dirty[i + 1]], this.dirty[i]); } this.dirty.length = 0; }
    this.world.step();
    let active = 0; const bodies = this.bodies;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i], rb = b.rb; if (!rb) continue;
      if (rb.isSleeping()) { if (!b.asleep) { b.asleep = true; copy3(b.prev, b.pos); copy4(b.prevQuat, b.quat); b.vel[0] = b.vel[1] = b.vel[2] = b.lx = b.ly = b.lz = 0; this.occupy(b, i); } continue; }
      if (b.asleep) { b.asleep = false; b.slow = 0; }
      active++;
      copy3(b.prev, b.pos); copy4(b.prevQuat, b.quat);
      rb.translation(tv); b.pos[0] = tv.x; b.pos[1] = tv.y; b.pos[2] = tv.z; rb.rotation(tq); b.quat[0] = tq.x; b.quat[1] = tq.y; b.quat[2] = tq.z; b.quat[3] = tq.w;
      rb.linvel(tv); const v = b.vel; v[0] = tv.x; v[1] = tv.y; v[2] = tv.z;
      const dx = v[0] - b.lx, dy = v[1] - b.ly + GRAVITY * dt * rb.gravityScale(), dz = v[2] - b.lz, dv = len3(dx, dy, dz), sp = len3(v[0], v[1], v[2]);
      b.lx = v[0]; b.ly = v[1]; b.lz = v[2];
      if (!(b.pos[1] > -200 && Math.abs(b.pos[0]) < 3000 && sp < 1500)) { this.retire(b); continue; }
      if (dv > 3.2) this.crashed(b, dx, dy, dz, dv);
      if (sp < 0.6) { if (++b.slow > 24) { rb.sleep(); } } else b.slow = b.slow > 1 ? b.slow - 2 : 0;
      if (b.pos[1] < WATER_Y && this.land.wet(b.pos[0], b.pos[2] + 1)) this.sink(b, sp);
      if ((i & 1) === (sim.step & 1) || sp > 25) this.occupy(b, i);
      this.visit(b);
      if (b.kind === 'vehicle' && b.pos[1] < 7 && (b.squash > 0.4 || !this.wrecked[b.ref])) { const t = this.tileAt(b.pos[0], b.pos[2]); if (t >= 0 && this.crush[t] >= sim.step - 1 && this.crush[t] > 0) { this.total(b, 60); this.flatten(b, 0.6); this.push(b, 0, -6, 0, 1); } }
    }
    this.activeCount = active;
    if (this.donut?.rb) this.rollDonut(this.donut);
    if (sim.phase === 'crash') { this.traffic(); this.furniture(); }
  }
  private retire(b: Body): void { if (b.rb) this.world.removeRigidBody(b.rb); b.rb = null; b.hidden = true; b.asleep = true; copy3(b.prev, b.pos); b.vel[0] = b.vel[1] = b.vel[2] = 0; }
  private sink(b: Body, sp: number): void {
    if (!b.wet) { b.wet = true; b.burning = false; this.sim.emit({ t: 'splash', pos: [b.pos[0], WATER_Y, b.pos[2]], strength: Math.min(2, 0.15 + b.mass * 0.02 + sp * 0.01) }); if (b.kind === 'vehicle') this.total(b, 20); if (b.rb) { b.rb.setLinearDamping(2.5); b.rb.setAngularDamping(2); } }
    if (b.pos[1] < WATER_Y - 5) this.retire(b);
  }
  private crashed(b: Body, dx: number, dy: number, dz: number, dv: number): void {
    const sim = this.sim, p = b.pos, car = b.kind === 'vehicle', o = car || (this.contactBudget > 0 && dv > 5) ? this.touching(b) : 'asphalt', body = typeof o === 'string' ? null : o, om = body ? body.mat : (o as Material);
    let ram = false;
    if (car) {
      let k = HURT[om]; if (body) k *= 1 + Math.min(0.7, body.mass / b.mass * 0.08);
      if (body && body.kind === 'chunk' && om === 'steel' && dv > 6) k *= 1.7; // a beam goes in one side and out the other
      if ((om === 'glass' || dv > 7) && !sim.hazard.glass[b.ref]) sim.hazard.shatter(b.ref, p[0], p[1] + b.hy, p[2]);
      this.damage(b, (dv - 2) / 4.5 * k, dv * b.mass);
      if (body && body.mass > 2.2 && om !== 'glass' && body.kind !== 'rocket' && body.pos[1] > p[1] + b.hy * 0.8) this.flatten(b, Math.min(0.5, dv * body.mass * 0.004));
      if (body && body.kind === 'vehicle' && dv > 5 && sim.step - b.ramAt > 30) { ram = true; b.ramAt = body.ramAt = sim.step; if (!sim.over) sim.stats.rams++; if (b.burning !== body.burning && sim.rng.next() < 0.35) sim.hazard.flame(b.burning ? body : b, 1); }
    }
    if (this.contactBudget > 0 && dv > 5) {
      this.contactBudget--; const k = Math.max(b.hx, b.hz) * 0.8 / dv;
      sim.emit({ t: 'contact', pos: [p[0] - dx * k, Math.max(0.1, p[1] - dy * k), p[2] - dz * k], strength: Math.min(1, dv * Math.sqrt(b.mass) / 60), mat: b.mat === 'glass' ? 'glass' : b.mat === 'steel' ? 'metal' : 'concrete', a: b.mat, b: om, ram });
    }
    if (b.kind === 'rocket' && dv > 14) sim.wreckHit(b, dv);
  }
  /** The heaviest thing in contact with a body: another body, or the material of a building, or the street. */
  private touching(b: Body): Body | Material {
    this.other = 'asphalt'; this.world.narrowPhase.contactPairsWith(b.rb!.collider(0).handle, this.consider); return this.other;
  }
  private consider = (h: number): void => {
    const o = this.owner.get(h), was = this.other; if (!o) return;
    if (typeof o === 'string') { if (typeof was === 'string') this.other = o; } else if (typeof was === 'string' || o.mass > was.mass) this.other = o;
  };
  /**
   * Accumulate crash damage. Bills in steps: scratched, written off "economically", wrecked - and then on, with diminishing returns,
   * to +150% for as long as things keep hitting it.
   */
  damage(b: Body, d: number, impulse: number): void {
    if (d <= 0) return; const gone = this.wrecked[b.ref], step = this.sim.step;
    if (gone) { if (step - b.hitAt < 8) return; d = Math.min(1.6, d) * 0.6; }
    b.hitAt = step; const was = b.dmg; b.dmg += d; if (!gone && b.dmg > 1) b.dmg = 1 + Math.min(0.4, (b.dmg - 1) * 0.25);
    b.crumple = b.dmg < 1 ? b.dmg * 0.5 : 0.5 + 0.8 * (b.dmg - 1) / (b.dmg + 0.6);
    const f0 = share(was), f1 = share(b.dmg); if (f1 > f0) this.sim.vehicleHurt(b, f0, f1, impulse);
    if (!gone && b.dmg >= 1) { this.wrecked[b.ref] = 1; this.sim.vehicleTotalled(b); }
  }
  total(b: Body, impulse: number): void { this.damage(b, this.wrecked[b.ref] ? 0.9 : 1.05, impulse); }
  /** Windows gone, paint gone. Works on vehicles that are still driving, too. */
  scratch(v: number, x: number, y: number, z: number): void {
    const b = this.car[v]; if (b) { if (b.dmg < 0.12) this.damage(b, 0.12 - b.dmg + 1e-9, 0); } else this.sim.vehicleScratched(v, this.specs[v], x, y, z);
  }
  /** Something heavy came down on it. */
  private flatten(b: Body, by: number): void {
    if (b.squash <= 0.36 || !b.rb || !b.spec) return; b.squash = Math.max(0.35, b.squash - by); b.hy = b.spec.h / 2 * b.squash;
    const t = this.tv; t.x = b.hx; t.y = b.hy; t.z = b.hz; b.rb.collider(0).setHalfExtents(t);
  }

  /** Everything still driving or parked: does something touch it, or is it about to drive into the mess? */
  private traffic(): void {
    const sim = this.sim, L = this.st.layout, V = L.vehicles, t = sim.time, step = sim.step, half = step & 1;
    for (let i = 0; i < V.length; i++) {
      if (this.awake[i]) continue; const d = V[i];
      if (d.mode === 0 && (i & 1) !== half) continue;
      const a = d.mode ? laneX(d, t) : 0, x = d.mode && d.axis === 0 ? a : d.x, z = d.mode && d.axis === 2 ? a : d.z, s = this.specs[i], up = d.y > 5 ? this.QN : 0;
      const k0 = this.tileAt(x, z); if (k0 < 0) continue;
      if (!up && this.crush[k0] >= step - 1 && this.crush[k0] > 0 && !(d.mode === 1 && inTunnel(L, d, a))) { this.total(this.wake(i, sim.rng.range(-3, 3), 0, sim.rng.range(-3, 3), 0, 0, 0), 80); continue; }
      const long = d.mode ? d.axis === 0 : false, lx = d.mode ? (long ? d.dir : 0) : -dsin(d.yaw), lz = d.mode ? (long ? 0 : d.dir) : -dcos(d.yaw), reach = s.l / 2 + (d.mode ? 0.9 : -0.6);
      let hit = this.near(up + k0, x, z, lx, lz, s, step);
      if (!hit) { const k1 = this.tileAt(x + lx * reach, z + lz * reach); if (k1 >= 0 && k1 !== k0) hit = this.near(up + k1, x, z, lx, lz, s, step); }
      if (!hit && s.l > 7) { const k2 = this.tileAt(x - lx * s.l * 0.4, z - lz * s.l * 0.4); if (k2 >= 0) hit = this.near(up + k2, x, z, lx, lz, s, step); }
      if (hit && !(d.mode === 1 && inTunnel(L, d, a))) this.wake(i, 0, 0, 0, 0, 0, 0);
    }
  }
  private near(tile: number, x: number, z: number, lx: number, lz: number, s: VehicleSpec, step: number): boolean {
    if (this.when[tile] < step - 1 || this.when[tile] === 0) return false;
    const w = this.who[tile]; if (w <= 0) return w === RUBBLE;
    const b = this.bodies[w - 1]; if (b === this.donut) return true; if (b.hidden) return false; // nobody argues with the donut
    const dx = b.pos[0] - x, dz = b.pos[2] - z, al = Math.abs(dx * lx + dz * lz), la = Math.abs(dx * lz - dz * lx), r = (b.hx + b.hz) * 0.5;
    return al < s.l / 2 + r + 0.7 && la < s.w / 2 + r * 0.8;
  }
  private furniture(): void {
    const P = this.st.layout.props, step = this.sim.step;
    for (let i = step & 3; i < P.length; i += 4) {
      if (this.propGone[i]) continue; const t = this.propTile[i]; if (t < 0) continue;
      if (this.crush[t] >= step - 4 && this.crush[t] > 0) { this.knock(i, 0, 1, 0); continue; }
      if (this.when[t] < step - 4 || this.when[t] === FOREVER) continue; const w = this.who[t]; if (w <= 0) continue; const b = this.bodies[w - 1];
      const dx = P[i].x - b.pos[0], dz = P[i].z - b.pos[2], r = b.hx + b.hz * 0.6 + 0.4;
      if (dx * dx + dz * dz < r * r && len3(b.vel[0], 0, b.vel[2]) > 2) this.knock(i, b.vel[0] * 0.8, 3 + Math.abs(b.vel[1]) * 0.3, b.vel[2] * 0.8);
    }
  }
  knock(i: number, vx: number, vy: number, vz: number): void { if (this.propGone[i]) return; this.propGone[i] = 1; this.sim.propHit(i, vx, vy, vz); }

  // ───────────── blasts and bowling ─────────────
  /** Expanding shell r0..r1 of an explosion against vehicles, loose bodies, the donut and street furniture. */
  blast(x: number, y: number, z: number, r0: number, r1: number, power: number, RR: number): void {
    const sim = this.sim, L = this.st.layout, V = L.vehicles, t = sim.time, rng = sim.rng, outer = r1 + 1;
    for (let i = 0; i < V.length; i++) {
      if (this.awake[i]) continue; const d = V[i];
      const a = d.mode ? laneX(d, t) : 0, vx = d.mode && d.axis === 0 ? a : d.x, vz = d.mode && d.axis === 2 ? a : d.z, dx = vx - x, dz = vz - z;
      if (dx > outer || dx < -outer || dz > outer || dz < -outer) continue;
      const dy = d.y + 1 - y, q = Math.sqrt(dx * dx + dy * dy + dz * dz); if (q < r0 || q >= r1 || (d.mode === 1 && inTunnel(L, d, a))) continue;
      const f = 1 - q / RR, b = this.wake(i, 0, 0, 0, 0, 0, 0); this.fling(b, dx, dy, dz, q, f, power, rng.next());
    }
    for (let i = 0, n = this.bodies.length; i < n; i++) {
      const b = this.bodies[i]; if (!b.rb || b.kind === 'rocket' || b === this.donut) continue;
      const dx = b.pos[0] - x, dy = b.pos[1] - y, dz = b.pos[2] - z, q = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (q < r0 || q >= r1 || b.kicked === sim.step) continue; this.fling(b, dx, dy, dz, q, 1 - q / RR, power, rng.next());
    }
    if (this.donut) { const b = this.donut, dx = b.pos[0] - x, dy = b.pos[1] - y, dz = b.pos[2] - z, q = Math.sqrt(dx * dx + dy * dy + dz * dz); if (q >= r0 && q < r1) { const k = Math.min(34, 13 * power * (1 - q / RR) + 6) / (q + 0.1); this.wakeDonut(dx * k, Math.min(16, 4 + power * 3), dz * k); } }
    const P = L.props; for (let i = 0; i < P.length; i++) {
      if (this.propGone[i]) continue; const p = P[i], dx = p.x - x, dz = p.z - z; if (dx > outer || dx < -outer || dz > outer || dz < -outer) continue;
      const dy = p.y + 1 - y, q = Math.sqrt(dx * dx + dy * dy + dz * dz); if (q < r0 || q >= r1 || q > RR * 0.85) continue;
      const k = 30 * (1 - q / RR) / (q + 0.1); this.knock(i, dx * k, 6 + 14 * (1 - q / RR), dz * k);
    }
  }
  private fling(b: Body, dx: number, dy: number, dz: number, q: number, f: number, power: number, r: number): void {
    const s = Math.min(46, 24 * power * f * f * (0.7 + 0.6 * r)) / (0.75 + b.mass * 0.06), k = s / (q + 0.5); b.kicked = this.sim.step;
    if (s > 0.8) this.push(b, dx * k, Math.max(dy * k, 0) + s * 0.55, dz * k, Math.min(7, s * 0.22));
    if (b.kind === 'vehicle') this.damage(b, power * f * 2, s * b.mass);
  }
  /** A fast wreck ploughs along a segment: everything in the way is a bowling pin. Returns tonnes hit. */
  bowl(ax: number, ay: number, az: number, bx: number, by: number, bz: number, vx: number, vy: number, vz: number, r: number): number {
    const sim = this.sim, L = this.st.layout, V = L.vehicles, t = sim.time, sp = len3(vx, vy, vz) + 0.01, rng = sim.rng; let mass = 0;
    if (Math.min(ay, by) < 40) for (let i = 0; i < V.length; i++) {
      const c = this.car[i], d = V[i], s = this.specs[i]; let x: number, y: number, z: number, a = 0;
      if (c) { if (!c.rb || sim.step - c.kicked < 25) continue; x = c.pos[0]; y = c.pos[1]; z = c.pos[2]; } else { a = d.mode ? laneX(d, t) : 0; x = d.mode && d.axis === 0 ? a : d.x; z = d.mode && d.axis === 2 ? a : d.z; y = d.y + s.h / 2; }
      const q = r + s.w * 0.5 + s.l * 0.22, h = segDist2(x, y, z, ax, ay, az, bx, by, bz); if (h > q * q || (!c && d.mode === 1 && inTunnel(L, d, a))) continue;
      const b = this.wake(i, 0, 0, 0, 0, 0, 0), side = (x - ax) * -vz + (z - az) * vx > 0 ? 1 : -1, k = Math.min(0.42 * sp, 62) / (0.8 + s.mass * 0.035) / sp * rng.range(0.6, 1.1), l = rng.range(6, 20) * side / sp;
      this.push(b, vx * k - vz * l, Math.abs(vy) * 0.1 + rng.range(5, 17), vz * k + vx * l, 6); b.kicked = sim.step; mass += s.mass; if (sp > 14) this.total(b, sp * s.mass); else this.damage(b, sp / 14, sp * s.mass);
    }
    const P = L.props; if (Math.min(ay, by) < 9) for (let i = 0; i < P.length; i++) { const p = P[i]; if (!this.propGone[i] && Math.abs(p.x - ax) < 40 && Math.abs(p.z - az) < 40 && segDist2(p.x, p.y + 2, p.z, ax, ay, az, bx, by, bz) < (r + 1.5) * (r + 1.5)) this.knock(i, vx * 0.35, 9, vz * 0.35); }
    const D = this.donut; if (D && !D.hidden && (!D.rb || sim.step - D.kicked > 30) && segDist2(D.pos[0], D.pos[1], D.pos[2], ax, ay, az, bx, by, bz) < (r + 7) * (r + 7)) { const k = (Math.min(48, sp * 0.4) + Math.max(0, sp - 330) * 0.09) / sp; this.wakeDonut(vx * k, 7 + Math.max(0, sp - 330) * 0.03, vz * k); D.kicked = sim.step; }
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
    if (S.style === 'deck') {
      const V = this.st.layout.vehicles, t = this.sim.time;
      for (let i = 0; i < V.length; i++) { const d = V[i]; if (!d.onDeck || d.mode !== 2 || this.awake[i]) continue; if (Math.abs(d.z - z) < f.hz + 1 && Math.abs(laneX(d, t) - x) < f.hx + this.specs[i].l * 0.4) this.wake(i, 0, 0, 0, 0, 0, 0); }
      for (let a = -5; a <= 5; a += 5) for (let b = -4; b <= 4; b += 4) { const t2 = this.tileAt(x + a, z + b); if (t2 >= 0) { this.who[this.QN + t2] = RUBBLE; this.when[this.QN + t2] = FOREVER; } }
    } else { const l = this.st.roofCars.get(c); if (l) for (const v of l) this.wake(v, 0, 0, 0, 0, 0, 0); }
  }
  /** Above a certain speed a thirty-tonne pastry does not stop for buildings. */
  private wheel(b: Body, dx: number, dz: number, sp: number): void {
    const D = this.sim.destruct, { cx, cy, cz, cs, info } = this.sim.st, S = this.sim.layout.structures, d = 6 + sp * SIM_DT * 2, x = b.pos[0] + dx * d, y = b.pos[1], z = b.pos[2] + dz * d, n = D.query(x, y, z, 8); let m = 0;
    for (let q = 0; q < n && m < 24; q++) { const c = D.hits[q]; if (cy[c] > y - 9 && S[cs[c]].style !== 'silo' && S[cs[c]].style !== 'deck') WHEELED[m++] = c; }
    if (!m) return; let k = 1;
    for (let q = 0; q < m; q++) { const c = WHEELED[q]; if (!D.alive[c]) continue; const T = S[cs[c]]; k *= 1 - Math.min(0.1, 0.017 * T.hp * info[T.id].mass / 100); D.break(c, dx * sp * 0.5 + (cx[c] - x) * 1.5, 5, dz * sp * 0.5 + (cz[c] - z) * 1.5, 1.4, 'rocket'); }
    if (k < 1) { if (sp > 34) this.sim.emit({ t: 'slam', pos: [x, y, z], vel: [b.vel[0], b.vel[1], b.vel[2]], strength: Math.min(1, sp / 110) }); this.setVel(b, b.vel[0] * k, b.vel[1], b.vel[2] * k); }
  }
  /** Keep the donut upright and pointing where it is going: a good donut wants to roll. */
  private rollDonut(b: Body): void {
    const v = b.vel, q = b.quat, sp = Math.sqrt(v[0] * v[0] + v[2] * v[2]);
    if (!b.rb || b.asleep) return;
    if (sp > 1) this.sim.donutRolled(sp * SIM_DT, sp, b);
    if (sp < 3 || !b.rb) return;
    if (sp > WHEEL) this.wheel(b, v[0] / sp, v[2] / sp, sp);
    const ax = 2 * (q[0] * q[2] + q[3] * q[1]), ay = 2 * (q[1] * q[2] - q[3] * q[0]), az = 1 - 2 * (q[0] * q[0] + q[1] * q[1]); // axle = local Z
    let tx = -v[2] / sp, tz = v[0] / sp; if (tx * ax + tz * az < 0) { tx = -tx; tz = -tz; }
    const k = Math.min(1, sp / 12) * 3.2, w = this.tv; b.rb.angvel(w);
    w.x += ay * tz * k * 0.5; w.y = w.y * 0.94 + (az * tx - ax * tz) * k * 0.35; w.z -= ay * tx * k * 0.5;
    b.rb.setAngvel(w, true);
  }
}
/** How fast the donut has to roll to go through things rather than bounce off them. */
const WHEEL = 24, WHEELED = new Int32Array(24);
/** Share of the sticker price billed at a damage level: 1 = written off, up to 2.5. */
export function share(x: number): number {
  if (x < 1) return x >= 0.5 ? 0.45 : x >= 0.12 ? 0.14 : 0;
  const e = x - 1; return 1 + Math.floor(1.5 * e / (e + 2) * 20) / 20;
}
