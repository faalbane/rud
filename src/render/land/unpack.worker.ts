/** Unpacks the pictures of the ground away from the main thread. One order, then it idles: ending a worker costs the page more than keeping it. */
import { unpack, type Order, type Piece } from './unpack.ts';

const port = self as unknown as Worker;
self.onmessage = (e: MessageEvent<Order>) => {
  void unpack(e.data, (p) => port.postMessage(p, [p.data.buffer as ArrayBuffer]))
    .catch((x) => port.postMessage({ at: -1, data: new Uint8Array(0), tone: 0, height: 0, error: String(x) } satisfies Piece));
};
