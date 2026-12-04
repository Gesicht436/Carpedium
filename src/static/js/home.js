// The Cultural Section homepage (/): hydrates hero, featured fest spotlight (Carpe Diem),
// announcements, upcoming events, leadership snapshot and gallery highlights from /api/home.
(() => {
  'use strict';
  const { h, api } = CS;
  const setText = (id, v) => { const el = document.getElementById(id); if (el && v) el.textContent = v; };
  const festHref = f => (f.slug === 'carpe-diem' ? '/carpe-diem' : `/fest?s=${encodeURIComponent(f.slug)}`);

  (async () => {
    let data;
    try { data = await api('/api/home'); }
    catch {
      const evGrid = document.getElementById('home-events-grid');
      if (evGrid) evGrid.replaceChildren(h('p', { class: 'empty' }, 'Could not load upcoming events right now. ', h('a', { href: '/events', text: 'Browse events →' })));
      return;
    }

    const { site, fests = [], announcements = [], events = [], photos = [] } = data;

    if (site) {
      setText('cs-hero-eyebrow', site.heroEyebrow);
      setText('cs-hero-title', site.heroTitle);
      setText('cs-hero-tagline', site.heroTagline);
      setText('cs-hero-lead', site.heroLead);
      setText('cs-hero-primary', site.heroPrimaryText);
      setText('cs-hero-secondary', site.heroSecondaryText);
      setText('about-kicker', site.aboutKicker);
      setText('about-title', site.aboutTitle);
      setText('about-body', site.aboutBody);
      setText('about-hype', site.hypeLine);
      setText('lead-name', site.leadName);
      setText('lead-role', site.leadRole);
      setText('lead-note', site.leadNote);
      const footLead = document.getElementById('foot-lead');
      if (footLead && site.leadName) {
        footLead.replaceChildren('Under the leadership of ', h('b', { text: site.leadName }), `, ${site.leadRole || 'General Secretary, The Cultural Section'}.`);
      }
    }

    // Featured fest spotlight (Carpe Diem or admin-selected fest)
    const featured = (site?.featuredFestSlug && fests.find(f => f.slug === site.featuredFestSlug))
      || fests.find(f => f.featured)
      || fests[0];
    const spotSec = document.getElementById('fest-spotlight');
    if (featured && spotSec) {
      const href = festHref(featured);
      const img = document.getElementById('spot-banner');
      if (img && featured.banner) {
        img.src = featured.banner;
        img.alt = `${featured.name} banner`;
      }
      const imgLink = document.getElementById('spot-link-img');
      if (imgLink) imgLink.href = href;
      setText('spot-kicker', `Flagship Festival${featured.datesLabel ? ' · ' + featured.datesLabel : ''}`);
      setText('spot-title', featured.name);
      const tagParts = [featured.tagline, featured.subtitle].filter(Boolean);
      setText('spot-tag', tagParts.join(' · '));
      setText('spot-desc', featured.description);
      const cta = document.getElementById('spot-cta');
      if (cta) { cta.href = href; cta.textContent = `Explore ${featured.name} →`; }
      const sched = document.getElementById('spot-sched');
      if (sched) {
        sched.href = featured.slug === 'carpe-diem' ? '/carpe-diem#schedule' : `${href}#fest-events`;
      }
      const secBtn = document.getElementById('cs-hero-secondary');
      if (secBtn) {
        secBtn.href = href;
        if (!site?.heroSecondaryText || site.featuredFestSlug !== 'carpe-diem') secBtn.textContent = `Explore ${featured.name} →`;
      }
      const weeks = document.getElementById('spot-weeks');
      if (weeks) {
        const chips = [];
        if (featured.week1Label) chips.push(h('span', { class: 'spot-chip' }, h('b', { text: featured.week1Label }), ' ', featured.week1Dates || ''));
        if (featured.week2Label) chips.push(h('span', { class: 'spot-chip' }, h('b', { text: featured.week2Label }), ' ', featured.week2Dates || ''));
        weeks.replaceChildren(...chips);
        weeks.hidden = !chips.length;
      }
      const others = fests.filter(f => f.id !== featured.id);
      const otherWrap = document.getElementById('other-fests');
      if (otherWrap && others.length) {
        otherWrap.hidden = false;
        otherWrap.replaceChildren(
          h('span', { class: 'other-fests-label', text: 'More from The Cultural Section:' }),
          ...others.map(f => h('a', { class: 'chip-btn', href: festHref(f) }, f.name, f.datesLabel ? h('span', { class: 'n', text: f.datesLabel }) : null))
        );
      }
    } else if (spotSec && !fests.length) {
      spotSec.hidden = true;
    }

    // Announcements
    const newsSec = document.getElementById('home-news');
    const newsGrid = document.getElementById('news-grid');
    if (newsSec && newsGrid && announcements.length) {
      newsSec.hidden = false;
      newsGrid.replaceChildren(...announcements.map(a => h('article', { class: 'news-card reveal' },
        h('span', { class: 'news-date', text: a.date }),
        h('h3', { text: a.title }),
        a.body ? h('p', { text: a.body }) : null)));
      CS.reveal(newsSec);
    }

    // Upcoming & ongoing events
    const evGrid = document.getElementById('home-events-grid');
    if (evGrid) {
      if (events.length) {
        evGrid.replaceChildren(...events.map(CS.eventCard));
        CS.reveal(evGrid);
      } else {
        evGrid.replaceChildren(h('p', { class: 'empty' }, 'No upcoming events announced yet — check ', h('a', { href: '/carpe-diem', text: 'Carpe Diem' }), ' or ', h('a', { href: '/events', text: 'earlier events' }), '.'));
      }
    }

    // Gallery strip
    const galSec = document.getElementById('home-gallery');
    const galGrid = document.getElementById('home-gal-grid');
    if (galSec && galGrid && photos.length) {
      galSec.hidden = false;
      const top = photos.slice(0, 4);
      galGrid.replaceChildren(...top.map((p, i) => CS.photoTile(p, top, i)));
      CS.reveal(galSec);
    }
  })();
})();
