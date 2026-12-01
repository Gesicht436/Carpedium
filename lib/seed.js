// First-run data: the club's recruitment form, a starter announcement and the starter photos. In local development
// (file store) it also adds demo events and teams so every page has something to show; production starts without them.
'use strict';
const crypto = require('node:crypto');
const { uid, now } = require('./validate');

const FORM_TITLE = 'Join The Cultural Section';
// The club's recruitment form (about text, note and the 12 questions).
function defaultForm() {
  const q = (label, type, required, options = [], help = '', prefill = '') => ({ id: uid(), label, type, required, options, help, prefill });
  return {
    id: uid(), exportKey: crypto.randomBytes(16).toString('hex'), createdAt: now(), active: true,
    title: FORM_TITLE,
    description: [
      'It started in 2024 with a simple realisation. The hybrid programmes at IIT Patna had energy, enthusiasm, and students bursting with talent, but no cultural team to give that energy a home. Cultural events came alive during the immersion weeks, performances lit up the campus, laughter echoed through the halls, and students discovered sides of themselves they never knew existed, and then the campus would empty and all of that spark would quietly fade away.',
      'Someone had to catch that spark before it disappeared, and that is exactly how The Cultural Section was born, not as just another group but as a home for talent, creativity, and cultural expression built by students who believed that culture is not a break from academics but the very thing that makes a community feel alive. We are the place for Dance, Music, Art, Comedy, and every other form of creative expression, a space where students get to showcase their talents, explore their interests, and build something together that they will remember long after their degrees are done.',
      'In the beginning we were an offline family, organising events and activities during the campus immersion programmes, bringing students together through performances and shared memories they carried back with them. Those immersion weeks were magical in their own way, a burst of colour and sound and nervous first performances that turned strangers into friends, but they were also short, and we watched far too many talented students pour their hearts into a single evening and then have nowhere to take that energy for the rest of the year.',
      'Somewhere along the way we realised that culture cannot live inside a few calendar days, and so we began to grow beyond the walls of offline events, introducing online events and initiatives that let more students participate, contribute, and become part of the story no matter where they are. What began as a way to stay connected slowly turned into something bigger, a space where a student in one corner of the country could share a song, a sketch, a comedy bit, or a dance clip and find an audience that genuinely cared.',
      'Now we are stepping into a new chapter, no longer limited to a few days of immersion but carrying that same energy forward through online events across the entire academic year, building a rhythm that keeps the creative spirit alive from the first month to the last. And as we step into this new chapter we are looking for enthusiastic, creative, and dedicated students who want to contribute ideas, organise events, manage activities, and make this section more active and engaging than ever before, because our vision has always been simple, to bring students together through creativity, celebrate diverse talents, and create memorable cultural experiences both online and offline.',
      'This is a place where your ideas are heard, where your talent finds a stage, and where the work you put in turns into memories you will carry with you long after you leave. If you have ever wanted to build something creative, to organise something that makes people smile, or to simply be part of a team that celebrates expression in every form, this is your invitation to join us and help write the next chapter of our story.',
    ].join('\n\n'),
    note: 'Before your interview begins, here is a small note just for you. First of all, all the best. We genuinely encourage you to be authentic and share your real thoughts, ideas, interests, and experiences, and there is absolutely no need to prepare perfect or rehearsed answers because we are not looking for polished scripts, we are looking for the real you, your creativity, your perspective, and what you can bring to this section. Feel free to answer in English or Hinglish, whichever language you are most comfortable in, and please do not worry about grammar or choosing the perfect words, just express yourself naturally. Be yourself, be honest, and enjoy the conversation, because we are genuinely looking forward to getting to know you, and all the best.',
    thanks: 'Thank you for applying to The Cultural Section! Your response has been received, and our team will get in touch with you about your interview soon. All the best!',
    sheetWebhook: '', sheetStatus: null,
    fields: [
      q('Full Name', 'text', true, [], '', 'name'),
      q('University Roll Number', 'text', true),
      q('Contact Number', 'tel', true, [], '', 'phone'),
      q('Course / Programme', 'text', true, [], 'For example: BBA, BSc-CSDA, MBA, M.Tech'),
      q('Current Semester', 'radio', true, ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']),
      q('College Email ID', 'email', true, [], '', 'email'),
      q('Tell us a little about yourself. What are your hobbies, interests, and things you enjoy doing in your free time?', 'textarea', true),
      q('What interests you about joining The Cultural Section, and why would you like to be a part of our club?', 'textarea', true),
      q('Are you associated with any other club, society, or student organisation on campus or in college? If yes, please mention its name and your role.', 'textarea', true, [], 'If not, just write “No”.'),
      q('Which cultural activities interest you the most? (Dance, Music, Art, Comedy, Photography, Content Creation, Event Management, or anything else.) Tell us a little about your interests or experience.', 'textarea', true),
      q('Suppose we are organising an online or offline cultural event. What creative idea or activity would you suggest to make it interesting and engaging for students?', 'textarea', true),
      q('Being a club member also requires teamwork, responsibility, and time management. How would you manage your academics alongside club activities, events, and assigned responsibilities?', 'textarea', true),
    ],
  };
}

const PHOTO_POS = {
  'farewell-2k26.webp': '50% 50%', 'music-guitar.webp': '50% 30%', 'poetry-recital.webp': '40% 28%',
  'award-1.webp': '50% 24%', 'drama-rehearsal.webp': '40% 35%', 'award-2.webp': '50% 30%',
};
const STARTER_PHOTOS = [
  ['farewell-2k26.webp', 'Sayonara — Farewell Party 2K26', 'Celebrations'],
  ['music-guitar.webp', 'Open mic — acoustic set', 'Performances'],
  ['poetry-recital.webp', 'Poetry recital', 'Performances'],
  ['award-1.webp', 'Recognition night', 'Celebrations'],
  ['drama-rehearsal.webp', 'Drama script reading', 'Rehearsals'],
  ['award-2.webp', 'Token of appreciation', 'Celebrations'],
];

/** Local "YYYY-MM-DDTHH:mm" for an instant shifted by `days` — used only to make demo events relative to today. */
function localStamp(days, hour, offsetMin = 330) {
  const d = new Date(Date.now() + days * 864e5 + offsetMin * 60000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString().slice(0, 16);
}

/** Everything a brand-new install starts with, as { collection: [docs] }. */
function seedDocs({ demo = false } = {}) {
  const docs = {
    forms: [Object.assign(defaultForm(), { ord: -1 })],
    announcements: [{ id: uid(), title: 'Sayonara — Farewell Party 2K26', body: 'Thank you to every performer, volunteer and graduating student who made the farewell unforgettable.', date: now().slice(0, 10) }],
    photos: STARTER_PHOTOS.map(([file, caption, category], i) => ({ id: uid(), src: `/img/${file}`, caption, category, pos: PHOTO_POS[file], ord: i })),
    events: [], teams: [],
  };
  if (demo) {
    const form = docs.forms[0].id;
    const ev = (title, summary, venue, category, start, end, extra = {}) => ({ id: uid(), createdAt: now(), title, summary, description: summary + ' Everyone is welcome — bring a friend, bring your talent, bring your energy.', venue, category, start, end, statusOverride: '', formId: '', image: '', ...extra });
    docs.events = [
      ev('Open Mic Night', 'Songs, poetry, stand-up and everything in between on one stage.', 'Online · Google Meet', 'Music', localStamp(6, 19), localStamp(6, 21), { image: '/img/music-guitar.webp', formId: form }),
      ev('Poetry Slam', 'Three rounds, one mic, zero rules about style.', 'Online · Discord stage', 'Poetry', localStamp(14, 18), localStamp(14, 20), { image: '/img/poetry-recital.webp' }),
      ev('Script Reading Live', 'Our drama crew reads the new season script out loud — come react.', 'Online · Google Meet', 'Drama', localStamp(0, 0), localStamp(0, 23), { image: '/img/drama-rehearsal.webp' }),
      ev('Sayonara — Farewell Party 2K26', 'A night of performances, awards and goodbyes for our graduating batch.', 'Campus auditorium', 'Celebration', localStamp(-40, 17), localStamp(-40, 22), { image: '/img/farewell-2k26.webp' }),
      ev('Recognition Night', 'Honouring the volunteers and performers who carried the year.', 'Campus auditorium', 'Awards', localStamp(-90, 18), localStamp(-90, 20), { image: '/img/award-1.webp' }),
    ];
    const m = (name, role, bio) => ({ id: uid(), name, role, bio, photo: '', instagram: '', linkedin: '' });
    docs.teams = [
      { id: uid(), ord: 1, name: 'Core Team', tagline: 'The ones who keep the stage lit.', description: 'Plans the year, owns the vision and says yes to your wildest ideas.', accent: 'crimson',
        members: [m('Aarav Sharma', 'Head', 'Plans the calendar and says yes to wild ideas.'), m('Diya Verma', 'Co-head', 'Keeps every event on time and on budget.'), m('Kabir Singh', 'Operations', 'Logistics, links and last-minute miracles.'), m('Meera Nair', 'Outreach', 'Gets the word out to every corner of campus.')] },
      { id: uid(), ord: 2, name: 'Performing Arts', tagline: 'Music, dance and drama.', description: 'Rehearsals, open mics and the big stage nights.', accent: 'magenta',
        members: [m('Ishaan Rao', 'Music lead', 'Guitar, vocals and the open-mic regulars.'), m('Sana Khan', 'Dance lead', 'Choreography for every festival.'), m('Rohan Das', 'Drama lead', 'Scripts, casting and blocking.')] },
      { id: uid(), ord: 3, name: 'Creative Studio', tagline: 'Design, content and photography.', description: 'Posters, reels, photo stories and everything you scroll past on our feed.', accent: 'saffron',
        members: [m('Tara Iyer', 'Design lead', 'Posters and brand.'), m('Vihaan Gupta', 'Photography', 'Faces and moments.'), m('Anika Roy', 'Content', 'Captions, reels and stories.'), m('Zayn Ali', 'Video', 'Edits the highlight reels.')] },
    ];
  }
  return docs;
}

module.exports = { defaultForm, seedDocs, PHOTO_POS, localStamp };
