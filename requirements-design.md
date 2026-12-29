# HeartReadr overhaul — requirements and design

This document is the implementation handoff and the source of truth for HeartReadr's behavior. It does not require access to the design conversation.

## Start here

- **Visual reference:** Open [`design-prototypes/index.html`](design-prototypes/index.html) to see the approved layout and click through the demo. Keep the entire `design-prototypes/` directory together; the HTML uses sibling CSS, JavaScript, and image assets. The prototype is a visual and interaction reference, not a production codebase. Its simulated processing, sample values, storage, and timing do not define implementation behavior; the requirements below do.
- **Legacy compatibility:** The desktop app replaces the Tkinter application and preserves its single-region CSV format.
- **Core workflow:** Select a local video → scrub and select one or more named regions → choose sampling and review settings → process → resolve flagged readings → export CSV. Open history to revisit review, export a completed run, or resume processing from a checkpoint. Reselect a region during processing only when opt-in tracking triggers the loss rule below.
- **Scope for the first pass:** Get real video import, one end-to-end OCR run, review, and CSV export working through the React/Tauri UI and Python worker. Then complete multi-region behavior, durable history and checkpoint/resume, opt-in tracking, and platform packaging. Keep editing of past results and imported CSVs lower priority. Follow the benchmark to choose which OCR model or models ship; the prototype does not select one.

## Desktop design

- The [interactive prototype](design-prototypes/index.html) shows the approved video-first desktop workspace with a warm cream, blush, and berry palette. The left side of the application header uses the **HeartReadr** name and the [original HeartReadr icon](icon/heartreader-icon.png), which also serves as the favicon.
- The right side of the header has shortcuts to open the GitHub repository in the system browser and open the application’s folder in the system file manager. In development, open the checkout. In an unbundled build, open the executable’s folder; in a macOS bundle, reveal the `.app` in Finder. Keep the documentation icon disabled until the how-to site is available.

## Platform and architecture

- At launch, support macOS 15 or later on Apple silicon, Windows 10 22H2 (build 19045) on x64, and Windows 11 25H2 or later on x64. Verify the packaged app on each target. The Windows 10 target is a QA baseline; the application does not block other Windows 10 builds. Linux, iOS, and Android are out of scope.
- Build the desktop UI with React and Tauri. Keep video analysis, region tracking, and OCR in Python.
- Distribute prebuilt direct downloads: a signed, notarized macOS app in a DMG and a signed Windows installer. Bundle the Python worker and its runtime dependencies so users can run the app without installing Python or build tools.

## Video import

- Support H.264 in MP4 and MOV at launch. Include HEVC in those containers if users' phone recordings need it and both preview and processing pass on macOS and Windows.
- Detect the container and video codec from the selected file. Do not require users to select a format or codec.
- Keep the app responsive and show opening progress while validating the local video and preparing its first frame. Show an indeterminate indicator when progress can't reliably be estimated. Keep the prior workspace if opening fails.

## Region selection and sampling

- Show the first frame by default. Let users play or pause the source preview, scrub, or jump using real frame thumbnails to find a clear frame. Pause playback when scrubbing, jumping, or starting to draw a region.
- Allow multiple numeric regions in one run while keeping the common single-region workflow straightforward.
- Name regions automatically (for example, **Region 1** and **Region 2**) and let users rename them before processing. Require distinct names within a run and reserve `time_stamp_in_sec` so the basic CSV has unambiguous headers. Use region names in review and export.
- Use one sampling rate per run and read all selected regions from the same sampled frames so their results align by timestamp.
- Process from the beginning of the video by default, even if the user selected the region on a later frame.
- Show the source video's FPS when available and let the user choose the number of readings per second.
- For constant-frame-rate video, allow only sampling rates that divide the source FPS into a whole number of frames per sample. At 30 FPS, 5 samples/sec takes every sixth frame; 7 samples/sec is unavailable.
- Default to 5 samples/sec when it is a valid rate, otherwise use the valid rate closest to 5. If the source FPS is below 5, default to sampling every frame. Calculate fractional rates using the source FPS and a whole-number frame interval rather than rounding FPS first. At 24 FPS, the closest rate is 4.8 samples/sec (every fifth frame); at 29.97 FPS, sampling every sixth frame yields about 4.995 samples/sec. Label choices with both the rate and frame interval.
- For variable-frame-rate video, keep a fixed frame interval and label the samples-per-second rate as approximate, based on the video's average FPS. Record each sample's actual source timestamp.
- Require usable source frame timestamps. If they are unavailable or unreliable, explain why the video cannot be processed rather than estimating timestamps from frame numbers.
- Test that the selected preview region maps to the correct source pixels when the rendered video occupies only part of the preview. Include input edge cases in the test plan.
- Use fixed regions by default. Let users opt in to dynamic region tracking to follow selected displays through camera shake and minor movement.
- Use the frame on which each region was selected as its tracking reference. Flag earlier samples if the region cannot be located reliably. Apply the tracking-loss pause rule only after the tracker has acquired that region.
- During temporary tracking uncertainty, keep processing, try to reacquire the affected region, and flag its uncertain samples for review. Pause the run and ask the user to reselect the affected region only when tracking is completely lost, indicated by sustained consecutive samples with no text detected in that region.
- Start with a tracking-loss threshold of at least 5 seconds of video time and at least 3 consecutive samples with no text detected in the affected region. Tune the threshold on real footage.

## OCR and manual review

