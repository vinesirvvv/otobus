'use strict';
/* ===== Kalem AI — yardımcılar ===== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const PAGE_W = 1000, PAGE_H = 1414;
const APP_VERSION = '4.0';

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- simgeler ---------- */
const ICONS = {
  'back': '<path d="M15 18l-6-6 6-6"/>',
  'chev-left': '<path d="M15 18l-6-6 6-6"/>',
  'chev-right': '<path d="M9 18l6-6-6-6"/>',
  'undo': '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',
  'redo': '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>',
  'pen': '<path d="M16.5 3.5l4 4L8 20l-5 1 1-5z"/><path d="M14 6l4 4"/>',
  'highlighter': '<path d="M15 3l6 6-8.5 8.5-6-6z"/><path d="M6.5 11.5L4 17l3 3 5.5-2.5"/><path d="M3 21h4"/>',
  'eraser': '<path d="M8.5 20.5L3.5 15.5a1.5 1.5 0 010-2.1L13.4 3.5a1.5 1.5 0 012.1 0l5 5a1.5 1.5 0 010 2.1L11 20.5z"/><path d="M8.5 20.5H20"/><path d="M8 9l7 7"/>',
  'lasso': '<path d="M6.5 17.5C4.2 16.3 3 14.4 3 12c0-4.4 4-8 9-8s9 3.6 9 8-4 8-9 8c-1 0-2-.1-2.8-.4" stroke-dasharray="2.5 2.5"/><circle cx="7" cy="19" r="2"/>',
  'shapes': '<rect x="3" y="12" width="8.5" height="8.5" rx="1.5"/><circle cx="16.5" cy="7.5" r="4.5"/><path d="M14 21l3.5-6 3.5 6z"/>',
  'text': '<path d="M5 7V4.5h14V7"/><path d="M12 4.5V20"/><path d="M9 20h6"/>',
  'laser': '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  'hand': '<path d="M8 13V6a1.5 1.5 0 013 0v5"/><path d="M11 11V4.5a1.5 1.5 0 013 0V11"/><path d="M14 11V6.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-.6a6 6 0 01-4.9-2.6l-2.3-3.3a1.6 1.6 0 012.6-1.8L8 15"/>',
  'image': '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  'sparkles': '<path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="M18.5 14.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/>',
  'pages': '<rect x="8" y="3" width="12" height="15" rx="2"/><path d="M5 7v11.5A2.5 2.5 0 007.5 21H16"/>',
  'more': '<circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/>',
  'plus': '<path d="M12 5v14M5 12h14"/>',
  'trash': '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  'copy': '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/>',
  'close': '<path d="M6 6l12 12M18 6L6 18"/>',
  'settings': '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  'cloud': '<path d="M7 19a5 5 0 01-.7-9.95A6 6 0 0117.7 8 4.5 4.5 0 0117.5 19z"/>',
  'check': '<path d="M5 12.5l4.5 4.5L19 7"/>',
  'search': '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  'download': '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  'upload': '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
  'send': '<path d="M4 12L20 4l-6 16-2.6-6.4z"/><path d="M11.4 13.6L20 4"/>',
  'fit': '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  'line': '<path d="M5 19L19 5"/>',
  'arrow': '<path d="M5 19L19 5"/><path d="M10 5h9v9"/>',
  'rect': '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  'ellipse': '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
  'triangle': '<path d="M12 4.5L21 19.5H3z"/>',
  'star': '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z"/>',
  'book': '<path d="M5 4.5A1.5 1.5 0 016.5 3H19v15H6.5A1.5 1.5 0 005 19.5z"/><path d="M5 19.5A1.5 1.5 0 006.5 21H19v-3"/><path d="M9 7h6"/>',
  'refresh': '<path d="M20 11a8 8 0 00-14.6-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0014.6 4.5L20 16"/><path d="M20 20v-4h-4"/>',
  'palette': '<path d="M12 3a9 9 0 100 18c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.8 0-1 .8-1.6 1.8-1.6H17a4 4 0 004-4C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor"/><circle cx="10" cy="7" r="1.2" fill="currentColor"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor"/>',
  'front': '<rect x="4" y="4" width="10" height="10" rx="1.5"/><rect x="10" y="10" width="10" height="10" rx="1.5" fill="currentColor" fill-opacity=".25"/>',
  'bg': '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16M4 13h16M4 18h16"/>',
  'file': '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/>',
  'moon': '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>',
  'broom': '<path d="M15 3l-5.5 9"/><path d="M6.5 11.5l6 3.5-1.5 5.5c-3-.5-6-2.5-7.5-5z"/>',
  'rename': '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 20h7"/>',
  'cam': '<rect x="3" y="7" width="18" height="13" rx="2.5"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8.5 7l1.5-3h4l1.5 3"/>',
  'github': '<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 00-1.3-3.2 4.2 4.2 0 00-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 00-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 00-.1 3.2A4.6 4.6 0 004 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
  'nib': '<path d="M12 2.5l5.5 7.5L12 21.5 6.5 10z"/><circle cx="12" cy="11.5" r="1.4"/><path d="M12 13v8.5"/>',
  'ball': '<path d="M17.5 3l3.5 3.5L8.5 19 4 20l1-4.5z"/><path d="M15 5.5L18.5 9"/>',
  'brush': '<path d="M20.5 3.5c-3 .8-8.5 5.5-10.5 8.5l2 2c3-2 7.7-7.5 8.5-10.5z"/><path d="M9.5 13.5c-2.6 0-4.5 1.6-4.5 4 0 1.5-.8 2.4-2 3 3.4 1 7.5.4 8.8-2.8"/>',
  'pencil': '<path d="M16.5 3.5l4 4L8 20H4v-4z"/><path d="M14 6l4 4"/><path d="M4 16l4 4" stroke-dasharray="1.5 2"/>',
  'paste': '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 10h6M9 14h6"/>',
  'scissors': '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.6 7.6L20 18M8.6 16.4L20 6"/>',
  'ocr': '<path d="M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2"/><path d="M8 9h8M12 9v7"/>',
  'share': '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
  'full': '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  'mic': '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21M8.5 21h7"/>',
  'rotate': '<path d="M20 12a8 8 0 11-2.6-5.9"/><path d="M20 4v5h-5"/>',
  'sticky': '<path d="M4 4h16v10l-6 6H4z"/><path d="M14 20v-6h6"/>',
  'star': '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z"/>',
  'sort': '<path d="M7 4v16M4 17l3 3 3-3"/><path d="M13 6h7M13 11h5M13 16h3"/>',
  'grid': '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  'list': '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/>',
  'speaker': '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11"/>',
  'lock': '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>',
  'sun': '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  'table': '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15M15 4.5v15"/>',
  'pdf': '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/><path d="M8.5 13.5h7M8.5 17h4.5"/>',
  'present': '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/><circle cx="12" cy="10" r="1.6" fill="currentColor"/>',
  'smile': '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 007 0"/><circle cx="9" cy="10" r="1" fill="currentColor"/><circle cx="15" cy="10" r="1" fill="currentColor"/>',
  'timer': '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V10M9.5 2.5h5M18.5 6.5l1.5-1.5"/>',
  'folder': '<path d="M3.5 7.5A2 2 0 015.5 5.5h4l2 2h7a2 2 0 012 2v8a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/>',
  'bookmark': '<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/>',
  'camera2': '<rect x="3" y="6" width="18" height="13" rx="2.5"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8.5 6l1.5-2.5h4L15.5 6"/>',
  'key': '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
};
function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
}
function hydrateIcons(root = document) {
  $$('[data-icon]', root).forEach(el => { if (!el.firstChild || el.dataset.iconDone !== '1') { el.innerHTML = icon(el.dataset.icon); el.dataset.iconDone = '1'; } });
}

