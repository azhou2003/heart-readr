const icons = {
  video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>',
  box: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  sliders: '<path d="M5 4v5m0 4v7m7-16v9m0 4v3m7-16v3m0 4v9M2 9h6m1 8h6m1-10h6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  review: '<path d="M8 4H5v2l3 3-3 3v2h3m8-10h3v2l-3 3 3 3v2h-3M4 20h16"/><circle cx="12" cy="9" r=".8"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6 6-6-6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  history: '<path d="M3.5 9a9 9 0 1 1 .5 7m-1-11v5h5m4-3v5l3 2"/>',
  play: '<path d="m8 5 11 7-11 7z" fill="currentColor" stroke-width="0"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="3"/>',
  first: '<path d="M5 5v14m13-13-9 6 9 6z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="m12 4 9 16H3zM12 10v4m0 3h.01"/>',
  file: '<path d="M13 3H5v18h14V9zm0 0v6h6M8 13h8m-8 4h8"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V8a4 4 0 0 1 8 0v2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>'
};

const icon = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const html = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

const sources = {
  recovery: { title: 'Recovery session', file: 'recovery_session_04.mp4', fps: 30, duration: 36.8, size: '24.8 MB', format: 'MP4' },
  cooldown: { title: 'Cool-down trial', file: 'cooldown_trial_02.mov', fps: 24, duration: 28.75, size: '19.3 MB', format: 'MOV' }
};

const templates = [
  { id: 1, name: 'Heart rate', x: 28, y: 34.5, w: 20, h: 17.5, target: 0, color: 0 },
  { id: 2, name: 'SpO₂', x: 53, y: 34.5, w: 20, h: 17.5, target: 1, color: 1 }
];
const colors = ['#fb908d', '#80e0c9', '#bfa6ff', '#f4c96e'];
const intervals = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 24, 30];
const digitPaths = ['M4 1h11l2 2-2 2H4L2 3z', 'm16 6 2-2 2 2v9l-2 2-2-2z', 'm16 21 2-2 2 2v9l-2 2-2-2z', 'M4 31h11l2 2-2 2H4l-2-2z', 'm0 21 2-2 2 2v9l-2 2-2-2z', 'm0 6 2-2 2 2v9l-2 2-2-2z', 'M4 16h11l2 2-2 2H4l-2-2z'];
const digitSections = ['012345', '12', '01346', '01236', '1256', '02356', '023456', '012', '0123456', '012356'];

function digits(value) {
  return [...String(value)].map(character => {
    const active = digitSections[Number(character)] || (character === '–' ? '6' : '');
    return `<svg viewBox="0 0 20 36" aria-hidden="true">${digitPaths.map((path, index) => `<path d="${path}" fill="currentColor" opacity="${active.includes(index) ? 1 : .085}"/>`).join('')}</svg>`;
  }).join('');
}

function makeRun(source = 'recovery', multiple = false) {
  return {
    id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, source,
    regions: templates.slice(0, multiple ? 2 : 1).map(region => ({ ...region })),
    nextRegion: multiple ? 3 : 2, interval: source === 'recovery' ? 6 : 5,
    preset: 'Standard', tracking: false, checkpoint: 15,
    status: 'draft', progress: 0, decisions: {}, date: 'This session'
  };
}

function seedWorkspace() {
  const saved = { ...makeRun('cooldown'), id: 'demo-checkpoint', status: 'saved', progress: .42, date: 'Today · 09:16' };
  const complete = { ...makeRun('recovery'), id: 'demo-complete', status: 'done', progress: 1, date: 'Yesterday · 16:28', title: 'Baseline session', file: 'baseline_session_03.mp4' };
  for (const flag of flags(complete)) complete.decisions[flag.key] = { value: flag.actual, status: 'corrected' };
  return { run: makeRun('recovery', true), history: [saved, complete], screen: 'setup', time: 0 };
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem('heartreadr-playback-lab'));
    if (saved?.run && Array.isArray(saved.history)) return saved;
  } catch {
    /* The prototype remains usable when the preview blocks local storage. */
  }
  return seedWorkspace();
}

const app = document.querySelector('#app');
const overlay = document.querySelector('#overlay');
const announcement = document.querySelector('#announcement');
let selectedFlag = null;
let drawing = false;
let previewOn = true;
let showAllFlags = false;
let playback = null;
let jobTimer = null;
let toastTimer = null;
let drag = null;
let dialogTrigger = null;

const run = () => workspace.run;
const sourceOf = item => sources[item.source];
const titleOf = item => item.title || sourceOf(item).title;
const fileOf = item => item.file || sourceOf(item).file;
const rateOf = item => sourceOf(item).fps / item.interval;
const sampleCount = item => Math.ceil(sourceOf(item).duration * rateOf(item));
const rateLabel = rate => Number(rate.toFixed(3)).toString();
const clock = seconds => {
  const hundredths = Math.round(Math.max(seconds, 0) * 100);
  return `${String(Math.floor(hundredths / 6000)).padStart(2, '0')}:${String(Math.floor(hundredths / 100) % 60).padStart(2, '0')}.${String(hundredths % 100).padStart(2, '0')}`;
};

function save() {
  try {
    const snapshot = JSON.stringify(workspace, (key, value) => key === 'status' && value === 'running' ? 'saved' : value);
    localStorage.setItem('heartreadr-playback-lab', snapshot);
  } catch {
    /* Storage may be disabled for local previews. */
  }
}

