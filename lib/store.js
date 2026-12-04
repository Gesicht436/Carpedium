// Storage layer. Same interface for both backends:
//   local dev -> data/db.json + data/uploads        (no setup)
//   Vercel    -> Postgres (Neon) via DATABASE_URL / POSTGRES_URL
//
// Data model: named collections of small documents ({ id, ...fields }). Every document is its own row, so two admins
// editing different things at the same moment never overwrite each other (the old single-blob design did).
// Responses and photo bytes live in their own tables/files.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const EXT = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/webm': 'webm',
};
const MIME = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));

/** Convert the pre-redesign single-document shape into collections. Pure, so both backends share it and tests can use it. */
function legacyToCollections(old) {
  const col = (arr = []) => Object.fromEntries(arr.map((d, i) => [d.id, { ...d, ord: i }]));
  return {
    users: col(old.users),
    forms: col(old.forms),
    announcements: col(old.announcements),
    photos: col((old.photos || []).map(p => ({ ...p, src: /^(img|uploads)\//.test(p.src) ? '/' + p.src : p.src }))),
    meta: { secret: { id: 'secret', value: old.secret }, migrated: { id: 'migrated', at: new Date().toISOString() } },
  };
}

function fileStore() {
  const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
  const DB_FILE = path.join(DATA, 'db.json');
  const UPLOADS = path.join(DATA, 'uploads');
  fs.mkdirSync(UPLOADS, { recursive: true });
  let data = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : { cols: {}, responses: {} };

  const write = () => {
    fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(data));
    fs.renameSync(DB_FILE + '.tmp', DB_FILE);
  };
  const col = name => (data.cols[name] ||= {});
  const res = id => (data.responses[id] ||= []);

  if (Array.isArray(data.users)) { // legacy db.json from the single-page version
    const old = data;
    data = { cols: legacyToCollections(old), responses: old.responses || {} };
    const oldUploads = path.join(ROOT, 'public', 'uploads');
    for (const p of Object.values(data.cols.photos)) { // uploaded photos used to be static files; now served by /photo/:id
      const m = /^\/uploads\/(.+)\.(jpg|png|webp|gif)$/.exec(p.src);
      if (!m) continue;
      const from = path.join(oldUploads, `${m[1]}.${m[2]}`);
      if (fs.existsSync(from)) { fs.copyFileSync(from, path.join(UPLOADS, `${m[1]}.${m[2]}`)); p.src = `/photo/${m[1]}`; }
    }
    write();
  }

  return {
    kind: 'file',
    async list(c) { return structuredClone(Object.values(col(c))); },
    async get(c, id) { const d = col(c)[id]; return d ? structuredClone(d) : null; },
    async put(c, doc) { col(c)[doc.id] = structuredClone(doc); write(); return doc; },
    async del(c, id) { const had = id in col(c); delete col(c)[id]; if (had) write(); return had; },
    async purgeExpired(c, now) {
      let n = 0;
      for (const [id, d] of Object.entries(col(c))) if (d.exp < now) { delete col(c)[id]; n++; }
      if (n) write();
    },
    async isEmpty() { return !Object.keys(data.cols).length; },

    async listResponses(formId) { return structuredClone(res(formId)); },
    async counts() { return Object.fromEntries(Object.entries(data.responses).map(([k, v]) => [k, v.length])); },
    async addResponse(formId, row) { res(formId).push(row); write(); },
    async delResponse(formId, id) { const a = res(formId), i = a.findIndex(r => r.id === id); if (i < 0) return false; a.splice(i, 1); write(); return true; },
    async delFormResponses(formId) { delete data.responses[formId]; write(); },

    async putPhoto(id, mime, buf) { fs.writeFileSync(path.join(UPLOADS, `${id}.${EXT[mime]}`), buf); return `/photo/${id}`; },
    async getPhoto(id) {
      for (const [ext, mime] of Object.entries(MIME)) {
        const f = path.join(UPLOADS, `${id}.${ext}`);
        if (fs.existsSync(f)) return { mime, buf: fs.readFileSync(f) };
      }
      return null;
    },
    async delPhoto(id) { for (const ext of Object.keys(MIME)) fs.rmSync(path.join(UPLOADS, `${id}.${ext}`), { force: true }); },
  };
}

function pgStore(url) {
  const { neon } = require('@neondatabase/serverless');
  const sql = neon(url);
  let ready = null;

  const create = async () => {
    await sql`create table if not exists docs (col text not null, id text not null, data jsonb not null, primary key (col, id))`;
    await sql`create table if not exists responses (id text primary key, form_id text not null, at text not null, data jsonb not null)`;
    await sql`create index if not exists responses_form on responses (form_id)`;
    await sql`create table if not exists photos (id text primary key, mime text not null, b64 text not null)`;
    await sql`create table if not exists kv (k text primary key, v jsonb not null)`; // old single-document table, only read once below
    // One-time import of the pre-redesign data (kv.db) into collections. Guarded by a marker doc so it never runs twice.
    const done = await sql`select 1 from docs where col = 'meta' and id = 'migrated'`;
    if (!done.length) {
      const old = await sql`select v from kv where k = 'db'`;
      if (old.length) {
        const cols = legacyToCollections(old[0].v);
        for (const [c, docs] of Object.entries(cols)) {
          for (const d of Object.values(docs)) {
            await sql`insert into docs (col, id, data) values (${c}, ${d.id}, ${JSON.stringify(d)}::jsonb) on conflict (col, id) do nothing`;
          }
        }
      }
    }
  };
  // Two cold instances can run "create table if not exists" at once and one hits a catalog race. Just retry.
  const init = () => (ready ||= (async () => {
    for (let attempt = 0; ; attempt++) {
      try { return await create(); }
      catch (e) { if (attempt >= 4) throw e; await new Promise(r => setTimeout(r, 200 * (attempt + 1))); }
    }
  })().catch(e => { ready = null; throw e; }));

  return {
    kind: 'postgres',
    async list(c) { await init(); return (await sql`select data from docs where col = ${c}`).map(r => r.data); },
    async get(c, id) { await init(); const r = await sql`select data from docs where col = ${c} and id = ${id}`; return r[0]?.data ?? null; },
    async put(c, doc) {
      await init();
      await sql`insert into docs (col, id, data) values (${c}, ${doc.id}, ${JSON.stringify(doc)}::jsonb) on conflict (col, id) do update set data = excluded.data`;
      return doc;
    },
    async del(c, id) { await init(); return (await sql`delete from docs where col = ${c} and id = ${id} returning id`).length > 0; },
    async purgeExpired(c, now) { await init(); await sql`delete from docs where col = ${c} and (data->>'exp')::bigint < ${now}`; },
    async isEmpty() { await init(); return (await sql`select 1 from docs limit 1`).length === 0; },

    async listResponses(formId) { await init(); return sql`select id, at, data from responses where form_id = ${formId} order by at`; },
    async counts() {
      await init();
      const rows = await sql`select form_id, count(*)::int as n from responses group by form_id`;
      return Object.fromEntries(rows.map(r => [r.form_id, r.n]));
    },
    async addResponse(formId, row) {
      await init();
      await sql`insert into responses (id, form_id, at, data) values (${row.id}, ${formId}, ${row.at}, ${JSON.stringify(row.data)}::jsonb)`;
    },
    async delResponse(formId, id) {
      await init();
      return (await sql`delete from responses where id = ${id} and form_id = ${formId} returning id`).length > 0;
    },
    async delFormResponses(formId) { await init(); await sql`delete from responses where form_id = ${formId}`; },

    async putPhoto(id, mime, buf) {
      await init();
      await sql`insert into photos (id, mime, b64) values (${id}, ${mime}, ${buf.toString('base64')})`;
      return `/photo/${id}`;
    },
    async getPhoto(id) {
      await init();
      const r = await sql`select mime, b64 from photos where id = ${id}`;
      return r.length ? { mime: r[0].mime, buf: Buffer.from(r[0].b64, 'base64') } : null;
    },
    async delPhoto(id) { await init(); await sql`delete from photos where id = ${id}`; },
  };
}

// On Vercel the disk is read-only, so a database is mandatory. Say so clearly instead of crashing.
function missingDb() {
  const fail = async () => { throw new HttpErrorLite(503, 'Database not connected. In Vercel: Storage → Create → Neon (Postgres) → connect it to this project, then redeploy.'); };
  return new Proxy({ kind: 'none' }, { get: (t, k) => (k in t ? t[k] : fail) });
}
class HttpErrorLite extends Error { constructor(status, msg) { super(msg); this.status = status; } }

let store;
function getStore() {
  if (store) return store;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  store = url ? pgStore(url) : process.env.VERCEL ? missingDb() : fileStore();
  return store;
}
/** Tests build isolated stores; they set DATA_DIR and reset the cached one. */
function resetStore() { store = undefined; }

module.exports = { getStore, resetStore, legacyToCollections, EXT };
