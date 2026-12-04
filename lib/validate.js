// Input cleaning + validation for everything an admin or visitor can send. Nothing from a request body is trusted:
// every function returns a fresh object containing only known, length-capped fields.
'use strict';
const crypto = require('node:crypto');
const { HttpError } = require('./http');

const uid = () => crypto.randomBytes(6).toString('hex');
const now = () => new Date().toISOString();
const str = (v, max = 5000) => String(v ?? '').trim().slice(0, max);
const ID_RE = /^[a-f0-9]{12}$/;
const POS_RE = /^\d{1,3}% \d{1,3}%$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// ---------- permissions ----------
const PERMS = ['forms', 'responses', 'connections', 'news', 'photos', 'events', 'teams', 'members', 'site', 'users'];

// ---------- images & media ----------
/** Where a stored asset may live: an uploaded item (/photo/<id>), a bundled asset (/img/... or /media/...) or nothing. */
function imageSrc(v) {
  const s = str(v, 180);
  if (!s) return '';
  if (!s.includes('..') && (/^\/photo\/[a-f0-9]{12}$/.test(s) || /^\/(?:img|media)(?:\/[\w.-]+)+$/.test(s))) return s;
  throw new HttpError(400, 'Invalid image reference');
}
/** Decide the real image type from the file's first bytes instead of trusting the client's claim. */
function sniffImage(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  return null;
}
/** Decide the real video type (MP4 / WebM) from magic bytes. */
function sniffVideo(buf) {
  if (buf.length < 12) return null;
  if (buf.toString('latin1', 4, 8) === 'ftyp') return 'video/mp4';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm';
  return null;
}
function sniffMedia(buf) {
  const img = sniffImage(buf);
  if (img) return { mime: img, kind: 'image' };
  const vid = sniffVideo(buf);
  if (vid) return { mime: vid, kind: 'video' };
  return null;
}
const mediaKind = (src, explicit = '') => (explicit === 'video' || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(src || '') ? 'video' : 'image');
const photoId = src => /^\/photo\/([a-f0-9]{12})$/.exec(src || '')?.[1] || null;

/** Only https links, only for the social fields on team members. */
const httpsUrl = v => {
  const s = str(v, 200);
  if (!s) return '';
  try { const u = new URL(s); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; }
};

// ---------- forms ----------
const FIELD_TYPES = ['text', 'email', 'tel', 'number', 'date', 'textarea', 'select', 'radio', 'checkbox'];
const CHOICE_TYPES = ['select', 'radio', 'checkbox'];
/** Account fields a question can be pre-filled from (set in the form builder). */
const PREFILLS = ['name', 'email', 'dob', 'gender', 'phone'];

function cleanForm(b, old = {}) {
  const title = str(b.title, 200);
  if (!title) throw new HttpError(400, 'Form needs a title');
  const fields = (Array.isArray(b.fields) ? b.fields : []).slice(0, 60).map(f => {
    const type = FIELD_TYPES.includes(f.type) ? f.type : 'text';
    const label = str(f.label, 300);
    if (!label) throw new HttpError(400, 'Every question needs a label');
    const raw = Array.isArray(f.options) ? f.options : String(f.options || '').split(',');
    const options = CHOICE_TYPES.includes(type) ? [...new Set(raw.map(o => str(o, 200)).filter(Boolean))] : [];
    if ((type === 'select' || type === 'radio') && !options.length) throw new HttpError(400, `"${label}" needs options`);
    return { id: ID_RE.test(f.id) ? f.id : uid(), label, type, required: !!f.required, options, help: str(f.help, 300), prefill: PREFILLS.includes(f.prefill) ? f.prefill : '' };
  });
  if (!fields.length) throw new HttpError(400, 'Add at least one question');
  return {
    id: old.id || uid(),
    exportKey: old.exportKey || crypto.randomBytes(16).toString('hex'),
    createdAt: old.createdAt || now(),
    ord: old.ord ?? -Date.now(),
    sheetWebhook: old.sheetWebhook || '', sheetStatus: old.sheetStatus || null,
    title, description: str(b.description, 8000), note: str(b.note, 3000), thanks: str(b.thanks, 500), active: b.active !== false, fields,
  };
}