- Benchmark PP-OCRv6 Small and Medium against EasyOCR on the same labeled frames from real footage.
- Use `Copy of IMG_0251.MP4` from the project owner's Downloads folder as the shared OCR benchmark video. It is about 13 minutes long, with little camera movement, though some objects may briefly enter and leave the frame. This is a local input outside the repo; do not copy it into the project. The initial benchmark used the same labeled sample across the recording for every model; no full-video rerun is required. Keep the sampled frames, regions, labels, and test machine consistent when comparing models.
- Prioritize reading accuracy over model size and runtime. Use benchmark results to compare exact readings and wrong readings accepted automatically at similar manual-review workloads. Prefer the lighter model when a substantially larger one does not show a repeatable, meaningful gain overall or on a display type important to users.
- The app uses **PP-OCRv6 Medium** as its only OCR model. Keep other engines available only for offline benchmarking. Finished results from older models remain readable and exportable; unfinished runs made with a different model must start over to avoid mixing engines within a checkpoint.
- Download the model files on first OCR use only if they are missing from the local model cache. Reuse the cached files across app launches and reuse the loaded model across runs and resumes within an app session. A new app session loads the local files into memory again. An intact cache should allow OCR without an internet connection.
- Accept whole numbers, decimals with a period, and negative values. Flag ambiguous separators for review rather than guessing their meaning.
- Offer **Lenient**, **Standard** (default), and **Strict** review presets per run. Calibrate the cutoffs separately for each OCR model and explain that stricter settings send more readings to review.
- Flag low-confidence, missing, malformed, and ambiguous readings for review, as well as readings flagged by tracking. Save the source frame for every flagged reading, including when no OCR confidence score is available, so the user can inspect it and enter or correct the reading before final export.
- Require users to confirm, correct, or mark each flagged reading as unreadable before final export. Save review progress so users can return to it later.

## Export

- Offer a basic CSV for readings and a detailed CSV with OCR confidence and review status. Preserve the existing `time_stamp_in_sec` and `value_per_frame` columns in the basic CSV for single-region runs.
- For multi-region runs, the basic CSV uses one row per timestamp and one column per named region. The detailed CSV uses one row per timestamp and region, with separate fields for the reading, OCR confidence, and review status.
- Keep the timestamp and region for unreadable readings. Leave the reading value blank in both CSVs and record the unreadable status in the detailed CSV.
- Image and plot file exports are out of scope.

## Progress and history

- Keep the UI responsive during processing. Show a progress bar, estimated processing time remaining, and source video time remaining when known. Offer an optional preview of sampled frames with selected regions outlined, updated at most a few times per second.
- Save processing checkpoints based on elapsed run time, independent of the video's timeline. Default to saving every 15 minutes. Let the user choose 5, 10, 15, 20, 25, or 30 minutes.
- Provide **Save and stop** during processing. Write a checkpoint at the first safe processing boundary after the request, without waiting for the scheduled checkpoint interval. Stop once the checkpoint is saved successfully.
- Support resuming from a saved checkpoint. The user must select the same source video, and processing settings stay fixed to the original run.
- Save runtime tracking state separately from locked processing settings, including any region corrections made during the run. Record the last sample completed for all regions and resume from the next sample without losing or duplicating readings.
- On resume, show the expected filename and open the file picker in the original folder if it is available. Verify the selected video against a full-file content fingerprint computed at the start of the original run. Accept moved, renamed, or byte-identical copies; reject files whose contents differ.
- Store job history in a persistent local application data directory so users can return to it after closing the app.
- Keep results, review edits, and saved review frames until the user deletes the job. Leave the original video in place and show each job's local disk usage.
- Let users edit results in the app by opening a past result or importing a CSV. Treat this as a lower-priority feature.

## Implementation acceptance checks

| Area | Verify through the application |
| --- | --- |
| Import and ROI | Open supported MP4 and MOV recordings without selecting a codec. Opening a large file shows progress and keeps the window responsive. Play, pause, scrub, and jump to the timestamp shown on a timeline thumbnail. On a preview with padding or rotation, the box maps to the intended source pixels. Selecting a region on a later frame still processes from the beginning. |
| Sampling | At 30 FPS, 5 readings/sec selects every sixth frame; 7 is unavailable. At 24 FPS, the default is 4.8 readings/sec. For variable FPS, the UI labels the rate approximate and output uses the actual source timestamps. Unusable timestamps produce an explicit error. All regions share each sampled frame. |
| Tracking | Regions stay fixed by default. With tracking enabled, a later reference frame does not cause an early pause; temporary uncertainty produces flags. Once acquired, a region only triggers the pause after meeting both loss thresholds. Test this separately from the mostly stable OCR benchmark clip. |
| Processing and resume | The UI stays usable during processing. **Save and stop** completes a checkpoint without waiting for the periodic timer. After reopening the app, a byte-identical renamed source resumes with the original settings, region corrections, and next unprocessed sample; a changed source is rejected. |
| Review and export | A flagged reading with no OCR score still has a saved frame. Review survives reopening and blocks final export until every flag is resolved. Verify the single-region headers, both multi-region layouts, and blank values for unreadable readings, with status in the detailed CSV. |
| History and release | A saved job is accessible after restart and exposes its disk usage without copying the source video. On clean supported macOS and Windows machines, install, open, process a test clip, and export without installing Python or build tools. |

## Still to be done

- Run the desktop workflow on Windows 10 22H2 x64, Windows 11 25H2 x64, and macOS 15 on Apple silicon. Record the exact tested OS builds and manually verify native open/save dialogs and header shortcuts on each.
- Validate OCR accuracy and review thresholds on independently labeled recordings beyond the initial benchmark. Validate tracking and loss thresholds on naturally shaky footage.
- Evaluate HEVC only if recordings require it and both preview and processing pass on the supported platforms.
- After feature work and platform QA, publish the how-to site and connect the documentation shortcut.
- Complete release packaging separately: bundle Python and its dependencies, sign and notarize the macOS DMG, sign the Windows installer, and test the installers on clean machines for each target.
