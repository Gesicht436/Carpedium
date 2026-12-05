// Admin console. Session = HttpOnly cookie (set by the server on login); every change also sends the CSRF token.
// Nothing secret lives in this file or in the HTML: the credentials exist only as hashes on the server.
const $ = s => document.querySelector(s);
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) { if (v) el.addEventListener(k.slice(2), v); }
    else if (k === 'style') el.style.cssText = v; // CSSOM is allowed by the CSP; style="" attributes are not
    else if (k === 'value') el.value = v ?? '';
    else if (k === 'checked' || k === 'selected') el[k] = !!v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
const btn = (label, onclick, cls = 'btn-line', type = 'button') => h('button', { class: 'btn ' + cls, type, onclick }, label);
let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = '', 3200);
}
const fmt = iso => iso ? new Date(iso).toLocaleString() : '';

let csrf = '';       // CSRF token: kept in memory only. The session itself lives in an HttpOnly cookie JS cannot read.
let state = null;     // { me, perms, announcements, photos, forms, counts }
let view = '';
let current = null;   // form being edited, or { form, responses }
const can = p => state.me.perms.includes(p);

const PERM_LABELS = {
  events: 'Create & edit events', teams: 'Manage teams & members', forms: 'Create & edit forms', responses: 'View, export & delete responses', connections: 'Excel / Google Sheets connections',
  news: 'Post & edit announcements', photos: 'Upload & manage photos', members: 'See & manage signed-up members', site: 'Edit website copy & manage fests', users: 'Manage team & roles',
};
const ROLES = {
  'Owner (everything)': ['forms', 'responses', 'connections', 'news', 'photos', 'events', 'teams', 'members', 'site', 'users'],
  'Editor': ['forms', 'responses', 'news', 'photos', 'events', 'teams', 'site'],
  'Data manager': ['responses', 'connections', 'members'],
  'Content manager': ['news', 'photos', 'events', 'teams', 'site'],
  'Responses viewer': ['responses'],
};
const roleOf = perms => Object.entries(ROLES).find(([, p]) => p.length === perms.length && p.every(x => perms.includes(x)))?.[0] || 'Custom';

async function api(url, method = 'GET', body) {
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(method !== 'GET' && csrf ? { 'X-CSRF-Token': csrf } : {}) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/api/admin/login') { const had = !!csrf; csrf = ''; showLogin(had ? 'Session ended — please log in again.' : ''); throw new Error('Logged out'); }
  if (!res.ok) { const err = new Error(data.error || 'Something went wrong'); err.data = data; throw err; }
  return data;
}
// run an action; show any error as a toast
const act = fn => async (...a) => { try { await fn(...a); } catch (e) { if (e.message !== 'Logged out') toast(e.message, true); } };
const confirmAct = (msg, fn) => act(async (...a) => { if (confirm(msg)) await fn(...a); });

// ---------- login ----------
function showLogin(msg = '') {
  const user = h('input', { autocomplete: 'username', required: true, 'aria-label': 'Username', placeholder: 'Username' });
  const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true, 'aria-label': 'Password', placeholder: 'Password' });
  const totp = h('input', { autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: 8, 'aria-label': '6-digit 2FA code', placeholder: '6-digit 2FA code' });
  const totpWrap = h('div', { hidden: true }, totp);
  const err = h('p', { class: 'err', role: 'alert' }, msg);
  const go = h('button', { class: 'btn btn-crimson', type: 'submit' }, 'Log in');
  $('#root').replaceChildren(h('div', { class: 'login' },
    h('form', { onsubmit: async e => {
      e.preventDefault(); go.disabled = true; err.textContent = '';
      try {
        const body = { username: user.value, password: pw.value };
        if (!totpWrap.hidden && totp.value.trim()) body.totp = totp.value.trim();
        csrf = (await api('/api/admin/login', 'POST', body)).csrf;
        pw.value = ''; totp.value = ''; start();
      } catch (e2) {
        err.textContent = e2.message; go.disabled = false;
        if (e2.data?.requiresTotp) { totpWrap.hidden = false; totp.required = true; totp.focus(); totp.select(); }
        else pw.select();
      }
    } },
      h('img', { src: '/logo.jpg', alt: 'Cultural Section logo' }),
      h('h1', { class: 'display' }, 'Admin'),
      h('p', { class: 'login-sub' }, 'The Cultural Section · IIT Patna'),
      user, pw, totpWrap, go, err,
      h('a', { href: '/', class: 'hint' }, '← Back to website'))));
  user.focus();
}

const TABS = [
  ['forms', 'Forms & responses', () => can('forms') || can('responses')],
  ['connections', 'Excel & Sheets', () => can('connections')],
  ['news', 'Announcements', () => can('news')],
  ['events', 'Events', () => can('events')],
  ['teams', 'Teams', () => can('teams')],
  ['members', 'Members', () => can('members')],
  ['photos', 'Gallery', () => can('photos')],
  ['site', 'Site & fests', () => can('site')],
  ['team', 'Team & roles', () => can('users')],
  ['account', 'My account', () => true],
];

async function start() {
  try { state = await api('/api/admin/state'); csrf = state.csrf; } catch { return; }
  const tabs = TABS.filter(([, , ok]) => ok());
  if (!tabs.some(([k]) => k === view)) view = tabs[0][0];
  $('#root').replaceChildren(
    h('header', { class: 'top' }, h('div', { class: 'wrap top-in' },
      h('a', { class: 'brand', href: '/' }, h('img', { src: '/logo.jpg', alt: '', width: 44, height: 44 }), h('span', { class: 'brand-tag' }, h('b', {}, 'CULTURAL'), h('i', {}, 'ADMIN'))),
      h('div', { class: 'top-actions' },
        h('span', { class: 'who' }, `${state.me.name} · ${roleOf(state.me.perms)}`),
        h('a', { class: 'btn btn-ghost', href: '/', target: '_blank', rel: 'noopener' }, 'View site'),
        btn('Log out', act(async () => { await api('/api/admin/logout', 'POST'); csrf = ''; showLogin(); }), 'btn-saffron')))),
    h('div', { class: 'wrap main' },
      state.me.defaultPassword && h('div', { class: 'banner', role: 'alert' }, 'You are still using the default password. Change it before sharing the site.', btn('Change now', () => go('account'), 'btn-crimson')),
      h('nav', { class: 'tabs', 'aria-label': 'Admin sections' },
        tabs.map(([k, t]) => h('button', { class: 'tab', type: 'button', 'data-tab': k, onclick: () => go(k) }, t))),
      h('main', { id: 'main' })));
  render();
}
async function refresh() { state = await api('/api/admin/state'); render(); }
function go(v) { view = v; render(); window.scrollTo(0, 0); }
function render() {
  const tab = ['editor', 'responses'].includes(view) ? 'forms' : view;
  document.querySelectorAll('[data-tab]').forEach(t => t.setAttribute('aria-pressed', t.dataset.tab === tab));
  Promise.resolve(views[view]()).then(el => $('#main').replaceChildren(el)).catch(e => { if (e.message !== 'Logged out') toast(e.message, true); });
}

// ---------- views ----------
const FIELD_TYPES = [['text', 'Short text'], ['textarea', 'Long text'], ['email', 'Email'], ['tel', 'Phone'], ['number', 'Number'], ['date', 'Date'], ['radio', 'Pick one'], ['checkbox', 'Pick many / agree box'], ['select', 'Dropdown (pick one)']];
// Where to keep the crop when a photo is cut to a tile: faces are usually in the upper part.
const FOCUS = [['50% 12%', 'Top (heads)'], ['50% 30%', 'Upper (faces)'], ['50% 50%', 'Center'], ['50% 80%', 'Bottom']];
const formLink = f => `${location.origin}/join?f=${f.id}`;
const csvLink = f => `${location.origin}/export/${f.id}.csv?key=${f.exportKey}`;
const copy = (text, msg = 'Copied') => act(async () => { await navigator.clipboard.writeText(text); toast(msg); });