function cleanSubmission(form, data = {}) {
  const out = {};
  for (const f of form.fields) {
    let v = data[f.id];
    if (f.type === 'checkbox') {
      v = f.options.length
        ? (Array.isArray(v) ? v.map(String).filter(o => f.options.includes(o)).join(', ') : '')
        : (v === true ? 'Yes' : '');
    } else v = str(v);
    if (f.required && !v) throw new HttpError(400, `"${f.label}" is required`);
    if (v && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new HttpError(400, `"${f.label}" must be a valid email`);
    if (v && f.type === 'number' && !Number.isFinite(Number(v))) throw new HttpError(400, `"${f.label}" must be a number`);
    if (v && (f.type === 'select' || f.type === 'radio') && !f.options.includes(v)) throw new HttpError(400, `Pick a valid option for "${f.label}"`);
    out[f.id] = v;
  }
  return out;
}

// ---------- events ----------
const EVENT_STATUSES = ['upcoming', 'ongoing', 'earlier'];
const EVENT_WEEKS = ['', 'week1', 'week2'];
const EVENT_TIERS = ['', 'major', 'minor'];
const EVENT_ICONS = ['', 'mic', 'masks', 'search', 'camera', 'diya', 'fire'];
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function cleanEvent(b, old = {}) {
  const title = str(b.title, 120);
  if (!title) throw new HttpError(400, 'Event needs a title');
  const start = str(b.start, 16);
  if (!DATETIME_RE.test(start)) throw new HttpError(400, 'Pick a start date and time');
  const end = str(b.end, 16);
  if (end && !DATETIME_RE.test(end)) throw new HttpError(400, 'End date and time is not valid');
  if (end && end < start) throw new HttpError(400, 'The event cannot end before it starts');
  const override = str(b.statusOverride, 10);
  if (override && !EVENT_STATUSES.includes(override)) throw new HttpError(400, 'Invalid status');
  const formId = str(b.formId, 12);
  if (formId && !ID_RE.test(formId)) throw new HttpError(400, 'Invalid registration form');
  const week = str(b.week, 10);
  if (!EVENT_WEEKS.includes(week)) throw new HttpError(400, 'Invalid festival week');
  const tier = str(b.tier, 10);
  if (!EVENT_TIERS.includes(tier)) throw new HttpError(400, 'Invalid tier');
  const icon = str(b.icon, 16);
  if (!EVENT_ICONS.includes(icon)) throw new HttpError(400, 'Invalid icon');
  const capRaw = b.capacity === '' || b.capacity == null ? 0 : Number.parseInt(b.capacity, 10);
  const capacity = Number.isFinite(capRaw) && capRaw > 0 ? Math.min(100000, capRaw) : 0;
  const fest = str(b.fest, 40).toLowerCase();
  if (fest && !SLUG_RE.test(fest)) throw new HttpError(400, 'Invalid fest slug');
  const photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, 24).map(p => {
    const src = imageSrc(typeof p === 'string' ? p : p?.src);
    return src ? { src, caption: str(p?.caption, 200) } : null;
  }).filter(Boolean);
  return {
    id: old.id || uid(), createdAt: old.createdAt || now(),
    title, summary: str(b.summary, 200), description: str(b.description, 4000),
    venue: str(b.venue, 120), category: str(b.category, 30),
    start, end, statusOverride: override, formId,
    image: imageSrc(b.image), photos,
    week, tier, fest, teamEvent: !!b.teamEvent, quote: str(b.quote, 240), icon, capacity,
  };
}

// ---------- teams ----------
const ACCENTS = ['crimson', 'saffron', 'magenta', 'flame', 'green', 'maroon'];

function cleanTeam(b, old = {}) {
  const name = str(b.name, 60);
  if (!name) throw new HttpError(400, 'Team needs a name');
  const members = (Array.isArray(b.members) ? b.members : []).slice(0, 30).map(m => {
    const mname = str(m.name, 60);
    if (!mname) throw new HttpError(400, `Every member of "${name}" needs a name`);
    return {
      id: ID_RE.test(m.id) ? m.id : uid(), name: mname, role: str(m.role, 60), bio: str(m.bio, 240),
      photo: imageSrc(m.photo), instagram: httpsUrl(m.instagram), linkedin: httpsUrl(m.linkedin),
    };
  });
  return {
    id: old.id || uid(), ord: Number.isFinite(b.ord) ? b.ord : (old.ord ?? Date.now()),
    name, tagline: str(b.tagline, 120), description: str(b.description, 600),
    accent: ACCENTS.includes(b.accent) ? b.accent : 'crimson', members,
  };
}


