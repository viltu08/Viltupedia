// Viltupedia — a small board that stores everything in its own GitHub repo.
// Visitors read data/index.json + media/ from GitHub Pages.
// The owner adds a GitHub token in Settings; edits are then committed through the GitHub API.

const SETTINGS_KEY = 'scrapbook:settings';
const DATA_PATH = 'data/index.json';
const MEDIA_DIR = 'media';
const MAX_IMAGE_SIDE = 2400;

/* ------------------------------------------------------------------ state */

let settings = loadSettings();
const state = {
  data: emptyData(),
  loaded: false,
  pending: new Set(),         // block ids still uploading
  error: null,
};
const localUrls = new Map();  // media path -> blob: URL for images uploaded this session

function emptyData() { return { title: 'Viltupedia', channels: [], blocks: [] }; }
function normalize(d) {
  d = d && typeof d === 'object' ? d : {};
  return {
    title: d.title || 'Viltupedia',
    channels: Array.isArray(d.channels) ? d.channels : [],
    blocks: Array.isArray(d.blocks) ? d.blocks.map(b => ({ channels: [], ...b })) : [],
  };
}
function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; }
}
function saveSettings(s) {
  settings = s;
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch {}
}
const isOwner = () => !!(settings.token && settings.owner && settings.repo);

/* ------------------------------------------------------------------ utils */

const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clone = o => JSON.parse(JSON.stringify(o));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const isUrl = s => /^https?:\/\/\S+$/i.test(s);
const looksLikeImageUrl = s => /\.(png|jpe?g|gif|webp|avif|svg)(\?.*)?$/i.test(s);
const domainOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const slugify = s => (s || 'untitled').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'untitled';
const fmtDate = iso => { try { return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return ''; } };
const timeAgo = iso => {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now';
  const units = [[60, 'minute'], [24, 'hour'], [30, 'day'], [12, 'month'], [Infinity, 'year']];
  let v = s / 60;
  for (const [n, name] of units) { if (v < n) { v = Math.floor(v); return `${v} ${name}${v === 1 ? '' : 's'} ago`; } v /= n; }
  return '';
};

function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const utf8ToB64 = s => bytesToB64(new TextEncoder().encode(s));
const b64ToUtf8 = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false; t.classList.toggle('is-error', isError);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 6000 : 2600);
}

/* ------------------------------------------------------------------ GitHub API */

const apiBase = () => settings.apiBase || 'https://api.github.com';
const branch = () => settings.branch || 'main';
const encPath = p => p.split('/').map(encodeURIComponent).join('/');

