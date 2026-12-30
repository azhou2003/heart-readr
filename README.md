# HeartReadr

HeartReadr turns numbers on displays in a video into a timestamped CSV.

[Download HeartReadr](https://github.com/azhou2003/heart-readr/releases/latest) for Apple silicon Macs or Windows x64 · [Watch the walkthrough](https://heartreadr.anjiezhou.dev/)

## How it works

1. Open an MP4 or MOV and select the displays you want to read.
2. Let HeartReadr extract the numbers. Review flagged readings now or later from History.
3. Export the readings as a CSV.

Videos stay on your computer. Supported codecs are H.264 and H.265 (HEVC).

OCR checks the number in familiar display labels such as `92 PR`, `92PR`, and `HR: 92 bpm`. If the label and number are detected separately, the lower confidence applies. Review shows the original text alongside the numeric reading. Use a period for decimals. Commas, multiple numbers and unfamiliar text still require review.

Once processing finishes, you can export at any point during review. Both CSVs extract a single number from unreviewed OCR results (for example, `82 bpm` becomes `82`). Missing, nonnumeric, ambiguous (`120/80` or `1,234`), and explicitly unreadable values stay blank. Detailed CSV marks unreviewed readings `pending`. Reopen the original job in History to see the original text and saved frames, finish review, and export again.

The OCR confidence cutoffs are 90% for Lenient, 95% for Standard, and 99% for Strict. When samples are at most a second apart, HeartReadr flags large jumps in a region for review. Standard can also accept a reading scoring at least 90% if the samples immediately before and after it independently pass the cutoff and match its text exactly. It never replaces a reading with a neighboring value.

## Run locally

For the desktop app, install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), Node.js 20+, and Python 3.11–3.13. Run these commands from the repository root.

**macOS**

```sh
python3 -m venv .venv/paddle
.venv/paddle/bin/python -m pip install -r worker/requirements-paddle.txt
npm ci
npm run tauri dev
```

**Windows (PowerShell)**

```powershell
py -3.13 -m venv .venv\paddle
.venv\paddle\Scripts\python.exe -m pip install -r worker/requirements-paddle.txt
npm ci
npm run tauri dev
```

**Website:** With Node.js 22, run `npm ci` and `npm run dev` from [`website/`](website/).

## Tech stack

- **Desktop:** React, TypeScript, and Vite for the interface; Tauri and Rust for the native app.
- **Video and OCR:** Python with PyAV, OpenCV, and PP-OCRv6 Medium; SQLite for local job history.
- **Website:** Next.js on Vercel.

## Releases

- **Windows downloads:** [Verify a signed installer in PowerShell](docs/windows-signing.md). HeartReadr uses a self-signed certificate, so Windows may still show an unknown publisher or SmartScreen warning.
- **Desktop:** Before publishing a GitHub Release, [Desktop QA](.github/workflows/desktop-qa.yml) must pass on both macOS and Windows for the release commit. The [Windows installer workflow](.github/workflows/windows-package.yml) builds and smoke-tests the Windows installer; the macOS DMG is built separately.
- **Website:** Vercel deploys the website automatically from `main`. It isn’t bundled with desktop releases.
