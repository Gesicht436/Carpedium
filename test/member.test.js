'use strict';
// Member sign-in, sessions, join flow and privacy controls. Real HTTP against the real server code, with locally generated
// signing keys standing in for Google's (the verifier is identical; only the key source differs).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-test-'));
process.env.ADMIN_PASSWORD = 'Owner-Pass-12345';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
delete process.env.DEV_FAKE_LOGIN;
delete process.env.GOOGLE_ALLOWED_HD;

const G = require('../lib/google');
const M = require('../lib/members');
const TOTP = require('../lib/totp');
const { createServer } = require('../server');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
G.setJwksForTests([jwk]);

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(claims = {}, { key = privateKey, kid = 'k1', alg = 'RS256' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = { iss: 'https://accounts.google.com', aud: process.env.GOOGLE_CLIENT_ID, sub: 'g-123', email: 'asha@iitp.ac.in', email_verified: true, name: 'Asha Verma', iat: now, exp: now + 3600, ...claims };
  const head = b64({ alg, kid, typ: 'JWT' }), pay = b64(body);
  const sig = alg === 'none' ? '' : crypto.sign('RSA-SHA256', Buffer.from(`${head}.${pay}`), key).toString('base64url');
  return `${head}.${pay}.${sig}`;
}
const CID = process.env.GOOGLE_CLIENT_ID;

// ---------------- token verification ----------------
test('verifyIdToken accepts a good token and returns claims', async () => {
  const c = await G.verifyIdToken(token(), { clientId: CID });
  assert.equal(c.sub, 'g-123');
});
test('verifyIdToken rejects every kind of bad token', async () => {
  const bad = [
    ['wrong audience', token({ aud: 'someone-else' })],
    ['wrong issuer', token({ iss: 'https://evil.example' })],
    ['expired', token({ exp: Math.floor(Date.now() / 1000) - 3600 })],
    ['future iat', token({ iat: Math.floor(Date.now() / 1000) + 3600 })],
    ['unverified email', token({ email_verified: false })],
    ['no sub', token({ sub: '' })],
    ['signed by another key', token({}, { key: other.privateKey })],
    ['unknown kid', token({}, { kid: 'nope' })],
    ['alg none', token({}, { alg: 'none' })],
    ['alg HS256', token({}, { alg: 'HS256' })],
    ['garbage', 'a.b'],
  ];
  for (const [name, t] of bad) await assert.rejects(G.verifyIdToken(t, { clientId: CID }), G.TokenError, name);
  await assert.rejects(G.verifyIdToken(token({ nonce: 'x' }), { clientId: CID, nonce: 'y' }), G.TokenError, 'nonce mismatch');
  await assert.rejects(G.verifyIdToken(token(), { clientId: '' }), G.TokenError, 'not configured');
});
test('People API birthday without a year is kept as --MM-DD; the primary phone wins', () => {
  const r = G.parsePeople({ birthdays: [{ date: { month: 5, day: 17 } }], genders: [{ value: 'female' }], phoneNumbers: [{ value: '1' }, { canonicalForm: '+919876543210', metadata: { primary: true } }] });
  assert.deepEqual(r, { dob: '--05-17', gender: 'female', phone: '+919876543210' });
  assert.equal(G.parsePeople({ birthdays: [{ date: { year: 2004, month: 1, day: 9 } }] }).dob, '2004-01-09');
});

// ---------------- member profile rules ----------------
test('dob / age / phone validation', () => {
  assert.equal(M.cleanDob('2004-02-29'), '2004-02-29');
  assert.throws(() => M.cleanDob('2003-02-29'));
  assert.throws(() => M.cleanDob('2999-01-01'));
  assert.equal(M.cleanDob('--05-17'), '--05-17');
  assert.equal(M.ageOn('2000-06-15', new Date('2026-06-14T00:00:00Z')), 25);
  assert.equal(M.ageOn('2000-06-15', new Date('2026-06-15T00:00:00Z')), 26);
  assert.equal(M.ageOn('--05-17'), null);
  assert.throws(() => M.cleanPhone('abc'));
  assert.equal(M.memberId('x'), M.memberId('x'));
  assert.notEqual(M.memberId('x'), M.memberId('y'));
});

// ---------------- HTTP flow ----------------
const server = createServer().listen(0);
const base = `http://localhost:${server.address().port}`;
test.after(() => server.close());

class Client {
  constructor() { this.jar = {}; this.csrf = ''; }
  async req(method, url, body, headers = {}) {
    const res = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), Cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie?.() || []) { const [kv, ...attrs] = c.split(';'); const [k, v] = kv.split('='); if (/Max-Age=0/i.test(attrs.join(';'))) delete this.jar[k]; else this.jar[k] = v; }
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  mut(method, url, body, headers = {}) { return this.req(method, url, body, { 'X-CSRF-Token': this.csrf, ...headers }); }
  async signIn(claims = {}) {
    const { data: { nonce } } = await this.req('GET', '/api/auth/nonce');
    const r = await this.req('POST', '/api/auth/google', { credential: token({ nonce, ...claims }) });
    if (r.status === 200) this.csrf = r.data.csrf;
    return r;
  }
}