async function api(path, opts = {}) {
  return fetch(`${apiBase()}/repos/${settings.owner}/${settings.repo}${path}`, {
    cache: 'no-store',
    ...opts,
    headers: {
      Authorization: `Bearer ${settings.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.headers || {}),
    },
  });
}
async function ghError(r) {
  let msg = `${r.status}`;
  try { const j = await r.json(); msg = `${r.status} ${j.message || ''}`.trim(); } catch {}
  const e = new Error(`GitHub: ${msg}`); e.status = r.status; return e;
}
async function ghGet(path) {
  const r = await api(`/contents/${encPath(path)}?ref=${encodeURIComponent(branch())}`);
  if (r.status === 404) return null;
  if (!r.ok) throw await ghError(r);
  return r.json();
}
async function ghPut(path, base64, message, sha) {
  const body = { message, content: base64, branch: branch() };
  if (sha) body.sha = sha;
  const r = await api(`/contents/${encPath(path)}`, { method: 'PUT', body: JSON.stringify(body) });
  if (!r.ok) throw await ghError(r);
  return r.json();
}
async function ghDelete(path, message) {
  const f = await ghGet(path);
  if (!f) return;
  const r = await api(`/contents/${encPath(path)}`, {
    method: 'DELETE', body: JSON.stringify({ message, sha: f.sha, branch: branch() }),
  });
  if (!r.ok && r.status !== 404) throw await ghError(r);
}
async function fetchRemoteData() {
  const f = await ghGet(DATA_PATH);
  if (!f) return { data: emptyData(), sha: null };
  let text;
  if (f.content && f.encoding === 'base64') text = b64ToUtf8(f.content);
  else { // files over 1MB come back without inline content
    const r = await api(`/contents/${encPath(DATA_PATH)}?ref=${encodeURIComponent(branch())}`, { headers: { Accept: 'application/vnd.github.raw+json' } });
    if (!r.ok) throw await ghError(r);
    text = await r.text();
  }
  return { data: normalize(JSON.parse(text)), sha: f.sha };
}

/* ------------------------------------------------------------------ write queue
   Every change goes through one queue so commits never race each other on the branch.
   Consecutive data edits are folded into one commit. Each data edit is a function that is
   re-applied to the freshest copy of index.json, so edits from another device are kept. */

const queue = [];
let working = false;

function enqueue(job) {
  return new Promise((resolve, reject) => { queue.push({ ...job, resolve, reject }); pump(); });
}
async function pump() {
  if (working) return;
  working = true; updateSync();
  while (queue.length) {
    if (queue[0].kind === 'data') {
      const batch = [];
      while (queue.length && queue[0].kind === 'data') batch.push(queue.shift());
      try {
        const remote = await commitData(batch.map(j => j.fn), batch.map(j => j.msg).join('; '));
        batch.forEach(j => j.resolve());
        // Nothing else waiting: adopt the remote copy (picks up edits made elsewhere).
        if (!queue.length && !state.pending.size) { state.data = remote; render(); }
      } catch (e) { batch.forEach(j => j.reject(e)); reportError(e); }
    } else {
      const job = queue.shift();
      try { job.resolve(await job.run()); } catch (e) { job.reject(e); reportError(e); }
    }
    updateSync();
  }
  working = false; updateSync();
}
async function commitData(fns, msg) {
  for (let attempt = 0; ; attempt++) {
    const { data, sha } = await fetchRemoteData();
    fns.forEach(fn => fn(data));
    try {
      await ghPut(DATA_PATH, utf8ToB64(JSON.stringify(data, null, 2) + '\n'), msg || 'Update', sha);
      return data;
    } catch (e) {
      if ((e.status === 409 || e.status === 422) && attempt < 3) { await sleep(500 * (attempt + 1)); continue; }
      throw e;
    }
  }
}
function reportError(e) {
  console.error(e);
  state.error = e.message;
  const hint = e.status === 401 ? ' — check your token in Settings' : e.status === 403 || e.status === 404 ? ' — token may lack Contents write access to this repo' : '';
  toast(e.message + hint, true);
  updateSync();
}
function updateSync() {
  const el = $('#sync-status');
  if (!isOwner()) { el.textContent = ''; el.className = 'sync'; return; }
  const busy = working || queue.length > 0 || state.pending.size > 0;
  el.className = 'sync' + (busy ? ' is-busy' : '') + (!busy && state.error ? ' is-error' : '');
  el.textContent = busy ? 'Saving…' : state.error ? 'Save failed' : 'Saved';
}

/** Apply a change locally right away, and commit it to GitHub in the background. */
function change(fn, msg) {
  if (!isOwner()) { toast('Connect GitHub in Settings to make changes'); return Promise.resolve(); }
  state.error = null;
  fn(state.data); render();
  return enqueue({ kind: 'data', fn, msg });
}

/* ------------------------------------------------------------------ loading */

async function load() {
  try {
    if (isOwner()) {
      state.data = (await fetchRemoteData()).data;
    } else {
      const r = await fetch(DATA_PATH, { cache: 'no-cache' });
      state.data = r.ok ? normalize(await r.json()) : emptyData();
    }
  } catch (e) {
    console.error(e);
    toast(`Couldn't load: ${e.message}`, true);
  }
  state.loaded = true;
  render();
}

/* ------------------------------------------------------------------ images */

const extFromType = t => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif' }[t] || 'png');

async function processImage(blob) {
  const type = blob.type || 'image/png';
  if (/gif|svg/.test(type)) return { blob, ext: extFromType(type) };     // keep animation / vectors as-is
  const bmp = await createImageBitmap(blob).catch(() => null);
  if (!bmp) return { blob, ext: extFromType(type) };
  const { width, height } = bmp;
  const tooBig = Math.max(width, height) > MAX_IMAGE_SIDE || blob.size > 1.5e6;
  if (!tooBig && /jpeg|png|webp/.test(type)) { bmp.close?.(); return { blob, ext: extFromType(type), width, height }; }
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  let out = await new Promise(r => canvas.toBlob(r, 'image/webp', 0.88));
  if (!out || out.type !== 'image/webp') out = await new Promise(r => canvas.toBlob(r, type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88));
  return { blob: out, ext: extFromType(out.type), width: w, height: h };
}

function imgSrc(src) {
  if (!src) return '';
  if (localUrls.has(src)) return localUrls.get(src);
  return src; // absolute URL, or a repo path served by GitHub Pages
}
// A freshly committed image can take a minute to appear on Pages — fall back to the raw file on GitHub.
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  const path = img.dataset.path;
  if (img.dataset.fellBack || !isOwner() || !path || /^https?:/.test(path)) {
    img.closest('.block__box')?.classList.add('is-broken');   // linked image that's gone
    return;
  }
  img.dataset.fellBack = '1';
  img.src = `https://raw.githubusercontent.com/${settings.owner}/${settings.repo}/${branch()}/${path}`;
}, true);

