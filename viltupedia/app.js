// Viltupedia — the archive family inside vishakharuhela.com.
// Three sections share one engine:
//   Viltupedia   visual references (multiverses of images, links, notes)
//   Repository   the globally inclusive design repository (links with tags)
//   Curiosities  books, films, shows and podcasts (covers)


const ROOT = '../';                 // repo root, relative to this page
const SETTINGS_KEY = 'scrapbook:settings';
const MEDIA_DIR = 'media';
const MAX_IMAGE_SIDE = 2400;

// Rename a section by changing its label here.
const SECTIONS = [
  { id: 'main', prefix: '', label: 'Viltupedia', path: 'data/index.json',
    blurb: 'Visual references, collected in multiverses.' },
  { id: 'repository', prefix: 'repository', label: 'Repository', path: 'data/repository.json',
    blurb: 'A globally inclusive repository for design: archives, foundries, tools, people and writing from around the world.' },
  { id: 'curiosities', prefix: 'curiosities', label: 'Curiosities', path: 'data/curiosities.json',
    blurb: 'What I have read, watched and listened to.' },
];
const SEC = Object.fromEntries(SECTIONS.map(s => [s.id, s]));

const KINDS = { book: 'Book', film: 'Film', tv: 'TV show', podcast: 'Podcast' };
const SHELVES = [
  { id: 'books', label: 'Bibliophile’s Bookshelf', kinds: ['book'] },
  { id: 'screen', label: 'Cinematic Curiosities', kinds: ['film', 'tv'] },
  { id: 'podcasts', label: 'Podcasts and Patter', kinds: ['podcast'] },
];
const STATUSES = { done: 'Finished', progress: 'In progress', want: 'Someday' };

// Display switches. Tags are still saved on every galaxy; these only control what is shown.
const SHOW_TAG_FILTERS = false;    // tag chips above the grid in Viltupedia and Repository (Foundry, India…)
const SHOW_SHELF_FILTERS = false;  // old Curiosities chips (now replaced by its three multiverses)
const SHOW_CARD_TAGS = false;      // tag labels on galaxies (grid, list and the open galaxy)
const SHOW_TAG_EDITING = false;    // the Tags field when you open a galaxy while connected

/* ------------------------------------------------------------------ state */

let settings = loadSettings();
const store = Object.fromEntries(SECTIONS.map(s => [s.id, emptyData()]));
const LAYOUT_KEY = 'viltupedia:layout';
function loadLayout() { try { return localStorage.getItem(LAYOUT_KEY) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; } }
const state = { layout: loadLayout(), loaded: false, pending: new Set(), error: null, filter: null, filterKey: '', detailTab: 'preview' };
const localUrls = new Map();

// Curiosities has three fixed multiverses. A galaxy belongs to one by its Kind, so nothing needs sorting by hand.
const FIXED_CHANNELS = {
  curiosities: SHELVES.map(s => ({ id: `shelf-${s.id}`, slug: s.id, title: s.label, description: '', created: '2026-01-01T00:00:00Z', kinds: s.kinds })),
};
const channelsOf = sec => FIXED_CHANNELS[sec] || store[sec].channels;
const isFixed = sec => !!FIXED_CHANNELS[sec];
const inChannel = (b, c) => c.kinds ? c.kinds.includes(b.kind) : (b.channels || []).includes(c.id);

function emptyData() { return { channels: [], blocks: [] }; }
function normalize(d) {
  d = d && typeof d === 'object' ? d : {};
  return {
    ...d,
    channels: Array.isArray(d.channels) ? d.channels : [],
    blocks: Array.isArray(d.blocks) ? d.blocks.map(b => ({ channels: [], tags: [], ...b })) : [],
  };
}
function loadSettings() { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } }
function saveSettings(s) { settings = s; try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch {} }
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
const normUrl = u => String(u || '').trim().replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();
const slugify = s => (s || 'untitled').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'untitled';
const fmtDate = iso => { try { return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return ''; } };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const splitTags = s => String(s || '').split(',').map(t => t.trim()).filter(Boolean);
const timeAgo = iso => {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (!(s >= 60)) return 'just now';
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
function toast(msg, isError = false, action = null) {
  const t = $('#toast');
  t.innerHTML = esc(msg) + (action ? ` <a href="${esc(action.href)}" class="toast__action">${esc(action.label)}</a>` : '');
  t.hidden = false; t.classList.toggle('is-error', isError);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 6000 : action ? 5000 : 2600);
}

/* ------------------------------------------------------------------ previews for links */

function youtubeId(u) { const m = String(u).match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/); return m && /youtu/.test(u) ? m[1] : null; }
function vimeoId(u) { const m = String(u).match(/vimeo\.com\/(?:.*\/)?(\d{6,})/); return m ? m[1] : null; }
function thumbFor(url) {
  const yt = youtubeId(url); if (yt) return `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`;
  const vm = vimeoId(url); if (vm) return `https://vumbnail.com/${vm}.jpg`;
  return `https://s0.wp.com/mshots/v1/${encodeURIComponent(url)}?w=1000&h=750`;   // free screenshot service, nothing stored
}
function embedFor(url) {
  const yt = youtubeId(url); if (yt) return { src: `https://www.youtube-nocookie.com/embed/${yt}`, video: true };
  const vm = vimeoId(url); if (vm) return { src: `https://player.vimeo.com/video/${vm}`, video: true };
  return { src: url, video: false };
}
function autoTags(url) {
  const t = [];
  if (youtubeId(url) || vimeoId(url) || /youtube\.com\/(c\/|@|playlist|channel)/.test(url)) t.push('Video');
  if (/are\.na\//.test(url)) t.push('Are.na');
  return t;
}

/* ------------------------------------------------------------------ GitHub API */

const apiBase = () => settings.apiBase || 'https://api.github.com';
const branch = () => settings.branch || 'main';
const encPath = p => p.split('/').map(encodeURIComponent).join('/');

async function api(path, opts = {}) {
  return fetch(`${apiBase()}/repos/${settings.owner}/${settings.repo}${path}`, {
    cache: 'no-store', ...opts,
    headers: { Authorization: `Bearer ${settings.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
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
  const f = await ghGet(path); if (!f) return;
  const r = await api(`/contents/${encPath(path)}`, { method: 'DELETE', body: JSON.stringify({ message, sha: f.sha, branch: branch() }) });
  if (!r.ok && r.status !== 404) throw await ghError(r);
}
async function fetchRemoteData(path) {
  const f = await ghGet(path);
  if (!f) return { data: emptyData(), sha: null };
  let text;
  if (f.content && f.encoding === 'base64') text = b64ToUtf8(f.content);
  else {
    const r = await api(`/contents/${encPath(path)}?ref=${encodeURIComponent(branch())}`, { headers: { Accept: 'application/vnd.github.raw+json' } });
    if (!r.ok) throw await ghError(r);
    text = await r.text();
  }
  return { data: normalize(JSON.parse(text)), sha: f.sha };
}

/* ------------------------------------------------------------------ write queue */

const queue = [];
let working = false;
function enqueue(job) { return new Promise((resolve, reject) => { queue.push({ ...job, resolve, reject }); pump(); }); }
async function pump() {
  if (working) return;
  working = true; updateSync();
  while (queue.length) {
    if (queue[0].kind === 'data') {
      const sec = queue[0].sec, batch = [];
      while (queue.length && queue[0].kind === 'data' && queue[0].sec === sec) batch.push(queue.shift());
      try {
        const remote = await commitData(SEC[sec].path, batch.map(j => j.fn), batch.map(j => j.msg).join('; '));
        batch.forEach(j => j.resolve());
        if (!queue.length && !state.pending.size) { store[sec] = remote; render(); }
      } catch (e) { batch.forEach(j => j.reject(e)); reportError(e); }
    } else {
      const job = queue.shift();
      try { job.resolve(await job.run()); } catch (e) { job.reject(e); reportError(e); }
    }
    updateSync();
  }
  working = false; updateSync();
}
async function commitData(path, fns, msg) {
  for (let attempt = 0; ; attempt++) {
    const { data, sha } = await fetchRemoteData(path);
    fns.forEach(fn => fn(data));
    try { await ghPut(path, utf8ToB64(JSON.stringify(data, null, 1) + '\n'), msg || 'Update', sha); return data; }
    catch (e) {
      if ((e.status === 409 || e.status === 422) && attempt < 3) { await sleep(500 * (attempt + 1)); continue; }
      throw e;
    }
  }
}
function reportError(e) {
  console.error(e);
  state.error = e.message;
  const hint = e.status === 401 ? ' — check your token in Settings' : e.status === 403 || e.status === 404 ? ' — token may lack Contents write access to this repo' : '';
  toast(e.message + hint, true); updateSync();
}
function updateSync() {
  const el = $('#sync-status');
  if (!isOwner()) { el.textContent = ''; el.className = 'sync'; return; }
  const busy = working || queue.length > 0 || state.pending.size > 0;
  el.className = 'sync' + (busy ? ' is-busy' : '') + (!busy && state.error ? ' is-error' : '');
  el.textContent = busy ? 'Saving…' : state.error ? 'Save failed' : 'Saved';
}
/** Apply a change locally right away and commit it to GitHub in the background. */
function change(sec, fn, msg) {
  if (!isOwner()) { toast('Connect GitHub in Settings to make changes'); return Promise.resolve(); }
  state.error = null;
  fn(store[sec]); render();
  return enqueue({ kind: 'data', sec, fn, msg });
}

/* ------------------------------------------------------------------ loading */

async function loadSection(s) {
  try {
    if (isOwner()) store[s.id] = (await fetchRemoteData(s.path)).data;
    else {
      const r = await fetch(ROOT + s.path, { cache: 'no-cache' });
      store[s.id] = r.ok ? normalize(await r.json()) : emptyData();
    }
  } catch (e) { console.error(e); toast(`Couldn't load ${s.label}: ${e.message}`, true); }
}
async function load() {
  await Promise.all(SECTIONS.map(loadSection));
  state.loaded = true; render();
}

/* ------------------------------------------------------------------ images */

const extFromType = t => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif' }[t] || 'png');
async function processImage(blob) {
  const type = blob.type || 'image/png';
  if (/gif|svg/.test(type)) return { blob, ext: extFromType(type) };
  const bmp = await createImageBitmap(blob).catch(() => null);
  if (!bmp) return { blob, ext: extFromType(type) };
  const { width, height } = bmp;
  if (Math.max(width, height) <= MAX_IMAGE_SIDE && blob.size <= 1.5e6 && /jpeg|png|webp/.test(type)) { bmp.close?.(); return { blob, ext: extFromType(type), width, height }; }
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, h); bmp.close?.();
  let out = await new Promise(r => canvas.toBlob(r, 'image/webp', 0.88));
  if (!out || out.type !== 'image/webp') out = await new Promise(r => canvas.toBlob(r, type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88));
  return { blob: out, ext: extFromType(out.type), width: w, height: h };
}
/** Upload an image into media/ and return its repo path (shown locally right away). */
async function uploadImage(blob) {
  const { blob: out, ext, width, height } = await processImage(blob);
  const path = `${MEDIA_DIR}/${uid()}.${ext}`;
  localUrls.set(path, URL.createObjectURL(out));
  const b64 = bytesToB64(new Uint8Array(await out.arrayBuffer()));
  const done = enqueue({ kind: 'media', run: () => ghPut(path, b64, `Add ${path}`) });
  return { path, width, height, done };
}
function imgSrc(src) {
  if (!src) return '';
  if (localUrls.has(src)) return localUrls.get(src);
  return /^(https?:|data:|blob:)/.test(src) ? src : ROOT + src;
}
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  const path = img.dataset.path;
  if (img.dataset.fellBack || !isOwner() || !path || /^https?:/.test(path)) { img.closest('.block__box, .detail__stage, .row__thumb')?.classList.add('is-broken'); return; }
  img.dataset.fellBack = '1';     // freshly committed: Pages may not have it yet
  img.src = `https://raw.githubusercontent.com/${settings.owner}/${settings.repo}/${branch()}/${path}`;
}, true);

/* ------------------------------------------------------------------ routing */

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  let sec = SEC.main;
  const s = SECTIONS.find(x => x.prefix && x.prefix === parts[0]);
  if (s) { sec = s; parts.shift(); }
  let block = null;
  const bi = parts.indexOf('b');
  if (bi !== -1) { block = parts[bi + 1] || null; parts.splice(bi); }
  const h = rest => '#/' + [sec.prefix, rest].filter(Boolean).join('/');
  let view = 'channels', slug = null;
  if (parts[0] === 'all') view = 'all';
  else if (parts[0] === 'multiverses') view = 'channels';
  else if (parts[0] === 'c' && parts[1]) { view = 'channel'; slug = parts[1]; }
  else if (sec.home === 'all') view = 'all';
  const base = view === 'channel' ? h(`c/${encodeURIComponent(slug)}`) : h('all');
  return { sec, view, slug, block, base, h, key: `${sec.id}/${view}/${slug}` };
}
window.addEventListener('hashchange', render);
const currentChannelId = (r = parseRoute()) =>
  r.view === 'channel' ? channelsOf(r.sec.id).find(c => c.slug === r.slug)?.id || null : null;

