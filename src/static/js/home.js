// Landing page: immersion switcher (WAI-ARIA tabs). Without JavaScript both panels stay visible, stacked.
(() => {
  'use strict';
  const tabs = [...document.querySelectorAll('.imm-tab')];
  if (!tabs.length) return;
  const panel = t => document.getElementById(t.getAttribute('aria-controls'));
  const select = (tab, focus = false) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      panel(t).hidden = !on;
    }
    if (focus) tab.focus();
    CS.reveal(panel(tab));
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', e => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      select(tabs[(to + tabs.length) % tabs.length], true);
    });
  });
  select(tabs[0]);
})();
