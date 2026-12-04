'use strict';
/* ===== Kalem AI — uygulama ===== */
const COVER_COLORS = ['#6c5ce7', '#2f80ed', '#0fa37f', '#f2711c', '#e2467a', '#e5484d', '#f5a524', '#0891b2', '#9333ea', '#334155'];
const COVER_EMOJIS = ['', '📘', '📒', '📝', '✏️', '🎨', '🧮', '🔬', '📐', '🌍', '💡', '🎵', '⚽', '💼', '❤️', '⭐', '🚀', '📷'];
const ACCENTS = { mor: ['#6c5ce7', '#a55eea'], mavi: ['#2f80ed', '#56ccf2'], yesil: ['#0fa37f', '#38d39f'], turuncu: ['#f2711c', '#f7b731'], pembe: ['#e2467a', '#ff8fb1'], kirmizi: ['#e5484d', '#ff8a65'], gece: ['#3b3b98', '#6a89cc'] };
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
function hashPin(p) { let h = 5381; for (const c of 'kalem:' + p) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return 'p' + h.toString(36); }

const App = {
  metas: [],
  saveTimer: null,
  savePromise: null,

  async init() {
    Settings.load();
    if ((Settings.v.cfgVer | 0) < 4) { Settings.v.lowLatency = false; Settings.v.stab = 0; Settings.v.cfgVer = 4; Settings.save(); }
    if (Settings.v.dark && Settings.v.theme === 'light' && !Settings.v.themeMigrated) Settings.v.theme = 'dark';
    Settings.v.themeMigrated = true;
    this.applyTheme();
    try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.applyTheme()); } catch (_) { }
    hydrateIcons();
    if (Settings.v.pin) this.showLock();
    try { await DB.open(); } catch (e) { alert('Depolama açılamadı: ' + e.message); return; }
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (_) { }
    Ed.init();
    this.inited = true;
    Ed.onChange = () => this.markDirty();
    AIPanel.init();
    this.bind();
    await this.refreshLibrary();
    if (Sync.enabled()) { Sync.setState('ok'); Sync.run().catch(() => { }); }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { this.flushSave(); this.hiddenAt = Date.now(); }
      else {
        if (Settings.v.pin && this.hiddenAt && Date.now() - this.hiddenAt > 60000) this.showLock();
        if (Sync.enabled() && Sync.cfg().auto) Sync.run().catch(() => { });
        this.updateGreet();
      }
    });
    window.addEventListener('pagehide', () => this.flushSave());
    window.addEventListener('online', () => Sync.schedule());
    window.__flush = () => { this.flushSave(); return 1; };
    window.__onBack = () => this.onBack();
  },

  bind() {
    $('#btnNewNb').onclick = () => this.newNotebookDlg();
    $('#btnQuickNote').onclick = () => this.createNotebook({ title: 'Not • ' + new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }), color: '#f5a524', emoji: '📝', bg: 'lined', paper: 'white' });
    $('#btnSettings').onclick = () => this.settingsDlg();
    $('#btnSyncNow').onclick = () => {
      if (!Sync.enabled()) { this.settingsDlg('sync'); return; }
      toast('Senkronize ediliyor…');
      Sync.run().then(r => r && toast(`Senkron tamam ✓ (${r.up} gönderildi, ${r.down} alındı)`)).catch(e => toast(e.message, 4000));
    };
    $('#search').addEventListener('input', () => this.renderGrid());

    $('#btnSort').onclick = () => menuDlg('Sırala', [
      { label: 'Son düzenlenen', icon: Settings.v.libSort === 'updated' ? 'check' : 'sort', onClick: () => this.setSort('updated') },
      { label: 'Ada göre (A-Z)', icon: Settings.v.libSort === 'title' ? 'check' : 'sort', onClick: () => this.setSort('title') },
      { label: 'Oluşturma tarihi', icon: Settings.v.libSort === 'created' ? 'check' : 'sort', onClick: () => this.setSort('created') },
    ]);
    $('#btnView').onclick = () => { Settings.v.libView = Settings.v.libView === 'list' ? 'grid' : 'list'; Settings.save(); this.renderGrid(); };
    this.updateGreet();
    if (canPdf()) { $('#btnPdf').classList.remove('hidden'); $('#btnPdf').onclick = () => this.importPdf(null); }
    $('#presentExit').onclick = () => this.togglePresent(false);
    $('#timerPill').onclick = () => this.timerDlg();
    $('#btnBack').onclick = () => this.closeEditor();
    $('#edTitle').onclick = async () => {
      const t = await promptDlg('Defterin adı', Ed.nb.title);
      if (t) { Ed.nb.title = t; $('#edTitle').textContent = t; this.markDirty(); }
    };
    $('#btnAI').onclick = () => this.openAI(false);
    $('#panelShade').onclick = () => this.closeAI();
    $('#btnPages').onclick = () => this.pagesDlg();
    $('#btnMore').onclick = () => this.moreMenu();
    const fromGallery = async () => {
      const f = await pickFile($('#fileImage'));
      if (!f) return;
      try { await Ed.insertImageFile(f); } catch (e) { toast(e.message); }
    };
    $('#btnImage').onclick = () => {
      if (!canCamera()) { menuDlg('Resim ekle', [{ label: 'Galeriden seç', icon: 'image', onClick: fromGallery }, { label: 'Resmi sayfa arka planı yap', icon: 'bg', onClick: () => this.setPageBgFromFile() }]); return; }
      menuDlg('Resim ekle', [
        { label: 'Galeriden seç', icon: 'image', onClick: fromGallery },
        { label: 'Resmi sayfa arka planı yap', icon: 'bg', onClick: () => this.setPageBgFromFile() },
        { label: 'Fotoğraf çek', icon: 'cam', onClick: async () => { const src = await takePhoto(); if (src) { try { await Ed.insertImageSrc(src, 560); } catch (e) { toast(e.message); } } } },
      ]);
    };
  },

  /* ---------- kütüphane ---------- */
  async refreshLibrary() {
    this.metas = (await DB.allMeta()).filter(m => !m.deleted).sort((a, b) => b.updatedAt - a.updatedAt);
    this.renderGrid();
  },
  filter: 'all',
  setSort(k) { Settings.v.libSort = k; Settings.save(); this.renderGrid(); },
  folders() { return [...new Set(this.metas.map(m => m.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr')); },
  renderFilters() {
    const box = $('#libFilter'); box.innerHTML = '';
    const fs = this.folders();
    if (this.filter.startsWith('f:') && !fs.includes(this.filter.slice(2))) this.filter = 'all';
    const chip = (f, label, ic) => h('button', { class: this.filter === f ? 'active' : '', onclick: () => { this.filter = f; this.renderGrid(); } }, ic ? h('span', { html: icon(ic) }) : null, label);
    box.append(chip('all', 'Tümü'), chip('fav', 'Favoriler', 'star'), ...fs.map(f => chip('f:' + f, f, 'folder')));
  },
  moveToFolderDlg(m) {
    const fs = this.folders();
    menuDlg('Klasöre taşı', [
      { label: 'Yeni klasör…', icon: 'plus', onClick: async () => { const n = await promptDlg('Klasör adı', '', 'ör. Okul, Kişisel'); if (n) this.updateNb(m.id, nb => { nb.folder = n; }, true); } },
      ...fs.filter(f => f !== m.folder).map(f => ({ label: f, icon: 'folder', onClick: () => this.updateNb(m.id, nb => { nb.folder = f; }, true) })),
      m.folder ? { label: 'Klasörden çıkar', icon: 'close', onClick: () => this.updateNb(m.id, nb => { nb.folder = ''; }, true) } : null,
    ]);
  },
  updateGreet() {
    const hr = new Date().getHours();
    const g = hr >= 5 && hr < 12 ? 'Günaydın ☀️' : hr < 17 ? 'İyi günler 👋' : hr < 22 ? 'İyi akşamlar 🌆' : 'İyi geceler 🌙';
    $('#greet').textContent = g + ' • ' + new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
  },
  renderGrid() {
    const q = $('#search').value.trim().toLocaleLowerCase('tr');
    let list = this.metas.filter(m => !q || (m.title || '').toLocaleLowerCase('tr').includes(q) || (m.text || '').toLocaleLowerCase('tr').includes(q));
    if (this.filter === 'fav') list = list.filter(m => m.fav);
    else if (this.filter.startsWith('f:')) list = list.filter(m => m.folder === this.filter.slice(2));
    this.renderFilters();
    const so = Settings.v.libSort;
    list.sort(so === 'title' ? (a, b) => (a.title || '').localeCompare(b.title || '', 'tr') : so === 'created' ? (a, b) => (b.createdAt || 0) - (a.createdAt || 0) : (a, b) => (b.fav - a.fav) || (b.updatedAt - a.updatedAt));
    const grid = $('#nbGrid'); grid.innerHTML = '';
    const isList = Settings.v.libView === 'list';
    grid.classList.toggle('list', isList);
    $('#btnView').innerHTML = icon(isList ? 'grid' : 'list');
    $('#emptyLib').classList.toggle('hidden', this.metas.length > 0);
    $('#libCount').textContent = this.metas.length ? `${this.metas.length} defter` + (q || this.filter === 'fav' ? ` • ${list.length} gösteriliyor` : '') : '';
    if (this.metas.length && !q && this.filter === 'all') {
      grid.append(h('div', { class: 'nb-card nb-new', onclick: () => this.newNotebookDlg() },
        h('div', { class: 'nb-cover' }, h('span', { html: icon('plus') }), 'Yeni defter'), h('div', { class: 'nb-meta' }, h('div', null, h('div', { class: 'nb-title' }, ' ')))));
    }
    if (!list.length && this.metas.length) grid.append(h('p', { class: 'note', style: { gridColumn: '1/-1' } }, this.filter === 'fav' ? 'Henüz favori defterin yok. Bir defterin yıldızına dokun ⭐' : q ? 'Sonuç bulunamadı.' : 'Bu klasör boş.'));
    list.forEach((m, i) => {
      const more = h('button', { class: 'nb-more', html: icon('more'), title: 'Seçenekler' });
      more.onclick = e => { e.stopPropagation(); this.nbMenu(m); };
      const star = h('button', { class: 'nb-star' + (m.fav ? ' on' : ''), html: icon('star'), title: 'Favori' });
      star.onclick = e => { e.stopPropagation(); this.updateNb(m.id, nb => { nb.fav = !nb.fav; }, true); };
      const cover = h('div', { class: 'nb-cover' },
        m.thumb ? h('img', { src: m.thumb, alt: '', loading: 'lazy' }) : h('div', { class: 'nb-ph' }, m.emoji ? h('span', { class: 'nb-big-emoji' }, m.emoji) : h('span', { html: icon('book') })),
        m.emoji && m.thumb ? h('div', { class: 'nb-emoji' }, m.emoji) : null,
        isList ? null : star);
      cover.style.setProperty('--c', m.color || '#6c5ce7');
      cover.style.setProperty('--cbg', hexA(m.color || '#6c5ce7', 0.12));
      const card = h('div', { class: 'nb-card', style: { animationDelay: Math.min(i, 12) * 25 + 'ms' } },
        cover,
        h('div', { class: 'nb-meta' }, h('div', null, h('div', { class: 'nb-title' }, (isList && m.emoji ? m.emoji + ' ' : '') + m.title), h('div', { class: 'nb-date' }, `${fmtDate(m.updatedAt)} • ${m.pages || 1} sayfa`)), isList ? star : null, more));
      card.onclick = () => this.openNotebook(m.id);
      let lp; card.addEventListener('pointerdown', () => { lp = setTimeout(() => { lp = null; this.nbMenu(m); }, 600); });
      ['pointerup', 'pointerleave', 'pointercancel', 'pointermove'].forEach(ev => card.addEventListener(ev, e => { if (ev === 'pointermove' && e.pointerType === 'mouse') return; if (lp) { clearTimeout(lp); lp = null; } }));
      card.addEventListener('contextmenu', e => e.preventDefault());
      grid.append(card);
    });
  },
  nbMenu(m) {
    menuDlg(m.title, [
      { label: 'Aç', icon: 'book', onClick: () => this.openNotebook(m.id) },
      { label: 'Adını değiştir', icon: 'rename', onClick: async () => { const t = await promptDlg('Defterin adı', m.title); if (t) this.updateNb(m.id, nb => { nb.title = t; }); } },
      { label: m.fav ? 'Favorilerden çıkar' : 'Favorilere ekle', icon: 'star', onClick: () => this.updateNb(m.id, nb => { nb.fav = !nb.fav; }, true) },
      { label: 'Kapak (renk ve simge)', icon: 'palette', onClick: () => this.coverDlg(m) },
      { label: m.folder ? 'Klasör: ' + m.folder + ' (değiştir)' : 'Klasöre taşı', icon: 'folder', onClick: () => this.moveToFolderDlg(m) },
      { label: 'Çoğalt', icon: 'copy', onClick: async () => { const nb = await DB.getNb(m.id); if (!nb) return; const n = JSON.parse(JSON.stringify(nb)); n.id = uid(); n.title += ' (kopya)'; n.createdAt = n.updatedAt = Date.now(); n.pages.forEach(p => p.id = uid()); await DB.putNb(n); this.refreshLibrary(); Sync.schedule(); toast('Çoğaltıldı'); } },
      { label: 'PDF olarak kaydet', icon: 'download', onClick: async () => { const nb = await DB.getNb(m.id); if (nb) this.exportPdf(nb); } },
      { label: 'Sil', icon: 'trash', danger: true, onClick: async () => {
        if (!await confirmDlg(`“${m.title}” silinsin mi? Bu geri alınamaz.`, 'Sil', true)) return;
        await DB.putNb({ ...m, pages: [], deleted: true, updatedAt: Date.now() }); this.refreshLibrary(); Sync.schedule(); toast('Silindi');
      } },
    ]);
  },
  async updateNb(id, fn, keepTime) { const nb = await DB.getNb(id); if (!nb) return; fn(nb); nb.updatedAt = keepTime ? nb.updatedAt + 1 : Date.now(); await DB.putNb(nb); this.refreshLibrary(); Sync.schedule(); },
  coverPicker(st) {
    const cols = h('div', { class: 'colors' }), ems = h('div', { class: 'emojis' });
    const draw = () => {
      cols.innerHTML = ''; ems.innerHTML = '';
      COVER_COLORS.forEach(c => cols.append(h('button', { class: 'sw' + (c === st.color ? ' active' : ''), style: { background: c }, onclick: () => { st.color = c; draw(); } })));
      COVER_EMOJIS.forEach(e => ems.append(h('button', { class: e === st.emoji ? 'active' : '', onclick: () => { st.emoji = e; draw(); } }, e || '—')));
    };
    draw();
    return [h('div', { class: 'field' }, h('span', null, 'Kapak rengi'), cols), h('div', { class: 'field' }, h('span', null, 'Simge'), ems)];
  },
  coverDlg(m) {
    const st = { color: m.color, emoji: m.emoji || '' };
    openModal({ title: 'Kapak', body: h('div', null, ...this.coverPicker(st)), actions: [{ label: 'Vazgeç' }, { label: 'Kaydet', primary: true, onClick: () => this.updateNb(m.id, nb => { nb.color = st.color; nb.emoji = st.emoji; }, true) }] });
  },
  colorDlg(cur, onPick) {
    const close = openModal({ title: 'Renk seç', body: h('div', { class: 'colors' }, COVER_COLORS.map(c => h('button', { class: 'sw' + (c === cur ? ' active' : ''), style: { background: c }, onclick: () => { close(); onPick(c); } }))) });
  },
  newNotebookDlg() {
    const st = { color: COVER_COLORS[Math.floor(Math.random() * 6)], emoji: '', bg: 'lined', paper: 'white' };
    const name = h('input', { type: 'text', placeholder: 'ör. Matematik, Fikirler, Çizimlerim', value: '' });
    const tpl = this.templatePicker(st);
    openModal({
      title: 'Yeni defter', wide: true,
      body: h('div', null, h('label', { class: 'field' }, h('span', null, 'Adı'), name), ...this.coverPicker(st), h('div', { class: 'field' }, h('span', null, 'Sayfa şablonu'), tpl)),
      actions: [{ label: 'Vazgeç' }, { label: 'Oluştur', primary: true, onClick: () => this.createNotebook({ title: name.value.trim() || 'Adsız defter', ...st }) }],
    });
    setTimeout(() => name.focus(), 80);
  },
  templatePicker(st) {
    const wrap = h('div', null);
    const draw = () => {
      wrap.innerHTML = '';
      const grid = h('div', { class: 'tpl-grid' });
      for (const b of BGS) {
        const c = h('canvas', { width: 120, height: 170 });
        const g = c.getContext('2d'); g.scale(120 / PAGE_W, 170 / PAGE_H); drawPageBg(g, { bg: b.id, paper: st.paper });
        grid.append(h('button', { class: 'tpl' + (b.id === st.bg ? ' active' : ''), onclick: () => { st.bg = b.id; draw(); } }, c, h('span', null, b.name)));
      }
      const papers = h('div', { class: 'seg', style: { marginTop: '10px', width: 'max-content' } },
        [['white', 'Beyaz'], ['cream', 'Krem'], ['dark', 'Koyu']].map(([id, n]) => h('button', { class: id === st.paper ? 'active' : '', onclick: () => { st.paper = id; draw(); } }, n)));
      wrap.append(grid, papers);
    };
    draw();
    return wrap;
  },
  async createNotebook({ title, color, emoji, bg, paper }) {
    const now = Date.now();
    const nb = { id: uid(), title, color, emoji: emoji || '', folder: this.filter.startsWith('f:') ? this.filter.slice(2) : '', createdAt: now, updatedAt: now, lastPage: 0, pages: [{ id: uid(), bg, paper, items: [] }] };
    await DB.putNb(nb);
    await this.refreshLibrary();
    this.openEditorWith(nb);
    Sync.schedule();
  },
  async openNotebook(id) {
    const nb = await DB.getNb(id);
    if (!nb) { toast('Defter bulunamadı'); return; }
    this.openEditorWith(nb);
  },
  openEditorWith(nb) {
    $('#library').classList.remove('active');
    $('#editor').classList.add('active');
    $('#saveState').textContent = '';
    Ed.open(nb);
  },
  async closeEditor() {
    this.closeAI();
    this.togglePresent(false);
    await this.flushSave();
    Ed.close();
    $('#editor').classList.remove('active');
    $('#library').classList.add('active');
    this.refreshLibrary();
  },

  /* ---------- kaydetme ---------- */
  markDirty() {
    if (!Ed.nb) return;
    Ed.nb.updatedAt = Date.now();
    this.dirtyNb = Ed.nb;
    $('#saveState').textContent = 'Kaydediliyor…';
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flushSave(), 700);
  },
  async flushSave() {
    clearTimeout(this.saveTimer);
    if (this.savePromise) await this.savePromise;
    const nb = this.dirtyNb;
    if (!nb) return;
    this.dirtyNb = null;
    this.savePromise = (async () => {
      try {
        try { nb.thumb = await makeThumb(nb.pages[0]); } catch (_) { }
        await DB.putNb(nb);
        if (Ed.nb === nb) $('#saveState').textContent = 'Kaydedildi ✓';
        Sync.schedule();
      } catch (e) {
        this.dirtyNb = this.dirtyNb || nb;
        $('#saveState').textContent = 'Kaydedilemedi!';
        toast('Kaydedilemedi: ' + e.message, 4000);
      }
    })();
    await this.savePromise; this.savePromise = null;
  },
  onRemoteChange(id, nb) {
    if (Ed.nb && Ed.nb.id === id && !this.dirtyNb) {
      if (!nb) { toast('Bu defter başka cihazda silindi'); this.closeEditor(); }
      else { Ed.reload(nb); toast('Defter başka cihazdan güncellendi'); }
    }
  },
  onSyncState() {
    const el = $('#syncStatus');
    if (el) this.renderSyncStatus(el);
  },

  /* ---------- tema ---------- */
  applyTheme() {
    const S = Settings.v;
    const dark = S.theme === 'dark' || (S.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.body.classList.toggle('dark', dark);
    const [a, b] = ACCENTS[S.accent] || ACCENTS.mor;
    const r = document.documentElement.style;
    r.setProperty('--accent', dark ? b : a); r.setProperty('--accent-2', dark ? a : b);
    r.setProperty('--accent-soft', hexA(dark ? b : a, dark ? 0.2 : 0.13));
    try { window.AndroidBridge && AndroidBridge.setDark && AndroidBridge.setDark(dark); } catch (_) { }
    const mt = document.querySelector('meta[name=theme-color]'); if (mt) mt.content = dark ? '#0e0f13' : '#f5f5f8';
    if (this.inited) Ed.refreshTheme();
  },
  /* ---------- PIN kilidi ---------- */
  showLock(setup) {
    const el = $('#lock'); el.classList.remove('hidden'); el.innerHTML = '';
    let code = '', first = null;
    const title = h('h2', null, setup ? 'Yeni PIN belirle' : 'Kalem AI kilitli');
    const sub = h('p', { style: { margin: '-8px 0 0', opacity: .85 } }, setup ? '4 haneli bir şifre gir' : 'PIN kodunu gir');
    const dots = h('div', { class: 'dots' }, [0, 1, 2, 3].map(() => h('i')));
    const upd = () => $$('i', dots).forEach((d, i) => d.classList.toggle('f', i < code.length));
    const done = () => {
      if (setup) {
        if (first == null) { first = code; code = ''; title.textContent = 'PIN’i tekrar gir'; upd(); return; }
        if (first === code) { Settings.v.pin = hashPin(code); Settings.save(); el.classList.add('hidden'); toast('PIN kilidi açıldı 🔒'); setup(true); return; }
        first = null; code = ''; title.textContent = 'Eşleşmedi, yeniden belirle'; el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 400); upd(); return;
      }
      if (hashPin(code) === Settings.v.pin) { el.classList.add('hidden'); el.innerHTML = ''; return; }
      code = ''; el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 400); upd();
    };
    const press = k => { if (k === '⌫') code = code.slice(0, -1); else if (k === '×') { if (setup) { el.classList.add('hidden'); setup(false); } return; } else if (code.length < 4) code += k; upd(); if (code.length === 4) setTimeout(done, 120); };
    const pad = h('div', { class: 'pad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', setup ? '×' : '', '0', '⌫'].map(k => k ? h('button', { onclick: () => press(k) }, k) : h('span')));
    el.append(h('div', { class: 'setup-ico', style: { background: 'rgba(255,255,255,.2)' }, html: icon('lock') }), title, sub, dots, pad);
  },

  /* ---------- AI paneli ---------- */
  openAI(useSel) {
    AIPanel.open(useSel);
    $('#aiPanel').classList.add('open'); $('#aiPanel').setAttribute('aria-hidden', 'false');
    $('#panelShade').classList.add('on');
  },
  closeAI() { $('#aiPanel').classList.remove('open'); $('#aiPanel').setAttribute('aria-hidden', 'true'); $('#panelShade').classList.remove('on'); },
  aiOpen() { return $('#aiPanel').classList.contains('open'); },

  /* ---------- sayfalar ---------- */
  pagesDlg() {
    const nb = Ed.nb;
    const grid = h('div', { class: 'pages-grid' });
    let close, onlyBm = false;
    const bmToggle = h('label', { class: 'chk', style: { marginBottom: '12px' } }, h('input', { type: 'checkbox', onchange: e => { onlyBm = e.target.checked; render(); } }), '🔖 Sadece yer imli sayfalar');
    const render = () => {
      grid.innerHTML = '';
      nb.pages.forEach((pg, i) => {
        if (onlyBm && !pg.bm) return;
        const c = h('canvas', { width: 150, height: 212 });
        renderPageCanvas(pg, 0.15).then(src => c.getContext('2d').drawImage(src, 0, 0, 150, 212));
        const th = h('div', { class: 'pg-thumb' + (i === Ed.pi ? ' cur' : '') }, c, pg.bm ? h('span', { class: 'pg-bm', html: icon('bookmark') }) : null);
        th.onclick = () => { close(); Ed.goPage(i, true); };
        const mv = (d) => { const j = i + d; if (j < 0 || j >= nb.pages.length) return; const [p] = nb.pages.splice(i, 1); nb.pages.splice(j, 0, p); if (Ed.pi === i) Ed.pi = j; else if (Ed.pi === j) Ed.pi = i; this.markDirty(); Ed.updatePageInfo(); render(); };
        grid.append(h('div', { class: 'pg-card' }, th, h('div', { class: 'pg-tools' },
          h('button', { title: 'Sola taşı', html: icon('chev-left'), onclick: () => mv(-1) }),
          h('span', null, String(i + 1)),
          h('button', { title: 'Sağa taşı', html: icon('chev-right'), onclick: () => mv(1) }),
          h('button', { title: 'Yer imi', class: pg.bm ? 'on' : '', html: icon('bookmark'), onclick: () => { pg.bm = !pg.bm; this.markDirty(); render(); } }),
          h('button', { title: 'Çoğalt', html: icon('copy'), onclick: () => { const cp = JSON.parse(JSON.stringify(pg)); cp.id = uid(); cp.items.forEach(it => it.id = uid()); nb.pages.splice(i + 1, 0, cp); this.markDirty(); Ed.updatePageInfo(); render(); } }),
          h('button', {
            title: 'Sil', html: icon('trash'), onclick: async () => {
              if (nb.pages.length === 1) { toast('Son sayfa silinemez'); return; }
              if (pg.items.length && !await confirmDlg(`${i + 1}. sayfa silinsin mi?`, 'Sil', true)) return;
              nb.pages.splice(i, 1); Ed.pi = clamp(Ed.pi >= i ? Ed.pi - 1 : Ed.pi, 0, nb.pages.length - 1);
              this.markDirty(); Ed.updatePageInfo(); Ed.requestRender(); render();
            },
          }))));
      });
    };
    render();
    close = openModal({
      title: 'Sayfalar', wide: true, body: h('div', null, bmToggle, grid),
      actions: [{ label: 'Sayfa ekle', primary: true, onClick: () => { Ed.addPage(nb.pages.length); } }],
      onClose: () => { Ed.goPage(clamp(Ed.pi, 0, nb.pages.length - 1), true); },
    });
  },
  bgDlg() {
    const pg = Ed.page();
    const st = { bg: pg.bg || 'blank', paper: pg.paper || 'white' };
    const tpl = this.templatePicker(st);
    const apply = all => { (all ? Ed.nb.pages : [pg]).forEach(p => { p.bg = st.bg; p.paper = st.paper; }); this.markDirty(); Ed.requestRender(); };
    const acts = [{ label: 'Tüm sayfalara', onClick: () => apply(true) }, { label: 'Bu sayfaya', primary: true, onClick: () => apply(false) }];
    if (pg.bgImg) acts.unshift({ label: 'Arka plan resmini kaldır', cls: 'danger', onClick: () => { delete pg.bgImg; this.markDirty(); Ed.requestRender(); } });
    openModal({ title: 'Sayfa arka planı', body: tpl, actions: acts });
  },
  moreMenu() {
    const canShare = !!(window.AndroidBridge && AndroidBridge.share) || !!navigator.canShare;
    menuDlg('Diğer', [
      Ed.clip ? { label: 'Yapıştır', icon: 'paste', onClick: () => Ed.paste() } : null,
      { label: Ed.page().bm ? 'Yer iminden çıkar' : 'Bu sayfaya yer imi koy', icon: 'bookmark', onClick: () => { Ed.page().bm = !Ed.page().bm; this.markDirty(); toast(Ed.page().bm ? 'Yer imi eklendi 🔖' : 'Yer imi kaldırıldı'); } },
      { label: 'Sunum modu (yayın için)', icon: 'present', onClick: () => this.togglePresent(true) },
      { label: 'Çıkartma ekle', icon: 'smile', onClick: () => this.stickerDlg() },
      { label: 'Yapışkan not ekle', icon: 'sticky', onClick: () => Ed.addSticky() },
      { label: 'Odak sayacı', icon: 'timer', onClick: () => this.timerDlg() },
      { label: 'Sayfadaki el yazısını yazıya çevir (AI)', icon: 'ocr', onClick: () => Ed.pageToText() },
      canPdf() ? { label: 'Bu deftere PDF ekle', icon: 'pdf', onClick: () => this.importPdf(Ed.nb) } : null,
      canDictate() ? { label: 'Sesle yazı ekle', icon: 'mic', onClick: () => Ed.dictateText() } : null,
      { label: 'Sayfa arka planı', icon: 'bg', onClick: () => this.bgDlg() },
      canShare ? { label: 'Bu sayfayı paylaş (resim)', icon: 'share', onClick: () => this.exportPng(true) } : null,
      canShare ? { label: 'Defteri paylaş (PDF)', icon: 'share', onClick: () => this.exportPdf(Ed.nb, true) } : null,
      { label: 'Bu sayfayı resim (PNG) olarak kaydet', icon: 'image', onClick: () => this.exportPng() },
      { label: 'Defteri PDF olarak kaydet', icon: 'file', onClick: () => this.exportPdf(Ed.nb) },
      { label: 'Ekrana sığdır', icon: 'fit', onClick: () => Ed.fitPage() },
      { label: this.full ? 'Tam ekrandan çık' : 'Tam ekran', icon: 'full', onClick: () => this.toggleFull() },
      { label: 'Sayfayı temizle', icon: 'broom', danger: true, onClick: () => Ed.clearPage() },
      { label: 'Ayarlar', icon: 'settings', onClick: () => this.settingsDlg() },
    ]);
  },
  /* ---------- sunum modu ---------- */
  togglePresent(on) {
    const was = document.body.classList.contains('present');
    if (on === was) return;
    document.body.classList.toggle('present', on);
    if (on) { this._prevTool = Ed.tool; Ed.clearSel(); Ed.setTool('laser', true); toast('Sunum modu: lazerle göster • çıkmak için ✕'); }
    else if (this._prevTool) Ed.setTool(this._prevTool, true);
    if (window.AndroidBridge && AndroidBridge.setFullscreen) AndroidBridge.setFullscreen(on || !!this.full);
    setTimeout(() => Ed.fitPage(), 60);
  },
  /* ---------- çıkartmalar ---------- */
  stickerDlg() {
    const CATS = {
      'Yüzler': '😀 😂 🥰 😎 🤩 😇 🤔 😴 😭 😡 🥳 🤯 😱 🙄 🤗 😋 👍 👏 🙏 💪',
      'Okul': '📚 ✏️ 📐 📏 🧮 🔬 🧪 🌍 🎓 📝 📌 📎 🗓️ ⏰ 💡 🧠 ✅ ❌ ❗ ❓',
      'Hayvanlar': '🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐨 🦁 🐯 🐮 🐷 🐸 🐵 🐔 🐧 🦄 🐝 🦋 🐢',
      'Kutlama': '🎉 🎊 🎈 🎁 🎂 🏆 🥇 ⭐ 🌟 ✨ 🔥 💯 ❤️ 💜 💙 💚 🧡 💛 🌈 ☀️',
      'Doğa': '🌸 🌻 🌹 🍀 🌳 🌵 🍁 🌊 ⛰️ 🌙 ☁️ ⛄ 🍎 🍓 🍉 🍕 🍔 ☕ 🧁 🍫',
    };
    const body = h('div', null);
    let close;
    for (const [name, list] of Object.entries(CATS)) {
      body.append(h('div', { class: 'note', style: { fontWeight: 700, margin: '10px 0 6px' } }, name),
        h('div', { class: 'emojis' }, list.split(' ').map(e => h('button', { onclick: async () => { close(); await Ed.insertImageSrc(emojiPng(e), 150); } }, e))));
    }
    close = openModal({ title: 'Çıkartma ekle', body, wide: true });
  },
  /* ---------- odak sayacı ---------- */
  timerDlg() {
    const items = [25, 45, 60, 10, 5].map(m => ({ label: m + ' dakika', icon: 'timer', onClick: () => this.startTimer(m) }));
    if (this.timer) items.unshift({ label: 'Sayacı durdur', icon: 'close', danger: true, onClick: () => this.stopTimer() });
    menuDlg('Odak sayacı', items);
  },
  startTimer(min) {
    this.stopTimer();
    const end = Date.now() + min * 60000;
    const pill = $('#timerPill');
    pill.classList.remove('hidden');
    const tick = () => {
      const left = Math.max(0, end - Date.now()), m = Math.floor(left / 60000), sec = Math.floor(left / 1000) % 60;
      pill.lastChild.textContent = `${m}:${String(sec).padStart(2, '0')}`;
      if (left <= 0) { this.stopTimer(); beep(); try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (_) { } toast('⏰ Süre doldu! Mola zamanı 🎉', 5000); }
    };
    this.timer = setInterval(tick, 1000); tick();
    toast(min + ' dakikalık odak başladı 💪');
  },
  stopTimer() { clearInterval(this.timer); this.timer = null; $('#timerPill').classList.add('hidden'); },
  /* ---------- PDF içe aktarma ---------- */
  importPdf(target) {
    if (!canPdf()) { toast('PDF içe aktarma uygulamada çalışır'); return; }
    const t = h('div', { class: 'note', style: { fontSize: '15px' } }, 'PDF seç…');
    const bar = h('div', { class: 'pbar' }, h('i'));
    let close = null;
    window.__pdfProgress = (i, n) => {
      if (!close) close = openModal({ title: 'PDF içe aktarılıyor', body: h('div', null, t, bar) });
      t.textContent = `Sayfa ${i} / ${n} hazırlanıyor…`; bar.firstChild.style.width = Math.round(i / n * 100) + '%';
    };
    window.__pdfDone = async ok => {
      if (close) close();
      if (!ok) return;
      const n = +AndroidBridge.take('pdf_count') || 0, name = AndroidBridge.take('pdf_name') || 'PDF';
      const pages = [];
      for (let i = 0; i < n; i++) { const src = AndroidBridge.take('pdf_' + i); if (src) pages.push({ id: uid(), bg: 'blank', paper: 'white', bgImg: src, items: [] }); }
      if (!pages.length) { toast('PDF’te sayfa bulunamadı'); return; }
      if (target && Ed.nb === target) {
        target.pages.push(...pages); this.markDirty(); Ed.updatePageInfo(); Ed.goPage(target.pages.length - pages.length, true);
        toast(pages.length + ' sayfa eklendi ✓');
      } else {
        const now = Date.now();
        const nb = { id: uid(), title: name, color: '#e5484d', emoji: '📄', createdAt: now, updatedAt: now, lastPage: 0, pages };
        try { nb.thumb = await makeThumb(pages[0]); } catch (_) { }
        await DB.putNb(nb); await this.refreshLibrary(); this.openEditorWith(nb); Sync.schedule();
        toast(pages.length + ' sayfalık PDF açıldı — üstüne yazabilirsin ✍️', 4000);
      }
    };
    AndroidBridge.importPdf();
  },
  async setPageBgFromFile() {
    const f = await pickFile($('#fileImage'));
    if (!f) return;
    const url = await readAsDataURL(f), img = await loadImg(url);
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    Ed.page().bgImg = c.toDataURL('image/jpeg', 0.85); Ed.page().bg = 'blank';
    this.markDirty(); Ed.requestRender(); toast('Resim sayfa arka planı yapıldı');
  },
  toggleFull() {
    this.full = !this.full;
    if (window.AndroidBridge && AndroidBridge.setFullscreen) AndroidBridge.setFullscreen(this.full);
    else if (this.full) { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => { }); }
    else if (document.fullscreenElement) document.exitFullscreen();
  },
  async exportPng(share) {
    toast('Hazırlanıyor…');
    const c = await renderPageCanvas(Ed.page(), 2, true);
    const blob = await canvasBlob(c, 'image/png');
    const name = safeName(Ed.nb.title) + '-sayfa' + (Ed.pi + 1) + '.png';
    if (share) await shareFile(blob, name); else await saveFile(blob, name);
  },
  async exportPdf(nb, share) {
    await this.flushSave();
    const t = h('div', { class: 'note' }, 'Hazırlanıyor…');
    const close = openModal({ title: 'PDF', body: t });
    try {
      const blob = await buildPdf(nb.pages, (i, n) => { t.textContent = `Sayfa ${i} / ${n} hazırlanıyor…`; });
      close();
      if (share) await shareFile(blob, safeName(nb.title) + '.pdf'); else await saveFile(blob, safeName(nb.title) + '.pdf');
    } catch (e) { close(); toast('PDF oluşturulamadı: ' + e.message, 4000); }
  },

  /* ---------- ayarlar ---------- */
  settingsDlg(focus) {
    const S = Settings.v;
    const sw = (label, get, set, note) => {
      const c = h('input', { type: 'checkbox' }); c.checked = get(); c.onchange = () => { set(c.checked); Settings.save(); };
      return h('label', { class: 'switch' }, h('div', null, label, note ? h('div', { class: 'note' }, note) : null), c);
    };
    // kalem
    const penSel = h('select', null, [['auto', 'Otomatik (kalem görülünce açılır)'], ['on', 'Her zaman açık'], ['off', 'Kapalı (parmakla da çiz)']].map(([v, n]) => h('option', { value: v }, n)));
    penSel.value = S.penMode; penSel.onchange = () => { S.penMode = penSel.value; Settings.save(); Ed.updatePenPill(); };
    const penBtnSel = h('select', null, [['eraser', 'Silgi (basılı tutunca)'], ['lasso', 'Seçim (kement)'], ['hl', 'Fosforlu kalem'], ['none', 'Hiçbir şey']].map(([v, n]) => h('option', { value: v }, n)));
    penBtnSel.value = S.penButton || 'eraser'; penBtnSel.onchange = () => { S.penButton = penBtnSel.value; Settings.save(); };
    const pressSel = h('select', null, [['high', 'Yüksek (hafif dokunuşta da kalın)'], ['mid', 'Normal'], ['low', 'Düşük (kalınlık için bastırmak gerekir)'], ['off', 'Kapalı (hep aynı kalınlık)']].map(([v, n]) => h('option', { value: v }, n)));
    pressSel.value = S.pressure || 'mid'; pressSel.onchange = () => { S.pressure = pressSel.value; Settings.save(); };
    const fingerSel = h('select', null, [['pan', 'Sayfayı kaydır'], ['erase', 'Sil (kaydırmak için iki parmak)']].map(([v, n]) => h('option', { value: v }, n)));
    fingerSel.value = S.fingerAction || 'pan'; fingerSel.onchange = () => { S.fingerAction = fingerSel.value; Settings.save(); };
    const stabSel = h('select', null, [['0', 'Kapalı'], ['1', 'Hafif'], ['2', 'Orta'], ['3', 'Güçlü']].map(([v, n]) => h('option', { value: v }, n)));
    stabSel.value = String(S.stab == null ? 1 : S.stab); stabSel.onchange = () => { S.stab = +stabSel.value; Settings.save(); };
    // yapay zekâ
    const prov = h('select', null, h('option', { value: 'gemini' }, 'Google Gemini (ücretsiz anahtar)'), h('option', { value: 'claude' }, 'Anthropic Claude'));
    prov.value = S.ai.provider;
    const key = h('input', { type: 'password', placeholder: 'API anahtarı', autocomplete: 'off' });
    const model = h('input', { type: 'text', placeholder: 'Otomatik' });
    const aiSt = h('div', { class: 'status hidden' });
    const keyLink = h('a', { href: '#' });
    const fillAI = () => {
      const p = prov.value;
      key.value = S.ai.keys[p] || '';
      const m = S.ai.model[p] || '';
      model.value = m.startsWith('auto:') ? '' : m;
      model.placeholder = m.startsWith('auto:') ? 'Otomatik (' + m.slice(5) + ')' : 'Otomatik';
      keyLink.textContent = p === 'gemini' ? 'Ücretsiz Gemini anahtarı al →' : 'Claude anahtarı al →';
      keyLink.onclick = e => { e.preventDefault(); openUrl(p === 'gemini' ? 'https://aistudio.google.com/apikey' : 'https://console.anthropic.com/settings/keys'); };
    };
    fillAI();
    prov.onchange = () => { S.ai.provider = prov.value; Settings.save(); fillAI(); };
    key.onchange = () => { S.ai.keys[prov.value] = key.value.replace(/\s+/g, ''); S.ai.model[prov.value] = model.value.trim(); Settings.save(); AI._cands = null; };
    model.onchange = () => { S.ai.model[prov.value] = model.value.trim(); Settings.save(); };
    const test = h('button', { class: 'btn small' }, 'Test et');
    test.onclick = async () => {
      S.ai.keys[prov.value] = key.value.replace(/\s+/g, ''); S.ai.model[prov.value] = model.value.trim(); Settings.save();
      AI._cands = null;
      aiSt.className = 'status'; aiSt.textContent = 'Deneniyor…';
      AI.onProgress = t => { aiSt.className = 'status'; aiSt.textContent = t; };
      test.disabled = true;
      try { const t = await AI.ask({ prompt: 'Sadece "Hazırım!" yaz.' }); aiSt.className = 'status ok'; aiSt.textContent = '✓ ' + t.slice(0, 80) + ' — ' + AI.lastModel + ', ' + (AI.lastMs / 1000).toFixed(1) + ' sn'; fillAI(); }
      catch (e) { aiSt.className = 'status err'; aiSt.textContent = errText(e); }
      finally { AI.onProgress = null; test.disabled = false; }
    };
    // görünüm
    const themeSeg = h('div', { class: 'seg', style: { width: 'max-content' } });
    const drawTheme = () => { themeSeg.innerHTML = ''; [['light', 'Açık', 'sun'], ['dark', 'Koyu', 'moon'], ['system', 'Sistem', 'settings']].forEach(([k, n, ic]) => themeSeg.append(h('button', { class: S.theme === k ? 'active' : '', onclick: () => { S.theme = k; Settings.save(); this.applyTheme(); drawTheme(); } }, h('span', { html: icon(ic) }), n))); };
    drawTheme();
    const accentRow = h('div', { class: 'accents' });
    const drawAcc = () => { accentRow.innerHTML = ''; Object.entries(ACCENTS).forEach(([k, [a, b]]) => accentRow.append(h('button', { class: S.accent === k ? 'active' : '', title: k, style: { background: `linear-gradient(135deg,${a},${b})` }, onclick: () => { S.accent = k; Settings.save(); this.applyTheme(); drawAcc(); } }))); };
    drawAcc();
    const pinRow = h('div', { class: 'row' });
    const drawPin = () => {
      pinRow.innerHTML = '';
      if (S.pin) pinRow.append(h('span', { class: 'status ok', style: { margin: 0 } }, '🔒 PIN kilidi açık'), h('button', { class: 'btn small', onclick: async () => { if (await confirmDlg('PIN kilidi kaldırılsın mı?', 'Kaldır', true)) { S.pin = ''; Settings.save(); drawPin(); } } }, 'Kaldır'));
      else pinRow.append(h('button', { class: 'btn small primary', onclick: () => this.showLock(() => drawPin()) }, h('span', { html: icon('lock') }), 'PIN belirle'));
    };
    drawPin();
    // senkron
    const syncBox = h('div', { id: 'syncBox' });
    const drawSync = () => {
      syncBox.innerHTML = '';
      if (Sync.enabled()) {
        const stEl = h('div', { class: 'status', id: 'syncStatus' });
        this.renderSyncStatus(stEl);
        syncBox.append(
          h('p', { class: 'note' }, 'Bağlı: ', h('b', null, S.sync.owner + '/' + S.sync.repo), ' (gizli depo). Defterlerin her değişiklikten sonra otomatik yedeklenir; aynı anahtarı başka cihaza girersen defterlerin oraya da gelir.'),
          sw('Otomatik senkron', () => S.sync.auto, v => { S.sync.auto = v; }),
          h('div', { class: 'row' },
            h('button', { class: 'btn small primary', onclick: () => { Sync.run().then(r => r && toast(`Senkron tamam ✓ (${r.up} gönderildi, ${r.down} alındı)`)).catch(e => toast(e.message, 4000)); } }, 'Şimdi senkronize et'),
            h('button', { class: 'btn small', onclick: async () => { if (await confirmDlg('Senkron kapatılsın mı? (Defterlerin bu cihazda kalır)', 'Kapat')) { Sync.disconnect(); drawSync(); } } }, 'Bağlantıyı kes')),
          stEl);
      } else {
        const tok = h('input', { type: 'password', placeholder: 'ghp_… ile başlayan anahtar', autocomplete: 'off' });
        const repo = h('input', { type: 'text', value: S.sync.repo || 'kalem-ai-notlarim' });
        const st = h('div', { class: 'status hidden' });
        const go = h('button', { class: 'btn small primary' }, 'Bağlan');
        go.onclick = async () => {
          if (!tok.value.trim()) { st.className = 'status err'; st.textContent = 'Önce anahtarı yapıştır.'; return; }
          st.className = 'status'; st.textContent = 'Bağlanıyor…'; go.disabled = true;
          try {
            const who = await Sync.connect(tok.value, repo.value);
            st.className = 'status ok'; st.textContent = 'Bağlandı: ' + who + ' ✓ İlk senkron başlıyor…';
            Sync.setState('ok');
            await Sync.run();
            drawSync();
          } catch (e) { st.className = 'status err'; st.textContent = e.message; S.sync.token = ''; S.sync.owner = ''; Settings.save(); }
          go.disabled = false;
        };
        syncBox.append(
          h('p', { class: 'note' }, 'Defterlerin GitHub hesabındaki ', h('b', null, 'gizli'), ' bir depoda saklanır; telefon, tablet veya bilgisayar fark etmez, her yerde aynı defterler. Bir kerelik kurulum:'),
          h('ol', { class: 'note', style: { paddingLeft: '20px' } },
            h('li', null, h('a', { href: '#', onclick: e => { e.preventDefault(); openUrl('https://github.com/settings/tokens/new?scopes=repo&description=Kalem%20AI%20senkron'); } }, 'Bu bağlantıyı aç'), ' (GitHub’a giriş yap).'),
            h('li', null, '“Expiration” kısmından ', h('b', null, 'No expiration'), ' seç, en alttaki ', h('b', null, 'Generate token'), ' düğmesine bas.'),
            h('li', null, 'Çıkan anahtarı kopyala, aşağıya yapıştır, ', h('b', null, 'Bağlan'), '’a bas.')),
          h('label', { class: 'field' }, h('span', null, 'GitHub anahtarı (token)'), tok),
          h('label', { class: 'field' }, h('span', null, 'Depo adı'), repo),
          h('div', { class: 'row' }, go), st);
      }
    };
    drawSync();
    const body = h('div', null,
      h('div', { class: 'set-sec' }, h('h4', { html: icon('pen') + 'Kalem ve dokunma' }),
        h('label', { class: 'field' }, h('span', null, 'Sadece kalemle çiz (avuç içi koruması)'), penSel),
        h('label', { class: 'field' }, h('span', null, 'Kalemin yan tuşu'), penBtnSel),
        h('p', { class: 'note', style: { marginTop: '-4px' } }, 'Tuşa basılı tutarak sayfaya dokun. Kalemin arka ucu (varsa) her zaman silgidir.'),
        h('label', { class: 'field' }, h('span', null, 'Kalem basınç hassasiyeti'), pressSel),
        h('label', { class: 'field' }, h('span', null, 'Kalem modunda tek parmakla dokununca'), fingerSel),
        h('label', { class: 'field' }, h('span', null, 'Titreme düzeltme (daha düzgün çizgi)'), stabSel),
        sw('İki parmakla dokun = geri al, üç parmak = yinele', () => S.twoFingerUndo, v => { S.twoFingerUndo = v; }),
        sw('Düşük gecikmeli çizim', () => S.lowLatency !== false, v => { S.lowLatency = v; toast('Uygulamayı yeniden açınca geçerli olur'); }, 'Kalem ucunu daha hızlı takip eder. Ekranda titreme olursa kapat.'),
        sw('Basılı tutunca şekli düzelt', () => S.holdShape, v => { S.holdShape = v; }, 'Çizgi, daire, kare çizip sonunda kalemi bir an tut — düzgün şekle dönüşür.')),
      h('div', { class: 'set-sec', id: 'secAI' },
        h('h4', { html: icon('sparkles') + 'Yapay zekâ' }),
        h('label', { class: 'field' }, h('span', null, 'Sağlayıcı'), prov),
        h('label', { class: 'field' }, h('span', null, 'API anahtarı'), key),
        h('p', { class: 'note' }, keyLink),
        h('label', { class: 'field' }, h('span', null, 'Model (boş bırakırsan otomatik seçilir)'), model),
        h('div', { class: 'row' }, test), aiSt),
      h('div', { class: 'set-sec', id: 'secSync' }, h('h4', { html: icon('cloud') + 'Senkronizasyon' }), syncBox),
      h('div', { class: 'set-sec' }, h('h4', { html: icon('moon') + 'Görünüm' }),
        h('div', { class: 'field' }, h('span', null, 'Tema'), themeSeg),
        h('div', { class: 'field' }, h('span', null, 'Vurgu rengi'), accentRow)),
      h('div', { class: 'set-sec' }, h('h4', { html: icon('lock') + 'Güvenlik' }),
        h('p', { class: 'note' }, 'PIN kilidi açılınca uygulama her açılışta (ve 1 dakikadan uzun arka planda kalınca) 4 haneli şifre sorar.'),
        pinRow),
      h('div', { class: 'set-sec' }, h('h4', { html: icon('download') + 'Yedek' }),
        h('p', { class: 'note' }, 'Tüm defterlerini tek dosya olarak kaydet ya da yedekten geri yükle.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: () => this.backup() }, 'Yedekle'),
          h('button', { class: 'btn small', onclick: () => this.restore() }, 'Yedekten yükle'))),
      h('p', { class: 'note', style: { marginTop: '16px', textAlign: 'center' } }, 'Kalem AI ' + APP_VERSION));
    openModal({ title: 'Ayarlar', body, wide: true });
    if (focus === 'sync') setTimeout(() => $('#secSync') && $('#secSync').scrollIntoView({ block: 'start' }), 100);
  },
  renderSyncStatus(el) {
    const s = Sync.state, last = Sync.cfg().last;
    el.className = 'status' + (s === 'err' ? ' err' : s === 'ok' ? ' ok' : '');
    el.textContent = s === 'busy' ? 'Senkronize ediliyor…' : s === 'err' ? 'Hata: ' + Sync.lastError : last ? 'Son senkron: ' + fmtDate(last) : 'Henüz senkron yapılmadı';
  },
  async backup() {
    await this.flushSave();
    const metas = (await DB.allMeta()).filter(m => !m.deleted);
    const nbs = [];
    for (const m of metas) { const nb = await DB.getNb(m.id); if (nb) nbs.push(nb); }
    const blob = new Blob([JSON.stringify({ app: 'kalem-ai', v: 1, date: Date.now(), notebooks: nbs })], { type: 'application/json' });
    await saveFile(blob, 'kalem-ai-yedek-' + new Date().toISOString().slice(0, 10) + '.json');
  },
  async restore() {
    const f = await pickFile($('#fileBackup'));
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j || !Array.isArray(j.notebooks)) throw new Error('Bu bir Kalem AI yedeği değil');
      let n = 0;
      for (const nb of j.notebooks) {
        if (!nb.id || !Array.isArray(nb.pages)) continue;
        const cur = (await DB.allMeta()).find(m => m.id === nb.id);
        if (!cur || cur.updatedAt < nb.updatedAt || cur.deleted) { await DB.putNb({ ...nb, deleted: false, updatedAt: Math.max(nb.updatedAt || 0, cur ? cur.updatedAt + 1 : 0) }); n++; }
      }
      await this.refreshLibrary(); Sync.schedule();
      toast(n + ' defter geri yüklendi ✓');
    } catch (e) { toast('Yedek yüklenemedi: ' + e.message, 4000); }
  },

  /* ---------- geri tuşu ---------- */
  onBack() {
    if (Modals.length) { Modals[Modals.length - 1](); return 1; }
    if (this.aiOpen()) { this.closeAI(); return 1; }
    if ($('#editor').classList.contains('active')) {
      if (document.body.classList.contains('present')) { this.togglePresent(false); return 1; }
      if (Ed.sel) { Ed.clearSel(); return 1; }
      this.closeEditor(); return 1;
    }
    return 0;
  },
};
const canPdf = () => !!(window.AndroidBridge && AndroidBridge.importPdf);
function emojiPng(e) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '200px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif';
  g.fillText(e, 128, 140);
  return c.toDataURL('image/png');
}
function beep() {
  try {
    const A = window.AudioContext || window.webkitAudioContext, ac = new A();
    [0, 0.35, 0.7].forEach(t => { const o = ac.createOscillator(), gn = ac.createGain(); o.frequency.value = 880; o.connect(gn); gn.connect(ac.destination); gn.gain.setValueAtTime(0.25, ac.currentTime + t); gn.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + t + 0.3); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.3); });
  } catch (_) { }
}
const safeName = s => (s || 'defter').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 60) || 'defter';

App.init();
