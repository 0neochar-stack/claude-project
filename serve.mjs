// Tiny local server: npm start, then open http://localhost:5173
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url)), port = +process.env.PORT || 5173;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
createServer(async (q, s) => {
  try {
    const path = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)), file = join(root, path.endsWith(sep) ? path + 'index.html' : path);
    if (!file.startsWith(root) || path.includes(`${sep}.`)) throw 0;
    const body = await readFile(file); s.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }); s.end(body);
  } catch { s.writeHead(404); s.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Spare Room is running at http://localhost:${port}`));
