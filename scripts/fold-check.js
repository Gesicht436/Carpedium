#!/usr/bin/env node
// Above-the-fold + overflow check. Starts the site on a random port with a throw-away data dir, loads every page at four
// realistic viewports (browser chrome already subtracted) and fails when
//   - the first piece of real content starts lower than 60% of the viewport height, or
//   - the page scrolls sideways.
// Needs Playwright (not a project dependency):  npm i -D playwright && npx playwright install chromium
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-fold-'));
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Fold-Check-12345';
process.env.DEV_FAKE_LOGIN = '1';
const { build } = require('../scripts/build');
build();
const { createServer } = require('../server');

let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright is not installed (see header of this file).'); process.exit(2); }

const VIEWPORTS = [['laptop', 1366, 650], ['desktop', 1440, 800], ['tablet', 820, 1100], ['phone', 390, 700]];
const PAGES = ['/', '/about', '/events', '/events/upcoming', '/events/ongoing', '/events/earlier', '/gallery', '/teams', '/code-of-conduct', '/join', '/privacy'];
const CONTENT = '.ev, .member, .team-head, .teams-soon, .gal figure, .rule, .chapter, .join-card, .gate, .doc h2, .nextup, .pill-card, .scroll-banner, .empty';
const LIMIT = 0.6;

(async () => {
  const server = createServer().listen(0);
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const rows = []; let bad = 0;
  for (const [vn, w, hgt] of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt } });
    const page = await ctx.newPage();
    for (const p of PAGES) {
      await page.goto(base + p, { waitUntil: 'load' });
      await page.waitForTimeout(900);
      const m = await page.evaluate(sel => {
        const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const hero = document.querySelector('.page-hero');
        const hdr = document.querySelector('.site-header');
        const els = [...document.querySelectorAll(sel)].filter(vis);
        const first = els.map(e => e.getBoundingClientRect().top + scrollY).filter(t => t > (hero ? hero.getBoundingClientRect().bottom + scrollY - 2 : 0)).sort((a, b) => a - b)[0];
        return { heroBottom: hero ? Math.round(hero.getBoundingClientRect().bottom + scrollY) : 0, header: hdr ? Math.round(hdr.getBoundingClientRect().height) : 0, firstTop: first === undefined ? null : Math.round(first), overflowX: document.documentElement.scrollWidth - innerWidth };
      }, CONTENT);
      const fail = m.overflowX > 1 || m.firstTop === null || m.firstTop > hgt * LIMIT;
      if (fail) bad++;
      rows.push({ viewport: `${vn} ${w}x${hgt}`, page: p, header: m.header, heroBottom: m.heroBottom, firstContentTop: m.firstTop, limit: Math.round(hgt * LIMIT), overflowX: m.overflowX, ok: fail ? 'FAIL' : 'ok' });
    }
    await ctx.close();
  }
  await browser.close(); server.close();
  console.table(rows);
  console.log(bad ? `${bad} check(s) failed` : 'All pages show content inside the first screen with no sideways scroll.');
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
})();
