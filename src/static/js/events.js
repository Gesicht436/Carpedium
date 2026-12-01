// Events hub (/events) and the three sub-pages (/events/upcoming, /events/ongoing, /events/earlier).
// One script, driven by data-view on #events-root. Status (upcoming / ongoing / earlier) is decided by the server.
(async () => {
  'use strict';
  const { h, api } = CS;
  const root = document.getElementById('events-root'), tabs = document.getElementById('event-tabs');
  const view = root.dataset.view;
  let events = [];
  try { events = (await api('/api/events')).events; }
  catch (e) { root.replaceChildren(h('p', { class: 'empty', text: 'Could not load events. Please refresh.' })); return; }

  const by = s => events.filter(e => e.status === s);
  const META = {
    ongoing: { title: 'Happening now', href: '/events/ongoing', empty: 'Nothing is live at the moment.' },
    upcoming: { title: 'Coming up', href: '/events/upcoming', empty: 'No upcoming events announced yet — check back soon.' },
    earlier: { title: 'Earlier events', href: '/events/earlier', empty: 'No past events to show yet.' },
  };

  tabs.replaceChildren(
    h('a', { class: 'chip-btn', href: '/events', 'aria-current': view === 'all' ? 'page' : null }, 'All', h('span', { class: 'n', text: events.length })),
    ...Object.entries(META).map(([s, m]) => h('a', { class: 'chip-btn', href: m.href, 'aria-current': view === s ? 'page' : null },
      s === 'ongoing' ? h('i', { class: 'live-dot' }) : null, m.title, h('span', { class: 'n', text: by(s).length }))));

  const grid = list => h('div', { class: 'ev-grid' }, list.map(CS.eventCard));
  if (view === 'all') {
    root.replaceChildren(...['ongoing', 'upcoming', 'earlier'].filter(s => s !== 'ongoing' || by(s).length).map(s => {
      const list = by(s), m = META[s], shown = list.slice(0, 3);
      return h('section', { class: 'ev-section', 'aria-labelledby': `h-${s}` },
        h('div', { class: 'sec-head' },
          h('h2', { class: 'sec-title display', id: `h-${s}` }, h('span', { class: 'hash', text: '#' }), m.title),
          list.length > 3 ? h('a', { class: 'btn btn-crimson', href: m.href, text: `All ${list.length} →` }) : null),
        list.length ? grid(shown) : h('p', { class: 'empty', text: m.empty }));
    }));
  } else {
    const list = by(view);
    root.replaceChildren(list.length ? grid(list) : h('p', { class: 'empty', text: META[view].empty }));
  }
  CS.reveal(root);
})();
