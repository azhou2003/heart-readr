# HeartReadr

## Tech stack

- **Desktop:** React, TypeScript, and Vite in a Tauri 2 shell written in Rust
- **Video and tracking:** Python, PyAV (FFmpeg), and OpenCV
- **OCR and storage:** PaddleOCR and PaddlePaddle for recognition; SQLite for local jobs, checkpoints, and review edits

## Application summary

HeartReadr extracts numeric readings from one or more displays in local H.264 MP4 or MOV recordings. It can track moving displays, save and resume a run, and flag uncertain readings for review before CSV export. Video and results stay on the device.

## OCR models evaluated

HeartReadr uses **PP-OCRv6 Medium**. On 120 labeled readings from one recording, Medium read **96** exactly, compared with **83** for PP-OCRv6 Small and **80** for EasyOCR. Medium gave the best accuracy at a comparable manual-review workload in that benchmark. Small and EasyOCR are available for offline benchmarking. The app caches Medium’s model files after the first download and reuses the loaded model within a session.

## Download

Prebuilt setups will be posted under [GitHub Releases](https://github.com/azhou2003/heart-readr/releases): a `.dmg` for macOS on Apple silicon and an installer for Windows x64. No setup has been published yet.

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

Set `HEARTREADR_PADDLE_PYTHON` to use a different Python interpreter. The live UI is available at `http://127.0.0.1:1420` while the dev server is running; use the Tauri window for native dialogs and OCR.

```sh
npm test
npm run build
.venv/paddle/bin/python -m unittest discover -s worker
cargo check --manifest-path src-tauri/Cargo.toml
```