/* ---------- ayarlar ---------- */
const DEFAULT_SETTINGS = {
  penMode: 'auto',        // auto | on | off  (sadece kalemle çizim)
  twoFingerUndo: true,
  holdShape: true,
  penButton: 'eraser',   // eraser | lasso | hl | none  (kalem yan tuşu)
  fingerAction: 'pan',
  pressure: 'mid',       // high | mid | low | off   // kalem modunda tek parmak: pan | erase
  stab: 0,               // titreme düzeltme 0-3 (sadece parmak/fare)
  lowLatency: false,
  dark: false,
  theme: 'light',        // light | dark | system
  accent: 'mor',
  libSort: 'updated',    // updated | title | created
  libView: 'grid',       // grid | list
  pin: '',
  ai: { provider: 'gemini', keys: { gemini: '', claude: '' }, model: { gemini: '', claude: '' } },
  sync: { token: '', repo: 'kalem-ai-notlarim', owner: '', auto: true, last: 0 },
  tools: null,
};
const Settings = {
  v: null,
  load() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem('kalem.settings') || '{}'); } catch (e) { s = {}; }
    this.v = deepMerge(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), s);
    return this.v;
  },
  save() { try { localStorage.setItem('kalem.settings', JSON.stringify(this.v)); } catch (e) { } },
};
function deepMerge(a, b) {
  for (const k in b) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') deepMerge(a[k], b[k]);
    else a[k] = b[k];
  }
  return a;
}

