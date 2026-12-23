/**
 * Programs nobody has to wait for. Building one takes the driver 30 to 400 ms, but on threads of its own, if it is asked early and nobody touches the program before it is done;
 * the first draw with it then holds up the picture once more, for 15 to 100 ms, so there should never be two of those in one frame.
 */
import * as THREE from 'three';

interface Program { program: WebGLProgram; isReady(): boolean }
/** What a generator of work may yield (src/boot/warm.ts): 'program' = what comes next is a first draw, leave the card some air before it. */
export type Step = 'program' | Promise<void> | void;
export type Work = Generator<Step, void, void>;
export const pause = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

export class Builder {
  private readonly asked = new WeakMap<THREE.Material, Map<number, Program | null>>(); private readonly drawn = new WeakSet<Program>(); private readonly scene = new THREE.Scene(); private readonly cam = new THREE.Camera();
  /** The picture is made at once or not at all (stills): then programs may be built while it waits. */
  impatient = false;
  constructor(private readonly r: THREE.WebGLRenderer) { this.scene.matrixWorldAutoUpdate = false; }

  /** Three makes one program per kind of mesh: instances, bones, colours of their own. */
  private kind(m: THREE.Mesh): number { const i = m as THREE.InstancedMesh; return (i.isInstancedMesh ? (i.instanceColor ? 3 : 1) : 0) | ((m as unknown as THREE.BatchedMesh).isBatchedMesh ? 4 : 0) | ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh ? 8 : 0) | ((m.morphTargetInfluences?.length ?? 0) << 4); }
  /** The program for this mesh in this material, handed to the driver the first time somebody asks. `into`: a target like the one it will be drawn into. */
  private program(m: THREE.Mesh, d: THREE.Material, into: THREE.WebGLRenderTarget | null): Program | null {
    let of = this.asked.get(d); if (!of) this.asked.set(d, (of = new Map())); const k = this.kind(m); let p = of.get(k); if (p !== undefined) return p;
    const { r, scene, cam } = this, was = r.getRenderTarget(); scene.children[0] = Object.create(m, { children: { value: [] }, visible: { value: true }, material: { value: d } }) as THREE.Mesh; r.setRenderTarget(into); r.compile(scene, cam); r.setRenderTarget(was); scene.children.length = 0;
    p = (r.properties as unknown as { get(m: THREE.Material): { currentProgram?: Program } }).get(d).currentProgram ?? null; of.set(k, p); return p;
  }
  /** Hand it over. Costs a millisecond the first time, nothing after that. */
  ask(m: THREE.Mesh, d: THREE.Material = m.material as THREE.Material, into: THREE.WebGLRenderTarget | null = null): void { this.program(m, d, into); }
  /** Has the driver finished it? Asks for it if nobody has. */
  ready(m: THREE.Mesh, d: THREE.Material = m.material as THREE.Material, into: THREE.WebGLRenderTarget | null = null): boolean { return this.program(m, d, into)?.isReady() ?? true; }
  /** True once per program: this is its first draw. */
  fresh(m: THREE.Mesh, d: THREE.Material = m.material as THREE.Material, into: THREE.WebGLRenderTarget | null = null): boolean { const p = this.program(m, d, into); if (!p || this.drawn.has(p)) return false; this.drawn.add(p); return true; }
  /** Leaves this program as the last one used: whoever writes down first draws (Warmer.watch) asks the card which one it was. */
  use(m: THREE.Mesh, d: THREE.Material = m.material as THREE.Material, into: THREE.WebGLRenderTarget | null = null): void { const p = this.program(m, d, into); if (p) this.r.state.useProgram(p.program); }
  /** Would be the first draw. */
  virgin(m: THREE.Mesh, d: THREE.Material = m.material as THREE.Material, into: THREE.WebGLRenderTarget | null = null): boolean { const p = this.program(m, d, into); return !!p && !this.drawn.has(p); }
}
