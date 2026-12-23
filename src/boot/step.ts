/** The physics engine's first step, in an empty world, by its bare functions (Rapier's PhysicsPipeline.step with one of everything). Done by a worker, see engine.ts. */
export function step(code: WebAssembly.Module): void {
  const I: Record<string, Record<string, () => number>> = {}; for (const { module, name, kind } of WebAssembly.Module.imports(code)) if (kind === 'function') (I[module] ??= {})[name] = () => 0;
  const x = new WebAssembly.Instance(code, I).exports as Record<string, (...n: number[]) => number>, one = (what: string): number => x[`raw${what}_new`]();
  x.rawphysicspipeline_step(one('physicspipeline'), x.rawvector_new(0, -20, 0), ...['integrationparameters', 'islandmanager', 'broadphase', 'narrowphase', 'rigidbodyset', 'colliderset', 'softbodyset', 'impulsejointset', 'multibodyjointset', 'ccdsolver'].map(one));
}
