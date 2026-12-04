// First-run data: the club's recruitment form, a starter announcement and the starter photos. In local development
// (file store) it also adds demo events and teams so every page has something to show; production starts without them.
'use strict';
const crypto = require('node:crypto');
const { uid, now } = require('./validate');
const { carpeEvents } = require('./carpe-events');
const { DEFAULT_SITE, DEFAULT_FESTS } = require('./site-config');

const FORM_TITLE = 'Join Cultural Section';
const CARPE_FORM_TITLE = 'Carpe Diem 2026 — Event Registration';

function carpeRegistrationForm() {
  const q = (label, type, required, options = [], help = '', prefill = '') => ({ id: uid(), label, type, required, options, help, prefill });
  return {
    id: uid(), exportKey: crypto.randomBytes(16).toString('hex'), createdAt: now(), active: true,
    title: CARPE_FORM_TITLE,
    description: [
      'Register to perform, compete, or participate in Carpe Diem 2026 (Week 1: Dec 12–18 & Week 2: Dec 21–27) at IIT Patna Campus.',
      'Solo performers and teams are both welcome. Pick the events you want to join and tell us a little about your act or team.',
    ].join('\n\n'),
    note: 'Pick as many events as you like. For team events (Beg, Borrow & Steal and Photography & Videography), one teammate can submit for the squad and list the team members below.',
    thanks: 'You are registered for Carpe Diem 2026! Our Cultural Section team will reach out with slot timings and venue updates soon.',
    sheetWebhook: '', sheetStatus: null,
    fields: [
      q('Full Name', 'text', true, [], '', 'name'),
      q('University Roll Number', 'text', true),
      q('Contact Number', 'tel', true, [], '', 'phone'),
      q('College Email ID', 'email', true, [], '', 'email'),
      q('Which Carpe Diem event(s) are you registering for?', 'checkbox', true, [
        'Awaaz-e-Mehfil (Poetry, Shayari & Singing)',
        'Laugh Tank (Dance, Stand-Up & Latent Show)',
        'Beg, Borrow & Steal (Team Event)',
        'Photography & Videography (Team Event)',
        'Bhajan Evening',
        'Bonfire Night',
      ]),
      q('Which festival week are you participating in?', 'radio', true, ['Week 1 (Dec 12–18)', 'Week 2 (Dec 21–27)', 'Both Weeks']),
      q('Participation Type', 'radio', true, ['Solo', 'Team']),
      q('Team Name & Member Names (if participating as a team)', 'textarea', false, [], 'Skip if registering solo.'),
      q('Performance / Entry Details or Technical Requirements', 'textarea', false, [], 'Share your art form, song/piece title, instrument, backing track or mic needs.'),
    ],
  };
}