// ---------- site settings & fests ----------
function cleanSite(b = {}, old = {}) {
  const orgName = str(b.orgName, 80) || old.orgName || 'The Cultural Section';
  const heroTitle = str(b.heroTitle, 80) || orgName;
  const featuredFestSlug = str(b.featuredFestSlug, 40).toLowerCase();
  if (featuredFestSlug && !SLUG_RE.test(featuredFestSlug)) throw new HttpError(400, 'Invalid featured fest slug');
  const clubFormId = str(b.clubFormId, 12);
  if (clubFormId && !ID_RE.test(clubFormId)) throw new HttpError(400, 'Invalid membership form');
  return {
    id: 'main',
    orgName,
    institute: str(b.institute, 120) || old.institute || 'Indian Institute of Technology Patna',
    heroEyebrow: str(b.heroEyebrow, 120),
    heroTitle,
    heroTagline: str(b.heroTagline, 160),
    heroLead: str(b.heroLead, 400),
    heroPrimaryText: str(b.heroPrimaryText, 60) || 'Join The Section →',
    heroSecondaryText: str(b.heroSecondaryText, 60) || 'Explore Carpe Diem →',
    aboutKicker: str(b.aboutKicker, 80),
    aboutTitle: str(b.aboutTitle, 140),
    aboutBody: str(b.aboutBody, 1200),
    hypeLine: str(b.hypeLine, 120),
    leadName: str(b.leadName, 80),
    leadRole: str(b.leadRole, 120),
    leadNote: str(b.leadNote, 300),
    featuredFestSlug,
    clubFormId,
  };
}

function cleanFest(b = {}, old = {}) {
  const name = str(b.name, 80);
  if (!name) throw new HttpError(400, 'Fest needs a name');
  const rawSlug = str(b.slug, 40).toLowerCase() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!rawSlug || !SLUG_RE.test(rawSlug)) throw new HttpError(400, 'Slug must use lowercase letters, numbers, and hyphens');
  if (['general', 'none', 'all'].includes(rawSlug)) throw new HttpError(400, 'That slug is reserved');
  const formId = str(b.formId, 12);
  if (formId && !ID_RE.test(formId)) throw new HttpError(400, 'Invalid registration form');
  return {
    id: old.id || uid(),
    createdAt: old.createdAt || now(),
    ord: Number.isFinite(b.ord) ? b.ord : (old.ord ?? Date.now()),
    slug: rawSlug,
    name,
    eyebrow: str(b.eyebrow, 120),
    tagline: str(b.tagline, 120),
    subtitle: str(b.subtitle, 160),
    datesLabel: str(b.datesLabel, 80),
    week1Label: str(b.week1Label, 40),
    week1Dates: str(b.week1Dates, 60),
    week2Label: str(b.week2Label, 40),
    week2Dates: str(b.week2Dates, 60),
    banner: imageSrc(b.banner),
    description: str(b.description, 2000),
    hypeLine: str(b.hypeLine, 120),
    formId,
    active: b.active !== false,
    featured: !!b.featured,
  };
}

// ---------- users ----------
const COMMON_PASSWORDS = new Set(['cultural123', 'password123', '1234567890', 'qwertyuiop', 'password12', 'admin12345', 'iloveyou12']);
function checkNewPassword(pw, username = '') {
  const s = String(pw || '');
  if (s.length < 10) throw new HttpError(400, 'Password must be at least 10 characters');
  if (s.length > 200) throw new HttpError(400, 'Password is too long');
  if (COMMON_PASSWORDS.has(s.toLowerCase()) || (username && s.toLowerCase().includes(username.toLowerCase()))) {
    throw new HttpError(400, 'Pick a less guessable password (not common, and not containing the username)');
  }
}

module.exports = {
  uid, now, str, ID_RE, POS_RE, DATE_RE, DATETIME_RE, PERMS, imageSrc, sniffImage, sniffVideo, sniffMedia, mediaKind, photoId, httpsUrl,
  cleanForm, cleanSubmission, cleanEvent, cleanTeam, cleanSite, cleanFest, checkNewPassword, EVENT_STATUSES, EVENT_WEEKS, EVENT_TIERS, EVENT_ICONS, SLUG_RE, ACCENTS, PREFILLS,
};
