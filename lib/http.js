// Small HTTP helpers shared by the API and the local static server: errors, JSON replies, body reading,
// cookies, client IP and the security headers (one source of truth, mirrored in vercel.json and checked by a test).
'use strict';

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}

// Everything on the site is same-origin except Google Fonts and the Google sign-in button (accounts.google.com/gsi only). No inline scripts or styles anywhere (the build and the
// tests keep it that way), so the policy can be strict: an injected <script> or style attribute simply will not run.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob: https:",
  "connect-src 'self' https://accounts.google.com/gsi/",
  "frame-src https://accounts.google.com/gsi/",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', // Google's sign-in popup must be able to talk back
};

const isProd = () => process.env.NODE_ENV === 'production' || !!process.env.VERCEL;

/** Reply with JSON. `cache` is a Cache-Control value; admin and error replies are never cached. */
function json(res, status, data, extra = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extra,
  });
  res.end(JSON.stringify(data));
}

/** Read a JSON body. Vercel pre-parses bodies into req.body; plain Node needs the stream read. */
function readJson(req, limit = 1e5) {
  if (req.body !== undefined) {
    const b = req.body;
    if (JSON.stringify(b ?? '').length > limit) throw new HttpError(413, 'Upload too large');
    try { return Promise.resolve(typeof b === 'string' ? JSON.parse(b || '{}') : b || {}); }
    catch { throw new HttpError(400, 'Bad request'); }
  }
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size <= limit) chunks.push(c); });
    req.on('end', () => {
      if (size > limit) return reject(new HttpError(413, 'Upload too large'));
      try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); }
      catch { reject(new HttpError(400, 'Bad request')); }
    });
    req.on('error', reject);
  });
}

function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const isHttps = req => !!process.env.VERCEL || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' || !!req.socket?.encrypted;

/** Session cookie. `__Host-` (Secure, Path=/, no Domain) over HTTPS; plain name on http://localhost for development. */
const cookieName = req => (isHttps(req) ? '__Host-cs_session' : 'cs_session');
function sessionCookie(req, value, maxAgeSec) {
  return `${cookieName(req)}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${isHttps(req) ? '; Secure' : ''}`;
}

/** Best-effort client IP. Forwarded headers are only trusted on Vercel, where the platform sets them. */
function clientIp(req) {
  if (process.env.VERCEL) {
    const h = req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'] || '';
    const first = String(h).split(',')[0].trim();
    if (first) return first;
  }
  return req.socket?.remoteAddress || 'unknown';
}

module.exports = { HttpError, CSP, SECURITY_HEADERS, isProd, json, readJson, parseCookies, isHttps, cookieName, sessionCookie, clientIp };
