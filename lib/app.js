// Cultural Section API. One handler used by both server.js (localhost) and api/index.js (Vercel).
// Routes are declared in a table (method, pattern, options, handler). Admin routes declare the permission they need,
// and the dispatcher enforces login + CSRF + permission before the handler runs, so a route cannot forget to check.
'use strict';
const crypto = require('node:crypto');
const { getStore } = require('./store');
const { HttpError, SECURITY_HEADERS, json, readJson, clientIp, sessionCookie, isProd, isHttps } = require('./http');
const V = require('./validate');
const A = require('./auth');
const { toCsv, pushToSheet, sheetCell } = require('./sheets');
const { seedDocs } = require('./seed');
const SC = require('./site-config');
const E = require('./events');
const G = require('./google');
const M = require('./members');
const TOTP = require('./totp');

const { str, uid, ID_RE, POS_RE, DATE_RE, PERMS } = V;
const RAW = Symbol('raw'); // handler already wrote the response

// ---------- first-run setup (once per process) ----------
let booted;
function boot(store) {
  return (booted ||= (async () => {
    if (await store.isEmpty()) {
      for (const [col, docs] of Object.entries(seedDocs({ demo: store.kind === 'file' }))) for (const d of docs) await store.put(col, d);
    } else if (!(await store.list('fests')).length) {
      const forms = await store.list('forms');
      const regForm = forms.find(f => /carpe diem/i.test(f.title || '')) || forms[0];
      await store.put('fests', { ...SC.DEFAULT_FESTS[0], formId: regForm?.id || '', createdAt: new Date().toISOString() });
    }
    const users = await store.list('users');
    if (!users.length) {
      if (!process.env.ADMIN_PASSWORD && isProd()) console.warn('ADMIN_PASSWORD is not set: admin login stays disabled until it is.');
      await store.put('users', (await A.syncEnvOwner([])) || (await A.bootstrapOwner()));
    } else {
      const changed = await A.syncEnvOwner(users);
      if (changed) await store.put('users', changed);
    }
  })().catch(e => { booted = undefined; throw e; }));
}
/** Tests reuse the module with fresh data directories. */
const resetBoot = () => { booted = undefined; };

// ---------- small helpers ----------
const PUBLIC_CACHE = { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=3600' };
const byOrd = (a, b) => (a.ord ?? 0) - (b.ord ?? 0);
const minOrd = list => list.reduce((m, d) => Math.min(m, d.ord ?? 0), 0) - 1; // "put it first"
const publicForm = ({ exportKey, sheetWebhook, sheetStatus, ...f }) => f;
const envTotp = () => String(process.env.ADMIN_TOTP_SECRET || '').trim();
const userTotpSecret = u => u.totpSecret || (u.envOwner ? envTotp() : '');
const safeUser = u => ({ id: u.id, name: u.name, username: u.username, perms: u.perms, totpEnabled: !!userTotpSecret(u), totpFromEnv: !u.totpSecret && !!(u.envOwner && envTotp()) });
const activeForms = async store => (await store.list('forms')).filter(f => f.active).sort(byOrd);
const presentEvents = async store => E.sortEvents((await store.list('events')).map(e => E.present(e)));
const allFests = async store => (await store.list('fests')).map(SC.resolveFest).sort(byOrd);
const currentSite = async (store, forms) => SC.resolveSite(await store.get('site', 'main'), forms || (await store.list('forms')));

/** Decode a data: URL, verify the real file type from its bytes and store it. Returns { src, kind }. */
async function saveMedia(store, dataUrl) {
  const m = /^data:(?:image\/(?:png|jpeg|webp|gif)|video\/(?:mp4|webm));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw new HttpError(400, 'Only PNG, JPG, WEBP, GIF images or MP4/WebM videos');
  const buf = Buffer.from(m[1], 'base64');
  const media = V.sniffMedia(buf);
  if (!media) throw new HttpError(400, 'That file is not a valid image or video');
  const src = await store.putPhoto(uid(), media.mime, buf);
  return { src, kind: media.kind };
}
/** Delete uploaded image bytes that no document refers to any more. Bundled /img/ files are never touched. */
async function release(store, ...srcs) {
  for (const s of new Set(srcs)) { const id = V.photoId(s); if (id) await store.delPhoto(id); }
}

// ---------- routing ----------
const routes = [];
function on(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/\./g, '\\.').replace(/:(\w+)/g, (_, k) => { keys.push(k); return k === 'slug' ? '([a-z0-9-]+)' : '([a-f0-9]{12})'; }) + '$');
  routes.push({ method, re, keys, handler, ...opts });
}
const admin = (method, pattern, perm, handler) => on(method, pattern, handler, { admin: true, perm });
const member = (method, pattern, handler, opts = {}) => on(method, pattern, handler, { member: true, ...opts });
const devLoginOn = () => process.env.DEV_FAKE_LOGIN === '1' && !isProd(); // local development only; impossible on Vercel / production

async function dispatch(req, res) {
  const url = new URL(req.url, 'http://local');
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  let hit, anyPath = false;
  for (const r of routes) {
    const m = r.re.exec(url.pathname);
    if (!m) continue;
    anyPath = true;
    if (r.method === method) { hit = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]])) }; break; }
  }
  if (!hit) throw new HttpError(anyPath ? 405 : 404, anyPath ? 'Method not allowed' : 'Not found');

  const store = getStore();
  await boot(store);
  const ctx = { req, res, url, store, params: hit.params, body: limit => readJson(req, limit) };

  if (method !== 'GET') A.checkOrigin(req);
  if (hit.r.admin) {
    const auth = await A.sessionFromRequest(store, req);
    if (!auth) throw new HttpError(401, 'Please log in again');
    if (method !== 'GET' && !A.csrfOk(auth.session, req)) throw new HttpError(403, 'Session check failed — reload the page');
    const need = [].concat(hit.r.perm || []);
    if (need.length && !need.some(p => auth.user.perms.includes(p))) throw new HttpError(403, 'Your role does not allow this');
    Object.assign(ctx, auth);
  }
  if (hit.r.member) {
    const auth = await M.memberFromRequest(store, req);
    if (!auth) throw new HttpError(401, 'Please sign in');
    if (method !== 'GET' && !M.memberCsrfOk(auth.session, req)) throw new HttpError(403, 'Session check failed — reload the page');
    Object.assign(ctx, { member: auth.member, msession: auth.session });
  }
  const out = await hit.r.handler(ctx);
  if (out === RAW) return;
  json(res, 200, out ?? { ok: true }, hit.r.cache || {});
}

