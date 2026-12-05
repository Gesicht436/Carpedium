// Local runner:  node server.js   (Vercel uses api/index.js + the static dist/ folder instead.)
// Env: PORT, ADMIN_USER, ADMIN_PASSWORD, DATABASE_URL (optional: use Postgres locally), DATA_DIR, SITE_TZ_OFFSET_MIN.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('./scripts/build');
const { handle } = require('./lib/app');
const { SECURITY_HEADERS } = require('./lib/http');

const PORT = Number(process.env.PORT) || 3000;
const DIST = path.join(__dirname, 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.woff2': 'font/woff2',
};
const API = /^\/(api|export|photo)\//;

/** Clean URLs, like Vercel's cleanUrls: /about -> about.html, /events/upcoming -> events/upcoming.html. */
function resolve(p) {
  let rel;
  try { rel = decodeURIComponent(p).replace(/\/+$/, '') || '/'; } catch { return null; }
  const candidates = rel === '/' ? ['index.html'] : [rel, rel + '.html', path.join(rel, 'index.html')];
  for (const c of candidates) {
    const file = path.join(DIST, c);
    if (!file.startsWith(DIST + path.sep)) return null; // path traversal
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return undefined;
}

function serveStatic(req, res, p) {
  const file = resolve(p);
  if (file === null) { res.writeHead(400); return res.end(); }
  const target = file || path.join(DIST, '404.html');
  fs.readFile(target, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const ext = path.extname(target).toLowerCase();
    const headers = {
      'Content-Type': TYPES[ext] || 'application/octet-stream', ...SECURITY_HEADERS,
      'Accept-Ranges': 'bytes',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    };
    if (p.replace(/\/+$/, '') === '/console') headers['X-Robots-Tag'] = 'noindex, nofollow';
    const range = file && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] !== '' || range[2] !== '')) {
      const total = buf.length;
      const start = range[1] === '' ? Math.max(0, total - Number(range[2])) : Number(range[1]);
      const end = range[2] === '' ? total - 1 : Math.min(total - 1, Number(range[2]));
      if (start > end || start >= total) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': String(end - start + 1) });
      return res.end(req.method === 'HEAD' ? undefined : buf.subarray(start, end + 1));
    }
    res.writeHead(file ? 200 : 404, headers);
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    const p = new URL(req.url, 'http://local').pathname;
    if (API.test(p)) return handle(req, res);
    if (p === '/form') { res.writeHead(301, { Location: '/join' + new URL(req.url, 'http://local').search }); return res.end(); } // old sign-up link
    if (p === '/_vercel/insights/script.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', ...SECURITY_HEADERS });
      return res.end('/* local analytics stub */');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
    serveStatic(req, res, p);
  });
}

if (require.main === module) {
  build();
  createServer().listen(PORT, () => console.log(`Cultural Section running → http://localhost:${PORT}   (admin: /console)`));
}
module.exports = { createServer };