function valueAt(time, target) {
  return target === 1
    ? String(98 - Math.round(time / 18) + (Math.sin(time / 3) > .8 ? 1 : 0))
    : String(Math.round(118 - time * .83 + Math.sin(time / 2) * 1.7));
}

function flags(item) {
  const rate = rateOf(item);
  const cases = [
    { moment: 6.4, target: 0, reason: 'Low confidence', detected: '10?', confidence: .61 },
    { moment: 14.2, target: 1, reason: 'No reading', detected: '', confidence: null },
    { moment: 22.8, target: 0, reason: 'Ambiguous separator', detected: '9,9', confidence: .86 },
    { moment: 27.6, target: 0, reason: 'Low confidence', detected: '9?', confidence: .72 },
    { moment: 32.4, target: 1, reason: 'Tracking uncertainty', detected: '9?', confidence: null }
  ].filter(reading => reading.moment < sourceOf(item).duration
    && (reading.moment !== 6.4 || item.preset !== 'Lenient')
    && (reading.moment !== 22.8 || item.preset === 'Strict')
    && (reading.moment !== 32.4 || item.tracking));

  return cases.map((reading, index) => {
    const region = item.regions.find(box => box.target === reading.target) || item.regions[0];
    const sample = Math.min(sampleCount(item) - 1, Math.round(reading.moment * rate));
    const time = sample / rate;
    const actual = valueAt(time, region.target);
    const detected = index === 0 && reading.reason === 'Low confidence' ? actual : reading.detected;
    return { ...reading, detected, actual, sample, time, region, key: `${sample}-${region.id}` };
  });
}

const workspace = load();
const pending = item => flags(item).filter(flag => !item.decisions[flag.key]);
const progressLabel = item => `${Math.round(item.progress * 100)}%`;
const statuses = { draft: 'Draft', running: 'Processing', saved: 'Checkpoint', review: 'Needs review', done: 'Ready to export' };
const status = item => `<span class="status status-${item.status}"><i></i>${statuses[item.status]}</span>`;

function button(label, action, options = {}) {
  const { kind = '', symbol, value, disabled = false, end, extra = '' } = options;
  return `<button type="button" class="button ${kind}" data-action="${action}"${value === undefined ? '' : ` data-value="${html(value)}"`}${disabled ? ' disabled' : ''} ${extra}>${symbol ? icon(symbol, 16) : ''}<span>${label}</span>${end ? icon(end, 16) : ''}</button>`;
}

function iconButton(label, action, symbol, value) {
  return `<button type="button" class="icon-button" title="${label}" aria-label="${label}" data-action="${action}"${value === undefined ? '' : ` data-value="${html(value)}"`}>${icon(symbol, 17)}</button>`;
}

function frame(item, time, { controls = false, setup = false, evidence = null } = {}) {
  const source = sourceOf(item);
  const flagClass = evidence?.reason === 'No reading' ? ' missing-display' : '';
  const isMissing = target => flagClass && evidence.region.target === target;
  const boxMarkup = item.regions.map(region => `<div class="region-box ${evidence ? (region.id === evidence.region.id ? 'evidence-box' : 'muted-box') : ''}" style="--box-color:${colors[region.color % colors.length]};left:${region.x}%;top:${region.y}%;width:${region.w}%;height:${region.h}%">
    <span>${html(region.name || `Region ${region.id}`)}</span><i></i><i></i><i></i><i></i></div>`).join('');
  return `<div class="player ${controls ? 'has-controls' : ''}">
    <div class="film ${setup && drawing ? 'is-drawing' : ''}" ${setup ? 'data-draw-surface' : ''}>
      <img src="monitor.svg" alt="Illustrative video frame of a two-channel numeric vitals monitor on a bench" draggable="false">
      <div class="digits heart ${isMissing(0) ? 'dim-digits' : ''}" data-digits="0" aria-label="Heart rate ${valueAt(time, 0)}">${digits(valueAt(time, 0))}</div>
      <div class="digits oxygen ${isMissing(1) ? 'dim-digits' : ''}" data-digits="1" aria-label="Oxygen saturation ${valueAt(time, 1)}">${digits(valueAt(time, 1))}</div>
      <span class="film-badge"><i></i>${evidence ? 'SAVED SOURCE FRAME' : 'DEMO SOURCE'}</span>
      <span class="film-time mono" data-film-time>${clock(time)}</span>
      <div class="letterbox">${boxMarkup}<div class="draw-box" hidden></div></div>
      ${setup && drawing ? '<div class="draw-hint">Drag a box around a numeric display</div>' : ''}
    </div>
    ${controls ? `<div class="transport">
      <div class="transport-buttons">${iconButton('First frame', 'rewind', 'first')}<span data-play>${iconButton(playback ? 'Pause preview' : 'Play preview', 'play', playback ? 'pause' : 'play')}</span><span class="mono current-time" data-current-time>${clock(time)}</span></div>
      <label class="timeline"><span class="sr-only">Scrub sample recording</span><input type="range" data-scrub min="0" max="${Math.round(source.duration * source.fps) - 1}" value="${Math.round(time * source.fps)}" style="--scrub:${time / source.duration * 100}%"><span class="timeline-marks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span></label>
      <span class="mono end-time">${clock(source.duration)}</span></div>` : ''}
  </div>`;
}