/* ------------------------------------------------------------------ adding */

function newBlock(fields, channelId) {
  return { id: uid(), created: new Date().toISOString(), title: '', tags: [], channels: channelId ? [channelId] : [], ...fields };
}
function insertBlock(sec, block, msg) {
  return change(sec, d => { if (!d.blocks.some(b => b.id === block.id)) d.blocks.unshift(clone(block)); }, msg);
}
function existingLink(sec, url) { return store[sec].blocks.find(b => b.url && normUrl(b.url) === normUrl(url)); }

async function addImageBlob(sec, blob, { source = null, title = '' } = {}, channelId = null) {
  const { blob: out, ext, width, height } = await processImage(blob);
  const block = newBlock({ type: 'image', src: '', source, title, width, height }, channelId);
  block.src = `${MEDIA_DIR}/${block.id}.${ext}`;
  localUrls.set(block.src, URL.createObjectURL(out));
  state.pending.add(block.id); store[sec].blocks.unshift(clone(block)); render();
  const b64 = bytesToB64(new Uint8Array(await out.arrayBuffer()));
  try {
    await enqueue({ kind: 'media', run: () => ghPut(block.src, b64, `Add ${block.src}`) });
    state.pending.delete(block.id);
    await enqueue({ kind: 'data', sec, fn: d => { if (!d.blocks.some(b => b.id === block.id)) d.blocks.unshift(clone(block)); }, msg: `Add image ${block.id}` });
  } catch {
    state.pending.delete(block.id);
    store[sec].blocks = store[sec].blocks.filter(b => b.id !== block.id); render();
  }
  updateSync();
}
async function addImageUrl(sec, url, opts = {}, channelId = null) {
  try {
    const r = await fetch(url, { mode: 'cors' });
    if (r.ok) { const blob = await r.blob(); if (blob.type.startsWith('image/')) return addImageBlob(sec, blob, { source: url, ...opts }, channelId); }
  } catch {}
  toast('Couldn’t copy that image (the site blocks it), so it’s linked to the original. Tip: right-click → Copy Image, then paste.');
  return insertBlock(sec, newBlock({ type: 'image', src: url, source: url, remote: true, ...opts }, channelId), 'Add image (linked)');
}
function addLink(sec, url, channelId = null) {
  const dup = existingLink(sec, url);
  if (dup) { toast('Already in here', false, { label: 'Open it', href: `${parseRoute().h('all')}/b/${dup.id}` }); return; }
  const b = newBlock({ type: 'link', url, tags: autoTags(url) }, channelId);
  insertBlock(sec, b, 'Add link');
  toast('Link added', false, { label: 'Add title & tags', href: `${parseRoute().base}/b/${b.id}` });
}
const addText = (sec, text, channelId = null) => insertBlock(sec, newBlock({ type: 'text', text }, channelId), 'Add text');

function snapshotTransfer(dt) {
  const files = [];
  for (const f of dt.files || []) if (f.type.startsWith('image/')) files.push(f);
  if (!files.length && dt.items) for (const it of dt.items) if (it.kind === 'file' && it.type.startsWith('image/')) { const f = it.getAsFile(); if (f) files.push(f); }
  return { files, html: dt.getData('text/html') || '', uris: dt.getData('text/uri-list') || '', text: dt.getData('text/plain') || '' };
}
function readSnap(snap) {
  let imgUrl = null, pageUrl = null, alt = '';
  if (snap.html) {
    const doc = new DOMParser().parseFromString(snap.html, 'text/html');
    const img = doc.querySelector('img[src]');
    imgUrl = img?.getAttribute('src') || null;
    alt = (img?.getAttribute('alt') || img?.getAttribute('title') || '').trim();
    pageUrl = doc.querySelector('a[href^="http"]')?.getAttribute('href') || null;
  }
  const lines = snap.uris.split(/\r?\n/).filter(l => l && !l.startsWith('#'));
  return { imgUrl, pageUrl, alt, url: (lines[0] || snap.text || '').trim() };
}
/** A readable title from a file name or URL, unless it's a generic one like image.png or IMG_2041. */
function titleFromName(name) {
  let n = String(name || '').split(/[?#]/)[0].split('/').pop();
  try { n = decodeURIComponent(n); } catch {}
  n = n.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_\-+]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n || n.length < 3 || /^(image|img|photo|pic|picture|screenshot|screen shot|untitled|download|file|unnamed|clipboard)\b/i.test(n)
    || /^[\d\s]+$/.test(n) || (!/\s/.test(n) && n.length >= 14 && /\d/.test(n)) || /^(dsc|dcim|pxl|img)\s?\d/i.test(n)) return '';
  return n.charAt(0).toUpperCase() + n.slice(1);
}
const cleanAlt = a => (a && a.length > 2 && !/^(image|img|photo|picture)$/i.test(a)) ? a.slice(0, 140) : '';

