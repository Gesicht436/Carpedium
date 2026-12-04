#!/usr/bin/env node
// One-off idempotent importer for the Carpe Diem 2026 festival schedule.
// Usage:
//   node scripts/seed-carpe-diem.js             # writes to local ./data (or DATABASE_URL if set)
//   DATABASE_URL=... node scripts/seed-carpe-diem.js
//   node scripts/seed-carpe-diem.js --dry-run   # prints what would be added/skipped without writing
//   node scripts/seed-carpe-diem.js --force     # overwrites matching Carpe Diem events with canonical defaults
'use strict';
const { getStore } = require('../lib/store');
const { carpeEvents } = require('../lib/carpe-events');

async function seedCarpeDiem(store, { dryRun = false, force = false } = {}) {
  const [existing, forms] = await Promise.all([store.list('events'), store.list('forms')]);
  const regForm = forms.find(f => /carpe diem/i.test(f.title)) || forms[0];
  const byId = new Map(existing.map(e => [e.id, e]));
  const byKey = new Map(existing.map(e => [`${e.title.toLowerCase()}|${e.start.slice(0, 10)}`, e]));

  let added = 0, updated = 0, skipped = 0;
  for (const ev of carpeEvents(undefined, regForm?.id || '')) {
    const match = byId.get(ev.id) || byKey.get(`${ev.title.toLowerCase()}|${ev.start.slice(0, 10)}`);
    if (match && !force) {
      skipped++;
      continue;
    }
    const doc = match ? { ...ev, id: match.id, createdAt: match.createdAt, formId: match.formId || ev.formId, photos: match.photos?.length ? match.photos : ev.photos } : ev;
    if (!dryRun) await store.put('events', doc);
    if (match) updated++;
    else added++;
  }
  return { added, updated, skipped, total: carpeEvents().length };
}

if (require.main === module) {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const force = args.has('--force');
  const store = getStore();
  if (store.kind === 'none') {
    console.error('No database configured.');
    process.exit(1);
  }
  seedCarpeDiem(store, { dryRun, force })
    .then(r => {
      console.log(`Carpe Diem events (${store.kind}${dryRun ? ', dry-run' : ''}): ${r.added} added, ${r.updated} updated, ${r.skipped} skipped.`);
    })
    .catch(err => {
      console.error('Seed failed:', err.message);
      process.exit(1);
    });
}

module.exports = { seedCarpeDiem };