function regionsPanel(item) {
  const nextDisplay = templates.find(template => !item.regions.some(region => region.target === template.target));
  return `<section class="panel regions-panel">
    <div class="panel-heading"><div><h3>Reading regions</h3><p>One box per numeric display.</p></div><span class="count-tag">${item.regions.length} selected</span></div>
    <div class="region-list">
      ${item.regions.map((region, index) => `<div class="region-row"><span class="region-swatch" style="--box-color:${colors[region.color % colors.length]}">${String(index + 1).padStart(2, '0')}</span>
        <label><span class="sr-only">Region ${index + 1} name</span><input data-region-name="${region.id}" value="${html(region.name)}" maxlength="36"></label>
        ${iconButton(`Remove region ${index + 1}`, 'remove-region', 'close', region.id)}</div>`).join('')}
      ${!item.regions.length ? '<p class="empty-inline">Draw a region over the first display to get started.</p>' : ''}
    </div>
    <div class="region-actions">${button(drawing ? 'Cancel drawing' : 'Draw region', 'draw', { kind: 'secondary', symbol: drawing ? 'close' : 'plus' })}
      ${drawing ? '<small>Draw directly on the preview.</small>' : nextDisplay ? button(`Add ${nextDisplay.name === 'Heart rate' ? 'heart rate' : nextDisplay.name} box`, 'preset-region', { kind: 'quiet', value: nextDisplay.target }) : ''}</div>
    <div class="form-error" data-region-error role="alert"></div>
  </section>`;
}

function settingsPanel(item) {
  const source = sourceOf(item);
  return `<section class="panel settings-panel">
    <div class="panel-heading"><div><h3>Sampling & review</h3><p>Every region is read from the same sampled frames.</p></div><span class="source-icon settings-icon">${icon('sliders')}</span></div>
    <div class="field-grid">
      <label class="field"><span>Readings per second</span><select data-setting="interval">
        ${intervals.map(interval => `<option value="${interval}" ${interval === item.interval ? 'selected' : ''}>${rateLabel(source.fps / interval)} / sec · ${interval === 1 ? 'every frame' : `every ${interval} frames`}</option>`).join('')}
      </select><small>Source: ${source.fps} FPS · Begins at 00:00.00</small></label>
      <label class="field"><span>Review preset</span><select data-setting="preset">${['Lenient', 'Standard', 'Strict'].map(preset => `<option ${preset === item.preset ? 'selected' : ''}>${preset}</option>`).join('')}</select><small>Stricter presets send more readings to review.</small></label>
      <label class="field"><span>Save checkpoint every</span><select data-setting="checkpoint">${[5, 10, 15, 20, 25, 30].map(minutes => `<option value="${minutes}" ${minutes === item.checkpoint ? 'selected' : ''}>${minutes} minutes</option>`).join('')}</select><small>Based on elapsed processing time.</small></label>
      <label class="field toggle-field"><span>Track moving displays</span><span class="toggle-line"><input type="checkbox" data-setting="tracking" ${item.tracking ? 'checked' : ''}><span>${item.tracking ? 'Dynamic regions' : 'Fixed regions'}</span></span><small>Opt in for camera shake or small movements.</small></label>
    </div>
  </section>`;
}

function runSummary(item) {
  return `<aside class="panel run-summary">
    <div class="eyebrow">RUN ESTIMATE</div>
    <div class="summary-number mono">${sampleCount(item).toLocaleString('en-US')} <small>frames</small></div>
    <dl><div><dt>Reading regions</dt><dd>${item.regions.length}</dd></div><div><dt>Total readings</dt><dd>${(sampleCount(item) * item.regions.length).toLocaleString('en-US')}</dd></div><div><dt>Sample rate</dt><dd>${rateLabel(rateOf(item))}/sec</dd></div></dl>
    <p>${icon('info', 15)} Counts are based on the selected demo source.</p>
  </aside>`;
}

function progressPanel(item) {
  const duration = sourceOf(item).duration;
  const seconds = Math.max(0, Math.ceil((1 - item.progress) * 8));
  const saved = item.status === 'saved';
  return `<section class="panel progress-panel">
    <div class="panel-heading"><div><h3>${saved ? 'Checkpoint saved' : 'Reading sampled frames'}</h3><p>${saved ? 'Your place is saved. Reselect the same source to resume.' : 'Simulated processing • no OCR is running.'}</p></div>${status(item)}</div>
    <div class="progress-count"><span class="mono" data-progress-percent>${progressLabel(item)}</span><small data-progress-count>${Math.floor(item.progress * sampleCount(item))} / ${sampleCount(item)} frames</small></div>
    <progress max="1" value="${item.progress}" aria-label="Processing progress"></progress>
    <div class="remaining"><div>${icon('clock', 16)}<span>Processing left<strong data-processing-left>${saved ? 'Paused' : `≈ ${seconds} sec`}</strong></span></div><div>${icon('video', 16)}<span>Source video left<strong data-source-left>${clock(duration * (1 - item.progress))}</strong></span></div></div>
    <div class="progress-actions">${saved ? button('Resume from checkpoint', 'resume', { kind: 'primary', end: 'arrow' }) : button('Save and stop', 'stop', { kind: 'secondary', symbol: 'file' })}
     ${button(previewOn ? 'Hide sampled frame' : 'Show sampled frame', 'preview', { kind: 'quiet' })}</div>
  </section>`;
}

