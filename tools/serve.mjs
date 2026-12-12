import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const portSetting = process.env.FRONTIER_PORT ?? '4173';
const port = Number(portSetting);
if (!/^\d+$/.test(portSetting.trim()) || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`Invalid FRONTIER_PORT: ${JSON.stringify(portSetting)} (expected an integer from 1 to 65535)`);
  process.exit(1);
}
const TYPES = { html: 'text/html', css: 'text/css', mjs: 'text/javascript', json: 'application/json' };
const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = req.url === '/' ? '/web/index.html' : req.url?.split('?')[0];
  if (!/^\/(?:web|src|fixtures)\/[\w.-]+\.(html|css|mjs|json)$/.test(path ?? '')) {
    res.writeHead(404).end();
    return;
  }
  try {
    const file = fileURLToPath(new URL(path.slice(1), root));
    const info = await stat(file);
    if (!info.isFile()) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': `${TYPES[path.split('.').at(-1)]}; charset=utf-8`,
      'Content-Length': info.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'"
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Frontier Count at http://127.0.0.1:${server.address().port}`));
