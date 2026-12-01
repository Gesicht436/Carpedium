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
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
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
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    };
    if (p.replace(/\/+$/, '') === '/console') headers['X-Robots-Tag'] = 'noindex, nofollow';
    res.writeHead(file ? 200 : 404, headers);
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    const p = new URL(req.url, 'http://local').pathname;
    if (API.test(p)) return handle(req, res);
    if (p === '/form') { res.writeHead(301, { Location: '/join' + new URL(req.url, 'http://local').search }); return res.end(); } // old sign-up link
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
    serveStatic(req, res, p);
  });
}

if (require.main === module) {
  build();
  createServer().listen(PORT, () => console.log(`Cultural Section running → http://localhost:${PORT}   (admin: /console)`));
}
module.exports = { createServer };
