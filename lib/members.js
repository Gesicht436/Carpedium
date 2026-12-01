// Members (people who sign in with Google to join the club). Completely separate from admin users:
// own collection, own session collection, own cookie. A member session never reaches an /api/admin route.
'use strict';
const crypto = require('node:crypto');
const { HttpError, parseCookies, isHttps } = require('./http');
const { str, uid, DATE_RE } = require('./validate');
const { safeEq } = require('./auth');

const NOTICE_VERSION = '2026-11-30';          // bump when /privacy changes in a way members must re-consent to
const IDLE_MS = 14 * 24 * 3600 * 1000;       // a member stays signed in for two weeks of inactivity…
const ABSOLUTE_MS = 60 * 24 * 3600 * 1000;   // …and never longer than 60 days
const minAge = () => Math.max(0, Number(process.env.MEMBER_MIN_AGE ?? 18));

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');
/** Deterministic id from the Google `sub`, so a lookup is a primary-key read, not a scan. 48 bits is ample for a club. */
const memberId = sub => sha256('member:' + sub).slice(0, 12);
const draftId = (mid, formId) => sha256(`draft:${mid}:${formId}`).slice(0, 12);

// ---------- cookie (SameSite=Lax: the Google tier-2 redirect comes back as a top-level GET and must carry it) ----------
const cookieName = req => (isHttps(req) ? '__Host-cs_member' : 'cs_member');
const memberCookie = (req, value, maxAgeSec) =>
  `${cookieName(req)}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${isHttps(req) ? '; Secure' : ''}`;

async function createMemberSession(store, member) {
  await store.purgeExpired('msessions', Date.now());
  const token = crypto.randomBytes(32).toString('base64url');
  const t = Date.now();
  const session = { id: sha256(token), mid: member.id, created: t, seen: t, exp: t + ABSOLUTE_MS, csrf: crypto.randomBytes(24).toString('base64url') };
  await store.put('msessions', session);
  return { token, session };
}
async function memberFromRequest(store, req) {
  const token = parseCookies(req.headers.cookie)[cookieName(req)];
  if (!token) return null;
  const session = await store.get('msessions', sha256(token));
  const t = Date.now();
  if (!session || session.exp < t || session.seen + IDLE_MS < t) { if (session) await store.del('msessions', session.id); return null; }
  const member = await store.get('members', session.mid);
  if (!member) { await store.del('msessions', session.id); return null; }
  if (t - session.seen > 3600_000) { session.seen = t; await store.put('msessions', session); }
  return { member, session };
}
async function endMemberSessions(store, mid, exceptId) {
  for (const s of await store.list('msessions')) if (s.mid === mid && s.id !== exceptId) await store.del('msessions', s.id);
}
const memberCsrfOk = (session, req) => safeEq(req.headers['x-csrf-token'] || '', session.csrf);

// ---------- profile ----------
const GENDERS = ['', 'Female', 'Male', 'Non-binary', 'Prefer not to say'];
const normGender = v => { const s = str(v, 20); const hit = GENDERS.find(g => g.toLowerCase() === s.toLowerCase()); return hit ?? ''; };

/** "YYYY-MM-DD" (real date, not in the future, not before 1900) or "--MM-DD" (Google birthday without a year). */
function cleanDob(v) {
  const s = str(v, 10);
  if (!s) return '';
  if (/^--\d{2}-\d{2}$/.test(s)) { const d = new Date(Date.UTC(2000, +s.slice(2, 4) - 1, +s.slice(5, 7))); if (d.getUTCMonth() + 1 !== +s.slice(2, 4) || d.getUTCDate() !== +s.slice(5, 7)) throw new HttpError(400, 'Date of birth is not valid'); return s; }
  if (!DATE_RE.test(s)) throw new HttpError(400, 'Date of birth is not valid');
  const d = new Date(s + 'T00:00:00Z');
  if (Number.isNaN(+d) || d.toISOString().slice(0, 10) !== s || d > new Date() || d.getUTCFullYear() < 1900) throw new HttpError(400, 'Date of birth is not valid');
  return s;
}
function ageOn(dob, on = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) return null;
  const [y, m, d] = dob.split('-').map(Number);
  let age = on.getUTCFullYear() - y;
  if (on.getUTCMonth() + 1 < m || (on.getUTCMonth() + 1 === m && on.getUTCDate() < d)) age--;
  return age;
}
const cleanPhone = v => { const s = str(v, 20); if (s && !/^\+?[\d\s()-]{7,20}$/.test(s)) throw new HttpError(400, 'Phone number is not valid'); return s; };

