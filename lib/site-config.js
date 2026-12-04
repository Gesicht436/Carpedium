// Default site settings for The Cultural Section and its flagship fests (e.g., Carpe Diem).
// Stored in the generic docs collection ('site' and 'fests') so the admin console controls the whole website.
'use strict';

const DEFAULT_SITE = {
  id: 'main',
  orgName: 'The Cultural Section',
  institute: 'Indian Institute of Technology Patna',
  heroEyebrow: 'Indian Institute of Technology Patna · Est. 2024',
  heroTitle: 'The Cultural Section',
  heroTagline: 'Where Campus Talent Takes the Stage',
  heroLead: 'Music, dance, poetry, drama, stand-up comedy, and visual arts — building a year-round rhythm of campus culture at IIT Patna.',
  heroPrimaryText: 'Join The Section →',
  heroSecondaryText: 'Explore Carpe Diem →',
  aboutKicker: 'About The Cultural Section',
  aboutTitle: 'A creative home across campus',
  aboutBody: 'From open mics, acoustic evenings, and drama rehearsals to flagship campus festivals like Carpe Diem, The Cultural Section brings IIT Patna students together across every art form.',
  hypeLine: 'Be there. Create it. Live it.',
  leadName: 'Roshan',
  leadRole: 'General Secretary, The Cultural Section',
  leadNote: 'The Cultural Section is led and built by the students of Indian Institute of Technology Patna.',
  featuredFestSlug: 'carpe-diem',
  clubFormId: '',
};

const DEFAULT_FESTS = [
  {
    id: 'fecd20260001',
    slug: 'carpe-diem',
    name: 'Carpe Diem',
    eyebrow: 'The Cultural Section · IIT Patna presents',
    tagline: 'Seize the Moment',
    subtitle: 'Six Stages. Countless Talents. One Vibe.',
    datesLabel: 'December 12 – 27, 2026',
    week1Label: 'Week 1',
    week1Dates: 'December 12 – 18',
    week2Label: 'Week 2',
    week2Dates: 'December 21 – 27',
    banner: '/img/posters/carpe-diem-banner.jpeg',
    description: 'Carpe Diem is the flagship cultural festival of The Cultural Section at IIT Patna — spanning two December weeks across open mic, stand-up comedy, poetry, music, fun acts, and slam.',
    hypeLine: 'Be There. Feel It. Live It.',
    formId: '',
    active: true,
    featured: true,
    ord: 0,
  },
];

function resolveClubFormId(site, forms = []) {
  const active = forms.filter(f => f.active);
  if (site?.clubFormId && active.some(f => f.id === site.clubFormId)) return site.clubFormId;
  const club = active.find(f => /join.*cultural section/i.test(f.title || ''));
  return club ? club.id : (active[0]?.id || '');
}

function resolveSite(raw = null, forms = []) {
  const merged = { ...DEFAULT_SITE, ...(raw && typeof raw === 'object' ? raw : {}), id: 'main' };
  merged.clubFormId = resolveClubFormId(merged, forms);
  return merged;
}

function resolveFest(raw = {}) {
  const base = raw.slug === 'carpe-diem' ? DEFAULT_FESTS[0] : {};
  return {
    id: raw.id || '',
    slug: raw.slug || '',
    name: raw.name || '',
    eyebrow: raw.eyebrow ?? base.eyebrow ?? 'The Cultural Section · IIT Patna presents',
    tagline: raw.tagline ?? base.tagline ?? '',
    subtitle: raw.subtitle ?? base.subtitle ?? '',
    datesLabel: raw.datesLabel ?? base.datesLabel ?? '',
    week1Label: raw.week1Label ?? base.week1Label ?? 'Week 1',
    week1Dates: raw.week1Dates ?? base.week1Dates ?? '',
    week2Label: raw.week2Label ?? base.week2Label ?? 'Week 2',
    week2Dates: raw.week2Dates ?? base.week2Dates ?? '',
    banner: raw.banner ?? base.banner ?? '',
    description: raw.description ?? base.description ?? '',
    hypeLine: raw.hypeLine ?? base.hypeLine ?? '',
    formId: raw.formId || '',
    active: raw.active !== false,
    featured: !!raw.featured,
    ord: Number.isFinite(raw.ord) ? raw.ord : 0,
    createdAt: raw.createdAt || '',
  };
}

module.exports = { DEFAULT_SITE, DEFAULT_FESTS, resolveClubFormId, resolveSite, resolveFest };
