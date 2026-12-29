# HeartReadr website

Run `npm ci` and `npm run dev` from `website/` with Node.js 22. Run `npm run build` to check the production build.

The Vercel project uses `website/` as its root, the Next.js preset, and Node.js 22. Connect it to `azhou2003/heart-readr` with `main` as the production branch for Git-based deployments.

`public/previews/` contains edited, silent MP4 clips and their posters. They show the macOS app processing a synthetic two-display recording with one missing Pulse value, so the review step shows a real flag.