/* ------------------------------------------------------------------ adding blocks */

function currentChannelId() {
  const r = parseRoute();
  if (r.view !== 'channel') return null;
  return state.data.channels.find(c => c.slug === r.slug)?.id || null;
}
function newBlock(fields, channelId) {
  return { id: uid(), created: new Date().toISOString(), title: '', channels: channelId ? [channelId] : [], ...fields };
}
function insertBlock(block, msg) {
  return change(d => { if (!d.blocks.some(b => b.id === block.id)) d.blocks.unshift(clone(block)); }, msg);
}

async function addImageBlob(blob, { source = null, title = '' } = {}, channelId = currentChannelId()) {
  const { blob: out, ext, width, height } = await processImage(blob);
  const block = newBlock({ type: 'image', src: '', source, title, width, height }, channelId);
  block.src = `${MEDIA_DIR}/${block.id}.${ext}`;
  localUrls.set(block.src, URL.createObjectURL(out));

  // show it immediately, upload in the background
  state.pending.add(block.id);
  state.data.blocks.unshift(clone(block)); render();

  const b64 = bytesToB64(new Uint8Array(await out.arrayBuffer()));
  try {
    await enqueue({ kind: 'media', run: () => ghPut(block.src, b64, `Add ${block.src}`) });
    state.pending.delete(block.id);
    await enqueue({ kind: 'data', fn: d => { if (!d.blocks.some(b => b.id === block.id)) d.blocks.unshift(clone(block)); }, msg: `Add image ${block.id}` });
  } catch {
    state.pending.delete(block.id);
    state.data.blocks = state.data.blocks.filter(b => b.id !== block.id);
    render();
  }
  updateSync();
}

async function addImageUrl(url, opts = {}, channelId = currentChannelId()) {
  // Try to download it so we keep a copy. Many sites block this (CORS) — then we just link to it.
  try {
    const r = await fetch(url, { mode: 'cors' });
    if (r.ok) {
      const blob = await r.blob();
      if (blob.type.startsWith('image/')) return addImageBlob(blob, { source: url, ...opts }, channelId);
    }
  } catch {}
  toast('Couldn’t copy that image (the site blocks it) — saved as a link to the original. Tip: right-click → Copy Image, then paste.');
  return insertBlock(newBlock({ type: 'image', src: url, source: url, remote: true, ...opts }, channelId), 'Add image (linked)');
}
const addLink = (url, channelId = currentChannelId()) =>
  insertBlock(newBlock({ type: 'link', url, title: '' }, channelId), 'Add link');
const addText = (text, channelId = currentChannelId()) =>
  insertBlock(newBlock({ type: 'text', text }, channelId), 'Add text');

/** Read everything out of a clipboard / drag payload synchronously (it's gone after the event). */
function snapshotTransfer(dt) {
  const files = [];
  for (const f of dt.files || []) if (f.type.startsWith('image/')) files.push(f);
  if (!files.length && dt.items) {
    for (const it of dt.items) if (it.kind === 'file' && it.type.startsWith('image/')) { const f = it.getAsFile(); if (f) files.push(f); }
  }
  return {
    files,
    html: dt.getData('text/html') || '',
    uris: dt.getData('text/uri-list') || '',
    text: dt.getData('text/plain') || '',
  };
}

