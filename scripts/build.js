#!/usr/bin/env node
// Zero-dependency static site builder:  src/  ->  dist/
//   src/pages/**.html     pages with a tiny front-matter block ("title:", "description:", "nav:", "scripts:", "layout:")
//   src/layout*.html      page shells with {{title}} {{description}} {{content}} {{scripts}} {{> header}} {{> footer}}
//   src/partials/*.html   header / footer shared by every page (edit the nav once, all pages follow)
//   src/static/**         copied as-is (css, js, images)
// It also enforces the Content-Security-Policy rules at build time: no inline <script>, <style>, style="" or on*="".
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist');
const SITE = 'The Cultural Section · IIT Patna';

const SITECFG = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'site.json'), 'utf8'));
const fillSite = h => h.replace(/\{\{site\.(\w+)\}\}/g, (_, k) => esc(SITECFG[k] ?? ''));
const read = p => fs.readFileSync(p, 'utf8');
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
var esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function frontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: text.slice(m[0].length) };
}

function fillPartials(html, partials, nav) {
  return html.replace(/\{\{> (\w+)\}\}/g, (_, name) => {
    if (!(name in partials)) throw new Error(`Unknown partial {{> ${name}}}`);
    // the link for the current page gets aria-current; every other data-nav marker is removed
    return partials[name].replace(/ data-nav="([\w-]+)"/g, (__, k) => (k === nav ? ' aria-current="page"' : ''));
  });
}

function checkCsp(file, html) {
  const problems = [];
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) problems.push('inline <script>');
  if (/<style[\s>]/i.test(html)) problems.push('<style> block');
  if (/\sstyle\s*=/i.test(html)) problems.push('style="" attribute');
  if (/\son[a-z]+\s*=/i.test(html)) problems.push('inline event handler');
  if (problems.length) throw new Error(`${file}: ${problems.join(', ')} — not allowed by the Content-Security-Policy. Move it to a file in src/static.`);
}

const minifyCss = css => css
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ')
  .replace(/\s*([{};,])\s*/g, '$1')
  .replace(/;}/g, '}')
  .trim();
const BUNDLE_CSS = ['fonts.css', 'base.css', 'site.css', 'carpe.css', 'maximal.css'];
function build() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const partials = {};
  for (const f of fs.readdirSync(path.join(SRC, 'partials'))) partials[path.basename(f, '.html')] = read(path.join(SRC, 'partials', f));
  const layouts = { default: read(path.join(SRC, 'layout.html')), bare: read(path.join(SRC, 'layout-bare.html')) };

  const pages = [
    ...walk(path.join(SRC, 'pages')).map(f => ({ file: f, out: path.relative(path.join(SRC, 'pages'), f) })),
    { file: path.join(SRC, 'console', 'index.html'), out: 'console.html' }, // flat file so /console works with clean URLs
  ];

  for (const { file, out } of pages) {
    const { meta, body } = frontMatter(read(file));
    const layout = layouts[meta.layout || 'default'];
    if (!layout) throw new Error(`${file}: unknown layout "${meta.layout}"`);
    const isHome = out === 'index.html';
    const title = isHome ? 'The Cultural Section · IIT Patna — Campus Culture & Carpe Diem' : `${meta.title} · ${SITE}`;
    const scripts = (meta.scripts || '').split(',').map(s => s.trim()).filter(Boolean)
      .map(s => `<script src="/js/${s}.js" defer></script>`).join('\n');
    const styles = (meta.styles || '').split(',').map(s => s.trim()).filter(Boolean)
      .map(s => `<link rel="stylesheet" href="/css/${s}.css">`).join('\n  ');
    let html = layout
      .replace('{{content}}', () => body)
      .replace(/\{\{title\}\}/g, () => esc(title))
      .replace(/\{\{ogImage\}\}/g, () => esc(meta.image || '/logo.jpg'))
      .replace(/\{\{description\}\}/g, () => esc(meta.description || 'The Cultural Section at IIT Patna — music, dance, poetry, drama, stand-up comedy, and flagship campus festivals like Carpe Diem.'))
      .replace('{{robots}}', () => (meta.noindex ? '<meta name="robots" content="noindex, nofollow">' : ''))
      .replace('{{styles}}', () => styles)
      .replace('{{scripts}}', () => scripts)
      .replace(/\{\{bodyclass\}\}/g, () => meta.bodyclass || '');
    html = fillPartials(html, partials, meta.nav || '');
    html = fillSite(html);
    if (/\{\{[^}]*\}\}/.test(html)) throw new Error(`${file}: unresolved template tag ${/\{\{[^}]*\}\}/.exec(html)[0]}`);
    checkCsp(path.relative(ROOT, file), html);
    fs.mkdirSync(path.dirname(path.join(OUT, out)), { recursive: true });
    fs.writeFileSync(path.join(OUT, out), html);
  }

  for (const f of walk(path.join(SRC, 'static'))) {
    const to = path.join(OUT, path.relative(path.join(SRC, 'static'), f));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (f.endsWith('.css')) fs.writeFileSync(to, minifyCss(read(f)));
    else fs.copyFileSync(f, to);
  }
  const bundle = BUNDLE_CSS.map(name => read(path.join(SRC, 'static', 'css', name))).join('\n');
  fs.writeFileSync(path.join(OUT, 'css', 'bundle.css'), minifyCss(bundle));
  return pages.length;
}

if (require.main === module) {
  try { console.log(`Built ${build()} pages → dist/`); }
  catch (e) { console.error('Build failed:', e.message); process.exit(1); }
}
module.exports = { build, frontMatter, checkCsp };
