'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { computedStatus, present, sortEvents, toMs } = require('../lib/events');
const { checkNewPassword, httpsUrl, imageSrc, sniffMedia, cleanTeam, cleanEvent, cleanSite, cleanFest } = require('../lib/validate');
const { sheetCell } = require('../lib/sheets');
const { hashPassword, checkPassword, checkOrigin, safeEq } = require('../lib/auth');
const { CSP } = require('../lib/http');
const { checkCsp, frontMatter } = require('../scripts/build');
const TOTP = require('../lib/totp');
const { seedCarpeDiem } = require('../scripts/seed-carpe-diem');
const { seedDocs, CARPE_FORM_TITLE } = require('../lib/seed');

test('event status is computed from IST wall-clock dates', () => {
  const now = toMs('2026-12-05T18:30');
  assert.equal(computedStatus({ start: '2026-12-05T19:00' }, now), 'upcoming');
  assert.equal(computedStatus({ start: '2026-12-05T18:00', end: '2026-12-05T20:00' }, now), 'ongoing');
  assert.equal(computedStatus({ start: '2026-12-05T10:00', end: '2026-12-05T12:00' }, now), 'earlier');
  assert.equal(computedStatus({ start: '2026-12-05T17:00' }, now), 'ongoing', 'no end => 2h default');
});

test('manual override wins, auto is still reported', () => {
  const p = present({ start: '2026-01-01T10:00', statusOverride: 'upcoming' }, toMs('2026-06-01T00:00'));
  assert.equal(p.status, 'upcoming');
  assert.equal(p.auto, 'earlier');
});

test('sortEvents: ongoing, upcoming asc, earlier desc', () => {
  const now = toMs('2026-12-05T12:00');
  const mk = (id, start, end) => present({ id, start, end }, now);
  const out = sortEvents([mk('e1', '2026-01-01T10:00', '2026-01-01T11:00'), mk('u2', '2026-12-20T10:00'), mk('o', '2026-12-05T11:00', '2026-12-05T13:00'),
    mk('u1', '2026-12-10T10:00'), mk('e2', '2026-02-01T10:00', '2026-02-01T11:00')]).map(e => e.id);
  assert.deepEqual(out, ['o', 'u1', 'u2', 'e2', 'e1']);
});

test('password policy', () => {
  assert.throws(() => checkNewPassword('short'));
  assert.throws(() => checkNewPassword('password123'));
  assert.throws(() => checkNewPassword('xxadminxx-1234', 'admin'));
  assert.doesNotThrow(() => checkNewPassword('Tr4ins-Run-Late', 'admin'));
});

test('validators reject script URLs and foreign image sources', () => {
  assert.equal(httpsUrl('javascript:alert(1)'), '');
  assert.equal(httpsUrl('https://instagram.com/x'), 'https://instagram.com/x');
  assert.throws(() => imageSrc('https://evil.example/a.png'), /Invalid image/);
  assert.throws(() => imageSrc('/img/../secret.txt'), /Invalid image/);
  assert.equal(imageSrc('/photo/0123456789ab'), '/photo/0123456789ab');
  assert.equal(imageSrc('/img/posters/awaaz-e-mehfil.jpeg'), '/img/posters/awaaz-e-mehfil.jpeg');
  assert.equal(imageSrc('/media/gallery/gallery-video-01.mp4'), '/media/gallery/gallery-video-01.mp4');
  const mp4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
  assert.deepEqual(sniffMedia(mp4), { mime: 'video/mp4', kind: 'video' });
});

test('cleanTeam requires member names and clamps accents', () => {
  assert.throws(() => cleanTeam({ name: 'T', members: [{ name: '' }] }));
  assert.equal(cleanTeam({ name: 'T', accent: 'nope', members: [] }).accent, 'crimson');
});

test('CSV cells neutralise formula injection but keep phone numbers', () => {
  assert.equal(sheetCell('=HYPERLINK("x")'), "'=HYPERLINK(\"x\")");
  assert.equal(sheetCell('@cmd'), "'@cmd");
  assert.equal(sheetCell('+91 98765 43210'), '+91 98765 43210');
});

test('scrypt hashing verifies and rejects', async () => {
  const h = await hashPassword('Correct-Horse-1');
  assert.equal(await checkPassword(h, 'Correct-Horse-1'), true);
  assert.equal(await checkPassword(h, 'wrong'), false);
});

