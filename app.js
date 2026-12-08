(() => {
  'use strict';

  // ===== Config ==============================================================
  const CFG = Object.assign({ WORKER_URL: '' }, window.TIKDL_CONFIG || {});
  const DIRECT_API = 'https://www.tikwm.com/api/';
  const DIRECT_ORIGIN = 'https://www.tikwm.com';
  const PROXIES = [ // last-resort CORS proxies for the direct path
    u => 'https://corsproxy.io/?' + encodeURIComponent(u),
    u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  ];

  const $ = id => document.getElementById(id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const urlEl = $('url'), goEl = $('go'), msgEl = $('msg'), resEl = $('result');

  function setMsg(text, isErr) { msgEl.textContent = text || ''; msgEl.className = 'msg' + (isErr ? ' err' : ''); }

  // ===== Errors ==============================================================
  const ERR_TEXT = {
    bad_link: "That doesn't look like a TikTok link.",
    private: 'This post is private or restricted.',
    not_found: 'Post not found — it may have been deleted.',
    rate_limited: 'Too many requests right now — wait a few seconds and try again.',
    unavailable: "The download service isn't responding. Try again in a moment, or set up your own Worker in ⚙ Settings for better reliability.",
  };
  class TikErr extends Error {
    constructor(code, msg) { super(msg || code); this.code = code; }
    get fatal() { return ['bad_link', 'private', 'not_found'].includes(this.code); }
  }
  function classify(msg = '') {
    const m = String(msg).toLowerCase();
    if (/limit|too many|frequen/.test(m)) return 'rate_limited';
    if (/private|restrict|login/.test(m)) return 'private';
    if (/not found|removed|delete|no video/.test(m)) return 'not_found';
    if (/pars|invalid|url/.test(m)) return 'bad_link';
    return 'unavailable';
  }

  // ===== Link helpers ========================================================
  function extractLink(text) {
    const m = (text || '').match(/https?:\/\/[^\s]*tiktok\.com[^\s]*/i);
    return m ? m[0] : '';
  }
  const isTikLink = l => /^https?:\/\/([\w-]+\.)*tiktok\.com\//i.test(l);
  function abs(u) {
    if (!u) return '';
    if (u.startsWith('//')) return 'https:' + u;
    if (u.startsWith('/')) return DIRECT_ORIGIN + u;
    return u;
  }

  // ===== Resolving (Worker -> direct -> CORS proxies) ========================
  function workerUrl() {
    return (LS.get('tikdl.worker', '') || CFG.WORKER_URL || '').trim().replace(/\/+$/, '');
  }

  async function viaWorker(w, link) {
    let r, j;
    try {
      r = await fetch(w + '/api?url=' + encodeURIComponent(link));
      j = await r.json();
    } catch { throw new TikErr('unavailable', 'Worker unreachable'); }
    if (!r.ok || j.error) throw new TikErr(j.error || 'unavailable', j.message);
    return j.data;
  }

  function normalizeTikwm(d) {
    const a = d.author || {};
    const images = Array.isArray(d.images) ? d.images.map(abs) : [];
    return {
      title: d.title || '',
      author: { nickname: a.nickname || '', unique_id: a.unique_id || '', avatar: abs(a.avatar) },
      cover: abs(d.cover || d.origin_cover),
      hd: images.length ? '' : abs(d.hdplay),
      sd: images.length ? '' : abs(d.play),
      images,
      music: abs(d.music),
    };
  }

  async function fetchJsonWithFallback(target) {
    let lastErr;
    for (const a of [target, ...PROXIES.map(p => p(target))]) {
      try {
        const r = await fetch(a);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } catch (e) { lastErr = e; }
    }
    throw new TikErr('unavailable', lastErr && lastErr.message);
  }

  async function viaDirect(link, retried) {
    const j = await fetchJsonWithFallback(DIRECT_API + '?hd=1&url=' + encodeURIComponent(link));
    if (!j || j.code !== 0 || !j.data) {
      const code = classify(j && j.msg);
      if (code === 'rate_limited' && !retried) { await sleep(1300); return viaDirect(link, true); }
      throw new TikErr(code, j && j.msg);
    }
    return normalizeTikwm(j.data);
  }

  async function resolve(link) {
    const w = workerUrl();
    let last;
    if (w) {
      try { return await viaWorker(w, link); }
      catch (e) { if (e.fatal) throw e; last = e; }
    }
    try { return await viaDirect(link); }
    catch (e) { if (e.fatal) throw e; last = e; }
    throw last || new TikErr('unavailable');
  }

  // ===== File helpers ========================================================
  function fileName(base, ext) {
    const clean = (base || 'tiktok').replace(/[^\w\-]+/g, '_').slice(0, 40) || 'tiktok';
    return clean + '_' + Date.now().toString(36) + '.' + ext;
  }
  const mb = n => (n / 1048576).toFixed(1) + ' MB';

  const canShareFiles = (() => {
    try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 't.mp4', { type: 'video/mp4' })] })); }
    catch { return false; }
  })();
  const coarse = window.matchMedia && matchMedia('(pointer:coarse)').matches;

  function retype(blob, fallback) {
    const t = blob.type && blob.type !== 'application/octet-stream' ? blob.type : fallback;
    return t === blob.type ? blob : new Blob([blob], { type: t });
  }
  function imgType(blob, url) {
    if (/^image\//.test(blob.type)) return blob.type;
    if (/\.webp(\?|$)/i.test(url)) return 'image/webp';
    if (/\.png(\?|$)/i.test(url)) return 'image/png';
    if (/\.heic(\?|$)/i.test(url)) return 'image/heic';
    return 'image/jpeg';
  }
  const extFor = t => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' }[t] || 'jpg');

  // Blob cache (url -> Promise<Blob>) so prefetch and buttons share one download
  const blobCache = new Map();
  async function fetchBlob(url, onProgress) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const total = +r.headers.get('content-length') || 0;
    if (!r.body || !r.body.getReader) {
      const b = await r.blob(); onProgress && onProgress(b.size, total || b.size); return b;
    }
    const reader = r.body.getReader(); const chunks = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      onProgress && onProgress(got, total);
    }
    return new Blob(chunks, { type: r.headers.get('content-type') || '' });
  }
  function getBlob(url, onProgress) {
    if (!blobCache.has(url)) {
      const p = fetchBlob(url, onProgress).catch(e => { blobCache.delete(url); throw e; });
      blobCache.set(url, p);
    }
    return blobCache.get(url);
  }

  // ===== Progress UI =========================================================
  function showProg(label) { const p = $('prog'); if (p) { p.hidden = false; progress(label || 'Working…', 0, 0); } }
  function hideProg() { const p = $('prog'); if (p) p.hidden = true; }
  function progress(label, got, total, unit = 'bytes') {
    const bar = $('bar'), fill = $('barFill'), txt = $('barText');
    if (!bar) return;
    if (total > 0) {
      bar.classList.remove('indet');
      const pct = Math.min(100, Math.round((got / total) * 100));
      fill.style.width = pct + '%';
      txt.textContent = unit === 'bytes' ? `${label} ${pct}% · ${mb(got)} / ${mb(total)}`
        : unit === 'count' ? `${label} ${got} / ${total}` : `${label} ${pct}%`;
    } else {
      bar.classList.add('indet'); fill.style.width = '';
      txt.textContent = got ? `${label} · ${mb(got)}` : label;
    }
  }

  // ===== Saving / sharing ====================================================
  function saveFile(file) {
    const u = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = u; a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 30000);
    setMsg('Saved ✓ — check your Downloads folder.');
  }
  function openLink(url, name) {
    const a = document.createElement('a');
    a.href = url; a.download = name || ''; a.target = '_blank'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setMsg("Opened in a new tab — long-press the media and choose Download. (A Worker in ⚙ Settings enables one-tap saving.)");
  }
  async function doShare(files) {
    if (!(navigator.canShare && navigator.canShare({ files }))) {
      files.forEach(saveFile); return;
    }
    try { await navigator.share({ files }); setMsg('Shared ✓'); }
    catch (e) {
      if (e && e.name === 'AbortError') return;
      if (e && e.name === 'NotAllowedError') { setMsg('Tap the button once more to confirm sharing.', true); return; }
      throw e;
    }
  }
  async function getFile(url, name, mime, label) {
    showProg(label || 'Downloading');
    try {
      const b = retype(await getBlob(url, (g, t) => progress(label || 'Downloading', g, t)), mime);
      return new File([b], name, { type: b.type });
    } finally { hideProg(); }
  }

  // ===== History =============================================================
  const HKEY = 'tikdl.history';
  const loadHist = () => { try { return JSON.parse(LS.get(HKEY, '[]')) || []; } catch { return []; } };
  const saveHist = l => LS.set(HKEY, JSON.stringify(l.slice(0, 20)));
  function addHist(link, d) {
    const list = loadHist().filter(x => x.link !== link);
    list.unshift({ link, title: d.title, user: d.author.unique_id, nick: d.author.nickname,
      cover: d.cover, photos: d.images.length, ts: Date.now() });
    saveHist(list); renderHist();
  }
  function renderHist() {
    const list = loadHist(), box = $('history');
    box.hidden = !list.length;
    $('histList').innerHTML = list.map((h, i) => `
      <div class="h-item" data-i="${i}">
        <img src="${esc(h.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">
        <div class="h-t"><b>@${esc(h.user || 'tiktok')}${h.photos ? ' · ' + h.photos + ' photos' : ''}</b><small>${esc(h.title || h.link)}</small></div>
        <button class="x" data-del="${i}" aria-label="Remove">✕</button>
      </div>`).join('');
  }
  $('histList').addEventListener('click', e => {
    const del = e.target.closest('[data-del]');
    const list = loadHist();
    if (del) { list.splice(+del.dataset.del, 1); saveHist(list); renderHist(); return; }
    const item = e.target.closest('.h-item');
    if (item && list[+item.dataset.i]) { urlEl.value = list[+item.dataset.i].link; run(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  });
  $('clearHist').addEventListener('click', () => { saveHist([]); renderHist(); });

  // ===== Render result =======================================================
  let renderToken = 0, objUrls = [];
  function revokeUrls() { objUrls.forEach(u => URL.revokeObjectURL(u)); objUrls = []; }

  function render(d) {
    const token = ++renderToken;
    revokeUrls();
    const st = { ready: false, blocked: false, video: null, files: null };
    const isPhotos = d.images.length > 0;
    const base = d.author.unique_id || 'tiktok';
    const videoUrl = d.hd || d.sd;

    resEl.innerHTML = `
      <div class="meta">
        <img src="${esc(d.author.avatar)}" alt="" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">
        <div><b>${esc(d.author.nickname || 'TikTok')}</b><small>@${esc(d.author.unique_id)}</small></div>
      </div>
      <p class="title">${esc(d.title)}</p>
      ${isPhotos
        ? `<div class="grid" id="grid">${d.images.map((s, i) =>
            `<a href="${esc(s)}" target="_blank" rel="noopener" data-i="${i}"><img src="${esc(s)}" alt="Photo ${i + 1}" loading="lazy" referrerpolicy="no-referrer"><span>${i + 1}</span></a>`).join('')}</div>`
        : `<video controls playsinline preload="metadata" poster="${esc(d.cover)}"></video>`}
      <div class="prog" id="prog" hidden><div class="bar" id="bar"><i id="barFill"></i></div><small id="barText"></small></div>
      <div class="actions" id="acts"></div>`;
    resEl.hidden = false;

    const acts = $('acts');
    const vid = resEl.querySelector('video');

    // button factory: runs fn, falls back to opening the link if saving is blocked
    const mk = (label, cls, fn, fb) => {
      const b = document.createElement('button');
      b.textContent = label; if (cls) b.className = cls;
      b.addEventListener('click', async () => {
        b.disabled = true;
        try { await fn(); }
        catch (e) {
          if (e && e.name === 'AbortError') return;
          if (fb) { st.blocked = true; openLink(fb[0], fb[1]); }
          else setMsg('Something went wrong: ' + (e && e.message ? e.message : e), true);
        } finally { b.disabled = false; hideProg(); }
      });
      return b;
    };

    const musicBtn = () => d.music && mk('🎵 Sound (MP3)', 'ghost', async () => {
      saveFile(await getFile(d.music, fileName(base + '_sound', 'mp3'), 'audio/mpeg', 'Downloading'));
    }, [d.music, 'sound.mp3']);

    // ---------- Video ----------
    function buildVideoActions() {
      const shareMode = canShareFiles && coarse && !st.blocked;
      const vname = fileName(base, 'mp4');
      const getVid = async () => st.video || getFile(videoUrl, vname, 'video/mp4', 'Downloading');
      const els = [];
      if (st.blocked) {
        els.push(mk('⬇ Open / download video', 'primary full', async () => openLink(videoUrl, vname)));
      } else if (shareMode) {
        els.push(mk('📤 Save to Gallery / Share', 'primary full', async () => doShare([await getVid()]), [videoUrl, vname]));
        els.push(mk('⬇ Download file', 'ghost', async () => saveFile(await getVid()), [videoUrl, vname]));
      } else {
        els.push(mk(d.hd ? '⬇ Download HD (no watermark)' : '⬇ Download (no watermark)', 'primary full',
          async () => saveFile(await getVid()), [videoUrl, vname]));
      }
      if (d.hd && d.sd) {
        els.push(mk('Standard (smaller)', 'ghost', async () => {
          const f = await getFile(d.sd, fileName(base + '_sd', 'mp4'), 'video/mp4', 'Downloading');
          shareMode ? await doShare([f]) : saveFile(f);
        }, [d.sd, 'video_sd.mp4']));
      }
      if (d.cover) {
        els.push(mk('🖼 Cover image', 'ghost', async () => {
          showProg('Downloading');
          const b = await getBlob(d.cover); const t = imgType(b, d.cover);
          hideProg();
          saveFile(new File([new Blob([b], { type: t })], fileName(base + '_cover', extFor(t)), { type: t }));
        }, [d.cover, 'cover.jpg']));
      }
      const m = musicBtn(); if (m) els.push(m);
      acts.replaceChildren(...els);
    }

    async function prefetchVideo() {
      showProg('Preparing video');
      try {
        const b = retype(await getBlob(videoUrl, (g, t) => { if (token === renderToken) progress('Preparing video', g, t); }), 'video/mp4');
        if (token !== renderToken) return;
        st.video = new File([b], fileName(base, 'mp4'), { type: b.type });
        st.ready = true;
        const u = URL.createObjectURL(b); objUrls.push(u); vid.src = u;
      } catch {
        if (token !== renderToken) return;
        st.blocked = true; vid.src = videoUrl; // <video> can play cross-origin even when fetch() is blocked
        setMsg("Your browser blocked direct saving from this source. Add your own Worker in ⚙ Settings for one-tap saves.");
      } finally { if (token === renderToken) hideProg(); }
      if (token === renderToken) buildVideoActions();
    }

    // ---------- Photos ----------
    function buildPhotoActions() {
      const els = [];
      if (st.blocked) {
        const m = musicBtn(); if (m) els.push(m);
        acts.replaceChildren(...els); return;
      }
      const shareMode = canShareFiles && coarse;
      const zipBtn = (cls) => mk('🗜 Save as ZIP', cls, async () => {
        if (typeof JSZip === 'undefined') throw new Error('ZIP library not loaded');
        showProg('Zipping');
        const zip = new JSZip(); st.files.forEach(f => zip.file(f.name, f));
        const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, m => progress('Zipping', m.percent, 100, 'pct'));
        saveFile(new File([blob], fileName(base + '_photos', 'zip'), { type: 'application/zip' }));
      });
      const indiv = mk('⬇ Save individually', 'ghost', async () => {
        for (const f of st.files) { saveFile(f); await sleep(400); }
        setMsg(`Saved ${st.files.length} photos ✓`);
      });
      if (shareMode) {
        els.push(mk(`📤 Save ${st.files.length} photos to Gallery / Share`, 'primary full', async () => {
          try { await doShare(st.files); }
          catch { setMsg("Couldn't share that many photos at once — use ZIP or individual saves.", true); }
        }));
        els.push(zipBtn('ghost'), indiv);
      } else {
        els.push(zipBtn('primary full'), indiv);
      }
      const m = musicBtn(); if (m) els.push(m);
      acts.replaceChildren(...els);
    }

    async function prefetchPhotos() {
      const urls = d.images; let done = 0, idx = 0;
      showProg('Preparing photos');
      try {
        const out = new Array(urls.length);
        const lane = async () => {
          while (idx < urls.length) {
            const i = idx++;
            out[i] = await getBlob(urls[i]);
            done++; if (token === renderToken) progress('Preparing photos', done, urls.length, 'count');
          }
        };
        await Promise.all([lane(), lane(), lane(), lane()]);
        if (token !== renderToken) return;
        st.files = out.map((b, i) => {
          const t = imgType(b, urls[i]);
          return new File([new Blob([b], { type: t })], fileName(`${base}_${i + 1}`, extFor(t)), { type: t });
        });
        st.ready = true;
      } catch {
        if (token !== renderToken) return;
        st.blocked = true;
        setMsg('Direct saving is blocked for this source — tap a photo to open it, then long-press to save. A Worker (⚙ Settings) fixes this.');
      } finally { if (token === renderToken) hideProg(); }
      if (token === renderToken) buildPhotoActions();
    }

    if (isPhotos) {
      $('grid').addEventListener('click', e => {
        const a = e.target.closest('a[data-i]');
        if (a && st.files) { e.preventDefault(); saveFile(st.files[+a.dataset.i]); }
      });
      acts.replaceChildren(); prefetchPhotos();
    } else {
      buildVideoActions(); prefetchVideo();
    }
  }

  // ===== Main flow ===========================================================
  async function run() {
    const raw = urlEl.value.trim();
    const link = extractLink(raw) || raw;
    if (!isTikLink(link)) { setMsg(ERR_TEXT.bad_link, true); return; }
    urlEl.value = link;
    resEl.hidden = true; $('clip').hidden = true;
    goEl.disabled = true; setMsg('Fetching…');
    try {
      const d = await resolve(link);
      setMsg('');
      render(d);
      addHist(link, d);
    } catch (e) {
      setMsg(ERR_TEXT[e && e.code] || ERR_TEXT.unavailable, true);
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

  // ===== Clipboard suggestion ================================================
  let lastClip = '';
  async function checkClipboard() {
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText || !document.hasFocus()) return;
      const link = extractLink(await navigator.clipboard.readText());
      if (link && link !== lastClip && link !== urlEl.value.trim()) {
        lastClip = link;
        $('clipText').textContent = link; $('clip').hidden = false;
      }
    } catch { /* permission denied or unsupported — ignore */ }
  }
  $('clipUse').addEventListener('click', () => { urlEl.value = lastClip; $('clip').hidden = true; run(); });
  $('clipX').addEventListener('click', () => { $('clip').hidden = true; });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkClipboard(); });

  // ===== Share target / ?url= ================================================
  const qp = new URLSearchParams(location.search);
  const shared = extractLink([qp.get('url'), qp.get('text'), qp.get('title')].filter(Boolean).join(' '));
  if (shared) { urlEl.value = shared; history.replaceState(null, '', location.pathname); run(); }
  else setTimeout(checkClipboard, 400);

  // ===== Settings ============================================================
  $('gear').addEventListener('click', () => {
    const s = $('settings'); s.hidden = !s.hidden;
    if (!s.hidden) $('workerUrl').value = LS.get('tikdl.worker', '') || CFG.WORKER_URL || '';
  });
  const setMsg2 = (t, err) => { const m = $('setMsg'); m.textContent = t; m.className = 'msg' + (err ? ' err' : ''); };
  function readWorkerInput() {
    const v = $('workerUrl').value.trim().replace(/\/+$/, '');
    if (v && !/^https:\/\/[^\s]+$/i.test(v)) { setMsg2('Enter a full https:// URL (or leave empty to disable).', true); return null; }
    return v;
  }
  $('saveWorker').addEventListener('click', () => {
    const v = readWorkerInput(); if (v === null) return;
    LS.set('tikdl.worker', v);
    setMsg2(v ? 'Saved ✓ — the Worker will be used first.' : 'Cleared — using the built-in direct method.');
  });
  $('testWorker').addEventListener('click', async () => {
    const v = readWorkerInput(); if (v === null) return;
    if (!v) { setMsg2('Enter your Worker URL first.', true); return; }
    setMsg2('Testing…');
    try {
      const j = await (await fetch(v + '/')).json();
      j && j.ok ? setMsg2('✓ Worker reachable (v' + j.version + ').') : setMsg2("Reached the URL, but it doesn't look like a TikDL Worker.", true);
    } catch { setMsg2('Could not reach that URL (check the address and ALLOWED_ORIGIN).', true); }
  });

  // ===== Theme ===============================================================
  const THEMES = ['auto', 'dark', 'light'], ICON = { auto: '🌓', dark: '🌙', light: '☀️' };
  function applyTheme(t) {
    const root = document.documentElement;
    if (t === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
    $('themeBtn').textContent = ICON[t];
    const light = t === 'light' || (t === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
    document.querySelector('meta[name=theme-color]').setAttribute('content', light ? '#f6f6f9' : '#0b0b0f');
  }
  let theme = THEMES.includes(LS.get('tikdl.theme', 'auto')) ? LS.get('tikdl.theme', 'auto') : 'auto';
  applyTheme(theme);
  $('themeBtn').addEventListener('click', () => {
    theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    LS.set('tikdl.theme', theme); applyTheme(theme);
  });

  // ===== Install prompt ======================================================
  let deferred;
  const installBtn = $('install');
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; installBtn.hidden = false; });
  installBtn.addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt(); await deferred.userChoice; deferred = null; installBtn.hidden = true;
  });
  window.addEventListener('appinstalled', () => { installBtn.hidden = true; });

  // ===== Service worker + update banner =====================================
  if ('serviceWorker' in navigator) {
    let reloading = false;
    const showUpdate = worker => {
      $('update').hidden = false;
      $('refresh').onclick = () => worker.postMessage('SKIP_WAITING');
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return; reloading = true; location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then(reg => {
        if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (nw) nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(nw);
          });
        });
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
      }).catch(() => {});
    });
  }

  renderHist();
})();
