'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { computedStatus, present, sortEvents, toMs } = require('../lib/events');
const { checkNewPassword, httpsUrl, imageSrc, cleanTeam } = require('../lib/validate');
const { sheetCell } = require('../lib/sheets');
const { hashPassword, checkPassword, checkOrigin, safeEq } = require('../lib/auth');
const { CSP } = require('../lib/http');
const { checkCsp, frontMatter } = require('../scripts/build');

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
  assert.equal(imageSrc('/photo/0123456789ab'), '/photo/0123456789ab');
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
});

test('build output passes and has every page', () => {
  const { build } = require('../scripts/build');
  assert.ok(build() >= 14);
  const dist = path.join(__dirname, '..', 'dist');
  for (const f of ['index.html', 'about.html', 'gallery.html', 'teams.html', 'events.html', 'code-of-conduct.html', 'join.html', 'me.html', 'privacy.html', 'console.html',
    'events/upcoming.html', 'events/ongoing.html', 'events/earlier.html']) assert.ok(fs.existsSync(path.join(dist, f)), f);
  assert.match(fs.readFileSync(path.join(dist, 'console.html'), 'utf8'), /noindex/);
});
