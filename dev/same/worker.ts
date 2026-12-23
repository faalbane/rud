import { initPhysics } from '../../src/sim/sim.ts';
import { fly, type Tape } from './ways.ts';
self.onmessage = async (e: MessageEvent<{ way: string; tape: Tape }>) => { await initPhysics(); for (const r of fly(e.data.way, e.data.tape)) self.postMessage(r); self.postMessage(null); };
