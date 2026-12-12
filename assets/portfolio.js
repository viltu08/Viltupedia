// Vishakha Ruhela — portfolio. Content lives in portfolio/projects.json:
// edit that file (on GitHub: open it → pencil icon) to add projects, features and the bio.
// Images go in portfolio/images/ and are referenced as "portfolio/images/name.jpg".

// Old Viltupedia links (vishakharuhela.com/#/c/maps) → forward them to their new home.
if (/^#\//.test(location.hash) && document.body.dataset.page === 'index') location.replace('viltupedia/' + location.hash);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = document.body.dataset.page;
const el = document.getElementById('page');
document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === page || (page === 'project' && a.dataset.nav === 'index')));

const img = (src, alt = '', cls = '') => src
  ? `<img src="${esc(src)}" alt="${esc(alt)}" class="${cls}" loading="lazy">`
  : `<div class="ph ${cls}" aria-hidden="true"></div>`;

fetch('portfolio/projects.json', { cache: 'no-cache' }).then(r => r.json()).then(data => {
  ({ index, project, about })[page]?.(data);
}).catch(e => { el.innerHTML = `<p class="wrap">Couldn’t load portfolio/projects.json (${esc(e.message)}).</p>`; });

function index(d) {
  const params = new URLSearchParams(location.search);
  let active = params.get('d') || '';
  const draw = () => {
    const list = d.projects.filter(p => !active || (p.disciplines || []).includes(active));
    el.innerHTML = `
      <section class="intro wrap"><p>${esc(d.intro)}</p></section>
      <nav class="disciplines wrap">
        <button class="${!active ? 'on' : ''}" data-d="">All</button>
        ${d.disciplines.map(x => `<button class="${active === x ? 'on' : ''}" data-d="${esc(x)}">${esc(x)}</button>`).join('')}
      </nav>
      <section class="work wrap">
        ${list.map((p, i) => `<a class="project-card" href="project.html?p=${encodeURIComponent(p.slug)}">
            ${img(p.cover, p.title, 'project-card__img')}
            <div class="project-card__meta"><span class="n">${String(i + 1).padStart(2, '0')}</span><h2>${esc(p.title)}</h2><span class="y">${esc(p.year)}</span></div>
            <p>${esc((p.disciplines || []).join(' · '))}</p>
          </a>`).join('') || '<p class="empty">Nothing in this discipline yet.</p>'}
      </section>
      ${d.features?.length ? `<section class="features wrap"><h3>Exhibits &amp; Features</h3><ul>
        ${d.features.map(f => `<li>${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">` : '<span>'}<b>${esc(f.title)}</b><span>${esc(f.where)}</span><span>${esc(f.year)}</span>${f.url ? '</a>' : '</span>'}</li>`).join('')}
      </ul></section>` : ''}
      <section class="archive-cta wrap">
        <a href="viltupedia/"><span class="mark">Viltupedia</span><em>An archive of visual references, a globally inclusive design repository, and the books, films and podcasts that shape the work.</em><b>Enter →</b></a>
      </section>`;
  };
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-d]'); if (!b) return;
    active = b.dataset.d;
    history.replaceState(null, '', active ? `?d=${encodeURIComponent(active)}` : location.pathname);
    draw();
  });
  draw();
}

function project(d) {
  const slug = new URLSearchParams(location.search).get('p');
  const i = d.projects.findIndex(p => p.slug === slug);
  const p = d.projects[i];
  if (!p) { el.innerHTML = '<p class="wrap empty">Project not found. <a href="./">Back to work</a></p>'; return; }
  document.title = `${p.title} — Vishakha Ruhela`;
  const next = d.projects[(i + 1) % d.projects.length];
  const block = b => {
    if (b.type === 'text') return `<div class="pb-text">${esc(b.text).split(/\n{2,}/).map(x => `<p>${x}</p>`).join('')}</div>`;
    if (b.type === 'image') return `<figure class="pb-image">${img(b.src, b.caption)}${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>`;
    if (b.type === 'images') return `<figure class="pb-images" style="--n:${b.src.length}">${b.src.map(s => img(s)).join('')}${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>`;
    if (b.type === 'video') return `<figure class="pb-image"><div class="video"><iframe src="${esc(b.src)}" allowfullscreen></iframe></div></figure>`;
    return '';
  };
  el.innerHTML = `
    <article class="project wrap">
      <header class="project__head">
        <h1>${esc(p.title)}</h1>
        <dl>
          <div><dt>Year</dt><dd>${esc(p.year)}</dd></div>
          ${p.client ? `<div><dt>Context</dt><dd>${esc(p.client)}</dd></div>` : ''}
          ${p.role ? `<div><dt>Role</dt><dd>${esc(p.role)}</dd></div>` : ''}
          <div><dt>Disciplines</dt><dd>${(p.disciplines || []).map(x => `<a href="./?d=${encodeURIComponent(x)}">${esc(x)}</a>`).join(', ')}</dd></div>
        </dl>
        ${p.summary ? `<p class="project__summary">${esc(p.summary)}</p>` : ''}
      </header>
      ${p.cover ? `<figure class="pb-image pb-cover">${img(p.cover, p.title)}</figure>` : ''}
      ${(p.blocks || []).map(block).join('')}
      ${next && next !== p ? `<a class="next" href="project.html?p=${encodeURIComponent(next.slug)}"><span>Next project</span>${esc(next.title)} →</a>` : ''}
    </article>`;
}

function about(d) {
  const a = d.about || {};
  document.title = 'About — Vishakha Ruhela';
  el.innerHTML = `
    <section class="about wrap">
      <h1>About</h1>
      <div class="about__body">${esc(a.bio).split(/\n{2,}/).map(x => `<p>${x}</p>`).join('')}</div>
      <dl>
        ${a.email ? `<div><dt>Email</dt><dd><a href="mailto:${esc(a.email)}">${esc(a.email)}</a></dd></div>` : ''}
        ${(a.links || []).filter(l => l.url).map(l => `<div><dt>${esc(l.label)}</dt><dd><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.url.replace(/^https?:\/\/(www\.)?/, ''))}</a></dd></div>`).join('')}
        <div><dt>Archive</dt><dd><a href="viltupedia/">Viltupedia</a></dd></div>
      </dl>
    </section>`;
}