async function ingest(snap, channelId = currentChannelId()) {
  if (!isOwner()) { toast('Connect GitHub in Settings to add things'); openSettings(); return; }

  let imgUrl = null, pageUrl = null;
  if (snap.html) {
    const doc = new DOMParser().parseFromString(snap.html, 'text/html');
    const img = doc.querySelector('img[src]');
    if (img) imgUrl = img.getAttribute('src');
    const a = doc.querySelector('a[href^="http"]');
    if (a) pageUrl = a.getAttribute('href');
  }
  const httpImg = imgUrl && /^https?:/i.test(imgUrl) ? imgUrl : null;

  if (snap.files.length) {
    for (const f of snap.files) await addImageBlob(f, { source: httpImg || pageUrl }, channelId);
    return;
  }
  if (imgUrl) {
    if (imgUrl.startsWith('data:image/')) return addImageBlob(await (await fetch(imgUrl)).blob(), {}, channelId);
    if (httpImg) return addImageUrl(httpImg, {}, channelId);
  }
  const lines = snap.uris.split(/\r?\n/).filter(l => l && !l.startsWith('#'));
  const candidate = (lines[0] || snap.text || '').trim();
  if (isUrl(candidate)) return looksLikeImageUrl(candidate) ? addImageUrl(candidate, {}, channelId) : addLink(candidate, channelId);
  if (snap.text.trim()) return addText(snap.text.trim(), channelId);
  toast('Nothing to add there');
}

function isEditable(el) {
  return el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}
document.addEventListener('paste', e => {
  if (isEditable(e.target) || $('.modal')) return;     // let inputs and dialogs handle their own paste
  if (!e.clipboardData) return;
  e.preventDefault();
  ingest(snapshotTransfer(e.clipboardData));
});

let dragDepth = 0;
const isExternalDrag = e => [...(e.dataTransfer?.types || [])].some(t => t === 'Files' || t === 'text/uri-list' || t === 'text/html');
window.addEventListener('dragenter', e => {
  if (!isExternalDrag(e) || internalDrag) return;
  dragDepth++; $('#drop-overlay').hidden = false;
});
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#drop-overlay').hidden = true; });
window.addEventListener('dragover', e => { if (isExternalDrag(e) && !internalDrag) e.preventDefault(); });
window.addEventListener('drop', e => {
  dragDepth = 0; $('#drop-overlay').hidden = true;
  if (internalDrag || !e.dataTransfer) return;
  e.preventDefault();
  const snap = snapshotTransfer(e.dataTransfer);
  const zone = e.target.closest?.('[data-drop-channel]');
  ingest(snap, zone ? zone.dataset.dropChannel || null : currentChannelId());
});
// don't treat dragging one of our own images as an "add"
let internalDrag = false;
document.addEventListener('dragstart', () => { internalDrag = true; });
document.addEventListener('dragend', () => { internalDrag = false; });

/* ------------------------------------------------------------------ routing */

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  let block = null;
  const bi = parts.indexOf('b');
  if (bi !== -1) { block = parts[bi + 1] || null; parts.splice(bi); }
  if (parts[0] === 'all') return { view: 'all', block, base: '#/all' };
  if (parts[0] === 'c' && parts[1]) return { view: 'channel', slug: parts[1], block, base: `#/c/${encodeURIComponent(parts[1])}` };
  return { view: 'channels', block, base: '#/' };
}
window.addEventListener('hashchange', render);

/* ------------------------------------------------------------------ rendering */

const app = $('#app');

function blocksFor(route) {
  const { blocks, channels } = state.data;
  if (route.view === 'channel') {
    const ch = channels.find(c => c.slug === route.slug);
    return ch ? blocks.filter(b => b.channels.includes(ch.id)) : [];
  }
  return blocks;
}

function blockHTML(b, base) {
  const href = `${base === '#/' ? '#/all' : base}/b/${encodeURIComponent(b.id)}`;
  const pending = state.pending.has(b.id) ? ' is-pending' : '';
  const label = esc(b.title || (b.type === 'link' ? domainOf(b.url) : b.type === 'text' ? '' : ''));
  let inner = '';
  if (b.type === 'image') {
    inner = `<img loading="lazy" draggable="false" src="${esc(imgSrc(b.src))}" data-path="${esc(b.src)}" alt="${esc(b.title)}">${b.remote ? '<span class="badge">linked</span>' : ''}`;
  } else if (b.type === 'text') {
    inner = esc(b.text.slice(0, 600));
  } else if (b.type === 'link') {
    inner = `<div class="link-card__title">${esc(b.title || b.url.replace(/^https?:\/\/(www\.)?/, ''))}</div><div class="link-card__domain">↗ ${esc(domainOf(b.url))}</div>`;
  }
  return `<a class="block block--${b.type}${pending}" href="${href}" data-id="${esc(b.id)}">
    <div class="block__box">${inner}</div>
    <div class="block__meta">${label || '&nbsp;'}</div>
  </a>`;
}