test('origin check: same host ok, cross-site blocked, absent allowed', () => {
  assert.doesNotThrow(() => checkOrigin({ headers: { host: 'a.com', origin: 'https://a.com' } }));
  assert.throws(() => checkOrigin({ headers: { host: 'a.com', origin: 'https://evil.com' } }));
  assert.doesNotThrow(() => checkOrigin({ headers: { host: 'a.com' } }));
  assert.equal(safeEq('abc', 'abc'), true);
  assert.equal(safeEq('abc', 'abd'), false);
});

test('CSP in lib/http.js matches vercel.json', () => {
  const v = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
  const header = v.headers[0].headers.find(h => h.key === 'Content-Security-Policy').value;
  assert.equal(header, CSP);
});

test('build-time CSP guard catches inline code', () => {
  for (const bad of ['<script>1</script>', '<style>a{}</style>', '<p style="x:y">', '<a onclick="x()">'])
    assert.throws(() => checkCsp('t.html', bad), bad);
  assert.doesNotThrow(() => checkCsp('t.html', '<script src="/a.js" defer></script>'));
  assert.deepEqual(frontMatter('---\ntitle: A\n---\nbody').meta, { title: 'A' });
  assert.deepEqual(frontMatter('---\r\ntitle: B\r\n---\r\nbody').meta, { title: 'B' });
});

test('build output passes and has every page, header links and site.json tokens', () => {
  const { build } = require('../scripts/build');
  assert.ok(build() >= 14);
  const dist = path.join(__dirname, '..', 'dist');
  const site = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'site.json'), 'utf8'));
  for (const f of ['index.html', 'carpe-diem.html', 'fest.html', 'about.html', 'gallery.html', 'teams.html', 'events.html', 'code-of-conduct.html', 'join.html', 'me.html', 'privacy.html', 'console.html',
    'events/upcoming.html', 'events/ongoing.html', 'events/earlier.html']) assert.ok(fs.existsSync(path.join(dist, f)), f);
  assert.ok(!fs.existsSync(path.join(dist, 'sponsors.html')), 'sponsors page removed');
  assert.match(fs.readFileSync(path.join(dist, 'console.html'), 'utf8'), /noindex/);

  const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const about = fs.readFileSync(path.join(dist, 'about.html'), 'utf8');
  for (const html of [home, about]) {
    assert.ok(!/\{\{site\./.test(html), 'all site.json tokens substituted');
    assert.ok(html.includes(site.email), 'site.email present');
    assert.ok(html.includes(site.instagram), 'site.instagram present');
    assert.ok(html.includes(site.whatsappChannel), 'site.whatsappChannel present');
    assert.ok(html.includes(site.phone), 'site.phone present in footer');
  }

  for (const link of ['/about', '/carpe-diem', '/events', '/events/upcoming', '/events/ongoing', '/events/earlier', '/gallery', '/teams', '/code-of-conduct', 'id="nav-join"', 'id="nav-me"']) {
    assert.ok(home.includes(link), `header/nav includes ${link}`);
  }
  assert.ok(home.includes('>Join us<'), 'header button shows Join us');
  assert.ok(home.includes('The Cultural Section'), 'homepage is branded for The Cultural Section');
  assert.ok(home.includes('/img/posters/carpe-diem-banner.jpeg'), 'landing page includes Carpe Diem banner');
  assert.ok(home.includes('Roshan') && home.includes('General Secretary, The Cultural Section'));
  assert.ok(home.includes('Week 1') && home.includes('Week 2'));
  const carpe = fs.readFileSync(path.join(dist, 'carpe-diem.html'), 'utf8');
  assert.ok(carpe.includes('Carpe Diem') && carpe.includes('Week 1') && carpe.includes('Week 2') && carpe.includes('The lineup'));
  assert.ok(!/hariom|immersion|bs course/i.test(home), 'home page free of legacy references');
  assert.ok(!/hariom|immersion|bs course|hybrid/i.test(about), 'about page free of legacy references');
  assert.match(about, /href="\/about" aria-current="page"/, 'about nav link marked current');
  const siteJs = fs.readFileSync(path.join(dist, 'js', 'site.js'), 'utf8');
  assert.match(siteJs, /nav-me/, 'site.js keeps #nav-me hidden when login is detached');
  assert.ok(!fs.readFileSync(path.join(dist, 'join.html'), 'utf8').includes('/js/auth.js'), 'join page does not load auth.js');
});