function selectedReading(item) {
  const all = flags(item);
  return all.find(flag => flag.key === selectedFlag) || pending(item)[0] || all[0];
}

function flagList(item) {
  const all = flags(item);
  const remaining = pending(item);
  const shown = showAllFlags || !remaining.length ? all : remaining;
  const current = selectedReading(item);
  return `<section class="panel flag-panel">
    <div class="panel-heading"><div><h3>Flagged readings</h3><p>${remaining.length} remaining · ${all.length - remaining.length} resolved</p></div>${button(showAllFlags ? 'Pending only' : 'Show all', 'flag-filter', { kind: 'quiet', disabled: !remaining.length })}</div>
    <div class="flag-list">${shown.map(flag => {
      const decision = item.decisions[flag.key];
      return `<button type="button" data-action="flag" data-value="${flag.key}" class="flag-row ${current?.key === flag.key ? 'is-current' : ''}" aria-pressed="${current?.key === flag.key}">
        <span class="flag-icon ${decision ? 'is-resolved' : ''}">${icon(decision ? 'check' : 'alert', 15)}</span>
        <span><strong>${clock(flag.time)}</strong><small>${html(flag.region.name)}</small></span>
        <span class="flag-reason">${decision ? html(decision.status) : flag.reason}</span>${icon('chevron', 14)}
      </button>`;
    }).join('')}</div>
  </section>`;
}

function evidencePanel(item) {
  const flag = selectedReading(item);
  if (!flag) return '<section class="panel evidence-panel"><div class="panel-heading"><div><h3>No flagged readings</h3><p>The demo run is ready to export.</p></div></div></section>';
  const decision = item.decisions[flag.key];
  return `<section class="panel evidence-panel">
    <div class="panel-heading"><div><h3>${html(flag.region.name)} <span class="evidence-dot">·</span> <span class="mono">${clock(flag.time)}</span></h3><p>${flag.reason}${flag.confidence === null ? ' · No confidence score' : ` · ${Math.round(flag.confidence * 100)}% confidence`}</p></div><span class="count-tag">${decision ? html(decision.status) : 'Needs a decision'}</span></div>
    ${frame(item, flag.time, { evidence: flag })}
    <form id="review-form">
      <div class="evidence-fields"><div class="field"><span>OCR candidate</span><div class="inset-value mono">${html(flag.detected || '—')}</div></div>
        <label class="field"><span>Final reading</span><input id="reading" inputmode="decimal" autocomplete="off" maxlength="32" value="${html(decision?.value ?? flag.detected)}" placeholder="Enter a number"></label></div>
      <div class="form-error" data-review-error role="alert"></div>
      <div class="review-actions">${button('Mark unreadable', 'unreadable', { kind: 'secondary' })}<button type="submit" class="button primary"><span>Save reading</span>${icon('check', 16)}</button></div>
    </form>
  </section>`;
}

function exportPanel(item) {
  const count = pending(item).length;
  return `<section class="panel export-panel">
    <div class="panel-heading"><div><h3>${count ? 'Export locked' : 'Ready to export'}</h3><p>${count ? `Resolve ${count} flagged ${count === 1 ? 'reading' : 'readings'} to unlock the final CSVs.` : `${sampleCount(item)} timestamps · ${item.regions.length} ${item.regions.length === 1 ? 'region' : 'regions'} · Illustrative readings`}</p></div><span class="source-icon">${icon(count ? 'lock' : 'check')}</span></div>
    <div class="export-options">
      <div><span class="file-tile">${icon('file', 24)}</span><span><strong>Basic CSV</strong><small>${item.regions.length === 1 ? 'Timestamp and value_per_frame' : 'One column per region · one row per timestamp'}</small></span>${button('Download', 'download', { kind: 'secondary', value: 'basic', symbol: 'download', disabled: !!count })}</div>
      <div><span class="file-tile">${icon('list', 24)}</span><span><strong>Detailed CSV</strong><small>One row per timestamp and region, with confidence and review status</small></span>${button('Download', 'download', { kind: 'secondary', value: 'detailed', symbol: 'download', disabled: !!count })}</div>
    </div>
  </section>`;
}

function allRuns() {
  return [run(), ...workspace.history];
}

function diskUsage(item) {
  if (item.status === 'draft') return '—';
  if (item.status === 'saved') return '48 KB';
  return `${(flags(item).length * .42 + .12).toFixed(1)} MB`;
}

function historyPanel() {
  const jobs = allRuns();
  return `<section class="panel history-panel">
    <div class="panel-heading"><div><h3>Run history</h3><p>Review edits and checkpoints stay with each run.</p></div></div>
    <div class="history-labels"><span>Source recording</span><span>Status</span><span>Disk usage</span><span></span></div>
    <div class="history-list">${jobs.map(item => `<button type="button" class="history-row ${item.id === run().id ? 'is-current' : ''}" data-action="job" data-value="${item.id}" ${item.id === run().id ? 'aria-current="true"' : ''}>
      <span class="history-name"><span class="source-icon">${icon(item.status === 'saved' ? 'clock' : 'video', 17)}</span><span><strong>${html(titleOf(item))}</strong><small>${html(fileOf(item))} · ${item.date}</small></span></span>
      ${status(item)}<span class="disk-usage">${diskUsage(item)}</span>${icon('chevron', 15)}
    </button>`).join('')}</div>
    <div class="history-foot">${icon('info', 15)} Disk usage covers run data and saved frames. The source video stays in place.</div>
  </section>`;
}