function render() {
  document.title = state.data.title;
  $('#site-title').textContent = state.data.title;
  $('#add-btn').hidden = !isOwner();
  updateSync();

  const route = parseRoute();
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('active',
    (a.dataset.nav === 'all' && route.view === 'all') || (a.dataset.nav === 'channels' && route.view !== 'all')));

  if (!state.loaded) { app.innerHTML = '<p class="hint">Loading…</p>'; return; }

  const owner = isOwner();
  const addHint = owner ? '<div class="hint">Paste (⌘V / Ctrl+V) or drop images, links or text anywhere on this page.</div>' : '';

  if (route.view === 'channels') {
    const { channels, blocks } = state.data;
    const cards = channels.slice().sort((a, b) => lastTouched(b) - lastTouched(a)).map(c => {
      const own = blocks.filter(b => b.channels.includes(c.id));
      const thumbs = own.filter(b => b.type === 'image' && !b.remote).slice(0, 6)
        .map(b => `<div style="background-image:url('${esc(imgSrc(b.src)).replace(/'/g, '%27')}')"></div>`).join('');
      return `<a class="channel-card" href="#/c/${encodeURIComponent(c.slug)}" data-drop-channel="${esc(c.id)}">
        <div class="channel-card__title">${esc(c.title)}</div>
        <div class="channel-card__thumbs">${thumbs}</div>
        <div class="channel-card__meta">${own.length} ${own.length === 1 ? 'galaxy' : 'galaxies'} · ${timeAgo(lastTouched(c) ? new Date(lastTouched(c)).toISOString() : c.created)}</div>
      </a>`;
    }).join('');
    app.innerHTML = `
      <div class="page-head">
        <h1>${esc(state.data.title)}</h1>
        <p>${channels.length} multiverse${channels.length === 1 ? '' : 's'} · ${state.data.blocks.length} galaxies</p>
        ${owner ? '<div class="hint">Paste or drop anything here to add it unsorted, or drop it onto a multiverse.</div>' : ''}
      </div>
      <div class="grid">
        ${owner ? '<button class="channel-card channel-card--new" data-action="new-channel">+ New multiverse</button>' : ''}
        ${cards}
      </div>
      ${!channels.length && !owner ? '<div class="empty">Nothing here yet.</div>' : ''}`;
  } else {
    let head;
    if (route.view === 'channel') {
      const ch = state.data.channels.find(c => c.slug === route.slug);
      if (!ch) { app.innerHTML = '<div class="empty">Multiverse not found. <a href="#/">Back to multiverses</a></div>'; return; }
      const n = blocksFor(route).length;
      head = `<div class="page-head">
        <h1>${esc(ch.title)}</h1>
        ${ch.description ? `<p>${esc(ch.description)}</p>` : ''}
        <div class="meta"><span>${n} ${n === 1 ? 'galaxy' : 'galaxies'}</span><span>Started ${fmtDate(ch.created)}</span>
          ${owner ? `<button class="btn--link" data-action="edit-channel" data-id="${esc(ch.id)}">Edit multiverse</button>` : ''}</div>
        ${addHint}
      </div>`;
    } else {
      head = `<div class="page-head"><h1>All galaxies</h1><p>${state.data.blocks.length} galaxies</p>${addHint}</div>`;
    }
    const list = blocksFor(route);
    app.innerHTML = head + (list.length
      ? `<div class="grid">${list.map(b => blockHTML(b, route.base)).join('')}</div>`
      : `<div class="empty">${owner ? 'Empty. Paste or drop something to start.' : 'Nothing here yet.'}</div>`);
  }

  renderBlockModal(route);
}

function lastTouched(c) {
  const t = state.data.blocks.filter(b => b.channels.includes(c.id)).map(b => +new Date(b.created));
  return Math.max(+new Date(c.created || 0), ...t);
}

/* ------------------------------------------------------------------ block detail */

const modalRoot = $('#modal-root');
let openBlockId = null;

