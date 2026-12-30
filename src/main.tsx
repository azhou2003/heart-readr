import { useEffect, useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, BookOpen, BoxSelect, Download, FileVideo, FolderOpen, Github, History, Pencil, Play, Plus, ScanLine, SlidersHorizontal, Trash2, Video as VideoIcon } from "lucide-react";
import { BlankFrame, Preview, SourcePreview } from "./Preview";
import { chooseVideo, deleteJob, documentationUrl, importCsv, inspectVideo, listJobs, loadJob, native, ocrModel, openAppFolder,
  openDocumentation, openRepository, processVideo, repositoryUrl, respondToRun, seek, type Frame, type ImportProgress, type Job, type JobSummary, type Preset, type Progress,
  type Region, type Settings, type Video } from "./desktop";
import { JobReview } from "./review";
import { Panel } from "./Panel";
import { clock, maxSamplingRate, rateLabel, sampledFrameCount, samplingInterval, type Box } from "./video";
import mark from "../icon/heartreader-icon.png";
import "./styles.css";

type Screen = "regions" | "sampling" | "processing" | "review" | "export" | "history";
const tools = [
  ["regions", "Frame & regions", BoxSelect],
  ["sampling", "Run settings", SlidersHorizontal],
  ["review", "Review readings", ScanLine],
  ["export", "Export", Download],
] as const;
const colors = ["#fb908d", "#80e0c9", "#bfa6ff", "#f4c96e"];

