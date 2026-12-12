// Vishakha Ruhela — homepage.
// All content comes from portfolio/content.json. Edit that file to add projects, WXY work, recognition and the bio.
// Sections are big-type accordion rows. "panels" sections open into full-screen project panels that snap into view.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isExternal = url => /^(https?:)?\/\//i.test(url || '') || /^mailto:/i.test(url || '');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rowsEl = document.getElementById('rows');
let data = null;

fetch('portfolio/content.json', { cache: 'no-cache' })
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => { data = d; build(); })
  .catch(e => { rowsEl.innerHTML = `<p class="loading">Couldn’t load portfolio/content.json (${esc(e.message)}).</p>`; });

/* ------------------------------------------------------------------ building */

function linkHTML(l, cls = '') {
  if (!l || !l.label) return '';
  const ext = isExternal(l.url);
  const label = esc(l.label) + (ext && !/[↗→]$/.test(l.label) ? ' ↗' : '');
  if (!l.url) return `<span class="lnk lnk--empty ${cls}">${label}</span>`;
  return `<a class="lnk ${cls}" href="${esc(l.url)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`;
}

function visualHTML(v = {}) {
  const credit = v.credit ? `<figcaption>${esc(v.credit)}</figcaption>` : '';
  if (v.type === 'video' && v.src) {
    return `<figure class="vis"><video src="${esc(v.src)}" ${v.poster ? `poster="${esc(v.poster)}"` : ''} muted loop playsinline preload="metadata" ${reduceMotion ? 'controls' : ''} aria-label="${esc(v.alt)}"></video>${credit}</figure>`;
  }
  if (v.src) return `<figure class="vis"><img src="${esc(v.src)}" alt="${esc(v.alt)}" loading="lazy">${credit}</figure>`;
  return `<figure class="vis"><div class="vis__empty">${v.type === 'video' ? 'Video' : 'Image'} goes here</div>${credit}</figure>`;
}