function renderBlockModal(route) {
  if (!route.block) {
    if (openBlockId) { modalRoot.innerHTML = ''; openBlockId = null; }
    return;
  }
  const list = blocksFor(route);
  const all = route.view === 'channels' ? state.data.blocks : list;
  const b = state.data.blocks.find(x => x.id === route.block);
  if (!b) { modalRoot.innerHTML = ''; openBlockId = null; return; }
  // keep the modal if the user is mid-edit in it
  if (openBlockId === b.id && modalRoot.contains(document.activeElement) && isEditable(document.activeElement)) return;
  openBlockId = b.id;

  const i = all.findIndex(x => x.id === b.id);
  const base = route.base === '#/' ? '#/all' : route.base;
  const prev = i > 0 ? all[i - 1] : null, next = i >= 0 && i < all.length - 1 ? all[i + 1] : null;
  const owner = isOwner();

  let stage = '';
  if (b.type === 'image') stage = `<img src="${esc(imgSrc(b.src))}" data-path="${esc(b.src)}" alt="${esc(b.title)}">`;
  else if (b.type === 'text') stage = owner
    ? `<div class="detail__text" style="width:100%"><label class="field"><textarea data-edit="text" style="min-height:50vh;font:inherit">${esc(b.text)}</textarea></label></div>`
    : `<div class="detail__text">${esc(b.text)}</div>`;
  else if (b.type === 'link') stage = `<div class="detail__link"><a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.title || b.url)}</a><p class="kv">${esc(domainOf(b.url))}</p></div>`;

  const conns = state.data.channels.map(c => owner
    ? `<label><input type="checkbox" data-conn="${esc(c.id)}" ${b.channels.includes(c.id) ? 'checked' : ''}> ${esc(c.title)}</label>`
    : b.channels.includes(c.id) ? `<a href="#/c/${encodeURIComponent(c.slug)}">${esc(c.title)}</a>` : '').join('');

  modalRoot.innerHTML = `
  <div class="modal" data-close-to="${esc(base)}">
    <div class="detail">
      <div class="detail__stage">
        <button class="close-x" data-action="close">← Back</button>
        ${prev ? `<a class="nav-arrow nav-arrow--prev" href="${base}/b/${encodeURIComponent(prev.id)}" aria-label="Previous">‹</a>` : ''}
        ${stage}
        ${next ? `<a class="nav-arrow nav-arrow--next" href="${base}/b/${encodeURIComponent(next.id)}" aria-label="Next">›</a>` : ''}
      </div>
      <aside class="detail__side">
        ${owner
          ? `<label class="field"><span>Title</span><input data-edit="title" value="${esc(b.title)}" placeholder="Untitled"></label>
             <label class="field"><span>Description</span><textarea data-edit="description" placeholder="Notes…">${esc(b.description || '')}</textarea></label>`
          : `<h2>${esc(b.title || 'Untitled')}</h2>${b.description ? `<div style="white-space:pre-wrap">${esc(b.description)}</div>` : ''}`}
        <div class="kv"><strong>Added</strong>${fmtDate(b.created)}</div>
        ${b.source ? `<div class="kv"><strong>Source</strong><a href="${esc(b.source)}" target="_blank" rel="noopener">${esc(domainOf(b.source))}</a></div>` : ''}
        ${b.type === 'link' ? `<div class="kv"><strong>URL</strong><a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.url)}</a></div>` : ''}
        ${b.type === 'image' && !b.remote ? `<div class="kv"><strong>File</strong><a href="${esc(imgSrc(b.src))}" target="_blank" rel="noopener">${esc(b.src.split('/').pop())}</a>${b.width ? ` · ${b.width}×${b.height}` : ''}</div>` : ''}
        ${b.remote ? `<div class="kv"><strong>Note</strong>Linked from the original site, not copied — it may disappear if they remove it.</div>` : ''}
        <div class="kv"><strong>Multiverses</strong><div class="conn-list">${conns || (owner ? '<span>No multiverses yet</span>' : '<span>—</span>')}</div></div>
        ${owner ? `<div style="margin-top:auto"><button class="btn btn--danger" data-action="delete-block">Delete galaxy</button></div>` : ''}
      </aside>
    </div>
  </div>`;
}

function closeModal() {
  const m = $('.modal[data-close-to]');
  if (m) location.hash = m.dataset.closeTo;
}

modalRoot.addEventListener('change', e => {
  const id = openBlockId; if (!id) return;
  const el = e.target;
  if (el.dataset.conn) {
    const cid = el.dataset.conn, on = el.checked;
    change(d => {
      const b = d.blocks.find(x => x.id === id); if (!b) return;
      b.channels = (b.channels || []).filter(c => c !== cid);
      if (on) b.channels.push(cid);
    }, on ? 'Connect block' : 'Disconnect block');
  } else if (el.dataset.edit) {
    const field = el.dataset.edit, value = el.value;
    change(d => { const b = d.blocks.find(x => x.id === id); if (b) b[field] = value; }, `Edit block ${field}`);
  }
});

/* ------------------------------------------------------------------ dialogs */

