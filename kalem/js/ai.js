'use strict';
/* ===== Kalem AI — yapay zekâ ===== */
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

  async model() {
    const p = this.provider(), m = Settings.v.ai.model;
    if (m[p] && !m[p].startsWith('auto:')) return m[p];
    if (m[p] && m[p].startsWith('auto:')) return m[p].slice(5);
    const found = p === 'gemini' ? await this.pickGemini() : await this.pickClaude();
    m[p] = 'auto:' + found; Settings.save();
    return found;
  },
  async pickGemini() {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=' + encodeURIComponent(this.key()));
      const j = await r.json();
      if (!r.ok) throw new Error(errMsg(j, r.status));
      const names = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
      if (names.includes('gemini-flash-latest')) return 'gemini-flash-latest';
      const bad = /(image|tts|live|audio|embed|thinking|exp|preview|lite|8b|learnlm|gemma|vision|native)/;
      const flash = names.filter(n => /^gemini-[\d.]+-flash/.test(n) && !bad.test(n));
      const ver = n => parseFloat((n.match(/gemini-([\d.]+)/) || [0, 0])[1]);
      flash.sort((a, b) => ver(b) - ver(a) || a.length - b.length);
      if (flash.length) return flash[0];
      const any = names.filter(n => n.includes('flash') && !/(image|tts|live|audio|embed)/.test(n));
      if (any.length) return any[0];
      if (names.length) return names[0];
    } catch (e) { if (/anahtar|key/i.test(e.message)) throw e; }
    return 'gemini-flash-latest';
  },
  async pickClaude() {
    try {
      const r = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: this.claudeHeaders() });
      const j = await r.json();
      if (!r.ok) throw new Error(errMsg(j, r.status));
      const ids = (j.data || []).map(m => m.id);
      const sonnet = ids.find(i => i.includes('sonnet'));
      if (sonnet) return sonnet;
      if (ids.length) return ids[0];
    } catch (e) { if (/anahtar|key/i.test(e.message)) throw e; }
    return 'claude-sonnet-5-5';
  },
  claudeHeaders() {
    return { 'x-api-key': this.key(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' };
  },

  /* history: [{role:'user'|'assistant', text}] ; image: {mime,b64} */
  async ask({ history = [], prompt, image, system }) {
    if (!this.hasKey()) throw new Error('Önce yapay zekâ anahtarını gir (Ayarlar).');
    if (!navigator.onLine) throw new Error('İnternet bağlantısı yok.');
    const sys = system || this.SYSTEM;
    let model = await this.model();
    try { return await this._call(model, history, prompt, image, sys); }
    catch (e) {
      // model bulunamadıysa otomatik seçimi yenile ve bir kez daha dene
      if (e.status === 404 && Settings.v.ai.model[this.provider()].startsWith('auto:')) {
        Settings.v.ai.model[this.provider()] = ''; Settings.save();
        model = await this.model();
        return await this._call(model, history, prompt, image, sys);
      }
      throw e;
    }
  },
  async _call(model, history, prompt, image, sys) {
    const p = this.provider();
    let r, j;
    try {
      if (p === 'gemini') {
        const contents = history.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] }));
        const parts = [];
        if (image) parts.push({ inline_data: { mime_type: image.mime, data: image.b64 } });
        parts.push({ text: prompt });
        contents.push({ role: 'user', parts });
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(this.key())}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents, generationConfig: { temperature: 0.6, maxOutputTokens: 4096 } }),
        });
      } else {
        const messages = history.map(m => ({ role: m.role, content: m.text }));
        const content = [];
        if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.b64 } });
        content.push({ type: 'text', text: prompt });
        messages.push({ role: 'user', content });
        r = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST', headers: this.claudeHeaders(),
          body: JSON.stringify({ model, max_tokens: 4096, system: sys, messages }),
        });
      }
      j = await r.json().catch(() => ({}));
    } catch (e) {
      throw new Error('Bağlantı kurulamadı. İnternetini kontrol et.');
    }
    if (!r.ok) { const err = new Error(errMsg(j, r.status)); err.status = r.status; throw err; }
    let text = '';
    if (p === 'gemini') {
      const c = j.candidates && j.candidates[0];
      text = c && c.content && c.content.parts ? c.content.parts.filter(x => !x.thought).map(x => x.text || '').join('') : '';
      if (!text && c && c.finishReason === 'SAFETY') throw new Error('Yapay zekâ bu isteği güvenlik nedeniyle yanıtlamadı.');
      if (!text && j.promptFeedback && j.promptFeedback.blockReason) throw new Error('İstek engellendi: ' + j.promptFeedback.blockReason);
    } else text = (j.content || []).filter(x => x.type === 'text').map(x => x.text).join('');
    if (!text) throw new Error('Boş yanıt geldi, tekrar dene.');
    return text.trim();
  },

  async drawSvg(subject) {
    const sys = 'Sen bir SVG çizim yapay zekâsısın. Sadece tek bir geçerli <svg> kodu döndür; açıklama, markdown ya da ``` kullanma. ' +
      'viewBox="0 0 512 512" kullan, width ve height 512 olsun. Arka plan dikdörtgeni koyma (şeffaf kalsın). Renkli, sevimli, temiz çizgili, ' +
      'not defterine yapıştırılabilecek bir çizim yap. script, foreignObject, dış bağlantı ve <image> kullanma.';
    const out = await this.ask({ prompt: 'Şunu çiz: ' + subject, system: sys });
    const m = out.match(/<svg[\s\S]*<\/svg>/i);
    if (!m) throw new Error('Çizim üretilemedi, farklı anlatarak tekrar dene.');
    return sanitizeSvg(m[0]);
  },
};
function errMsg(j, status) {
  const m = (j && (j.error && (j.error.message || j.error.type))) || '';
  if (status === 400 && /api key|API_KEY/i.test(m)) return 'API anahtarı geçersiz. Ayarlardan kontrol et.';
  if (status === 401 || status === 403) return 'API anahtarı geçersiz ya da yetkisi yok. Ayarlardan kontrol et.';
  if (status === 429) return 'Çok fazla istek / kota doldu. Biraz bekleyip tekrar dene.';
  if (status === 404) return 'Model bulunamadı: ' + m;
  if (status >= 500) return 'Yapay zekâ servisi şu an yanıt vermiyor, biraz sonra tekrar dene.';
  return m || ('Hata (' + status + ')');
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
  root.setAttribute('width', 1024); root.setAttribute('height', Math.round(1024 * vh / vw));
  return new XMLSerializer().serializeToString(root);
}
async function svgToPng(svg) {
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const img = await loadImg(url);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || 1024; c.height = img.naturalHeight || 1024;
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

/* ---------- panel ---------- */
const AIPanel = {
  history: [],
  busy: false,
  drawMode: false,
  init() {
    $('#aiClose').onclick = () => App.closeAI();
    $('#aiNew').onclick = () => { this.history = []; this.renderWelcome(); };
    $('#aiSend').onclick = () => this.send();
    const ta = $('#aiText');
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; });
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); this.send(); } });
    $$('#aiChips button').forEach(b => b.onclick = () => this.quick(b.dataset.q, b));
    this.renderWelcome();
  },
  open(useSel) {
    const s = !!(useSel && Ed.sel);
    $('#aiAttachLbl').textContent = s ? 'Seçimi gönder' : 'Sayfayı gönder';
    $('#aiAttach').checked = true;
    this.useSel = s;
    this.refreshSetup();
  },
  refreshSetup() {
    const has = AI.hasKey();
    $('#aiSetup').classList.toggle('hidden', has);
    $('#aiBody').classList.toggle('hidden', !has);
    if (!has) this.renderSetup();
  },
  renderSetup() {
    const box = $('#aiSetup'); box.innerHTML = '';
    const inp = h('input', { type: 'password', placeholder: 'API anahtarını yapıştır', autocomplete: 'off' });
    const st = h('div', { class: 'status hidden' });
    const save = h('button', { class: 'btn primary', style: { width: '100%', justifyContent: 'center', marginTop: '6px' } }, 'Kaydet ve başla');
    save.onclick = async () => {
      const k = inp.value.trim(); if (!k) return;
      Settings.v.ai.provider = 'gemini'; Settings.v.ai.keys.gemini = k; Settings.v.ai.model.gemini = ''; Settings.save();
      st.className = 'status'; st.textContent = 'Kontrol ediliyor…';
      try { const m = await AI.model(); st.className = 'status ok'; st.textContent = 'Hazır ✓ (' + m + ')'; setTimeout(() => this.refreshSetup(), 600); }
      catch (e) { st.className = 'status err'; st.textContent = e.message; Settings.v.ai.keys.gemini = ''; Settings.save(); }
    };
    box.append(
      h('h3', null, 'Yapay zekâyı aç (ücretsiz)'),
      h('p', { class: 'note' }, 'Uygulamadaki yapay zekâ Google Gemini ile çalışır. Bir kereliğine ücretsiz anahtar alman yeterli:'),
      h('ol', null,
        h('li', null, h('a', { href: '#', onclick: e => { e.preventDefault(); openUrl('https://aistudio.google.com/apikey'); } }, 'aistudio.google.com/apikey'), ' adresini aç, Google hesabınla gir.'),
        h('li', null, h('b', null, '“Create API key”'), ' (API anahtarı oluştur) düğmesine bas.'),
        h('li', null, 'Çıkan anahtarı kopyala, aşağıya yapıştır.')),
      h('label', { class: 'field' }, h('span', null, 'Gemini API anahtarı'), inp), save, st,
      h('p', { class: 'note', style: { marginTop: '14px' } }, 'Claude anahtarın varsa Ayarlar → Yapay zekâ kısmından onu da seçebilirsin. Anahtar sadece bu cihazda saklanır.'));
  },
  renderWelcome() {
    const box = $('#aiMsgs'); box.innerHTML = '';
    box.append(h('div', { class: 'ai-welcome', html: '<b>Merhaba! 👋</b> Sayfana bakıp yardım edebilirim: el yazını yazıya çevir, özetle, soruyu çöz ya da istediğin şeyi çizdir. Aşağıdaki kısayollara dokun veya bir şey sor.' }));
  },
  addMsg(role, html, extra) {
    const box = $('#aiMsgs');
    const m = h('div', { class: 'msg ' + role, html });
    if (extra) m.append(extra);
    box.append(m); box.scrollTop = box.scrollHeight;
    return m;
  },
  async quick(q, btn) {
    if (q === 'draw') {
      this.drawMode = !this.drawMode;
      btn.classList.toggle('on', this.drawMode);
      $('#aiText').placeholder = this.drawMode ? 'Ne çizeyim? (ör. uzayda kedi)' : 'Bir şey sor…';
      $('#aiText').focus();
      return;
    }
    const label = btn.textContent;
    await this.send(AI.QUICK[q], label);
  },
  async send(forcedPrompt, label) {
    if (this.busy) return;
    const ta = $('#aiText');
    const prompt = forcedPrompt || ta.value.trim();
    if (!prompt) return;
    if (!forcedPrompt) { ta.value = ''; ta.style.height = 'auto'; }
    if (this.drawMode && !forcedPrompt) return this.draw(prompt);
    this.busy = true; $('#aiSend').disabled = true;
    let image = null;
    try { if ($('#aiAttach').checked) image = await Ed.snapshot(this.useSel); } catch (e) { image = null; }
    const um = this.addMsg('user', (image ? `<img src="${image.dataUrl}" alt="">` : '') + esc(label || prompt));
    if (!image && $('#aiAttach').checked && !forcedPrompt) { /* boş sayfa */ }
    if (!image && forcedPrompt) {
      this.addMsg('err', 'Sayfa boş görünüyor. Önce bir şeyler yaz ya da çiz 🙂');
      this.busy = false; $('#aiSend').disabled = false; return;
    }
    const typing = this.addMsg('ai', '<div class="typing"><i></i><i></i><i></i></div>');
    try {
      const text = await AI.ask({ history: this.history.slice(-10), prompt, image });
      typing.remove();
      this.history.push({ role: 'user', text: prompt + (image ? ' [sayfa görüntüsü eklendi]' : '') }, { role: 'assistant', text });
      const actions = h('div', { class: 'msg-actions' },
        h('button', { onclick: () => { Ed.insertText(plainText(text)); toast('Sayfaya eklendi'); if (window.innerWidth < 1100) App.closeAI(); } }, '➕ Sayfaya ekle'),
        h('button', { onclick: () => copyText(plainText(text)) }, '📋 Kopyala'));
      this.addMsg('ai', mdLite(text), actions);
    } catch (e) {
      typing.remove();
      this.addMsg('err', esc(e.message));
    } finally { this.busy = false; $('#aiSend').disabled = false; }
    um && um.scrollIntoView({ block: 'nearest' });
  },
  async draw(subject) {
    this.busy = true; $('#aiSend').disabled = true;
    this.addMsg('user', '🎨 ' + esc(subject));
    const typing = this.addMsg('ai', '<div class="typing"><i></i><i></i><i></i></div>');
    try {
      const svg = await AI.drawSvg(subject);
      const png = await svgToPng(svg);
      typing.remove();
      const actions = h('div', { class: 'msg-actions' },
        h('button', { onclick: async () => { await Ed.insertImageSrc(png, 420); toast('Çizim sayfaya eklendi'); if (window.innerWidth < 1100) App.closeAI(); } }, '➕ Sayfaya ekle'),
        h('button', { onclick: () => this.draw(subject) }, '🔄 Yeniden çiz'));
      this.addMsg('ai', `<img src="${png}" alt="">`, actions);
    } catch (e) { typing.remove(); this.addMsg('err', esc(e.message)); }
    finally { this.busy = false; $('#aiSend').disabled = false; }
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