test('cleanEvent validates photos, week, tier, icon and capacity', () => {
  const ev = cleanEvent({
    title: 'Awaaz-e-Mehfil',
    start: '2026-12-12T18:00',
    end: '2026-12-12T21:00',
    week: 'week1',
    tier: 'major',
    icon: 'mic',
    fest: 'carpe-diem',
    teamEvent: false,
    capacity: 150,
    photos: [{ src: '/img/poetry-recital.webp', caption: 'Opening night' }, { src: '/photo/0123456789ab', caption: 'Stage' }],
  });
  assert.equal(ev.photos.length, 2);
  assert.equal(ev.week, 'week1');
  assert.equal(ev.tier, 'major');
  assert.equal(ev.fest, 'carpe-diem');
  assert.equal(present({ start: '2026-12-12T18:00', week: 'week1' }).fest, 'carpe-diem', 'legacy week events default to carpe-diem');
  assert.throws(() => cleanEvent({ title: 'X', start: '2026-12-12T18:00', fest: 'Bad Slug!' }), /Invalid fest slug/);
  assert.equal(ev.capacity, 150);
  assert.throws(() => cleanEvent({ title: 'X', start: '2026-12-12T18:00', photos: [{ src: 'https://evil.example/a.jpg' }] }), /Invalid image/);
  assert.throws(() => cleanEvent({ title: 'X', start: '2026-12-12T18:00', week: 'week3' }), /Invalid festival week/);
});

test('TOTP generates, verifies within window and blocks same-step replay', () => {
  const secret = TOTP.generateSecret();
  const now = 1_765_000_000_000;
  const { code, step } = TOTP.totpCode(secret, now);
  assert.match(code, /^\d{6}$/);
  assert.equal(TOTP.verifyTotp(secret, code, { now }).ok, true);
  assert.equal(TOTP.verifyTotp(secret, code, { now: now + 30_000 }).ok, true, 'window=1 accepts previous step');
  assert.equal(TOTP.verifyTotp(secret, code, { now, lastStep: step }).ok, false, 'same-step replay blocked');
  assert.equal(TOTP.verifyTotp(secret, '000000', { now: now + 600_000 }).ok || TOTP.verifyTotp(secret, 'notnum', { now }).ok, false);
  assert.match(TOTP.totpUri({ secret, account: 'owner' }), /^otpauth:\/\/totp\//);
});

test('seedCarpeDiem imports 12 festival events idempotently', async () => {
  const docs = new Map();
  const fakeStore = {
    async list() { return [...docs.values()]; },
    async put(_c, d) { docs.set(d.id, d); return d; },
  };
  const r1 = await seedCarpeDiem(fakeStore);
  assert.equal(r1.added, 12);
  assert.equal(r1.skipped, 0);
  const r2 = await seedCarpeDiem(fakeStore);
  assert.equal(r2.added, 0);
  assert.equal(r2.skipped, 12);
});

test('seedDocs links Carpe Diem events to registration form and seeds 12 gallery items', () => {
  const docs = seedDocs();
  assert.equal(docs.forms.length, 2);
  assert.equal(docs.forms[0].title, CARPE_FORM_TITLE);
  assert.equal(docs.photos.length, 12);
  assert.equal(docs.photos.filter(p => p.kind === 'video').length, 4);
  assert.equal(docs.events.length, 12);
  assert.equal(docs.teams.length, 0);
  assert.equal(seedDocs({ demo: true }).teams.length, 0);
  assert.ok(docs.events.every(e => e.formId === docs.forms[0].id));
  assert.ok(docs.events.every(e => e.start.endsWith('T18:00') && e.end.endsWith('T21:00')));
});

test('cleanSite and cleanFest validate inputs safely', () => {
  const s = cleanSite({ orgName: 'The Cultural Section', heroTitle: 'The Cultural Section', featuredFestSlug: 'carpe-diem' });
  assert.equal(s.id, 'main');
  assert.equal(s.featuredFestSlug, 'carpe-diem');
  assert.throws(() => cleanSite({ featuredFestSlug: 'bad slug!' }), /Invalid featured fest slug/);
  const f = cleanFest({ name: 'Spring Utsav 2027' });
  assert.equal(f.slug, 'spring-utsav-2027');
  assert.throws(() => cleanFest({ name: 'X', slug: 'general' }), /reserved/);
});
