// Teams page: one coloured section per team with its members. Everything comes from /api/teams (admin-editable).
(async () => {
  'use strict';
  const { h, api } = CS;
  const root = document.getElementById('teams-root'), jump = document.getElementById('team-jump');
  let teams = [];
  try { teams = (await api('/api/teams')).teams; }
  catch (e) { root.replaceChildren(h('p', { class: 'empty', text: 'Could not load the teams. Please refresh.' })); return; }
  if (!teams.length) { root.replaceChildren(h('p', { class: 'empty', text: 'Teams will be announced soon.' })); return; }

  const initials = n => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
  const member = m => h('article', { class: 'member reveal' },
    h('div', { class: 'avatar-box' }, h('span', { class: 'ini', 'aria-hidden': 'true', text: initials(m.name) }), m.photo ? CS.img(m.photo) : null),
    h('div', { class: 'member-body' },
      m.role ? h('span', { class: 'role', text: m.role }) : null,
      h('h3', { text: m.name }),
      m.bio ? h('p', { text: m.bio }) : null,
      m.instagram || m.linkedin ? h('div', { class: 'social' },
        m.instagram ? h('a', { href: m.instagram, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${m.name} on Instagram`, text: 'Instagram' }) : null,
        m.linkedin ? h('a', { href: m.linkedin, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${m.name} on LinkedIn`, text: 'LinkedIn' }) : null) : null));

  root.replaceChildren(...teams.map(t => h('section', { class: `team acc-${t.accent}`, id: `team-${t.id}`, 'aria-labelledby': `th-${t.id}` },
    h('div', { class: 'team-head reveal' },
      h('div', {}, h('span', { class: 'tag', text: 'Team' }), h('h2', { class: 'display', id: `th-${t.id}`, text: t.name }),
        t.tagline ? h('p', { text: t.tagline }) : null, t.description ? h('p', { text: t.description }) : null),
      h('div', { class: 'team-count', 'aria-label': `${t.members.length} members` }, h('div', {}, h('b', { text: t.members.length }), h('span', { text: t.members.length === 1 ? 'member' : 'members' })))),
    t.members.length ? h('div', { class: 'members' }, t.members.map(member)) : h('p', { class: 'empty', text: 'Members will be announced soon.' }))));

  if (teams.length > 1) {
    jump.hidden = false;
    jump.replaceChildren(...teams.map(t => h('a', { class: 'chip-btn', href: `#team-${t.id}`, text: t.name })));
  }
  CS.reveal(root);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); // anchors added after load
})();