// =====================================================================================================
// Public API
// =====================================================================================================
on('GET', '/api/site', async ({ store }) => {
  const [forms, fests] = await Promise.all([activeForms(store), allFests(store)]);
  return { site: await currentSite(store, forms), fests: fests.filter(f => f.active) };
}, { cache: PUBLIC_CACHE });

on('GET', '/api/fests/:slug', async ({ store, params }) => {
  const [fests, events] = await Promise.all([allFests(store), presentEvents(store)]);
  const fest = fests.find(f => f.slug === params.slug && f.active);
  if (!fest) throw new HttpError(404, 'Festival not found');
  return { fest, events: events.filter(e => e.fest === fest.slug) };
}, { cache: PUBLIC_CACHE });

on('GET', '/api/home', async ({ store }) => {
  const [announcements, photos, events, teams, forms, fests] = await Promise.all([
    store.list('announcements'), store.list('photos'), presentEvents(store), store.list('teams'), activeForms(store), allFests(store),
  ]);
  const site = await currentSite(store, forms);
  return {
    site,
    fests: fests.filter(f => f.active),
    announcements: announcements.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4),
    photos: photos.sort(byOrd).slice(0, 7),
    events: events.filter(e => e.status !== 'earlier').slice(0, 6),
    forms: forms.map(f => ({ id: f.id, title: f.title, description: f.description, questions: f.fields.length })),
    counts: {
      events: events.length, photos: photos.length, teams: teams.length,
      members: teams.reduce((n, t) => n + t.members.length, 0),
    },
    teams: teams.sort(byOrd).map(t => ({ id: t.id, name: t.name, tagline: t.tagline, accent: t.accent, count: t.members.length })),
  };
}, { cache: PUBLIC_CACHE });

on('GET', '/api/gallery', async ({ store }) => ({
  photos: (await store.list('photos')).sort(byOrd).map(p => ({ ...p, kind: V.mediaKind(p.src, p.kind) })),
}), { cache: PUBLIC_CACHE });
on('GET', '/api/events', async ({ store, url }) => {
  const status = url.searchParams.get('status');
  const fest = str(url.searchParams.get('fest'), 40).toLowerCase();
  const all = await presentEvents(store);
  const byFest = fest ? all.filter(e => (fest === 'general' ? !e.fest : e.fest === fest)) : all;
  return { events: V.EVENT_STATUSES.includes(status) ? byFest.filter(e => e.status === status) : byFest };
}, { cache: PUBLIC_CACHE });
on('GET', '/api/teams', async ({ store }) => ({ teams: (await store.list('teams')).sort(byOrd) }), { cache: PUBLIC_CACHE });

on('GET', '/api/forms', async ({ store }) => ({
  forms: (await activeForms(store)).map(f => ({ id: f.id, title: f.title, description: f.description, questions: f.fields.length })),
}), { cache: PUBLIC_CACHE });

on('GET', '/api/forms/:id', async ({ store, params }) => {
  const form = await store.get('forms', params.id);
  if (!form || !form.active) throw new HttpError(404, 'This form is closed or does not exist');
  return publicForm(form);
});

on('POST', '/api/forms/:id/submit', async ({ store, req, params, body }) => {
  const form = await store.get('forms', params.id);
  if (!form || !form.active) throw new HttpError(404, 'This form is closed');
  // Campus networks share one IP, so the limit is generous; it only stops scripted floods.
  if (!(await A.allow(store, 'submit:' + A.ipKey(clientIp(req)), 40, 10 * 60 * 1000))) throw new HttpError(429, 'Too many submissions from your network. Please try again in a few minutes.');
  const row = { id: uid(), at: new Date().toISOString(), data: V.cleanSubmission(form, await body(2e5)) };
  await store.addResponse(form.id, row);
  await pushToSheet(store, form, [row]); // never blocks the saved response: errors only update the status
  return { ok: true, thanks: form.thanks };
});

on('GET', '/photo/:id', async ({ store, req, res, params }) => {
  const photo = await store.getPhoto(params.id);
  if (!photo) throw new HttpError(404, 'Not found');
  const total = photo.buf.length;
  const baseHeaders = {
    'Content-Type': photo.mime, 'Cache-Control': 'public, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
    ...SECURITY_HEADERS, 'Content-Security-Policy': "default-src 'none'; sandbox",
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] !== '' || range[2] !== '')) {
    const start = range[1] === '' ? Math.max(0, total - Number(range[2])) : Number(range[1]);
    const end = range[2] === '' ? total - 1 : Math.min(total - 1, Number(range[2]));
    if (start > end || start >= total) {
      res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${total}` });
      res.end();
      return RAW;
    }
    res.writeHead(206, { ...baseHeaders, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': String(end - start + 1) });
    res.end(req.method === 'HEAD' ? undefined : photo.buf.subarray(start, end + 1));
    return RAW;
  }
  res.writeHead(200, { ...baseHeaders, 'Content-Length': String(total) });
  res.end(req.method === 'HEAD' ? undefined : photo.buf);
  return RAW;
});

// Live CSV link — Excel (Data → From Web) and Google Sheets (=IMPORTDATA).
on('GET', '/export/:id.csv', async ({ store, res, url, params }) => {
  const form = await store.get('forms', params.id);
  if (!form || !A.safeEq(url.searchParams.get('key') || '', form.exportKey)) throw new HttpError(404, 'Not found');
  const name = form.title.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'responses';
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"`,
    'Cache-Control': 'no-store', ...SECURITY_HEADERS,
  });
  res.end(toCsv(form, await store.listResponses(form.id)));
  return RAW;
});