function App() {
  const [screen, setScreen] = useState<Screen>("regions");
  const [video, setVideo] = useState<Video | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [position, setPosition] = useState(0);
  const [seeking, setSeeking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [nextRegion, setNextRegion] = useState(1);
  const [drawing, setDrawing] = useState<string | null>(null);
  const [rate, setRate] = useState(1);
  const [intervalText, setIntervalText] = useState("1");
  const [customInterval, setCustomInterval] = useState(false);
  const [preset, setPreset] = useState<Preset>("standard");
  const [checkpointMinutes, setCheckpointMinutes] = useState(15);
  const [showPreview, setShowPreview] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [samplePreview, setSamplePreview] = useState<Progress | null>(null);
  const [correction, setCorrection] = useState<{ box: Box; time: number } | null>(null);
  const [sendingCorrection, setSendingCorrection] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [readyToStop, setReadyToStop] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [history, setHistory] = useState<JobSummary[]>([]);
  const [historyReturn, setHistoryReturn] = useState<Screen | null>(null);
  const [resume, setResume] = useState<JobSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<JobSummary | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const setup = screen === "regions" || screen === "sampling";
  const reviewing = screen === "review" || screen === "export";
  const pause = screen === "processing" ? progress?.pause : undefined;
  const canSeek = setup || !!pause;
  const interval = Number(intervalText);
  const validInterval = Number.isSafeInteger(interval) && interval >= 1;
  const samples = video && (!customInterval || validInterval)
    ? sampledFrameCount(video.frames, customInterval ? interval : samplingInterval(video.fps, rate)) : 0;
  const commonRates = video ? Math.min(maxSamplingRate(video.fps), 120) : 0;
  const usedNames = regions.map(region => region.name.trim().toLowerCase());
  const namesValid = new Set(usedNames).size === usedNames.length &&
    usedNames.every(name => name && name !== "time_stamp_in_sec");
  const overlays = regions.map((region, index) => ({ ...region, color: colors[index % colors.length] }));

  useEffect(() => {
    if (!video || !canSeek) return;
    if (frame?.time === position) {
      setSeeking(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      const result = position === 0 ? Promise.resolve(video.first) : seek(video.path, position);
      result.then(
        preview => { if (active) { setFrame(preview); setSeeking(false); } },
        issue => { if (active) { setError(String(issue)); setPosition(frame?.time ?? 0); setSeeking(false); } },
      );
    }, 100);
    return () => { active = false; window.clearTimeout(timer); };
  }, [video, position, canSeek]);

  useEffect(() => {
    if (!pause) return;
    setFrame(pause.frame);
    setPosition(pause.frame.time);
    setSeeking(false);
    setCorrection(null);
    setDrawing(pause.region);
  }, [pause?.sample, pause?.region]);

  function showVideo(next: Video) {
    setVideo(next);
    setFrame(next.first);
    setPosition(0);
    setSeeking(false);
  }

  async function inspectSource(path: string) {
    setImportProgress({ stage: "scan", fraction: null });
    try {
      return await inspectVideo(path, setImportProgress);
    } finally {
      setImportProgress(null);
    }
  }

  async function openVideo() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const path = await chooseVideo();
      if (!path) return;
      const next = await inspectSource(path);
      showVideo(next);
      setJob(null);
      setRegions([]);
      setNextRegion(1);
      setDrawing(null);
      setTracking(false);
      const initial = Math.min(5, maxSamplingRate(next.fps));
      setRate(initial);
      setIntervalText(String(Math.round(samplingInterval(next.fps, initial))));
      setCustomInterval(false);
      setScreen("regions");
    } catch (issue) { setError(String(issue)); }
    finally { setBusy(false); }
  }

  async function showHistory(returnTo: Screen | null = null) {
    setHistoryReturn(returnTo);
    setScreen("history");
    setResume(null);
    setDeleteTarget(null);
    setBusy(true);
    setError("");
    try { setHistory(await listJobs()); }
    catch (issue) { setError(String(issue)); }
    finally { setBusy(false); }
  }

  async function openJob(item: JobSummary) {
    setDeleteTarget(null);
    if (!item.complete) {
      setResume(item);
      setError("");
      return;
    }
    setBusy(true);
    setError("");
    try {
      setJob(await loadJob(item.id));
      setScreen("review");
    } catch (issue) { setError(String(issue)); }
    finally { setBusy(false); }
  }

  async function removeJob(item: JobSummary) {
    setBusy(true);
    setError("");
    try {
      await deleteJob(item.id);
      setHistory(entries => entries.filter(entry => entry.id !== item.id));
      if (job?.id === item.id) setJob(null);
      setDeleteTarget(null);
    } catch (issue) { setError(String(issue)); }
    finally { setBusy(false); }
  }

  async function openCsv() {
    setBusy(true);
    setError("");
    try {
      const result = await importCsv();
      if (result) { setJob(result); setScreen("review"); }
    } catch (issue) { setError(String(issue)); }
    finally { setBusy(false); }
  }

  function leaveHistory() {
    if (!historyReturn) return;
    setError("");
    setNotice("");
    setScreen(historyReturn);
  }

  function scrub(time: number) {
    if (position === time) return;
    setError("");
    setSeeking(true);
    setPosition(time);
  }

  function showPlaybackFrame(next: Frame) {
    setFrame(next);
    setPosition(next.time);
  }

  function selectBox(box: Box) {
    if (!frame || seeking || !drawing) return;
    if (box[2] - box[0] < 2 || box[3] - box[1] < 2) {
      setError("Drag a larger box around the full reading.");
      return;
    }
    setError("");
    if (pause) {
      setCorrection({ box, time: frame.time });
    } else if (drawing === "new") {
      let number = nextRegion;
      while (usedNames.includes(`region ${number}`)) number++;
      setRegions([...regions, { id: String(nextRegion), name: `Region ${number}`, box, referenceTime: frame.time }]);
      setNextRegion(number + 1);
    } else {
      setRegions(regions.map(region => region.id === drawing ? { ...region, box, referenceTime: frame.time } : region));
    }
    setDrawing(null);
  }

  async function launch(request: Settings | { id: string; path: string }) {
    setError("");
    setNotice("");
    setDrawing(null);
    setCorrection(null);
    setSendingCorrection(false);
    setReadyToStop(false);
    setStopping(false);
    setSamplePreview(null);
    setProgress(null);
    setScreen("processing");
    try {
      const result = await processVideo(request, update => {
        setReadyToStop(true);
        setProgress(update);
        setSendingCorrection(false);
        if (update.image) setSamplePreview(update);
      });
      if ("rows" in result && result.complete) {
        setJob(result);
        setScreen(result.rows.some(row => row.status === "pending") ? "review" : "export");
      } else {
        await showHistory();
        setNotice(`Checkpoint saved: ${result.savedSamples.toLocaleString()} / ${result.total.toLocaleString()} samples.`);
      }
    } catch (issue) {
      setError(String(issue));
      setScreen("id" in request ? "history" : "sampling");
    } finally { setBusy(false); }
  }

  function start() {
    if (busy || !video || !samples || !regions.length || !namesValid || seeking) return;
    void launch({
      path: video.path, size: [video.first.width, video.first.height], preset,
      ...(customInterval ? { interval } : { rate }),
      checkpointMinutes, showPreview, regions: regions.map(region => ({
        ...region, referenceTime: tracking ? region.referenceTime : null,
      })),
    });
  }

  async function resumeJob(item: JobSummary) {
    setBusy(true);
    setError("");
    try {
      const path = await chooseVideo(item.originalPath ?? undefined, true);
      if (!path) return;
      const source = await inspectSource(path);
      setHistoryReturn(null);
      showVideo(source);
      await launch({ id: item.id, path });
    } catch (issue) { setError(String(issue)); }
    finally { setBusy(false); }
  }

  async function control(stop: boolean) {
    if (stop) setStopping(true);
    else setSendingCorrection(true);
    setError("");
    try {
      if (stop) await respondToRun({ stop: true });
      else if (pause && correction) await respondToRun({ sample: pause.sample, region: pause.region, ...correction });
    } catch (issue) {
      setError(String(issue));
      setStopping(false);
      setSendingCorrection(false);
    }
  }

  const stopFooter = <div className="inspector-footer inspector-actions">
    <button className="button secondary" disabled={!readyToStop || stopping || sendingCorrection}
      onClick={() => control(true)}>{stopping ? "Saving checkpoint…" : "Save and stop"}</button>
  </div>;
  const title = screen === "history" ? "Run history" : reviewing ? job?.name : video?.name;

  return <>
    <header className="app-bar"><div>
      <div className="app-brand"><img src={mark} width="35" height="35" alt="" /><strong>HeartReadr</strong></div>
      <nav className="app-links" aria-label="Application links">
        {native
          ? <button className="icon-button" title="Open GitHub repository" aria-label="Open GitHub repository"
            onClick={() => void openRepository().catch(issue => setError(String(issue)))}><Github /></button>
          : <a className="icon-button" href={repositoryUrl} target="_blank" rel="noopener noreferrer"
            title="Open GitHub repository" aria-label="Open GitHub repository"><Github /></a>}
        <button className="icon-button" title="Open application folder" aria-label="Open application folder" disabled={!native}
          onClick={() => void openAppFolder().catch(issue => setError(String(issue)))}><FolderOpen /></button>
        {native
          ? <button className="icon-button" title="Open documentation" aria-label="Open documentation"
            onClick={() => void openDocumentation().catch(issue => setError(String(issue)))}><BookOpen /></button>
          : <a className="icon-button" href={documentationUrl} target="_blank" rel="noopener noreferrer"
            title="Open documentation" aria-label="Open documentation"><BookOpen /></a>}
      </nav>
    </div></header>
    <main className="workspace">
      <div className="studio-id">
        <div className="studio-heading">
          <h1 title={title}>{title || "Open a recording"}</h1>
          <p>{screen === "history" ? "Reopen checkpoints and reviewed readings."
            : reviewing && job ? `${job.savedSamples.toLocaleString()} timestamps · ${job.regions.length} ${job.regions.length === 1 ? "region" : "regions"}`
            : video ? `${Number(video.fps.toFixed(3))} ${video.variable ? "average " : ""}FPS · ${clock(video.duration)}`
            : "Read numeric displays from a local video."}</p>
        </div>
        {screen !== "processing" && <div className="header-actions">
          {screen === "history" && historyReturn && <button className="button quiet" disabled={busy} onClick={leaveHistory}><ArrowLeft /> Back</button>}
          {screen === "history" && <button className="button secondary" disabled={busy} onClick={openCsv}>Import CSV</button>}
          {screen !== "history" && <button className="button secondary" disabled={!native || busy}
            onClick={() => { setNotice(""); void showHistory(screen); }}><History /> History</button>}
          <button className="button primary" disabled={!native || busy} onClick={openVideo}>
            <Plus /> {title ? "New run" : "Open video"}
          </button>
        </div>}
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {importProgress && <div className="notice import-progress">
        <div className="import-progress-label">
          <span role="status"><strong>Opening video…</strong>{" "}
            {importProgress.stage === "scan" ? "Checking frame timestamps" : "Preparing the first frame"}</span>
          {importProgress.fraction != null && <span aria-hidden="true">{Math.floor(importProgress.fraction * 100)}%</span>}
        </div>
        <progress aria-label="Video opening progress" max={1} value={importProgress.fraction ?? undefined} />
      </div>}
      {screen === "history" ? <div className="studio-stage">
        {resume && <Panel title={resume.model === ocrModel.id ? "Resume from checkpoint" : "Older OCR checkpoint"}
          subtitle={`Expected source: ${resume.name} · ${resume.savedSamples} of ${resume.total} samples saved`}>
          <p className="subtitle">{resume.model === ocrModel.id
            ? "Choose the original video or an unchanged copy. The run’s regions and settings stay fixed."
            : `This run used an older OCR model. Start a new run with ${ocrModel.name} to process the video.`}</p>
          <div className="actions">
            <button className="button secondary" disabled={busy} onClick={() => setResume(null)}>Cancel</button>
            {resume.model === ocrModel.id && <button className="button primary" disabled={busy}
              onClick={() => resumeJob(resume)}>Choose source and resume</button>}
          </div>
        </Panel>}
        {deleteTarget && <Panel title={`Delete ${deleteTarget.name}?`} subtitle="This permanently removes the local job, its readings, and any saved frames. The original source stays in place.">
          <div className="actions">
            <button className="button secondary" disabled={busy} onClick={() => setDeleteTarget(null)}>Cancel</button>
            <button className="button primary" disabled={busy} onClick={() => removeJob(deleteTarget)}>Delete job</button>
          </div>
        </Panel>}
        <Panel title="Local jobs" subtitle="Disk usage includes readings and saved frames. The original source is not copied.">
          {!history.length && <p className="subtitle">{busy ? "Loading history…" : "No jobs yet."}</p>}
          {history.map(item => <div className="history-row" key={item.id}>
            <button className="button history-file" disabled={busy} onClick={() => openJob(item)}>
              <FileVideo /><span><strong title={item.name}>{item.name}</strong>
                <small>{new Date(item.created * 1000).toLocaleString()}</small></span>
            </button>
            <span className={`tag${item.complete && !item.pending ? "" : " warn"}`}>
              {!item.complete ? "Checkpoint" : item.pending ? "Needs review" : "Ready to export"}
            </span>
            <small className="mono">{item.diskBytes < 1024 * 1024 ? `${(item.diskBytes / 1024).toFixed(1)} KB`
              : `${(item.diskBytes / 1024 / 1024).toFixed(1)} MB`}</small>
            <button className="icon-button" title="Delete job" aria-label={`Delete ${item.name}`} disabled={busy}
              onClick={() => { setResume(null); setDeleteTarget(item); }}><Trash2 /></button>
          </div>)}
        </Panel>
      </div> : <div className="studio-layout">
        <nav className="studio-tools" aria-label="Workspace tools">
          {tools.map(([key, label, Icon]) => <button key={key} title={label} aria-label={label}
            aria-current={screen === key ? "page" : undefined}
            disabled={busy || (key === "regions" || key === "sampling" ? !setup || !video : !reviewing)}
            onClick={() => { setDrawing(null); setScreen(key); }}><Icon /></button>)}
        </nav>
        {reviewing && job ? <JobReview key={job.id} job={job} onChange={setJob}
          mode={screen} onMode={setScreen} onError={setError} onNotice={setNotice} /> : <>
          <div className="studio-stage">
            {!video ? <section className="studio-player"><div className="deck-caption"><span><VideoIcon /> Source preview</span></div>
               <BlankFrame>Your video will appear here</BlankFrame></section>
               : setup && frame ? <SourcePreview key={video.path} video={video} frame={frame} overlays={overlays}
                 position={position} seeking={seeking} onSeek={scrub} drawing={!!drawing && !busy} onDraw={selectBox}
                 onPlaybackFrame={showPlaybackFrame} onError={setError} busy={busy}
                 timelineNote="Processing starts at the first frame" />
               : pause && frame ? <SourcePreview key={`pause:${video.path}`} video={video} frame={frame} name={pause.name}
                 box={correction?.time === frame.time ? correction.box : frame.time === pause.frame.time ? pause.box : null}
                 uncertain={correction?.time !== frame.time} position={position} seeking={seeking} onSeek={scrub}
                 drawing={!!drawing && !sendingCorrection && !stopping}
                 onPlaybackFrame={showPlaybackFrame} onError={setError} busy={sendingCorrection || stopping}
                onDraw={selectBox} />
              : <section className="studio-player">
                <div className="deck-caption"><span><VideoIcon /> Sampled frame preview</span>
                  {samplePreview?.time != null && <span>{clock(samplePreview.time)}</span>}</div>
                {samplePreview?.image ? <Preview frame={{ ...video.first, image: samplePreview.image, time: samplePreview.time ?? 0 }}
                  overlays={samplePreview.overlays?.map((item, index) => ({ ...item, color: colors[index % colors.length] }))} />
                  : <BlankFrame>{showPreview ? "Waiting for a sampled frame…" : "Sampled frame preview appears when enabled"}</BlankFrame>}
              </section>}
          </div>
          <aside className="studio-inspector">
            <div className="inspector-head"><span className="eyebrow">{setup ? "Inspector" : "Processing"}</span>
              {video && <span className={`tag${pause ? " warn" : ""}`}>{setup ? "Draft" : pause ? "Paused" : "Running"}</span>}
            </div>
            {!video ? <Panel title="Choose a video" subtitle={native ? "Open a local MP4 or MOV video encoded with H.264 or HEVC (H.265)." : "Open the Tauri window to use local video and OCR."} />
              : setup ? <>
                <div className="inspector-tabs">
                  <button className={screen === "regions" ? "active" : ""} onClick={() => setScreen("regions")}>Regions</button>
                  <button className={screen === "sampling" ? "active" : ""} onClick={() => { setDrawing(null); setScreen("sampling"); }}>Sampling</button>
                </div>
                {screen === "regions" ? <Panel title="Reading regions" subtitle="Draw one box per numeric display.">
                  <div className="region-list">{overlays.map((region, index) => <div className="region-row" key={region.id}>
                    <span style={{ "--region": region.color } as CSSProperties}>{index + 1}</span>
                    <input aria-label={`Region ${index + 1} name`} value={region.name}
                      onChange={event => setRegions(regions.map(item => item.id === region.id ? { ...item, name: event.target.value } : item))} />
                    <button className="icon-button" title="Redraw region" aria-label={`Redraw ${region.name}`} disabled={seeking || busy} onClick={() => setDrawing(region.id)}><Pencil /></button>
                    <button className="icon-button" title="Remove region" aria-label={`Remove ${region.name}`}
                      onClick={() => { setRegions(regions.filter(item => item.id !== region.id)); setDrawing(null); }}><Trash2 /></button>
                  </div>)}</div>
                  {!namesValid && <p className="notice error" role="alert">Use distinct nonempty names other than time_stamp_in_sec.</p>}
                  <div className="actions"><button className="button secondary" disabled={busy || seeking}
                    onClick={() => setDrawing(drawing ? null : "new")}><BoxSelect /> {drawing ? "Cancel drawing" : "Draw region"}</button></div>
                </Panel> : <Panel title="Run settings" subtitle={video.variable ? "Variable frame rate: rates are approximate. Export uses source timestamps." : "Samples use the nearest source frame."}>
                  <label className="field">Sampling rate <select value={customInterval ? "custom" : rate}
                    onChange={event => {
                      setCustomInterval(event.target.value === "custom");
                      if (event.target.value !== "custom") setRate(Number(event.target.value));
                    }}>
                    {Array.from({ length: commonRates }, (_, index) => index + 1).map(option =>
                      <option key={option} value={option}>{rateLabel(video.fps, option, video.variable)}</option>)}
                    <option value="custom">Custom frame interval</option>
                  </select></label>
                  {customInterval && <label className="field">Frames per sample
                    <input type="number" step="1" min={1} value={intervalText} onChange={event => setIntervalText(event.target.value)} aria-invalid={!validInterval} />
                    {!validInterval && <small>Enter a positive whole number.</small>}
                  </label>}
                  <label className="field">Review preset <select value={preset} onChange={event => setPreset(event.target.value as Preset)}>
                    <option value="lenient">Lenient</option><option value="standard">Standard</option><option value="strict">Strict</option>
                  </select><small>Stricter settings send more readings to review.</small></label>
                  <label className="field">Save checkpoint every
                    <select value={checkpointMinutes} onChange={event => setCheckpointMinutes(Number(event.target.value))}>
                      {[5, 10, 15, 20, 25, 30].map(value => <option key={value} value={value}>{value} minutes</option>)}
                    </select>
                  </label>
                  <label className="check-field"><input type="checkbox" checked={tracking} onChange={event => setTracking(event.target.checked)} /> Track moving displays</label>
                  {tracking && <p className="subtitle">Each box uses the frame on which it was drawn. Keep some nearby display detail visible.</p>}
                  <label className="check-field"><input type="checkbox" checked={showPreview} onChange={event => setShowPreview(event.target.checked)} /> Show sampled frames during OCR</label>
                </Panel>}
                <div className="inspector-footer"><div><strong>{regions.length} {regions.length === 1 ? "region" : "regions"}</strong>
                  <small>{samples ? `${samples.toLocaleString()} sampled ${samples === 1 ? "frame" : "frames"}` : "Choose a valid interval"}</small></div>
                  <button className="button primary" disabled={!regions.length || !namesValid || !samples || seeking || busy || !!drawing} onClick={start}><Play /> Run OCR</button>
                </div>
              </> : <>
                {pause ? <Panel title={`Reselect ${pause.name}`} subtitle={`Tracking was lost at ${clock(pause.frame.time)}. Scrub to a clear frame and draw the box again.`}>
                  {pause.error && <p className="notice error" role="alert">{pause.error}</p>}
                  {correction && <p className="subtitle">New reference: {clock(correction.time)}</p>}
                  <div className="actions">
                    <button className="button secondary" disabled={sendingCorrection || seeking || stopping}
                      onClick={() => setDrawing(drawing ? null : pause.region)}>{drawing ? "Cancel drawing" : "Redraw region"}</button>
                    <button className="button primary" disabled={!correction || sendingCorrection || seeking || stopping} onClick={() => control(false)}><Play /> Resume OCR</button>
                  </div>
                </Panel> : <Panel title={progress?.loadingModel ? "Loading OCR model" : progress?.count ? "Reading sampled frames" : "Preparing OCR"}
                  subtitle={progress?.loadingModel ? `${ocrModel.name} · First use may download model files.` : progress ? ocrModel.name : "Checking source and job settings…"}>
                  <div className="progress-count"><strong>{Math.floor((progress?.fraction ?? 0) * 100)}%</strong>
                    {progress && <small>{progress.count.toLocaleString()} / {progress.total.toLocaleString()} samples</small>}</div>
                  <progress aria-label="OCR progress" value={progress?.fraction} max={1} />
                  <dl className="remaining">
                    <div><dt title="Estimated processing time remaining">Est. time left</dt>
                      <dd>{progress?.eta == null ? "Estimating…" : clock(Math.ceil(progress.eta)).split(".")[0]}</dd></div>
                    <div><dt>Video time left</dt>
                      <dd>{progress ? clock(Math.ceil(progress.remaining)).split(".")[0] : "—"}</dd></div>
                  </dl>
                </Panel>}
                {stopFooter}
              </>}
          </aside>
        </>}
      </div>}
    </main>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
