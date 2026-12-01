// Shows the club's data-contact address when the owner has set CLUB_CONTACT_EMAIL.
(async () => {
  'use strict';
  try {
    const { contact } = await CS.authConfig();
    const el = document.getElementById('contact');
    if (contact && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) el.replaceChildren('Write to us at ', CS.h('a', { href: `mailto:${contact}`, text: contact }), ' to ask a question, correct something or make a complaint.');
  } catch { /* keep the fallback text */ }
})();