async function ingest(snap, route = parseRoute(), channelId = currentChannelId(route)) {
  if (!isOwner()) { toast('Connect GitHub in Settings to add things'); return; }
  const sec = route.sec.id;
  if (sec === 'curiosities') return mediaDialog({ snap, channelId });
  const { imgUrl, pageUrl, url, alt } = readSnap(snap);
  const httpImg = imgUrl && /^https?:/i.test(imgUrl) ? imgUrl : null;
  const fromPage = cleanAlt(alt) || titleFromName(httpImg);
  if (snap.files.length) { for (const f of snap.files) await addImageBlob(sec, f, { source: httpImg || pageUrl, title: fromPage || titleFromName(f.name) }, channelId); return; }
  if (imgUrl?.startsWith('data:image/')) return addImageBlob(sec, await (await fetch(imgUrl)).blob(), { title: cleanAlt(alt) }, channelId);
  if (httpImg) return addImageUrl(sec, httpImg, { title: fromPage }, channelId);
  if (isUrl(url)) return looksLikeImageUrl(url) ? addImageUrl(sec, url, { title: titleFromName(url) }, channelId) : addLink(sec, url, channelId);
  if (snap.text.trim()) return addText(sec, snap.text.trim(), channelId);
  toast('Nothing to add there');
}

const isEditable = el => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
document.addEventListener('paste', e => {
  if (isEditable(e.target) || !e.clipboardData) return;
  if ($('.modal--small')) return;
  const snap = snapshotTransfer(e.clipboardData);
  // pasting an image onto an open Curiosities item replaces its cover
  const open = openBlock();
  if (open) {
    if (open.b.type === 'media' && isOwner() && (snap.files.length || readSnap(snap).imgUrl)) { e.preventDefault(); setCover(open.sec, open.b.id, snap); }
    return;
  }
  e.preventDefault(); ingest(snap);
});
let dragDepth = 0, internalDrag = false;
const isExternalDrag = e => [...(e.dataTransfer?.types || [])].some(t => t === 'Files' || t === 'text/uri-list' || t === 'text/html');
window.addEventListener('dragenter', e => { if (!isExternalDrag(e) || internalDrag || $('.modal')) return; dragDepth++; $('#drop-overlay').hidden = false; });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#drop-overlay').hidden = true; });
window.addEventListener('dragover', e => { if (isExternalDrag(e) && !internalDrag) e.preventDefault(); });
window.addEventListener('drop', e => {
  dragDepth = 0; $('#drop-overlay').hidden = true;
  if (internalDrag || !e.dataTransfer || e.target.closest?.('.modal--small')) return;
  e.preventDefault();
  const snap = snapshotTransfer(e.dataTransfer);
  const zone = e.target.closest?.('[data-drop-channel]');
  const route = parseRoute();
  ingest(snap, route, zone ? zone.dataset.dropChannel : currentChannelId(route));
});
document.addEventListener('dragstart', () => { internalDrag = true; });
document.addEventListener('dragend', () => { internalDrag = false; });

/* ------------------------------------------------------------------ rendering */

const app = $('#app');

/** Name shown for a galaxy. Untitled images are named after their multiverse and numbered in order added. */
let nameCache = { data: null, len: -1, map: new Map() };
function displayTitle(b, sec) {
  if (b.title) return b.title;
  if (b.type === 'link') return domainOf(b.url);
  if (b.type === 'text') return String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Note';
  if (b.type === 'media') return 'Untitled';
  const data = store[sec];
  if (nameCache.data !== data || nameCache.len !== data.blocks.length) {
    const map = new Map(), counters = new Map(), chTitle = new Map(data.channels.map(c => [c.id, c.title]));
    data.blocks.filter(x => x.type === 'image' && !x.title).slice().sort((a, b) => String(a.created).localeCompare(String(b.created)))
      .forEach(x => {
        const name = chTitle.get((x.channels || []).find(id => chTitle.has(id))) || 'Image';
        const n = (counters.get(name) || 0) + 1; counters.set(name, n);
        map.set(x.id, `${name} ${String(n).padStart(2, '0')}`);
      });
    nameCache = { data, len: data.blocks.length, map };
  }
  return nameCache.map.get(b.id) || 'Image';
}
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byTitle = sec => (a, b) => collator.compare(displayTitle(a, sec), displayTitle(b, sec));

function blocksFor(route) {
  const { blocks } = store[route.sec.id];
  let list = blocks;
  if (route.view === 'channel') {
    const ch = channelsOf(route.sec.id).find(c => c.slug === route.slug);
    list = ch ? blocks.filter(b => inChannel(b, ch)) : [];
  }
  return list.slice().sort(byTitle(route.sec.id));
}
function sortMedia(list) {
  const key = b => b.status === 'progress' ? '9999' : b.status === 'want' ? '0000' : String(b.finished || '').slice(0, 4) || '0001';
  const t = byTitle('curiosities');
  return list.slice().sort((a, b) => key(b).localeCompare(key(a)) || t(a, b));
}
const shelfOf = b => b.status === 'progress' ? 'Now' : b.status === 'want' ? 'Someday' : String(b.finished || '').slice(0, 4) || 'Earlier';

function filtersFor(route, list) {
  if (route.sec.id === 'curiosities') {
    if (!SHOW_SHELF_FILTERS) return [];
    return SHELVES.map(s => ({ id: s.id, label: s.label, test: b => s.kinds.includes(b.kind), n: list.filter(b => s.kinds.includes(b.kind)).length })).filter(f => f.n);
  }
  if (!SHOW_TAG_FILTERS) return [];
  const counts = new Map();
  list.forEach(b => (b.tags || []).forEach(t => counts.set(t, (counts.get(t) || 0) + 1)));
  return [...counts].sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ id: t, label: t, n, test: b => (b.tags || []).includes(t) }));
}

function previewImg(b) {
  if (b.type === 'image') return { src: imgSrc(b.src), path: b.src, cls: '' };
  if (b.type === 'link') return { src: thumbFor(b.url), path: '', cls: 'shot' };
  if (b.type === 'media' && b.cover) return { src: imgSrc(b.cover), path: b.cover, cls: '' };
  return null;
}

function blockHTML(b, route) {
  const href = `${route.base}/b/${encodeURIComponent(b.id)}`;
  const pending = state.pending.has(b.id) ? ' is-pending' : '';
  let inner = '', title = displayTitle(b, route.sec.id), sub = '';
  if (b.type === 'image') {
    inner = `<img loading="lazy" draggable="false" src="${esc(imgSrc(b.src))}" data-path="${esc(b.src)}" alt="${esc(b.title)}">${b.remote ? '<span class="badge">linked</span>' : ''}`;
  } else if (b.type === 'text') {
    inner = esc(String(b.text || '').slice(0, 600));
  } else if (b.type === 'link') {
    sub = domainOf(b.url);
    inner = `<img class="shot" loading="lazy" draggable="false" src="${esc(thumbFor(b.url))}" alt="">
      <div class="link-fallback"><div class="link-card__title">${esc(b.title || b.url.replace(/^https?:\/\/(www\.)?/, ''))}</div><div class="link-card__domain">↗ ${esc(domainOf(b.url))}</div></div>`;
  } else if (b.type === 'media') {
    sub = [b.creator, b.year].filter(Boolean).join(' · ');
    inner = (b.cover ? `<img loading="lazy" draggable="false" src="${esc(imgSrc(b.cover))}" data-path="${esc(b.cover)}" alt="">` : '')
      + `<div class="media-fallback"><span>${esc(KINDS[b.kind] || '')}</span>${esc(b.title || 'Untitled')}</div>`;
  }
  const tags = (SHOW_CARD_TAGS ? b.tags || [] : []).slice(0, 3).map(t => `<span class="tag">${esc(t)}</span>`).join('');
  return `<a class="block block--${b.type}${pending}" href="${href}" data-id="${esc(b.id)}">
    <div class="block__box${b.type === 'media' && !b.cover ? ' is-broken' : ''}">${inner}</div>
    <div class="block__meta"><span class="block__title">${esc(title) || '&nbsp;'}</span>${sub ? `<span class="block__sub">${esc(sub)}</span>` : ''}${tags ? `<span class="block__tags">${tags}</span>` : ''}</div>
  </a>`;
}