function dialog(html, onSubmit) {
  const wrap = document.createElement('div');
  wrap.className = 'modal modal--small';
  wrap.innerHTML = `<form class="dialog">${html}</form>`;
  modalRoot.appendChild(wrap);
  const form = wrap.querySelector('form');
  const close = () => wrap.remove();
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
  form.addEventListener('click', e => { if (e.target.closest('[data-dismiss]')) { e.preventDefault(); close(); } });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const res = await onSubmit(new FormData(form), form, e.submitter);
    if (res !== false) close();
  });
  setTimeout(() => form.querySelector('input,textarea,[tabindex]')?.focus(), 0);
  return { wrap, form, close };
}

function channelDialog(ch) {
  dialog(`
    <h2>${ch ? 'Edit multiverse' : 'New multiverse'}</h2>
    <label class="field"><span>Title</span><input name="title" required value="${esc(ch?.title || '')}"></label>
    <label class="field"><span>Description</span><textarea name="description">${esc(ch?.description || '')}</textarea></label>
    <div class="actions">
      ${ch ? '<button class="btn btn--danger" value="delete">Delete multiverse</button><span class="spacer"></span>' : ''}
      <button class="btn" data-dismiss>Cancel</button>
      <button class="btn btn--dark" value="save">${ch ? 'Save' : 'Create'}</button>
    </div>`, (fd, form, submitter) => {
    if (submitter?.value === 'delete') {
      if (!confirm(`Delete “${ch.title}”? Its galaxies stay in All galaxies.`)) return false;
      change(d => {
        d.channels = d.channels.filter(c => c.id !== ch.id);
        d.blocks.forEach(b => { b.channels = (b.channels || []).filter(c => c !== ch.id); });
      }, `Delete channel ${ch.title}`);
      location.hash = '#/';
      return;
    }
    const title = fd.get('title').trim(), description = fd.get('description').trim();
    if (ch) {
      change(d => { const c = d.channels.find(x => x.id === ch.id); if (c) Object.assign(c, { title, description }); }, `Edit channel ${title}`);
    } else {
      const taken = new Set(state.data.channels.map(c => c.slug));
      let slug = slugify(title), n = 2;
      while (taken.has(slug)) slug = `${slugify(title)}-${n++}`;
      const c = { id: uid(), slug, title, description, created: new Date().toISOString() };
      change(d => { if (!d.channels.some(x => x.id === c.id)) d.channels.push(clone(c)); }, `New channel ${title}`);
      location.hash = `#/c/${encodeURIComponent(slug)}`;
    }
  });
}

function addDialog() {
  const chId = currentChannelId();
  const opts = `<option value="">Unsorted</option>` + state.data.channels.map(c => `<option value="${esc(c.id)}" ${c.id === chId ? 'selected' : ''}>${esc(c.title)}</option>`).join('');
  const { form, close } = dialog(`
    <h2>Add galaxies</h2>
    <div class="paste-zone" contenteditable="true" data-paste-zone>Click here and paste an image, link or text</div>
    <label class="field"><span>…or choose image files</span><input type="file" name="files" accept="image/*" multiple></label>
    <label class="field"><span>…or type a URL or some text</span><textarea name="text" placeholder="https://… or a note"></textarea></label>
    <label class="field"><span>Add to</span><select name="channel">${opts}</select></label>
    <div class="actions"><button class="btn" data-dismiss>Cancel</button><button class="btn btn--dark">Add</button></div>`,
    async fd => {
      const channel = fd.get('channel') || null;
      const files = fd.getAll('files').filter(f => f && f.size);
      for (const f of files) await addImageBlob(f, {}, channel);
      const text = (fd.get('text') || '').trim();
      if (text) await ingest({ files: [], html: '', uris: '', text }, channel);
      if (!files.length && !text) { toast('Nothing to add'); return false; }
    });
  const zone = form.querySelector('[data-paste-zone]');
  zone.addEventListener('paste', e => {
    e.preventDefault();
    const snap = snapshotTransfer(e.clipboardData);
    const channel = form.channel.value || null;
    close();
    ingest(snap, channel);
  });
  zone.addEventListener('keydown', e => { if (!(e.metaKey || e.ctrlKey)) e.preventDefault(); });
  zone.addEventListener('focus', () => { zone.textContent = 'Now paste (⌘V / Ctrl+V)'; });
}

function guessRepoFromLocation() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/i);
  if (!m) return {};
  const repo = location.pathname.split('/').filter(Boolean)[0] || `${m[1]}.github.io`;
  return { owner: m[1], repo };
}