function panelHTML(it, i, n) {
  const main = (it.links || []).find(l => l.url && !isExternal(l.url));
  return `<article class="panel" data-i="${i}">
    <div class="panel__text">
      ${it.kicker ? `<p class="kicker">${esc(it.kicker)}</p>` : ''}
      <h3 class="panel__title">${main ? `<a href="${esc(main.url)}">${esc(it.title)}</a>` : esc(it.title)}</h3>
      ${(it.details || []).length ? `<ul class="details">${it.details.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
      ${it.role ? `<p class="role"><span>Role</span>${esc(it.role)}</p>` : ''}
      ${it.description ? `<p class="desc">${esc(it.description)}</p>` : ''}
      ${(it.links || []).length ? `<div class="links">${it.links.map(l => linkHTML(l)).join('')}</div>` : ''}
      <p class="panel__count">${String(i + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}</p>
    </div>
    ${visualHTML(it.visual)}
  </article>`;
}

function bodyHTML(sec, num) {
  if (sec.type === 'panels') {
    const items = sec.items || [];
    return `<div class="bar" role="presentation">
        <span class="bar__n">${num}</span><span class="bar__t">${esc(sec.title)}</span>
        <span class="bar__count" data-count>01 / ${String(items.length).padStart(2, '0')}</span>
        <button class="bar__close" data-close aria-label="Close ${esc(sec.title)}">Close ×</button>
      </div>
      ${sec.note ? `<p class="note">${esc(sec.note)}</p>` : ''}
      <div class="panels">${items.map((it, i) => panelHTML(it, i, items.length)).join('') || '<p class="loading">Nothing here yet.</p>'}</div>`;
  }
  if (sec.type === 'list') {
    const areas = sec.areas || [...new Set((sec.items || []).map(x => x.area).filter(Boolean))];
    return `<div class="chips" role="group" aria-label="Filter by area">
        <button class="chip is-on" data-area="">All <span>${(sec.items || []).length}</span></button>
        ${areas.map(a => `<button class="chip" data-area="${esc(a)}">${esc(a)} <span>${sec.items.filter(x => x.area === a).length}</span></button>`).join('')}
      </div>
      <ul class="list">${(sec.items || []).map(x => {
        const inner = `<span class="list__t">${esc(x.title)}</span><span class="list__a">${esc(x.area)}</span><span class="list__y">${esc(x.year)}</span>`;
        return `<li data-area="${esc(x.area)}">${x.url ? `<a href="${esc(x.url)}"${isExternal(x.url) ? ' target="_blank" rel="noopener"' : ''}>${inner}</a>` : `<div>${inner}</div>`}</li>`;
      }).join('')}</ul>`;
  }
  if (sec.type === 'text') {
    return `<div class="text">
        <div class="text__body">${esc(sec.body).split(/\n{2,}/).map(p => `<p>${p}</p>`).join('')}</div>
        ${(sec.links || []).length ? `<div class="links links--col">${sec.links.map(l => linkHTML(l)).join('')}</div>` : ''}
      </div>`;
  }
  return '';
}

function rowLabel(sec) {
  if (sec.label) return sec.label;
  const n = (sec.items || []).length;
  if (sec.type === 'list') return `${n} · ${(sec.areas || []).length} areas`;
  if (sec.type === 'panels') return `${n} ${n === 1 ? 'entry' : 'entries'}`;
  return '';
}

function build() {
  document.getElementById('name').textContent = data.name || 'Vishakha Ruhela';
  document.getElementById('intro').textContent = data.intro || '';
  rowsEl.innerHTML = data.sections.map((sec, i) => {
    const num = String(i + 1).padStart(2, '0');
    const head = `<span class="row__n">${num}</span><span class="row__t">${esc(sec.title)}${sec.type === 'link' ? ' ↗' : ''}</span><span class="row__l">${esc(rowLabel(sec))}</span>`;
    if (sec.type === 'link') return `<section class="row row--link" id="${esc(sec.id)}"><h2><a class="row__head" href="${esc(sec.url)}">${head}</a></h2></section>`;
    return `<section class="row row--${sec.type}" id="${esc(sec.id)}">
      <h2><button class="row__head" aria-expanded="false" aria-controls="${esc(sec.id)}-body">${head}</button></h2>
      <div class="row__body" id="${esc(sec.id)}-body" hidden>${bodyHTML(sec, num)}</div>
    </section>`;
  }).join('');

  const fromHash = data.sections.find(s => '#' + s.id === location.hash && s.type !== 'link');
  const first = fromHash || data.sections.find(s => s.open);
  if (first) open(first.id, !!fromHash);
}

/* ------------------------------------------------------------------ accordion */

let observers = [];
function open(id, scroll = true) {
  rowsEl.querySelectorAll('.row.is-open').forEach(r => { if (r.id !== id) close(r.id, false); });
  const row = document.getElementById(id); if (!row) return;
  row.classList.add('is-open');
  row.querySelector('.row__head').setAttribute('aria-expanded', 'true');
  row.querySelector('.row__body').hidden = false;
  history.replaceState(null, '', '#' + id);
  watchPanels(row);
  if (scroll) row.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}
function close(id, scroll = true) {
  const row = document.getElementById(id); if (!row) return;
  row.classList.remove('is-open');
  row.querySelector('.row__head').setAttribute('aria-expanded', 'false');
  row.querySelector('.row__body').hidden = true;
  row.querySelectorAll('video').forEach(v => v.pause());
  observers.forEach(o => o.disconnect()); observers = [];
  if (location.hash === '#' + id) history.replaceState(null, '', location.pathname + location.search);
  if (scroll) row.scrollIntoView({ block: 'start' });
}

/** Keep the counter in the pinned bar current, and play videos only while their panel is on screen. */
function watchPanels(row) {
  const bar = row.querySelector('.bar'), head = row.querySelector('.row__head');
  if (bar && head) {   // the small pinned title appears only once the big one has scrolled away
    const ho = new IntersectionObserver(([e]) => bar.classList.toggle('is-pinned', !e.isIntersecting));
    ho.observe(head); observers.push(ho);
  }
  const panels = [...row.querySelectorAll('.panel')]; if (!panels.length) return;
  const count = row.querySelector('[data-count]'), n = String(panels.length).padStart(2, '0');
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      const v = e.target.querySelector('video');
      if (e.isIntersecting && e.intersectionRatio >= 0.55) {
        e.target.classList.add('is-in');
        count.textContent = `${String(+e.target.dataset.i + 1).padStart(2, '0')} / ${n}`;
        if (v && !reduceMotion) v.play().catch(() => {});
      } else if (v) v.pause();
    }
  }, { threshold: [0, 0.55] });
  panels.forEach(p => io.observe(p));
  observers.push(io);
}

/* ------------------------------------------------------------------ events */

rowsEl.addEventListener('click', e => {
  const head = e.target.closest('button.row__head');
  if (head) { const row = head.closest('.row'); row.classList.contains('is-open') ? close(row.id) : open(row.id); return; }
  const x = e.target.closest('[data-close]');
  if (x) { close(x.closest('.row').id); return; }
  const chip = e.target.closest('[data-area]');
  if (chip && chip.classList.contains('chip')) {
    const sec = chip.closest('.row');
    sec.querySelectorAll('.chip').forEach(c => c.classList.toggle('is-on', c === chip));
    sec.querySelectorAll('.list li').forEach(li => { li.hidden = !!chip.dataset.area && li.dataset.area !== chip.dataset.area; });
  }
});

// ↑ ↓ step through panels one at a time; Esc closes the open section
document.addEventListener('keydown', e => {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  const row = rowsEl.querySelector('.row.is-open'); if (!row) return;
  if (e.key === 'Escape') { close(row.id); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const panels = [...row.querySelectorAll('.panel')]; if (!panels.length) return;
  const bar = row.querySelector('.bar')?.offsetHeight || 0;
  const idx = panels.findIndex(p => p.getBoundingClientRect().top >= bar - 4);
  const target = e.key === 'ArrowDown' ? panels[idx === -1 ? panels.length : idx + (panels[idx].getBoundingClientRect().top <= bar + 4 ? 1 : 0)] : panels[Math.max(0, (idx === -1 ? panels.length : idx) - 1)];
  if (!target) return;
  e.preventDefault();
  target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
});
