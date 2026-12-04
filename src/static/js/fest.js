// Dynamic fest hub (/fest?s=<slug>) for any future festival created in /console -> Site & Fests.
(() => {
  'use strict';
  const { h, api } = CS;
  const root = document.getElementById('fest-root');
  const slug = new URLSearchParams(location.search).get('s') || '';

  (async () => {
    if (!slug) { location.replace('/carpe-diem'); return; }
    try {
      const { fest, events } = await api(`/api/fests/${encodeURIComponent(slug)}`);
      document.title = `${fest.name} · The Cultural Section · IIT Patna`;
      root.replaceChildren(
        h('section', { class: 'cd-hero' },
          h('div', { class: 'garland', 'aria-hidden': 'true' }),
          h('div', { class: 'wrap hero-in' },
            h('div', { class: 'scroll-banner' },
              fest.eyebrow ? h('p', { class: 'eyebrow', text: fest.eyebrow }) : null,
              h('h1', { class: 'cd-title', text: fest.name }),
              fest.tagline ? h('p', { class: 'cd-tag', text: fest.tagline }) : null,
              fest.subtitle ? h('p', { class: 'cd-sub', text: fest.subtitle }) : null),
            fest.datesLabel ? h('ul', { class: 'date-badges' }, h('li', {}, h('b', { text: 'Dates' }), h('span', { text: fest.datesLabel }))) : null,
            h('div', { class: 'hero-cta' },
              h('a', { class: 'btn btn-saffron btn-lg', href: '#fest-events', text: 'See events →' }),
              fest.formId ? h('a', { class: 'btn btn-ghost btn-lg', href: `/join?f=${encodeURIComponent(fest.formId)}`, text: 'Register now' }) : null),
            fest.hypeLine ? h('p', { class: 'hype', text: fest.hypeLine }) : null),
          h('div', { class: 'crowd', 'aria-hidden': 'true' })),
        h('section', { class: 'sec parch about-sec' },
          h('div', { class: 'wrap' },
            fest.banner ? h('figure', { class: 'fest-banner reveal in' }, h('img', { src: fest.banner, alt: `${fest.name} banner` })) : null,
            h('p', { class: 'kicker' }, h('a', { class: 'back-link', href: '/', text: '← The Cultural Section' }), ' · Festival'),
            h('h2', { class: 'sec-title display', text: fest.name }),
            fest.description ? h('p', { class: 'lead-dark', text: fest.description }) : null)),
        h('section', { class: 'sec parch', id: 'fest-events' },
          h('div', { class: 'wrap' },
            h('div', { class: 'sec-head' },
              h('h2', { class: 'sec-title display', text: 'Events & schedule' }),
              h('p', { class: 'sec-note', text: `${events.length} event${events.length === 1 ? '' : 's'} in ${fest.name}.` })),
            events.length ? h('div', { class: 'ev-grid' }, events.map(CS.eventCard)) : h('p', { class: 'empty', text: 'Sub-events will be announced here soon.' }))));
      CS.reveal(root);
    } catch {
      root.replaceChildren(h('div', { class: 'wrap sec' },
        h('p', { class: 'empty' }, 'That festival page could not be found. ', h('a', { href: '/', text: 'Back to The Cultural Section →' }))));
    }
  })();
})();
