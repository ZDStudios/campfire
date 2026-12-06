// Local preview of site/: serves the folder and proxies /updates/* to an update server (SITE_UPDATES_URL).
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'site');
const LIVE = process.env.SITE_UPDATES_URL || 'https://example.com';
const types = { '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.css': 'text/css', '.js': 'text/javascript' };
http.createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url.startsWith('/updates/')) {
    try { const r = await fetch(LIVE + url, { method: req.method }); res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream' }); res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer())); }
    catch { res.writeHead(502); res.end(); }
    return;
  }
  const file = path.join(root, url === '/' ? 'index.html' : url);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(file));
}).listen(Number(process.env.PORT) || 5178, () => console.log('site preview on http://localhost:' + (process.env.PORT || 5178)));
