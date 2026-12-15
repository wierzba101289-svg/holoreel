import http from 'node:http';
import path from 'node:path';
import { readFile, realpath } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export async function startServer(input) {
  const inputToken = randomBytes(16).toString('hex');
  const mounts = {
    '/three/': fileURLToPath(new URL('../', import.meta.resolve('three'))),
    '/mediabunny/': fileURLToPath(new URL('../../../', import.meta.resolve('mediabunny'))),
    '/': path.join(root, 'page')
  };
  const server = http.createServer(async (req, res) => {
    try {
      const raw = decodeURIComponent(req.url.split('?')[0]);
      if (raw.includes('\\') || raw.split('/').includes('..')) throw Error('Invalid path');
      let file;
      const isInput = raw === `/input/${inputToken}` && Boolean(input);
      if (isInput) {
        file = input;
        res.setHeader('Cache-Control', 'no-store');
      } else {
        if (raw === '/input' || raw.startsWith('/input/')) throw Error('Invalid input path');
        const prefix = Object.keys(mounts).find(p => raw.startsWith(p));
        const base = await realpath(mounts[prefix]);
        file = await realpath(path.resolve(base, raw.slice(prefix.length) || 'index.html'));
        if (!file.startsWith(base + path.sep)) throw Error('Invalid path');
      }
      const data = await readFile(file);
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
      res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Security-Policy': "default-src 'self' blob: data:; script-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: data:" }); res.end(data);
    } catch { res.writeHead(404); res.end(); }
  });
  server.inputToken = inputToken;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return server;
}
