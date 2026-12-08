# TikDL – TikTok Downloader (PWA)

Static, installable web app. Paste a TikTok link → download the video (HD, no watermark),
photo-post images, or the sound. No server or build step.

## Deploy on GitHub Pages
1. Create a new repo (e.g. `tikdl`) and upload **all files in this folder** (keep the `icons/` folder).
2. Repo → **Settings → Pages** → Source: *Deploy from a branch* → Branch: `main` / `(root)` → Save.
3. After ~1 minute it's live at `https://<your-username>.github.io/tikdl/`.

## Install on your phone
- **Android (Chrome):** open the URL → ⋮ menu → **Install app** / **Add to Home screen**
  (or tap the in-page "Add to Home screen" button).
- **iPhone (Safari):** open the URL → Share → **Add to Home Screen**.
- Once installed on Android you can use **TikTok → Share → TikDL** to auto-fill the link.

## How it works / maintenance
`app.js` calls a public resolver (`API` constant at the top) to get no-watermark media URLs.
If it stops working, change that one line to another compatible endpoint.
After updating files, bump `CACHE` in `sw.js` (e.g. `tikdl-v2`) so phones pick up the new version.

## Notes
Only download content you own or have permission to save.