/* ---------- IndexedDB ---------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('kalem-ai', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('nb')) d.createObjectStore('nb', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'id' });
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  _req(store, mode, fn) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction(store, mode);
      const r = fn(tx.objectStore(store));
      tx.oncomplete = () => res(r && r.result);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('abort'));
    });
  },
  allMeta() { return this._req('meta', 'readonly', s => s.getAll()); },
  getNb(id) { return this._req('nb', 'readonly', s => s.get(id)); },
  async putNb(nb) {
    const meta = metaOf(nb);
    await new Promise((res, rej) => {
      const tx = this.db.transaction(['nb', 'meta'], 'readwrite');
      if (nb.deleted) tx.objectStore('nb').delete(nb.id); else tx.objectStore('nb').put(nb);
      tx.objectStore('meta').put(meta);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('Kaydedilemedi (depolama dolu olabilir)'));
    });
    return meta;
  },
};
function metaOf(nb) {
  return {
    id: nb.id, title: nb.title, color: nb.color, createdAt: nb.createdAt, updatedAt: nb.updatedAt,
    deleted: !!nb.deleted, thumb: nb.thumb || '', pages: Array.isArray(nb.pages) ? nb.pages.length : (nb.pages | 0), fav: !!nb.fav, emoji: nb.emoji || '', folder: nb.folder || '',
    text: Array.isArray(nb.pages) ? nb.pages.map(p => (p.items || []).filter(i => i.t === 'x').map(i => i.v).join(' ')).join(' ').slice(0, 6000) : (nb.text || ''),
  };
}

/* ---------- bildirim, pencereler ---------- */
function toast(msg, ms = 2600) {
  const t = h('div', { class: 'toast' }, msg);
  const box = $('#toasts');
  while (box.children.length >= 2) box.firstChild.remove();
  box.append(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 320); }, ms);
}
const Modals = [];
function openModal({ title, body, actions = [], wide = false, onClose }) {
  const back = h('div', { class: 'modal-back' });
  const close = () => { if (!back.isConnected) return; back.remove(); const i = Modals.indexOf(close); if (i >= 0) Modals.splice(i, 1); onClose && onClose(); };
  const foot = actions.length ? h('div', { class: 'modal-foot' }, actions.map(a => {
    const b = h('button', { class: 'btn ' + (a.cls || (a.primary ? 'primary' : '')) }, a.label);
    b.onclick = async () => { const r = a.onClick ? await a.onClick(close) : undefined; if (r !== false && !a.keep) close(); };
    return b;
  })) : null;
  const m = h('div', { class: 'modal' + (wide ? ' wide' : '') },
    h('div', { class: 'modal-head' }, h('h3', null, title || ''), h('button', { class: 'icon-btn', html: icon('close'), onclick: close })),
    h('div', { class: 'modal-body' }, body), foot);
  back.append(m);
  back.addEventListener('pointerdown', e => { if (e.target === back) back._down = true; });
  back.addEventListener('click', e => { if (e.target === back && back._down) close(); back._down = false; });
  $('#modalRoot').append(back);
  hydrateIcons(back);
  Modals.push(close);
  return close;
}
function confirmDlg(msg, okLabel = 'Evet', danger = false) {
  return new Promise(res => {
    let done = false;
    openModal({
      title: 'Emin misin?', body: h('p', { class: 'note', style: { fontSize: '15px', color: 'var(--text)' } }, msg),
      actions: [
        { label: 'Vazgeç', onClick: () => { done = true; res(false); } },
        { label: okLabel, cls: danger ? 'danger' : 'primary', onClick: () => { done = true; res(true); } }],
      onClose: () => { if (!done) res(false); },
    });
  });
}
function promptDlg(title, value = '', placeholder = '') {
  return new Promise(res => {
    let done = false;
    const inp = h('input', { type: 'text', value, placeholder });
    const close = openModal({
      title, body: h('label', { class: 'field' }, inp),
      actions: [
        { label: 'Vazgeç', onClick: () => { done = true; res(null); } },
        { label: 'Tamam', primary: true, onClick: () => { done = true; res(inp.value.trim()); } }],
      onClose: () => { if (!done) res(null); },
    });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { done = true; res(inp.value.trim()); close(); } });
    setTimeout(() => { inp.focus(); inp.select(); }, 60);
  });
}
function menuDlg(title, items) {
  const close = openModal({
    title, body: h('div', { class: 'menu' }, items.filter(Boolean).map(it =>
      h('button', { class: it.danger ? 'danger' : '', onclick: () => { close(); it.onClick(); } },
        h('span', { html: icon(it.icon || 'check') }), it.label))),
  });
  return close;
}

