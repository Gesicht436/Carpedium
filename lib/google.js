// Google sign-in, server side. Nothing the browser says about a user is trusted: the ID token is verified here
// (signature, issuer, audience, expiry, nonce, verified email) before any member exists.
//
//   Tier 1  Sign in with Google (Google Identity Services) -> ID token -> verifyIdToken().
//           Non-sensitive scopes only (openid, email, profile): sub, email, name, picture, locale, hd.
//   Tier 2  Optional "import more from Google" -> OAuth code flow with PKCE -> People API, one call, token discarded.
//           Uses the sensitive scopes user.birthday.read / user.gender.read / user.phonenumbers.read, which need
//           Google's OAuth verification before anyone outside the test-user list can grant them (see README).
'use strict';
const crypto = require('node:crypto');
const V = require('./validate');

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const SKEW_S = 60;
const b64u = b => Buffer.from(b).toString('base64url');
const sha256hex = s => crypto.createHash('sha256').update(String(s)).digest('hex');

const config = () => ({
  clientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  clientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
  allowedHd: (process.env.GOOGLE_ALLOWED_HD || '').trim().toLowerCase(),
});

// ---------- JWKS (public keys), cached for as long as Google's Cache-Control says ----------
let jwksCache = { keys: null, exp: 0 };
async function fetchJwks(fetchImpl = fetch) {
  if (jwksCache.keys && jwksCache.exp > Date.now()) return jwksCache.keys;
  const res = await fetchImpl(JWKS_URL, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('Could not load Google keys');
  const age = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 3600);
  const { keys } = await res.json();
  jwksCache = { keys, exp: Date.now() + Math.min(age, 24 * 3600) * 1000 };
  return keys;
}
const resetJwksCache = () => { jwksCache = { keys: null, exp: 0 }; };
/** Tests only: pin the signing keys instead of fetching Google's. */
const setJwksForTests = keys => { jwksCache = { keys, exp: Date.now() + 3600e3 }; };

class TokenError extends Error {}

/**
 * Verify a Google ID token. `opts.keys` (JWK array) replaces the network fetch in tests.
 * Returns the claims; throws TokenError with a safe message otherwise.
 */
async function verifyIdToken(idToken, { clientId, now = Date.now(), keys, nonce } = {}) {
  if (!clientId) throw new TokenError('Google sign-in is not configured');
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3 || parts.some(p => !p || p.length > 4096)) throw new TokenError('Malformed token');
  let header, claims;
  try { header = JSON.parse(Buffer.from(parts[0], 'base64url')); claims = JSON.parse(Buffer.from(parts[1], 'base64url')); }
  catch { throw new TokenError('Malformed token'); }
  if (header.alg !== 'RS256') throw new TokenError('Unsupported token algorithm'); // never accept "none" or HMAC

  const jwk = (keys || await fetchJwks()).find(k => k.kid === header.kid && k.kty === 'RSA');
  if (!jwk) throw new TokenError('Unknown signing key');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new TokenError('Bad signature');

  const t = Math.floor(now / 1000);
  if (!ISSUERS.has(claims.iss)) throw new TokenError('Wrong issuer');
  if (claims.aud !== clientId) throw new TokenError('Token was issued for another app');
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < t) throw new TokenError('Token expired');
  if (typeof claims.iat === 'number' && claims.iat - SKEW_S > t) throw new TokenError('Token issued in the future');
  if (!claims.sub || typeof claims.sub !== 'string') throw new TokenError('Missing account id');
  if (claims.email_verified !== true && claims.email_verified !== 'true') throw new TokenError('Your Google email is not verified');
  if (!claims.email) throw new TokenError('No email on this Google account');
  if (nonce !== undefined && claims.nonce !== nonce) throw new TokenError('Sign-in session mismatch');
  return claims;
}

// ---------- one-time nonces / OAuth state (collection "authstate", only the hash is stored) ----------
const NONCE_TTL_MS = 10 * 60 * 1000;
async function issueNonce(store, extra = {}) {
  await store.purgeExpired('authstate', Date.now());
  const nonce = crypto.randomBytes(24).toString('base64url');
  await store.put('authstate', { id: sha256hex(nonce).slice(0, 32), exp: Date.now() + NONCE_TTL_MS, ...extra });
  return nonce;
}
/** Consume a nonce exactly once. Returns the stored extras or null. */
async function consumeNonce(store, nonce) {
  if (!nonce || typeof nonce !== 'string' || nonce.length > 200) return null;
  const id = sha256hex(nonce).slice(0, 32);
  const d = await store.get('authstate', id);
  if (!d) return null;
  await store.del('authstate', id);
  return d.exp > Date.now() ? d : null;
}

// ---------- tier 2: authorization code + PKCE ----------
const SCOPES = {
  birthday: 'https://www.googleapis.com/auth/user.birthday.read',
  gender: 'https://www.googleapis.com/auth/user.gender.read',
  phone: 'https://www.googleapis.com/auth/user.phonenumbers.read',
};
const pkcePair = () => { const verifier = crypto.randomBytes(32).toString('base64url'); return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') }; };

function authUrl({ clientId, redirectUri, state, challenge, want }) {
  const scopes = ['openid', ...want.map(k => SCOPES[k])];
  const q = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: scopes.join(' '),
    state, code_challenge: challenge, code_challenge_method: 'S256', include_granted_scopes: 'true', prompt: 'consent',
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + q;
}

async function exchangeCode({ code, verifier, redirectUri }, fetchImpl = fetch) {
  const { clientId, clientSecret } = config();
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error('Google did not accept the sign-in code');
  return j; // the access token is used once below and then dropped; offline access / refresh tokens are never requested
}

/** Turn a People API response into the few fields we keep. Birthday may lack the year. */
function parsePeople(p = {}) {
  const out = {};
  const b = (p.birthdays || []).find(x => x.metadata?.primary && x.date) || (p.birthdays || []).find(x => x.date);
  if (b && b.date.month && b.date.day) {
    const { year, month, day } = b.date, pad = n => String(n).padStart(2, '0');
    out.dob = year ? `${year}-${pad(month)}-${pad(day)}` : `--${pad(month)}-${pad(day)}`;
  }
  const g = (p.genders || [])[0]?.value;
  if (g) out.gender = String(g).slice(0, 20);
  const ph = (p.phoneNumbers || []).find(x => x.metadata?.primary) || (p.phoneNumbers || [])[0];
  if (ph?.canonicalForm || ph?.value) out.phone = String(ph.canonicalForm || ph.value).slice(0, 30);
  return out;
}
async function fetchPeople(accessToken, fetchImpl = fetch) {
  const res = await fetchImpl('https://people.googleapis.com/v1/people/me?personFields=birthdays,genders,phoneNumbers', {
    headers: { Authorization: 'Bearer ' + accessToken }, signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('Google People API refused the request');
  return parsePeople(await res.json());
}

// ---------- avatar: copy once into our own store so pages never hot-link Google ----------
async function copyAvatar(store, url, fetchImpl = fetch) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/^lh\d\.googleusercontent\.com$/.test(u.hostname)) return '';
    const res = await fetchImpl(u.href.replace(/=s\d+-c$/, '=s256-c'), { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 1.5e6) return '';
    const mime = V.sniffImage(buf);
    return mime ? await store.putPhoto(V.uid(), mime, buf) : '';
  } catch { return ''; }
}

module.exports = {
  config, verifyIdToken, TokenError, fetchJwks, resetJwksCache, setJwksForTests, issueNonce, consumeNonce,
  SCOPES, pkcePair, authUrl, exchangeCode, fetchPeople, parsePeople, copyAvatar, sha256hex, b64u,
};
