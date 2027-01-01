import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Check, ChevronRight, Download } from "lucide-react";
import { reviewFrame, reviewReading, saveCsv, type Job, type Reading } from "./desktop";
import { Panel } from "./Panel";
import { BlankFrame, Preview } from "./Preview";
import { clock } from "./video";
import { reviewRows, type ReviewScope } from "./reviewFilters";

const numeric = /^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/;
const rowKey = (row: Reading) => `${row.sample}:${row.region}`;
const pageSize = 60;

function Evidence({ job, row, name, busy, onDecision }: {
  job: Job; row: Reading; name: string; busy: boolean; onDecision: (value: string | null) => void;
}) {
  const [frame, setFrame] = useState<string | null>(null);
  const [frameError, setFrameError] = useState("");
  const [error, setError] = useState("");
  const [value, setValue] = useState(row.value ?? (row.status === "pending" ? row.candidate : null) ?? "");
  useEffect(() => {
    if (!row.hasFrame) return;
    let active = true;
    reviewFrame(job.id, row.sample).then(
      result => { if (active) setFrame(result); },
      () => { if (active) setFrameError("Could not load the saved frame."); },
    );
    return () => { active = false; };
  }, [job.id, row.sample, row.hasFrame]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reading = value.trim();
    if (!numeric.test(reading)) {
      setError("Enter a whole number or decimal using a period, with an optional minus sign.");
      return;
    }
    onDecision(reading);
  }

  return <Panel title={`${name} · ${clock(row.time)}`} subtitle={[
    row.reason, row.confidence === null ? "No confidence score" : `${(row.confidence * 100).toFixed(4)}% confidence`,
    row.status === "pending" ? "Needs review" : row.status[0].toUpperCase() + row.status.slice(1),
  ].filter(Boolean).join(" · ")}>
    {row.hasFrame && <div className="evidence-frame">
      {frame && job.size ? <Preview frame={{ width: job.size[0], height: job.size[1], image: frame, time: row.time }}
        box={row.box} uncertain={row.trackingUncertain} name={name} /> : <BlankFrame>{frameError || "Loading saved review frame…"}</BlankFrame>}
    </div>}
    {!row.hasFrame && <p className="subtitle">No source frame was saved for this reading.</p>}
    <form onSubmit={submit}>
      <div className="field-grid">
        <div className="field">OCR candidate <output className="inset mono">{row.ocrText || row.candidate || "—"}</output></div>
        <label className="field">Final reading
          <input inputMode="decimal" placeholder="Enter a number" disabled={busy} value={value}
            onChange={event => { setValue(event.target.value); setError(""); }} />
        </label>
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="actions end">
        <button className="button secondary" type="button" disabled={busy} onClick={() => onDecision(null)}>Mark unreadable</button>
        <button className="button primary" type="submit" disabled={busy}>Save reading <Check /></button>
      </div>
    </form>
  </Panel>;
}