/* ---------- dosya kaydetme ---------- */
function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => { const s = r.result; res(s.slice(s.indexOf(',') + 1)); };
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}
async function saveFile(blob, name) {
  if (window.AndroidBridge && AndroidBridge.saveFile) {
    const b64 = await blobToBase64(blob);
    const ok = AndroidBridge.saveFile(b64, name, blob.type || 'application/octet-stream');
    if (!ok) toast('Dosya kaydedilemedi');
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('İndirildi: ' + name);
}
async function shareFile(blob, name) {
  if (window.AndroidBridge && AndroidBridge.share) {
    const b64 = await blobToBase64(blob);
    if (!AndroidBridge.share(b64, name, blob.type || 'application/octet-stream')) toast('Paylaşılamadı');
    return;
  }
  try {
    const f = new File([blob], name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  await saveFile(blob, name);
}
/* ---------- ağ: Android'de yerel istek (CORS yok), web'de fetch; her ikisinde zaman sınırı ---------- */
const _httpWait = new Map(), _streams = new Map();
const hasBridgeHttp = () => !!(window.AndroidBridge && AndroidBridge.http);
window.__httpChunk = id => {
  const s = _streams.get(id);
  let t = '';
  try { t = AndroidBridge.takeChunks(id); } catch (_) { }
  if (!s || !t) return;
  for (const line of t.split('\n')) if (line) { try { s.onData(line); } catch (e) { console.warn(e); } }
};
window.__httpDone = (id, status) => {
  if (_streams.has(id)) window.__httpChunk(id);
  _streams.delete(id);
  const w = _httpWait.get(id);
  let text = '';
  try { text = AndroidBridge.take(id); } catch (_) { }
  if (!w) return;
  _httpWait.delete(id); clearTimeout(w.t);
  w.res({ status, text });
};
function mkResp(status, text) { return { ok: status >= 200 && status < 300, status, text: async () => text, json: async () => JSON.parse(text || '{}') }; }
function timeoutErr() { const e = new TypeError('Zaman aşımı: sunucu yanıt vermedi'); e.timeout = true; return e; }
function cancelErr() { const e = new Error('iptal'); e.cancelled = true; return e; }
async function netFetch(url, opts = {}, timeoutMs = 45000) {
  if (hasBridgeHttp()) {
    const id = uid();
    const p = new Promise((res, rej) => {
      const t = setTimeout(() => { _httpWait.delete(id); rej(timeoutErr()); }, timeoutMs + 8000);
      _httpWait.set(id, { res, rej, t });
    });
    AndroidBridge.http(id, opts.method || 'GET', url, JSON.stringify(opts.headers || {}), opts.body || '', timeoutMs, false);
    const r = await p;
    if (r.status === -1) throw timeoutErr();
    if (r.status === 0) { const n = new TypeError('Ağ hatası: ' + r.text); throw n; }
    return mkResp(r.status, r.text);
  }
  return webFetch(url, opts, timeoutMs);
}
async function webFetch(url, opts, timeoutMs) {
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = ac && setTimeout(() => ac.abort(), timeoutMs);
  try { return await fetch(url, { method: opts.method, headers: opts.headers, body: opts.body, ...(ac ? { signal: ac.signal } : {}) }); }
  catch (e) { if (e && e.name === 'AbortError') throw timeoutErr(); throw e; }
  finally { if (t) clearTimeout(t); }
}
/* Akışlı istek (SSE). onData her "data:" satırı için çağrılır.
   idleMs: bu kadar süre hiç veri gelmezse zaman aşımı. Dönüş: { promise -> {status,text}, cancel() } */
function netStream(url, opts, onData, idleMs = 30000) {
  if (hasBridgeHttp() && AndroidBridge.takeChunks) {
    // önce Android üzerinden; ağ hatası olursa (bir kez) tarayıcıyla dene
    let cur = bridgeStream(url, opts, onData, idleMs), cancelled = false;
    const promise = cur.promise.then(r => r, e => {
      if (cancelled || e.cancelled || e.timeout || e.gotData) throw e;
      cur = webStream(url, opts, onData, idleMs);
      return cur.promise;
    });
    return { promise, cancel() { cancelled = true; cur.cancel(); } };
  }
  return webStream(url, opts, onData, idleMs);
}
function bridgeStream(url, opts, onData, idleMs) {
  const id = uid();
  let got = false;
  const promise = new Promise((res, rej) => {
    const t = setTimeout(() => { _httpWait.delete(id); _streams.delete(id); try { AndroidBridge.cancel(id); } catch (_) { } rej(timeoutErr()); }, idleMs * 4 + 15000);
    _httpWait.set(id, { res, rej, t });
  });
  _streams.set(id, { onData: l => { got = true; onData(l); } });
  AndroidBridge.http(id, opts.method || 'POST', url, JSON.stringify(opts.headers || {}), opts.body || '', idleMs, true);
  return {
    promise: promise.then(r => {
      if (r.status === -1) throw timeoutErr();
      if (r.status === 0) { const e = new TypeError('Ağ hatası: ' + r.text); e.gotData = got; throw e; }
      return r;
    }),
    cancel() {
      try { AndroidBridge.cancel(id); } catch (_) { }
      _streams.delete(id);
      const w = _httpWait.get(id);
      if (w) { clearTimeout(w.t); _httpWait.delete(id); w.rej(cancelErr()); }
    },
  };
}
function webStream(url, opts, onData, idleMs) {
  const ac = new AbortController();
  let idle, cancelled = false;
  const arm = () => { clearTimeout(idle); idle = setTimeout(() => ac.abort(), idleMs); };
  const promise = (async () => {
    arm();
    let r;
    try { r = await fetch(url, { method: opts.method || 'POST', headers: opts.headers, body: opts.body, signal: ac.signal }); }
    catch (e) { clearTimeout(idle); if (cancelled) throw cancelErr(); if (e.name === 'AbortError') throw timeoutErr(); throw e; }
    if (!r.ok || !r.body) { const text = await r.text(); clearTimeout(idle); return { status: r.status, text }; }
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = '';
    try {
      for (; ;) {
        arm();
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let k;
        while ((k = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
          if (line.startsWith('data:')) onData(line.slice(5).trim());
        }
      }
      if (buf.trim().startsWith('data:')) onData(buf.trim().slice(5).trim());
    } catch (e) { if (cancelled) throw cancelErr(); if (e.name === 'AbortError') throw timeoutErr(); throw e; }
    finally { clearTimeout(idle); }
    return { status: r.status, text: '' };
  })();
  return { promise, cancel() { cancelled = true; clearTimeout(idle); ac.abort(); } };
}

/* ---------- sesli okuma ---------- */
function speak(text) {
  const t = String(text || '').replace(/[*#`_>]/g, '').slice(0, 4000);
  if (window.AndroidBridge && AndroidBridge.speak) { AndroidBridge.speak(t); return; }
  if (window.speechSynthesis) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'tr-TR'; speechSynthesis.speak(u); }
  else toast('Sesli okuma bu cihazda yok');
}
function stopSpeak() { if (window.AndroidBridge && AndroidBridge.stopSpeak) AndroidBridge.stopSpeak(); else if (window.speechSynthesis) speechSynthesis.cancel(); }

/* ---------- sesle yazma ve kamera (Android) ---------- */
let _speechRes = null, _photoRes = null;
window.__speechDone = ok => { const r = _speechRes; _speechRes = null; if (!r) return; let t = null; if (ok) try { t = AndroidBridge.take('speech'); } catch (_) { } r(t || null); };
window.__photoDone = ok => { const r = _photoRes; _photoRes = null; if (!r) return; let t = null; if (ok) try { t = AndroidBridge.take('photo'); } catch (_) { } r(t || null); };
const canDictate = () => !!(window.AndroidBridge && AndroidBridge.speech) || !!(window.webkitSpeechRecognition || window.SpeechRecognition);
function dictate() {
  if (window.AndroidBridge && AndroidBridge.speech) return new Promise(res => { _speechRes = res; AndroidBridge.speech(); });
  const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
  if (!SR) { toast('Bu cihazda sesle yazma yok'); return Promise.resolve(null); }
  return new Promise(res => {
    const r = new SR(); r.lang = 'tr-TR'; r.interimResults = false;
    r.onresult = e => res(e.results[0][0].transcript); r.onerror = () => res(null); r.onend = () => setTimeout(() => res(null), 50);
    toast('Dinliyorum… 🎤'); r.start();
  });
}
const canCamera = () => !!(window.AndroidBridge && AndroidBridge.takePhoto);
function takePhoto() { return new Promise(res => { _photoRes = res; AndroidBridge.takePhoto(); }); }

function openUrl(url) {
  if (window.AndroidBridge && AndroidBridge.openUrl) AndroidBridge.openUrl(url);
  else window.open(url, '_blank', 'noopener');
}
function pickFile(input) {
  return new Promise(res => {
    input.value = '';
    input.onchange = () => res(input.files && input.files[0] || null);
    input.click();
  });
}
function readAsDataURL(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
}
function loadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Resim açılamadı')); i.src = src; });
}
function fmtDate(t) {
  const d = new Date(t), now = new Date();
  const same = d.toDateString() === now.toDateString();
  if (same) return 'Bugün ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Dün ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
const debounce = (fn, ms) => { let t; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.cancel = () => clearTimeout(t); return f; };
