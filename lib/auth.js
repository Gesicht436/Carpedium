// Authentication: password hashing, server-side sessions in an HttpOnly cookie, CSRF tokens and login throttling.
//
// Why server-side sessions instead of a token kept in JavaScript (OWASP Session Management Cheat Sheet):
//   * the cookie is HttpOnly, so a script injected into the page cannot read it;
//   * SameSite=Strict + a per-session CSRF header stop other sites from acting as the admin;
//   * the server can really end a session (logout, password change, user removed) — a signed token cannot be recalled.
'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { HttpError, parseCookies, cookieName, sessionCookie, isProd } = require('./http');
const { PERMS, uid } = require('./validate');

const scrypt = promisify(crypto.scrypt);
const DEFAULT_PASSWORD = 'cultural123'; // only ever recognised, never created: used to warn and (in production) to refuse login
const IDLE_MS = 30 * 60 * 1000;          // log out after 30 minutes without activity
const ABSOLUTE_MS = 8 * 60 * 60 * 1000;  // and never keep a session longer than 8 hours
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LIMITS = { ip: 20, user: 8 };       // failed logins per window

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

// ---------- passwords (scrypt, same parameters as before so existing accounts keep working) ----------
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: (await scrypt(String(pw), salt, 64)).toString('hex') };
}
async function checkPassword(user, pw) {
  const got = await scrypt(String(pw), user.salt, 64);
  return crypto.timingSafeEqual(got, Buffer.from(user.hash, 'hex'));
}
// Verifying a password for a username that does not exist should cost the same as for one that does.
const DUMMY = { salt: 'a'.repeat(32), hash: 'b'.repeat(128) };

// ---------- owner account from the environment ----------
const envName = () => (process.env.ADMIN_USER || 'admin').trim().toLowerCase() || 'admin';

/**
 * ADMIN_USER / ADMIN_PASSWORD (env) control the main owner login. A fingerprint of the pair is stored, so a password
 * changed inside the panel is kept until the env pair changes. Returns the user to save, or null if nothing changed.
 */
async function syncEnvOwner(users) {
  const pass = (process.env.ADMIN_PASSWORD || '').trim();
  if (!pass) return null;
  const name = envName();
  const sig = crypto.createHash('sha256').update(name + '\n' + pass).digest('hex');
  const u = users.find(x => x.envOwner) || users.find(x => x.perms.includes('users')) || users[0];
  if (!u) return { id: uid(), name: 'Owner', username: name, envOwner: true, envSig: sig, perms: [...PERMS], ...(await hashPassword(pass)) };
  if (u.envOwner && u.envSig === sig) {
    if (PERMS.some(p => !u.perms.includes(p))) return { ...u, perms: [...new Set([...u.perms, ...PERMS])] };
    return null;
  }
  if (users.some(x => x !== u && x.username === name)) return null; // name belongs to another team member; leave it alone
  return { ...u, username: name, envOwner: true, envSig: sig, perms: [...PERMS], ...(await hashPassword(pass)) };
}

/** First-run owner when ADMIN_PASSWORD is not set. Production gets an unusable password (login disabled until it is set). */
async function bootstrapOwner() {
  const generated = crypto.randomBytes(9).toString('base64url');
  const owner = { id: uid(), name: 'Owner', username: envName(), perms: [...PERMS], ...(await hashPassword(generated)) };
  if (!isProd()) {
    console.log(`\n  Admin account created → username: ${owner.username}   password: ${generated}\n  (set ADMIN_PASSWORD to choose your own; this is shown only once)\n`);
  }
  return owner;
}

// ---------- throttling ----------
async function throttleDoc(store, key) {
  const d = await store.get('throttle', key);
  return d && d.exp > Date.now() ? d : null;
}
async function bump(store, key) {
  const d = (await throttleDoc(store, key)) || { id: key, n: 0, exp: Date.now() + LOGIN_WINDOW_MS };
  d.n++;
  await store.put('throttle', d);
  return d;
}
/** Generic counter for abuse control on public endpoints (e.g. form submissions). Returns false when over the limit. */
async function allow(store, key, limit, windowMs) {
  const d = (await throttleDoc(store, key)) || { id: key, n: 0, exp: Date.now() + windowMs };
  if (d.n >= limit) return false;
  d.n++;
  await store.put('throttle', d);
  return true;
}
const ipKey = ip => 'login:ip:' + sha256(ip).toString('hex').slice(0, 16);
const userKey = name => 'login:user:' + sha256(name).toString('hex').slice(0, 16);

// ---------- sessions ----------
async function createSession(store, user) {
  await store.purgeExpired('sessions', Date.now());
  await store.purgeExpired('throttle', Date.now());
  const token = crypto.randomBytes(32).toString('base64url');
  const id = sha256(token).toString('hex'); // only the hash is stored: a database leak does not leak live sessions
  const t = Date.now();
  const session = { id, uid: user.id, created: t, seen: t, exp: t + ABSOLUTE_MS, csrf: crypto.randomBytes(24).toString('base64url') };
  await store.put('sessions', session);
  return { token, session };
}

async function sessionFromRequest(store, req) {
  const token = parseCookies(req.headers.cookie)[cookieName(req)];
  if (!token) return null;
  const session = await store.get('sessions', sha256(token).toString('hex'));
  const t = Date.now();
  if (!session || session.exp < t || session.seen + IDLE_MS < t) {
    if (session) await store.del('sessions', session.id);
    return null;
  }
  const user = await store.get('users', session.uid);
  if (!user) { await store.del('sessions', session.id); return null; }
  if (t - session.seen > 60_000) { session.seen = t; await store.put('sessions', session); } // refresh idle timer, at most once a minute
  return { session, user };
}

async function endSessions(store, userId, exceptId) {
  for (const s of await store.list('sessions')) if (s.uid === userId && s.id !== exceptId) await store.del('sessions', s.id);
}

const csrfOk = (session, req) => safeEq(req.headers['x-csrf-token'] || '', session.csrf);

/** Reject cross-site browser requests early: a mutating request must come from this site. */
function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return; // non-browser clients (curl, tests) send no Origin; they still need the session cookie + CSRF header
  let host;
  try { host = new URL(origin).host; } catch { throw new HttpError(403, 'Bad origin'); }
  if (host !== req.headers.host) throw new HttpError(403, 'Cross-site request blocked');
}

module.exports = {
  DEFAULT_PASSWORD, IDLE_MS, ABSOLUTE_MS, LOGIN_WINDOW_MS, LIMITS, DUMMY,
  hashPassword, checkPassword, syncEnvOwner, bootstrapOwner,
  throttleDoc, bump, allow, ipKey, userKey,
  createSession, sessionFromRequest, endSessions, csrfOk, checkOrigin, safeEq, sessionCookie,
};
