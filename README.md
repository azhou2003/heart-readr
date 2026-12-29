# HeartReadr

HeartReadr extracts numeric readings from one or more displays in local MP4 or MOV recordings encoded with H.264 or HEVC (H.265).

## OCR models evaluated

HeartReadr uses **PP-OCRv6 Medium**.

## Tech stack

- **Desktop:** React, TypeScript, and Vite in a Tauri 2 shell written in Rust
- **Video and tracking:** Python, PyAV (FFmpeg), and OpenCV
- **OCR and storage:** PaddleOCR and PaddlePaddle for recognition; SQLite for local jobs, checkpoints, and review edits

## Download

Prebuilt setups will be posted under [GitHub Releases](https://github.com/azhou2003/heart-readr/releases): a `.dmg` for macOS on Apple silicon and an installer for Windows x64.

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

To package an Apple silicon DMG after `npm ci`, run `bash scripts/package-macos.sh`. The image is written to `dist-release/`. Set `APPLE_SIGNING_IDENTITY` to a Developer ID Application identity and `HEARTREADR_NOTARY_PROFILE` to its `notarytool` Keychain profile for a signed, notarized build; otherwise the script produces an ad hoc build for local testing.

On Windows x64, run `./scripts/package-windows.ps1` with PowerShell 7 after `npm ci`. The **Windows installer** GitHub Actions workflow also builds and smoke-tests the setup. Set `HEARTREADR_WINDOWS_SIGN_COMMAND` to a [Tauri signing command](https://v2.tauri.app/distribute/sign/windows/) for signed builds.
