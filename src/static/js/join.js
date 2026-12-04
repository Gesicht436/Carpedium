// /join — direct multi-field step registration (no login required).
// Flow:  [chooser] -> grouped question steps (3/step on desktop, 1 on phone) -> review -> done
// Drafts save locally in sessionStorage per form so accidental refreshes keep answers.
(async () => {
  'use strict';
  const { h } = CS;
  const stage = document.getElementById('stage');
  const bar = document.getElementById('jbar'), count = document.getElementById('jcount'), saveEl = document.getElementById('jsave'), chip = document.getElementById('jme');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wide = matchMedia('(min-width: 900px)').matches;
  const params = new URLSearchParams(location.search);

  let form, answers = {}, steps = [], idx = 0, saveTimer;
  if (chip) chip.hidden = true;

  // ---------- tiny UI helpers ----------
  const render = (el, dir = 1) => {
    stage.replaceChildren(el);
    if (!reduced) el.animate([{ opacity: 0, transform: `translateY(${dir * 28}px)` }, { opacity: 1, transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.7,.2,1)' });
    const first = el.querySelector('[data-first]') || el.querySelector('input:not([type=hidden]), select, textarea, button');
    if (first) first.focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: 'instant' });
  };
  const setProgress = (n, total, label) => { bar.style.width = total ? `${Math.round((n / total) * 100)}%` : '0%'; count.textContent = label || ''; };
  const card = (cls, ...kids) => h('section', { class: `jcard ${cls || ''}` }, ...kids);
  const setSave = (t, kind = '') => { saveEl.textContent = t; saveEl.className = 'jsave ' + kind; };

  const draftKey = () => 'cs_draft_' + form.id;
  function loadDraft() {
    try { return JSON.parse(sessionStorage.getItem(draftKey()) || '{}'); } catch { return {}; }
  }
  function saveDraftNow() {
    if (!form) return;
    try {
      sessionStorage.setItem(draftKey(), JSON.stringify({ answers, step: idx }));
      setSave('Saved locally ✓', 'ok');
    } catch { setSave(''); }
  }
  function clearDraft() {
    if (!form) return;
    try { sessionStorage.removeItem(draftKey()); } catch {}
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    setSave('Saving…');
    saveTimer = setTimeout(saveDraftNow, 250);
  }

  // ---------- 1. choose / load form ----------
  async function route() {
    try {
      let id = params.get('f');
      const forceChoose = params.get('choose') === '1';
      if (!id) {
        const [{ forms }, siteData] = await Promise.all([CS.api('/api/forms'), CS.api('/api/site').catch(() => ({}))]);
        if (!forms.length) return message('No open forms', 'Nothing is accepting registrations right now. Check the events page or announcements.');
        const clubId = siteData?.site?.clubFormId;
        if (!forceChoose && clubId && forms.some(f => f.id === clubId)) id = clubId;
        else if (forms.length > 1) return chooser(forms);
        else id = forms[0].id;
      }
      await openForm(id);
    } catch (e) {
      message('This form is not available', e.message);
    }
  }

  function chooser(forms) {
    setProgress(0, 0, `${forms.length} open forms`);
    render(card('',
      h('h1', { class: 'display jh', text: 'Choose a registration form' }),
      h('p', { class: 'jlead', text: 'Pick what you would like to register for.' }),
      h('div', { class: 'choices' }, forms.map(f => h('a', { class: 'choice', href: `/join?f=${f.id}` },
        h('b', { text: f.title }),
        h('span', { text: f.description ? f.description.replace(/\s+/g, ' ').slice(0, 140) + '…' : `${f.questions} questions` }),
        h('i', { text: 'Start →' }))))));
  }

  function message(title, text) {
    setProgress(0, 0, '');
    render(card('center',
      h('h1', { class: 'display jh', text: title }),
      h('p', { class: 'jlead', text }),
      h('div', { class: 'jactions' }, h('a', { class: 'btn btn-saffron', href: '/', text: '← Back to the website' }))));
  }

  async function openForm(id) {
    form = await CS.api(`/api/forms/${encodeURIComponent(id)}`);
    document.title = `${form.title} · The Cultural Section`;
    const saved = loadDraft();
    answers = saved.answers && typeof saved.answers === 'object' ? saved.answers : {};
    buildSteps();
    const startStep = Number.isInteger(saved.step) ? Math.max(0, Math.min(saved.step, steps.length - 1)) : 0;
    idx = startStep;
    showStep(1);
  }

  function buildSteps() {
    const solo = f => f.type === 'textarea' || (f.type === 'checkbox' && f.options.length) || ((f.type === 'radio' || f.type === 'select') && f.options.length > 6);
    const groups = [];
    let run = [];
    const flush = () => { if (run.length) groups.push({ kind: 'q', fields: run }); run = []; };
    for (const f of form.fields) {
      if (solo(f)) { flush(); groups.push({ kind: 'q', fields: [f] }); }
      else { run.push(f); if (run.length >= (wide ? 3 : 1)) flush(); }
    }
    flush();
    steps = [...groups, { kind: 'review' }];
  }

  // ---------- 2. steps ----------
  function showStep(dir = 1) {
    const s = steps[idx];
    setProgress(idx + 1, steps.length, `Step ${idx + 1} of ${steps.length}`);
    render(s.kind === 'review' ? reviewStep() : questionStep(s), dir);
  }
  const go = dir => {
    idx = Math.max(0, Math.min(steps.length - 1, idx + dir));
    saveDraftNow();
    showStep(dir);
  };
  const nav = (nextLabel = 'Next →') => h('div', { class: 'jactions' },
    idx > 0 ? h('button', { class: 'btn btn-line btn-lg', type: 'button', text: '← Back', on: { click: () => go(-1) } }) : h('span'),
    h('button', { class: 'btn btn-crimson btn-lg', type: 'submit', text: nextLabel }));

  function field(f, { value, onInput }) {
    const id = `f-${f.id}`, help = f.help ? h('small', { class: 'help', id: id + '-h', text: f.help }) : null;
    const label = h('label', { class: 'flabel', for: id }, f.label, f.required ? h('i', { class: 'req', 'aria-hidden': 'true', text: ' *' }) : h('i', { class: 'opt', text: ' (optional)' }));
    const err = h('p', { class: 'ferr', id: id + '-e', role: 'alert' });
    let control;
    const common = { id, name: id, 'aria-describedby': [help ? id + '-h' : '', id + '-e'].filter(Boolean).join(' ') };
    if (f.type === 'textarea') {
      control = h('textarea', { ...common, rows: 4, maxlength: 2000, on: { input: e => onInput(e.target.value) } });
    } else if (f.type === 'select') {
      control = h('select', { ...common, on: { change: e => onInput(e.target.value) } }, h('option', { value: '', text: 'Choose…' }), f.options.map(o => h('option', { value: o, text: o })));
    } else if (f.type === 'radio' || (f.type === 'checkbox' && f.options.length)) {
      const multi = f.type === 'checkbox';
      const cur = () => (multi ? (Array.isArray(answers[f.id]) ? answers[f.id] : []) : answers[f.id]);
      control = h('div', { class: 'opts', role: multi ? 'group' : 'radiogroup', 'aria-labelledby': id + '-l' }, f.options.map((o, k) => {
        const inp = h('input', {
          type: multi ? 'checkbox' : 'radio', name: id, value: o, id: `${id}-${k}`,
          on: { change: () => {
            if (multi) { const set = new Set(cur()); inp.checked ? set.add(o) : set.delete(o); onInput([...set]); }
            else onInput(o);
          } },
        });
        return h('label', { class: 'opt-tile', for: `${id}-${k}` }, inp, h('span', { text: o }));
      }));
      label.removeAttribute('for');
      label.id = id + '-l';
    } else if (f.type === 'checkbox') {
      control = h('label', { class: 'opt-tile', for: id }, h('input', { type: 'checkbox', id, on: { change: e => onInput(e.target.checked) } }), h('span', { text: 'Yes' }));
    } else {
      const t = { email: 'email', tel: 'tel', number: 'number', date: 'date' }[f.type] || 'text';
      control = h('input', {
        ...common, type: t, maxlength: 300,
        autocomplete: f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : (/name/i.test(f.label) ? 'name' : 'off'),
        inputmode: f.type === 'number' ? 'decimal' : f.type === 'tel' ? 'tel' : null,
        on: { input: e => onInput(e.target.value) },
      });
    }
    if (control.matches?.('input:not([type=checkbox]):not([type=radio]), textarea, select')) control.value = value ?? '';
    else control.querySelectorAll?.('input').forEach(i => {
      const v = value;
      i.checked = Array.isArray(v) ? v.includes(i.value) : (f.type === 'checkbox' && !f.options.length) ? v === true : v === i.value;
    });
    return { el: h('div', { class: 'fgroup' }, label, help, control, err), err, control };
  }

  function validate(f, v) {
    const empty = Array.isArray(v) ? !v.length : !String(v ?? '').trim() || v === false;
    if (f.required && empty) return 'This one is required';
    if (!empty && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim())) return 'Enter a valid email address';
    if (!empty && f.type === 'number' && !Number.isFinite(Number(v))) return 'Enter a number';
    if (!empty && f.type === 'tel' && !/^\+?[\d\s()-]{7,20}$/.test(String(v).trim())) return 'Enter a valid phone number';
    return '';
  }

  function questionStep(s) {
    const refs = s.fields.map(f => ({
      f,
      ...field(f, {
        value: answers[f.id],
        onInput: v => {
          answers[f.id] = v;
          refs.find(r => r.f === f).err.textContent = '';
          scheduleSave();
        },
      }),
    }));
    const solo = s.fields.length === 1;
    const isLastQ = idx === steps.length - 2;
    const formEl = h('form', {
      class: 'jform', novalidate: true,
      on: { submit: e => {
        e.preventDefault();
        let first;
        for (const r of refs) {
          const m = validate(r.f, answers[r.f.id]);
          r.err.textContent = m;
          r.control.setAttribute?.('aria-invalid', m ? 'true' : 'false');
          if (m && !first) first = r;
        }
        if (first) return (first.control.querySelector?.('input') || first.control).focus();
        go(1);
      } },
    }, nav(isLastQ ? 'Review →' : 'Next →'));
    formEl.prepend(...refs.map(r => r.el));
    if (solo) formEl.querySelector('.flabel').classList.add('big');

    const intro = idx === 0 && (form.description || form.note)
      ? h('details', { class: 'about', open: false },
        h('summary', { text: `About ${form.title}` }),
        ...(form.description ? form.description.split(/\n{2,}/).map(p => h('p', { text: p })) : []),
        form.note ? h('p', { class: 'aboutnote', text: form.note }) : null)
      : null;

    return card('',
      idx === 0 ? h('h1', { class: 'display jh', text: form.title }) : null,
      idx === 0 ? h('p', { class: 'jlead', text: `${form.fields.length} quick questions. Fill them in and review before submitting.` }) : null,
      intro,
      formEl);
  }

  function reviewStep() {
    const rows = [];
    steps.forEach((s, i) => {
      if (s.kind !== 'q') return;
      for (const f of s.fields) {
        const v = Array.isArray(answers[f.id]) ? answers[f.id].join(', ') : answers[f.id] === true ? 'Yes' : String(answers[f.id] ?? '');
        rows.push(h('div', { class: 'rrow' },
          h('div', {}, h('small', { text: f.label }), h('p', { text: v || '—' })),
          h('button', { class: 'linkbtn', type: 'button', text: 'Edit', on: { click: () => { idx = i; showStep(-1); } } })));
      }
    });
    const msg = h('p', { class: 'ferr', role: 'alert' });
    const submit = h('button', { class: 'btn btn-crimson btn-lg', type: 'submit', text: 'Submit registration' });
    const f = h('form', {
      class: 'jform', novalidate: true,
      on: { submit: async e => {
        e.preventDefault();
        msg.textContent = '';
        submit.disabled = true;
        submit.textContent = 'Sending…';
        const data = {};
        for (const q of form.fields) {
          const v = answers[q.id];
          data[q.id] = q.type === 'checkbox' ? (q.options.length ? (v || []) : !!v) : String(v ?? '');
        }
        try {
          const res = await fetch(`/api/forms/${form.id}/submit`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(data),
          });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(out.error || 'Could not submit. Please try again.');
          clearDraft();
          answers = {};
          done(out);
        } catch (er) {
          submit.disabled = false;
          submit.textContent = 'Submit registration';
          msg.textContent = er.message;
        }
      } },
    },
    h('div', { class: 'review' }, rows),
    msg,
    h('div', { class: 'jactions' },
      h('button', { class: 'btn btn-line btn-lg', type: 'button', text: '← Back', on: { click: () => go(-1) } }),
      submit));

    return card('',
      h('h1', { class: 'display jh', text: 'Review & submit' }),
      h('p', { class: 'jlead', text: 'Check your details below. You can still edit any step.' }),
      f);
  }

  function done(r) {
    setProgress(1, 1, 'Done');
    setSave('');
    render(card('center done',
      h('div', { class: 'party', 'aria-hidden': 'true', text: '🎉' }),
      h('h1', { class: 'display jh', text: 'Registration received' }),
      h('p', { class: 'jlead', text: r.thanks || form.thanks || 'Thank you! Your registration has been received and our team will get in touch.' }),
      h('div', { class: 'jactions' },
        h('a', { class: 'btn btn-crimson btn-lg', href: '/events', text: 'See what is on' }),
        h('button', { class: 'btn btn-line btn-lg', type: 'button', text: 'Submit another response', on: { click: () => { idx = 0; showStep(-1); } } }))));
  }

  route();
})();