const steps = [
  { key: 'setup', title: 'Frame & regions', icon: 'box' },
  { key: 'settings', title: 'Run settings', icon: 'sliders' },
  { key: 'review', title: 'Review readings', icon: 'review' },
  { key: 'export', title: 'Export', icon: 'download' }
];

function clipStrip(item) {
  const source = sourceOf(item);
  return `<section class="clip-strip"><div><span class="eyebrow">SOURCE TIMELINE</span><small>${source.fps} FPS · Starts at first frame</small></div>
    <div class="clip-frames">${[0, 1, 2, 3, 4].map(index => {
      const time = Math.floor(source.duration * index / 5);
      return `<button type="button" data-action="jump" data-value="${time}" title="Seek to ${clock(time)}" aria-label="Seek to ${clock(time)}"><img src="monitor.svg" alt="" style="--thumb-light:${1 - index * .045}"><b class="thumb-heart mono" aria-hidden="true">${valueAt(time, 0)}</b><b class="thumb-oxygen mono" aria-hidden="true">${valueAt(time, 1)}</b><span class="mono">${clock(time)}</span></button>`;
    }).join('')}</div></section>`;
}

function studio(item, screen) {
  const editable = item.status === 'draft';
  const finalizable = ['review', 'done'].includes(item.status);
  const header = `<div class="studio-id"><div><div class="eyebrow"><i></i> ${screen === 'history' ? 'LOCAL WORKSPACE' : 'SOURCE RECORDING'}</div><h1>${screen === 'history' ? 'Run history' : html(titleOf(item))}</h1><p>${screen === 'history' ? 'Reopen checkpoints and reviewed readings.' : `${html(fileOf(item))} <span>·</span> ${sourceOf(item).fps} FPS <span>·</span> ${clock(sourceOf(item).duration)}`}</p></div>
    <div class="header-actions">${button(screen === 'history' ? 'Back to run' : 'History', screen === 'history' ? 'back-run' : 'history', { kind: 'secondary', symbol: screen === 'history' ? 'back' : 'history' })}${button('New run', 'import', { kind: 'quiet', symbol: 'plus' })}</div></div>`;
  if (screen === 'history') return `<div class="workspace studio">${header}${historyPanel()}</div>`;
  const rail = `<nav class="studio-tools" aria-label="Workspace tools">
    ${steps.map(step => {
      const enabled = step.key === 'setup' || step.key === 'settings' ? editable : finalizable;
      return `<button type="button" class="${screen === step.key ? 'is-current' : ''}" title="${step.title}" aria-label="${step.title}" data-action="studio-tool" data-value="${step.key}" ${enabled ? '' : 'disabled'} ${screen === step.key ? 'aria-current="page"' : ''}>${icon(step.icon, 19)}</button>`;
    }).join('')}</nav>`;
  let stage;
  let inspector;
  if (editable) {
    stage = `<section class="studio-player"><div class="deck-caption"><span>${icon('video', 16)} SOURCE PREVIEW</span><span><i></i> DEMO MEDIA</span></div>${frame(item, workspace.time, { controls: true, setup: true })}</section>${clipStrip(item)}`;
    inspector = `<div class="inspector-head"><span class="eyebrow">INSPECTOR</span>${status(item)}</div>
      <div class="inspector-tabs" aria-label="Inspector tools">${button('Regions', 'screen', { kind: screen === 'setup' ? 'active' : '', value: 'setup' })}${button('Sampling', 'settings', { kind: screen === 'settings' ? 'active' : '' })}</div>
      ${screen === 'settings' ? settingsPanel(item) : regionsPanel(item)}
      <div class="inspector-footer"><div><span>${item.regions.length} ${item.regions.length === 1 ? 'region' : 'regions'} · ${rateLabel(rateOf(item))}/sec</span><small>${sampleCount(item)} sampled frames</small></div>${button('Run demo', 'start', { kind: 'primary', symbol: 'play' })}</div>`;
  } else if (screen === 'process') {
    stage = `<section class="studio-player"><div class="deck-caption"><span>${icon('video', 16)} SAMPLED FRAME PREVIEW</span><span>${item.status === 'saved' ? 'CHECKPOINT' : 'DEMO RUN'}</span></div>
      ${previewOn ? frame(item, sourceOf(item).duration * item.progress) : '<div class="stage-idle">Sampled frame preview is hidden.</div>'}</section>`;
    inspector = `<div class="inspector-head"><span class="eyebrow">PROCESSING</span></div>${progressPanel(item)}${runSummary(item)}`;
  } else {
    stage = screen === 'export' ? exportPanel(item) : evidencePanel(item);
    inspector = `<div class="inspector-head"><span class="eyebrow">REVIEW & EXPORT</span>${status(item)}</div>
      <div class="inspector-tabs">${button('Review', 'screen', { kind: screen === 'review' ? 'active' : '', value: 'review' })}${button('Export', 'screen', { kind: screen === 'export' ? 'active' : '', value: 'export' })}</div>
      ${flagList(item)}<div class="inspector-footer"><small>${pending(item).length ? 'Resolve all flags to export.' : 'All readings are ready to export.'}</small>${button('Export', 'screen', { kind: 'primary', value: 'export', end: 'arrow', disabled: !!pending(item).length })}</div>`;
  }
  return `<div class="workspace studio">${header}<div class="studio-layout" id="workspace-content">${rail}<div class="studio-stage">${stage}</div><aside class="studio-inspector">${inspector}</aside></div>
    <div class="studio-status"><span><i></i> LOCAL DEMO WORKSPACE</span><span>No OCR engine connected</span></div></div>`;
}

