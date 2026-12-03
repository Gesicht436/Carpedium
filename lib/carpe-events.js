// Canonical Carpe Diem 2026 festival events (Week 1 Dec 12–18, Week 2 Dec 21–27).
// Deterministic 12-hex IDs let seed-carpe-diem.js run idempotently against local file store or production Postgres.
// Clock times and "IIT Patna Campus" venue are editable defaults — adjust them in /console -> Events.
'use strict';

function carpeEvents(createdAt = new Date().toISOString()) {
  const mk = (id, title, start, end, opts = {}) => ({
    id,
    createdAt,
    title,
    summary: opts.summary || '',
    description: opts.description || opts.summary || '',
    venue: opts.venue || 'IIT Patna Campus',
    category: opts.category || '',
    start,
    end,
    statusOverride: '',
    formId: '',
    image: opts.image || '',
    photos: [],
    week: opts.week,
    tier: opts.tier,
    teamEvent: !!opts.teamEvent,
    quote: opts.quote || '',
    icon: opts.icon || '',
    capacity: 0,
  });

  return [
    // -------- Week 1: Dec 12 – 18, 2026 --------
    mk('cd2601000001', 'Awaaz-e-Mehfil', '2026-12-12T18:00', '2026-12-12T21:00', {
      week: 'week1',
      tier: 'major',
      icon: 'mic',
      category: 'Poetry & Music',
      image: '/img/poetry-recital.webp',
      summary: 'Talent showcase: Kavita (poetry), Shayari, live singing & mimicry',
      quote: 'Some feelings are better expressed than spoken. A confluence of words and melody.',
      description: 'Week 1 · Carpe Diem 2026. A showcase of Kavita, Shayari, live singing and mimicry. Bring your voice, your verses, and a moment worth remembering.',
    }),
    mk('cd2601000002', 'Laugh Tank', '2026-12-13T18:00', '2026-12-13T21:00', {
      week: 'week1',
      tier: 'major',
      icon: 'masks',
      category: 'Comedy & Variety',
      image: '/img/drama-rehearsal.webp',
      summary: 'Performing arts & variety: dancing, stand-up comedy, fun acts & Latent Show',
      quote: 'High-energy moves, unfiltered comedy, and hidden campus talents.',
      description: 'Week 1 · Carpe Diem 2026. High-energy moves, unfiltered stand-up comedy, fun acts, and the Latent Show all on one stage.',
    }),
    mk('cd2601000003', 'Beg, Borrow & Steal', '2026-12-12T14:00', '2026-12-12T17:00', {
      week: 'week1',
      tier: 'minor',
      teamEvent: true,
      icon: 'search',
      category: 'Fun Acts',
      summary: 'The ultimate scavenger hunt. Beg it. • Borrow it. • Steal it. • Win it.',
      description: 'Week 1 · Team event. Race across campus with your squad to track down prompts, trade, improvise and finish first.',
    }),
    mk('cd2601000004', 'Photography & Videography', '2026-12-13T10:00', '2026-12-13T18:00', {
      week: 'week1',
      tier: 'minor',
      teamEvent: true,
      icon: 'camera',
      category: 'Visual Arts',
      summary: 'On-campus visual storytelling challenge. Capture • Create • Compete.',
      description: 'Week 1 · Team event. Capture the energy of Carpe Diem across campus and submit your visual story before the deadline.',
    }),
    mk('cd2601000005', 'Bhajan', '2026-12-15T18:30', '2026-12-15T20:30', {
      week: 'week1',
      tier: 'minor',
      icon: 'diya',
      category: 'Music',
      summary: 'An evening of devotion and soulful singing.',
      description: 'Week 1 · Carpe Diem 2026. Gather for a calm, soulful evening of devotional music and acoustic melodies.',
    }),
    mk('cd2601000006', 'Bonfire Night', '2026-12-18T19:00', '2026-12-18T22:00', {
      week: 'week1',
      tier: 'minor',
      icon: 'fire',
      category: 'Music & Stories',
      image: '/img/music-guitar.webp',
      summary: 'Winter nights & warm vibes: an acoustic evening of songs, stories and warmth under the stars.',
      description: 'Week 1 · Carpe Diem 2026. Close out Week 1 around the fire with unplugged songs, stories and campus camaraderie.',
    }),

    // -------- Week 2: Dec 21 – 27, 2026 --------
    mk('cd2602000001', 'Photography & Videography', '2026-12-21T10:00', '2026-12-21T18:00', {
      week: 'week2',
      tier: 'minor',
      teamEvent: true,
      icon: 'camera',
      category: 'Visual Arts',
      summary: 'On-campus visual storytelling challenge. Capture • Create • Compete.',
      description: 'Week 2 · Team event. Capture the energy of Carpe Diem across campus and submit your visual story before the deadline.',
    }),
    mk('cd2602000002', 'Beg, Borrow & Steal', '2026-12-22T14:00', '2026-12-22T17:00', {
      week: 'week2',
      tier: 'minor',
      teamEvent: true,
      icon: 'search',
      category: 'Fun Acts',
      summary: 'The ultimate scavenger hunt. Beg it. • Borrow it. • Steal it. • Win it.',
      description: 'Week 2 · Team event. Race across campus with your squad to track down prompts, trade, improvise and finish first.',
    }),
    mk('cd2602000003', 'Bhajan', '2026-12-24T18:30', '2026-12-24T20:30', {
      week: 'week2',
      tier: 'minor',
      icon: 'diya',
      category: 'Music',
      summary: 'An evening of devotion and soulful singing.',
      description: 'Week 2 · Carpe Diem 2026. Gather for a calm, soulful evening of devotional music and acoustic melodies.',
    }),
    mk('cd2602000004', 'Laugh Tank', '2026-12-25T18:00', '2026-12-25T21:00', {
      week: 'week2',
      tier: 'major',
      icon: 'masks',
      category: 'Comedy & Variety',
      image: '/img/drama-rehearsal.webp',
      summary: 'Performing arts & variety: dancing, stand-up comedy, fun acts & Latent Show',
      quote: 'High-energy moves, unfiltered comedy, and hidden campus talents.',
      description: 'Week 2 · Carpe Diem 2026. High-energy moves, unfiltered stand-up comedy, fun acts, and the Latent Show all on one stage.',
    }),
    mk('cd2602000005', 'Bonfire Night', '2026-12-26T19:00', '2026-12-26T22:00', {
      week: 'week2',
      tier: 'minor',
      icon: 'fire',
      category: 'Music & Stories',
      image: '/img/music-guitar.webp',
      summary: 'Winter nights & warm vibes: an acoustic evening of songs, stories and warmth under the stars.',
      description: 'Week 2 · Carpe Diem 2026. Gather around the fire for unplugged songs, stories and winter warmth under the stars.',
    }),
    mk('cd2602000006', 'Awaaz-e-Mehfil', '2026-12-27T18:00', '2026-12-27T21:00', {
      week: 'week2',
      tier: 'major',
      icon: 'mic',
      category: 'Poetry & Music',
      image: '/img/poetry-recital.webp',
      summary: 'Talent showcase: Kavita (poetry), Shayari, live singing & mimicry',
      quote: 'Some feelings are better expressed than spoken. A confluence of words and melody.',
      description: 'Week 2 · Carpe Diem 2026. Grand finale showcase of Kavita, Shayari, live singing and mimicry.',
    }),
  ];
}

module.exports = { carpeEvents };
