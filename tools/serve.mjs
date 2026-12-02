// A small static server for the browser checks: serves the repo under /voxel-pop/, as GitHub
// Pages does, on 127.0.0.1 and a free port, and stops with the check that started it.
//   import { serve } from './serve.mjs'; const { url, close } = await serve();
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml',
};

export function serve(port = 0) {
  const server = createServer(async (req, res) => {
    // A path that is not good percent-encoding (/voxel-pop/%) throws here, and a throw in this handler
    // would stop the whole server, so it gets a 400 instead.
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); res.end(); return; }
    if (!path.startsWith('/voxel-pop/')) { res.writeHead(404); res.end(); return; }
    let file = normalize(join(ROOT, path.slice('/voxel-pop/'.length)));
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}/voxel-pop/`;
    resolve({ url, close: () => new Promise(r => server.close(r)) });
  }));
}
