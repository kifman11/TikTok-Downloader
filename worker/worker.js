// TikDL Worker – Cloudflare Workers (free tier is plenty for personal use)
//
//   GET /api?url=<tiktok link>   -> normalized JSON (media URLs routed through /media)
//   GET /media?u=<url>&name=<f>  -> streams the file back WITH CORS headers (supports Range)
//   GET /                        -> health check
//
// Optional variable ALLOWED_ORIGIN (e.g. https://yourname.github.io, comma-separated for several)
// limits which sites may use your Worker. If unset, any origin may call it.

const VERSION = 2;
const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

// Only these hosts can be proxied via /media (prevents use as an open proxy).
const ALLOWED_HOSTS = [
  'tikwm.com', 'tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokv.com', 'tiktokv.us',
  'byteoversea.com', 'ibytedtos.com', 'muscdn.com',
];

// ---- Resolvers ---------------------------------------------------------------
// Each resolver: async (link) => { title, author:{nickname,unique_id,avatar}, cover, hd, sd, images[], music }
// They are tried in order. To add a fallback service, write another function and append it here.
const RESOLVERS = [resolveTikwm];

class ResolveError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function classify(msg = '') {
  const m = String(msg).toLowerCase();
  if (/limit|too many|frequen/.test(m)) return 'rate_limited';
  if (/private|restrict|login/.test(m)) return 'private';
  if (/not found|removed|delete|no video/.test(m)) return 'not_found';
  if (/pars|invalid|url/.test(m)) return 'bad_link';
  return 'unavailable';
}

function abs(u, origin = 'https://www.tikwm.com') {
  if (!u) return '';
  if (u.startsWith('//')) return 'https:' + u;
  if (u.startsWith('/')) return origin + u;
  return u;
}

async function resolveTikwm(link, retry = true) {
  const r = await fetch('https://www.tikwm.com/api/?hd=1&url=' + encodeURIComponent(link), {
    headers: { 'User-Agent': UA, 'Accept': 'application/json' },
  });
  const j = await r.json().catch(() => null);
  if (!j) throw new ResolveError('unavailable', 'Bad response from resolver');
  if (j.code !== 0 || !j.data) {
    const code = classify(j.msg);
    if (code === 'rate_limited' && retry) { await sleep(1300); return resolveTikwm(link, false); }
    throw new ResolveError(code, j.msg);
  }
  const d = j.data, a = d.author || {};
  const images = Array.isArray(d.images) ? d.images.map(u => abs(u)) : [];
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

// ---- Helpers -----------------------------------------------------------------
function hostAllowed(h) {
  h = h.toLowerCase();
  return ALLOWED_HOSTS.some(s => h === s || h.endsWith('.' + s));
}

function corsFor(request, env) {
  const list = ((env && env.ALLOWED_ORIGIN) || '*').split(',').map(s => s.trim()).filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  const h = {
    'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
    'Access-Control-Allow-Headers': 'Range,Content-Type',
    'Access-Control-Expose-Headers': 'Content-Length,Content-Range,Content-Type,Content-Disposition',
    'Access-Control-Max-Age': '86400',
  };
  if (list.includes('*')) h['Access-Control-Allow-Origin'] = '*';
  else if (list.includes(origin)) { h['Access-Control-Allow-Origin'] = origin; h['Vary'] = 'Origin'; }
  const blocked = !list.includes('*') && origin && !list.includes(origin);
  return { headers: h, blocked };
}

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors },
  });
}

const STATUS = { bad_link: 400, private: 403, not_found: 404, rate_limited: 429, unavailable: 502 };

async function handleApi(url, cors) {
  const link = (url.searchParams.get('url') || '').trim();
  if (!/^https?:\/\/([\w-]+\.)*tiktok\.com\//i.test(link)) {
    return json({ error: 'bad_link' }, 400, cors);
  }
  let last;
  for (const resolve of RESOLVERS) {
    try {
      const d = await resolve(link);
      const px = u => (u ? `${url.origin}/media?u=${encodeURIComponent(u)}` : '');
      return json({
        data: {
          title: d.title,
          author: d.author,
          cover: px(d.cover),
          hd: px(d.hd),
          sd: px(d.sd),
          images: d.images.map(px),
          music: px(d.music),
        },
      }, 200, cors);
    } catch (e) {
      last = e;
      // private / deleted / bad link will not be different on another resolver
      if (['bad_link', 'private', 'not_found'].includes(e.code)) break;
    }
  }
  const code = (last && last.code) || 'unavailable';
  return json({ error: code, message: last && last.message }, STATUS[code] || 502, cors);
}

async function handleMedia(url, request, cors) {
  let target;
  try { target = new URL(url.searchParams.get('u') || ''); } catch { return json({ error: 'bad_link' }, 400, cors); }
  if (!/^https?:$/.test(target.protocol) || !hostAllowed(target.hostname)) {
    return json({ error: 'forbidden_host' }, 403, cors);
  }
  const headers = { 'User-Agent': UA };
  const range = request.headers.get('Range');
  if (range) headers.Range = range;

  // Follow redirects manually so every hop stays on an allowed host.
  let cur = target.toString(), up;
  for (let i = 0; i < 4; i++) {
    up = await fetch(cur, { headers, redirect: 'manual' });
    const loc = up.headers.get('location');
    if (up.status >= 300 && up.status < 400 && loc) {
      const next = new URL(loc, cur);
      if (!hostAllowed(next.hostname)) return json({ error: 'forbidden_host' }, 403, cors);
      cur = next.toString();
      continue;
    }
    break;
  }

  const out = new Headers(cors);
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
    const v = up.headers.get(k);
    if (v) out.set(k, v);
  }
  const name = (url.searchParams.get('name') || '').replace(/[^\w.\-]+/g, '_').slice(0, 80);
  if (name) out.set('Content-Disposition', `attachment; filename="${name}"`);
  out.set('Cache-Control', 'public, max-age=3600');
  return new Response(request.method === 'HEAD' ? null : up.body, { status: up.status, headers: out });
}

export default {
  async fetch(request, env) {
    const { headers: cors, blocked } = corsFor(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (blocked) return json({ error: 'origin_not_allowed' }, 403, {});
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api') return await handleApi(url, cors);
      if (url.pathname === '/media') return await handleMedia(url, request, cors);
      return json({ ok: true, name: 'tikdl-worker', version: VERSION }, 200, cors);
    } catch (e) {
      return json({ error: 'unavailable', message: String((e && e.message) || e) }, 502, cors);
    }
  },
};
