(() => {
  'use strict';

  // ---- Config -------------------------------------------------------------
  // Public resolver used to get the no-watermark media URLs.
  // If it ever changes/goes down, edit this one line (or add another entry).
  const API = 'https://www.tikwm.com/api/';
  const API_ORIGIN = 'https://www.tikwm.com';
  // Optional CORS fallbacks, tried in order if a direct request is blocked.
  const PROXIES = [
    u => 'https://corsproxy.io/?' + encodeURIComponent(u),
    u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  ];

  const $ = id => document.getElementById(id);
  const urlEl = $('url'), goEl = $('go'), msgEl = $('msg'), resEl = $('result');

  function setMsg(text, isErr) {
    msgEl.textContent = text || '';
    msgEl.className = 'msg' + (isErr ? ' err' : '');
  }

  function extractLink(text) {
    const m = (text || '').match(/https?:\/\/[^\s]*tiktok\.com[^\s]*/i);
    return m ? m[0] : '';
  }

  function abs(u) {
    if (!u) return '';
    if (u.startsWith('//')) return 'https:' + u;
    if (u.startsWith('/')) return API_ORIGIN + u;
    return u;
  }

  async function fetchJson(target) {
    const attempts = [target, ...PROXIES.map(p => p(target))];
    let lastErr;
    for (const a of attempts) {
      try {
        const r = await fetch(a);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('Network error');
  }

  async function resolve(link) {
    const data = await fetchJson(API + '?hd=1&url=' + encodeURIComponent(link));
    if (!data || data.code !== 0 || !data.data) {
      throw new Error((data && data.msg) || 'Could not fetch this post.');
    }
    return data.data;
  }

  // ---- Download helpers ---------------------------------------------------
  function fileName(base, ext) {
    const clean = (base || 'tiktok').replace(/[^\w\-]+/g, '_').slice(0, 40) || 'tiktok';
    return clean + '_' + Date.now().toString(36) + '.' + ext;
  }

  async function saveUrl(url, name, btn) {
    const old = btn && btn.textContent;
    if (btn) { btn.disabled = true; btn.textContent = 'Downloading…'; }
    try {
      let blob;
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        blob = await r.blob();
      } catch (e) {
        // Cross-origin blocked: fall back to a normal link open/download.
        const a = document.createElement('a');
        a.href = url; a.download = name; a.target = '_blank'; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
        setMsg('Opened in a new tab — long-press the media and choose Download if it doesn\'t save automatically.');
        return;
      }
      const file = new File([blob], name, { type: blob.type });
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 30000);
      setMsg('Saved ✓ (check your Downloads folder)');
      return file;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = old; }
    }
  }

  async function shareUrl(url, name, mime) {
    try {
      const r = await fetch(url);
      const blob = await r.blob();
      const file = new File([blob], name, { type: blob.type || mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    setMsg('Sharing files isn\'t supported here — use Download instead.', true);
  }

  // ---- Render -------------------------------------------------------------
  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function render(d) {
    const author = d.author || {};
    const images = Array.isArray(d.images) ? d.images.map(abs) : [];
    const isPhotos = images.length > 0;
    const hd = abs(d.hdplay), sd = abs(d.play);
    const video = hd || sd;
    const base = author.unique_id || 'tiktok';

    let html = `
      <div class="meta">
        <img src="${esc(abs(author.avatar))}" alt="" referrerpolicy="no-referrer">
        <div><b>${esc(author.nickname || 'TikTok')}</b><small>@${esc(author.unique_id || '')}</small></div>
      </div>
      <p class="title">${esc(d.title)}</p>`;

    if (isPhotos) {
      html += `<div class="grid">` + images.map((src, i) =>
        `<a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="Photo ${i+1}" loading="lazy" referrerpolicy="no-referrer"><span>${i+1}</span></a>`
      ).join('') + `</div>
      <div class="actions">
        <button class="primary full" id="dlAll" style="margin-top:0">Download all ${images.length} photos</button>
        ${d.music ? '<button class="ghost full" id="dlMusic">Download sound (MP3)</button>' : ''}
      </div>`;
    } else {
      html += `<video controls playsinline preload="metadata" poster="${esc(abs(d.cover))}" src="${esc(video)}"></video>
      <div class="actions">
        <button class="primary full" id="dlHd" style="margin-top:0">${hd ? 'Download HD (no watermark)' : 'Download (no watermark)'}</button>
        ${hd && sd ? '<button class="ghost" id="dlSd">Standard</button>' : ''}
        <button class="ghost" id="shareV">Share…</button>
        ${d.music ? '<button class="ghost full" id="dlMusic">Download sound (MP3)</button>' : ''}
      </div>`;
    }
    resEl.innerHTML = html;
    resEl.style.display = 'block';

    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', () => fn(el)); };
    if (isPhotos) {
      on('dlAll', async el => {
        for (let i = 0; i < images.length; i++) {
          await saveUrl(images[i], fileName(base + '_' + (i + 1), 'jpg'), el);
          await new Promise(r => setTimeout(r, 400));
        }
        setMsg('All photos requested ✓');
      });
    } else {
      on('dlHd', el => saveUrl(video, fileName(base, 'mp4'), el));
      on('dlSd', el => saveUrl(sd, fileName(base + '_sd', 'mp4'), el));
      on('shareV', () => shareUrl(video, fileName(base, 'mp4'), 'video/mp4'));
    }
    on('dlMusic', el => saveUrl(abs(d.music), fileName(base + '_sound', 'mp3'), el));
  }

  // ---- Main flow ----------------------------------------------------------
  async function run() {
    const link = extractLink(urlEl.value) || urlEl.value.trim();
    if (!/tiktok\.com/i.test(link)) { setMsg('Please paste a valid TikTok link.', true); return; }
    resEl.style.display = 'none';
    goEl.disabled = true; setMsg('Fetching…');
    try {
      const d = await resolve(link);
      setMsg('');
      render(d);
    } catch (e) {
      setMsg((e && e.message ? e.message : 'Something went wrong') + ' — check the link is public and try again.', true);
    } finally { goEl.disabled = false; }
  }

  goEl.addEventListener('click', run);
  urlEl.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
  $('paste').addEventListener('click', async () => {
    try {
      const t = await navigator.clipboard.readText();
      urlEl.value = extractLink(t) || t;
      if (extractLink(urlEl.value)) run();
    } catch { setMsg('Clipboard blocked — long-press the box and paste.', true); }
  });

  // Share Target / ?url= support (so TikTok → Share → TikDL works)
  const p = new URLSearchParams(location.search);
  const shared = extractLink([p.get('url'), p.get('text'), p.get('title')].filter(Boolean).join(' '));
  if (shared) { urlEl.value = shared; history.replaceState(null, '', location.pathname); run(); }

  // ---- PWA install --------------------------------------------------------
  let deferred;
  const installBtn = $('install');
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); deferred = e; installBtn.style.display = 'block';
  });
  installBtn.addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt(); await deferred.userChoice; deferred = null; installBtn.style.display = 'none';
  });
  window.addEventListener('appinstalled', () => { installBtn.style.display = 'none'; });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