function rowHTML(b, route) {
  const href = `${route.base}/b/${encodeURIComponent(b.id)}`;
  const pending = state.pending.has(b.id) ? ' is-pending' : '';
  const p = previewImg(b);
  let title = displayTitle(b, route.sec.id), sub = '', fallback = '', date = fmtDate(b.created);
  if (b.type === 'link') { sub = domainOf(b.url); fallback = '↗'; }
  else if (b.type === 'text') { fallback = 'Aa'; }
  else if (b.type === 'image') { sub = b.source ? domainOf(b.source) : b.width ? `${b.width}×${b.height}` : ''; fallback = '▢'; }
  else if (b.type === 'media') {
    sub = [b.creator, b.year, KINDS[b.kind]].filter(Boolean).join(' · ');
    date = b.status === 'done' ? (b.finished ? fmtDate(b.finished) : 'Finished') : STATUSES[b.status] || '';
    fallback = (b.title || '?').slice(0, 1);
  }
  const tags = SHOW_CARD_TAGS ? (b.tags || []).slice(0, 4).map(t => `<span class="tag">${esc(t)}</span>`).join('') : '';
  return `<a class="row row--${b.type}${pending}" href="${href}" data-id="${esc(b.id)}">
    <div class="row__thumb${p ? '' : ' is-broken'}">${p ? `<img loading="lazy" draggable="false" src="${esc(p.src)}" ${p.path ? `data-path="${esc(p.path)}"` : ''} class="${p.cls}" alt="">` : ''}<span>${esc(fallback)}</span></div>
    <div class="row__main"><span class="row__title">${esc(title) || 'Untitled'}</span>${sub ? `<span class="row__sub">${esc(sub)}</span>` : ''}</div>
    <div class="row__tags">${tags}</div>
    <div class="row__date">${esc(date)}</div>
  </a>`;
}
function channelRowHTML(c, data, route) {
  const own = data.blocks.filter(b => inChannel(b, c));
  const thumbs = own.map(previewImg).filter(Boolean).slice(0, 4)
    .map(p => `<div style="background-image:url('${esc(p.src).replace(/'/g, '%27')}')"></div>`).join('');
  return `<a class="row row--channel" href="${route.h('c/' + encodeURIComponent(c.slug))}" data-drop-channel="${esc(c.id)}">
    <div class="row__strip">${thumbs}</div>
    <div class="row__main"><span class="row__title">${esc(c.title)}</span>${c.description ? `<span class="row__sub">${esc(c.description)}</span>` : ''}</div>
    <div class="row__tags"><span class="row__count">${plural(own.length, 'galaxy', 'galaxies')}</span></div>
    <div class="row__date">${timeAgo(new Date(lastTouched(data, c) || Date.now()).toISOString())}</div>
  </a>`;
}
function toolbar(filtersHTML = '') {
  const btn = (id, label, icon) => `<button data-layout="${id}" class="${state.layout === id ? 'active' : ''}" aria-pressed="${state.layout === id}" title="${label} view">${icon}<span>${label}</span></button>`;
  return `<div class="toolbar">${filtersHTML || '<span></span>'}
    <div class="view-toggle" role="group" aria-label="Layout">
      ${btn('grid', 'Grid', '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="1" y="1" width="5" height="5"/><rect x="8" y="1" width="5" height="5"/><rect x="1" y="8" width="5" height="5"/><rect x="8" y="8" width="5" height="5"/></svg>')}
      ${btn('list', 'List', '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="1" y="1.5" width="12" height="2"/><rect x="1" y="6" width="12" height="2"/><rect x="1" y="10.5" width="12" height="2"/></svg>')}
    </div></div>`;
}

function renderSections(route) {
  $('#sections').innerHTML = SECTIONS.map(s =>
    `<a href="#/${s.prefix}" class="${s.id === route.sec.id ? 'active' : ''}">${esc(s.label)}</a>`).join('');
}
function subnav(route) {
  const items = [['', 'Multiverses', route.view !== 'all'], ['all', 'All galaxies', route.view === 'all']];
  return `<nav class="subnav">${items.map(([p, l, on]) => `<a href="${route.h(p)}" class="${on ? 'active' : ''}">${l}</a>`).join('')}</nav>`;
}
function addHint(route) {
  if (!isOwner()) return '';
  return route.sec.id === 'curiosities'
    ? '<div class="hint">Paste a cover image or a title anywhere, or use + Add.</div>'
    : '<div class="hint">Paste (⌘V / Ctrl+V) or drop images, links or text anywhere on this page.</div>';
}

function render() {
  const route = parseRoute();
  if (state.filterKey !== route.key) { state.filter = null; state.filterKey = route.key; }
  const owner = isOwner(), sec = route.sec, data = store[sec.id];
  $('#add-btn').hidden = !owner;
  $('#settings-btn').hidden = !owner && !/[?&]admin\b/.test(location.search);
  renderSections(route); updateSync();
  document.title = `${sec.label} — Vishakha Ruhela`;

  if (!state.loaded) { app.innerHTML = '<p class="hint">Loading…</p>'; return; }

  const chans = channelsOf(sec.id), fixed = isFixed(sec.id);
  if (route.view === 'channels') {
    const cards = chans.slice().sort((a, b) => collator.compare(a.title, b.title)).map(c => {
      const own = data.blocks.filter(b => inChannel(b, c));
      const thumbs = own.map(previewImg).filter(Boolean).slice(0, 6)
        .map(p => `<div style="background-image:url('${esc(p.src).replace(/'/g, '%27')}')"></div>`).join('');
      return `<a class="channel-card" href="${route.h('c/' + encodeURIComponent(c.slug))}" data-drop-channel="${esc(c.id)}">
        <div class="channel-card__title">${esc(c.title)}</div>
        <div class="channel-card__thumbs">${thumbs}</div>
        <div class="channel-card__meta">${plural(own.length, 'galaxy', 'galaxies')} · ${timeAgo(new Date(lastTouched(data, c) || Date.now()).toISOString())}</div>
      </a>`;
    }).join('');
    app.innerHTML = `
      <div class="page-head">
        <h1 class="mark">${esc(sec.label)}</h1>
        <p>${esc(sec.blurb)}</p>
        <div class="meta"><span>${plural(chans.length, 'multiverse', 'multiverses')}</span><span>${plural(data.blocks.length, 'galaxy', 'galaxies')}</span></div>
        ${subnav(route)}
        ${owner ? `<div class="hint">${fixed ? 'Use + Add, or paste a cover or a title. Each one goes into its multiverse by kind.' : 'Paste or drop anything here to add it unsorted, or drop it onto a multiverse.'}</div>` : ''}
      </div>
      ${toolbar()}
      ${state.layout === 'list'
        ? `<div class="rows">${owner && !fixed ? '<button class="row row--new" data-action="new-channel">+ New multiverse</button>' : ''}${chans.slice().sort((a, b) => collator.compare(a.title, b.title)).map(c => channelRowHTML(c, data, route)).join('')}</div>`
        : `<div class="grid">${owner && !fixed ? '<button class="channel-card channel-card--new" data-action="new-channel">+ New multiverse</button>' : ''}${cards}</div>`}
      ${!chans.length && !owner ? '<div class="empty">Nothing here yet.</div>' : ''}`;
  } else {
    let head;
    if (route.view === 'channel') {
      const ch = chans.find(c => c.slug === route.slug);
      if (!ch) { app.innerHTML = `<div class="empty">Multiverse not found. <a href="${route.h('')}">Back</a></div>`; renderBlockModal(route); return; }
      head = `<div class="page-head">
        <div class="crumb"><a href="${route.h('')}">${esc(sec.label)}</a> /</div>
        <h1>${esc(ch.title)}</h1>
        ${ch.description ? `<p>${esc(ch.description)}</p>` : ''}
        <div class="meta"><span>${plural(blocksFor(route).length, 'galaxy', 'galaxies')}</span><span>Started ${fmtDate(ch.created)}</span>
          ${owner && !fixed ? `<button class="btn--link" data-action="edit-channel" data-id="${esc(ch.id)}">Edit multiverse</button>` : ''}</div>
        ${addHint(route)}
      </div>`;
    } else {
      head = `<div class="page-head">
        <h1 class="mark">${esc(sec.label)}</h1>
        <p>${esc(sec.blurb)}</p>
        <div class="meta"><span>${plural(data.blocks.length, 'galaxy', 'galaxies')}</span></div>
        ${subnav(route)}
        ${addHint(route)}
      </div>`;
    }
    const all = blocksFor(route);
    const filters = filtersFor(route, all);
    const f = filters.find(x => x.id === state.filter);
    const list = f ? all.filter(f.test) : all;
    const chips = filters.length ? `<div class="chips">
        <button class="chip ${!f ? 'active' : ''}" data-filter="">All <span>${all.length}</span></button>
        ${filters.slice(0, 40).map(x => `<button class="chip ${f && f.id === x.id ? 'active' : ''}" data-filter="${esc(x.id)}">${esc(x.label)} <span>${x.n}</span></button>`).join('')}
      </div>` : '';
    const asList = state.layout === 'list';
    const item = b => asList ? rowHTML(b, route) : blockHTML(b, route);
    let grid;
    if (!list.length) grid = `<div class="empty">${owner ? (sec.id === 'curiosities' ? 'Empty. Use + Add, or paste a cover or a title.' : 'Empty. Paste or drop something to start.') : 'Nothing here yet.'}</div>`;
    else if (sec.id === 'curiosities') {
      const html = list.map(item).join('');
      grid = asList ? `<div class="rows">${html}</div>` : `<div class="grid grid--media">${html}</div>`;
    } else grid = asList ? `<div class="rows">${list.map(item).join('')}</div>` : `<div class="grid">${list.map(item).join('')}</div>`;
    app.innerHTML = head + toolbar(chips) + grid;
  }
  renderBlockModal(route);
}
function lastTouched(data, c) {
  const t = data.blocks.filter(b => inChannel(b, c)).map(b => +new Date(b.created));
  return Math.max(+new Date(c.created || 0), ...t);
}

