// /join — sign in with Google, check your details, answer the form, review, submit.
// Flow:  gate (not signed in) -> [chooser] -> [resume | already applied] -> details -> question steps -> review -> done
// Answers are autosaved to the server per member, so closing the tab (or switching device) resumes at the same step.
(async () => {
  'use strict';
  const { h } = CS;
  const stage = document.getElementById('stage');
  const bar = document.getElementById('jbar'), count = document.getElementById('jcount'), saveEl = document.getElementById('jsave'), chip = document.getElementById('jme');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wide = matchMedia('(min-width: 900px)').matches;
  const params = new URLSearchParams(location.search);

  let cfg, me, form, prefill, minAge = 18;
  let profile = {}, answers = {}, steps = [], idx = 0, editing = false, saveTimer, saving = false, dirty = false, banner = null;

  // Forms saved before account binding existed have no `prefill`: guess the obvious ones so returning forms still feel smooth.
  const bindOf = f => (f.prefill !== undefined ? f.prefill
    : f.type === 'email' && /e-?mail/i.test(f.label) ? 'email' : f.type === 'tel' ? 'phone' : /^(full |your )?name$/i.test(f.label.trim()) ? 'name' : '');

  // ---------- tiny UI helpers ----------
  const render = (el, dir = 1) => {
    stage.replaceChildren(el);
    if (!reduced) el.animate([{ opacity: 0, transform: `translateY(${dir * 28}px)` }, { opacity: 1, transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.7,.2,1)' });
    const first = el.querySelector('[data-first]') || el.querySelector('input:not([type=hidden]), select, textarea, button');
    if (first) first.focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: 'instant' });
  };
  const setProgress = (n, total, label) => { bar.style.width = total ? `${Math.round((n / total) * 100)}%` : '0%'; count.textContent = label || ''; };
  const note = (text, kind = 'info') => h('p', { class: `jnote ${kind}`, role: kind === 'error' ? 'alert' : 'status', text });
  const card = (cls, ...kids) => h('section', { class: `jcard ${cls || ''}` }, ...kids);
  const setSave = (t, kind = '') => { saveEl.textContent = t; saveEl.className = 'jsave ' + kind; };

  function paintChip() {
    if (!me) { chip.hidden = true; return; }
    chip.replaceChildren(...(me.member.picture ? [h('img', { src: me.member.picture, alt: '', width: 28, height: 28 })] : []), h('span', { text: me.member.name.split(' ')[0] }));
    chip.hidden = false;
  }

  // ---------- 1. gate ----------
  function gate() {
    setProgress(0, 0, '');
    const box = h('div', { class: 'gate-box' });
    render(card('gate',
      h('div', { class: 'gate-copy' },
        h('span', { class: 'sticker', text: 'Applications open' }),
        h('h1', { class: 'display' }, h('span', { class: 'hash', text: '#' }), 'Join the crew'),
        h('p', { class: 'gate-lead', text: 'One tap with Google and your details are filled in. About five minutes, and you can stop and pick it up later.' }),
        h('ul', { class: 'ticks' },
          h('li', { text: 'Name, photo and email come from your Google account' }),
          h('li', { text: 'Your answers save as you type, on any device' }),
          h('li', { text: 'Edit or delete everything whenever you like' }))),
      h('div', { class: 'gate-panel' },
        h('h2', { text: 'Continue with Google' }), box,
        h('ul', { class: 'trust' },
          h('li', {}, h('b', { text: 'What we store: ' }), 'name, email, photo and your answers. Birthday, gender and phone only if you choose to add them.'),
          h('li', {}, h('b', { text: 'Who sees it: ' }), 'club admins handling applications. Nobody else, and we never sell it.'),
          h('li', {}, h('b', { text: 'Your control: ' }), 'download or delete it any time on ', h('a', { href: '/me', text: 'your profile' }), '. ', h('a', { href: '/privacy', text: 'Privacy notice' }), '.')))));
    CS.auth.mount(box, { onSignedIn: async d => { me = d; paintChip(); await route(); } });
  }

  // ---------- 2. choose a form ----------
  async function route() {
    try {
      let id = params.get('f');
      if (!id) {
        const { forms } = await CS.call('GET', '/api/forms');
        if (!forms.length) return message('No open forms', 'Nothing is accepting applications right now. Check the news on the website.');
        if (forms.length > 1) return chooser(forms);
        id = forms[0].id;
      }
      await openForm(id);
    } catch (e) { if (e.status === 401) return gate(); message('This form is not available', e.message); }
  }
  function chooser(forms) {
    setProgress(0, 0, `${forms.length} open forms`);
    render(card('', h('h1', { class: 'display jh', text: 'Pick a form' }), h('p', { class: 'jlead', text: 'Choose what you want to sign up for.' }),
      h('div', { class: 'choices' }, forms.map(f => h('a', { class: 'choice', href: `/join?f=${f.id}` }, h('b', { text: f.title }), h('span', { text: f.description ? f.description.replace(/\s+/g, ' ').slice(0, 140) + '…' : `${f.questions} questions` }), h('i', { text: 'Start →' }))))));
  }
  function message(title, text) {
    setProgress(0, 0, '');
    render(card('center', h('h1', { class: 'display jh', text: title }), h('p', { class: 'jlead', text }), h('div', { class: 'jactions' }, h('a', { class: 'btn btn-saffron', href: '/', text: '← Back to the website' }))));
  }

  // ---------- 3. open a form ----------
  async function openForm(id) {
    const d = await CS.call('GET', `/api/me/forms/${id}`);
    form = d.form; prefill = d.prefill; minAge = d.minAge;
    profile = { name: me.member.name, dob: me.member.dob || '', gender: me.member.gender || '', phone: me.member.phone || '' };
    answers = {};
    buildSteps();
    if (d.submission) {
      if (d.draft) answers = { ...d.draft.answers };
      return alreadyApplied(d.submission);
    }
    if (d.draft && Object.values(d.draft.answers).some(v => (Array.isArray(v) ? v.length : String(v).trim()))) {
      answers = { ...d.draft.answers };
      return resumeScreen(d.draft);
    }
    start(0);
  }

  function buildSteps() {
    const bound = f => bindOf(f) && bindOf(f) in prefill;
    const qs = form.fields.filter(f => !bound(f));
    const solo = f => f.type === 'textarea' || (f.type === 'checkbox' && f.options.length) || ((f.type === 'radio' || f.type === 'select') && f.options.length > 6);
    const groups = []; let run = [];
    const flush = () => { if (run.length) groups.push({ kind: 'q', fields: run }); run = []; };
    for (const f of qs) {
      if (solo(f)) { flush(); groups.push({ kind: 'q', fields: [f] }); }
      else { run.push(f); if (run.length >= (wide ? 3 : 1)) flush(); }
    }
    flush();
    steps = [{ kind: 'details' }, ...groups, { kind: 'review' }];
  }

  function resumeScreen(draft) {
    setProgress(0, 0, 'Welcome back');
    const when = new Date(draft.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    render(card('center', h('h1', { class: 'display jh', text: 'Welcome back' }), h('p', { class: 'jlead', text: `You have an unfinished application saved on ${when}.` }),
      h('div', { class: 'jactions' },
        h('button', { class: 'btn btn-crimson btn-lg', type: 'button', 'data-first': true, text: 'Pick up where I left off', on: { click: () => start(Math.min(draft.step || 0, steps.length - 1)) } }),
        h('button', { class: 'btn btn-line btn-lg', type: 'button', text: 'Start again', on: { click: () => { answers = {}; start(0); } } }))));
  }
  function alreadyApplied(sub) {
    setProgress(0, 0, 'Applied');
    const when = new Date(sub.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    render(card('center', h('h1', { class: 'display jh', text: 'You have applied' }), h('p', { class: 'jlead', text: `We received your application on ${when}. You can change your answers until applications close.` }),
      h('div', { class: 'jactions' },
        h('button', { class: 'btn btn-crimson btn-lg', type: 'button', 'data-first': true, text: 'Edit my answers', on: { click: () => { answers = { ...sub.answers }; editing = true; start(1 < steps.length - 1 ? 1 : 0); } } }),
        h('a', { class: 'btn btn-line btn-lg', href: '/events', text: 'See what is on' }))));
  }

  // ---------- 4. the flow ----------
  function start(i) { idx = i; showStep(1); }
  function showStep(dir = 1) {
    const s = steps[idx];
    setProgress(idx + 1, steps.length, `Step ${idx + 1} of ${steps.length}`);
    render(s.kind === 'details' ? detailsStep() : s.kind === 'review' ? reviewStep() : questionStep(s), dir);
  }
  const go = async dir => { await flushSave(); idx = Math.max(0, Math.min(steps.length - 1, idx + dir)); showStep(dir); scheduleSave(true); };
  const nav = (next, nextLabel = 'Next →', extra) => h('div', { class: 'jactions' },
    idx > 0 ? h('button', { class: 'btn btn-line btn-lg', type: 'button', text: '← Back', on: { click: () => go(-1) } }) : h('span'),
    extra || null, h('button', { class: 'btn btn-crimson btn-lg', type: 'submit', text: nextLabel }));

  function field(f, { value, onInput, invalid }) {
    const id = `f-${f.id}`, help = f.help ? h('small', { class: 'help', id: id + '-h', text: f.help }) : null;
    const label = h('label', { class: 'flabel', for: id }, f.label, f.required ? h('i', { class: 'req', 'aria-hidden': 'true', text: ' *' }) : h('i', { class: 'opt', text: ' (optional)' }));
    const err = h('p', { class: 'ferr', id: id + '-e', role: 'alert' });
    let control;
    const common = { id, name: id, 'aria-describedby': [help ? id + '-h' : '', id + '-e'].filter(Boolean).join(' ') };
    if (f.type === 'textarea') control = h('textarea', { ...common, rows: 5, maxlength: 2000, on: { input: e => onInput(e.target.value) } });
    else if (f.type === 'select') control = h('select', { ...common, on: { change: e => onInput(e.target.value) } }, h('option', { value: '', text: 'Choose…' }), f.options.map(o => h('option', { value: o, text: o })));
    else if (f.type === 'radio' || (f.type === 'checkbox' && f.options.length)) {
      const multi = f.type === 'checkbox';
      const cur = () => (multi ? (Array.isArray(answers[f.id]) ? answers[f.id] : []) : answers[f.id]);
      control = h('div', { class: 'opts', role: multi ? 'group' : 'radiogroup', 'aria-labelledby': id + '-l' }, f.options.map((o, k) => {
        const inp = h('input', { type: multi ? 'checkbox' : 'radio', name: id, value: o, id: `${id}-${k}`, on: { change: () => {
          if (multi) { const set = new Set(cur()); inp.checked ? set.add(o) : set.delete(o); onInput([...set]); } else onInput(o);
        } } });
        return h('label', { class: 'opt-tile', for: `${id}-${k}` }, inp, h('span', { text: o }));
      }));
      label.removeAttribute('for'); label.id = id + '-l';
    } else if (f.type === 'checkbox') {
      control = h('label', { class: 'opt-tile', for: id }, h('input', { type: 'checkbox', id, on: { change: e => onInput(e.target.checked) } }), h('span', { text: 'Yes' }));
    } else {
      const t = { email: 'email', tel: 'tel', number: 'number', date: 'date' }[f.type] || 'text';
      control = h('input', { ...common, type: t, maxlength: 300, autocomplete: f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : 'off', inputmode: f.type === 'number' ? 'decimal' : f.type === 'tel' ? 'tel' : null, on: { input: e => onInput(e.target.value) } });
    }
    // restore value
    if (control.matches?.('input:not([type=checkbox]):not([type=radio]), textarea, select')) control.value = value ?? '';
    else control.querySelectorAll?.('input').forEach(i => { const v = value; i.checked = Array.isArray(v) ? v.includes(i.value) : (f.type === 'checkbox' && !f.options.length) ? v === true : v === i.value; });
    return { el: h('div', { class: 'fgroup' }, label, help, control, err), err, control };
  }

  function validate(f, v) {
    const empty = Array.isArray(v) ? !v.length : !String(v ?? '').trim() || v === false;
    if (f.required && empty) return 'This one is required';
    if (!empty && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'Enter a valid email address';
    if (!empty && f.type === 'number' && !Number.isFinite(Number(v))) return 'Enter a number';
    return '';
  }

  function questionStep(s) {
    const refs = s.fields.map(f => ({ f, ...field(f, { value: answers[f.id], onInput: v => { answers[f.id] = v; refs.find(r => r.f === f).err.textContent = ''; scheduleSave(); } }) }));
    const solo = s.fields.length === 1;
    const formEl = h('form', { class: 'jform', novalidate: true, on: { submit: e => {
      e.preventDefault();
      let first;
      for (const r of refs) { const m = validate(r.f, answers[r.f.id]); r.err.textContent = m; r.control.setAttribute?.('aria-invalid', m ? 'true' : 'false'); if (m && !first) first = r; }
      if (first) return (first.control.querySelector?.('input') || first.control).focus();
      go(1);
    } } }, nav(true));
    formEl.prepend(...refs.map(r => r.el));
    if (solo) formEl.querySelector('.flabel').classList.add('big');
    return card('', formEl);
  }

  // ---- details step: the part Google fills in ----
  function detailsStep() {
    const bound = form.fields.filter(f => bindOf(f) && bindOf(f) in prefill);
    const needs = k => bound.some(f => bindOf(f) === k && f.required);
    const err = k => h('p', { class: 'ferr', id: `d-${k}-e`, role: 'alert' });
    const errs = { name: err('name'), dob: err('dob'), phone: err('phone') };
    const gchip = k => (me.member.imported?.fields?.includes(k) ? h('span', { class: 'gchip', text: 'from Google' }) : null);
    const input = (k, attrs, label, hint, req) => h('div', { class: 'fgroup' }, h('label', { class: 'flabel', for: `d-${k}` }, label, req ? h('i', { class: 'req', text: ' *' }) : h('i', { class: 'opt', text: ' (optional)' }), ' ', gchip(k)),
      hint ? h('small', { class: 'help', text: hint }) : null, h('input', { id: `d-${k}`, name: k, 'aria-describedby': `d-${k}-e`, value: profile[k] || '', on: { input: e => { profile[k] = e.target.value; errs[k].textContent = ''; scheduleSave(); } }, ...attrs }), errs[k]);
    const gender = h('select', { id: 'd-gender', on: { change: e => { profile.gender = e.target.value; scheduleSave(); } } }, ['', 'Female', 'Male', 'Non-binary', 'Prefer not to say'].map(g => h('option', { value: g, text: g || 'Choose…' })));
    gender.value = profile.gender || '';
    const today = new Date().toISOString().slice(0, 10);
    const missing = [!profile.dob && 'birthday', !profile.gender && 'gender', !profile.phone && 'phone'].filter(Boolean);
    const importBtn = cfg.importEnabled && missing.length
      ? h('div', { class: 'import' }, h('button', { class: 'btn btn-line', type: 'button', text: `Fill in ${missing.join(', ').replace(/, ([^,]*)$/, ' and $1')} from Google`, on: { click: importFromGoogle } }),
        h('small', { text: 'Google will ask your permission for exactly these. You can skip this and type them in.' }))
      : null;

    const who = h('div', { class: 'who' },
      me.member.picture ? h('img', { class: 'avatar', src: me.member.picture, alt: '', width: 64, height: 64 }) : h('span', { class: 'avatar ini', 'aria-hidden': 'true', text: (me.member.name[0] || '?').toUpperCase() }),
      h('div', {}, h('b', { text: me.member.email }), h('small', {}, me.member.verifiedInstitute ? h('span', { class: 'vbadge', text: '✓ IIT Patna account' }) : 'Verified Google email', ' · ', h('button', { class: 'linkbtn', type: 'button', text: 'Not you?', on: { click: switchAccount } }))));

    const intro = form.description ? h('details', { class: 'about' }, h('summary', { text: `About ${form.title}` }), ...form.description.split(/\n{2,}/).map(p => h('p', { text: p })), form.note ? h('p', { class: 'aboutnote', text: form.note }) : null) : null;

    const f = h('form', { class: 'jform', novalidate: true, on: { submit: async e => {
      e.preventDefault();
      for (const k of Object.keys(errs)) errs[k].textContent = '';
      let bad = '';
      profile.name = profile.name.trim();
      if (!profile.name) { errs.name.textContent = 'Your name is required'; bad ||= 'd-name'; }
      if (profile.dob) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(profile.dob) || profile.dob > today) { errs.dob.textContent = 'Enter a valid date'; bad ||= 'd-dob'; }
        else if (age(profile.dob) < minAge) { errs.dob.textContent = `Membership is open to people aged ${minAge} and over.`; bad ||= 'd-dob'; }
      } else if (needs('dob')) { errs.dob.textContent = 'This one is required'; bad ||= 'd-dob'; }
      if (profile.phone && !/^\+?[\d\s()-]{7,20}$/.test(profile.phone)) { errs.phone.textContent = 'Enter a valid phone number'; bad ||= 'd-phone'; }
      else if (!profile.phone && needs('phone')) { errs.phone.textContent = 'This one is required'; bad ||= 'd-phone'; }
      if (bad) return document.getElementById(bad).focus();
      try { await CS.call('PUT', '/api/me', profile); me.member = { ...me.member, ...profile }; paintChip(); }
      catch (er) { if (er.status === 401) return reauth(); errs.name.textContent = er.message; return; }
      go(1);
    } } },
    input('name', { type: 'text', autocomplete: 'name', maxlength: 80, required: true, 'data-first': true }, 'Full name', 'As you want it on the club list.', true),
    input('dob', { type: 'date', autocomplete: 'bday', max: today, min: '1900-01-01' }, 'Date of birth', needs('dob') ? null : `Only used to confirm you are ${minAge} or over.`, needs('dob')),
    h('div', { class: 'fgroup' }, h('label', { class: 'flabel', for: 'd-gender' }, 'Gender', h('i', { class: 'opt', text: ' (optional)' }), ' ', gchip('gender')), gender),
    input('phone', { type: 'tel', autocomplete: 'tel', inputmode: 'tel', maxlength: 20 }, 'Phone number', null, needs('phone')),
    importBtn, nav(true));
    const shown = banner; banner = null;
    return card('', h('h1', { class: 'display jh', text: editing ? 'Your details' : 'Check your details' }), h('p', { class: 'jlead', text: editing ? 'Update anything that has changed.' : 'We filled in what Google shared. Fix anything that is off.' }), shown, who, intro, f);
  }
  const age = dob => { const d = new Date(dob + 'T00:00:00'), n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a; };

  async function importFromGoogle() {
    try { await flushSave(); const { url } = await CS.call('GET', `/api/me/import-url?f=${form.id}`); location.assign(url); }
    catch (e) { banner = note(e.message, 'error'); showStep(0); }
  }
  async function switchAccount() { await CS.auth.signOut(); me = null; paintChip(); gate(); }

  // ---- review + submit ----
  function reviewStep() {
    const rows = [];
    rows.push(h('div', { class: 'rrow' }, h('div', {}, h('small', { text: 'You' }), h('p', { text: [profile.name, me.member.email, profile.phone].filter(Boolean).join(' · ') })), h('button', { class: 'linkbtn', type: 'button', text: 'Edit', on: { click: () => { idx = 0; showStep(-1); } } })));
    steps.forEach((s, i) => { if (s.kind === 'q') for (const f of s.fields) {
      const v = Array.isArray(answers[f.id]) ? answers[f.id].join(', ') : answers[f.id] === true ? 'Yes' : String(answers[f.id] ?? '');
      rows.push(h('div', { class: 'rrow' }, h('div', {}, h('small', { text: f.label }), h('p', { text: v || '—' })), h('button', { class: 'linkbtn', type: 'button', text: 'Edit', on: { click: () => { idx = i; showStep(-1); } } })));
    } });
    const consent = h('input', { type: 'checkbox', id: 'consent' });
    const ageOk = h('input', { type: 'checkbox', id: 'ageok' });
    const needAge = !/^\d{4}-\d{2}-\d{2}$/.test(profile.dob || '');
    const msg = h('p', { class: 'ferr', role: 'alert' });
    const submit = h('button', { class: 'btn btn-crimson btn-lg', type: 'submit', text: editing ? 'Save changes' : 'Submit application' });
    const f = h('form', { class: 'jform', novalidate: true, on: { submit: async e => {
      e.preventDefault(); msg.textContent = '';
      if (!consent.checked) return (msg.textContent = 'Please tick the consent box to continue.', consent.focus());
      if (needAge && !ageOk.checked) return (msg.textContent = `Please confirm you are ${minAge} or older.`, ageOk.focus());
      submit.disabled = true; submit.textContent = 'Sending…';
      try {
        await flushSave();
        const data = { ...answers };
        for (const bf of form.fields.filter(x => bindOf(x) && bindOf(x) in prefill)) data[bf.id] = bindOf(bf) === 'email' ? me.member.email : profile[bindOf(bf)] || '';
        const r = await CS.call('POST', `/api/me/forms/${form.id}/submit`, { answers: data, consent: true, ageConfirmed: needAge ? ageOk.checked : false, profile });
        done(r);
      } catch (er) {
        submit.disabled = false; submit.textContent = editing ? 'Save changes' : 'Submit application';
        if (er.status === 401) return reauth();
        msg.textContent = er.message;
      }
    } } },
    h('div', { class: 'review' }, rows),
    h('label', { class: 'check', for: 'consent' }, consent, h('span', {}, 'I agree to the ', h('a', { href: '/privacy', target: '_blank', rel: 'noopener', text: 'privacy notice' }), ' and consent to the Cultural Section storing these details to handle my application.')),
    needAge ? h('label', { class: 'check', for: 'ageok' }, ageOk, h('span', { text: `I confirm I am ${minAge} years old or older.` })) : null,
    msg, h('div', { class: 'jactions' }, h('button', { class: 'btn btn-line btn-lg', type: 'button', text: '← Back', on: { click: () => go(-1) } }), submit));
    return card('', h('h1', { class: 'display jh', text: 'Almost there' }), h('p', { class: 'jlead', text: 'Have a quick look. You can still change anything.' }), f);
  }

  function done(r) {
    setProgress(1, 1, 'Done');
    setSave('');
    render(card('center done',
      h('div', { class: 'party', 'aria-hidden': 'true', text: '🎉' }),
      h('h1', { class: 'display jh', text: r.edited ? 'Changes saved' : 'You are in the queue' }),
      h('p', { class: 'jlead', text: r.thanks || 'Thank you! Your application has been received and the team will get in touch.' }),
      h('ol', { class: 'next' }, h('li', { text: 'We review applications as they come in.' }), h('li', { text: 'The team contacts you on the email or phone you gave.' }), h('li', { text: 'You can edit your answers here until applications close.' })),
      h('div', { class: 'jactions' }, h('a', { class: 'btn btn-crimson btn-lg', href: '/events', text: 'See what is on' }), h('a', { class: 'btn btn-line btn-lg', href: '/me', text: 'My profile' }))));
  }

  // ---------- autosave ----------
  function scheduleSave(now) {
    dirty = true; clearTimeout(saveTimer);
    setSave('Saving…');
    saveTimer = setTimeout(save, now ? 50 : 800);
  }
  async function save() {
    if (!form || !dirty || saving) return;
    saving = true; dirty = false;
    try {
      await CS.call('PUT', `/api/me/forms/${form.id}/draft`, { answers, step: idx });
      setSave('Saved ✓', 'ok');
    } catch (e) {
      if (e.status === 401) { setSave('Signed out', 'bad'); reauth(); }
      else { dirty = true; setSave('Offline. Will retry…', 'bad'); clearTimeout(saveTimer); saveTimer = setTimeout(save, 5000); }
    } finally { saving = false; }
  }
  async function flushSave() { clearTimeout(saveTimer); if (dirty) await save(); }
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
  addEventListener('online', () => { if (dirty) save(); });

  // ---------- session expired in the middle of the form ----------
  function reauth() {
    const dlg = h('dialog', { class: 'reauth', 'aria-labelledby': 're-t' }, h('h2', { id: 're-t', text: 'Please sign in again' }), h('p', { text: 'Your session ended. Nothing you typed is lost.' }), h('div', { class: 'gate-box' }));
    document.body.append(dlg); dlg.showModal();
    CS.auth.mount(dlg.querySelector('.gate-box'), { onSignedIn: async d => { me = d; dlg.close(); dlg.remove(); dirty = true; await save(); showStep(1); } });
  }

  // ---------- boot ----------
  try { cfg = await CS.authConfig(); } catch { cfg = { importEnabled: false }; }
  const imp = params.get('import');
  if (imp) {
    banner = imp === 'ok' ? note('Imported from Google. Please check the details below.', 'ok') : imp === 'denied' ? note('No problem. You can type those details in yourself.', 'info') : note('Could not import from Google this time. You can type the details in yourself.', 'error');
    history.replaceState(null, '', location.pathname + (params.get('f') ? `?f=${encodeURIComponent(params.get('f'))}` : ''));
  }
  me = await CS.me(true);
  paintChip();
  if (me) await route(); else gate();
})();
