# HeartReadr website

See the [project README](../README.md#run-locally) for local setup. Run `npm run build` from `website/` to check the production build.

## Vercel settings

- **Root directory:** `website/`
- **Framework preset:** Next.js
- **Node.js:** 22
- **Production branch:** `main`

## Downloads

The homepage checks GitHub's latest stable release at build time and refreshes
on demand after five minutes. The first request after expiry can see the previous
release while Next.js refreshes in the background. Both versioned installers
must finish uploading before the links change. Failed refreshes keep the last
successful page; a build without release data falls back to v0.1.4.

## Walkthrough media

[`public/previews/`](public/previews/) holds the silent H.264 clips and matching WebP posters (1488 × 1008). The homepage hero also uses `select.webp`.
