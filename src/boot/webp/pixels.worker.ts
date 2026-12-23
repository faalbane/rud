/** Decodes pictures for the page (load.ts). */
import { know, pixels, type Pixels } from './read.ts';

export interface Ask { id: number; file: ArrayBuffer; flip: boolean; code: WebAssembly.Module | null }
export type Answer = { id: number } & (Pixels | { error: string });
const port = self as unknown as Worker;
self.onmessage = (e: MessageEvent<Ask>) => { const { id, file, flip, code } = e.data; know(code); pixels(file, flip).then((p) => port.postMessage({ id, ...p } satisfies Answer, [p.data.buffer]), (x) => port.postMessage({ id, error: String(x) } satisfies Answer)); };
