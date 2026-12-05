// Events hub (/events) and status sub-pages (/events/upcoming, /events/ongoing, /events/earlier).
(async () => {
  'use strict';
  const { h, api } = CS;
  const root = document.getElementById('events-root'), tabs = document.getElementById('event-tabs');
  const view = root.dataset.view;
  const params = new URLSearchParams(location.search);
  let activeFest = (params.get('fest') || '').toLowerCase();

  let events = [], fests = [];
  try {
    const [evData, siteData] = await Promise.all([api('/api/events'), api('/api/site').catch(() => ({ fests: [] }))]);
    events = evData.events || [];
    fests = siteData.fests || [];
  } catch {
    root.replaceChildren(h('p', { class: 'empty', text: 'Could not load events. Please refresh.' }));
    return;
  }

  const META = {
    ongoing: { title: 'Happening now', href: '/events/ongoing', empty: 'Nothing is live at the moment.' },
    upcoming: { title: 'Coming up', href: '/events/upcoming', empty: 'No upcoming events announced yet — check back soon.' },
    earlier: { title: 'Earlier events', href: '/events/earlier', empty: 'No past events to show yet.' },
  };

  const festName = slug => (fests.find(f => f.slug === slug)?.name || (slug === 'carpe-diem' ? 'Carpe Diem' : slug));
  const usedFests = [...new Set(events.map(e => e.fest).filter(Boolean))];
  const hasGeneral = events.some(e => !e.fest);

  const render = () => {
    const filtered = activeFest
      ? events.filter(e => (activeFest === 'general' ? !e.fest : e.fest === activeFest))
      : events;
    const by = s => filtered.filter(e => e.status === s);

    const statusBtns = [
      h('a', { class: 'chip-btn', href: '/events', 'aria-current': view === 'all' ? 'page' : null }, 'All', h('span', { class: 'n', text: filtered.length })),
      ...Object.entries(META).map(([s, m]) => h('a', { class: 'chip-btn', href: m.href, 'aria-current': view === s ? 'page' : null },
        s === 'ongoing' ? h('i', { class: 'live-dot' }) : null, m.title, h('span', { class: 'n', text: by(s).length }))),
    ];

    const festBtns = (usedFests.length > 0 && (usedFests.length > 1 || hasGeneral))
      ? [
          h('button', { type: 'button', class: 'chip-btn', 'aria-pressed': String(!activeFest), on: { click: () => { activeFest = ''; render(); } } }, 'All programs'),
          ...usedFests.map(slug => h('button', { type: 'button', class: 'chip-btn', 'aria-pressed': String(activeFest === slug), on: { click: () => { activeFest = slug; render(); } } }, festName(slug))),
          ...(hasGeneral ? [h('button', { type: 'button', class: 'chip-btn', 'aria-pressed': String(activeFest === 'general'), on: { click: () => { activeFest = 'general'; render(); } } }, 'Club events')] : []),
        ]
      : [];

    tabs.replaceChildren(...statusBtns, ...(festBtns.length ? [h('span', { class: 'chip-sep', 'aria-hidden': 'true' }), ...festBtns] : []));

    const grid = list => h('div', { class: 'ev-grid' }, list.map(CS.eventCard));
    if (view === 'all') {
      root.replaceChildren(...['ongoing', 'upcoming', 'earlier'].filter(s => s !== 'ongoing' || by(s).length).map(s => {
        const list = by(s), m = META[s], shown = list.slice(0, 6);
        return h('section', { class: 'ev-section', 'aria-labelledby': `h-${s}` },
          h('div', { class: 'sec-head' },
            h('h2', { class: 'sec-title display', id: `h-${s}` }, h('span', { class: 'hash', text: '#' }), m.title),
            list.length > 6 ? h('a', { class: 'btn btn-crimson', href: m.href, text: `All ${list.length} →` }) : null),
          list.length ? grid(shown) : h('p', { class: 'empty', text: m.empty }));
      }));
    } else {
      const list = by(view);
      root.replaceChildren(list.length ? grid(list) : h('p', { class: 'empty', text: META[view].empty }));
    }
    CS.reveal(root);
  };

  render();
})();
