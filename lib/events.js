// Event status. Admins type dates as the club's local wall-clock time ("2026-12-05T18:00"); the server turns that into a
// real instant using SITE_TZ_OFFSET_MIN (default 330 = India, UTC+05:30) and decides upcoming / ongoing / earlier itself,
// so nothing goes stale when someone forgets to move an event. An admin can still pin a status with `statusOverride`.
'use strict';

const OFFSET_MIN = () => Number.isFinite(Number(process.env.SITE_TZ_OFFSET_MIN)) && process.env.SITE_TZ_OFFSET_MIN !== ''
  ? Number(process.env.SITE_TZ_OFFSET_MIN) : 330;
const DEFAULT_LENGTH_MS = 2 * 36e5; // events without an end time are treated as lasting two hours

/** "2026-12-05T18:00" (club local time) -> epoch ms. NaN for anything malformed. */
function toMs(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local || '');
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - OFFSET_MIN() * 60000;
}

/** Computed status from dates only (no override). Pure: `now` is injectable for tests. O(1). */
function computedStatus(ev, now = Date.now()) {
  const start = toMs(ev.start);
  const end = ev.end ? toMs(ev.end) : start + DEFAULT_LENGTH_MS;
  if (now < start) return 'upcoming';
  if (now <= end) return 'ongoing';
  return 'earlier';
}

/** Public shape of an event: adds `status` (override wins), `auto` (what dates say) and absolute `startMs`/`endMs`. */
function present(ev, now = Date.now()) {
  const startMs = toMs(ev.start);
  const endMs = ev.end ? toMs(ev.end) : startMs + DEFAULT_LENGTH_MS;
  const auto = computedStatus(ev, now);
  return { ...ev, fest: ev.fest !== undefined ? ev.fest : (ev.week ? 'carpe-diem' : ''), status: ev.statusOverride || auto, auto, startMs, endMs };
}

/** upcoming: soonest first · ongoing: started-first · earlier: most recent first. */
function sortEvents(list) {
  const order = { ongoing: 0, upcoming: 1, earlier: 2 };
  return [...list].sort((a, b) =>
    order[a.status] - order[b.status] ||
    (a.status === 'earlier' ? b.startMs - a.startMs : a.startMs - b.startMs));
}

module.exports = { toMs, computedStatus, present, sortEvents };