/* ------------------------------------------------------------------ galaxy detail */

const modalRoot = $('#modal-root');
let openBlockId = null;
function openBlock() {
  if (!openBlockId) return null;
  const r = parseRoute(), b = store[r.sec.id].blocks.find(x => x.id === openBlockId);
  return b ? { sec: r.sec.id, b } : null;
}

function renderBlockModal(route) {
  const detail = modalRoot.querySelector('.modal[data-close-to]');
  if (!route.block) { if (detail) detail.remove(); openBlockId = null; return; }
  const sec = route.sec.id;
  const b = store[sec].blocks.find(x => x.id === route.block);
  if (!b) { if (detail) detail.remove(); openBlockId = null; return; }
  if (openBlockId === b.id && detail && detail.contains(document.activeElement) && isEditable(document.activeElement)) return;
  if (openBlockId !== b.id) state.detailTab = 'preview';
  openBlockId = b.id;

  const all = blocksFor(route);
  const i = all.findIndex(x => x.id === b.id);
  const prev = i > 0 ? all[i - 1] : null, next = i >= 0 && i < all.length - 1 ? all[i + 1] : null;
  const owner = isOwner(), base = route.base;
  const field = (name, label, value, attrs = '') => `<label class="field"><span>${label}</span><input data-edit="${name}" value="${esc(value)}" ${attrs}></label>`;

  let stage = '', tabs = '';
  if (b.type === 'image') stage = `<img src="${esc(imgSrc(b.src))}" data-path="${esc(b.src)}" alt="${esc(b.title)}">`;
  else if (b.type === 'text') stage = owner
    ? `<div class="detail__text" style="width:100%"><label class="field"><textarea data-edit="text" style="min-height:50vh;font:inherit">${esc(b.text)}</textarea></label></div>`
    : `<div class="detail__text">${esc(b.text)}</div>`;
  else if (b.type === 'link') {
    const em = embedFor(b.url);
    tabs = `<div class="stage-tabs">
      <button class="${state.detailTab === 'preview' ? 'active' : ''}" data-tab="preview">Preview</button>
      <button class="${state.detailTab === 'live' ? 'active' : ''}" data-tab="live">${em.video ? 'Play' : 'Live'}</button>
      <a href="${esc(b.url)}" target="_blank" rel="noopener">Visit site ↗</a></div>`;
    stage = state.detailTab === 'live'
      ? `<div class="live"><iframe src="${esc(em.src)}" ${em.video ? 'allow="autoplay; fullscreen; picture-in-picture" allowfullscreen' : 'sandbox="allow-scripts allow-same-origin allow-popups allow-forms"'} loading="lazy" referrerpolicy="no-referrer"></iframe>
          ${em.video ? '' : `<p class="live__note">Some sites refuse to open inside other pages. If this stays blank, <a href="${esc(b.url)}" target="_blank" rel="noopener">visit the site ↗</a></p>`}</div>`
      : `<img class="shot-lg" src="${esc(thumbFor(b.url))}" alt=""><div class="link-fallback link-fallback--lg"><div class="link-card__title">${esc(b.title || b.url)}</div></div>`;
  } else if (b.type === 'media') {
    stage = b.cover ? `<img src="${esc(imgSrc(b.cover))}" data-path="${esc(b.cover)}" alt="${esc(b.title)}" class="cover-lg">`
      : `<div class="media-fallback media-fallback--lg"><span>${esc(KINDS[b.kind] || '')}</span>${esc(b.title || 'Untitled')}${owner ? '<em>Paste an image to add a cover</em>' : ''}</div>`;
  }

  const conns = isFixed(sec)
    ? channelsOf(sec).filter(c => inChannel(b, c)).map(c => `<a href="${route.h('c/' + encodeURIComponent(c.slug))}">${esc(c.title)}</a>`).join('')
    : store[sec].channels.map(c => owner
    ? `<label><input type="checkbox" data-conn="${esc(c.id)}" ${b.channels.includes(c.id) ? 'checked' : ''}> ${esc(c.title)}</label>`
    : b.channels.includes(c.id) ? `<a href="${route.h('c/' + encodeURIComponent(c.slug))}">${esc(c.title)}</a>` : '').join('');

  let side;
  if (b.type === 'media') {
    side = owner ? `
      ${field('title', 'Title', b.title)}
      <div class="row2">${field('creator', b.kind === 'book' ? 'Author' : b.kind === 'podcast' ? 'Host' : 'Director / creator', b.creator || '')}${field('year', 'Year', b.year || '', 'inputmode="numeric"')}</div>
      <div class="row2">
        <label class="field"><span>Kind</span><select data-edit="kind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${b.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field"><span>Status</span><select data-edit="status">${Object.entries(STATUSES).map(([k, l]) => `<option value="${k}" ${b.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      ${field('finished', 'Finished on', b.finished || '', 'type="date"')}
      <label class="field"><span>Notes</span><textarea data-edit="description" placeholder="Thoughts…">${esc(b.description || '')}</textarea></label>
      ${field('url', 'Link (optional)', b.url || '', 'placeholder="https://…"')}
      <div class="cover-tools"><span class="kv"><strong>Cover</strong></span>
        <button class="btn" data-action="find-cover">Find cover</button>
        <label class="btn">Upload<input type="file" accept="image/*" data-action="cover-file" hidden></label>
        <span class="kv">or paste an image</span></div>`
      : `<div class="kv"><strong>${esc(KINDS[b.kind] || '')}</strong></div>
         <h2>${esc(b.title || 'Untitled')}</h2>
         ${b.creator || b.year ? `<div class="kv">${esc([b.creator, b.year].filter(Boolean).join(' · '))}</div>` : ''}
         ${b.description ? `<div class="notes">${esc(b.description)}</div>` : ''}
         <div class="kv"><strong>${esc(STATUSES[b.status] || '')}</strong>${b.finished ? fmtDate(b.finished) : ''}</div>
         ${b.url ? `<div class="kv"><a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(domainOf(b.url))} ↗</a></div>` : ''}`;
  } else {
    side = (owner
      ? `${field('title', 'Title', b.title, `placeholder="${esc(displayTitle(b, sec))}"`)}
         <label class="field"><span>Description</span><textarea data-edit="description" placeholder="Notes…">${esc(b.description || '')}</textarea></label>
         ${SHOW_TAG_EDITING ? field('tags', 'Tags (comma-separated)', (b.tags || []).join(', '), 'placeholder="Archive, India"') : ''}`
      : `<h2>${esc(displayTitle(b, sec))}</h2>${b.description ? `<div class="notes">${esc(b.description)}</div>` : ''}
         ${SHOW_CARD_TAGS && (b.tags || []).length ? `<div class="block__tags">${b.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}`)
      + `<div class="kv"><strong>Added</strong>${fmtDate(b.created)}</div>
      ${b.source ? `<div class="kv"><strong>Source</strong><a href="${esc(b.source)}" target="_blank" rel="noopener">${esc(domainOf(b.source))}</a></div>` : ''}
      ${b.type === 'link' ? `<div class="kv"><strong>URL</strong><a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.url)}</a></div>` : ''}
      ${b.type === 'image' && !b.remote ? `<div class="kv"><strong>File</strong><a href="${esc(imgSrc(b.src))}" target="_blank" rel="noopener">${esc(String(b.src).split('/').pop())}</a>${b.width ? ` · ${b.width}×${b.height}` : ''}</div>` : ''}
      ${b.remote ? `<div class="kv"><strong>Note</strong>Linked from the original site, not copied. It may disappear if they remove it.</div>` : ''}`;
  }

  const html = `
  <div class="modal" data-close-to="${esc(base)}">
    <div class="detail">
      <div class="detail__stage${b.type === 'link' ? ' detail__stage--link' : ''}">
        <button class="close-x" data-action="close">← Back</button>
        ${tabs}
        ${prev ? `<a class="nav-arrow nav-arrow--prev" href="${base}/b/${encodeURIComponent(prev.id)}" aria-label="Previous">‹</a>` : ''}
        ${stage}
        ${next ? `<a class="nav-arrow nav-arrow--next" href="${base}/b/${encodeURIComponent(next.id)}" aria-label="Next">›</a>` : ''}
      </div>
      <aside class="detail__side">
        ${side}
        <div class="kv"><strong>Multiverses</strong><div class="conn-list">${conns || (owner ? '<span>No multiverses yet</span>' : '<span>—</span>')}</div></div>
        ${owner ? `<div style="margin-top:auto"><button class="btn btn--danger" data-action="delete-block">Delete galaxy</button></div>` : ''}
      </aside>
    </div>
  </div>`;
  if (detail) detail.outerHTML = html; else modalRoot.insertAdjacentHTML('afterbegin', html);
}
function closeModal() { const m = $('.modal[data-close-to]'); if (m) location.hash = m.dataset.closeTo; }

