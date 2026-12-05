// Shared front-end helpers for every public page: DOM builder, API client, date formatting, event cards + modal,
// lightbox, header behaviour, reveal-on-scroll, count-up. Written without innerHTML for any server data, so content
// that admins type can never become markup (and the CSP forbids inline script/style anyway).
window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
(() => {
  'use strict';
  const CS = (window.CS = {});
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** h('div', {class:'x', text:'hi', on:{click:fn}, style:{objectPosition:'50% 20%'}, 'aria-label':'..'}, child, ...) */
  CS.h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else if (k === 'style') Object.assign(el.style, v); // CSSOM assignment is allowed by the CSP, style="" attributes are not
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  };
  const h = CS.h;

  CS.api = async path => {
    const res = await fetch(path, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Something went wrong');
    return res.json();
  };

  // Member API: JSON calls with the per-session CSRF token (kept in memory only, never in storage).
  CS.csrf = '';
  CS.call = async (method, path, body) => {
    const res = await fetch(path, {
      method, headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(method !== 'GET' ? { 'X-CSRF-Token': CS.csrf } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(data.error || 'Something went wrong'); err.status = res.status; err.data = data; throw err; }
    return data;
  };
  const HINT = 'cs_member_hint';
  CS.hint = { get() { try { return JSON.parse(localStorage.getItem(HINT) || 'null'); } catch { return null; } }, set(v) { try { v ? localStorage.setItem(HINT, JSON.stringify(v)) : localStorage.removeItem(HINT); } catch { /* storage unavailable */ } } };
  /** Resolves to the signed-in member ({member, csrf, ...}) or null. Only asks the server when this browser has signed in before. */
  CS.me = async (force = false) => {
    if (!force && !CS.hint.get()) return null;
    try { const d = await CS.call('GET', '/api/me'); CS.csrf = d.csrf; CS.hint.set({ name: d.member.name, picture: d.member.picture }); return d; }
    catch (e) { if (e.status === 401) CS.hint.set(null); return null; }
  };

  // ---------- icons (constant strings only) ----------
  const ICONS = {
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  };
  CS.icon = name => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ICONS[name]; // eslint-disable-line no-unsanitized/property -- constant, not user data
    return svg;
  };

  // ---------- dates: events are stored as the club's local wall-clock time "YYYY-MM-DDTHH:mm" ----------
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const parts = s => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(s || ''); return m ? { y: +m[1], mo: +m[2] - 1, d: +m[3], h: +m[4], mi: +m[5] } : null; };
  const time12 = p => `${p.h % 12 || 12}:${String(p.mi).padStart(2, '0')} ${p.h < 12 ? 'AM' : 'PM'}`;
  CS.fmtDay = s => { const p = parts(s); return p ? `${DAYS[new Date(Date.UTC(p.y, p.mo, p.d)).getUTCDay()]}, ${p.d} ${MONTHS[p.mo]} ${p.y}` : ''; };
  CS.fmtTime = s => { const p = parts(s); return p ? time12(p) : ''; };
  CS.dayBits = s => { const p = parts(s); return p ? { d: String(p.d), mo: MONTHS[p.mo].toUpperCase() } : { d: '–', mo: '' }; };
  CS.fmtWhen = ev => {
    const a = parts(ev.start), b = parts(ev.end);
    if (!a) return '';
    const day = CS.fmtDay(ev.start);
    if (!b) return `${day} · ${time12(a)}`;
    if (a.y === b.y && a.mo === b.mo && a.d === b.d) return `${day} · ${time12(a)} – ${time12(b)}`;
    return `${day} ${time12(a)} → ${CS.fmtDay(ev.end)} ${time12(b)}`;
  };
  CS.fmtLongDate = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? { d: String(+m[3]), mo: MONTHS[+m[2] - 1].toUpperCase(), y: m[1] } : { d: '–', mo: '', y: '' }; };

  CS.countdown = ev => {
    if (ev.status === 'ongoing') return 'Happening now';
    if (ev.status === 'earlier') return 'Ended';
    const ms = ev.startMs - Date.now();
    if (ms <= 0) return 'Starting now';
    const mins = Math.floor(ms / 6e4), days = Math.floor(mins / 1440), hrs = Math.floor((mins % 1440) / 60);
    if (days >= 1) return `In ${days} day${days === 1 ? '' : 's'}${hrs ? ` ${hrs}h` : ''}`;
    return hrs ? `In ${hrs}h ${mins % 60}m` : `In ${mins}m`;
  };

  // ---------- images & video ----------
  CS.isVideo = item => item?.kind === 'video' || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(item?.src || '');
  CS.isPoster = src => /^\/img\/posters\//.test(src || '');
  CS.img = (src, { pos, alt = '', eager = false, cls = '' } = {}) => {
    const img = h('img', { src, alt, class: cls || (CS.isPoster(src) ? 'poster-img' : null), loading: eager ? 'eager' : 'lazy', decoding: 'async' });
    if (pos) img.style.objectPosition = pos;
    img.addEventListener('error', () => img.remove(), { once: true }); // a missing file must never show a broken-image icon
    return img;
  };
  CS.videoThumb = (src, { pos } = {}) => {
    const vid = h('video', { src, muted: true, playsinline: true, preload: 'metadata', 'aria-hidden': 'true' });
    vid.muted = true;
    if (pos) vid.style.objectPosition = pos;
    return vid;
  };

  // ---------- reveal on scroll (bidirectional on desktop, lightweight one-shot on mobile) ----------
  const isMobile = matchMedia('(max-width: 900px)').matches;
  const io = 'IntersectionObserver' in window && !reduced
    ? new IntersectionObserver(es => es.forEach(e => {
      if (isMobile) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      } else {
        if (e.isIntersecting || e.boundingClientRect.top < innerHeight * 0.92) e.target.classList.add('in');
        else e.target.classList.remove('in');
      }
    }), { rootMargin: '60px 0px -10px 0px', threshold: 0 })
    : null;
  CS.reveal = (root = document) => {
    const els = root.querySelectorAll('.reveal');
    els.forEach(el => {
      if (!io) { el.classList.add('in'); return; }
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight * 0.95 && r.bottom > 0) el.classList.add('in');
      io.observe(el);
    });
  };

  CS.countUp = el => {
    const to = Number(el.dataset.to || 0);
    if (reduced || to === 0) { el.textContent = to; return; }
    const t0 = performance.now(), dur = 1100;
    const tick = t => { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };

  // ---------- event card + modal ----------
  const STATUS = { ongoing: ['live', 'Live now'], upcoming: ['up', 'Upcoming'], earlier: ['done', 'Earlier'] };
  CS.eventCard = ev => {
    const [cls, label] = STATUS[ev.status] || STATUS.upcoming;
    const bits = CS.dayBits(ev.start);
    const media = h('div', { class: 'ev-media' },
      ev.image ? CS.img(ev.image) : h('div', { class: 'ph', 'aria-hidden': 'true', text: ev.category || 'Event' }),
      h('div', { class: 'ev-date' }, h('b', { text: bits.d }), h('span', { text: bits.mo })),
      h('span', { class: `badge-s ${cls}` }, ev.status === 'ongoing' ? h('i', { class: 'live-dot' }) : null, label));
    const card = h('button', { class: 'ev reveal', type: 'button', on: { click: () => CS.openEvent(ev) }, 'aria-haspopup': 'dialog' },
      media,
      h('div', { class: 'ev-body' },
        ev.category ? h('span', { class: 'ev-cat', text: ev.category }) : null,
        h('h3', { text: ev.title }),
        ev.summary ? h('p', { text: ev.summary }) : null,
        h('ul', { class: 'meta' },
          h('li', {}, CS.icon('clock'), h('span', { text: CS.fmtWhen(ev) })),
          ev.venue ? h('li', {}, CS.icon('pin'), h('span', { text: ev.venue })) : null),
        h('div', { class: 'ev-foot' },
          h('span', { class: 'count', text: CS.countdown(ev) }),
          ev.photos?.length ? h('span', { class: 'ev-phcount', text: `${ev.photos.length} photo${ev.photos.length === 1 ? '' : 's'}` }) : null,
          h('span', { class: 'go', text: 'Details →' }))));
    return card;
  };

  let modal;
  CS.openEvent = ev => {
    if (!modal) {
      modal = h('dialog', { class: 'modal', 'aria-label': 'Event details' });
      modal.addEventListener('click', e => { if (e.target === modal) modal.close(); }); // click on the backdrop
      document.body.append(modal);
    }
    const [cls, label] = STATUS[ev.status] || STATUS.upcoming;
    const bits = CS.dayBits(ev.start);
    const mediaCount = ev.photos?.length || 0;
    const hasVideo = mediaCount > 0 && ev.photos.some(CS.isVideo);
    modal.replaceChildren(h('div', { class: 'modal-card' },
      h('button', { class: 'modal-x', type: 'button', 'aria-label': 'Close', text: '✕', on: { click: () => modal.close() } }),
      h('div', { class: 'modal-stage' },
        h('div', { class: 'modal-poster' },
          ev.image ? CS.img(ev.image, { alt: `${ev.title} poster`, eager: true }) : h('div', { class: 'ph', 'aria-hidden': 'true', text: ev.category || 'Event' })),
        h('div', { class: 'modal-stage-meta' },
          h('span', { class: 'modal-datechip', text: `${bits.d} ${bits.mo}` }),
          h('span', { class: 'modal-countdown', text: CS.countdown(ev) }))),
      h('div', { class: 'modal-body' },
        h('div', { class: 'modal-top' },
          ev.category ? h('span', { class: 'ev-cat', text: ev.category }) : null,
          h('span', { class: `badge-s modal-status ${cls}` }, ev.status === 'ongoing' ? h('i', { class: 'live-dot' }) : null, label),
          ev.teamEvent ? h('span', { class: 'modal-pill', text: 'Team event' }) : null,
          ev.capacity > 0 ? h('span', { class: 'modal-pill', text: `Cap: ${ev.capacity}` }) : null),
        h('h2', { class: 'display modal-title', text: ev.title }),
        ev.summary ? h('p', { class: 'sum', text: ev.summary }) : null,
        ev.quote ? h('blockquote', { class: 'modal-quote', text: `“${ev.quote}”` }) : null,
        h('div', { class: 'modal-facts' },
          h('div', { class: 'modal-fact' }, CS.icon('cal'), h('div', {}, h('span', { class: 'fact-k', text: 'When' }), h('span', { class: 'fact-v', text: CS.fmtWhen(ev) }))),
          ev.venue ? h('div', { class: 'modal-fact' }, CS.icon('pin'), h('div', {}, h('span', { class: 'fact-k', text: 'Where' }), h('span', { class: 'fact-v', text: ev.venue }))) : null),
        ev.description ? h('p', { class: 'desc', text: ev.description }) : null,
        mediaCount ? h('div', { class: 'ev-gal' },
          h('h3', { class: 'ev-gal-h', text: `${hasVideo ? 'Event media' : 'Event photos'} (${mediaCount})` }),
          h('div', { class: 'ev-gal-grid' }, ev.photos.map((p, i) => {
            const isVid = CS.isVideo(p);
            return h('button', { type: 'button', class: 'ev-gal-btn', 'aria-label': `Open ${isVid ? 'video' : 'photo'}${p.caption ? ': ' + p.caption : ` ${i + 1}`}`, on: { click: () => CS.openLightbox(ev.photos, i) } },
              isVid ? CS.videoThumb(p.src, { pos: p.pos }) : CS.img(p.src, { alt: p.caption || ev.title, pos: p.pos }),
              isVid ? h('span', { class: 'ev-gal-vid', 'aria-hidden': 'true', text: '▶' }) : null,
              p.caption ? h('span', { class: 'ev-gal-cap', text: p.caption }) : null);
          }))) : null,
        h('div', { class: 'modal-actions' },
          ev.formId && ev.status !== 'earlier' ? h('a', { class: 'btn btn-crimson', href: `/join?f=${encodeURIComponent(ev.formId)}`, text: 'Register now →' }) : null,
          h('button', { class: 'btn btn-line', type: 'button', text: 'Close', on: { click: () => modal.close() } })))));
    modal.showModal();
  };

  // ---------- lightbox (images + audio-enabled videos) ----------
  let box, items = [], at = 0;
  const stopVideo = () => {
    if (!box) return;
    const v = box.querySelector('video');
    if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
  };
  const show = () => {
    stopVideo();
    const it = items[at];
    const slot = box.querySelector('.lb-media');
    if (CS.isVideo(it)) {
      const vid = h('video', { src: it.src, controls: true, autoplay: true, playsinline: true, preload: 'auto', 'aria-label': it.caption || 'Gallery video' });
      vid.muted = false;
      slot.replaceChildren(vid);
    } else {
      slot.replaceChildren(CS.img(it.src, { alt: it.caption || '', cls: 'lb-img' }));
    }
    box.querySelector('p').textContent = it.caption || '';
    box.querySelectorAll('.lb-nav').forEach(b => (b.hidden = items.length < 2));
  };
  CS.openLightbox = (list, index) => {
    items = list; at = index;
    if (!box) {
      const step = d => { at = (at + d + items.length) % items.length; show(); };
      box = h('dialog', { class: 'lightbox', 'aria-label': 'Media viewer' },
        h('div', { class: 'lb-bar' }, h('button', { class: 'btn btn-saffron', type: 'button', text: 'Close ✕', on: { click: () => box.close() } })),
        h('button', { class: 'btn btn-saffron lb-nav lb-prev', type: 'button', 'aria-label': 'Previous item', text: '←', on: { click: () => step(-1) } }),
        h('button', { class: 'btn btn-saffron lb-nav lb-next', type: 'button', 'aria-label': 'Next item', text: '→', on: { click: () => step(1) } }),
        h('div', { class: 'lb-media' }), h('p'));
      box.addEventListener('click', e => { if (e.target === box) box.close(); });
      box.addEventListener('close', stopVideo);
      box.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });
      document.body.append(box);
    }
    show();
    box.showModal();
  };

  /** The mosaic pattern repeats every 7 tiles and fills a 4-column grid exactly; tiles after the last full group stay uniform so no hole appears. */
  CS.fitMosaic = grid => {
    const tiles = [...grid.children], full = Math.floor(tiles.length / 7) * 7;
    tiles.forEach((t, i) => { t.classList.toggle('p', i >= full); t.style.gridColumn = ''; });
    grid.style.gridTemplateColumns = '';
    if (full || !tiles.length) return;
    // Fewer than 7 photos: pick a column count that leaves no ragged last row (the first tile spans 2 when needed).
    const n = tiles.length, cols = n % 4 === 0 ? 4 : n % 3 === 0 ? 3 : n % 2 === 0 ? 2 : n === 1 ? 1 : 3;
    if (window.matchMedia('(min-width: 721px)').matches) {
      grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
      if ((n + 1) % cols === 0 && n > 1) tiles[0].style.gridColumn = 'span 2';
    }
  };

  /** Gallery tile used by the landing mosaic and the gallery page. */
  CS.photoTile = (p, list, i) => {
    const isVid = CS.isVideo(p);
    return h('figure', { class: isVid ? 'reveal is-video' : 'reveal' },
      h('button', {
        type: 'button',
        'aria-label': `Open ${isVid ? 'video' : 'photo'}${p.caption ? ': ' + p.caption : ''}`,
        on: { click: () => CS.openLightbox(list, i) },
      },
      isVid ? CS.videoThumb(p.src, { pos: p.pos }) : CS.img(p.src, { pos: p.pos }),
      isVid ? h('span', { class: 'vid-badge', 'aria-hidden': 'true', text: '▶ Video' }) : null),
      p.caption ? h('figcaption', { text: p.caption }) : null);
  };

  // ---------- header + footer ----------
  const header = document.querySelector('.site-header');
  if (header) {
    const btn = header.querySelector('.menu-btn');
    const dds = [...header.querySelectorAll('.nav-dd')];
    const closeDds = () => dds.forEach(dd => {
      dd.classList.remove('open');
      dd.querySelector('.dd-btn')?.setAttribute('aria-expanded', 'false');
    });
    for (const dd of dds) {
      const db = dd.querySelector('.dd-btn');
      if (!db) continue;
      db.addEventListener('click', e => {
        e.stopPropagation();
        const open = !dd.classList.contains('open');
        closeDds();
        dd.classList.toggle('open', open);
        db.setAttribute('aria-expanded', String(open));
      });
    }
    const set = open => { header.classList.toggle('open', open); if (!open) closeDds(); btn.setAttribute('aria-expanded', open); btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); };
    btn.addEventListener('click', () => set(!header.classList.contains('open')));
    header.querySelectorAll('.links a').forEach(a => a.addEventListener('click', () => set(false)));
    document.addEventListener('click', e => { if (!header.contains(e.target)) closeDds(); });
    addEventListener('keydown', e => { if (e.key === 'Escape') { set(false); closeDds(); } });
    const onScroll = () => header.classList.toggle('scrolled', scrollY > 8);
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
  }
  const navMe = document.getElementById('nav-me');
  if (navMe) navMe.hidden = true;
  const yr = document.getElementById('year'); if (yr) yr.textContent = new Date().getFullYear();
  CS.reveal();
})();
