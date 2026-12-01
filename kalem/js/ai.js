'use strict';
/* ===== Kalem AI — yapay zekâ (akışlı, hızlı, yedekli) ===== */
const AI = {
  SYSTEM: 'Sen "Kalem AI" adlı tablet not ve çizim uygulamasının içindeki yardımcı yapay zekâsın. ' +
    'Kullanıcı tabletinde kalemle yazıp çiziyor; sana sayfasının (ya da seçtiği bölümün) görüntüsü gönderilebilir. ' +
    'Her zaman Türkçe yanıt ver (kullanıcı başka dil istemedikçe). Kısa, net ve samimi ol. ' +
    'LaTeX ya da tablo kullanma; matematiği düz metinle yaz (ör. x² + 3x = 10, √2, ½). ' +
    'Yanıtın sayfaya yazı olarak eklenebileceğini unutma; gereksiz giriş cümleleri kurma.',
  QUICK: {
    ocr: 'Sayfadaki el yazısını olduğu gibi düz metne çevir. Sadece metni yaz, yorum ekleme. Okunamayan yerleri [?] ile belirt.',
    sum: 'Sayfadaki notları kısa ve maddeler halinde özetle.',
    solve: 'Sayfadaki soruyu/problemi adım adım çöz ve sonucu en sonda açıkça belirt.',
    fix: 'Sayfadaki yazıyı oku, yazım ve dil bilgisi hatalarını düzeltip düzgün halini yaz. Sonra kısaca neleri düzelttiğini belirt.',
    explain: 'Sayfada ne olduğunu açıkla; konu bir dersse basitçe anlat.',
    ideas: 'Sayfadaki konuya/çizime bakarak geliştirmek için yaratıcı fikirler ver (maddeler halinde).',
    en: 'Sayfadaki yazıyı İngilizceye çevir. Sadece çeviriyi yaz.',
    check: 'Sayfadaki çözümleri, cevapları veya bilgileri kontrol et. Hata varsa nerede olduğunu ve doğrusunu kısaca söyle; her şey doğruysa bunu belirt.',
    quiz: 'Sayfadaki konudan 5 soruluk kısa bir test hazırla (çoktan seçmeli olabilir). Cevap anahtarını en sonda ver.',
  },
  provider() { return Settings.v.ai.provider; },
  key() { return (Settings.v.ai.keys[this.provider()] || '').trim(); },
  hasKey() { return !!this.key(); },
  onProgress: null,
  progress(t) { try { this.onProgress && this.onProgress(t); } catch (_) { } },

  async model() {
    const p = this.provider(), m = Settings.v.ai.model;
    if (m[p]) return m[p].startsWith('auto:') ? m[p].slice(5) : m[p];
    const c = await this.candidates();
    return c[0];
  },
  _cands: null,
  async candidates() {
    const p = this.provider();
    if (this._cands && this._cands.key === this.key() && this._cands.p === p) return this._cands.list;
    let list;
    if (p === 'gemini') list = await this.geminiCandidates();
    else list = [await this.pickClaude(), 'claude-haiku-5-5', 'claude-sonnet-5-5'];
    list = [...new Set(list)];
    this._cands = { key: this.key(), p, list };
    return list;
  },
  async geminiCandidates() {
    let names = [];
    try {
      this.progress('Google’a bağlanılıyor…');
      const r = await netFetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=' + encodeURIComponent(this.key()), {}, 15000);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { const e = apiError(j, r.status); if (e.keyError || r.status === 403) throw e; }
      else names = (j.models || []).filter(x => (x.supportedGenerationMethods || []).includes('generateContent')).map(x => x.name.replace(/^models\//, ''));
    } catch (e) {
      if (e.keyError || e.status === 403) throw e;
      if (e instanceof TypeError && !e.timeout) { const n = new Error('Google’a bağlanılamadı. İnternet bağlantını kontrol et.'); n.raw = e.message; throw n; }
    }
    const ver = n => parseFloat((n.match(/gemini-([\d.]+)/) || [0, 0])[1]) || 0;
    const desc = (a, b) => ver(b) - ver(a) || a.length - b.length;
    const ok = n => /^gemini-/.test(n) && !/(image|tts|live|audio|embed|thinking|learnlm|native|computer|robotics|veo|imagen|cyber)/.test(n);
    const flash = names.filter(n => ok(n) && /flash/.test(n) && !/lite/.test(n) && !/(preview|exp|latest)/.test(n)).sort(desc);
    const lite = names.filter(n => ok(n) && /flash-lite/.test(n) && !/(preview|exp|latest)/.test(n)).sort(desc);
    const prev = names.filter(n => ok(n) && /flash/.test(n) && /(preview|exp)/.test(n)).sort(desc);
    const has = n => !names.length || names.includes(n);
    // 1. en iyi flash, 2. hızlı lite (yedek yarışçı), sonra diğerleri
    let list = [];
    if (flash[0]) list.push(flash[0]);
    if (lite[0]) list.push(lite[0]); else if (has('gemini-flash-lite-latest')) list.push('gemini-flash-lite-latest');
    if (has('gemini-flash-latest')) list.push('gemini-flash-latest');
    list.push(...flash.slice(1), ...lite.slice(1));
    if (has('gemini-flash-lite-latest')) list.push('gemini-flash-lite-latest');
    list.push(...prev);
    if (!names.length) list = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'];
    return list;
  },
  async pickClaude() {
    try {
      const r = await netFetch('https://api.anthropic.com/v1/models?limit=100', { headers: this.claudeHeaders() }, 15000);
      const j = await r.json();
      if (!r.ok) throw apiError(j, r.status);
      const ids = (j.data || []).map(m => m.id);
      return ids.find(i => i.includes('sonnet')) || ids[0] || 'claude-sonnet-5-5';
    } catch (e) { if (e.keyError) throw e; }
    return 'claude-sonnet-5-5';
  },
  claudeHeaders() {
    return { 'x-api-key': this.key(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' };
  },
  retryable(e) {
    if (e.keyError) return false;
    if (e.timeout || [404, 429, 500, 502, 503, 504].includes(e.status)) return true;
    return e.status === 400 && /(model|not supported|not found|instruction|modality|image|thinking)/i.test(e.raw || '');
  },

  /* Tek modele akışlı istek. Dönüş: { first: Promise, done: Promise<text>, cancel(), text() } */
  stream(model, history, prompt, image, sys, onText, think = true) {
    const p = this.provider();
    let text = '', streamErr = null, safety = false, firstRes;
    const first = new Promise(r => { firstRes = r; });
    let url, headers, body;
    if (p === 'gemini') {
      const gemma = /^gemma/.test(model);
      const contents = history.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] }));
      const parts = [];
      if (image) parts.push({ inline_data: { mime_type: image.mime, data: image.b64 } });
      parts.push({ text: gemma && !history.length ? sys + '\n\n' + prompt : prompt });
      contents.push({ role: 'user', parts });
      const gc = { temperature: 0.6, maxOutputTokens: 4096 };
      if (think && /^gemini-([3-9]|\d\d)/.test(model) && !/lite/.test(model)) gc.thinkingConfig = { thinkingLevel: 'low' };
      if (think && /flash-latest$/.test(model)) gc.thinkingConfig = { thinkingLevel: 'low' };
      const b = { contents, generationConfig: gc };
      if (!gemma) b.systemInstruction = { parts: [{ text: sys }] };
      url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(this.key())}`;
      headers = { 'Content-Type': 'application/json' };
      body = JSON.stringify(b);
    } else {
      const messages = history.map(m => ({ role: m.role, content: m.text }));
      const content = [];
      if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.b64 } });
      content.push({ type: 'text', text: prompt });
      messages.push({ role: 'user', content });
      url = 'https://api.anthropic.com/v1/messages';
      headers = this.claudeHeaders();
      body = JSON.stringify({ model, max_tokens: 4096, system: sys, messages, stream: true });
    }
    const onData = line => {
      if (line === '[DONE]') return;
      let j; try { j = JSON.parse(line); } catch (_) { return; }
      let add = '';
      if (p === 'gemini') {
        if (j.error) { streamErr = apiError(j, j.error.code || 500); return; }
        const c = j.candidates && j.candidates[0];
        const ps = (c && c.content && c.content.parts) || [];
        add = ps.filter(x => !x.thought).map(x => x.text || '').join('');
        if (c && c.finishReason === 'SAFETY') safety = true;
        if (!c && j.promptFeedback && j.promptFeedback.blockReason) safety = true;
      } else {
        if (j.type === 'error') { streamErr = apiError(j, 500); return; }
        if (j.type === 'content_block_delta' && j.delta && j.delta.text) add = j.delta.text;
      }
      if (add) { text += add; firstRes(); onText && onText(text); }
    };
    const h = netStream(url, { method: 'POST', headers, body }, onData, 30000);
    const done = h.promise.then(r => {
      if (r.status >= 400) { let j = {}; try { j = JSON.parse(r.text); } catch (_) { } throw apiError(Array.isArray(j) ? j[0] : j, r.status); }
      if (streamErr) throw streamErr;
      if (!text && safety) throw new Error('Yapay zekâ bu isteği güvenlik nedeniyle yanıtlamadı.');
      if (!text) { const e = new Error('Boş yanıt geldi.'); e.status = 503; throw e; }
      return text.trim();
    }, e => {
      if (e.cancelled) throw e;
      if (e.timeout) { const n = new Error('Model çok yavaş yanıt verdi.'); n.status = 504; n.timeout = true; n.raw = model; throw n; }
      const n = new Error('Bağlantı kurulamadı. İnternetini kontrol et.'); n.raw = e && e.message; throw n;
    });
    done.catch(() => { });
    return { first, done, cancel: h.cancel, text: () => text, model };
  },

  /* Ana istek: en iyi model + 7 sn içinde yanıt yoksa hızlı yedek paralel. İlk akışa başlayan kazanır. */
  async ask({ history = [], prompt, image, system, onText }) {
    if (!this.hasKey()) throw new Error('Önce yapay zekâ anahtarını gir (Ayarlar).');
    if (!navigator.onLine) throw new Error('İnternet bağlantısı yok.');
    const sys = system || this.SYSTEM;
    const p = this.provider(), saved = Settings.v.ai.model[p] || '';
    const manual = saved && !saved.startsWith('auto:');
    let order;
    if (manual) order = [saved];
    else {
      order = await this.candidates();
      if (saved) { const s = saved.slice(5); order = [s, ...order.filter(m => m !== s)]; }
    }
    order = order.slice(0, 8);
    const t0 = performance.now();
    this.progress('Düşünüyor…');
    return new Promise((resolve, reject) => {
      let idx = 0, winner = null, finished = false, lastErr = null, hedgeT = null;
      const runs = new Set();
      const finish = (err, val, run) => {
        if (finished) return;
        finished = true; clearTimeout(hedgeT);
        for (const r of runs) if (r !== run) r.cancel();
        if (err) { reject(err); return; }
        const m = run.model;
        if (!manual && saved !== 'auto:' + m) { Settings.v.ai.model[p] = 'auto:' + m; Settings.save(); }
        this.lastModel = m; this.lastMs = Math.round(performance.now() - t0);
        resolve(val);
      };
      const launch = (noThink) => {
        if (finished || idx >= order.length) return false;
        const m = order[idx++];
        const run = this.stream(m, history, prompt, image, sys, t => { if (winner === run) onText && onText(t); }, !noThink);
        runs.add(run);
        run.first.then(() => {
          if (winner || finished) return;
          winner = run; clearTimeout(hedgeT);
          for (const r of runs) if (r !== run) r.cancel();
          this.progress('Yazıyor…');
          onText && onText(run.text());
        });
        run.done.then(v => { if (!winner) winner = run; if (winner === run) finish(null, v, run); }, e => {
          runs.delete(run);
          if (finished || e.cancelled) return;
          if (winner === run) { finish(e); return; }
          console.warn('AI', m, e.status, e.raw || e.message);
          if (e.status === 400 && /thinking/i.test(e.raw || '') && !noThink) { idx--; launch(true); return; }
          lastErr = e;
          if (!this.retryable(e)) { if (e.keyError || !runs.size) finish(e); return; }
          if (!runs.size) {
            this.progress(e.status === 429 ? 'Bu modelin kotası dolu, başka modele geçiliyor…' : 'Başka modele geçiliyor…');
            if (!launch()) finish(finalError(lastErr));
          }
        });
        return true;
      };
      launch();
      hedgeT = setTimeout(() => { if (!winner && !finished && launch()) this.progress('Hızlı model de devrede…'); }, 7000);
    });
  },

  async drawSvg(subject, image) {
    const sys = 'Sen bir SVG çizim yapay zekâsısın. Sadece tek bir geçerli <svg> kodu döndür; açıklama, markdown ya da ``` kullanma. ' +
      'viewBox="0 0 512 512" kullan, width ve height 512 olsun. Arka plan dikdörtgeni koyma (şeffaf kalsın). Renkli, sevimli, temiz çizgili, ' +
      'not defterine yapıştırılabilecek bir çizim yap. script, foreignObject, dış bağlantı ve <image> kullanma.';
    const out = await this.ask({ prompt: 'Şunu çiz: ' + subject, system: sys, image });
    return extractSvg(out);
  },
  async mindMap(image) {
    const sys = 'Sen bir zihin haritası çizen yapay zekâsın. Verilen not sayfasındaki ana konuyu ortaya, alt başlıkları dallara koyan ' +
      'temiz bir zihin haritasını tek bir geçerli <svg> olarak döndür. viewBox="0 0 900 640", width 900 height 640. ' +
      'Türkçe kısa etiketler kullan (her biri en fazla 4 kelime). Renkli yuvarlak köşeli kutular ve eğri bağlantılar kullan, font-family="sans-serif". ' +
      'Arka plan koyma. Sadece SVG kodunu yaz; açıklama ya da ``` ekleme. script, foreignObject, <image> kullanma.';
    const out = await this.ask({ prompt: 'Bu sayfanın zihin haritasını çiz.', system: sys, image });
    return extractSvg(out);
  },
};
function finalError(last) {
  if (last && last.status === 429) { const e = new Error('Ücretsiz kullanım sınırı şu an dolu. 1-2 dakika bekleyip tekrar dene.'); e.raw = last.raw; return e; }
  if (last && (last.status === 504 || last.timeout)) { const e = new Error('Yapay zekâ şu an çok yavaş. İnternetini kontrol edip tekrar dene.'); e.raw = last.raw; return e; }
  return last || new Error('Yapay zekâ yanıt vermedi.');
}
function extractSvg(out) {
  const m = out.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Çizim üretilemedi, farklı anlatarak tekrar dene.');
  return sanitizeSvg(m[0]);
}
function apiError(j, status) {
  const raw = (j && j.error && (j.error.message || j.error.status || j.error.type)) || '';
  let msg, keyError = false;
  if (/api key not valid|API_KEY_INVALID|invalid x-api-key|authentication_error/i.test(raw) || status === 401) { msg = 'API anahtarı geçersiz. Anahtarı yeniden kopyalayıp yapıştır.'; keyError = true; }
  else if (/location is not supported|User location/i.test(raw)) { msg = 'Google bu konumdan erişime izin vermedi. VPN açıksa kapatıp tekrar dene.'; keyError = true; }
  else if (/SERVICE_DISABLED|has not been used|is disabled/i.test(raw)) { msg = 'Bu anahtarın projesinde Gemini API kapalı. aistudio.google.com/apikey adresinden yeni anahtar oluştur.'; keyError = true; }
  else if (status === 403) { msg = 'Anahtarın yetkisi yok. aistudio.google.com/apikey adresinden yeni anahtar oluştur.'; keyError = true; }
  else if (status === 429) msg = 'Bu modelin ücretsiz kotası dolu.';
  else if (status === 404) msg = 'Model bulunamadı.';
  else if (status >= 500) msg = 'Yapay zekâ servisi şu an yanıt vermiyor.';
  else msg = 'Yapay zekâ hatası (' + status + ').';
  const e = new Error(msg);
  e.status = status; e.raw = raw; e.keyError = keyError;
  return e;
}
function errText(e) {
  const d = e && e.raw && e.raw !== e.message && !e.timeout ? ' — Ayrıntı: ' + String(e.raw).slice(0, 200) : '';
  return (e && e.message || String(e)) + d;
}
function sanitizeSvg(svg) {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('Çizim bozuk geldi, tekrar dene.');
  doc.querySelectorAll('script,foreignObject,image,iframe,use[href^="http"]').forEach(n => n.remove());
  doc.querySelectorAll('*').forEach(n => {
    for (const a of Array.from(n.attributes)) {
      if (/^on/i.test(a.name)) n.removeAttribute(a.name);
      if (/href$/i.test(a.name) && !/^#/.test(a.value)) n.removeAttribute(a.name);
    }
  });
  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const vb = (root.getAttribute('viewBox') || '0 0 512 512').split(/[\s,]+/).map(Number);
  const vw = vb[2] || 512, vh = vb[3] || 512;
  root.setAttribute('width', 1200); root.setAttribute('height', Math.round(1200 * vh / vw));
  return new XMLSerializer().serializeToString(root);
}
async function svgToPng(svg) {
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const img = await loadImg(url);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || 1200; c.height = img.naturalHeight || 1200;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}
function mdLite(s) {
  let t = esc(s);
  t = t.replace(/```([\s\S]*?)```/g, (_, c) => '<code>' + c.trim() + '</code>');
  t = t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/^#{1,6}\s*(.+)$/gm, '<b>$1</b>').replace(/^\s*[-*]\s+/gm, '• ');
  return t.replace(/\n/g, '<br>');
}
const plainText = s => s.replace(/```/g, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/^#{1,6}\s*/gm, '').replace(/^\s*[-*]\s+/gm, '• ');

/* ---------- akıcı yazı (daktilo) ---------- */
function typewriter(el, onFrame) {
  let target = '', shown = 0, raf = 0, done = false, onDone = null;
  const clean = t => t.replace(/\*\*([^*]*)$/, '$1').replace(/`([^`]*)$/, '$1');
  const step = () => {
    raf = 0;
    const rem = target.length - shown;
    if (rem > 0) {
      shown = Math.min(target.length, shown + Math.max(done ? 2 : 1, Math.ceil(rem / (done ? 8 : 22))));
      el.innerHTML = mdLite(shown < target.length ? clean(target.slice(0, shown)) : target) + (shown < target.length || !done ? '<span class="caret"></span>' : '');
      onFrame && onFrame();
    }
    if (shown < target.length) raf = requestAnimationFrame(step);
    else if (done && onDone) { const f = onDone; onDone = null; f(); }
  };
  return {
    push(t) { target = t; if (!raf) raf = requestAnimationFrame(step); },
    finish(t) { target = t; done = true; return new Promise(r => { onDone = r; if (!raf) raf = requestAnimationFrame(step); }); },
    stop() { if (raf) cancelAnimationFrame(raf); raf = 0; },
  };
}

/* ---------- panel ---------- */
const SUGGESTIONS = [
  ['ocr', '✍️', 'Yazıya çevir', 'El yazını metne dönüştür'],
  ['sum', '📝', 'Özetle', 'Notlarını maddele'],
  ['solve', '🧮', 'Soruyu çöz', 'Adım adım çözüm'],
  ['check', '🔍', 'Kontrol et', 'Hataları bul'],
  ['mind', '🗺️', 'Zihin haritası', 'Sayfayı haritaya dök'],
  ['quiz', '📚', 'Soru hazırla', '5 soruluk mini test'],
  ['fix', '✅', 'Yazımı düzelt', 'İmla ve dil bilgisi'],
  ['draw', '🎨', 'Çizdir', 'İstediğini çizsin'],
  ['explain', '💡', 'Açıkla', 'Konuyu basitçe anlat'],
  ['en', '🌍', 'İngilizceye çevir', 'Sayfayı çevir'],
  ['ideas', '🧠', 'Fikir ver', 'Yaratıcı öneriler'],
];
const AIPanel = {
  history: [],
  busy: false,
  drawMode: false,
  attach: true,
  init() {
    $('#aiClose').onclick = () => App.closeAI();
    $('#aiNew').onclick = () => { this.history = []; stopSpeak(); this.renderWelcome(); };
    const sp = $('#aiSpeak');
    const updSp = () => { sp.classList.toggle('on', !!Settings.v.aiSpeak); sp.title = Settings.v.aiSpeak ? 'Sesli yanıt: açık' : 'Sesli yanıt: kapalı'; };
    sp.onclick = () => { Settings.v.aiSpeak = !Settings.v.aiSpeak; Settings.save(); updSp(); if (!Settings.v.aiSpeak) stopSpeak(); toast(Settings.v.aiSpeak ? 'Cevaplar sesli okunacak 🔊' : 'Sesli yanıt kapalı'); };
    updSp();
    $('#aiSend').onclick = () => this.send();
    const ta = $('#aiText');
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; });
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); this.send(); } });
    const chips = $('#aiChips');
    chips.innerHTML = '';
    for (const [q, em, t] of SUGGESTIONS) chips.append(h('button', { 'data-q': q, onclick: e => this.quick(q, e.currentTarget) }, em + ' ' + t));
    $('#aiAttachBtn').onclick = () => { this.attach = !this.attach; this.updateAttach(); };
    if (canDictate()) {
      $('#aiMic').classList.remove('hidden');
      $('#aiMic').onclick = async () => { const t = await dictate(); if (t) { ta.value = (ta.value ? ta.value + ' ' : '') + t; ta.dispatchEvent(new Event('input')); ta.focus(); } };
    }
    this.renderWelcome();
  },
  updateAttach() {
    const b = $('#aiAttachBtn');
    b.classList.toggle('on', this.attach);
    b.querySelector('b').textContent = this.useSel ? 'Seçim' : 'Sayfa';
    b.title = this.attach ? (this.useSel ? 'Seçili bölüm gönderilecek' : 'Sayfa gönderilecek') : 'Sayfa gönderilmeyecek';
  },
  open(useSel) {
    this.useSel = !!(useSel && Ed.sel);
    this.attach = true;
    this.updateAttach();
    this.refreshSetup();
  },
  refreshSetup() {
    const has = AI.hasKey();
    $('#aiSetup').classList.toggle('hidden', has);
    $('#aiBody').classList.toggle('hidden', !has);
    $('#aiSub').textContent = has ? (AI.provider() === 'gemini' ? 'Google Gemini ile' : 'Claude ile') : 'Kurulum gerekli';
    if (!has) this.renderSetup();
  },
  renderSetup() {
    const box = $('#aiSetup'); box.innerHTML = '';
    const inp = h('input', { type: 'password', placeholder: 'API anahtarını yapıştır', autocomplete: 'off' });
    const st = h('div', { class: 'status hidden' });
    const save = h('button', { class: 'btn primary block' }, 'Kaydet ve başla');
    save.onclick = async () => {
      const k = inp.value.replace(/\s+/g, ''); if (!k) return;
      Settings.v.ai.provider = 'gemini'; Settings.v.ai.keys.gemini = k; Settings.v.ai.model.gemini = ''; Settings.save(); AI._cands = null;
      st.className = 'status'; st.textContent = 'Kontrol ediliyor…'; save.disabled = true;
      AI.onProgress = t => { st.className = 'status'; st.textContent = t; };
      try {
        await AI.ask({ prompt: 'Sadece "tamam" yaz.' });
        st.className = 'status ok'; st.textContent = 'Hazır ✓ (' + AI.lastModel + ', ' + (AI.lastMs / 1000).toFixed(1) + ' sn)';
        setTimeout(() => this.refreshSetup(), 800);
      } catch (e) {
        st.className = 'status err'; st.textContent = errText(e);
        if (e.keyError) { Settings.v.ai.keys.gemini = ''; Settings.save(); }
      } finally { AI.onProgress = null; save.disabled = false; }
    };
    box.append(
      h('div', { class: 'setup-hero' }, h('div', { class: 'setup-ico', html: icon('sparkles') }), h('h3', null, 'Yapay zekâyı aç'), h('p', { class: 'note' }, 'Ücretsiz Google Gemini anahtarıyla çalışır. Bir kere kurman yeterli.')),
      h('ol', { class: 'steps' },
        h('li', null, h('a', { href: '#', onclick: e => { e.preventDefault(); openUrl('https://aistudio.google.com/apikey'); } }, 'aistudio.google.com/apikey'), ' adresini aç, Google hesabınla gir.'),
        h('li', null, h('b', null, '“Create API key”'), ' düğmesine bas.'),
        h('li', null, 'Anahtarı kopyala, aşağıya yapıştır.')),
      h('label', { class: 'field' }, h('span', null, 'Gemini API anahtarı'), inp), save, st,
      h('p', { class: 'note', style: { marginTop: '14px' } }, 'Anahtar sadece bu cihazda saklanır. Claude anahtarın varsa Ayarlar → Yapay zekâ kısmından seçebilirsin.'));
  },
  renderWelcome() {
    const box = $('#aiMsgs'); box.innerHTML = '';
    const grid = h('div', { class: 'sugg' });
    for (const [q, em, t, d] of SUGGESTIONS) grid.append(h('button', { class: 'sugg-card', onclick: e => this.quick(q, e.currentTarget) }, h('span', { class: 'sugg-em' }, em), h('b', null, t), h('small', null, d)));
    box.append(h('div', { class: 'ai-hello' }, h('h3', null, 'Merhaba 👋'), h('p', null, 'Sayfana bakıp yardım edebilirim. Bir kısayol seç ya da aşağıya yaz.')), grid);
    $('#aiChips').classList.add('hidden');
  },
  addMsg(role, html) {
    const box = $('#aiMsgs');
    $('#aiChips').classList.remove('hidden');
    const w = box.querySelector('.sugg'); if (w) { w.remove(); const hh = box.querySelector('.ai-hello'); hh && hh.remove(); }
    const m = h('div', { class: 'msg ' + role });
    if (role === 'ai') m.append(h('div', { class: 'msg-ava', html: icon('sparkles') }));
    const body = h('div', { class: 'msg-body', html });
    m.append(body);
    box.append(m); box.scrollTop = box.scrollHeight;
    m.body = body;
    return m;
  },
  async quick(q) {
    if (q === 'draw') {
      this.drawMode = !this.drawMode;
      $$('#aiChips button[data-q=draw]').forEach(b => b.classList.toggle('on', this.drawMode));
      $('#aiText').placeholder = this.drawMode ? 'Ne çizeyim? (ör. uzayda kedi)' : 'Bir şey sor…';
      $('#aiText').focus();
      if (this.drawMode) toast('Ne çizmemi istediğini yaz 🎨');
      return;
    }
    if (q === 'mind') return this.mind();
    const s = SUGGESTIONS.find(x => x[0] === q);
    await this.send(AI.QUICK[q], s ? s[1] + ' ' + s[2] : q, true);
  },
  async pageImage(required) {
    let image = null;
    if (this.attach || required) { try { image = await Ed.snapshot(this.useSel); } catch (e) { image = null; } }
    return image;
  },
  async send(forcedPrompt, label, needsPage) {
    if (this.busy) return;
    const ta = $('#aiText');
    const prompt = forcedPrompt || ta.value.trim();
    if (!prompt) return;
    if (!forcedPrompt) { ta.value = ''; ta.style.height = 'auto'; }
    if (this.drawMode && !forcedPrompt) return this.draw(prompt);
    const image = await this.pageImage(needsPage);
    if (!image && needsPage) { this.addMsg('err', 'Sayfa boş görünüyor. Önce bir şeyler yaz ya da çiz, sonra tekrar dene 🙂'); return; }
    this.busy = true; $('#aiSend').disabled = true;
    this.addMsg('user', (image ? `<img src="${image.dataUrl}" alt="">` : '') + esc(label || prompt));
    const m = this.addMsg('ai', '<div class="typing"><i></i><i></i><i></i></div><div class="prog">Düşünüyor…</div>');
    AI.onProgress = t => { const n = m.body.querySelector('.prog'); if (n) n.textContent = t; };
    const box = $('#aiMsgs');
    const tw = typewriter(m.body, () => { if (box.scrollHeight - box.scrollTop - box.clientHeight < 180) box.scrollTop = box.scrollHeight; });
    const onText = t => tw.push(t);
    try {
      const text = await AI.ask({ history: this.history.slice(-10), prompt, image, onText });
      await tw.finish(text);
      this.history.push({ role: 'user', text: prompt + (image ? ' [sayfa görüntüsü eklendi]' : '') }, { role: 'assistant', text });
      m.body.innerHTML = mdLite(text);
      m.body.append(this.actions(text));
      if (Settings.v.aiSpeak) speak(plainText(text));
    } catch (e) {
      tw.stop();
      m.remove();
      this.addMsg('err', esc(errText(e)));
    } finally { this.busy = false; $('#aiSend').disabled = false; AI.onProgress = null; }
    box.scrollTop = box.scrollHeight;
  },
  actions(text) {
    const pt = plainText(text);
    return h('div', { class: 'msg-actions' },
      h('button', { title: 'Sayfaya ekle', onclick: () => { Ed.insertText(pt); toast('Sayfaya eklendi'); if (window.innerWidth < 1100) App.closeAI(); } }, h('span', { html: icon('plus') }), 'Sayfaya ekle'),
      h('button', { title: 'Kopyala', onclick: () => copyText(pt) }, h('span', { html: icon('copy') }), 'Kopyala'),
      h('button', { title: 'Sesli oku', onclick: () => speak(pt) }, h('span', { html: icon('speaker') }), 'Oku'));
  },
  async imageJob(label, job) {
    if (this.busy) return;
    this.busy = true; $('#aiSend').disabled = true;
    this.addMsg('user', esc(label));
    const m = this.addMsg('ai', '<div class="typing"><i></i><i></i><i></i></div><div class="prog">Çiziyor…</div>');
    AI.onProgress = t => { const n = m.body.querySelector('.prog'); if (n) n.textContent = t === 'Yazıyor…' ? 'Çiziyor…' : t; };
    try {
      const png = await job();
      m.body.innerHTML = `<img src="${png}" alt="">`;
      m.body.append(h('div', { class: 'msg-actions' },
        h('button', { onclick: async () => { await Ed.insertImageSrc(png, 560); toast('Sayfaya eklendi'); if (window.innerWidth < 1100) App.closeAI(); } }, h('span', { html: icon('plus') }), 'Sayfaya ekle'),
        h('button', { onclick: () => this.imageJob(label, job) }, h('span', { html: icon('refresh') }), 'Yeniden')));
    } catch (e) { m.remove(); this.addMsg('err', esc(errText(e))); }
    finally { this.busy = false; $('#aiSend').disabled = false; AI.onProgress = null; }
  },
  draw(subject) { return this.imageJob('🎨 ' + subject, async () => svgToPng(await AI.drawSvg(subject))); },
  async mind() {
    const image = await this.pageImage(true);
    if (!image) { this.addMsg('err', 'Zihin haritası için sayfada bir şeyler olmalı 🙂'); return; }
    return this.imageJob('🗺️ Zihin haritası', async () => svgToPng(await AI.mindMap(image)));
  },
};
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('Kopyalandı'); }
  catch (e) {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } }); ta.value = t; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast('Kopyalandı'); } catch (_) { toast('Kopyalanamadı'); }
    ta.remove();
  }
}