/** Editable profile fields only. Anything else in the body is ignored. */
function cleanProfile(b, old = {}) {
  const name = str(b.name ?? old.name, 80);
  if (!name) throw new HttpError(400, 'Name is required');
  return { name, dob: cleanDob(b.dob ?? old.dob), gender: normGender(b.gender ?? old.gender), phone: cleanPhone(b.phone ?? old.phone) };
}

/** What the browser may see about a member. Never includes the Google `sub`. */
const publicMember = m => ({
  id: m.id, name: m.name, email: m.email, picture: m.picture || '', hd: m.hd || '', verifiedInstitute: !!m.hd && m.hd === 'iitp.ac.in',
  dob: m.dob || '', gender: m.gender || '', phone: m.phone || '', imported: m.imported ? { at: m.imported.at, fields: Object.keys(m.imported).filter(k => k !== 'at') } : null,
  consent: (m.consents || []).at(-1) || null, created: m.created,
});

/** Create or refresh a member from verified Google claims. Returns { member, isNew }. */
async function upsertFromGoogle(store, claims, picture) {
  const id = memberId(claims.sub);
  const old = await store.get('members', id);
  const t = new Date().toISOString();
  const member = {
    dob: '', gender: '', phone: '', consents: [], ...(old || {}),
    id, sub: claims.sub, email: String(claims.email).toLowerCase().slice(0, 200), emailVerified: true,
    hd: claims.hd ? String(claims.hd).toLowerCase().slice(0, 100) : '', locale: str(claims.locale, 20),
    // A name the member edited stays theirs; Google's name only fills an empty one.
    name: old?.name || str(claims.name || claims.email.split('@')[0], 80),
    givenName: str(claims.given_name, 60), familyName: str(claims.family_name, 60),
    picture: picture ?? old?.picture ?? '', created: old?.created || t, lastLogin: t,
  };
  await store.put('members', member);
  return { member, isNew: !old };
}

/** Everything held about a member, for the "download my data" button. */
async function exportMember(store, member) {
  const forms = await store.list('forms');
  const submissions = [];
  for (const f of forms) {
    for (const r of await store.listResponses(f.id)) {
      if (r.data?._m?.id === member.id) submissions.push({ form: f.title, formId: f.id, submittedAt: r.at, answers: Object.fromEntries(f.fields.map(q => [q.label, r.data[q.id] ?? ''])) });
    }
  }
  const drafts = (await store.list('drafts')).filter(d => d.mid === member.id).map(d => ({ formId: d.formId, savedAt: d.at, step: d.step, answers: d.answers }));
  const { sub, ...safe } = member;
  return { exportedAt: new Date().toISOString(), account: safe, submissions, drafts };
}

/** Delete the member and everything linked to them (account, sessions, drafts, submissions, stored avatar). */
async function deleteMember(store, member, releaseImage) {
  for (const f of await store.list('forms')) {
    for (const r of await store.listResponses(f.id)) if (r.data?._m?.id === member.id) await store.delResponse(f.id, r.id);
  }
  for (const d of await store.list('drafts')) if (d.mid === member.id) await store.del('drafts', d.id);
  await endMemberSessions(store, member.id);
  await store.del('members', member.id);
  if (releaseImage) await releaseImage(member.picture);
}

module.exports = {
  NOTICE_VERSION, IDLE_MS, ABSOLUTE_MS, minAge, memberId, draftId, cookieName, memberCookie, createMemberSession, memberFromRequest, endMemberSessions, memberCsrfOk,
  cleanDob, ageOn, cleanPhone, cleanProfile, publicMember, upsertFromGoogle, exportMember, deleteMember, normGender, GENDERS, uid,
};