async function firstForm() { const c = new Client(); return (await c.req('GET', '/api/forms')).data.forms[0].id; }

test('Google sign-in: success, replay blocked, session cookie is HttpOnly, no sub leaked', async () => {
  const c = new Client();
  const { data: { nonce } } = await c.req('GET', '/api/auth/nonce');
  const cred = token({ nonce });
  const ok = await c.req('POST', '/api/auth/google', { credential: cred });
  assert.equal(ok.status, 200);
  assert.ok(ok.data.isNew);
  assert.equal(ok.data.member.verifiedInstitute, false); // no hd claim in this token
  assert.ok(!JSON.stringify(ok.data).includes('g-123'), 'Google account id must never reach the browser');
  assert.match(ok.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(ok.headers.get('set-cookie'), /SameSite=Lax/i);
  const replay = await new Client().req('POST', '/api/auth/google', { credential: cred });
  assert.equal(replay.status, 401, 'a nonce works once');
});
test('sign-in without a server nonce is refused', async () => {
  const r = await new Client().req('POST', '/api/auth/google', { credential: token({ nonce: 'made-up' }) });
  assert.equal(r.status, 401);
});
test('GOOGLE_ALLOWED_HD restricts the domain', async () => {
  process.env.GOOGLE_ALLOWED_HD = 'iitp.ac.in';
  try {
    assert.equal((await new Client().signIn({ sub: 'g-x1', hd: 'gmail.com' })).status, 403);
    const good = await new Client().signIn({ sub: 'g-x2', hd: 'iitp.ac.in' });
    assert.equal(good.status, 200);
    assert.equal(good.data.member.verifiedInstitute, true);
  } finally { delete process.env.GOOGLE_ALLOWED_HD; }
});
test('the development fake login is not available unless explicitly enabled', async () => {
  assert.equal((await new Client().req('POST', '/api/auth/dev', { email: 'a@b.co' })).status, 404);
});

test('a member session can never reach admin routes; admin routes need their own login', async () => {
  const c = new Client(); await c.signIn({ sub: 'g-sep' });
  for (const url of ['/api/admin/state', '/api/admin/members', '/api/admin/users']) assert.equal((await c.req('GET', url)).status, 401, url);
  assert.equal((await c.mut('POST', '/api/admin/login', { username: 'admin', password: 'wrong' }, { Origin: base })).status, 401);
});

test('member writes need the CSRF token and a same-site Origin', async () => {
  const c = new Client(); await c.signIn({ sub: 'g-csrf' });
  assert.equal((await c.req('PUT', '/api/me', { name: 'X' })).status, 403);
  assert.equal((await c.mut('PUT', '/api/me', { name: 'X' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.mut('PUT', '/api/me', { name: 'Xavier' })).status, 200);
});

test('join flow: consent, age gate, draft, one submission per member, edit, export, delete', async () => {
  const fid = await firstForm();
  const c = new Client(); await c.signIn({ sub: 'g-join', email: 'join@iitp.ac.in', hd: 'iitp.ac.in' });
  const info = (await c.req('GET', `/api/me/forms/${fid}`)).data;
  assert.equal(info.prefill.email, 'join@iitp.ac.in');
  const answers = Object.fromEntries(info.form.fields.map(f => [f.id, f.type === 'checkbox' ? (f.options.length ? [f.options[0]] : true) : f.type === 'radio' || f.type === 'select' ? f.options[0] : f.type === 'email' ? 'join@iitp.ac.in' : 'Some answer']));

  // draft saves and comes back
  assert.equal((await c.mut('PUT', `/api/me/forms/${fid}/draft`, { answers, step: 3 })).status, 200);
  const again = (await c.req('GET', `/api/me/forms/${fid}`)).data;
  assert.equal(again.draft.step, 3);
  assert.equal(Object.keys(again.draft.answers).length, info.form.fields.length);
  assert.equal((await c.mut('PUT', `/api/me/forms/${fid}/draft`, { answers: { zzz: 'junk' }, step: 9999 })).status, 200);
  assert.equal((await c.req('GET', `/api/me/forms/${fid}`)).data.draft.step, 200, 'step is clamped and unknown keys dropped');

  const submit = body => c.mut('POST', `/api/me/forms/${fid}/submit`, { answers, profile: { name: 'Join Member' }, ...body });
  assert.equal((await submit({ consent: false, ageConfirmed: true })).status, 400, 'consent required');
  assert.equal((await submit({ consent: true })).status, 400, 'age confirmation required when no DOB');
  assert.equal((await submit({ consent: true, profile: { name: 'Kid', dob: '2015-01-01' } })).status, 403, 'under-age blocked');
  const first = await submit({ consent: true, ageConfirmed: true });
  assert.equal(first.status, 200); assert.equal(first.data.edited, false);
  const second = await submit({ consent: true, ageConfirmed: true });
  assert.equal(second.data.edited, true);

  // exactly one stored row, linked to the member, and the draft is gone
  const { getStore } = require('../lib/store');
  const rows = (await getStore().listResponses(fid)).filter(r => r.data._m?.id === M.memberId('g-join'));
  assert.equal(rows.length, 1);
  assert.equal((await c.req('GET', `/api/me/forms/${fid}`)).data.draft, null);
  const me = (await c.req('GET', '/api/me')).data;
  assert.equal(me.submissions.length, 1);
  assert.equal(me.member.consent.notice, M.NOTICE_VERSION);

  // export has the data and no Google id
  const ex = (await c.req('GET', '/api/me/export')).data;
  assert.equal(ex.submissions.length, 1);
  assert.ok(!('sub' in ex.account));

  // delete removes everything
  assert.equal((await c.mut('DELETE', '/api/me', {})).status, 400, 'needs explicit confirm');
  assert.equal((await c.mut('DELETE', '/api/me', { confirm: true })).status, 200);
  assert.equal((await c.req('GET', '/api/me')).status, 401);
  assert.equal((await getStore().listResponses(fid)).filter(r => r.data._m?.id === M.memberId('g-join')).length, 0);
  assert.equal(await getStore().get('members', M.memberId('g-join')), null);
});

test('admin Members: permission-gated, CSV neutralises formulas, deletion works', async () => {
  const m = new Client(); await m.signIn({ sub: 'g-adm', email: 'adm@iitp.ac.in', name: '=HYPERLINK("http://evil")' });
  const a = new Client();
  const login = await a.req('POST', '/api/admin/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD }, { Origin: base });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  a.csrf = login.data.csrf;
  const list = (await a.req('GET', '/api/admin/members')).data.members;
  const row = list.find(x => x.email === 'adm@iitp.ac.in');
  assert.ok(row);
  const csv = (await a.req('GET', '/api/admin/members.csv')).data;
  assert.ok(csv.includes(`"'=HYPERLINK`), 'formula injection neutralised');

  // an editor without the members permission is refused
  const mk = await a.mut('POST', '/api/admin/users', { name: 'Ed', username: 'editor1', password: 'Editor-Pass-9876', perms: ['photos'] }, { Origin: base });
  assert.equal(mk.status, 200, JSON.stringify(mk.data));
  const e = new Client();
  assert.equal((await e.req('POST', '/api/admin/login', { username: 'editor1', password: 'Editor-Pass-9876' }, { Origin: base })).status, 200);
  assert.equal((await e.req('GET', '/api/admin/members')).status, 403);

  assert.equal((await a.mut('DELETE', `/api/admin/members/${row.id}`, undefined, { Origin: base })).status, 200);
  assert.equal((await a.req('GET', '/api/admin/members')).data.members.some(x => x.id === row.id), false);
});

test('admin attaches photos to an earlier event, public API serves them, and delete cleans up blobs', async () => {
  const a = new Client();
  const login = await a.req('POST', '/api/admin/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD }, { Origin: base });
  assert.equal(login.status, 200);
  a.csrf = login.data.csrf;

  // Tiny valid 1x1 PNG
  const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const up = await a.mut('POST', '/api/admin/upload', { dataUrl: pngDataUrl }, { Origin: base });
  assert.equal(up.status, 200);
  assert.match(up.data.src, /^\/photo\/[a-f0-9]{12}$/);

  const created = await a.mut('POST', '/api/admin/events', {
    title: 'Past Fest Night',
    start: '2025-12-15T18:00',
    end: '2025-12-15T21:00',
    venue: 'Main Stage',
    photos: [{ src: up.data.src, caption: 'Stage crowd' }, { src: '/img/music-guitar.webp', caption: 'Encore' }],
  }, { Origin: base });
  assert.equal(created.status, 200);

  const pub = await new Client().req('GET', '/api/events?status=earlier');
  const found = pub.data.events.find(e => e.id === created.data.id);
  assert.ok(found, 'earlier event visible publicly');
  assert.equal(found.photos.length, 2);
  assert.equal(found.photos[0].caption, 'Stage crowd');

  assert.equal((await new Client().req('GET', up.data.src)).status, 200, 'uploaded event photo served');

  assert.equal((await a.mut('DELETE', `/api/admin/events/${created.data.id}`, undefined, { Origin: base })).status, 200);
  assert.equal((await new Client().req('GET', up.data.src)).status, 404, 'uploaded event photo released on delete');
});

test('admin 2FA (TOTP): setup, enable, login challenge, replay blocked, disable', async () => {
  const a = new Client();
  const login = await a.req('POST', '/api/admin/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD }, { Origin: base });
  assert.equal(login.status, 200);
  a.csrf = login.data.csrf;

  const setup = await a.mut('POST', '/api/admin/me/totp/setup', {}, { Origin: base });
  assert.equal(setup.status, 200);
  const { secret } = setup.data;
  const t0 = Date.now();
  const c0 = TOTP.totpCode(secret, t0 - 30_000).code; // step S-1 (within window=1)
  const c1 = TOTP.totpCode(secret, t0).code;          // step S
  const c2 = TOTP.totpCode(secret, t0 + 30_000).code; // step S+1 (within window=1)

  const enabled = await a.mut('POST', '/api/admin/me/totp/enable', { code: c0 }, { Origin: base });
  assert.equal(enabled.status, 200);
  a.csrf = enabled.data.csrf;

  const b = new Client();
  const noCode = await b.req('POST', '/api/admin/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD }, { Origin: base });
  assert.equal(noCode.status, 401);
  assert.equal(noCode.data.requiresTotp, true);

  // c0 was already used for enable (step S-1 <= S-1) -> replay blocked
  const replay0 = await b.req('POST', '/api/admin/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD, totp: c0 }, { Origin: base });
  assert.equal(replay0.status, 401);

  // step S succeeds
  const ok = await b.req('POST', '/api/admin/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD, totp: c1 }, { Origin: base });
  assert.equal(ok.status, 200);
  b.csrf = ok.data.csrf;

  // step S replay blocked
  const replay1 = await new Client().req('POST', '/api/admin/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD, totp: c1 }, { Origin: base });
  assert.equal(replay1.status, 401);

  // step S+1 disables 2FA
  const dis = await b.mut('POST', '/api/admin/me/totp/disable', { password: process.env.ADMIN_PASSWORD, code: c2 }, { Origin: base });
  assert.equal(dis.status, 200);
});

test('direct unauthenticated event registration & admin video upload with HTTP Range support', async () => {
  const c = new Client();
  const { data: { forms } } = await c.req('GET', '/api/forms');
  const reg = forms.find(f => /Carpe Diem/i.test(f.title));
  assert.ok(reg, 'Carpe Diem registration form exists');
  const full = (await c.req('GET', `/api/forms/${reg.id}`)).data;
  const payload = Object.fromEntries(full.fields.map(f => [f.id,
    f.type === 'checkbox' ? [f.options[0]] : f.type === 'radio' ? f.options[0] : f.type === 'email' ? 'student@iitp.ac.in' : f.type === 'tel' ? '+919876543210' : 'Test Entry',
  ]));
  const sub = await c.req('POST', `/api/forms/${reg.id}/submit`, payload, { Origin: base });
  assert.equal(sub.status, 200);
  assert.equal(sub.data.ok, true);

  // Admin uploads an MP4 video clip + external URL video and checks Range streaming
  const a = new Client();
  const login = await a.req('POST', '/api/admin/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD }, { Origin: base });
  assert.equal(login.status, 200);
  a.csrf = login.data.csrf;

  const mp4Buf = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 1, 2, 3, 4]);
  const mp4DataUrl = 'data:video/mp4;base64,' + mp4Buf.toString('base64');
  const up = await a.mut('POST', '/api/admin/upload', { dataUrl: mp4DataUrl }, { Origin: base });
  assert.equal(up.status, 200);
  assert.equal(up.data.kind, 'video');

  const rawRes = await fetch(base + up.data.src, { headers: { Range: 'bytes=0-7' } });
  assert.equal(rawRes.status, 206);
  assert.equal(rawRes.headers.get('content-range'), `bytes 0-7/${mp4Buf.length}`);
  assert.equal((await rawRes.arrayBuffer()).byteLength, 8);

  const addExt = await a.mut('POST', '/api/admin/photos', { url: 'https://cdn.example.com/clip.mp4', kind: 'video', caption: 'External clip', category: 'Videos' }, { Origin: base });
  assert.equal(addExt.status, 200);
  const gal = await new Client().req('GET', '/api/gallery');
  assert.ok(gal.data.photos.some(p => p.src === 'https://cdn.example.com/clip.mp4' && p.kind === 'video'));
});

test('site & fests API: public read, admin site edit, fest CRUD, and event fest filtering', async () => {
  const pub = new Client();
  const s0 = await pub.req('GET', '/api/site');
  assert.equal(s0.status, 200);
  assert.equal(s0.data.site.orgName, 'The Cultural Section');
  assert.ok(s0.data.fests.some(f => f.slug === 'carpe-diem'), 'carpe-diem fest is pre-seeded');

  const cd = await pub.req('GET', '/api/fests/carpe-diem');
  assert.equal(cd.status, 200);
  assert.equal(cd.data.fest.slug, 'carpe-diem');
  assert.ok(cd.data.events.length >= 12);

  // Unauthenticated admin site/fest edits rejected
  assert.equal((await pub.mut('PUT', '/api/admin/site', { orgName: 'Hack' }, { Origin: base })).status, 401);

  const a = new Client();
  const login = await a.req('POST', '/api/admin/login', { username: process.env.ADMIN_USER || 'admin', password: process.env.ADMIN_PASSWORD }, { Origin: base });
  assert.equal(login.status, 200);
  a.csrf = login.data.csrf;

  // Update homepage tagline & check /api/home reflects it
  const upSite = await a.mut('PUT', '/api/admin/site', { ...s0.data.site, heroTagline: 'Updated Cultural Tagline' }, { Origin: base });
  assert.equal(upSite.status, 200);
  assert.equal((await pub.req('GET', '/api/home')).data.site.heroTagline, 'Updated Cultural Tagline');

  // Create a future fest, attach an event to it, verify filtering, then delete
  const mkFest = await a.mut('POST', '/api/admin/fests', { name: 'Monsoon Gala', slug: 'monsoon-gala', datesLabel: 'Aug 2027', active: true }, { Origin: base });
  assert.equal(mkFest.status, 200);
  const mkEv = await a.mut('POST', '/api/admin/events', { title: 'Rain Raga', start: '2027-08-15T18:00', fest: 'monsoon-gala' }, { Origin: base });
  assert.equal(mkEv.status, 200);

  const festView = await pub.req('GET', '/api/fests/monsoon-gala');
  assert.equal(festView.status, 200);
  assert.equal(festView.data.events.length, 1);
  assert.equal(festView.data.events[0].title, 'Rain Raga');

  const festFilter = await pub.req('GET', '/api/events?fest=monsoon-gala');
  assert.equal(festFilter.data.events.length, 1);

  assert.equal((await a.mut('DELETE', `/api/admin/fests/${mkFest.data.id}`, undefined, { Origin: base })).status, 200);
  assert.equal((await pub.req('GET', '/api/fests/monsoon-gala')).status, 404);
  // Rain Raga becomes a standalone club event instead of breaking
  const gen = await pub.req('GET', '/api/events?fest=general');
  assert.ok(gen.data.events.some(e => e.title === 'Rain Raga' && e.fest === ''));
});
