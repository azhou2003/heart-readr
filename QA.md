# Desktop QA

## Run the checks

```sh
npm test
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
.venv/paddle/bin/python -m unittest discover -s worker
```

Generate disposable H.264 fixtures outside the repository:

```sh
.venv/paddle/bin/python -m worker.qa_fixtures /path/to/new/heartreadr-fixtures
```

- **Moving dual-region MP4:** Open `moving-dual.mp4` and scrub to `00:06.00`. Draw `Pulse` over upright source pixels `(68,79)–(176,125)` and `Offset` over `(202,10)–(311,55)` on the 320×180 preview. Track moving displays and sample every frame at 2 FPS. The early lead-in and brief occlusion should be flagged; Pulse should first pause at `00:17.00`. Save and stop. Relaunch, open History, and verify `changed.mp4` is rejected and `renamed.mp4` is accepted. The paused region should be restored. At `00:18.50`, redraw Pulse at `(154,81)–(262,127)` and resume. Saving again at this point and reopening should keep the correction. The final job has 52 timestamps with two readings each.
- **Review and export:** On that job verify that saved frames open, the CSV buttons are locked until every flag is resolved, and unreadable readings have blank values. Reopen the job to verify review edits persisted. Import the detailed CSV, edit a reading, and delete the imported job; the file itself should remain.
- **Rotated VFR MOV:** Open `portrait-vfr.mov`. Drawing from padding should do nothing. Draw around the upright reading using `(45,106)–(140,160)` on the 180×320 source. Sample every frame. Expect seven timestamps in the basic CSV, at `[0, 1, 5, 12, 23, 36, 47] / 30` seconds, with `time_stamp_in_sec,value_per_frame` as the header.

Use `HEARTREADR_DATA_DIR` to isolate the desktop job store for a QA run. Native file pickers and save dialogs still need manual checks on both platforms. Windows 11 execution and the minimum supported macOS 15 version have not been verified. Signed installation and bundled Python are release work.

The workflow above passed in the macOS Tauri WebView on an Apple M1. The automated run supplied file paths directly. The exported files were checked for both multi-region layouts, the legacy single-region header, the corrected negative decimal, blank unreadable values, and the original VFR timestamps.

The layout pass exercised eight screens in Chromium and WebKit at 400, 640, 820, 901, and 1240 pixels wide, including the 640×600 desktop minimum. It replayed real worker output from disposable fixtures to hold processing and pause states on screen. Checks included long filenames and region names, horizontal overflow, preview annotations, spacing above **Save and stop**, and returning from History without losing a draft.

The macOS Tauri app completed two real OCR runs with one initialization of the Medium detector and recognizer. The header controls were checked, and the GitHub and application-folder commands dispatched to macOS. A separate worker test verified the first download into an empty cache, continued processing after save/stop and resume, and ran again after restart with network proxies pointed at an unreachable endpoint. The cached model files were unchanged.

## OCR model benchmark

On Apple silicon macOS, all three engines decoded the full 13:09 local benchmark recording and read the same 40 frames, sampled every 600 source frames. Three manually labeled displays per frame gave 120 readings. The SpO₂ box intentionally retained part of a nearby label, testing rejection of mixed text along with two clean boxes. A separate generated suite used 60 known readings including negatives, punctuation, obscured digits, and blanks. Neither the source footage nor its labels are stored in the repository.

| Model | Real exact | Real Standard review / wrong auto | Generated exact | Generated Standard review / wrong auto | Generated run time |
| --- | ---: | ---: | ---: | ---: | ---: |
| EasyOCR | 80/120 | 46 / 0 | 43/60 | 19 / 11 | 5.05 s |
| PP-OCRv6 Small | 83/120 | 41 / 0 | 58/60 | 18 / 0 | 1.95 s |
| PP-OCRv6 Medium | 96/120 | 39 / 0 | 58/60 | 22 / 0 | 5.15 s |

The Standard cutoffs were calibrated on these cases, not on a separate validation dataset. Medium is the only model in the desktop app because it had the highest real-footage exact count at a comparable review workload. Small and EasyOCR remain offline benchmark candidates. This is one camera and monitor; the observed error rates do not generalize to other recordings.

To rerun the generated comparison, use the same `numeric-edge-cases.mp4`, `regions.json`, and `labels.csv` in all three runs. For the real recording, the upright source boxes were ECG `[1390,340,1540,420]`, SpO₂ `[1050,835,1240,972]`, and temperature `[302,765,425,826]`. The labels CSV uses `frame,region,reading` with zero-based decoded frame indices. Use the Paddle interpreter for Small and Medium. For EasyOCR, create a separate environment and install `worker/requirements.txt` in it:

```sh
.venv/paddle/bin/python -m worker.benchmark \
  /path/to/video.mp4 /path/to/regions.json --interval 600 \
  --model paddle-medium --labels /path/to/labels.csv --observations /path/to/medium.csv
```

Use `--limit` for a speed-only subset and `--score-only` to rescore existing observations against labels without rerunning OCR.
