# TikDL v2 – TikTok Downloader (PWA)

Paste a TikTok link → save the video (HD, no watermark), photo-post images, cover or sound.
Static web app (GitHub Pages) + an optional free Cloudflare Worker for rock-solid downloads.

## What's new in v2
- **Your own Cloudflare Worker** (`worker/worker.js`): resolves links server-side and streams media back with CORS, so files save directly (no "open in new tab"). The app tries Worker → direct resolver → CORS proxies.
- **Gallery-friendly saving:** on phones the main button opens the share sheet (Save to Gallery, WhatsApp, etc.). "Download file" is still there.
- **Photo posts:** save all as one **ZIP**, share them all at once, or save individually.
- **Progress bar** while the file downloads.
- **Recent history** (stored on your device only).
- **Clipboard detection:** copy a TikTok link, open the app, tap "Use".
- **Cover image** and **sound (MP3)** buttons.
- **Update banner** ("New version available → Refresh").
- **Clear error messages** (private, deleted, rate-limited, service down).
- **Light / dark / auto theme.**

## 1) Deploy the app on GitHub Pages
1. Create a repo (e.g. `tikdl`) and upload **everything in this folder except `worker/`** (keep `icons/` and `vendor/`; uploading `worker/` too is harmless).
2. Settings → Pages → *Deploy from a branch* → `main` / `(root)`.
3. Live at `https://<username>.github.io/tikdl/` after ~1 minute.

## 2) (Recommended) Deploy the Worker – free, ~3 minutes
**Dashboard method (no tools needed)**
1. Sign up at cloudflare.com → **Workers & Pages → Create → Create Worker** → name it `tikdl` → Deploy.
2. **Edit code** → replace everything with the contents of `worker/worker.js` → **Deploy**.
3. Copy the URL, e.g. `https://tikdl.yourname.workers.dev`.
4. *(Optional, recommended)* Worker → Settings → Variables → add `ALLOWED_ORIGIN` = `https://<username>.github.io` so only your site can use it.

**CLI method:** `cd worker && npx wrangler deploy`

**Tell the app about it** – either:
- open the app → ⚙ Settings → paste the URL → **Save** → **Test**, or
- edit `config.js` and set `WORKER_URL`, then commit.

## 3) Install on your phone
- **Android (Chrome):** open the URL → ⋮ → **Install app** (or tap the in-page button).
- **iPhone (Safari):** Share → **Add to Home Screen**.
- Android bonus: after installing, **TikTok → Share → TikDL** fills the link automatically.

## Maintenance
- The Worker's resolver list is at the top of `worker.js` (`RESOLVERS`). If the current service breaks, add another resolver function there; the app needs no changes.
- Direct-mode resolver URL is `DIRECT_API` at the top of `app.js`.
- After editing app files, bump `CACHE` in `sw.js` (`tikdl-v3`, …). Phones will show the update banner.
- Quality check: Chrome DevTools → Lighthouse → *Progressive Web App*.

## Notes
- Only download content you own or have permission to save; TikTok's terms restrict downloading.
- JSZip (vendored in `vendor/`) is MIT/GPLv3 dual-licensed; see `vendor/JSZIP-LICENSE.md`.
