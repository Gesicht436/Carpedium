// Landing page: Week 1 / Week 2 switcher (WAI-ARIA tabs) + live schedule hydration from /api/events.
// Without JavaScript both panels stay visible, stacked, with static fallback schedule markup.
(() => {
  'use strict';
  const { h, api } = CS;

  // ---------- Week tabs ----------
  const tabs = [...document.querySelectorAll('.imm-tab')];
  const panel = t => document.getElementById(t.getAttribute('aria-controls'));
  const select = (tab, focus = false) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      panel(t).hidden = !on;
    }
    if (focus) tab.focus();
    CS.reveal(panel(tab));
  };
  if (tabs.length) {
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(t));
      t.addEventListener('keydown', e => {
        const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        select(tabs[(to + tabs.length) % tabs.length], true);
      });
    });
    select(tabs[0]);
  }

  // ---------- Live schedule + lineup from /api/events ----------
  const ALLOWED_ICONS = new Set(['mic', 'masks', 'search', 'camera', 'diya', 'fire']);
  const inferIcon = ev => {
    if (ALLOWED_ICONS.has(ev.icon)) return ev.icon;
    const s = `${ev.title} ${ev.category}`.toLowerCase();
    if (/laugh|comedy|stand-?up|drama/.test(s)) return 'masks';
    if (/beg|borrow|steal|scavenger/.test(s)) return 'search';
    if (/photo|video|camera/.test(s)) return 'camera';
    if (/bhajan|devotion|diya/.test(s)) return 'diya';
    if (/bonfire|fire/.test(s)) return 'fire';
    return 'mic';
  };
  const svgIcon = (name, cls) => {
    const id = ALLOWED_ICONS.has(name) ? name : 'mic';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    if (cls) svg.setAttribute('class', cls);
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#ic-${id}`);
    svg.append(use);
    return svg;
  };
  const inferWeek = ev => {
    if (ev.week === 'week1' || ev.week === 'week2') return ev.week;
    const d = (ev.start || '').slice(0, 10);
    if (d >= '2026-12-12' && d <= '2026-12-19') return 'week1';
    if (d >= '2026-12-20' && d <= '2026-12-28') return 'week2';
    return '';
  };
  const inferTier = ev => {
    if (ev.tier === 'major' || ev.tier === 'minor') return ev.tier;
    return /awaaz|laugh tank/i.test(ev.title || '') ? 'major' : 'minor';
  };

  const majorCard = (ev, idx) => {
    const ic = inferIcon(ev);
    const bits = CS.dayBits(ev.start);
    const color = ic === 'masks' || idx % 2 === 1 ? 'c-gold' : 'c-crimson';
    return h('button', {
      type: 'button',
      class: `major ${color} reveal`,
      'aria-haspopup': 'dialog',
      on: { click: () => CS.openEvent(ev) },
    },
      ev.image ? h('div', { class: 'major-poster' }, CS.img(ev.image, { alt: `${ev.title} poster` })) : null,
      h('div', { class: 'major-copy' },
        h('time', { class: 'mdate', datetime: (ev.start || '').slice(5, 10) }, h('b', { text: bits.d }), h('span', { text: bits.mo })),
        svgIcon(ic, 'm-ic'),
        h('h5', { text: ev.title }),
        ev.summary ? h('p', { class: 'cat', text: ev.summary }) : null,
        ev.quote ? h('p', { class: 'quote', text: `“${ev.quote}”` }) : null,
        h('span', { class: 'sched-meta', text: `${CS.fmtTime(ev.start)}${ev.venue ? ' · ' + ev.venue : ''} · Details →` })));
  };

  const minorCard = (ev, idx) => {
    const ic = inferIcon(ev);
    const bits = CS.dayBits(ev.start);
    const color = ic === 'camera' || ic === 'fire' || idx % 2 === 1 ? 'c-orange' : 'c-green';
    return h('button', {
      type: 'button',
      class: `minor ${color} reveal`,
      'aria-haspopup': 'dialog',
      on: { click: () => CS.openEvent(ev) },
    },
      ev.image ? h('div', { class: 'minor-thumb' }, CS.img(ev.image, { alt: `${ev.title} poster` })) : null,
      h('div', { class: 'minor-copy' },
        h('div', { class: 'minor-top' },
          h('time', { class: 'ndate', datetime: (ev.start || '').slice(5, 10) }, h('b', { text: bits.d }), h('span', { text: bits.mo })),
          svgIcon(ic, 'n-ic')),
        h('h5', { text: ev.title }),
        ev.summary ? h('p', { text: ev.summary }) : null,
        h('div', { class: 'minor-tags' },
          ev.teamEvent ? h('span', { class: 'pill', text: 'Team event' }) : null,
          h('span', { class: 'sched-time', text: `${CS.fmtTime(ev.start)} · Details →` }))));
  };

  function renderPanel(panelEl, heading, sub, list) {
    if (!panelEl || !list.length) return;
    const ordered = [...list].sort((a, b) => a.startMs - b.startMs);
    const majors = ordered.filter(e => inferTier(e) === 'major');
    const minors = ordered.filter(e => inferTier(e) !== 'major');
    const nodes = [h('h3', { class: 'imm-title' }, heading, h('span', { text: sub }))];
    if (majors.length) {
      nodes.push(h('h4', { class: 'tier-h' }, h('span', { class: 'dot dot-crimson' }), 'Major events'));
      nodes.push(h('div', { class: 'majors' }, majors.map(majorCard)));
    }
    if (minors.length) {
      nodes.push(h('h4', { class: 'tier-h' }, h('span', { class: 'dot dot-green' }), 'Minor events'));
      nodes.push(h('div', { class: 'minors' }, minors.map(minorCard)));
    }
    panelEl.replaceChildren(...nodes);
    CS.reveal(panelEl);
  }

  (async () => {
    let events = [];
    try { events = (await api('/api/events')).events || []; }
    catch { return; } // keep static fallback intact if offline
    if (!events.length) return;

    const first = events.filter(e => inferWeek(e) === 'week1');
    const second = events.filter(e => inferWeek(e) === 'week2');
    renderPanel(document.getElementById('panel-first'), 'Week 1', 'December 12 – 18', first);
    renderPanel(document.getElementById('panel-second'), 'Week 2', 'December 21 – 27', second);

    // Connect lineup cards to matching events so clicking a lineup card opens its event modal
    const byTitle = new Map();
    for (const ev of [...events].sort((a, b) => a.startMs - b.startMs)) {
      const k = (ev.title || '').trim().toLowerCase();
      if (!byTitle.has(k)) byTitle.set(k, []);
      byTitle.get(k).push(ev);
    }
    for (const card of document.querySelectorAll('#lineup .stage-card')) {
      const title = (card.querySelector('h3')?.textContent || '').trim().toLowerCase();
      const group = byTitle.get(title);
      if (!group || !group.length) continue;
      const whenEl = card.querySelector('.when');
      if (whenEl) {
        whenEl.textContent = group.map(e => {
          const b = CS.dayBits(e.start);
          return `${b.mo.slice(0, 1)}${b.mo.slice(1).toLowerCase()} ${b.d}`;
        }).join(' · ');
      }
      const pick = group.find(e => e.status !== 'earlier') || group[0];
      const posterImg = card.querySelector('.stage-poster img');
      if (posterImg && pick.image) posterImg.src = pick.image;
      card.classList.add('clickable');
      card.setAttribute('tabindex', '0');
      card.setAttribute('role', 'button');
      card.setAttribute('aria-haspopup', 'dialog');
      card.addEventListener('click', () => CS.openEvent(pick));
      card.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); CS.openEvent(pick); }
      });
    }
  })();
})();