export function JobReview({ job, onChange, mode, onMode, onError, onNotice }: {
  job: Job; onChange: (job: Job) => void; mode: "review" | "export";
  onMode: (mode: "review" | "export") => void; onError: (text: string) => void; onNotice: (text: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const [show, setShow] = useState<ReviewScope>(job.kind === "csv" ? "all" : "pending");
  const [flagType, setFlagType] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const names = new Map(job.regions.map(region => [region.id, region.name]));
  const { flags, pending, visible, options } = reviewRows(job.rows, show, flagType);
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const visiblePage = Math.min(page, pages - 1);
  const pageRows = visible.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize);
  const current = visible.find(row => rowKey(row) === selected) ?? pageRows[0];

  async function decide(row: Reading, value: string | null) {
    setBusy(true);
    onError("");
    try {
      const decision = await reviewReading(job.id, row, value);
      onChange({ ...job, rows: job.rows.map(item => rowKey(item) === rowKey(row) ? { ...item, ...decision } : item) });
      if (show === "pending") {
        const index = visible.indexOf(row);
        const next = visible[index + 1];
        setSelected(next ? rowKey(next) : "");
        setPage(next ? Math.floor(index / pageSize) : 0);
      }
    } catch (error) { onError(String(error)); }
    finally { setBusy(false); }
  }

  async function exportResults(detailed: boolean) {
    setBusy(true);
    onError("");
    onNotice("");
    try {
      const result = await saveCsv(job, detailed);
      if (result) onNotice(`Saved ${result.name}.`);
    } catch (error) { onError(String(error)); }
    finally { setBusy(false); }
  }

  return <>
    <div className="studio-stage">
      {mode === "export" ? <Panel title="Ready to export"
        subtitle={pending.length
          ? "Both CSVs include unreviewed numbers without labels or units. Missing or ambiguous values stay blank. Detailed CSV marks unreviewed readings as pending. Reopen this job from History to review and export again."
          : "Choose the CSV format that fits your workflow."}>
        {[false, true].map(detailed => <div className="export-row" key={String(detailed)}>
          <div><strong>{detailed ? "Detailed CSV" : "Basic CSV"}</strong>
            <small>{detailed ? "One row per timestamp and region, with confidence and review status"
              : names.size === 1 ? "Timestamp and value_per_frame" : "One row per timestamp and one column per named region"}</small></div>
          <button className="button secondary" aria-label={`Save ${detailed ? "detailed" : "basic"} CSV`}
            disabled={busy} onClick={() => exportResults(detailed)}>
            <Download aria-hidden="true" />
          </button>
        </div>)}
      </Panel> : current ? <Evidence key={`${rowKey(current)}:${current.status}:${current.value}`} job={job} row={current}
        name={names.get(current.region) ?? "Region"} busy={busy} onDecision={value => decide(current, value)} />
        : <Panel title={show === "pending" ? "No pending readings" : "No readings in this view"}
          subtitle={show !== "all" && flagType ? "Choose another flag type or select All types."
            : "Use All readings to edit readings or switch to Export when you are done."} />}
    </div>
    <aside className="studio-inspector">
      <div className="inspector-head"><span className="eyebrow">Review &amp; export</span>
        <span className={`tag${pending.length ? " warn" : ""}`}>{pending.length ? `${pending.length} pending` : "Ready to export"}</span>
      </div>
      <div className="inspector-tabs">
        <button className={mode === "review" ? "active" : ""} onClick={() => onMode("review")}>Review</button>
        <button className={mode === "export" ? "active" : ""} onClick={() => onMode("export")}>Export</button>
      </div>
      <Panel title="Readings" subtitle={flags.length ? `${pending.length} remaining · ${flags.length - pending.length} resolved` : "No flagged readings."}>
        <label className="field review-filter">Show
          <select disabled={busy} value={show} onChange={event => { setShow(event.target.value as typeof show); setPage(0); setSelected(""); onMode("review"); }}>
            <option value="pending">Pending flags</option><option value="flagged">All flagged readings</option><option value="all">All readings</option>
          </select>
        </label>
        {show !== "all" && flags.length > 0 && <label className="field review-filter">Flag type
          <select disabled={busy} value={flagType} onChange={event => {
            setFlagType(event.target.value); setPage(0); setSelected(""); onMode("review");
          }}>
            {options.map(({ value, label, count }) =>
              <option key={value} value={value}>{label} ({count})</option>)}
          </select>
        </label>}
        <div className="flag-list">
          {pageRows.map(row => <button key={rowKey(row)} className="flag-row" disabled={busy}
            aria-pressed={mode === "review" && current === row}
            onClick={() => { setSelected(rowKey(row)); onMode("review"); }}>
            <span className={`flag-icon${row.status === "pending" ? " warn" : ""}`}>{row.status === "pending" ? <AlertTriangle /> : <Check />}</span>
            <span className="flag-reading"><strong className="mono">{clock(row.time)}</strong>
              <small title={names.get(row.region)}>{names.get(row.region)}</small></span>
            <small className="flag-detail">{row.status === "pending" ? row.reason : row.value ?? row.status}</small><ChevronRight />
          </button>)}
        </div>
        {pages > 1 && <div className="pagination">
          <button className="button quiet" disabled={!visiblePage || busy} onClick={() => { setPage(visiblePage - 1); setSelected(""); }}>Previous</button>
          <small>{visiblePage + 1} / {pages}</small>
          <button className="button quiet" disabled={visiblePage === pages - 1 || busy} onClick={() => { setPage(visiblePage + 1); setSelected(""); }}>Next</button>
        </div>}
      </Panel>
    </aside>
  </>;
}