// =====================================================================================================
// Members: Google sign-in, profile, join flow (drafts + one submission per member)
// =====================================================================================================
const redirect = (res, to) => { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store', ...SECURITY_HEADERS }); res.end(); return RAW; };
const siteBase = req => (process.env.SITE_URL || `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}`).replace(/\/+$/, '');
const retPath = formId => `/join${ID_RE.test(formId || '') ? '?f=' + formId : ''}`;
const withQuery = (path, q) => path + (path.includes('?') ? '&' : '?') + q;

on('GET', '/api/auth/config', async () => {
  const c = G.config();
  return { clientId: c.clientId, dev: devLoginOn(), importEnabled: !!(c.clientId && c.clientSecret), allowedHd: c.allowedHd, minAge: M.minAge(), notice: M.NOTICE_VERSION, contact: str(process.env.CLUB_CONTACT_EMAIL, 120) };
});

on('GET', '/api/auth/nonce', async ({ store, req }) => {
  if (!(await A.allow(store, 'nonce:' + A.ipKey(clientIp(req)), 60, 10 * 60 * 1000))) throw new HttpError(429, 'Too many attempts. Please wait a few minutes.');
  return { nonce: await G.issueNonce(store) };
});

async function startMemberSession(ctx, claims, pictureUrl) {
  const { store, req, res } = ctx;
  const old = await store.get('members', M.memberId(claims.sub));
  let picture;
  if (!old || old.pictureSrc !== pictureUrl) {
    const copied = pictureUrl ? await G.copyAvatar(store, pictureUrl) : '';
    picture = copied || old?.picture || '';
    if (copied && old?.picture && old.picture !== copied) await release(store, old.picture);
  }
  const { member: m, isNew } = await M.upsertFromGoogle(store, claims, picture);
  if (picture !== undefined) { m.pictureSrc = pictureUrl || ''; await store.put('members', m); }
  const { token, session } = await M.createMemberSession(store, m);
  res.setHeader('Set-Cookie', M.memberCookie(req, token, M.ABSOLUTE_MS / 1000));
  return { csrf: session.csrf, member: M.publicMember(m), isNew };
}

on('POST', '/api/auth/google', async ctx => {
  const { store, req, body } = ctx;
  if (!(await A.allow(store, 'gauth:' + A.ipKey(clientIp(req)), 30, 10 * 60 * 1000))) throw new HttpError(429, 'Too many sign-in attempts. Please wait a few minutes.');
  const cfg = G.config();
  const { credential } = await body(10000);
  let claims;
  try { claims = await G.verifyIdToken(credential, { clientId: cfg.clientId }); }
  catch (e) {
    if (e instanceof G.TokenError) throw new HttpError(401, e.message);
    console.error('Google sign-in:', e.message);
    throw new HttpError(502, 'Could not reach Google. Please try again.');
  }
  if (!(await G.consumeNonce(store, claims.nonce))) throw new HttpError(401, 'That sign-in expired or was already used. Please try again.');
  if (cfg.allowedHd && String(claims.hd || '').toLowerCase() !== cfg.allowedHd) throw new HttpError(403, `Please sign in with your @${cfg.allowedHd} Google account.`);
  return startMemberSession(ctx, claims, str(claims.picture, 400));
});

// Development-only stand-in for Google so the flow can be tried without credentials. 404 unless DEV_FAKE_LOGIN=1 and not production.
on('POST', '/api/auth/dev', async ctx => {
  if (!devLoginOn()) throw new HttpError(404, 'Not found');
  const b = await ctx.body();
  const email = str(b.email, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter an email');
  return startMemberSession(ctx, { sub: 'dev:' + email, email, name: str(b.name, 80) || email.split('@')[0], hd: email.endsWith('@iitp.ac.in') ? 'iitp.ac.in' : '' }, '');
});

member('POST', '/api/auth/logout', async ({ store, req, res, msession }) => {
  await store.del('msessions', msession.id);
  res.setHeader('Set-Cookie', M.memberCookie(req, '', 0));
});
member('POST', '/api/me/logout-all', async ({ store, req, res, member: m }) => {
  await M.endMemberSessions(store, m.id);
  res.setHeader('Set-Cookie', M.memberCookie(req, '', 0));
});

const submittedList = async (store, m) => {
  const out = [];
  for (const [formId, at] of Object.entries(m.submitted || {})) { const f = await store.get('forms', formId); if (f) out.push({ formId, title: f.title, at }); }
  return out;
};
member('GET', '/api/me', async ({ store, member: m, msession }) => ({
  csrf: msession.csrf, member: M.publicMember(m), submissions: await submittedList(store, m),
  needsConsent: (m.consents || []).at(-1)?.notice !== M.NOTICE_VERSION,
}));
member('PUT', '/api/me', async ({ store, body, member: m }) => {
  const next = { ...m, ...M.cleanProfile(await body(), m) };
  await store.put('members', next);
  return { member: M.publicMember(next) };
});
member('GET', '/api/me/export', async ({ store, res, member: m }) => {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="my-cultural-section-data.json"', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end(JSON.stringify(await M.exportMember(store, m), null, 2));
  return RAW;
});
member('DELETE', '/api/me', async ({ store, req, res, body, member: m }) => {
  if ((await body()).confirm !== true) throw new HttpError(400, 'Please confirm deletion');
  await M.deleteMember(store, m, src => release(store, src));
  res.setHeader('Set-Cookie', M.memberCookie(req, '', 0));
});

// ---- join flow: draft + submission for one form ----
const prefillOf = m => ({ name: m.name, email: m.email, dob: m.dob && /^\d/.test(m.dob) ? m.dob : '', gender: m.gender || '', phone: m.phone || '' });
async function openForm(store, id) {
  const form = await store.get('forms', id);
  if (!form || !form.active) throw new HttpError(404, 'This form is closed or does not exist');
  return form;
}
async function findSubmission(store, formId, mid) {
  return (await store.listResponses(formId)).find(r => r.data?._m?.id === mid) || null;
}
member('GET', '/api/me/forms/:id', async ({ store, params, member: m }) => {
  const form = await openForm(store, params.id);
  const [draft, sub] = await Promise.all([store.get('drafts', M.draftId(m.id, form.id)), findSubmission(store, form.id, m.id)]);
  const clean = ({ _m, _edited, ...a }) => a;
  return {
    form: publicForm(form), prefill: prefillOf(m), minAge: M.minAge(),
    draft: draft ? { answers: draft.answers, step: draft.step, at: draft.at } : null,
    submission: sub ? { at: sub.at, answers: clean(sub.data) } : null,
  };
});
member('PUT', '/api/me/forms/:id/draft', async ({ store, params, body, member: m }) => {
  const form = await openForm(store, params.id);
  if (!(await A.allow(store, 'draft:' + m.id, 400, 10 * 60 * 1000))) throw new HttpError(429, 'Slow down a little');
  const b = await body(6e4);
  const answers = {};
  for (const f of form.fields) {
    const v = b.answers?.[f.id];
    answers[f.id] = f.type === 'checkbox' && f.options.length ? (Array.isArray(v) ? v.map(o => str(o, 200)).filter(o => f.options.includes(o)) : []) : f.type === 'checkbox' ? v === true : str(v, 2000);
  }
  const step = Math.max(0, Math.min(200, Number.parseInt(b.step, 10) || 0));
  await store.purgeExpired('drafts', Date.now());
  await store.put('drafts', { id: M.draftId(m.id, form.id), mid: m.id, formId: form.id, answers, step, at: new Date().toISOString(), exp: Date.now() + 90 * 24 * 3600 * 1000 });
});
member('POST', '/api/me/forms/:id/submit', async ({ store, params, body, member: m }) => {
  const form = await openForm(store, params.id);
  if (!(await A.allow(store, 'msubmit:' + m.id, 20, 10 * 60 * 1000))) throw new HttpError(429, 'Too many submissions. Please wait a few minutes.');
  const b = await body(2e5);
  if (b.consent !== true) throw new HttpError(400, 'Please accept the privacy notice to continue');
  const profile = M.cleanProfile(b.profile || {}, m);
  const age = M.ageOn(profile.dob);
  if (age !== null && age < M.minAge()) throw new HttpError(403, `Membership is open to people aged ${M.minAge()} and over.`);
  if (age === null && b.ageConfirmed !== true) throw new HttpError(400, `Please confirm that you are ${M.minAge()} or older`);
  const data = V.cleanSubmission(form, b.answers || {});
  data._m = { id: m.id, name: profile.name, email: m.email };
  const old = await findSubmission(store, form.id, m.id);
  const at = new Date().toISOString();
  if (old) { data._edited = at; await store.delResponse(form.id, old.id); }
  const row = { id: old?.id || uid(), at: old?.at || at, data };
  await store.addResponse(form.id, row);
  if (!old) await pushToSheet(store, form, [row]);
  const consents = [...(m.consents || []), { notice: M.NOTICE_VERSION, at, form: form.id, ageConfirmed: age === null }].slice(-20);
  await store.put('members', { ...m, ...profile, consents, submitted: { ...(m.submitted || {}), [form.id]: at } });
  await store.del('drafts', M.draftId(m.id, form.id));
  return { ok: true, edited: !!old, thanks: form.thanks };
});

// ---- tier 2: optional import of birthday / gender / phone from Google (sensitive scopes, explicit button) ----
member('GET', '/api/me/import-url', async ({ store, req, url, member: m }) => {
  const c = G.config();
  if (!c.clientId || !c.clientSecret) throw new HttpError(503, 'Importing from Google is not set up yet');
  const want = (url.searchParams.get('want') || 'birthday,gender,phone').split(',').filter(k => G.SCOPES[k]);
  if (!want.length) throw new HttpError(400, 'Nothing to import');
  const { verifier, challenge } = G.pkcePair();
  const state = await G.issueNonce(store, { mid: m.id, verifier, ret: retPath(url.searchParams.get('f')) });
  return { url: G.authUrl({ clientId: c.clientId, redirectUri: siteBase(req) + '/api/auth/google/callback', state, challenge, want }) };
});
on('GET', '/api/auth/google/callback', async ({ store, req, res, url }) => {
  const st = await G.consumeNonce(store, url.searchParams.get('state'));
  const back = res2 => redirect(res, res2);
  if (!st) return back('/join?import=failed');
  if (url.searchParams.get('error') || !url.searchParams.get('code')) return back(withQuery(st.ret, 'import=denied'));
  const auth = await M.memberFromRequest(store, req);
  if (!auth || auth.member.id !== st.mid) return back(withQuery(st.ret, 'import=failed')); // the browser that started it must be the one that finishes it
  try {
    const tok = await G.exchangeCode({ code: url.searchParams.get('code'), verifier: st.verifier, redirectUri: siteBase(req) + '/api/auth/google/callback' });
    const got = await G.fetchPeople(tok.access_token);
    const next = { ...auth.member };
    const imported = { at: new Date().toISOString() };
    for (const [k, fn] of [['dob', M.cleanDob], ['gender', M.normGender], ['phone', M.cleanPhone]]) {
      try { const v = fn(got[k]); if (v) { next[k] = v; imported[k] = true; } } catch { /* ignore a value we cannot use */ }
    }
    await store.put('members', { ...next, imported });
    return back(withQuery(st.ret, 'import=ok'));
  } catch (e) { console.error('Google import:', e.message); return back(withQuery(st.ret, 'import=failed')); }
});

// =====================================================================================================
// Login / logout
// =====================================================================================================
on('POST', '/api/admin/login', async ({ store, req, res, body }) => {
  const { username, password, totp } = await body();
  const name = str(username, 60).toLowerCase();
  const ip = A.ipKey(clientIp(req)), uk = A.userKey(name);

  const [ipDoc, userDoc] = await Promise.all([A.throttleDoc(store, ip), A.throttleDoc(store, uk)]);
  const locked = [ipDoc && ipDoc.n >= A.LIMITS.ip && ipDoc, userDoc && userDoc.n >= A.LIMITS.user && userDoc].filter(Boolean);
  if (locked.length) {
    const wait = Math.ceil((Math.max(...locked.map(d => d.exp)) - Date.now()) / 1000);
    throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes and try again.', { retryAfter: Math.max(1, wait) });
  }

  const user = (await store.list('users')).find(u => u.username === name);
  const pw = String(password ?? '').slice(0, 200);
  const good = await A.checkPassword(user || A.DUMMY, pw); // same work whether or not the user exists
  if (!user || !good) {
    await A.bump(store, ip); await A.bump(store, uk);
    throw new HttpError(401, 'Wrong username or password');
  }
  const weak = pw === A.DEFAULT_PASSWORD;
  if (weak && isProd()) throw new HttpError(403, 'This account still has the default password. Set ADMIN_PASSWORD in the environment and redeploy, then log in with it.');

  const secret = userTotpSecret(user);
  if (secret) {
    const code = str(totp, 16);
    if (!code) {
      json(res, 401, { error: 'Enter the 6-digit code from your authenticator app.', requiresTotp: true });
      return RAW;
    }
    const v = TOTP.verifyTotp(secret, code, { lastStep: user.totpLastStep ?? null });
    if (!v.ok) {
      await A.bump(store, ip); await A.bump(store, uk);
      json(res, 401, { error: 'Invalid or expired 2FA code.', requiresTotp: true });
      return RAW;
    }
    user.totpLastStep = v.step;
    await store.put('users', user);
  }

  await store.del('throttle', uk);
  const { token, session } = await A.createSession(store, user);
  if (weak) await store.put('sessions', { ...session, weak: true });
  res.setHeader('Set-Cookie', sessionCookie(req, token, A.ABSOLUTE_MS / 1000));
  return { csrf: session.csrf, me: safeUser(user) };
});

admin('POST', '/api/admin/logout', null, async ({ store, req, res, session }) => {
  await store.del('sessions', session.id); // really ends it on the server, not just in the browser
  res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
  return { ok: true };
});

// =====================================================================================================
// Admin: state + account
// =====================================================================================================
admin('GET', '/api/admin/state', null, async ({ store, user, session }) => {
  const canData = user.perms.includes('responses'), canConn = user.perms.includes('connections');
  const [announcements, photos, forms, events, teams, fests, counts] = await Promise.all([
    store.list('announcements'), store.list('photos'), store.list('forms'), presentEvents(store), store.list('teams'), allFests(store), store.counts(),
  ]);
  const site = await currentSite(store, forms);
  return {
    csrf: session.csrf,
    me: { ...safeUser(user), defaultPassword: !!session.weak },
    perms: PERMS,
    site, fests,
    announcements: announcements.sort((a, b) => b.date.localeCompare(a.date)),
    photos: photos.sort(byOrd).map(p => ({ ...p, kind: V.mediaKind(p.src, p.kind) })),
    events, teams: teams.sort(byOrd),
    forms: forms.sort(byOrd).map(f => ({
      ...publicForm(f),
      exportKey: canData || canConn ? f.exportKey : undefined,
      sheetWebhook: canConn ? f.sheetWebhook : undefined,
      sheetStatus: canConn ? f.sheetStatus : undefined,
    })),
    counts,
  };
});

admin('POST', '/api/admin/me/password', null, async ({ store, req, res, body, user, session }) => {
  const b = await body();
  if (!(await A.checkPassword(user, String(b.current || '')))) throw new HttpError(400, 'Current password is wrong');
  V.checkNewPassword(b.password, user.username);
  const next = { ...user, ...(await A.hashPassword(String(b.password))) };
  // envSig is left untouched: the panel password now wins until the ADMIN_USER / ADMIN_PASSWORD pair changes.
  await store.put('users', next);
  await A.endSessions(store, user.id); // every other device is logged out…
  const fresh = await A.createSession(store, next); // …and this one gets a brand-new session id
  res.setHeader('Set-Cookie', sessionCookie(req, fresh.token, A.ABSOLUTE_MS / 1000));
  return { ok: true, csrf: fresh.session.csrf };
});

admin('POST', '/api/admin/me/totp/setup', null, async ({ store, user }) => {
  const secret = TOTP.generateSecret();
  await store.put('users', { ...user, pendingTotp: secret });
  return { secret, uri: TOTP.totpUri({ secret, account: user.username }) };
});

admin('POST', '/api/admin/me/totp/enable', null, async ({ store, req, res, body, user }) => {
  const { code } = await body();
  if (!user.pendingTotp) throw new HttpError(400, 'Start 2FA setup first');
  const v = TOTP.verifyTotp(user.pendingTotp, code);
  if (!v.ok) throw new HttpError(400, 'That 6-digit code did not match. Check your device clock and try again.');
  const { pendingTotp, ...rest } = user;
  const next = { ...rest, totpSecret: pendingTotp, totpLastStep: v.step };
  await store.put('users', next);
  await A.endSessions(store, user.id);
  const fresh = await A.createSession(store, next);
  res.setHeader('Set-Cookie', sessionCookie(req, fresh.token, A.ABSOLUTE_MS / 1000));
  return { ok: true, csrf: fresh.session.csrf };
});

admin('POST', '/api/admin/me/totp/disable', null, async ({ store, body, user }) => {
  const b = await body();
  if (!user.totpSecret) {
    if (user.envOwner && envTotp()) throw new HttpError(400, '2FA is enforced via ADMIN_TOTP_SECRET in the server environment.');
    throw new HttpError(400, '2FA is not enabled on this account');
  }
  if (!(await A.checkPassword(user, String(b.password || '')))) throw new HttpError(400, 'Current password is wrong');
  const v = TOTP.verifyTotp(user.totpSecret, b.code, { lastStep: user.totpLastStep ?? null });
  if (!v.ok) throw new HttpError(400, 'Invalid 2FA code');
  const { totpSecret, pendingTotp, totpLastStep, ...rest } = user;
  await store.put('users', rest);
  return { ok: true };
});

// =====================================================================================================
// Admin: announcements
// =====================================================================================================
const cleanAnnouncement = (b, old = {}) => {
  const title = str(b.title, 200);
  if (!title) throw new HttpError(400, 'Announcement needs a title');
  return { id: old.id || uid(), title, body: str(b.body, 4000), date: DATE_RE.test(b.date) ? b.date : (old.date || new Date().toISOString().slice(0, 10)) };
};
admin('POST', '/api/admin/announcements', 'news', async ({ store, body }) => { await store.put('announcements', cleanAnnouncement(await body())); });
admin('PUT', '/api/admin/announcements/:id', 'news', async ({ store, body, params }) => {
  const old = await store.get('announcements', params.id);
  if (!old) throw new HttpError(404, 'Not found');
  await store.put('announcements', cleanAnnouncement(await body(), old));
});
admin('DELETE', '/api/admin/announcements/:id', 'news', async ({ store, params }) => {
  if (!(await store.del('announcements', params.id))) throw new HttpError(404, 'Not found');
});

// =====================================================================================================
// Admin: images, videos & gallery
// =====================================================================================================
// Vercel allows ~4.5 MB request bodies; images are shrunk client-side and direct video uploads stay under that cap (larger videos can use an HTTPS link).
admin('POST', '/api/admin/upload', ['photos', 'events', 'teams', 'site'], async ({ store, body }) => saveMedia(store, (await body(4.2e6)).dataUrl));

admin('POST', '/api/admin/photos', 'photos', async ({ store, body }) => {
  const b = await body(4.2e6);
  let src = '', kind = b.kind === 'video' ? 'video' : 'image';
  if (b.dataUrl) {
    const saved = await saveMedia(store, b.dataUrl);
    src = saved.src;
    kind = saved.kind;
  } else if (b.url) {
    src = V.httpsUrl(b.url);
    if (!src) throw new HttpError(400, 'Enter a valid https:// media URL');
    kind = V.mediaKind(src, b.kind || 'video');
  } else {
    throw new HttpError(400, 'Choose a file or enter a media URL');
  }
  const all = await store.list('photos');
  await store.put('photos', { id: uid(), src, kind, caption: str(b.caption, 200), category: str(b.category, 40), pos: POS_RE.test(b.pos) ? b.pos : '50% 30%', ord: minOrd(all) });
});
admin('PUT', '/api/admin/photos/:id', 'photos', async ({ store, body, params }) => {
  const p = await store.get('photos', params.id);
  if (!p) throw new HttpError(404, 'Not found');
  const b = await body();
  if ('caption' in b) p.caption = str(b.caption, 200);
  if ('category' in b) p.category = str(b.category, 40);
  if ('kind' in b && (b.kind === 'image' || b.kind === 'video')) p.kind = b.kind;
  if (POS_RE.test(b.pos)) p.pos = b.pos;
  if (b.toFront) p.ord = minOrd(await store.list('photos'));
  await store.put('photos', p);
});
admin('DELETE', '/api/admin/photos/:id', 'photos', async ({ store, params }) => {
  const p = await store.get('photos', params.id);
  if (!p) throw new HttpError(404, 'Not found');
  await store.del('photos', p.id);
  await release(store, p.src);
});

// =====================================================================================================
// Admin: events
// =====================================================================================================
const eventImages = ev => [ev.image, ...(ev.photos || []).map(p => p.src)].filter(Boolean);
admin('POST', '/api/admin/events', 'events', async ({ store, body }) => ({ id: (await store.put('events', V.cleanEvent(await body()))).id }));
admin('PUT', '/api/admin/events/:id', 'events', async ({ store, body, params }) => {
  const old = await store.get('events', params.id);
  if (!old) throw new HttpError(404, 'Event not found');
  const next = V.cleanEvent(await body(), old);
  await store.put('events', next);
  const keep = new Set(eventImages(next));
  await release(store, ...eventImages(old).filter(s => !keep.has(s)));
});
admin('DELETE', '/api/admin/events/:id', 'events', async ({ store, params }) => {
  const old = await store.get('events', params.id);
  if (!old) throw new HttpError(404, 'Event not found');
  await store.del('events', old.id);
  await release(store, ...eventImages(old));
});


// =====================================================================================================
// Admin: site settings & fests
// =====================================================================================================
admin('PUT', '/api/admin/site', 'site', async ({ store, body }) => {
  const old = (await store.get('site', 'main')) || {};
  const next = V.cleanSite(await body(), old);
  await store.put('site', next);
  return { site: await currentSite(store) };
});

admin('POST', '/api/admin/fests', 'site', async ({ store, body }) => {
  const existing = await store.list('fests');
  const next = V.cleanFest({ ...(await body()), ord: existing.length ? Math.max(...existing.map(f => f.ord ?? 0)) + 1 : 0 });
  if (existing.some(f => f.slug === next.slug)) throw new HttpError(400, 'Another fest already uses that URL slug');
  if (next.featured) {
    for (const f of existing) if (f.featured) await store.put('fests', { ...f, featured: false });
    const siteOld = (await store.get('site', 'main')) || {};
    await store.put('site', V.cleanSite({ ...SC.DEFAULT_SITE, ...siteOld, featuredFestSlug: next.slug }, siteOld));
  }
  await store.put('fests', next);
  return { id: next.id, fest: next };
});

admin('PUT', '/api/admin/fests/:id', 'site', async ({ store, body, params }) => {
  const old = await store.get('fests', params.id);
  if (!old) throw new HttpError(404, 'Fest not found');
  const existing = await store.list('fests');
  const next = V.cleanFest(await body(), old);
  if (existing.some(f => f.id !== old.id && f.slug === next.slug)) throw new HttpError(400, 'Another fest already uses that URL slug');
  if (next.featured) {
    for (const f of existing) if (f.id !== old.id && f.featured) await store.put('fests', { ...f, featured: false });
    const siteOld = (await store.get('site', 'main')) || {};
    await store.put('site', V.cleanSite({ ...SC.DEFAULT_SITE, ...siteOld, featuredFestSlug: next.slug }, siteOld));
  }
  await store.put('fests', next);
  if (old.slug !== next.slug) {
    for (const ev of await store.list('events')) if (ev.fest === old.slug) await store.put('events', { ...ev, fest: next.slug });
  }
  if (old.banner && old.banner !== next.banner) await release(store, old.banner);
  return { fest: next };
});

admin('DELETE', '/api/admin/fests/:id', 'site', async ({ store, params }) => {
  const old = await store.get('fests', params.id);
  if (!old) throw new HttpError(404, 'Fest not found');
  await store.del('fests', old.id);
  for (const ev of await store.list('events')) if (ev.fest === old.slug) await store.put('events', { ...ev, fest: '' });
  const siteOld = await store.get('site', 'main');
  if (siteOld?.featuredFestSlug === old.slug) await store.put('site', { ...siteOld, featuredFestSlug: '' });
  if (old.banner) await release(store, old.banner);
});

// =====================================================================================================
// Admin: teams
// =====================================================================================================
const teamImages = t => t.members.map(m => m.photo);
admin('POST', '/api/admin/teams', 'teams', async ({ store, body }) => {
  const all = await store.list('teams');
  const b = await body(2e5);
  return { id: (await store.put('teams', V.cleanTeam({ ...b, ord: Math.max(0, ...all.map(t => t.ord ?? 0)) + 1 }))).id };
});
admin('PUT', '/api/admin/teams/:id', 'teams', async ({ store, body, params }) => {
  const old = await store.get('teams', params.id);
  if (!old) throw new HttpError(404, 'Team not found');
  const next = V.cleanTeam(await body(2e5), old);
  await store.put('teams', next);
  const keep = new Set(teamImages(next));
  await release(store, ...teamImages(old).filter(s => !keep.has(s)));
});
admin('DELETE', '/api/admin/teams/:id', 'teams', async ({ store, params }) => {
  const old = await store.get('teams', params.id);
  if (!old) throw new HttpError(404, 'Team not found');
  await store.del('teams', old.id);
  await release(store, ...teamImages(old));
});
// Move a team up/down: swap its position with the neighbour.
admin('POST', '/api/admin/teams/:id/move', 'teams', async ({ store, body, params }) => {
  const dir = (await body()).dir === -1 ? -1 : 1;
  const all = (await store.list('teams')).sort(byOrd);
  const i = all.findIndex(t => t.id === params.id), j = i + dir;
  if (i < 0) throw new HttpError(404, 'Team not found');
  if (j < 0 || j >= all.length) return;
  [all[i].ord, all[j].ord] = [all[j].ord, all[i].ord];
  if (all[i].ord === all[j].ord) all[j].ord += dir; // equal ords from older data: force a distinct order
  await store.put('teams', all[i]); await store.put('teams', all[j]);
});

// =====================================================================================================
// Admin: forms, responses, connections
// =====================================================================================================
admin('POST', '/api/admin/forms', 'forms', async ({ store, body }) => ({ id: (await store.put('forms', V.cleanForm(await body()))).id }));
admin('PUT', '/api/admin/forms/:id', 'forms', async ({ store, body, params }) => {
  const old = await store.get('forms', params.id);
  if (!old) throw new HttpError(404, 'Form not found');
  await store.put('forms', V.cleanForm(await body(), old));
});
admin('DELETE', '/api/admin/forms/:id', 'forms', async ({ store, params }) => {
  if (!(await store.del('forms', params.id))) throw new HttpError(404, 'Form not found');
  await store.delFormResponses(params.id);
  for (const e of await store.list('events')) if (e.formId === params.id) await store.put('events', { ...e, formId: '' });
});
admin('GET', '/api/admin/forms/:id/responses', 'responses', async ({ store, params }) => {
  const form = await store.get('forms', params.id);
  if (!form) throw new HttpError(404, 'Form not found');
  return { form: { ...publicForm(form), exportKey: form.exportKey }, responses: await store.listResponses(form.id) };
});
admin('DELETE', '/api/admin/forms/:id/responses/:rid', 'responses', async ({ store, params }) => {
  if (!(await store.delResponse(params.id, params.rid))) throw new HttpError(404, 'Not found');
});

async function connection(ctx, action) {
  const { store, params, body } = ctx;
  const form = await store.get('forms', params.id);
  if (!form) throw new HttpError(404, 'Form not found');
  if (action === 'sheet') {
    const link = str((await body()).url, 500);
    if (link && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(link)) {
      throw new HttpError(400, 'Paste the Web App URL from Apps Script (starts with https://script.google.com/macros/s/ and ends with /exec)');
    }
    const next = { ...form, sheetWebhook: link, sheetStatus: null };
    await store.put('forms', next);
    return link ? pushToSheet(store, next, []) : { ok: true, msg: 'Disconnected' };
  }
  if (action === 'sheet-test') return (await pushToSheet(store, form, [])) || { ok: false, msg: 'Not connected' };
  if (action === 'sheet-sync') return (await pushToSheet(store, form, await store.listResponses(form.id))) || { ok: false, msg: 'Not connected' };
  await store.put('forms', { ...form, exportKey: crypto.randomBytes(16).toString('hex') }); // rotate-key
}
admin('PUT', '/api/admin/forms/:id/sheet', 'connections', ctx => connection(ctx, 'sheet'));
admin('POST', '/api/admin/forms/:id/sheet-test', 'connections', ctx => connection(ctx, 'sheet-test'));
admin('POST', '/api/admin/forms/:id/sheet-sync', 'connections', ctx => connection(ctx, 'sheet-sync'));
admin('POST', '/api/admin/forms/:id/rotate-key', 'connections', ctx => connection(ctx, 'rotate-key'));


// =====================================================================================================
// Admin: members (people who signed in with Google)
// =====================================================================================================
const memberRow = m => ({ id: m.id, name: m.name, email: m.email, hd: m.hd, picture: m.picture, created: m.created, lastLogin: m.lastLogin, submissions: Object.keys(m.submitted || {}).length, consent: (m.consents || []).at(-1)?.at || null });
admin('GET', '/api/admin/members', 'members', async ({ store }) => ({ members: (await store.list('members')).sort((a, b) => b.created.localeCompare(a.created)).map(memberRow) }));
admin('GET', '/api/admin/members.csv', 'members', async ({ store, res }) => {
  const rows = (await store.list('members')).sort((a, b) => a.created.localeCompare(b.created));
  const head = ['Name', 'Email', 'Institute domain', 'Date of birth', 'Gender', 'Phone', 'Joined', 'Last sign-in', 'Forms submitted', 'Privacy notice accepted'];
  const body = rows.map(m => [m.name, m.email, m.hd, m.dob, m.gender, m.phone, m.created.slice(0, 10), (m.lastLogin || '').slice(0, 10), Object.keys(m.submitted || {}).length, (m.consents || []).at(-1)?.at?.slice(0, 10) || ''].map(sheetCell));
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="members.csv"', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end('﻿' + [head, ...body].map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n'));
  return RAW;
});
admin('GET', '/api/admin/members/:id', 'members', async ({ store, params }) => {
  const m = await store.get('members', params.id);
  if (!m) throw new HttpError(404, 'Member not found');
  return { member: { ...M.publicMember(m), lastLogin: m.lastLogin, consents: m.consents || [] }, submissions: await submittedList(store, m) };
});
admin('DELETE', '/api/admin/members/:id', 'members', async ({ store, params }) => {
  const m = await store.get('members', params.id);
  if (!m) throw new HttpError(404, 'Member not found');
  await M.deleteMember(store, m, src => release(store, src));
});

