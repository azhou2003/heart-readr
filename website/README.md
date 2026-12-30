# HeartReadr website

Run `npm ci` and `npm run dev` from `website/` with Node.js 22. Run `npm run build` to check the production build.

The Vercel project uses `website/` as its root, the Next.js preset, and Node.js 22. Connect it to `azhou2003/heart-readr` with `main` as the production branch for Git-based deployments.

`public/previews/` contains silent H.264 walkthroughs and matching WebP posters (1488 × 1008). The clips use captures of the macOS app and native dialogs with animated cursor movements, click highlights and instructions. The Open & select poster also appears in the homepage hero.

The demo uses an 18-second synthetic recording at 20 fps, with Pulse and SpO2 sampled four times per second. Review shows the last two flags: confirming SpO2 against the saved frame and marking a missing Pulse value unreadable. The final table shows rows from the detailed CSV export.