function render() {
  app.innerHTML = studio(run(), workspace.screen);
}

function notify(message) {
  announcement.textContent = message;
  document.querySelector('.toast')?.remove();
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `${icon('check', 17)}<span>${html(message)}</span>`;
  document.body.append(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.remove(), 2900);
}

function currentScreen(item) {
  return ({ draft: 'setup', running: 'process', saved: 'process', review: 'review', done: 'review' })[item.status];
}

function pausePlayback() {
  clearInterval(playback);
  playback = null;
  const controls = app.querySelector('[data-play]');
  if (controls) controls.innerHTML = iconButton('Play preview', 'play', 'play');
}

function go(screen) {
  pausePlayback();
  drawing = false;
  const previous = workspace.screen;
  workspace.screen = screen;
  save();
  render();
  if (previous !== screen && ([previous, screen].includes('history') || screen === 'process')) window.scrollTo(0, 0);
}

function showTime(time) {
  const source = sourceOf(run());
  const lastFrame = Math.round(source.duration * source.fps) - 1;
  const sampleFrame = Math.min(lastFrame, Math.max(0, Math.round(time * source.fps)));
  const seconds = sampleFrame / source.fps;
  workspace.time = seconds;
  for (const label of app.querySelectorAll('[data-film-time], [data-current-time]')) label.textContent = clock(seconds);
  const scrub = app.querySelector('[data-scrub]');
  if (scrub) {
    scrub.value = sampleFrame;
    scrub.style.setProperty('--scrub', `${sampleFrame / lastFrame * 100}%`);
  }
  updateReadout(seconds);
}

function updateReadout(time) {
  const frameTime = app.querySelector('[data-film-time]');
  if (frameTime) frameTime.textContent = clock(time);
  app.querySelectorAll('[data-digits]').forEach(display => {
    const target = Number(display.dataset.digits);
    const value = valueAt(time, target);
    display.innerHTML = digits(value);
    display.setAttribute('aria-label', `${target ? 'Oxygen saturation' : 'Heart rate'} ${value}`);
  });
}

function playPreview() {
  if (playback) {
    pausePlayback();
    save();
    return;
  }
  const source = sourceOf(run());
  if (workspace.time >= source.duration - 1 / source.fps) showTime(0);
  const start = performance.now() - workspace.time * 1000;
  playback = setInterval(() => {
    showTime((performance.now() - start) / 1000);
    if (workspace.time >= (Math.round(source.duration * source.fps) - 1) / source.fps) {
      pausePlayback();
      save();
    }
  }, 100);
  const controls = app.querySelector('[data-play]');
  if (controls) controls.innerHTML = iconButton('Pause preview', 'play', 'pause');
}

function validateRegions() {
  const names = run().regions.map(region => region.name.trim().toLowerCase());
  let error = '';
  if (!names.length) error = 'Draw at least one reading region.';
  else if (names.includes('')) error = 'Enter a name for every region.';
  else if (names.includes('time_stamp_in_sec')) error = 'The name time_stamp_in_sec is reserved for the CSV timestamp.';
  else if (new Set(names).size !== names.length) error = 'Each region needs a distinct name.';
  if (!error) return true;
  if (!app.querySelector('[data-region-error]')) go('setup');
  const message = app.querySelector('[data-region-error]');
  message.textContent = error;
  return false;
}

function startRun() {
  if (!validateRegions()) return;
  for (const region of run().regions) region.name = region.name.trim();
  run().progress = 0;
  run().decisions = {};
  selectedFlag = null;
  previewOn = true;
  beginProcessing();
}

function beginProcessing() {
  run().status = 'running';
  go('process');
  updateTimer();
}

function updateTimer() {
  if (jobTimer) return;
  let tick = performance.now();
  jobTimer = setInterval(() => {
    const item = run();
    if (item.status !== 'running') {
      clearInterval(jobTimer);
      jobTimer = null;
      return;
    }

    const now = performance.now();
    item.progress = Math.min(1, item.progress + (now - tick) / 8000);
    tick = now;

    if (item.progress === 1) {
      item.status = flags(item).length ? 'review' : 'done';
      if (workspace.screen === 'process') workspace.screen = 'review';
      selectedFlag = null;
      clearInterval(jobTimer);
      jobTimer = null;
      render();
    } else if (workspace.screen === 'process') {
      updateProgressDisplay(item);
    }
    save();
  }, 333);
}