// The club's recruitment form (about text, note and the 12 questions).
function defaultForm() {
  const q = (label, type, required, options = [], help = '', prefill = '') => ({ id: uid(), label, type, required, options, help, prefill });
  return {
    id: uid(), exportKey: crypto.randomBytes(16).toString('hex'), createdAt: now(), active: true,
    title: FORM_TITLE,
    description: [
      'It started in 2024 with a simple realisation. Students at IIT Patna had energy, enthusiasm, and talent bursting to be heard — and wanted a vibrant cultural home on campus to bring that energy together.',
      'Cultural Section was born not as just another group, but as a home for talent, creativity, and cultural expression built by IIT Patna students who believe culture is not a break from academics — it is the very thing that makes a campus community feel alive. We are the space for Dance, Music, Art, Comedy, Poetry, Drama, and every other form of creative expression.',
      'From open mics, acoustic evenings, and drama rehearsals to flagship campus festivals like Carpe Diem, we bring students across IIT Patna together through shared stages, performances, and memories that last long after graduation.',
      'Now we are looking for enthusiastic, creative, and dedicated IIT Patna students who want to perform, contribute ideas, organise campus events, manage activities, and make Cultural Section more active and engaging than ever before.',
      'This is a place where your ideas are heard, where your talent finds a stage, and where the work you put in turns into memories you will carry with you long after you leave. If you have ever wanted to build something creative, organise something that brings campus together, or simply be part of a team that celebrates expression in every form, this is your invitation to join us.',
    ].join('\n\n'),
    note: 'Before your interview begins, here is a small note just for you. First of all, all the best. We genuinely encourage you to be authentic and share your real thoughts, ideas, interests, and experiences, and there is absolutely no need to prepare perfect or rehearsed answers because we are not looking for polished scripts, we are looking for the real you, your creativity, your perspective, and what you can bring to this section. Feel free to answer in English or Hinglish, whichever language you are most comfortable in, and please do not worry about grammar or choosing the perfect words, just express yourself naturally. Be yourself, be honest, and enjoy the conversation, because we are genuinely looking forward to getting to know you, and all the best.',
    thanks: 'Thank you for applying to Cultural Section! Your response has been received, and our team will get in touch with you about your interview soon. All the best!',
    sheetWebhook: '', sheetStatus: null,
    fields: [
      q('Full Name', 'text', true, [], '', 'name'),
      q('University Roll Number', 'text', true),
      q('Contact Number', 'tel', true, [], '', 'phone'),
      q('Course / Programme', 'text', true, [], 'For example: B.Tech, M.Tech, BSc/BS, BBA, MBA, M.Sc, PhD'),
      q('Current Semester', 'radio', true, ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']),
      q('College Email ID', 'email', true, [], '', 'email'),
      q('Tell us a little about yourself. What are your hobbies, interests, and things you enjoy doing in your free time?', 'textarea', true),
      q('What interests you about joining Cultural Section, and why would you like to be a part of our club?', 'textarea', true),
      q('Are you associated with any other club, society, or student organisation at IIT Patna? If yes, please mention its name and your role.', 'textarea', true, [], 'If not, just write “No”.'),
      q('Which cultural activities interest you the most? (Dance, Music, Art, Comedy, Photography, Content Creation, Event Management, or anything else.) Tell us a little about your interests or experience.', 'textarea', true),
      q('Suppose we are organising a campus cultural event at IIT Patna. What creative idea or activity would you suggest to make it interesting and engaging for students?', 'textarea', true),
      q('Being a club member also requires teamwork, responsibility, and time management. How would you manage your academics alongside club activities, events, and assigned responsibilities?', 'textarea', true),
    ],
  };
}

const PHOTO_POS = {
  'gallery-01.jpeg': '50% 35%', 'gallery-02.jpeg': '50% 35%', 'gallery-03.jpeg': '50% 35%',
  'gallery-04.jpeg': '50% 25%', 'gallery-05.jpeg': '50% 25%',
  'gallery-06.jpeg': '50% 30%', 'gallery-07.jpeg': '40% 28%', 'gallery-08.jpeg': '40% 35%',
};
const STARTER_MEDIA = [
  ['/media/gallery/gallery-01.jpeg', 'Sayonara — Farewell 2K26 stage group', 'Events', 'image'],
  ['/media/gallery/gallery-02.jpeg', 'Sayonara — Cultural felicitation on stage', 'Events', 'image'],
  ['/media/gallery/gallery-03.jpeg', 'Sayonara — Farewell memories', 'Events', 'image'],
  ['/media/gallery/gallery-04.jpeg', 'Guest of Honour felicitation', 'Events', 'image'],
  ['/media/gallery/gallery-05.jpeg', 'Stage memento presentation', 'Events', 'image'],
  ['/media/gallery/gallery-06.jpeg', 'Open mic — acoustic guitar set', 'Performances', 'image'],
  ['/media/gallery/gallery-07.jpeg', 'Poetry recital on stage', 'Performances', 'image'],
  ['/media/gallery/gallery-08.jpeg', 'Drama script reading & rehearsal', 'Rehearsals', 'image'],
  ['/media/gallery/gallery-video-01.mp4', 'Cultural night highlight reel 1', 'Videos', 'video'],
  ['/media/gallery/gallery-video-02.mp4', 'Cultural night highlight reel 2', 'Videos', 'video'],
  ['/media/gallery/gallery-video-03.mp4', 'Cultural night highlight reel 3', 'Videos', 'video'],
  ['/media/gallery/gallery-video-04.mp4', 'Cultural night highlight reel 4', 'Videos', 'video'],
];

/** Local "YYYY-MM-DDTHH:mm" for an instant shifted by `days` — used only to make demo events relative to today. */
function localStamp(days, hour, offsetMin = 330) {
  const d = new Date(Date.now() + days * 864e5 + offsetMin * 60000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString().slice(0, 16);
}

/** Everything a brand-new install starts with, as { collection: [docs] }. */
function seedDocs({ demo = false } = {}) {
  const regForm = Object.assign(carpeRegistrationForm(), { ord: -2 });
  const joinForm = Object.assign(defaultForm(), { ord: -1 });
  const docs = {
    forms: [regForm, joinForm],
    announcements: [{ id: uid(), title: 'Carpe Diem 2026 — Schedule Live', body: 'Week 1 (Dec 12–18) and Week 2 (Dec 21–27) lineups are out! Check the schedule and register to perform or volunteer.', date: now().slice(0, 10) }],
    photos: STARTER_MEDIA.map(([src, caption, category, kind], i) => {
      const file = src.split('/').pop();
      return { id: uid(), src, kind, caption, category, pos: PHOTO_POS[file] || '50% 30%', ord: i };
    }),
    events: carpeEvents(now(), regForm.id), teams: [],
    site: [{ ...DEFAULT_SITE, clubFormId: joinForm.id }],
    fests: [{ ...DEFAULT_FESTS[0], formId: regForm.id, createdAt: now() }],
  };
  if (demo) {
    const form = docs.forms[0].id;
    const ev = (title, summary, venue, category, start, end, extra = {}) => ({ id: uid(), createdAt: now(), title, summary, description: summary + ' Everyone at IIT Patna is welcome — bring a friend, bring your talent, bring your energy.', venue, category, start, end, statusOverride: '', formId: '', image: '', photos: [], ...extra });
    docs.events.push(
      ev('Open Mic Night', 'Acoustic sets, poetry and stand-up on campus.', 'IIT Patna Campus', 'Music', localStamp(-40, 18), localStamp(-40, 21), {
        image: '/img/music-guitar.webp',
        photos: [
          { src: '/img/music-guitar.webp', caption: 'Acoustic set on stage' },
          { src: '/img/poetry-recital.webp', caption: 'Poetry recital' },
        ],
      }),
      ev('Stagecraft & Script Reading', 'Behind the scenes with our drama and spoken-word crew.', 'IIT Patna Campus', 'Drama', localStamp(-90, 17), localStamp(-90, 19), {
        image: '/img/drama-rehearsal.webp',
        photos: [
          { src: '/img/drama-rehearsal.webp', caption: 'Drama script reading' },
        ],
      }),
    );
    // Link the first showcase event to the recruitment form in local demo mode
    if (docs.events[0]) docs.events[0].formId = form;
  }
  return docs;
}

module.exports = { defaultForm, carpeRegistrationForm, seedDocs, PHOTO_POS, localStamp, CARPE_FORM_TITLE };
