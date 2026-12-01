// Member sign-in widget shared by /join and /me.  CS.auth.mount(container, { onSignedIn })
// Renders Google's own button (Google Identity Services). Every sign-in uses a one-time server nonce, and the ID token is
// verified on the server: this file never decides who somebody is. In local development, when the server enables the
// dev-only fake login, a small email form is shown instead of Google's button.
(() => {
  'use strict';
  const { h } = CS;
  let config, gsiReady;

  CS.authConfig = () => (config ||= CS.call('GET', '/api/auth/config'));

  const loadGsi = () => (gsiReady ||= new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const s = h('script', { src: 'https://accounts.google.com/gsi/client', async: true });
    s.addEventListener('load', resolve);
    s.addEventListener('error', () => { gsiReady = null; reject(new Error('Could not load Google sign-in. Check your connection or ad blocker.')); });
    document.head.append(s);
  }));

  const finish = (d, onSignedIn) => { CS.csrf = d.csrf; CS.hint.set({ name: d.member.name, picture: d.member.picture }); return onSignedIn(d); };

  async function mountDev(box, onSignedIn, setMsg) {
    const email = h('input', { type: 'email', required: true, autocomplete: 'email', placeholder: 'you@iitp.ac.in', 'aria-label': 'Email (development sign-in)' });
    const name = h('input', { type: 'text', autocomplete: 'name', placeholder: 'Your name', 'aria-label': 'Name (development sign-in)' });
    const form = h('form', { class: 'dev-login', on: { submit: async e => {
      e.preventDefault(); setMsg('');
      try { await finish(await CS.call('POST', '/api/auth/dev', { email: email.value, name: name.value }), onSignedIn); }
      catch (err) { setMsg(err.message); }
    } } },
    h('p', { class: 'dev-note', text: 'Development sign-in (not Google). Disabled in production.' }), name, email, h('button', { class: 'btn btn-ink', type: 'submit', text: 'Continue' }));
    box.append(form);
  }

  async function mountGoogle(box, cfg, onSignedIn, setMsg) {
    await loadGsi();
    let timer;
    const render = async () => {
      const { nonce } = await CS.call('GET', '/api/auth/nonce');
      const slot = h('div', { class: 'gbtn' });
      box.replaceChildren(slot);
      google.accounts.id.initialize({
        client_id: cfg.clientId, nonce, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true, itp_support: true,
        callback: async resp => {
          setMsg('');
          try { await finish(await CS.call('POST', '/api/auth/google', { credential: resp.credential }), onSignedIn); }
          catch (e) { setMsg(e.message); render().catch(() => {}); } // a nonce is single use: get a fresh button
        },
      });
      google.accounts.id.renderButton(slot, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'left', width: Math.min(320, Math.max(220, box.clientWidth || 300)) });
      clearTimeout(timer); timer = setTimeout(() => render().catch(() => {}), 8 * 60 * 1000); // nonces live 10 minutes
    };
    await render();
  }

  CS.auth = {
    async mount(box, { onSignedIn }) {
      const msg = h('p', { class: 'auth-msg', role: 'alert' });
      const inner = h('div', { class: 'auth-inner' });
      box.replaceChildren(inner, msg);
      const setMsg = t => { msg.textContent = t; };
      try {
        const cfg = await CS.authConfig();
        if (cfg.dev) await mountDev(inner, onSignedIn, setMsg);
        else if (cfg.clientId) await mountGoogle(inner, cfg, onSignedIn, setMsg);
        else setMsg('Sign-in is not set up on this site yet. Please check back soon.');
        if (cfg.allowedHd && !cfg.dev) inner.after(h('p', { class: 'auth-hint', text: `Use your @${cfg.allowedHd} Google account.` }));
      } catch (e) { setMsg(e.message); }
    },
    async signOut() { try { await CS.call('POST', '/api/auth/logout'); } catch { /* already signed out */ } CS.csrf = ''; CS.hint.set(null); },
  };
})();
