// /me — profile, applications and data controls (download / delete / sign out).
(async () => {
  'use strict';
  const { h } = CS;
  const stage = document.getElementById('stage');
  const today = new Date().toISOString().slice(0, 10);
  let me;

  const show = el => { stage.replaceChildren(el); scrollTo({ top: 0, behavior: 'instant' }); };
  const msgBox = () => h('p', { class: 'jnote', role: 'status', hidden: true });
  const flash = (box, text, kind = 'ok') => { box.hidden = false; box.className = `jnote ${kind}`; box.textContent = text; };

  function gate() {
    const box = h('div', { class: 'gate-box' });
    show(h('section', { class: 'jcard center' },
      h('h1', { class: 'display jh', text: 'Sign in' }), h('p', { class: 'jlead', text: 'Sign in with Google to see your profile, applications and data.' }), box,
      h('p', { class: 'auth-hint' }, 'New here? ', h('a', { href: '/join', text: 'Join the club' }), '.')));
    CS.auth.mount(box, { onSignedIn: d => { me = d; page(); } });
  }

  async function page() {
    let subs = [];
    try { const d = await CS.call('GET', '/api/me'); me = d; subs = d.submissions; } catch (e) { if (e.status === 401) return gate(); }
    const m = me.member, p = { name: m.name, dob: m.dob, gender: m.gender, phone: m.phone };
    const flashBox = msgBox();
    const fld = (k, label, attrs) => h('div', { class: 'fgroup' }, h('label', { class: 'flabel', for: `m-${k}` }, label, ' ', m.imported?.fields?.includes(k) ? h('span', { class: 'gchip', text: 'from Google' }) : null),
      h('input', { id: `m-${k}`, value: p[k] || '', on: { input: e => { p[k] = e.target.value; } }, ...attrs }));
    const gender = h('select', { id: 'm-gender', on: { change: e => { p.gender = e.target.value; } } }, ['', 'Female', 'Male', 'Non-binary', 'Prefer not to say'].map(g => h('option', { value: g, text: g || 'Choose…' })));
    gender.value = p.gender || '';
    const save = h('button', { class: 'btn btn-crimson', type: 'submit', text: 'Save changes' });
    const profile = h('form', { class: 'jform', novalidate: true, on: { submit: async e => {
      e.preventDefault(); save.disabled = true;
      try { const r = await CS.call('PUT', '/api/me', p); me.member = r.member; CS.hint.set({ name: r.member.name, picture: r.member.picture }); flash(flashBox, 'Saved.'); }
      catch (er) { if (er.status === 401) return gate(); flash(flashBox, er.message, 'error'); }
      finally { save.disabled = false; }
    } } },
    h('div', { class: 'cols2' }, fld('name', 'Full name', { type: 'text', maxlength: 80, autocomplete: 'name' }), h('div', { class: 'fgroup' }, h('label', { class: 'flabel', text: 'Email' }), h('input', { value: m.email, readonly: true, 'aria-readonly': 'true' }))),
    h('div', { class: 'cols2' }, fld('dob', 'Date of birth', { type: 'date', max: today, min: '1900-01-01' }), h('div', { class: 'fgroup' }, h('label', { class: 'flabel', for: 'm-gender', text: 'Gender' }), gender)),
    fld('phone', 'Phone number', { type: 'tel', autocomplete: 'tel', maxlength: 20 }), flashBox, h('div', { class: 'jactions' }, h('span'), save));

    const del = h('dialog', { class: 'reauth', 'aria-labelledby': 'del-t' },
      h('h2', { id: 'del-t', text: 'Delete your account?' }),
      h('p', { text: 'This permanently removes your profile, saved drafts and every application you submitted. It cannot be undone.' }),
      h('div', { class: 'jactions' }, h('button', { class: 'btn btn-line', type: 'button', text: 'Cancel', on: { click: () => del.close() } }),
        h('button', { class: 'btn btn-danger', type: 'button', text: 'Delete everything', on: { click: async ev => {
          ev.target.disabled = true;
          try { await CS.call('DELETE', '/api/me', { confirm: true }); CS.csrf = ''; CS.hint.set(null); del.close(); show(h('section', { class: 'jcard center' }, h('h1', { class: 'display jh', text: 'Account deleted' }), h('p', { class: 'jlead', text: 'Your data has been removed from the club website.' }), h('a', { class: 'btn btn-saffron', href: '/', text: 'Back to the website' }))); }
          catch (er) { ev.target.disabled = false; flash(flashBox, er.message, 'error'); del.close(); }
        } } })));

    const consent = m.consent ? `You accepted the privacy notice on ${new Date(m.consent.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.` : 'You have not yet submitted an application, so no consent is recorded.';
    show(h('section', { class: 'jcard wide' },
      h('div', { class: 'who' },
        m.picture ? h('img', { class: 'avatar', src: m.picture, alt: '', width: 56, height: 56 }) : h('span', { class: 'avatar ini', 'aria-hidden': 'true', text: (m.name[0] || '?').toUpperCase() }),
        h('div', {}, h('b', { text: m.name }), h('small', {}, m.verifiedInstitute ? h('span', { class: 'vbadge', text: '✓ IIT Patna account' }) : m.email))),
      h('h1', { class: 'display jh', text: 'My profile' }), profile,
      h('div', { class: 'mesec' }, h('h2', { text: 'My applications' }),
        subs.length ? h('ul', { class: 'applist' }, subs.map(s => h('li', {}, h('span', {}, h('b', { text: s.title }), ' · ', new Date(s.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })), h('a', { class: 'linkbtn', href: `/join?f=${s.formId}`, text: 'View or edit' }))))
          : h('p', {}, 'No applications yet. ', h('a', { class: 'linkbtn', href: '/join', text: 'Join the club →' }))),
      h('div', { class: 'mesec' }, h('h2', { text: 'Your data' }), h('p', { text: consent }),
        h('p', {}, 'See exactly what we hold, or remove it. Read the ', h('a', { class: 'linkbtn', href: '/privacy', text: 'privacy notice' }), '.'),
        h('div', { class: 'jactions' }, h('a', { class: 'btn btn-line', href: '/api/me/export', download: 'my-cultural-section-data.json', text: 'Download my data' }),
          h('button', { class: 'btn btn-line', type: 'button', text: 'Sign out everywhere', on: { click: async () => { try { await CS.call('POST', '/api/me/logout-all'); } catch { /* ignore */ } CS.csrf = ''; CS.hint.set(null); location.assign('/'); } } }),
          h('button', { class: 'btn btn-line', type: 'button', text: 'Sign out', on: { click: async () => { await CS.auth.signOut(); location.assign('/'); } } }))),
      h('div', { class: 'mesec danger' }, h('h2', { text: 'Delete my account' }), h('p', { text: 'Removes your profile, drafts and applications from the club website.' }),
        h('div', {}, h('button', { class: 'btn btn-danger', type: 'button', text: 'Delete my account…', on: { click: () => del.showModal() } }))),
      del));
  }

  me = await CS.me(true);
  if (me) page(); else gate();
})();
