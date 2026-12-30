# HeartReadr

HeartReadr extracts numeric readings from one or more displays in local MP4 or MOV recordings encoded with H.264 or HEVC (H.265).

## Download and guide

Download the Apple silicon macOS DMG or Windows x64 installer from [GitHub Releases](https://github.com/azhou2003/heart-readr/releases/latest). The [HeartReadr guide](https://heartreadr.anjiezhou.dev/) covers installation and the video-to-CSV workflow.

## Repository layout

- **Desktop app:** `src/` is the React, TypeScript, and Vite interface; `src-tauri/` is the native Rust/Tauri shell; `worker/` is the Python video, tracking, and OCR worker. The app uses PyAV, OpenCV, and PP-OCRv6 Medium, with SQLite for local jobs, checkpoints, and review edits.
- **Website:** `website/` is a standalone Next.js project with its own dependencies and walkthrough media. Vercel builds it from `main` with `website/` as the project root. To work on it locally, use Node.js 22 and run `npm ci` and `npm run dev` from `website/`.

## Desktop releases

The two installer assets are built from the same desktop commit using the packaging scripts in `scripts/`. The packages contain the built desktop interface, native app, and bundled Python worker and runtime. PP-OCRv6 Medium weights are downloaded on first OCR use if missing and cached locally. The website and its media are not bundled; website-only changes can deploy without a new desktop version or installer.

The **Desktop QA** workflow tests the desktop code and builds an unbundled app. The **Windows installer** workflow builds and smoke-tests the Windows setup and uploads it as a CI artifact. The macOS DMG is built separately. Publishing the verified installers to GitHub Releases is a separate step from merging to `main` or deploying the website.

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

On Windows x64, run `./scripts/package-windows.ps1` with PowerShell 7 after `npm ci`. Set `HEARTREADR_WINDOWS_SIGN_COMMAND` to a [Tauri signing command](https://v2.tauri.app/distribute/sign/windows/) for signed builds.