modalRoot.addEventListener('change', e => {
  const el = e.target;
  if (!el.closest('.modal[data-close-to]')) return;
  const id = openBlockId, sec = parseRoute().sec.id; if (!id) return;
  if (el.dataset.action === 'cover-file' && el.files[0]) { setCover(sec, id, { files: [el.files[0]], html: '', uris: '', text: '' }); return; }
  if (el.dataset.conn) {
    const cid = el.dataset.conn, on = el.checked;
    change(sec, d => { const b = d.blocks.find(x => x.id === id); if (!b) return; b.channels = (b.channels || []).filter(c => c !== cid); if (on) b.channels.push(cid); }, on ? 'Connect galaxy' : 'Disconnect galaxy');
  } else if (el.dataset.edit) {
    const f = el.dataset.edit, value = f === 'tags' ? splitTags(el.value) : el.value.trim();
    change(sec, d => { const b = d.blocks.find(x => x.id === id); if (b) b[f] = value; }, `Edit galaxy ${f}`);
  }
});

async function setCover(sec, id, snap) {
  const { imgUrl } = readSnap(snap);
  let cover = null;
  try {
    if (snap.files.length) { const up = await uploadImage(snap.files[0]); cover = up.path; up.done.catch(() => {}); }
    else if (imgUrl?.startsWith('data:image/')) { const up = await uploadImage(await (await fetch(imgUrl)).blob()); cover = up.path; }
    else if (imgUrl) cover = imgUrl;
  } catch (e) { reportError(e); return; }
  if (cover) change(sec, d => { const b = d.blocks.find(x => x.id === id); if (b) b.cover = cover; }, 'Set cover');
}

/* ------------------------------------------------------------------ cover / details lookup (free, no keys) */

function jsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = 'jp' + uid(), s = document.createElement('script');
    const timer = setTimeout(() => { reject(new Error('Lookup timed out')); }, 9000);
    window[cb] = d => { clearTimeout(timer); resolve(d); s.remove(); setTimeout(() => { delete window[cb]; }, 0); };
    s.onerror = () => { clearTimeout(timer); reject(new Error('Lookup failed')); s.remove(); };
    s.src = url + '&callback=' + cb; document.head.appendChild(s);
  });
}
async function lookup(kind, q) {
  if (kind === 'book') {
    const r = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=10&fields=title,author_name,first_publish_year,cover_i`);
    const j = await r.json();
    return (j.docs || []).map(d => ({ title: d.title, creator: (d.author_name || [])[0] || '', year: d.first_publish_year ? String(d.first_publish_year) : '',
      cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : '' }));
  }
  const p = { film: 'media=movie&entity=movie', tv: 'media=tvShow&entity=tvSeason', podcast: 'media=podcast&entity=podcast' }[kind];
  const j = await jsonp(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&${p}&limit=10`);
  return (j.results || []).map(d => ({
    title: (d.trackName || d.collectionName || '').replace(/, Season \d+$/, ''),
    creator: d.artistName || '', year: (d.releaseDate || '').slice(0, 4),
    cover: (d.artworkUrl600 || d.artworkUrl100 || '').replace(/\d+x\d+(bb)?\.(jpg|png)$/, '600x600bb.jpg'),
    url: d.trackViewUrl || d.collectionViewUrl || '',
  }));
}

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
  setTimeout(() => form.querySelector('input:not([type=hidden]),textarea,[tabindex]')?.focus(), 0);
  return { wrap, form, close };
}

function channelDialog(ch) {
  const sec = parseRoute().sec;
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
      if (!confirm(`Delete “${ch.title}”? Its galaxies stay in ${sec.label}.`)) return false;
      change(sec.id, d => { d.channels = d.channels.filter(c => c.id !== ch.id); d.blocks.forEach(b => { b.channels = (b.channels || []).filter(c => c !== ch.id); }); }, `Delete multiverse ${ch.title}`);
      location.hash = parseRoute().h(sec.home === 'all' ? 'multiverses' : '');
      return;
    }
    const title = fd.get('title').trim(), description = fd.get('description').trim();
    if (ch) change(sec.id, d => { const c = d.channels.find(x => x.id === ch.id); if (c) Object.assign(c, { title, description }); }, `Edit multiverse ${title}`);
    else {
      const taken = new Set(store[sec.id].channels.map(c => c.slug));
      let slug = slugify(title), n = 2;
      while (taken.has(slug)) slug = `${slugify(title)}-${n++}`;
      const c = { id: uid(), slug, title, description, created: new Date().toISOString() };
      change(sec.id, d => { if (!d.channels.some(x => x.id === c.id)) d.channels.push(clone(c)); }, `New multiverse ${title}`);
      location.hash = parseRoute().h(`c/${encodeURIComponent(slug)}`);
    }
  });
}

