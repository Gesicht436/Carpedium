// Gallery page: category filter chips + grid + lightbox. Filtering is client-side (the whole list is one cached request).
(async () => {
  'use strict';
  const { h, api } = CS;
  const grid = document.getElementById('gal'), filters = document.getElementById('gal-filters'), status = document.getElementById('gal-status');
  let photos = [];
  try { photos = (await api('/api/gallery')).photos; }
  catch (e) { grid.replaceChildren(h('p', { class: 'empty', text: 'Could not load photos. Please refresh.' })); return; }
  if (!photos.length) { grid.replaceChildren(h('p', { class: 'empty', text: 'Gallery media is coming soon.' })); return; }

  let current = '';
  const draw = () => {
    const list = current ? photos.filter(p => p.category === current) : photos;
    grid.replaceChildren(...list.map((p, i) => CS.photoTile(p, list, i)));
    status.textContent = `Showing ${list.length} item${list.length === 1 ? '' : 's'}${current ? ' in ' + current : ''}`;
    CS.fitMosaic(grid);
    CS.reveal(grid);
  };
  const cats = [...new Set(photos.map(p => p.category).filter(Boolean))];
  if (cats.length) {
    filters.hidden = false;
    const buttons = ['', ...cats].map(value => {
      const b = h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(value === current), on: { click: () => {
        current = value;
        buttons.forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        draw();
      } } }, value || 'All', h('span', { class: 'n', text: value ? photos.filter(p => p.category === value).length : photos.length }));
      return b;
    });
    filters.replaceChildren(...buttons);
  }
  draw();
})();
