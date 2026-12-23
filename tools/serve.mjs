// A finished build, served the way GitHub Pages does it: gzip for everything that is not a picture, ten minutes of cache.
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream' };
const PACKED = new Set(['.html', '.js', '.css', '.json', '.svg', '.wasm', '.glb', '.bin']);
/** Resolves to { url, close(), from: clock at the start, sent: [path, bytes on the wire, ms since start][] }. */
export function serve(dir, { port = 0, host = '127.0.0.1' } = {}) {
  const root = resolve(dir), packed = new Map(), sent = [], from = Date.now();
  const server = createServer((q, r) => {
    let path = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (path.endsWith('/')) path += 'index.html'; const file = join(root, normalize(path)), ext = extname(file);
    try {
      if (!file.startsWith(root) || !statSync(file).isFile()) throw 0; let body = packed.get(file); const zip = PACKED.has(ext) && /gzip/.test(q.headers['accept-encoding'] ?? '');
      if (!body) packed.set(file, (body = zip ? gzipSync(readFileSync(file)) : readFileSync(file))); r.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'content-length': body.length, 'cache-control': 'max-age=600', 'access-control-allow-origin': '*', ...(zip && { 'content-encoding': 'gzip' }) });
      sent.push([path, body.length, Date.now() - from]); r.end(q.method === 'HEAD' ? undefined : body);
    } catch { r.writeHead(404, { 'content-type': 'text/plain' }); r.end('not here'); }
  });
  return new Promise((ok) => server.listen(port, host, () => ok({ url: `http://${host}:${server.address().port}`, sent, from, close: () => new Promise((done) => { server.closeAllConnections?.(); server.close(done); }) })));
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) { const s = await serve(process.argv[2] ?? 'dist', { port: +(process.argv[3] ?? 4173) }); console.log(s.url); }