function channelOptions(sec, selected) {
  return `<option value="">None</option>` + store[sec].channels.map(c => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.title)}</option>`).join('');
}

function addDialog() {
  const route = parseRoute();
  if (route.sec.id === 'curiosities') return mediaDialog({ channelId: currentChannelId(route) });
  const sec = route.sec.id, chId = currentChannelId(route);
  const { form, close } = dialog(`
    <h2>Add to ${esc(route.sec.label)}</h2>
    <div class="paste-zone" contenteditable="true" data-paste-zone>Click here and paste an image, link or text</div>
    <label class="field"><span>…or choose image files</span><input type="file" name="files" accept="image/*" multiple></label>
    <label class="field"><span>…or type a URL or some text</span><textarea name="text" placeholder="https://… or a note"></textarea></label>
    <label class="field"><span>Add to multiverse</span><select name="channel">${channelOptions(sec, chId)}</select></label>
    <div class="actions"><button class="btn" data-dismiss>Cancel</button><button class="btn btn--dark">Add</button></div>`,
    async fd => {
      const channel = fd.get('channel') || null;
      const files = fd.getAll('files').filter(f => f && f.size);
      for (const f of files) await addImageBlob(sec, f, { title: titleFromName(f.name) }, channel);
      const text = (fd.get('text') || '').trim();
      if (text) await ingest({ files: [], html: '', uris: '', text }, route, channel);
      if (!files.length && !text) { toast('Nothing to add'); return false; }
    });
  const zone = form.querySelector('[data-paste-zone]');
  zone.addEventListener('paste', e => { e.preventDefault(); const snap = snapshotTransfer(e.clipboardData); const channel = form.channel.value || null; close(); ingest(snap, route, channel); });
  zone.addEventListener('keydown', e => { if (!(e.metaKey || e.ctrlKey)) e.preventDefault(); });
  zone.addEventListener('focus', () => { zone.textContent = 'Now paste (⌘V / Ctrl+V)'; });
}

/** Add (or find) a book / film / show / podcast. */
function mediaDialog({ snap = null, channelId = null, kind = null } = {}) {
  if ($('.modal--small')) return;
  const sec = 'curiosities';
  const inShelf = channelsOf(sec).find(c => c.id === channelId);
  kind = kind || (inShelf ? inShelf.kinds[0] : 'book');
  let coverBlob = null, coverUrl = '';
  const pre = snap ? readSnap(snap) : {};
  if (snap?.files.length) coverBlob = snap.files[0];
  else if (pre.imgUrl) coverUrl = pre.imgUrl;
  const preTitle = snap && !coverBlob && !coverUrl && !isUrl(pre.url) ? snap.text.trim() : '';
  const preUrl = snap && isUrl(pre.url) ? pre.url : '';

  const { form, close } = dialog(`
    <h2>Add a curiosity</h2>
    <div class="kind-pick">${Object.entries(KINDS).map(([k, l]) => `<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <div class="lookup-row">
      <label class="field"><span>Title</span><input name="title" required value="${esc(preTitle)}" autocomplete="off"></label>
      <button class="btn" type="button" data-find>Find</button>
    </div>
    <div class="lookup-results" data-results></div>
    <div class="media-form">
      <div class="cover-drop" data-cover tabindex="0">${coverBlob || coverUrl ? '' : '<span>Cover<br><small>paste, drop<br>or click</small></span>'}</div>
      <div>
        <div class="row2"><label class="field"><span>Author / creator</span><input name="creator"></label><label class="field"><span>Year</span><input name="year" inputmode="numeric"></label></div>
        <div class="row2">
          <label class="field"><span>Status</span><select name="status">${Object.entries(STATUSES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <label class="field"><span>Finished on</span><input name="finished" type="date" value="${new Date().toISOString().slice(0, 10)}"></label>
        </div>
      </div>
    </div>
    <input type="hidden" name="url" value="${esc(preUrl)}">
    <input type="file" accept="image/*" data-cover-file hidden>
    <div class="actions"><button class="btn" data-dismiss>Cancel</button><button class="btn btn--dark">Add</button></div>`,
    async fd => {
      const block = newBlock({
        type: 'media', kind: fd.get('kind'), title: fd.get('title').trim(), creator: fd.get('creator').trim(), year: fd.get('year').trim(),
        status: fd.get('status'), finished: fd.get('status') === 'done' ? fd.get('finished') : '', url: fd.get('url') || '', cover: coverUrl || '',
      }, null);
      if (coverBlob) {
        const up = await uploadImage(coverBlob); block.cover = up.path;
        state.pending.add(block.id);
        up.done.then(() => state.pending.delete(block.id), () => state.pending.delete(block.id)).finally(() => { render(); });
      }
      insertBlock(sec, block, `Add ${KINDS[block.kind]}: ${block.title}`);
      if (!/^curiosities/.test(location.hash.replace(/^#\/?/, ''))) location.hash = '#/curiosities';
      else if (inShelf && !inShelf.kinds.includes(block.kind)) toast(`Added to ${channelsOf(sec).find(c => c.kinds.includes(block.kind)).title}`);
    });

  const coverEl = form.querySelector('[data-cover]');
  const showCover = () => {
    const src = coverBlob ? URL.createObjectURL(coverBlob) : coverUrl;
    coverEl.innerHTML = src ? `<img src="${esc(src)}" alt="">` : '<span>Cover<br><small>paste, drop<br>or click</small></span>';
  };
  showCover();
  const fileIn = form.querySelector('[data-cover-file]');
  coverEl.addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', () => { if (fileIn.files[0]) { coverBlob = fileIn.files[0]; coverUrl = ''; showCover(); } });
  form.addEventListener('paste', e => {
    const s = snapshotTransfer(e.clipboardData), r = readSnap(s);
    if (s.files.length) { e.preventDefault(); coverBlob = s.files[0]; coverUrl = ''; showCover(); }
    else if (r.imgUrl && /^https?:/.test(r.imgUrl)) { e.preventDefault(); coverUrl = r.imgUrl; coverBlob = null; showCover(); }
  });
  coverEl.addEventListener('dragover', e => e.preventDefault());
  coverEl.addEventListener('drop', e => {
    e.preventDefault(); e.stopPropagation();
    const s = snapshotTransfer(e.dataTransfer), r = readSnap(s);
    if (s.files.length) { coverBlob = s.files[0]; coverUrl = ''; } else if (r.imgUrl) { coverUrl = r.imgUrl; coverBlob = null; }
    showCover();
  });

  const results = form.querySelector('[data-results]');
  const find = async () => {
    const q = form.title.value.trim(); if (!q) { form.title.focus(); return; }
    results.innerHTML = '<p class="hint">Looking…</p>';
    try {
      const list = await lookup(form.kind.value, q);
      if (!list.length) { results.innerHTML = '<p class="hint">No matches. Fill in the details yourself.</p>'; return; }
      results.innerHTML = list.slice(0, 8).map((r, i) => `<button type="button" class="result" data-i="${i}">
        ${r.cover ? `<img src="${esc(r.cover)}" alt="">` : '<span class="result__blank"></span>'}
        <span><b>${esc(r.title)}</b>${esc([r.creator, r.year].filter(Boolean).join(' · '))}</span></button>`).join('');
      results.onclick = e => {
        const btn = e.target.closest('.result'); if (!btn) return;
        const r = list[+btn.dataset.i];
        form.title.value = r.title; form.creator.value = r.creator; form.year.value = r.year;
        if (r.url && !form.url.value) form.url.value = r.url;
        if (r.cover) { coverUrl = r.cover; coverBlob = null; showCover(); }
        results.innerHTML = '';
      };
    } catch (e) { results.innerHTML = `<p class="hint">${esc(e.message)}. Fill in the details yourself.</p>`; }
  };
  form.querySelector('[data-find]').addEventListener('click', find);
  form.title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
  form.status.addEventListener('change', () => { form.finished.disabled = form.status.value !== 'done'; });
  if (preTitle) find();
}

function findCoverDialog(id) {
  const b = store.curiosities.blocks.find(x => x.id === id); if (!b) return;
  const { form } = dialog(`<h2>Find a cover</h2>
    <div class="lookup-row"><label class="field"><span>Search</span><input name="q" value="${esc([b.title, b.creator].filter(Boolean).join(' '))}"></label><button class="btn" type="button" data-find>Find</button></div>
    <div class="lookup-results" data-results></div>
    <div class="actions"><button class="btn" data-dismiss>Close</button></div>`, () => {});
  const results = form.querySelector('[data-results]');
  const go = async () => {
    results.innerHTML = '<p class="hint">Looking…</p>';
    try {
      const list = (await lookup(b.kind || 'book', form.q.value)).filter(r => r.cover);
      results.innerHTML = list.length ? list.slice(0, 8).map((r, i) => `<button type="button" class="result" data-i="${i}"><img src="${esc(r.cover)}" alt=""><span><b>${esc(r.title)}</b>${esc([r.creator, r.year].filter(Boolean).join(' · '))}</span></button>`).join('') : '<p class="hint">No covers found.</p>';
      results.onclick = e => {
        const btn = e.target.closest('.result'); if (!btn) return;
        const r = list[+btn.dataset.i];
        change('curiosities', d => { const x = d.blocks.find(y => y.id === id); if (x) { x.cover = r.cover; if (!x.creator) x.creator = r.creator; if (!x.year) x.year = r.year; } }, 'Set cover');
        form.closest('.modal').remove();
      };
    } catch (e) { results.innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
  };
  form.querySelector('[data-find]').addEventListener('click', go);
  form.q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  go();
}

/* ------------------------------------------------------------------ import the reviewed repository spreadsheet */

function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Couldn’t load the spreadsheet reader')); document.head.appendChild(s); });
}
async function importRepository(file) {
  if (!window.XLSX) await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
  const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const ws = wb.Sheets['Review'] || wb.Sheets[wb.SheetNames.find(n => !/how to/i.test(n)) || wb.SheetNames[0]];
  const rows = window.XLSX.utils.sheet_to_json(ws, { defval: '' });
  const pick = (r, ...names) => { for (const n of names) { const k = Object.keys(r).find(k => k.trim().toLowerCase() === n); if (k && String(r[k]).trim()) return String(r[k]).trim(); } return ''; };
  const items = rows.map(r => ({ title: pick(r, 'title'), url: pick(r, 'link', 'url'), mv: pick(r, 'multiverse', 'category'), tags: splitTags(pick(r, 'tags')) }))
    .filter(r => isUrl(r.url));
  if (!items.length) throw new Error('No rows with a Link found');
  const mvNames = [...new Set(items.map(r => r.mv).filter(Boolean))];
  const stats = { added: 0, updated: 0 };
  const now = new Date().toISOString();
  const apply = d => {
    stats.added = 0; stats.updated = 0;
    const byTitle = new Map(d.channels.map(c => [c.title.toLowerCase(), c]));
    for (const name of mvNames) if (!byTitle.has(name.toLowerCase())) {
      const taken = new Set(d.channels.map(c => c.slug)); let slug = slugify(name), n = 2;
      while (taken.has(slug)) slug = `${slugify(name)}-${n++}`;
      const c = { id: uid(), slug, title: name, description: '', created: now };
      d.channels.push(c); byTitle.set(name.toLowerCase(), c);
    }
    const importIds = new Set(mvNames.map(n => byTitle.get(n.toLowerCase()).id));
    const byUrl = new Map(d.blocks.filter(b => b.url).map(b => [normUrl(b.url), b]));
    for (const r of items) {
      const ch = r.mv ? byTitle.get(r.mv.toLowerCase()) : null;
      const b = byUrl.get(normUrl(r.url));
      if (b) {
        b.channels = (b.channels || []).filter(id => !importIds.has(id)); if (ch) b.channels.push(ch.id);
        b.tags = r.tags; if (!b.title) b.title = r.title; stats.updated++;
      } else {
        const nb = { id: uid(), created: now, type: 'link', url: r.url, title: r.title, tags: r.tags.length ? r.tags : autoTags(r.url), channels: ch ? [ch.id] : [] };
        d.blocks.push(nb); byUrl.set(normUrl(r.url), nb); stats.added++;
      }
    }
  };
  await change('repository', apply, `Import repository (${items.length} links)`);
  return { ...stats, total: items.length, multiverses: mvNames.length };
}

/** Import books, films, shows and podcasts from a spreadsheet (Kind, Title, Creator, Year, Status, Finished on, Cover).
    Covers are copied into the repo's media/ folder when the source allows it, so they don't depend on another site. */
async function importCuriosities(file, saveCovers, progress) {
  if (!window.XLSX) await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
  const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const ws = wb.Sheets['Curiosities'] || wb.Sheets[wb.SheetNames.find(n => !/how to/i.test(n)) || wb.SheetNames[0]];
  const rows = window.XLSX.utils.sheet_to_json(ws, { defval: '' });
  const pick = (r, ...names) => { for (const n of names) { const k = Object.keys(r).find(k => k.trim().toLowerCase() === n); if (k && String(r[k]).trim()) return r[k]; } return ''; };
  const kindOf = v => { v = String(v).toLowerCase(); return /pod/.test(v) ? 'podcast' : /tv|show|series/.test(v) ? 'tv' : /film|movie|cinema/.test(v) ? 'film' : 'book'; };
  const statusOf = v => { v = String(v).toLowerCase(); return /progress|now|reading|watching/.test(v) ? 'progress' : /some|want|later/.test(v) ? 'want' : 'done'; };
  const dateOf = v => { if (!v) return ''; if (v instanceof Date) return v.toISOString().slice(0, 10); const s = String(v).trim(); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : /^\d{4}$/.test(s) ? `${s}-01-01` : ''; };
  const items = rows.map(r => ({
    kind: kindOf(pick(r, 'kind', 'type')), title: String(pick(r, 'title')).trim(), creator: String(pick(r, 'creator', 'author', 'director')).trim(),
    year: String(pick(r, 'year')).trim(), status: statusOf(pick(r, 'status')), finished: dateOf(pick(r, 'finished on', 'finished')),
    cover: String(pick(r, 'cover', 'image')).trim(), notes: String(pick(r, 'notes')).trim(),
  })).filter(r => r.title);
  if (!items.length) throw new Error('No rows with a Title found');

  const key = (kind, title) => `${kind === 'tv' ? 'film' : kind}|${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')}`;
  const existing = new Map(store.curiosities.blocks.filter(b => b.type === 'media').map(b => [key(b.kind, b.title), b]));

  // copy covers into the repo (skipping ones already saved for that item)
  let saved = 0, linked = 0;
  if (saveCovers) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i], had = existing.get(key(it.kind, it.title));
      if (!/^https?:/.test(it.cover)) continue;
      if (had && had.cover && !/^https?:/.test(had.cover)) { it.cover = had.cover; continue; }
      progress(`Saving covers ${i + 1} / ${items.length}…`);
      try {
        const r = await fetch(it.cover, { mode: 'cors' });
        const blob = r.ok ? await r.blob() : null;
        if (!blob || !blob.type.startsWith('image/')) throw new Error('not an image');
        const up = await uploadImage(blob); await up.done;
        it.cover = up.path; saved++;
      } catch { linked++; }
    }
  }
  progress('Saving the list…');
  const stats = { added: 0, updated: 0 };
  const now = new Date().toISOString();
  await change('curiosities', d => {
    stats.added = 0; stats.updated = 0;
    const byKey = new Map(d.blocks.filter(b => b.type === 'media').map(b => [key(b.kind, b.title), b]));
    for (const it of items) {
      const b = byKey.get(key(it.kind, it.title));
      const fields = { kind: it.kind, title: it.title, creator: it.creator, year: it.year, status: it.status, finished: it.status === 'done' ? it.finished : '' };
      if (b) {
        Object.assign(b, fields);
        if (it.cover && (!b.cover || /^https?:/.test(b.cover) || !/^https?:/.test(it.cover))) b.cover = it.cover;
        if (it.notes && !b.description) b.description = it.notes;
        stats.updated++;
      } else {
        const nb = { id: uid(), created: now, type: 'media', ...fields, cover: it.cover, url: '', description: it.notes, tags: [], channels: [] };
        d.blocks.push(nb); byKey.set(key(nb.kind, nb.title), nb); stats.added++;
      }
    }
  }, `Import curiosities (${items.length})`);
  return { ...stats, total: items.length, saved, linked };
}