const views = {
  forms() {
    return h('section', { class: 'card' },
      h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Forms'),
        can('forms') && btn('+ New form', () => {
          current = { title: '', description: '', thanks: '', active: true, fields: [{ label: 'What is your full name?', type: 'text', required: true, options: [], help: '', prefill: 'name' }] };
          go('editor');
        }, 'btn-crimson')),
      h('p', { class: 'hint' }, 'Every form opens on its own page, one question at a time. Copy the link to share it anywhere.'),
      state.forms.length ? state.forms.map(f => h('div', { class: 'item' },
        h('div', {},
          h('strong', {}, f.title), h('span', { class: 'chip ' + (f.active ? 'on' : 'off') }, f.active ? 'Open' : 'Closed'),
          h('small', {}, `${state.counts[f.id] || 0} responses · ${f.fields.length} questions`)),
        h('div', { class: 'actions' },
          can('responses') && btn('Responses', act(async () => { current = await api(`/api/admin/forms/${f.id}/responses`); go('responses'); }), 'btn-crimson'),
          f.active && btn('Copy link', copy(formLink(f), 'Form link copied')),
          f.active && h('a', { class: 'btn btn-line', href: formLink(f), target: '_blank', rel: 'noopener' }, 'Preview'),
          can('forms') && btn('Edit', () => { current = structuredClone(f); go('editor'); }),
          can('forms') && btn('Duplicate', act(async () => {
            const dup = structuredClone(f); delete dup.id; dup.title += ' (copy)'; dup.active = false;
            dup.fields.forEach(x => delete x.id);
            await api('/api/admin/forms', 'POST', dup); toast('Duplicated as a closed draft'); await refresh();
          })),
          can('forms') && btn(f.active ? 'Close' : 'Open', act(async () => { await api(`/api/admin/forms/${f.id}`, 'PUT', { ...f, active: !f.active }); toast(f.active ? 'Form closed' : 'Form is live'); await refresh(); })),
          can('forms') && btn('Delete', confirmAct(`Delete "${f.title}" and all ${state.counts[f.id] || 0} responses? This cannot be undone.`, async () => {
            await api(`/api/admin/forms/${f.id}`, 'DELETE'); toast('Form deleted'); await refresh();
          }), 'btn-danger'))))
        : h('p', { class: 'empty' }, 'No forms yet — create your first one.'));
  },

  editor() {
    const f = current;
    const list = h('div');
    const draw = () => list.replaceChildren(...f.fields.map((fd, i) => {
      const hasOpts = ['select', 'radio', 'checkbox'].includes(fd.type);
      const move = d => () => { [f.fields[i], f.fields[i + d]] = [f.fields[i + d], f.fields[i]]; draw(); };
      return h('div', { class: 'frow' },
        h('label', { class: 'lbl' }, h('span', {}, h('span', { class: 'num' }, `Q${i + 1} `), 'Question'),
          h('input', { value: fd.label, required: true, maxlength: 300, oninput: e => fd.label = e.target.value })),
        h('label', { class: 'lbl' }, 'Answer type',
          h('select', { onchange: e => { fd.type = e.target.value; draw(); } },
            FIELD_TYPES.map(([v, t]) => h('option', { value: v, selected: fd.type === v }, t)))),
        h('div', { class: 'row-actions' },
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: fd.required, onchange: e => fd.required = e.target.checked }), 'Required'),
          i > 0 && btn('Up', move(-1)),
          i < f.fields.length - 1 && btn('Down', move(1)),
          btn('Remove', () => { f.fields.splice(i, 1); draw(); }, 'btn-danger')),
        hasOpts && h('label', { class: 'lbl wide' },
          fd.type === 'checkbox' ? 'Options, comma separated (leave empty for a single “I agree” box)' : 'Options, comma separated',
          h('input', { value: (fd.options || []).join(', '), placeholder: 'e.g. Music, Dance, Drama', required: fd.type !== 'checkbox',
            oninput: e => fd.options = e.target.value.split(',').map(s => s.trim()).filter(Boolean) })),
        h('label', { class: 'lbl wide' }, 'Fill from the member\'s Google account (they only confirm it once)',
          h('select', { onchange: e => fd.prefill = e.target.value },
            [['', 'No, ask this question'], ['name', 'Name'], ['email', 'Email'], ['phone', 'Phone number'], ['dob', 'Date of birth'], ['gender', 'Gender']].map(([v, t]) => h('option', { value: v, selected: (fd.prefill || '') === v }, t)))),
        h('label', { class: 'lbl wide' }, 'Helper text (optional, shown under the question)',
          h('input', { value: fd.help, maxlength: 300, oninput: e => fd.help = e.target.value })));
    }));
    draw();
    const save = h('button', { class: 'btn btn-crimson', type: 'submit' }, f.id ? 'Save changes' : 'Create form');
    return h('form', { class: 'card', onsubmit: act(async e => {
      e.preventDefault(); save.disabled = true;
      try {
        await api(f.id ? `/api/admin/forms/${f.id}` : '/api/admin/forms', f.id ? 'PUT' : 'POST', f);
        toast(f.id ? 'Form saved' : 'Form created');
        state = await api('/api/admin/state'); go('forms');
      } finally { save.disabled = false; }
    }) },
      h('div', { class: 'bar' }, h('h2', { class: 'display' }, f.id ? 'Edit form' : 'New form'), btn('Cancel', () => go('forms'))),
      h('div', { class: 'grid2' },
        h('label', { class: 'lbl' }, 'Form title', h('input', { value: f.title, required: true, maxlength: 200, placeholder: 'e.g. Dance auditions 2026', oninput: e => f.title = e.target.value })),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.active, onchange: e => f.active = e.target.checked }), 'Open — accepting responses'),
        h('label', { class: 'lbl wide' }, 'About (first screen of the form, before the questions)', h('textarea', { value: f.description, maxlength: 8000, style: 'min-height:200px', oninput: e => f.description = e.target.value })),
        h('label', { class: 'lbl wide' }, 'Note (shown in a highlighted box under the About text)', h('textarea', { value: f.note || '', maxlength: 3000, style: 'min-height:140px', oninput: e => f.note = e.target.value })),
        h('label', { class: 'lbl wide' }, 'Thank-you message (shown after submit)', h('input', { value: f.thanks, maxlength: 500, placeholder: 'Thanks! We will contact you soon.', oninput: e => f.thanks = e.target.value }))),
      h('h3', {}, 'Questions'),
      h('p', { class: 'hint' }, 'People see one question per screen, in this order. Editing a question keeps its old answers.'),
      list,
      h('div', { class: 'actions' }, btn('+ Add question', () => { f.fields.push({ label: '', type: 'text', required: false, options: [], help: '', prefill: '' }); draw(); list.lastChild.querySelector('input').focus(); }), save));
  },

  responses() {
    const { form, responses } = current;
    const rows = [...responses].reverse();
    const search = h('input', { type: 'search', placeholder: 'Search responses…', 'aria-label': 'Search responses' });
    const tbody = h('tbody');
    const drawRows = () => {
      const q = search.value.trim().toLowerCase();
      const shown = q ? rows.filter(r => (Object.values(r.data).filter(v => typeof v === 'string').join(' ') + ' ' + (r.data._m?.name || '') + ' ' + (r.data._m?.email || '')).toLowerCase().includes(q)) : rows;
      tbody.replaceChildren(...shown.map(r => h('tr', {},
        h('td', {}, fmt(r.at), r.data._m ? h('small', { class: 'hint' }, ` · ${r.data._m.name}`) : null),
        form.fields.map(f => h('td', {}, r.data[f.id] ?? '')),
        h('td', {}, btn('Delete', confirmAct('Delete this response? This cannot be undone.', async () => {
          await api(`/api/admin/forms/${form.id}/responses/${r.id}`, 'DELETE');
          current = await api(`/api/admin/forms/${form.id}/responses`); state = await api('/api/admin/state'); render();
        }), 'btn-danger')))));
      if (!shown.length) tbody.replaceChildren(h('tr', {}, h('td', { colspan: form.fields.length + 2 }, 'No matching responses.')));
    };
    search.addEventListener('input', drawRows);
    drawRows();
    return h('div', {},
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, form.title), btn('← All forms', () => go('forms'))),
        h('div', { class: 'actions' },
          h('span', { class: 'chip on' }, `${responses.length} responses`),
          h('a', { class: 'btn btn-crimson', href: csvLink(form), download: '' }, 'Download for Excel (CSV)'),
          can('connections') && btn('Google Sheets / live Excel →', () => go('connections')))),
      h('section', { class: 'card' },
        rows.length ? h('div', {},
          h('div', { class: 'table-tools' }, search),
          h('div', { class: 'table-wrap' }, h('table', {},
            h('thead', {}, h('tr', {}, h('th', {}, 'Submitted'), form.fields.map(f => h('th', {}, f.label)), h('th', {}, h('span', { class: 'sr-only' }, 'Actions')))),
            tbody)))
          : h('p', { class: 'empty' }, 'No responses yet. Share the form link!')));
  },

  connections() {
    const script = `function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  if (sheet.getLastRow() === 0) sheet.appendRow(data.headers);
  data.rows.forEach(function (row) { sheet.appendRow(row); });
  return ContentService.createTextOutput('ok');
}`;
    return h('div', {},
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Excel & Google Sheets')),
        h('p', { class: 'hint' }, 'All responses always stay in this admin panel. These connections also copy them into your spreadsheets.'),
        h('details', {}, h('summary', { style: 'cursor:pointer;font-weight:700' }, 'One-time setup for Google Sheets auto-sync (2 minutes)'),
          h('ol', { class: 'steps' },
            h('li', {}, 'Create a new Google Sheet → Extensions → Apps Script.'),
            h('li', {}, 'Delete everything there and paste this script:'),
            h('li', { style: 'list-style:none' }, h('pre', {}, script), btn('Copy script', copy(script, 'Script copied'))),
            h('li', {}, 'Deploy → New deployment → type "Web app" → Execute as: Me → Who has access: Anyone → Deploy (allow access).'),
            h('li', {}, 'Copy the Web app URL (ends with /exec) and paste it below for the form you want. Every new response then lands in the sheet instantly.')))),
      state.forms.length ? state.forms.map(f => {
        const url = h('input', { value: f.sheetWebhook, placeholder: 'https://script.google.com/macros/s/…/exec', 'aria-label': `Google Sheets web app URL for ${f.title}` });
        const st = f.sheetStatus;
        return h('section', { class: 'card' },
          h('div', { class: 'bar' }, h('h3', { style: 'margin:0' }, f.title), h('span', { class: 'chip on' }, `${state.counts[f.id] || 0} responses`)),
          h('div', { class: 'conn' },
            h('h3', {}, 'Google Sheets — auto-sync'),
            f.sheetWebhook
              ? h('p', { class: 'hint' }, h('span', { class: 'chip ' + (st?.ok ? 'on' : st ? 'bad' : 'off') }, st?.ok ? 'Connected' : st ? 'Error' : 'Not tested'), st ? `${st.msg} · ${fmt(st.at)}` : '')
              : h('p', { class: 'hint' }, h('span', { class: 'chip off' }, 'Not connected'), 'Paste your Apps Script web app URL to start syncing.'),
            h('div', { class: 'linkrow' }, url,
              btn(f.sheetWebhook ? 'Update' : 'Connect', act(async e => {
                const b = e.currentTarget; b.disabled = true;
                try { const r = await api(`/api/admin/forms/${f.id}/sheet`, 'PUT', { url: url.value }); toast(r.msg, !r.ok); await refresh(); }
                finally { b.disabled = false; }
              }), 'btn-crimson'),
              f.sheetWebhook && btn('Test', act(async () => { const r = await api(`/api/admin/forms/${f.id}/sheet-test`, 'POST'); toast(r.msg, !r.ok); await refresh(); })),
              f.sheetWebhook && btn('Send all past responses', confirmAct('Send every existing response to the sheet now? Use this once, on an empty sheet, to avoid duplicates.', async () => {
                const r = await api(`/api/admin/forms/${f.id}/sheet-sync`, 'POST'); toast(r.msg, !r.ok); await refresh();
              })),
              f.sheetWebhook && btn('Disconnect', confirmAct('Stop sending responses to this sheet?', async () => {
                await api(`/api/admin/forms/${f.id}/sheet`, 'PUT', { url: '' }); toast('Disconnected'); await refresh();
              }), 'btn-danger'))),
          h('div', { class: 'conn' },
            h('h3', {}, 'Excel — live link'),
            h('p', { class: 'hint' }, 'Excel: Data → Get Data → From Web → paste the link → Load. Click Refresh All any time for new responses. Google Sheets can also use =IMPORTDATA("link").'),
            h('div', { class: 'linkrow' },
              h('input', { readonly: true, value: csvLink(f), 'aria-label': `Live CSV link for ${f.title}`, onclick: e => e.target.select() }),
              btn('Copy link', copy(csvLink(f), 'Excel link copied'), 'btn-crimson'),
              btn('Copy IMPORTDATA formula', copy(`=IMPORTDATA("${csvLink(f)}")`, 'Formula copied')),
              h('a', { class: 'btn btn-line', href: csvLink(f), download: '' }, 'Download CSV'),
              btn('Reset link', confirmAct('Create a new private link? The old link stops working everywhere it is used.', async () => {
                await api(`/api/admin/forms/${f.id}/rotate-key`, 'POST'); toast('New link created'); await refresh();
              }), 'btn-danger')),
            h('p', { class: 'hint' }, 'Keep this link private — anyone who has it can read the responses.')));
      }) : h('section', { class: 'card' }, h('p', { class: 'empty' }, 'Create a form first.')));
  },

  news() {
    const draft = { title: '', date: new Date().toISOString().slice(0, 10), body: '' };
    let editing = null;
    const title = h('input', { required: true, maxlength: 200, placeholder: 'e.g. Annual fest auditions on Friday', oninput: e => draft.title = e.target.value });
    const date = h('input', { type: 'date', value: draft.date, oninput: e => draft.date = e.target.value });
    const body = h('textarea', { maxlength: 4000, placeholder: 'Details, venue, time…', oninput: e => draft.body = e.target.value });
    const heading = h('h2', { class: 'display' }, 'New announcement');
    const submit = h('button', { class: 'btn btn-crimson', type: 'submit' }, 'Post announcement');
    const cancel = btn('Cancel edit', () => render());
    cancel.hidden = true;
    const startEdit = a => {
      editing = a.id; Object.assign(draft, { title: a.title, date: a.date, body: a.body || '' });
      title.value = a.title; date.value = a.date; body.value = a.body || '';
      heading.textContent = 'Edit announcement'; submit.textContent = 'Save changes'; cancel.hidden = false;
      window.scrollTo({ top: 0, behavior: 'smooth' }); title.focus();
    };
    return h('div', {},
      h('form', { class: 'card', onsubmit: act(async e => {
        e.preventDefault();
        await api(editing ? `/api/admin/announcements/${editing}` : '/api/admin/announcements', editing ? 'PUT' : 'POST', draft);
        toast(editing ? 'Announcement updated' : 'Announcement posted'); await refresh();
      }) },
        h('div', { class: 'bar' }, heading),
        h('div', { class: 'grid2' },
          h('label', { class: 'lbl' }, 'Title', title),
          h('label', { class: 'lbl' }, 'Date', date),
          h('label', { class: 'lbl wide' }, 'Details (optional)', body)),
        h('div', { class: 'actions', style: 'margin-top:14px' }, submit, cancel)),
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Posted')),
        h('p', { class: 'hint' }, 'Announcements are stored in the database and served at /api/home.'),
        state.announcements.length ? state.announcements.map(a => h('div', { class: 'item' },
          h('div', {}, h('strong', {}, a.title), h('small', {}, a.date + (a.body ? ' · ' + a.body.slice(0, 90) : ''))),
          h('div', { class: 'actions' },
            btn('Edit', () => startEdit(a)),
            btn('Delete', confirmAct(`Delete "${a.title}"?`, async () => {
              await api(`/api/admin/announcements/${a.id}`, 'DELETE'); toast('Deleted'); await refresh();
            }), 'btn-danger'))))
          : h('p', { class: 'empty' }, 'Nothing posted yet.')));
  },

  photos() {
    const files = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm', multiple: true });
    const mediaUrl = h('input', { type: 'url', placeholder: 'https://… (for videos > 3 MB on Vercel free tier)' });
    const caption = h('input', { maxlength: 200, placeholder: 'e.g. Annual fest 2026' });
    const category = h('input', { maxlength: 40, list: 'cats', placeholder: 'e.g. Performances' });
    const catList = h('datalist', { id: 'cats' }, [...new Set(state.photos.map(p => p.category).filter(Boolean))].map(c => h('option', { value: c })));
    const up = h('button', { class: 'btn btn-crimson', type: 'submit' }, 'Add to gallery');
    const isVid = p => p.kind === 'video' || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(p.src || '');
    return h('div', {},
      h('form', { class: 'card', onsubmit: act(async e => {
        e.preventDefault(); up.disabled = true;
        try {
          const list = [...files.files];
          const urlVal = mediaUrl.value.trim();
          if (!list.length && !urlVal) throw new Error('Choose image/video files or paste a video URL.');
          if (urlVal) {
            up.textContent = 'Saving link…';
            await api('/api/admin/photos', 'POST', { url: urlVal, kind: 'video', caption: caption.value, category: category.value });
            toast('Video link added to gallery');
            await refresh();
            return;
          }
          for (const [i, file] of list.entries()) {
            up.textContent = `Uploading ${i + 1}/${list.length}…`;
            let dataUrl;
            if (file.type.startsWith('video/')) {
              dataUrl = await readAsDataUrl(file);
              if (dataUrl.length > 4e6) {
                throw new Error(`"${file.name}" is over ~3 MB. Vercel's free-tier upload limit is 4.5 MB — compress the clip or paste an https:// video link instead.`);
              }
            } else {
              dataUrl = await shrink(file);
              if (dataUrl.length > 4e6) throw new Error(`"${file.name}" is too big (limit ≈ 3 MB). Pick a smaller photo or GIF.`);
            }
            await api('/api/admin/photos', 'POST', { dataUrl, caption: caption.value, category: category.value });
          }
          toast(`${list.length} item${list.length > 1 ? 's' : ''} added`); await refresh();
        } finally { up.disabled = false; up.textContent = 'Add to gallery'; }
      }) },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Add photos & videos')),
        h('p', { class: 'hint' }, 'Images are resized automatically. Direct video uploads (MP4/WebM) work up to ~3 MB on the Vercel free tier; for larger HD videos, host on a free bucket/CDN and paste the direct https:// link below.'),
        h('div', { class: 'grid2' },
          h('label', { class: 'lbl' }, 'Choose photos or short videos (MP4/WebM)', files),
          h('label', { class: 'lbl' }, 'Or paste a direct https:// video URL (optional)', mediaUrl),
          h('label', { class: 'lbl' }, 'Caption (optional, applies to all)', caption),
          h('label', { class: 'lbl' }, 'Category (optional — becomes a filter on the gallery page)', category, catList)),
        h('div', { class: 'actions', style: 'margin-top:14px' }, up)),
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Gallery')),
        h('p', { class: 'hint' }, 'Items appear on the Gallery page in this order. Use “Make first” to move one to the front.'),
        state.photos.length ? h('div', { class: 'photos' }, h('datalist', { id: 'cats2' }, [...new Set(state.photos.map(p => p.category).filter(Boolean))].map(c => h('option', { value: c }))), state.photos.map((p, i) => {
          const cap = h('input', { value: p.caption, maxlength: 200, 'aria-label': 'Caption', placeholder: 'Caption' });
          const cat = h('input', { value: p.category || '', maxlength: 40, 'aria-label': 'Category', placeholder: 'Category', list: 'cats2' });
          const vid = isVid(p);
          const previewEl = vid
            ? h('video', { src: p.src, controls: true, muted: true, preload: 'metadata' })
            : h('img', { src: p.src, alt: p.caption || 'Club photo', loading: 'lazy', style: `object-position:${p.pos || '50% 30%'}` });
          const focus = !vid ? h('select', { 'aria-label': 'Which part of the photo to keep when it is cropped', onchange: act(async e => {
            await api(`/api/admin/photos/${p.id}`, 'PUT', { pos: e.target.value }); previewEl.style.objectPosition = e.target.value; toast('Framing saved');
          }) }, FOCUS.map(([v, t]) => h('option', { value: v, selected: v === (p.pos || '50% 30%') }, t))) : null;
          return h('figure', {},
            previewEl,
            h('figcaption', {},
              vid ? h('span', { class: 'chip on', style: 'justify-self:start' }, 'Video (with audio)') : null,
              cap, cat,
              focus ? h('label', { class: 'lbl' }, 'Keep in frame', focus) : null,
              h('div', { class: 'actions' },
                btn('Save', act(async () => { await api(`/api/admin/photos/${p.id}`, 'PUT', { caption: cap.value, category: cat.value }); toast('Saved'); await refresh(); })),
                i > 0 && btn('Make first', act(async () => { await api(`/api/admin/photos/${p.id}`, 'PUT', { toFront: true }); toast('Moved to the front'); await refresh(); })),
                btn('Delete', confirmAct('Delete this item?', async () => { await api(`/api/admin/photos/${p.id}`, 'DELETE'); toast('Deleted'); await refresh(); }), 'btn-danger'))));
        }))
          : h('p', { class: 'empty' }, 'No media yet.')));
  },

  async team() {
    const users = await api('/api/admin/users');
    const editor = u => {
      const d = { name: u?.name || '', username: u?.username || '', password: '', perms: [...(u?.perms || ROLES['Editor'])] };
      const boxes = h('div', { class: 'perms' });
      const role = h('select', { onchange: e => { if (ROLES[e.target.value]) { d.perms = [...ROLES[e.target.value]]; drawBoxes(); } } },
        [...Object.keys(ROLES), 'Custom'].map(r => h('option', { value: r, selected: roleOf(d.perms) === r }, r)));
      const drawBoxes = () => boxes.replaceChildren(...state.perms.map(p => h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: d.perms.includes(p), onchange: e => { d.perms = e.target.checked ? [...d.perms, p] : d.perms.filter(x => x !== p); role.value = roleOf(d.perms); } }), PERM_LABELS[p])));
      drawBoxes();
      return h('form', { class: 'card', onsubmit: act(async e => {
        e.preventDefault();
        await api(u ? `/api/admin/users/${u.id}` : '/api/admin/users', u ? 'PUT' : 'POST', d);
        toast(u ? 'Member updated' : 'Member added — share their username and password with them'); await refresh();
      }) },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, u ? `Edit ${u.name}` : 'Add a team member'), u && btn('Cancel', () => render())),
        h('div', { class: 'grid2' },
          h('label', { class: 'lbl' }, 'Name', h('input', { required: true, maxlength: 80, value: d.name, oninput: e => d.name = e.target.value })),
          h('label', { class: 'lbl' }, 'Username (for login)', h('input', { required: true, maxlength: 40, value: d.username, autocomplete: 'off', oninput: e => d.username = e.target.value })),
          h('label', { class: 'lbl' }, u ? 'New password (leave empty to keep)' : 'Password (min 10 characters)', h('input', { type: 'password', minlength: 10, required: !u, autocomplete: 'new-password', oninput: e => d.password = e.target.value })),
          h('label', { class: 'lbl' }, 'Role', role),
          h('div', { class: 'lbl wide' }, 'What they can see and change', boxes)),
        h('div', { class: 'actions', style: 'margin-top:14px' }, h('button', { class: 'btn btn-crimson', type: 'submit' }, u ? 'Save member' : 'Add member')));
    };
    const slot = h('div', {}, editor());
    return h('div', {},
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Team & roles')),
        h('p', { class: 'hint' }, 'Give other people their own login. Their role decides which tabs they see and what they can change.'),
        users.map(u => h('div', { class: 'item' },
          h('div', {}, h('strong', {}, u.name), h('span', { class: 'chip on' }, roleOf(u.perms)), u.totpEnabled && h('span', { class: 'chip on' }, '2FA on'), u.id === state.me.id && h('span', { class: 'chip off' }, 'You'),
            h('small', {}, `@${u.username} · ${u.perms.map(p => PERM_LABELS[p]).join(', ')}`)),
          h('div', { class: 'actions' },
            btn('Edit', () => { slot.replaceChildren(editor(u)); slot.scrollIntoView({ behavior: 'smooth' }); }),
            u.id !== state.me.id && u.totpEnabled && btn('Reset 2FA', confirmAct(`Reset two-factor authentication for ${u.name}? They will be logged out.`, async () => {
              await api(`/api/admin/users/${u.id}/reset-totp`, 'POST'); toast('2FA reset'); await refresh();
            })),
            u.id !== state.me.id && btn('Remove', confirmAct(`Remove ${u.name}? They will be logged out immediately.`, async () => {
              await api(`/api/admin/users/${u.id}`, 'DELETE'); toast('Member removed'); await refresh();
            }), 'btn-danger'))))),
      slot);
  },

  async members() {
    const { members } = await api('/api/admin/members');
    const q = h('input', { type: 'search', placeholder: 'Search name or email', 'aria-label': 'Search members' });
    const list = h('div');
    const slot = h('div');
    const when = iso => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
    const open = id => act(async () => {
      const d = await api(`/api/admin/members/${id}`);
      const m = d.member;
      slot.replaceChildren(h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, m.name), btn('Close', () => slot.replaceChildren())),
        h('p', {}, m.email, m.verifiedInstitute ? ' · IIT Patna account' : ''),
        h('p', { class: 'hint' }, `Joined ${when(m.created)} · last sign-in ${when(m.lastLogin)}`),
        h('p', {}, `Date of birth: ${m.dob || '—'} · Gender: ${m.gender || '—'} · Phone: ${m.phone || '—'}`),
        h('p', { class: 'hint' }, m.consent ? `Accepted privacy notice ${m.consent.notice} on ${when(m.consent.at)}` : 'No consent recorded yet'),
        h('p', {}, d.submissions.length ? 'Applications: ' + d.submissions.map(s => `${s.title} (${when(s.at)})`).join(', ') : 'No applications'),
        h('div', { class: 'actions' }, btn('Delete this member and their data', confirmAct(`Delete ${m.name}? Their profile, drafts and applications are removed for good.`, async () => {
          await api(`/api/admin/members/${id}`, 'DELETE'); toast('Member deleted'); slot.replaceChildren(); await refresh();
        }), 'btn-danger'))));
      slot.scrollIntoView({ behavior: 'smooth' });
    });
    const draw = () => {
      const needle = q.value.trim().toLowerCase();
      const rows = members.filter(m => !needle || m.name.toLowerCase().includes(needle) || m.email.includes(needle));
      list.replaceChildren(...(rows.length ? rows.map(m => h('div', { class: 'item' },
        h('div', {}, h('strong', {}, m.name), m.hd ? h('span', { class: 'chip on' }, m.hd) : null, h('small', {}, `${m.email} · joined ${when(m.created)} · ${m.submissions} application(s)`)),
        h('div', { class: 'actions' }, btn('View', open(m.id))))) : [h('p', { class: 'empty' }, members.length ? 'No match.' : 'Nobody has signed in yet.')]));
    };
    q.addEventListener('input', draw); draw();
    return h('div', {},
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, `Members (${members.length})`), h('a', { class: 'btn btn-line', href: '/api/admin/members.csv', download: 'members.csv' }, 'Download CSV')),
        h('p', { class: 'hint' }, 'People who signed in with Google. Birthday, gender and phone appear only if they added them. Handle with care: see the privacy notice.'),
        q, list),
      slot);
  },

  events() {
    const STATUS_LABEL = { upcoming: 'Upcoming', ongoing: 'Live now', earlier: 'Earlier' };
    const slot = h('div');
    const editor = ev => {
      const d = {
        title: '', summary: '', description: '', venue: '', category: '', start: '', end: '',
        statusOverride: '', formId: '', image: '', photos: [], fest: '', week: '', tier: '', teamEvent: false, quote: '', icon: '', capacity: 0,
        ...(ev ? structuredClone(ev) : {}),
      };
      d.photos = Array.isArray(d.photos) ? d.photos.map(p => ({ src: p.src, caption: p.caption || '' })) : [];

      const preview = h('div', { class: 'imgprev' });
      const drawPreview = () => preview.replaceChildren(...(d.image
        ? [h('img', { src: d.image, alt: 'Cover preview' }), btn('Remove image', () => { d.image = ''; drawPreview(); }, 'btn-danger')]
        : [h('span', { class: 'hint', text: 'No cover image — a coloured card with the category name is used instead.' })]));
      drawPreview();
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', onchange: act(async e => {
        if (!e.target.files[0]) return;
        d.image = await uploadImage(e.target.files[0], 1600); e.target.value = ''; drawPreview(); toast('Cover image added — save the event to keep it');
      }) });

      const photosWrap = h('div', { class: 'ev-photos-edit' });
      const drawPhotos = () => photosWrap.replaceChildren(...(d.photos.length
        ? d.photos.map((p, i) => {
          const move = k => () => { [d.photos[i], d.photos[i + k]] = [d.photos[i + k], d.photos[i]]; drawPhotos(); };
          return h('div', { class: 'ev-photo-row' },
            h('img', { src: p.src, alt: p.caption || `Event photo ${i + 1}`, loading: 'lazy' }),
            h('div', { class: 'ev-photo-meta' },
              h('input', { value: p.caption || '', maxlength: 200, placeholder: 'Caption (optional)', 'aria-label': `Photo ${i + 1} caption`, oninput: e => p.caption = e.target.value }),
              h('div', { class: 'actions' },
                i > 0 && btn('←', move(-1)),
                i < d.photos.length - 1 && btn('→', move(1)),
                btn('Remove', () => { d.photos.splice(i, 1); drawPhotos(); }, 'btn-danger'))));
        })
        : [h('span', { class: 'hint', text: 'No extra event photos yet. Add photos from past or ongoing events — visitors see them when they click the event card.' })]));
      drawPhotos();
      const multiInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, onchange: act(async e => {
        const list = [...e.target.files];
        if (!list.length) return;
        multiInput.disabled = true;
        try {
          for (const f of list) {
            if (d.photos.length >= 24) { toast('Maximum 24 photos per event', true); break; }
            const src = await uploadImage(f, 1600);
            d.photos.push({ src, caption: '' });
          }
          drawPhotos();
          toast(`${list.length} photo${list.length > 1 ? 's' : ''} attached — click Save event to publish`);
        } finally { e.target.value = ''; multiInput.disabled = false; }
      }) });

      const hint = h('p', { class: 'hint' });
      const showHint = () => { hint.textContent = d.start ? `By its dates this event is currently: ${STATUS_LABEL[autoStatus(d)]}.` : ''; };
      const save = h('button', { class: 'btn btn-crimson', type: 'submit' }, ev ? 'Save event' : 'Create event');
      showHint();
      return h('form', { class: 'card', onsubmit: act(async e => {
        e.preventDefault(); save.disabled = true;
        try {
          await api(ev ? `/api/admin/events/${ev.id}` : '/api/admin/events', ev ? 'PUT' : 'POST', d);
          toast(ev ? 'Event saved' : 'Event created'); await refresh();
        } finally { save.disabled = false; }
      }) },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, ev ? 'Edit event' : 'New event'), ev && btn('Cancel', () => slot.replaceChildren(editor()))),
        h('div', { class: 'grid2' },
          h('label', { class: 'lbl wide' }, 'Title', h('input', { required: true, maxlength: 120, value: d.title, placeholder: 'e.g. Awaaz-e-Mehfil', oninput: e => d.title = e.target.value })),
          h('label', { class: 'lbl' }, 'Starts', h('input', { type: 'datetime-local', required: true, value: d.start, oninput: e => { d.start = e.target.value; showHint(); } })),
          h('label', { class: 'lbl' }, 'Ends (required for multi-day events; defaults to 2h)', h('input', { type: 'datetime-local', value: d.end, oninput: e => { d.end = e.target.value; showHint(); } })),
          h('label', { class: 'lbl' }, 'Venue / platform', h('input', { maxlength: 120, value: d.venue, placeholder: 'e.g. IIT Patna Campus', oninput: e => d.venue = e.target.value })),
          h('label', { class: 'lbl' }, 'Category (optional)', h('input', { maxlength: 30, value: d.category, list: 'evcats', placeholder: 'e.g. Music', oninput: e => d.category = e.target.value }),
            h('datalist', { id: 'evcats' }, [...new Set(state.events.map(x => x.category).filter(Boolean))].map(c => h('option', { value: c })))),
          h('label', { class: 'lbl' }, 'Fest / program (optional)',
            h('select', { onchange: e => d.fest = e.target.value },
              h('option', { value: '', selected: !d.fest }, 'Standalone Cultural Section event'),
              (state.fests || []).map(f => h('option', { value: f.slug, selected: d.fest === f.slug }, f.name)))),
          h('label', { class: 'lbl' }, 'Schedule week (for Carpe Diem / multi-week fests)',
            h('select', { onchange: e => d.week = e.target.value },
              [['', 'Standalone / not in weekly schedule tabs'], ['week1', 'Week 1 (Dec 12–18)'], ['week2', 'Week 2 (Dec 21–27)']]
                .map(([v, t]) => h('option', { value: v, selected: (d.week || '') === v }, t)))),
          h('label', { class: 'lbl' }, 'Schedule tier & icon',
            h('div', { class: 'actions' },
              h('select', { 'aria-label': 'Event tier', onchange: e => d.tier = e.target.value },
                [['', 'Standard'], ['major', 'Major event'], ['minor', 'Minor event']].map(([v, t]) => h('option', { value: v, selected: (d.tier || '') === v }, t))),
              h('select', { 'aria-label': 'Schedule icon', onchange: e => d.icon = e.target.value },
                [['', 'Auto icon'], ['mic', 'Mic'], ['masks', 'Masks'], ['search', 'Scavenger'], ['camera', 'Camera'], ['diya', 'Diya'], ['fire', 'Bonfire']].map(([v, t]) => h('option', { value: v, selected: (d.icon || '') === v }, t))))),
          h('label', { class: 'lbl wide' }, 'Short summary (shown on the card, max 200)', h('input', { maxlength: 200, value: d.summary, oninput: e => d.summary = e.target.value })),
          h('label', { class: 'lbl wide' }, 'Highlight quote (optional, shown on major schedule cards)', h('input', { maxlength: 240, value: d.quote || '', oninput: e => d.quote = e.target.value })),
          h('label', { class: 'lbl wide' }, 'Full description (shown when someone opens the event)', h('textarea', { maxlength: 4000, value: d.description, style: 'min-height:140px', oninput: e => d.description = e.target.value })),
          h('div', { class: 'lbl wide' }, 'Cover image', file, preview),
          h('div', { class: 'lbl wide' }, 'Event photos (attached gallery shown when visitors click the event card)', multiInput, photosWrap),
          h('label', { class: 'lbl' }, 'Registration form (adds a “Register” button)',
            h('select', { onchange: e => d.formId = e.target.value },
              h('option', { value: '', selected: !d.formId }, 'None'),
              state.forms.map(f => h('option', { value: f.id, selected: d.formId === f.id }, f.title + (f.active ? '' : ' (closed)'))))),
          h('label', { class: 'lbl' }, 'Status',
            h('select', { onchange: e => d.statusOverride = e.target.value },
              [['', 'Automatic from the dates (recommended)'], ['upcoming', 'Always show as Upcoming'], ['ongoing', 'Always show as Happening now'], ['earlier', 'Always show as Earlier']]
                .map(([v, t]) => h('option', { value: v, selected: d.statusOverride === v }, t)))),
          h('label', { class: 'lbl' }, 'Capacity (optional, 0 = unlimited)', h('input', { type: 'number', min: 0, max: 100000, value: d.capacity || 0, oninput: e => d.capacity = Number(e.target.value) || 0 })),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!d.teamEvent, onchange: e => d.teamEvent = e.target.checked }), 'Team event badge')),
        hint,
        h('div', { class: 'actions' }, save));
    };
    slot.replaceChildren(editor());
    return h('div', {},
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Events')),
        h('p', { class: 'hint' }, 'Events move between Upcoming → Happening now → Earlier on their own, based on the dates. Times are in the club’s local time.'),
        state.events.length ? state.events.map(ev => h('div', { class: 'item' },
          h('div', {},
            h('strong', {}, ev.title),
            h('span', { class: 'chip ' + (ev.status === 'ongoing' ? 'on' : ev.status === 'upcoming' ? 'bad' : 'off') }, STATUS_LABEL[ev.status]),
            ev.statusOverride && h('span', { class: 'chip off' }, 'status pinned'),
            ev.fest ? h('span', { class: 'chip on' }, (state.fests || []).find(f => f.slug === ev.fest)?.name || ev.fest) : h('span', { class: 'chip off' }, 'Club event'),
            ev.photos?.length ? h('span', { class: 'chip on' }, `${ev.photos.length} photo${ev.photos.length === 1 ? '' : 's'}`) : null,
            h('small', {}, `${ev.start.replace('T', ' ')}${ev.venue ? ' · ' + ev.venue : ''}`)),
          h('div', { class: 'actions' },
            btn('Edit', () => { slot.replaceChildren(editor(ev)); slot.scrollIntoView({ behavior: 'smooth' }); }),
            btn('Delete', confirmAct(`Delete "${ev.title}"?`, async () => { await api(`/api/admin/events/${ev.id}`, 'DELETE'); toast('Event deleted'); await refresh(); }), 'btn-danger'))))
          : h('p', { class: 'empty' }, 'No events yet — create the first one below.')),
      slot);
  },

  teams() {
    const ACCENTS = [['crimson', 'Crimson'], ['saffron', 'Saffron'], ['magenta', 'Magenta'], ['flame', 'Flame orange'], ['green', 'Green'], ['maroon', 'Maroon']];
    const slot = h('div');
    const editor = team => {
      const d = { name: '', tagline: '', description: '', accent: 'crimson', members: [], ...(team ? structuredClone(team) : {}) };
      const list = h('div');
      const draw = () => list.replaceChildren(...d.members.map((m, i) => {
        const move = k => () => { [d.members[i], d.members[i + k]] = [d.members[i + k], d.members[i]]; draw(); };
        const photo = h('div', { class: 'imgprev small' });
        const drawPhoto = () => photo.replaceChildren(...(m.photo ? [h('img', { src: m.photo, alt: '' }), btn('Remove photo', () => { m.photo = ''; drawPhoto(); }, 'btn-danger')] : []));
        drawPhoto();
        return h('div', { class: 'frow member-row' },
          h('label', { class: 'lbl' }, h('span', {}, h('span', { class: 'num' }, `#${i + 1} `), 'Name'), h('input', { required: true, maxlength: 60, value: m.name, oninput: e => m.name = e.target.value })),
          h('label', { class: 'lbl' }, 'Role', h('input', { maxlength: 60, value: m.role, placeholder: 'e.g. Head', oninput: e => m.role = e.target.value })),
          h('div', { class: 'row-actions' },
            i > 0 && btn('Up', move(-1)), i < d.members.length - 1 && btn('Down', move(1)),
            btn('Remove', () => { d.members.splice(i, 1); draw(); }, 'btn-danger')),
          h('label', { class: 'lbl wide' }, 'Short bio (optional)', h('input', { maxlength: 240, value: m.bio, oninput: e => m.bio = e.target.value })),
          h('label', { class: 'lbl' }, 'Instagram link (https://…)', h('input', { type: 'url', maxlength: 200, value: m.instagram, oninput: e => m.instagram = e.target.value })),
          h('label', { class: 'lbl' }, 'LinkedIn link (https://…)', h('input', { type: 'url', maxlength: 200, value: m.linkedin, oninput: e => m.linkedin = e.target.value })),
          h('div', { class: 'lbl wide' }, 'Photo (optional)',
            h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', onchange: act(async e => {
              if (!e.target.files[0]) return;
              m.photo = await uploadImage(e.target.files[0], 700); e.target.value = ''; drawPhoto();
            }) }), photo));
      }));
      draw();
      const save = h('button', { class: 'btn btn-crimson', type: 'submit' }, team ? 'Save team' : 'Create team');
      return h('form', { class: 'card', onsubmit: act(async e => {
        e.preventDefault(); save.disabled = true;
        try {
          await api(team ? `/api/admin/teams/${team.id}` : '/api/admin/teams', team ? 'PUT' : 'POST', d);
          toast(team ? 'Team saved' : 'Team created'); await refresh();
        } finally { save.disabled = false; }
      }) },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, team ? `Edit ${team.name}` : 'New team'), team && btn('Cancel', () => slot.replaceChildren(editor()))),
        h('div', { class: 'grid2' },
          h('label', { class: 'lbl' }, 'Team name', h('input', { required: true, maxlength: 60, value: d.name, placeholder: 'e.g. Core Team', oninput: e => d.name = e.target.value })),
          h('label', { class: 'lbl' }, 'Colour', h('select', { onchange: e => d.accent = e.target.value }, ACCENTS.map(([v, t]) => h('option', { value: v, selected: d.accent === v }, t)))),
          h('label', { class: 'lbl wide' }, 'Tagline', h('input', { maxlength: 120, value: d.tagline, oninput: e => d.tagline = e.target.value })),
          h('label', { class: 'lbl wide' }, 'Description (optional)', h('textarea', { maxlength: 600, value: d.description, oninput: e => d.description = e.target.value }))),
        h('h3', {}, 'Members'),
        h('p', { class: 'hint' }, 'Up to 30 per team. A team of four is just four rows.'),
        list,
        h('div', { class: 'actions' },
          btn('+ Add member', () => { d.members.push({ name: '', role: '', bio: '', photo: '', instagram: '', linkedin: '' }); draw(); list.lastChild.querySelector('input').focus(); }),
          save));
    };
    slot.replaceChildren(editor());
    const move = (t, dir) => act(async () => { await api(`/api/admin/teams/${t.id}/move`, 'POST', { dir }); await refresh(); });
    return h('div', {},
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Teams')),
        h('p', { class: 'hint' }, 'Teams appear on the Teams page in this order.'),
        state.teams.length ? state.teams.map((t, i) => h('div', { class: 'item' },
          h('div', {}, h('strong', {}, t.name), h('span', { class: 'chip on' }, `${t.members.length} member${t.members.length === 1 ? '' : 's'}`), h('small', {}, t.members.map(m => m.name).join(', ') || 'No members yet')),
          h('div', { class: 'actions' },
            i > 0 && btn('Up', move(t, -1)), i < state.teams.length - 1 && btn('Down', move(t, 1)),
            btn('Edit', () => { slot.replaceChildren(editor(t)); slot.scrollIntoView({ behavior: 'smooth' }); }),
            btn('Delete', confirmAct(`Delete the team "${t.name}" and its ${t.members.length} members?`, async () => { await api(`/api/admin/teams/${t.id}`, 'DELETE'); toast('Team deleted'); await refresh(); }), 'btn-danger'))))
          : h('p', { class: 'empty' }, 'No teams yet — create the first one below.')),
      slot);
  },

  site() {
    const s = structuredClone(state.site || {});
    const fests = state.fests || [];
    const festSlot = h('div');
    const saveSite = h('button', { class: 'btn btn-crimson', type: 'submit' }, 'Save website settings');

    const siteForm = h('form', { class: 'card', onsubmit: act(async e => {
      e.preventDefault(); saveSite.disabled = true;
      try {
        await api('/api/admin/site', 'PUT', s);
        toast('Website settings saved'); await refresh();
      } finally { saveSite.disabled = false; }
    }) },
      h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Homepage & Cultural Section'), h('a', { class: 'btn btn-line', href: '/', target: '_blank', rel: 'noopener' }, 'Preview homepage ↗')),
      h('p', { class: 'hint' }, 'Controls the main Cultural Section homepage (/), hero headline, leadership note, homepage fest spotlight, and which form opens when visitors click “Join us” in the top bar.'),
      h('div', { class: 'grid2' },
        h('label', { class: 'lbl' }, 'Organisation name', h('input', { required: true, maxlength: 80, value: s.orgName || '', oninput: e => s.orgName = e.target.value })),
        h('label', { class: 'lbl' }, 'Hero eyebrow', h('input', { maxlength: 120, value: s.heroEyebrow || '', oninput: e => s.heroEyebrow = e.target.value })),
        h('label', { class: 'lbl wide' }, 'Hero headline', h('input', { required: true, maxlength: 80, value: s.heroTitle || '', oninput: e => s.heroTitle = e.target.value })),
        h('label', { class: 'lbl wide' }, 'Hero tagline', h('input', { maxlength: 160, value: s.heroTagline || '', oninput: e => s.heroTagline = e.target.value })),
        h('label', { class: 'lbl wide' }, 'Hero intro text', h('textarea', { maxlength: 400, value: s.heroLead || '', oninput: e => s.heroLead = e.target.value })),
        h('label', { class: 'lbl' }, 'Primary hero button label', h('input', { maxlength: 60, value: s.heroPrimaryText || '', oninput: e => s.heroPrimaryText = e.target.value })),
        h('label', { class: 'lbl' }, 'Secondary hero button label', h('input', { maxlength: 60, value: s.heroSecondaryText || '', oninput: e => s.heroSecondaryText = e.target.value })),
        h('label', { class: 'lbl' }, 'Main navbar “Join us” form',
          h('select', { onchange: e => s.clubFormId = e.target.value },
            h('option', { value: '', selected: !s.clubFormId }, 'Auto (Join Cultural Section)'),
            state.forms.map(f => h('option', { value: f.id, selected: s.clubFormId === f.id }, f.title + (f.active ? '' : ' (closed)'))))),
        h('label', { class: 'lbl' }, 'Homepage fest spotlight',
          h('select', { onchange: e => s.featuredFestSlug = e.target.value },
            h('option', { value: '', selected: !s.featuredFestSlug }, 'None (hide spotlight)'),
            fests.map(f => h('option', { value: f.slug, selected: s.featuredFestSlug === f.slug }, f.name + (f.active ? '' : ' (hidden)'))))),
        h('label', { class: 'lbl' }, 'About section kicker', h('input', { maxlength: 80, value: s.aboutKicker || '', oninput: e => s.aboutKicker = e.target.value })),
        h('label', { class: 'lbl' }, 'About section heading', h('input', { maxlength: 140, value: s.aboutTitle || '', oninput: e => s.aboutTitle = e.target.value })),
        h('label', { class: 'lbl wide' }, 'About section copy', h('textarea', { maxlength: 1200, value: s.aboutBody || '', oninput: e => s.aboutBody = e.target.value })),
        h('label', { class: 'lbl' }, 'Highlight line', h('input', { maxlength: 120, value: s.hypeLine || '', oninput: e => s.hypeLine = e.target.value })),
        h('label', { class: 'lbl' }, 'Lead name', h('input', { maxlength: 80, value: s.leadName || '', oninput: e => s.leadName = e.target.value })),
        h('label', { class: 'lbl' }, 'Lead role', h('input', { maxlength: 120, value: s.leadRole || '', oninput: e => s.leadRole = e.target.value })),
        h('label', { class: 'lbl wide' }, 'Leadership note', h('input', { maxlength: 300, value: s.leadNote || '', oninput: e => s.leadNote = e.target.value }))),
      h('div', { class: 'actions', style: 'margin-top:14px' }, saveSite));

    const festEditor = fest => {
      const d = {
        name: '', slug: '', eyebrow: 'The Cultural Section · IIT Patna presents', tagline: '', subtitle: '',
        datesLabel: '', week1Label: 'Week 1', week1Dates: '', week2Label: 'Week 2', week2Dates: '',
        banner: '', description: '', hypeLine: '', formId: '', active: true, featured: false,
        ...(fest ? structuredClone(fest) : {}),
      };
      const bannerPrev = h('div', { class: 'imgprev' });
      const drawBanner = () => bannerPrev.replaceChildren(...(d.banner
        ? [h('img', { src: d.banner, alt: 'Banner preview' }), btn('Remove banner', () => { d.banner = ''; drawBanner(); }, 'btn-danger')]
        : [h('span', { class: 'hint', text: 'No banner image yet — upload one to highlight this fest on the homepage and fest page.' })]));
      drawBanner();
      const bannerFile = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', onchange: act(async e => {
        if (!e.target.files[0]) return;
        d.banner = await uploadImage(e.target.files[0], 1800); e.target.value = ''; drawBanner(); toast('Banner added — save fest to publish');
      }) });
      const save = h('button', { class: 'btn btn-crimson', type: 'submit' }, fest ? 'Save fest' : 'Create fest');
      return h('form', { class: 'card', onsubmit: act(async e => {
        e.preventDefault(); save.disabled = true;
        try {
          await api(fest ? `/api/admin/fests/${fest.id}` : '/api/admin/fests', fest ? 'PUT' : 'POST', d);
          toast(fest ? 'Fest saved' : 'Fest created'); await refresh();
        } finally { save.disabled = false; }
      }) },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, fest ? `Edit ${fest.name}` : 'Add future fest / series'), fest && btn('Cancel', () => festSlot.replaceChildren(festEditor()))),
        h('div', { class: 'grid2' },
          h('label', { class: 'lbl' }, 'Fest name', h('input', { required: true, maxlength: 80, value: d.name, placeholder: 'e.g. Carpe Diem or Spring Cultural Fest', oninput: e => d.name = e.target.value })),
          h('label', { class: 'lbl' }, 'URL slug (lowercase, dashes)', h('input', { maxlength: 40, value: d.slug, placeholder: 'auto from name, e.g. carpe-diem', oninput: e => d.slug = e.target.value })),
          h('label', { class: 'lbl wide' }, 'Eyebrow', h('input', { maxlength: 120, value: d.eyebrow, oninput: e => d.eyebrow = e.target.value })),
          h('label', { class: 'lbl' }, 'Tagline', h('input', { maxlength: 120, value: d.tagline, placeholder: 'e.g. Seize the Moment', oninput: e => d.tagline = e.target.value })),
          h('label', { class: 'lbl' }, 'Dates label', h('input', { maxlength: 80, value: d.datesLabel, placeholder: 'e.g. December 12 – 27, 2026', oninput: e => d.datesLabel = e.target.value })),
          h('label', { class: 'lbl wide' }, 'Subtitle', h('input', { maxlength: 160, value: d.subtitle, oninput: e => d.subtitle = e.target.value })),
          h('label', { class: 'lbl' }, 'Week 1 label', h('input', { maxlength: 40, value: d.week1Label, oninput: e => d.week1Label = e.target.value })),
          h('label', { class: 'lbl' }, 'Week 1 dates', h('input', { maxlength: 60, value: d.week1Dates, oninput: e => d.week1Dates = e.target.value })),
          h('label', { class: 'lbl' }, 'Week 2 label', h('input', { maxlength: 40, value: d.week2Label, oninput: e => d.week2Label = e.target.value })),
          h('label', { class: 'lbl' }, 'Week 2 dates', h('input', { maxlength: 60, value: d.week2Dates, oninput: e => d.week2Dates = e.target.value })),
          h('label', { class: 'lbl wide' }, 'Description', h('textarea', { maxlength: 2000, value: d.description, oninput: e => d.description = e.target.value })),
          h('label', { class: 'lbl' }, 'Hype line (optional)', h('input', { maxlength: 120, value: d.hypeLine, oninput: e => d.hypeLine = e.target.value })),
          h('label', { class: 'lbl' }, 'Fest registration form (optional)',
            h('select', { onchange: e => d.formId = e.target.value },
              h('option', { value: '', selected: !d.formId }, 'None / browse open forms'),
              state.forms.map(f => h('option', { value: f.id, selected: d.formId === f.id }, f.title)))),
          h('div', { class: 'lbl wide' }, 'Banner image', bannerFile, bannerPrev),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!d.featured, onchange: e => d.featured = e.target.checked }), 'Feature as homepage spotlight'),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d.active !== false, onchange: e => d.active = e.target.checked }), 'Visible on website')),
        h('div', { class: 'actions', style: 'margin-top:14px' }, save));
    };
    festSlot.replaceChildren(festEditor());

    return h('div', {},
      siteForm,
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Fests & flagship programs')),
        h('p', { class: 'hint' }, 'Carpe Diem and any future festivals managed by The Cultural Section. Link events to a fest in the Events tab.'),
        fests.length ? fests.map(f => {
          const count = (state.events || []).filter(ev => ev.fest === f.slug).length;
          const url = f.slug === 'carpe-diem' ? '/carpe-diem' : `/fest?s=${encodeURIComponent(f.slug)}`;
          return h('div', { class: 'item' },
            h('div', {},
              h('strong', {}, f.name),
              h('span', { class: 'chip ' + (f.active ? 'on' : 'off') }, f.active ? 'Live' : 'Hidden'),
              (s.featuredFestSlug === f.slug || f.featured) && h('span', { class: 'chip bad' }, 'Homepage spotlight'),
              h('small', {}, `${url} · ${f.datesLabel || 'Dates TBA'} · ${count} sub-event${count === 1 ? '' : 's'}`)),
            h('div', { class: 'actions' },
              h('a', { class: 'btn btn-line', href: url, target: '_blank', rel: 'noopener' }, 'Open ↗'),
              btn('Edit', () => { festSlot.replaceChildren(festEditor(f)); festSlot.scrollIntoView({ behavior: 'smooth' }); }),
              btn('Delete', confirmAct(`Delete "${f.name}"? Its sub-events will become standalone club events.`, async () => { await api(`/api/admin/fests/${f.id}`, 'DELETE'); toast('Fest deleted'); await refresh(); }), 'btn-danger')));
        }) : h('p', { class: 'empty' }, 'No fests yet — create one below.')),
      festSlot);
  },

  account() {
    const cur = h('input', { type: 'password', required: true, autocomplete: 'current-password' });
    const pw = h('input', { type: 'password', required: true, minlength: 10, autocomplete: 'new-password' });
    const pw2 = h('input', { type: 'password', required: true, minlength: 10, autocomplete: 'new-password' });

    const totpSlot = h('div');
    const drawTotp = () => {
      if (state.me.totpEnabled) {
        if (state.me.totpFromEnv) {
          totpSlot.replaceChildren(
            h('p', {}, h('span', { class: 'chip on' }, 'Enabled via ADMIN_TOTP_SECRET')),
            h('p', { class: 'hint' }, '2FA is enforced from the server environment for the owner account.'));
          return;
        }
        const dp = h('input', { type: 'password', required: true, autocomplete: 'current-password', placeholder: 'Current password' });
        const dc = h('input', { required: true, inputmode: 'numeric', maxlength: 8, autocomplete: 'one-time-code', placeholder: '6-digit code' });
        totpSlot.replaceChildren(
          h('p', {}, h('span', { class: 'chip on' }, '2FA active'), ' Your login requires a 6-digit authenticator code.'),
          h('form', { class: 'grid2', onsubmit: act(async e => {
            e.preventDefault();
            await api('/api/admin/me/totp/disable', 'POST', { password: dp.value, code: dc.value });
            toast('2FA disabled'); await start();
          }) },
            h('label', { class: 'lbl' }, 'Password', dp),
            h('label', { class: 'lbl' }, 'Authenticator code', dc),
            h('div', { class: 'actions lbl wide' }, h('button', { class: 'btn btn-danger', type: 'submit' }, 'Disable 2FA'))));
        return;
      }
      totpSlot.replaceChildren(
        h('p', { class: 'hint' }, 'Protect your admin account with an authenticator app (Google Authenticator, Authy, 1Password, or Bitwarden).'),
        btn('Set up 2FA', act(async () => {
          const { secret, uri } = await api('/api/admin/me/totp/setup', 'POST');
          const code = h('input', { required: true, inputmode: 'numeric', maxlength: 8, autocomplete: 'one-time-code', placeholder: '123456' });
          totpSlot.replaceChildren(
            h('p', { class: 'hint' }, '1. Add a new Time-based (TOTP) account in your authenticator app using this setup key:'),
            h('div', { class: 'linkrow' },
              h('input', { readonly: true, value: secret, 'aria-label': '2FA setup secret key', onclick: e => e.target.select() }),
              btn('Copy key', copy(secret, 'Setup key copied')),
              btn('Copy otpauth URI', copy(uri, 'URI copied'))),
            h('form', { class: 'grid2', onsubmit: act(async e => {
              e.preventDefault();
              const r = await api('/api/admin/me/totp/enable', 'POST', { code: code.value });
              csrf = r.csrf;
              toast('2FA enabled'); await start();
            }) },
              h('label', { class: 'lbl' }, '2. Enter the 6-digit code to verify', code),
              h('div', { class: 'actions lbl wide' }, h('button', { class: 'btn btn-crimson', type: 'submit' }, 'Verify & enable 2FA'), btn('Cancel', drawTotp))));
          code.focus();
        }), 'btn-crimson'));
    };
    drawTotp();

    return h('div', {},
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'My account')),
        h('p', {}, h('b', {}, state.me.name), ` · @${state.me.username} · `, h('span', { class: 'chip on' }, roleOf(state.me.perms))),
        h('p', { class: 'hint' }, 'You can: ' + state.me.perms.map(p => PERM_LABELS[p]).join(', ') + '.')),
      h('section', { class: 'card' },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Two-factor authentication')),
        totpSlot),
      h('form', { class: 'card', onsubmit: act(async e => {
        e.preventDefault();
        if (pw.value !== pw2.value) throw new Error('New passwords do not match');
        const r = await api('/api/admin/me/password', 'POST', { current: cur.value, password: pw.value });
        csrf = r.csrf; // every other session was ended; this one got a fresh id
        toast('Password changed'); await start();
      }) },
        h('div', { class: 'bar' }, h('h2', { class: 'display' }, 'Change password')),
        h('div', { class: 'grid2' },
          h('label', { class: 'lbl wide' }, 'Current password', cur),
          h('label', { class: 'lbl' }, 'New password (min 10)', pw),
          h('label', { class: 'lbl' }, 'Repeat new password', pw2)),
        h('div', { class: 'actions', style: 'margin-top:14px' }, h('button', { class: 'btn btn-crimson', type: 'submit' }, 'Change password'))));
  },
};


// Mirror of the server rule (events.js) used only for the hint under the date fields: club local time vs the browser clock
// is approximated with the browser's offset; the server's answer is what visitors actually see.
function autoStatus(ev) {
  const start = new Date(ev.start).getTime();
  const end = ev.end ? new Date(ev.end).getTime() : start + 2 * 36e5;
  const now = Date.now();
  return now < start ? 'upcoming' : now <= end ? 'ongoing' : 'earlier';
}
async function uploadImage(file, maxPx) {
  const dataUrl = await shrink(file, maxPx);
  if (dataUrl.length > 4e6) throw new Error(`"${file.name}" is too big (limit ≈ 3 MB). Pick a smaller image.`);
  return (await api('/api/admin/upload', 'POST', { dataUrl })).src;
}

function readAsDataUrl(file) {
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
}
// Resize big phone photos to max 1800px WebP before upload (keeps the site fast).
async function shrink(file, maxPx = 1800) {
  if (file.type === 'image/gif') return readAsDataUrl(file);
  const img = await createImageBitmap(file);
  const k = Math.min(1, maxPx / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', .85);
}

start();
