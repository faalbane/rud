/** Decodes pictures for the page (load.ts). */
import { know, pixels, type Pixels, type Way } from './read.ts';

export interface Ask { id: number; file: ArrayBuffer; way: Way & { flip?: boolean }; code: WebAssembly.Module | null }
export type Answer = { id: number } & (Pixels | { error: string });
const port = self as unknown as Worker;
self.onmessage = (e: MessageEvent<Ask>) => { const { id, file, way, code } = e.data; know(code); pixels(file, way).then((p) => port.postMessage({ id, ...p } satisfies Answer, [p.data.buffer]), (x) => port.postMessage({ id, error: String(x) } satisfies Answer)); };
