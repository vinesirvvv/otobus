'use strict';
/* ===== Kalem AI — GitHub üzerinden senkronizasyon =====
   Defterler kullanıcının kendi GİZLİ GitHub deposunda saklanır:
   index.json  -> { notebooks: { id: { updatedAt, title, deleted } } }
   nb/<id>.json -> defterin tamamı                                         */
const Sync = {
  state: 'off', // off | ok | busy | err
  lastError: '',
  running: null,
  pending: false,
  cfg() { return Settings.v.sync; },
  enabled() { return !!(this.cfg().token && this.cfg().owner && this.cfg().repo); },
  setState(s, err) {
    this.state = s; this.lastError = err || '';
    const d = $('#syncDot'); if (d) d.className = 'sync-dot ' + (s === 'off' ? '' : s);
    App && App.onSyncState && App.onSyncState();
  },
  async api(path, opt = {}) {
    const r = await netFetch('https://api.github.com' + path, {
      method: opt.method, body: opt.body,
      headers: { Authorization: 'Bearer ' + this.cfg().token, Accept: opt.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) },
    }, 60000);
    if (r.status === 404 && opt.allow404) return null;
    if (!r.ok) {
      let m = ''; try { m = (await r.json()).message; } catch (_) { }
      const e = new Error(r.status === 401 ? 'GitHub anahtarı (token) geçersiz ya da süresi dolmuş.' : r.status === 403 ? 'GitHub erişimi reddedildi: ' + m : 'GitHub hatası (' + r.status + '): ' + m);
      e.status = r.status; throw e;
    }
    if (opt.raw) return r.text();
    return r.status === 204 ? null : r.json();
  },
  async connect(token, repo) {
    const c = this.cfg();
    c.token = token.trim(); c.repo = (repo || 'kalem-ai-notlarim').trim();
    const me = await this.api('/user');
    c.owner = me.login;
    const ex = await this.api(`/repos/${c.owner}/${c.repo}`, { allow404: true });
    if (!ex) {
      await this.api('/user/repos', { method: 'POST', body: JSON.stringify({ name: c.repo, private: true, auto_init: true, description: 'Kalem AI defterlerim (otomatik senkron)' }) });
      await new Promise(r => setTimeout(r, 1500));
    } else if (!ex.private) {
      toast('Uyarı: “' + c.repo + '” deposu herkese açık! Gizli bir depo kullanman önerilir.', 5000);
    }
    Settings.save();
    return c.owner;
  },
  disconnect() { const c = this.cfg(); c.token = ''; c.owner = ''; c.last = 0; Settings.save(); this.setState('off'); },

  schedule: debounce(function () { if (Sync.enabled() && Sync.cfg().auto) Sync.run(); }, 15000),
  async run() {
    if (!this.enabled()) return;
    if (this.running) { this.pending = true; return this.running; }
    if (!navigator.onLine) { this.setState('err', 'İnternet yok'); return; }
    this.running = this._run().finally(() => { this.running = null; if (this.pending) { this.pending = false; this.run(); } });
    return this.running;
  },
  async _run() {
    this.setState('busy');
    const c = this.cfg(), base = `/repos/${c.owner}/${c.repo}/contents`;
    try {
      await App.flushSave();
      const idxFile = await this.api(base + '/index.json', { allow404: true });
      const remote = idxFile ? JSON.parse(b64ToUtf8(idxFile.content)) : { notebooks: {} };
      const rn = remote.notebooks || (remote.notebooks = {});
      const listing = await this.api(base + '/nb', { allow404: true }) || [];
      const shas = {}; for (const f of listing) shas[f.name.replace(/\.json$/, '')] = f.sha;
      const locals = await DB.allMeta();
      const lm = {}; for (const m of locals) lm[m.id] = m;
      let idxChanged = false, down = 0, up = 0;
      const ids = new Set([...Object.keys(rn), ...Object.keys(lm)]);
      for (const id of ids) {
        const L = lm[id], R = rn[id];
        if (R && (!L || R.updatedAt > L.updatedAt)) {
          // uzak daha yeni -> indir
          if (R.deleted) { if (L && !L.deleted) { await DB.putNb({ ...L, deleted: true, updatedAt: R.updatedAt }); App.onRemoteChange(id, null); down++; } continue; }
          const txt = await this.api(base + '/nb/' + id + '.json', { raw: true, allow404: true });
          if (txt == null) continue;
          const nb = JSON.parse(txt);
          nb.updatedAt = R.updatedAt;
          await DB.putNb(nb); App.onRemoteChange(id, nb); down++;
        } else if (L && (!R || L.updatedAt > R.updatedAt)) {
          // yerel daha yeni -> yükle
          if (L.deleted) {
            if (shas[id]) await this.api(base + '/nb/' + id + '.json', { method: 'DELETE', body: JSON.stringify({ message: 'sil ' + id, sha: shas[id] }) });
            rn[id] = { updatedAt: L.updatedAt, title: L.title, deleted: true }; idxChanged = true; up++;
            continue;
          }
          const nb = await DB.getNb(id);
          if (!nb) continue;
          const content = await utf8ToB64(JSON.stringify(nb));
          const res = await this.api(base + '/nb/' + id + '.json', { method: 'PUT', body: JSON.stringify({ message: 'güncelle: ' + (nb.title || id), content, ...(shas[id] ? { sha: shas[id] } : {}) }) });
          shas[id] = res && res.content && res.content.sha;
          rn[id] = { updatedAt: nb.updatedAt, title: nb.title }; idxChanged = true; up++;
        }
      }
      if (idxChanged) {
        const content = await utf8ToB64(JSON.stringify(remote, null, 1));
        await this.api(base + '/index.json', { method: 'PUT', body: JSON.stringify({ message: 'dizin', content, ...(idxFile ? { sha: idxFile.sha } : {}) }) });
      }
      c.last = Date.now(); Settings.save();
      this.setState('ok');
      if (down) App.refreshLibrary();
      return { up, down };
    } catch (e) {
      console.warn('sync', e);
      if (e.status === 409) { this.pending = true; }
      this.setState('err', e.message || String(e));
      throw e;
    }
  },
};
function b64ToUtf8(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
function utf8ToB64(str) { return blobToBase64(new Blob([str], { type: 'application/json' })); }