function updateProgressDisplay(item) {
  app.querySelector('progress').value = item.progress;
  app.querySelector('[data-progress-percent]').textContent = progressLabel(item);
  app.querySelector('[data-progress-count]').textContent = `${Math.floor(item.progress * sampleCount(item))} / ${sampleCount(item)} frames`;
  app.querySelector('[data-processing-left]').textContent = `≈ ${Math.ceil((1 - item.progress) * 8)} sec`;
  app.querySelector('[data-source-left]').textContent = clock(sourceOf(item).duration * (1 - item.progress));
  const lastSample = Math.max(0, Math.floor(item.progress * sampleCount(item)) - 1);
  if (previewOn) updateReadout(lastSample / rateOf(item));
}

function stopRun() {
  run().status = 'saved';
  run().progress = Math.floor(run().progress * sampleCount(run())) / sampleCount(run());
  save();
  render();
  notify('Checkpoint saved at the last completed frame.');
}

function openDialog(kind) {
  dialogTrigger = document.activeElement;
  const isResume = kind === 'resume';
  const title = isResume ? 'Reselect the source recording' : 'Choose a source recording';
  const description = isResume
    ? 'The desktop app would verify the selected file against the original run. For this demo, reselect the matching sample.'
    : 'Select an illustrative local recording to explore the workflow. No video file is uploaded or analyzed.';
  const sourceButtons = Object.entries(sources).map(([key, source]) => {
    const matches = key === run().source;
    const file = isResume && matches ? fileOf(run()) : source.file;
    return `<button type="button" class="pick-source" data-action="${isResume ? 'resume-source' : 'pick-source'}" data-value="${key}">
      <span class="source-icon">${icon('video', 20)}</span><span><strong>${html(file)}</strong><small>${source.fps} FPS · ${clock(source.duration)} · ${source.size}</small></span>${icon('chevron', 17)}</button>`;
  }).join('');
  overlay.innerHTML = `<dialog aria-labelledby="dialog-title"><div class="dialog-head"><div><div class="eyebrow">${isResume ? 'SAVED CHECKPOINT' : 'DEMO MEDIA LIBRARY'}</div><h2 id="dialog-title">${title}</h2></div>${iconButton('Close', 'close-dialog', 'close')}</div><p>${description}</p>
    ${isResume ? `<div class="expected-file">${icon('lock', 16)}<span>Expected source: <strong>${html(fileOf(run()))}</strong></span></div>` : ''}
    <div class="pick-list">${sourceButtons}</div><div class="form-error" data-dialog-error role="alert"></div></dialog>`;
  const dialog = overlay.querySelector('dialog');
  dialog.addEventListener('close', () => {
    overlay.innerHTML = '';
    if (dialogTrigger?.isConnected) dialogTrigger.focus();
  }, { once: true });
  dialog.showModal();
}

function activateJob(item) {
  const previous = run();
  if (previous.status === 'running' && item.id !== previous.id) {
    previous.status = 'saved';
    previous.progress = Math.floor(previous.progress * sampleCount(previous)) / sampleCount(previous);
    notify('Previous run saved at a checkpoint.');
  }
  workspace.history = workspace.history.filter(job => job.id !== item.id && job.id !== previous.id);
  if (previous.id !== item.id && previous.status !== 'draft') workspace.history.unshift(previous);
  workspace.run = item;
  workspace.time = 0;
  selectedFlag = null;
  showAllFlags = false;
  previewOn = true;
  go(currentScreen(item));
}