// =====================================================================================================
// Admin: team & roles (people who can log in)
// =====================================================================================================
async function cleanUser(store, b, old) {
  const name = str(b.name, 80);
  const username = str(b.username, 40).toLowerCase();
  if (!name) throw new HttpError(400, 'Name is required');
  if (!/^[a-z0-9._@+-]{3,40}$/.test(username)) throw new HttpError(400, 'Username: 3–40 letters, numbers, dot, dash, underscore or @');
  if ((await store.list('users')).some(u => u.username === username && u.id !== old?.id)) throw new HttpError(400, 'That username is taken');
  const perms = PERMS.filter(x => Array.isArray(b.perms) && b.perms.includes(x));
  if (!perms.length) throw new HttpError(400, 'Give at least one permission');
  const user = { ...(old || { id: uid() }), name, username, perms };
  if (b.password || !old) {
    V.checkNewPassword(b.password, username);
    Object.assign(user, await A.hashPassword(String(b.password)));
  }
  return user;
}
const managers = users => users.filter(u => u.perms.includes('users'));

admin('GET', '/api/admin/users', 'users', async ({ store }) => (await store.list('users')).map(safeUser));
admin('POST', '/api/admin/users', 'users', async ({ store, body }) => { await store.put('users', await cleanUser(store, await body())); });
admin('PUT', '/api/admin/users/:id', 'users', async ({ store, body, params }) => {
  const users = await store.list('users');
  const target = users.find(u => u.id === params.id);
  if (!target) throw new HttpError(404, 'User not found');
  const updated = await cleanUser(store, await body(), target);
  if (managers(users).length === 1 && target.perms.includes('users') && !updated.perms.includes('users')) throw new HttpError(400, 'Keep at least one person who can manage the team');
  await store.put('users', updated);
  await A.endSessions(store, target.id); // role or password changed: make them log in again
});
admin('DELETE', '/api/admin/users/:id', 'users', async ({ store, params, user }) => {
  const users = await store.list('users');
  const target = users.find(u => u.id === params.id);
  if (!target) throw new HttpError(404, 'User not found');
  if (target.id === user.id) throw new HttpError(400, 'You cannot delete your own account');
  if (target.perms.includes('users') && managers(users).length === 1) throw new HttpError(400, 'Keep at least one person who can manage the team');
  await store.del('users', target.id);
  await A.endSessions(store, target.id);
});
admin('POST', '/api/admin/users/:id/reset-totp', 'users', async ({ store, params, user }) => {
  const users = await store.list('users');
  const target = users.find(u => u.id === params.id);
  if (!target) throw new HttpError(404, 'User not found');
  if (target.id === user.id) throw new HttpError(400, 'Disable your own 2FA from My account');
  const { totpSecret, pendingTotp, totpLastStep, ...rest } = target;
  await store.put('users', rest);
  await A.endSessions(store, target.id);
});

// =====================================================================================================
async function handle(req, res) {
  try { await dispatch(req, res); }
  catch (e) {
    if (e instanceof HttpError || e.status) {
      return json(res, e.status, { error: e.message }, e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {});
    }
    console.error(e);
    json(res, 500, { error: 'Server error' });
  }
}

module.exports = { handle, resetBoot };