/* ------------------------------------------------------------------ settings */

function guessRepoFromLocation() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/i);
  if (!m) return {};
  return { owner: m[1], repo: location.pathname.split('/').filter(Boolean)[0] || `${m[1]}.github.io` };
}
function openSettings() {
  if ($('.modal--small')) return;
  const s = { branch: 'main', ...guessRepoFromLocation(), ...settings };
  const { form } = dialog(`
    <h2>Settings</h2>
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
    ${isOwner() ? `<div class="note"><b>Import into Repository</b><br>Choose the reviewed spreadsheet (.xlsx with Title, Link, Multiverse, Tags). New links are added; links already there get their multiverse and tags updated. Nothing else is touched.
      <div style="margin-top:10px"><label class="btn">Choose spreadsheet…<input type="file" accept=".xlsx,.xls,.csv" data-import hidden></label> <span data-import-status></span></div></div>
    <div class="note"><b>Import into Curiosities</b><br>Choose a spreadsheet with Kind, Title, Creator, Year, Status and Cover. New items are added; items with the same title and kind are updated. Keep this tab open until it says Done.
      <label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" data-save-covers checked> Save copies of the covers in the repo (recommended)</label>
      <div style="margin-top:10px"><label class="btn">Choose spreadsheet…<input type="file" accept=".xlsx,.xls,.csv" data-import-cur hidden></label> <span data-import-cur-status></span></div></div>` : ''}
    <div class="actions">
      ${settings.token ? '<button class="btn" value="disconnect">Disconnect</button><span class="spacer"></span>' : ''}
      <button class="btn" data-dismiss>Close</button>
      <button class="btn btn--dark" value="save">Save</button>
    </div>`, async (fd, form, submitter) => {
    if (submitter?.value === 'disconnect') { const { token, ...rest } = settings; saveSettings(rest); toast('Disconnected'); await load(); return; }
    const next = { ...settings, owner: fd.get('owner').trim(), repo: fd.get('repo').trim(), branch: fd.get('branch').trim() || 'main', token: fd.get('token').trim() || settings.token };
    if (!next.token) { toast('Paste a token to connect', true); return false; }
    const prev = settings; settings = next;
    try {
      const r = await api(''); if (!r.ok) throw await ghError(r);
      const repo = await r.json();
      if (repo.permissions && !repo.permissions.push) throw new Error('That token can read but not write this repo');
    } catch (e) { settings = prev; toast(`Couldn't connect: ${e.message}`, true); return false; }
    saveSettings(next); toast(`Connected to ${next.owner}/${next.repo}`); await load();
  });
  const impCur = form.querySelector('[data-import-cur]');
  if (impCur) impCur.addEventListener('change', async () => {
    const st = form.querySelector('[data-import-cur-status]');
    st.textContent = 'Reading…';
    try {
      const r = await importCuriosities(impCur.files[0], form.querySelector('[data-save-covers]').checked, t => { st.textContent = t; });
      st.textContent = `Done: ${r.added} added, ${r.updated} updated${r.saved ? `, ${r.saved} covers saved` : ''}${r.linked ? `, ${r.linked} linked` : ''}.`;
      toast(`Imported ${r.total} curiosities`, false, { label: 'Open', href: '#/curiosities' });
    } catch (e) { st.textContent = ''; toast(e.message, true); }
  });
  const imp = form.querySelector('[data-import]');
  if (imp) imp.addEventListener('change', async () => {
    const st = form.querySelector('[data-import-status]');
    st.textContent = 'Importing…';
    try {
      const r = await importRepository(imp.files[0]);
      st.textContent = `Done: ${r.added} added, ${r.updated} updated, ${r.multiverses} multiverses.`;
      toast(`Imported ${r.total} links into Repository`, false, { label: 'Open', href: '#/repository' });
    } catch (e) { st.textContent = ''; toast(e.message, true); }
  });
}

/* ------------------------------------------------------------------ global events */

document.addEventListener('click', e => {
  const lay = e.target.closest('[data-layout]');
  if (lay) { state.layout = lay.dataset.layout; try { localStorage.setItem(LAYOUT_KEY, state.layout); } catch {} render(); return; }
  const chip = e.target.closest('[data-filter]');
  if (chip) { state.filter = chip.dataset.filter || null; render(); return; }
  const tab = e.target.closest('[data-tab]');
  if (tab) { state.detailTab = tab.dataset.tab; renderBlockModal(parseRoute()); return; }
  const a = e.target.closest('[data-action]');
  if (!a) return;
  const action = a.dataset.action, sec = parseRoute().sec.id;
  if (action === 'new-channel') { e.preventDefault(); channelDialog(null); }
  else if (action === 'edit-channel') { e.preventDefault(); channelDialog(store[sec].channels.find(c => c.id === a.dataset.id)); }
  else if (action === 'close') { e.preventDefault(); closeModal(); }
  else if (action === 'find-cover') { e.preventDefault(); findCoverDialog(openBlockId); }
  else if (action === 'delete-block') {
    e.preventDefault();
    const b = store[sec].blocks.find(x => x.id === openBlockId);
    if (!b || !confirm('Delete this galaxy?')) return;
    closeModal();
    change(sec, d => { d.blocks = d.blocks.filter(x => x.id !== b.id); }, `Delete galaxy ${b.id}`).then(() => {
      const file = b.type === 'image' && !b.remote ? b.src : b.type === 'media' && b.cover && !/^https?:/.test(b.cover) ? b.cover : null;
      if (file) enqueue({ kind: 'media', run: () => ghDelete(file, `Delete ${file}`) }).catch(() => {});
    });
  }
});
$('#settings-btn').addEventListener('click', openSettings);
$('#add-btn').addEventListener('click', addDialog);

document.addEventListener('keydown', e => {
  const small = [...document.querySelectorAll('.modal--small')].pop();
  if (small) { if (e.key === 'Escape') small.remove(); return; }
  if (isEditable(e.target)) { if (e.key === 'Escape') e.target.blur(); return; }
  if (!openBlockId) return;
  if (e.key === 'Escape') closeModal();
  if (e.key === 'ArrowLeft') $('.nav-arrow--prev')?.click();
  if (e.key === 'ArrowRight') $('.nav-arrow--next')?.click();
});
window.addEventListener('beforeunload', e => { if (working || queue.length || state.pending.size) { e.preventDefault(); e.returnValue = ''; } });

render();
load();