function decide(unreadable = false) {
  const item = run();
  const flag = selectedReading(item);
  if (!flag) return;
  const value = unreadable ? '' : document.querySelector('#reading').value.trim();
  if (!unreadable && !/^-?\d+(?:\.\d+)?$/.test(value)) {
    document.querySelector('[data-review-error]').textContent = 'Enter a whole number or a decimal with a period, or mark it unreadable.';
    return;
  }
  item.decisions[flag.key] = { value, status: unreadable ? 'unreadable' : value === flag.detected ? 'confirmed' : 'corrected' };
  const next = pending(item);
  selectedFlag = next[0]?.key || flag.key;
  if (!next.length) item.status = 'done';
  save();
  render();
  notify(next.length ? 'Decision saved.' : 'All flagged readings resolved. Export is ready.');
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function download(kind) {
  const item = run();
  if (pending(item).length) return;
  const detailed = kind === 'detailed';
  const headers = detailed
    ? ['time_stamp_in_sec', 'region', 'value_per_frame', 'ocr_confidence', 'review_status']
    : ['time_stamp_in_sec', ...(item.regions.length === 1 ? ['value_per_frame'] : item.regions.map(region => region.name))];
  const rows = [headers];
  const flagIndex = new Map(flags(item).map(flag => [flag.key, flag]));
  for (let sample = 0; sample < sampleCount(item); sample++) {
    const time = sample / rateOf(item);
    const timestamp = Number(time.toFixed(6));
    const readings = item.regions.map(region => {
      const key = `${sample}-${region.id}`;
      const decision = item.decisions[key];
      const flag = flagIndex.get(key);
      return [region.name, decision ? decision.value : valueAt(time, region.target), flag ? flag.confidence : .98, decision?.status || 'accepted'];
    });
    if (detailed) rows.push(...readings.map(reading => [timestamp, ...reading]));
    else rows.push([timestamp, ...readings.map(reading => reading[1])]);
  }
  const blob = new Blob([rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${fileOf(item).replace(/\.[^.]+$/, '')}_demo_${kind}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  notify(`${detailed ? 'Detailed' : 'Basic'} demo CSV downloaded.`);
}

function addRegion(box, target) {
  const item = run();
  const id = item.nextRegion++;
  let number = id;
  while (item.regions.some(region => region.name.trim().toLowerCase() === `region ${number}`)) number++;
  item.regions.push({ ...box, id, target, name: `Region ${number}`, color: (id - 1) % colors.length });
  drawing = false;
  save();
  render();
  app.querySelector(`[data-region-name="${id}"]`)?.focus({ preventScroll: true });
}

const actions = {
  screen(value) { go(value); },
  'studio-tool'(value) {
    go(value);
    if (matchMedia('(max-width: 800px)').matches) {
      const target = value === 'setup' || value === 'settings' ? '.studio-inspector' : '.studio-stage';
      app.querySelector(target)?.scrollIntoView({ block: 'start' });
    }
  },
  settings() { if (validateRegions()) go('settings'); },
  history() { go('history'); },
  'back-run'() { go(currentScreen(run())); },
  import() { openDialog('import'); },
  resume() { openDialog('resume'); },
  'close-dialog'() { overlay.querySelector('dialog')?.close(); },
  'pick-source'(value) {
    overlay.querySelector('dialog')?.close();
    const item = makeRun(value);
    item.regions = [];
    item.nextRegion = 1;
    activateJob(item);
    notify('Demo source loaded at the first frame.');
  },
  'resume-source'(value) {
    if (value !== run().source) {
      overlay.querySelector('[data-dialog-error]').textContent = 'This sample differs from the expected source. Choose the matching recording.';
      return;
    }
    overlay.querySelector('dialog')?.close();
    beginProcessing();
  },
  rewind() { pausePlayback(); showTime(0); save(); },
  jump(value) { pausePlayback(); showTime(Number(value)); save(); },
  play: playPreview,
  draw() {
    pausePlayback();
    drawing = !drawing;
    render();
    if (drawing) app.querySelector('[data-draw-surface]')?.scrollIntoView({ block: 'nearest' });
  },
  'preset-region'(value) {
    const target = Number(value);
    addRegion(templates[target], target);
  },
  'remove-region'(value) {
    run().regions = run().regions.filter(region => region.id !== Number(value));
    save();
    render();
  },
  start: startRun,
  stop: stopRun,
  preview() { previewOn = !previewOn; render(); },
  flag(value) { selectedFlag = value; render(); app.querySelector('#reading')?.focus({ preventScroll: true }); },
  'flag-filter'() {
    showAllFlags = !showAllFlags;
    if (!showAllFlags) selectedFlag = null;
    render();
  },
  unreadable() { decide(true); },
  download,
  job(value) {
    const item = allRuns().find(job => job.id === value);
    if (item) activateJob(item);
  }
};

document.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (control) actions[control.dataset.action]?.(control.dataset.value);
});

document.addEventListener('input', event => {
  const input = event.target;
  if (input.hasAttribute('data-scrub')) {
    pausePlayback();
    showTime(Number(input.value) / sourceOf(run()).fps);
  }
  if (input.hasAttribute('data-region-name')) {
    const region = run().regions.find(box => box.id === Number(input.dataset.regionName));
    if (!region) return;
    region.name = input.value;
    const label = app.querySelectorAll('.region-box > span')[run().regions.indexOf(region)];
    if (label) label.textContent = region.name || `Region ${region.id}`;
    app.querySelector('[data-region-error]').textContent = '';
    save();
  }
});

document.addEventListener('change', event => {
  const input = event.target;
  if (input.hasAttribute('data-scrub')) save();
  const setting = input.dataset.setting;
  if (!setting) return;
  run()[setting] = input.type === 'checkbox' ? input.checked : setting === 'preset' ? input.value : Number(input.value);
  save();
  render();
  app.querySelector(`[data-setting="${setting}"]`)?.focus({ preventScroll: true });
});

document.addEventListener('submit', event => {
  if (event.target.id !== 'review-form') return;
  event.preventDefault();
  decide();
});

function point(event, surface) {
  const rect = surface.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(100, (event.clientX - rect.left) / rect.width * 100)),
    y: Math.max(0, Math.min(100, (event.clientY - rect.top) / rect.height * 100))
  };
}

function rectangle(start, end) {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y) };
}

app.addEventListener('pointerdown', event => {
  const surface = event.target.closest('[data-draw-surface]');
  if (!surface || !drawing || event.button !== 0) return;
  event.preventDefault();
  surface.setPointerCapture(event.pointerId);
  drag = { surface, start: point(event, surface) };
});

app.addEventListener('pointermove', event => {
  if (!drag) return;
  const box = rectangle(drag.start, point(event, drag.surface));
  const preview = drag.surface.querySelector('.draw-box');
  preview.hidden = false;
  Object.assign(preview.style, { left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` });
});

app.addEventListener('pointerup', event => {
  if (!drag) return;
  const { surface, start } = drag;
  drag = null;
  const box = rectangle(start, point(event, surface));
  surface.querySelector('.draw-box').hidden = true;
  if (box.w < 3 || box.h < 3) return;
  const target = box.x + box.w / 2 > 50 ? 1 : 0;
  addRegion(box, target);
});

app.addEventListener('pointercancel', () => {
  if (drag) drag.surface.querySelector('.draw-box').hidden = true;
  drag = null;
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && drawing && !overlay.querySelector('dialog')) actions.draw();
});

render();
