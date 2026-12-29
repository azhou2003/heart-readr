# HeartReadrApp

HeartReadr reads numeric displays in local video recordings. The desktop overhaul uses React and Tauri for the workspace and a Python worker for video decoding and OCR.

## Desktop development

Install the [Tauri development prerequisites](https://v2.tauri.app/start/prerequisites/), Node.js 20 or newer, and Python 3.11–3.13. From the repository root on macOS:

```sh
python3 -m venv .venv/paddle
.venv/paddle/bin/python -m pip install -r worker/requirements-paddle.txt
npm ci
npm run tauri dev
```

On Windows PowerShell:

```powershell
py -3.13 -m venv .venv\paddle
.venv\paddle\Scripts\python.exe -m pip install -r worker/requirements-paddle.txt
npm ci
npm run tauri dev
```

The desktop app uses PP-OCRv6 Medium. It downloads its detector and recognizer on the first OCR run if they are missing from the local PaddleX cache. Subsequent launches load the cached files without downloading them again, and each open app session reuses one loaded model across runs and resumes. `HEARTREADR_PADDLE_PYTHON` can point to a different interpreter.

The launch verification targets are macOS 15 on Apple silicon, Windows 10 22H2 (build 19045) on x64, and Windows 11 25H2 on x64. See [QA.md](QA.md) for what has been verified.

## Use HeartReadr

Open an H.264 MP4 or MOV. HeartReadr shows progress while checking the local video and preparing its first frame. Play the preview, scrub, or click a timeline thumbnail to find a clear frame, then draw a box around each numeric display. Give each region a distinct name. The **Sampling** tab sets the rate, review preset, and elapsed-time checkpoint interval. OCR starts at the first frame and samples all regions together.

Use **Save and stop** to checkpoint the current run. In **History**, open that job and choose the original source or an unchanged copy. History stores readings, review edits, and evidence frames in the app’s local data directory; it does not copy the video. Existing completed results from earlier OCR models remain available. Unfinished jobs made with a different model need a new run.

Review flagged readings against their saved frames and confirm, correct, or mark each one unreadable before exporting. Basic CSV retains the legacy headers for a single region. Detailed CSV includes the region, OCR confidence, and review status. Use **History → Import CSV** to edit an existing HeartReadr export.

For camera shake or small shifts, enable **Track moving displays** in Sampling. Draw the region on a clear reference frame with visible detail around the numbers. After acquisition, processing pauses when a streak of at least three samples with no detected text spans five seconds of video. Scrub to a clear frame, redraw the region, and resume the same run.

The live UI is also available at `http://127.0.0.1:1420` while the dev server is running; use the Tauri window for native dialogs and OCR.

The header links to GitHub and opens the app folder. A development run opens the checkout; an unbundled build opens the executable’s folder. On macOS, a bundled build reveals its `.app` in Finder. The documentation icon is a placeholder.

```sh
npm test
npm run build
.venv/paddle/bin/python -m unittest discover -s worker
cargo check --manifest-path src-tauri/Cargo.toml
```

See [requirements-design.md](requirements-design.md) for the desktop requirements and [design-prototypes/index.html](design-prototypes/index.html) for the approved design reference.

See [QA.md](QA.md) for the desktop test and benchmark procedure.