function openSettings() {
  if ($('.modal--small')) return;
  const g = guessRepoFromLocation();
  const s = { branch: 'main', ...g, ...settings };
  dialog(`
    <h2>Settings</h2>
    <label class="field"><span>Site title</span><input name="title" value="${esc(state.data.title)}" ${isOwner() ? '' : 'disabled'}></label>
    <div class="note">
      To add things, connect this site to its GitHub repo. Your token is stored only in this browser.
      <ol>
        <li>GitHub → Settings → Developer settings → <b>Fine-grained tokens</b> → Generate new token</li>
        <li>Repository access: <b>Only select repositories</b> → this site's repo</li>
        <li>Permissions → Repository → <b>Contents: Read and write</b></li>
        <li>Copy the token and paste it below</li>
      </ol>
    </div>
    <div class="row2">
      <label class="field"><span>GitHub user / org</span><input name="owner" required value="${esc(s.owner || '')}"></label>
      <label class="field"><span>Repository</span><input name="repo" required value="${esc(s.repo || '')}"></label>
    </div>
    <div class="row2">
      <label class="field"><span>Branch</span><input name="branch" value="${esc(s.branch || 'main')}"></label>
      <label class="field"><span>Token</span><input name="token" type="password" autocomplete="off" placeholder="${settings.token ? '•••••••• (saved)' : 'github_pat_…'}"></label>
    </div>
    <div class="actions">
      ${settings.token ? '<button class="btn" value="disconnect">Disconnect</button><span class="spacer"></span>' : ''}
      <button class="btn" data-dismiss>Close</button>
      <button class="btn btn--dark" value="save">Save</button>
    </div>`, async (fd, form, submitter) => {
    if (submitter?.value === 'disconnect') {
      const { token, ...rest } = settings; saveSettings(rest);
      toast('Disconnected'); await load(); return;
    }
    const next = {
      ...settings,
      owner: fd.get('owner').trim(), repo: fd.get('repo').trim(),
      branch: fd.get('branch').trim() || 'main',
      token: fd.get('token').trim() || settings.token,
    };
    if (!next.token) { toast('Paste a token to connect', true); return false; }
    const prev = settings; settings = next;
    try {
      const r = await api('');
      if (!r.ok) throw await ghError(r);
      const repo = await r.json();
      if (repo.permissions && !repo.permissions.push) throw new Error('That token can read but not write this repo');
    } catch (e) {
      settings = prev; toast(`Couldn't connect: ${e.message}`, true); return false;
    }
    saveSettings(next);
    toast(`Connected to ${next.owner}/${next.repo}`);
    await load();
    const title = (fd.get('title') || '').trim();
    if (title && title !== state.data.title) change(d => { d.title = title; }, 'Rename site');
  });
}

/* ------------------------------------------------------------------ global events */

document.addEventListener('click', e => {
  const a = e.target.closest('[data-action]');
  if (!a) return;
  const action = a.dataset.action;
  if (action === 'new-channel') { e.preventDefault(); channelDialog(null); }
  else if (action === 'edit-channel') { e.preventDefault(); channelDialog(state.data.channels.find(c => c.id === a.dataset.id)); }
  else if (action === 'close') { e.preventDefault(); closeModal(); }
  else if (action === 'delete-block') {
    e.preventDefault();
    const b = state.data.blocks.find(x => x.id === openBlockId);
    if (!b || !confirm('Delete this galaxy?')) return;
    closeModal();
    change(d => { d.blocks = d.blocks.filter(x => x.id !== b.id); }, `Delete block ${b.id}`)
      .then(() => {
        if (b.type === 'image' && !b.remote && b.src) enqueue({ kind: 'media', run: () => ghDelete(b.src, `Delete ${b.src}`) }).catch(() => {});
      });
  }
});
$('#settings-btn').addEventListener('click', openSettings);
$('#add-btn').addEventListener('click', addDialog);

document.addEventListener('keydown', e => {
  if (isEditable(e.target)) { if (e.key === 'Escape') e.target.blur(); return; }
  if ($('.modal--small')) { if (e.key === 'Escape') $('.modal--small').remove(); return; }
  if (!openBlockId) return;
  if (e.key === 'Escape') closeModal();
  if (e.key === 'ArrowLeft') $('.nav-arrow--prev')?.click();
  if (e.key === 'ArrowRight') $('.nav-arrow--next')?.click();
});

window.addEventListener('beforeunload', e => {
  if (working || queue.length || state.pending.size) { e.preventDefault(); e.returnValue = ''; }
});

render();
load();