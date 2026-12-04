const $ = id => document.getElementById(id);
const node = (tag, text = '', className = '') => Object.assign(document.createElement(tag), {textContent: text, className});
const sessionKey = 'stocktake-desk-v1';
const reviewChangeKey = sessionKey + ':review-change';
const validId = value => /^[a-f0-9]{32}$/.test(value || '');
const newSession = () => ({
  id: crypto.randomUUID(), name: 'Stocktake · ' + new Intl.DateTimeFormat('en-AU', {dateStyle: 'medium'}).format(new Date()),
  sheets: [], active: null, created: new Date().toISOString(),
});
function storage(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
const stored = storage(sessionKey);
let sessions = Array.isArray(stored?.sessions) ? stored.sessions : [];
let session = sessions.find(item => item.id === stored?.active);
if (!session) {
  session = newSession();
  const recent = localStorage.getItem('stocktake-sheet');
  if (validId(recent)) {
    session.sheets.push({id: recent, name: 'Previous stocktake sheet'});
    session.active = recent;
  }
  sessions.push(session);
}
const reports = new Map();
const overviewReports = new Map();
const pending = new Set();
let revisionChecks = 0, queuedCapture;
const loadErrors = new Map();
const announcedRevisions = new Map();
const latestRevision = id => Math.max(revisionOf(overviewReport(id)), announcedRevisions.get(id) ?? 0);
let selected = null, selectedBySheet = new Map(), opening = 0, importing = false, restoring = false;
let files = [], points = [], previewUrl, imageGeneration = 0, isOriginal = false, zoom = null, undo = null;
const mobile = matchMedia('(max-width:799px)');
const current = () => reports.get(session.active);
const activeRow = () => current()?.report.rows.find(row => row.id === selected);
const revisionOf = result => result?.report.revision ?? 0;
function overviewReport(id) {
  const local = reports.get(id);
  const overview = overviewReports.get(id);
  return !local || (overview && revisionOf(overview) > revisionOf(local)) ? overview : local;
}

const newerRevision = () => current() && latestRevision(current().sheet) > revisionOf(current());
const exportBlocked = () => revisionChecks > 0 || restoring || newerRevision();
const membershipMatches = entries => session.sheets.length === entries.length &&
  entries.every((entry, index) => entry.id === session.sheets[index].id);

const base = id => '/api/sheets/' + id;
const sheetExportUrl = (result, format) => base(result.sheet) + '/' + format + '?revision=' + revisionOf(result);
const resolved = row => Boolean(row.verified || row.exclusion_reason);
function mergeSheets(known, additions) {
  const entries = new Map(known.map(entry => [entry.id, entry]));
  for (const entry of additions) {
    if (!entries.has(entry.id)) entries.set(entry.id, entry);
  }
  return [...entries.values()];
}

async function persist(patch = {}) {
  const snapshot = structuredClone(session);
  const save = () => {
    const saved = storage(sessionKey);
    const register = Array.isArray(saved?.sessions) ? saved.sessions : [];
    const existing = register.find(item => item.id === snapshot.id);
    const updated = existing
      ? {...existing, sheets: mergeSheets(existing.sheets, snapshot.sheets)}
      : snapshot;
    updated.removed = [...new Set([...(updated.removed || []), ...(snapshot.removed || [])])];
    updated.sheets = updated.sheets.filter(entry => !updated.removed.includes(entry.id));
    if ('name' in patch) updated.name = patch.name;
    if ('active' in patch) updated.active = patch.active;
    if (patch.distinctSku) {
      updated.distinct = {...updated.distinct, [patch.distinctSku]: patch.distinctKey};
    }
    if (patch.exportedSheet) {
      const entry = updated.sheets.find(item => item.id === patch.exportedSheet);
      if (entry) entry.exportedRevision = Math.max(entry.exportedRevision ?? 0, patch.exportedRevision);
    }
    if (updated.active && !updated.sheets.some(entry => entry.id === updated.active)) {
      updated.active = updated.sheets[0]?.id ?? null;
    }
    const next = register.filter(item => item.id !== updated.id);
    const previousIndex = register.findIndex(item => item.id === updated.id);
    next.splice(previousIndex < 0 ? next.length : previousIndex, 0, updated);
    localStorage.setItem(sessionKey, JSON.stringify({
      active: patch.activate || !saved?.active ? updated.id : saved.active, sessions: next,
    }));
  };
  try {
    if (navigator.locks) await navigator.locks.request(sessionKey, save);
    else save();
  } catch {
    $('status').textContent = 'Browser storage is unavailable. Keep this tab open to retain the session list.';
  }
}

function refreshRegister() {
  const saved = storage(sessionKey);
  if (!Array.isArray(saved?.sessions)) return false;
  const previous = session.sheets.map(entry => entry.id).join(',');
  const previousSessions = sessions.length;
  const previousName = session.name;
  const shared = saved.sessions.find(item => item.id === session.id);
  if (shared) {
    session.name = shared.name;
    if (document.activeElement !== $('session-name')) $('session-name').value = session.name;
    session.removed = [...new Set([...(shared.removed || []), ...(session.removed || [])])];
    session.sheets = mergeSheets(shared.sheets, session.sheets).filter(entry => !session.removed.includes(entry.id));
    if (session.active && !session.sheets.some(entry => entry.id === session.active)) {
      openSheet(session.sheets[0]?.id ?? null, false);
    }
  }
  for (const item of saved.sessions) {
    const index = sessions.findIndex(entry => entry.id === item.id);
    if (index < 0) sessions.push(item);
    else if (item.id !== session.id) sessions[index] = item;
  }
  return session.sheets.map(entry => entry.id).join(',') !== previous || sessions.length !== previousSessions || session.name !== previousName;
}
window.addEventListener('storage', event => {
  if (event.key === sessionKey && refreshRegister()) {
    renderSession();
    refreshOverview(session.sheets.filter(entry => !overviewReport(entry.id)).map(entry => entry.id));
  }
  if (event.key === reviewChangeKey) {
    const change = storage(reviewChangeKey);
    if (change && session.sheets.some(entry => entry.id === change.sheet)) {
      announcedRevisions.set(change.sheet, Math.max(latestRevision(change.sheet), change.revision));
      refreshOverview([change.sheet]);
    }
  }
});

async function api(path, options) {
  const response = await fetch(path, options);
  const content = await response.json();
  if (!response.ok) throw new Error(content.error || 'The local request failed.');
  return content;
}
const post = (path, data) => api(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
async function refreshOverview(ids) {
  const activeSession = session.id;
  if (!ids.length) return;
  revisionChecks++;
  syncControls();
  renderSession();
  const results = await Promise.allSettled(ids.map(id => api(base(id))));
  revisionChecks--;
  if (session.id !== activeSession) {
    syncControls();
    renderSession();
    return;
  }
  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    const report = result.value;
    if (!overviewReport(report.sheet) || revisionOf(report) > revisionOf(overviewReport(report.sheet))) {
      overviewReports.set(report.sheet, report);
    }
  }
  syncControls();
  renderSession();
}

window.addEventListener('focus', () => {
  refreshRegister();
  refreshOverview(session.sheets.map(entry => entry.id));
});

const models = report => [report.models?.primary, report.models?.comparison].filter(Boolean);
const stateNames = {partial: 'In review', unreconciled: 'Unreconciled', 'ocr-match': 'OCR match', mismatch: 'Mismatch', reconciled: 'Reconciled'};
const stateLabel = result => stateNames[result?.export_status] || 'Draft';

function conflicts() {
  const candidates = new Map(), evidence = new Map();
  for (const entry of session.sheets) {
    const result = overviewReport(entry.id);
    for (const row of result?.report.rows || []) {
      const sku = row.verified?.sku || row.sku.raw;
      if (row.exclusion_reason || !Object.hasOwn(result.report.catalogue.items, sku)) continue;
      const sources = candidates.get(sku) || new Set();
      sources.add(entry.id);
      candidates.set(sku, sources);
      const rows = evidence.get(sku) || [];
      rows.push({id: entry.id, name: entry.name, row: row.id, quantity: row.verified?.quantity ?? null});
      evidence.set(sku, rows);
    }
  }
  const repeated = [...candidates].filter(([, ids]) => ids.size > 1).map(([sku]) => sku);
  const keys = new Map(repeated.map(sku => [sku, JSON.stringify(evidence.get(sku).map(
    row => [row.id, row.row, row.quantity]))]));
  const unreviewed = repeated.filter(sku =>
    evidence.get(sku).some(row => row.quantity === null) || session.distinct?.[sku] !== keys.get(sku));
  return {candidates: repeated, unreviewed, evidence, keys};
}
function sessionStats() {
  const results = session.sheets.map(item => overviewReport(item.id));
  const loaded = results.filter(Boolean);
  const reconciled = loaded.filter(item => item.export_status === 'reconciled');
  const mismatch = loaded.filter(item => item.export_status === 'mismatch');
  const unresolved = loaded.filter(item => item.reconciliation.unresolved);
  const duplicates = conflicts();
  return {
    results: loaded, reconciled, mismatch, unresolved, duplicates,
    missing: results.length - loaded.length,
    approved: loaded.reduce((count, item) => count + item.report.rows.filter(row => row.verified).length, 0),
    flagged: loaded.reduce((count, item) => count + item.report.rows.filter(row => row.flags.length && !resolved(row)).length, 0),
    units: reconciled.reduce((count, item) => count + item.reconciliation.approved_sum, 0),
    ready: Boolean(results.length && results.length === reconciled.length && !duplicates.unreviewed.length),
  };
}
$('review-duplicate').addEventListener('click', () => {
  const sku = $('duplicate-sku').value;
  const details = conflicts();
  const rows = details.evidence.get(sku);
  if (!rows) return;
  const currentSession = session.id;
  const key = details.keys.get(sku);
  const dialog = $('duplicate-dialog'), checkbox = $('distinct-counts');
  $('duplicate-title').textContent = 'Repeated SKU ' + sku;
  $('duplicate-sources').replaceChildren(...rows.map(row => node('li',
    `${row.name} · Row ${row.row} · ${row.quantity == null ? 'Count needs approval' : row.quantity + ' approved units'}`)));
  checkbox.checked = false;
  checkbox.disabled = rows.some(row => row.quantity === null);
  $('keep-distinct').disabled = true;
  dialog.returnValue = '';
  dialog.showModal();
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'confirm' || !checkbox.checked || session.id !== currentSession || conflicts().keys.get(sku) !== key) return;
    session.distinct ||= {};
    session.distinct[sku] = key;
    persist({distinctSku: sku, distinctKey: key});
    renderSession();
    $('status').textContent = 'Verified separate counts for SKU ' + sku + '.';
  }, {once: true});
});
$('distinct-counts').addEventListener('change', () => { $('keep-distinct').disabled = !$('distinct-counts').checked; });
const sessionState = stats => stats.ready ? 'reconciled' : 'incomplete';
const sessionExportBusy = () => importing || restoring || exportBlocked() || session.sheets.some(entry => pending.has(entry.id));
function renderSession() {
  const stats = sessionStats();
  const count = session.sheets.length;
  $('session-progress').textContent = `${count} sheets · ${stats.reconciled.length} reconciled · ${count - stats.reconciled.length - stats.mismatch.length} need review · ${stats.mismatch.length} mismatch`;
  $('session-summary').textContent = `${count} sheets · ${stats.approved} approved rows · ${stats.flagged} flagged · ${stats.mismatch.length} mismatches`;
  $('session-duplicates').hidden = !stats.duplicates.candidates.length;
  $('session-duplicates').textContent = stats.duplicates.candidates.length
    ? 'Repeated across sheets · ' + stats.duplicates.candidates.join(', ') +
      (stats.duplicates.unreviewed.length ? ' · Review still required.' : ' · Verified as distinct counts.') : '';
  const duplicatePicker = $('duplicate-sku');
  const previousSku = duplicatePicker.value;
  duplicatePicker.replaceChildren(...stats.duplicates.candidates.map(sku => new Option(sku, sku)));
  if (stats.duplicates.candidates.includes(previousSku)) duplicatePicker.value = previousSku;
  $('duplicate-review').hidden = !stats.duplicates.candidates.length;
  $('sheet-queue').replaceChildren(...session.sheets.map((entry, index) => {
    const result = overviewReport(entry.id);
    const count = result?.report.rows.filter(row => row.flags.length && !resolved(row)).length;
    const label = loadErrors.has(entry.id) ? 'Unavailable' : stateLabel(result);
    const tab = node('button', '', 'sheet-tab');
    tab.type = 'button';
    tab.dataset.sheet = entry.id;
    tab.setAttribute('aria-pressed', String(session.active === entry.id));
    tab.title = count === undefined ? label : `${count} flagged · ${result.reconciliation.unresolved} unresolved`;
    tab.append(node('span', String(index + 1).padStart(2, '0'), 'page-number'), node('strong', entry.name),
      node('span', label + (count === undefined ? '' : ` · ${count} flagged`), 'sheet-meta'));
    tab.addEventListener('click', () => openSheet(entry.id));
    return tab;
  }));
  const register = $('session-register');
  register.replaceChildren(...sessions.map(item => new Option(item.name || 'Untitled session', item.id)));
  register.value = session.id;
  register.hidden = sessions.length < 2;
  $('session-total').textContent = `${stats.ready ? 'Session ready to export' : 'Session incomplete'} · ${stats.units} approved units on reconciled sheets · ${stats.unresolved.length} unresolved · ${stats.mismatch.length} mismatch`;
  $('session-csv').disabled = !stats.approved || sessionExportBusy();
  $('session-report').disabled = $('print-report').disabled = !count || sessionExportBusy();
  const scanSizes = session.sheets.map(entry => overviewReport(entry.id)?.scan_bytes);
  const scanMB = scanSizes.reduce((total, size) => total + (size ?? 0), 0) / 1_000_000;
  $('storage-summary').textContent = `Local storage · ${count} sheets · ${scanMB.toFixed(2)} MB of scan images${scanSizes.some(size => size == null) ? ' (known sizes)' : ''}`;
  $('remove-sheet').disabled = !session.active || importing || restoring || pending.size > 0;
  $('review-unresolved').disabled = !stats.unresolved.length;
  $('review-duplicate').disabled = sessionExportBusy();
}

function applyStep(step) {
  document.body.dataset.step = step;
  document.querySelectorAll('.steps button').forEach(button => {
    if (button.dataset.step === step) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
}
function togglePanel(key, open) {
  document.body.classList.toggle(key + '-open', open);
  $(key + '-toggle').setAttribute('aria-expanded', String(open));
}
async function openSheet(id, navigate = true) {
  const serial = ++opening;
  session.active = id;
  selected = selectedBySheet.get(id) ?? null;
  isOriginal = false;
  zoom = null;
  if (navigate) { applyStep('inspect'); togglePanel('rail', false); $('recovery').hidden = true; }
  await persist({active: id, activate: true});
  if (serial !== opening) return;
  render();
  if (!id) return;
  try {
    const result = await api(base(id));
    if (serial !== opening || session.active !== id) return;
    const saved = reports.get(id);
    if (!saved || (saved.report.revision ?? 0) < (result.report.revision ?? 0)) {
      reports.set(id, result);
      loadErrors.delete(id);
      render();
    }
  } catch (error) {
    if (serial !== opening) return;
    loadErrors.set(id, error.message);
    $('status').textContent = error.message;
    renderSession();
  }
}
async function restore() {
  const id = session.id;
  restoring = true;
  const ids = session.sheets.map(item => item.id).filter(validId);
  const results = await Promise.allSettled(ids.map(id => api(base(id))));
  if (session.id !== id) return;
  results.forEach((result, index) => {
    const sheet = ids[index];
    if (result.status === 'fulfilled') {
      if (!reports.has(sheet) || revisionOf(reports.get(sheet)) <= revisionOf(result.value)) reports.set(sheet, result.value);
      loadErrors.delete(sheet);
    } else loadErrors.set(sheet, result.reason.message);
  });
  restoring = false;
  if (!session.sheets.some(entry => entry.id === session.active)) session.active = session.sheets[0]?.id ?? null;
  render();
  persist();
}
$('remove-sheet').addEventListener('click', async () => {
  if ($('remove-sheet').disabled) return;
  const id = session.active;
  if (!window.confirm('Remove this sheet from the session? The scan and review history will stay on this machine.')) return;
  session.removed = [...(session.removed || []), id];
  session.sheets = session.sheets.filter(entry => entry.id !== id);
  await openSheet(session.sheets[0]?.id ?? null, false);
  $('status').textContent = 'Sheet removed from this session. Its local review history was retained.';
});
const sessionName = $('session-name');
function commitSessionName() {
  const name = sessionName.value.trim() || 'Untitled session';
  sessionName.value = name;
  if (name === session.name) return;
  session.name = name;
  persist({name});
  renderSession();
}
sessionName.value = session.name;
sessionName.addEventListener('change', commitSessionName);
sessionName.addEventListener('blur', () => { sessionName.value = session.name; });
sessionName.addEventListener('keydown', event => {
  if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === 'Escape') sessionName.value = session.name;
  else commitSessionName();
  sessionName.blur();
});
$('new-session').addEventListener('click', () => switchSession(newSession()));
$('session-register').addEventListener('change', () => switchSession(sessions.find(item => item.id === $('session-register').value)));
function switchSession(next) {
  if (!next || importing) return;
  if (!sessions.includes(next)) sessions.push(next);
  session = next;
  selected = null;
  isOriginal = false;
  zoom = null;
  opening++;
  $('session-name').value = session.name;
  $('status').textContent = '';
  $('recovery').hidden = true;
  persist({activate: true});
  applyStep('session');
  render();
  restore();
}

function selectFiles(incoming) {
  files = [...incoming];
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  points = [];
  $('corners').value = '';
  $('perspective').hidden = files.length !== 1;
  if (files.length === 1) {
    previewUrl = URL.createObjectURL(files[0]);
    $('input-preview').src = previewUrl;
  }
  const photo = files.length === 1 ? files[0] : null;
  $('quality-preview').hidden = !photo;
  $('quality-warnings').replaceChildren();
  if (photo) checkPhoto(photo);
  $('status').textContent = files.length ? `${files.length} selected. Extract counts when ready.` : '';
}
$('file').addEventListener('change', () => selectFiles($('file').files));
async function checkPhoto(photo) {
  $('quality-state').textContent = 'Checking photo quality…';
  try {
    if (photo.size > 10_000_000) throw new Error('Choose an image of 10 MB or less.');
    const quality = await post('/api/quality', {image: await encode(photo)});
    if (files[0] !== photo || files.length !== 1) return;
    $('quality-state').textContent = quality.warnings.length ? 'Check the photo before extraction.' : 'No preflight warnings.';
    $('quality-warnings').replaceChildren(...quality.warnings.map(warning => node('li', warning)));
  } catch (error) {
    if (files[0] === photo && files.length === 1) $('quality-state').textContent = error.message;
  }
}
$('capture').addEventListener('click', () => $('capture-guide').showModal());
$('capture-upload').addEventListener('click', () => {
  $('capture-guide').close();
  $('file').click();
});
$('launch-camera').addEventListener('click', () => {
  $('capture-guide').close();
  if (!('capture' in $('camera'))) {
    $('capture-status').textContent = 'Camera unavailable · Upload a photo instead.';
    return;
  }
  try { $('camera').click(); }
  catch { $('capture-status').textContent = 'Camera unavailable · Upload a photo instead.'; }
});
function stageCapture(photo) {
  $('file').value = '';
  selectFiles([photo]);
  applyStep('session');
  togglePanel('rail', true);
  $('capture-status').textContent = 'Photo ready. Check the page and mark corners if needed.';
}
$('camera').addEventListener('cancel', () => {
  $('capture-status').textContent = 'Capture cancelled or unavailable · Upload a photo instead.';
});
$('camera').addEventListener('change', () => {
  const [photo] = $('camera').files;
  $('camera').value = '';
  if (!photo) return;
  if (importing) {
    queuedCapture = photo;
    $('capture-status').textContent = 'Photo queued. The current extraction will finish first.';
  } else stageCapture(photo);
});
$('input-preview').addEventListener('click', event => {
  const preview = $('input-preview');
  const bounds = preview.getBoundingClientRect();
  if (points.length === 4) points = [];
  points.push([
    Math.max(0, Math.min(preview.naturalWidth - 1, Math.round((event.clientX - bounds.left) * preview.naturalWidth / bounds.width))),
    Math.max(0, Math.min(preview.naturalHeight - 1, Math.round((event.clientY - bounds.top) * preview.naturalHeight / bounds.height))),
  ]);
  $('corners').value = JSON.stringify(points);
  $('status').textContent = `${points.length} of 4 corners marked.`;
});
const encode = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.onerror = () => reject(new Error('Unable to read the image.'));
  reader.readAsDataURL(file);
});
async function importFiles() {
  if (importing) return;
  const batch = [...files];
  if (!batch.length) { $('status').textContent = 'Choose an image or load the labelled example.'; return; }
  const options = {rotation: Number($('rotation').value), strategy: $('strategy').value, corners: null};
  try {
    if (batch.length === 1 && $('corners').value) options.corners = JSON.parse($('corners').value);
  } catch { $('status').textContent = 'Enter four valid corner coordinates.'; return; }
  importing = true;
  const controls = ['process', 'example', 'file', 'new-session', 'session-register', 'rotation', 'strategy'];
  controls.forEach(id => { $(id).disabled = true; });
  $('recovery').hidden = true;
  document.body.classList.add('extracting');
  renderSession();
  const notes = [];
  let last;
  try {
    for (const [index, file] of batch.entries()) {
      const progress = `Reading the sheet… ${index + 1} / ${batch.length}`;
      $('status').textContent = progress;
      $('import-progress').textContent = progress;
      try {
        if (file.size > 10_000_000) throw new Error('Choose an image under 10 MB.');
        const buffer = await file.arrayBuffer();
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))].map(byte => byte.toString(16).padStart(2, '0')).join('');
        const add = async () => {
          refreshRegister();
          const duplicate = session.sheets.find(entry => entry.hash === hash);
          if (duplicate) {
            notes.push(`${file.name}: duplicate of ${duplicate.name} (identical file).`);
            return duplicate.id;
          }
          const result = await post('/api/sheets', {...options, image: await encode(file)});
          session.sheets.push({id: result.sheet, name: file.name, hash});
          reports.set(result.sheet, result);
          await persist();
          refreshRegister();
          renderSession();
          return result.sheet;
        };
        const lock = sessionKey + ':import:' + session.id + ':' + hash;
        last = navigator.locks ? await navigator.locks.request(lock, add) : await add();
      } catch (error) { notes.push(`${file.name}: ${error.message}`); }
    }
    if (last) await openSheet(last);
    if (notes.length) {
      $('status').textContent = notes.join(' ');
      const failures = notes.filter(note => !note.includes('(identical file)'));
      if (failures.length) {
        $('recovery-detail').textContent = failures.join(' ');
        $('recovery').hidden = false;
        if (!last) { $('source-content').hidden = true; $('empty').hidden = true; }
        applyStep('inspect');
      }
    } else $('status').textContent = 'Extraction complete. Select a row to inspect its source.';
  } finally {
    document.body.classList.remove('extracting');
    $('import-progress').textContent = '';
    importing = false;
    controls.forEach(id => { $(id).disabled = false; });
    if (queuedCapture) {
      stageCapture(queuedCapture);
      queuedCapture = null;
    }
    renderSession();
  }
}
$('upload').addEventListener('submit', event => { event.preventDefault(); importFiles(); });
$('example').addEventListener('click', async () => {
  if (importing) return;
  const button = $('example');
  button.disabled = true;
  try {
    const condition = $('example-condition').value;
    const response = await fetch('/api/example/' + condition);
    if (!response.ok) throw new Error('Unable to load the example.');
    $('file').value = '';
    $('rotation').value = '0';
    selectFiles([new File([await response.blob()], condition + '.png', {type: 'image/png'})]);
    await importFiles();
  } catch (error) { $('status').textContent = error.message; }
  finally { button.disabled = false; }
});

const fieldText = field => field.state === 'blank' ? 'Blank' : field.state === 'unreadable' ? 'Unreadable' : field.raw === '0' ? '0 · Zero' : field.raw || '—';
const rowState = row => row.verified ? 'Approved' : row.exclusion_reason ? 'Excluded' : 'Needs review';
const rowLabel = row => String(row.id).padStart(3, '0');
function rowsForFilter(rows, filter) {
  const needs = row => !resolved(row);
  const within = row => row.flags.includes('Repeated SKU');
  const across = new Set(conflicts().candidates);
  const filters = {
    all: () => true, attention: needs,
    disagreement: row => needs(row) && (row.sku.model_disagreement || row.count.model_disagreement),
    unknown: row => needs(row) && row.flags.includes('Unknown or ambiguous SKU'),
    duplicates: row => within(row) || across.has(row.verified?.sku || row.sku.raw),
    unreadable: row => needs(row) && [row.sku, row.count].some(field => field.state === 'unreadable'),
    approved: row => Boolean(row.verified), excluded: row => Boolean(row.exclusion_reason),
  };
  const result = rows.filter(filters[filter]);
  if (filter === 'attention') result.sort((a, b) => Number(Boolean(b.flags.length)) - Number(Boolean(a.flags.length)));
  return result;
}
function renderRows() {
  const result = current();
  const rows = rowsForFilter(result?.report.rows || [], $('filter').value);
  const container = $('rows');
  $('queue-empty').hidden = Boolean(rows.length);
  $('queue-empty').textContent = result ? 'No rows in this filter.' : 'Open a sheet to review its rows.';
  const oldPositions = new Map([...container.children].map(card => [card.dataset.row, card.getBoundingClientRect().top]));
  container.replaceChildren(...rows.map(row => {
    const card = node('button', '', 'row-button');
    card.type = 'button';
    card.dataset.row = row.id;
    card.setAttribute('aria-label', `Row ${row.id} · ${row.verified?.sku || row.sku.raw || 'No SKU'} · ${row.verified?.quantity ?? fieldText(row.count)} · ${rowState(row)}`);
    card.disabled = pending.has(result.sheet);
    card.setAttribute('aria-pressed', String(selected === row.id));
    const quantity = row.verified ? (row.verified.quantity === 0 ? '0 · Zero' : row.verified.quantity) : fieldText(row.count);
    const summary = node('strong', `Row ${rowLabel(row)} · ${row.verified?.sku || row.sku.raw || '—'} · ${quantity}`, 'mono');
    const state = rowState(row);
    card.append(summary, node('span', state, 'chip ' + (row.verified ? 'approved' : row.exclusion_reason ? 'excluded' : '')));
    const suggestion = !resolved(row) && row.sku.segmentation_suggestion;
    const reason = row.exclusion_reason || (suggestion ? 'SKU touching-digit suggestion needs review' : row.flags[0]);
    if (reason) {
      const reasonLabel = node('span', reason, 'row-reason');
      reasonLabel.id = 'row-reason-' + row.id;
      card.setAttribute('aria-describedby', reasonLabel.id);
      card.append(reasonLabel);
    }
    const score = Math.min(row.sku.confidence, row.count.confidence);
    const meter = document.createElement('meter');
    meter.value = Number.isFinite(score) ? score : 0;
    meter.max = 1;
    meter.setAttribute('aria-label', `Weakest OCR screening score ${Math.round(meter.value * 100)} percent`);
    card.append(meter);
    card.addEventListener('click', () => selectRow(row.id));
    return card;
  }));
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const card of container.children) {
      const old = oldPositions.get(card.dataset.row);
      const change = old === undefined ? 0 : old - card.getBoundingClientRect().top;
      if (change) card.animate([{transform: `translateY(${change}px)`}, {transform: 'none'}],
        {duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)'});
    }
  }
}
function selectRow(id, announce = true) {
  if (!current() || pending.has(current().sheet)) return;
  selected = id;
  selectedBySheet.set(current().sheet, id);
  renderRows();
  inspect();
  togglePanel('inspector', true);
  if (mobile.matches) {
    applyStep('review');
    document.body.classList.add('editor-open');
  }
  $('selected').focus({preventScroll: mobile.matches});
  if (announce) $('review-status').textContent = `Row ${id} selected. Check both source cells.`;
}
function nextFlagged() {
  const rows = current()?.report.rows || [];
  const options = rows.filter(row => !resolved(row) && row.flags.length);
  if (!options.length) { $('review-status').textContent = 'No flagged rows remain.'; return; }
  if (!['all', 'attention'].includes($('filter').value)) $('filter').value = 'attention';
  selectRow((options.find(row => row.id > selected) || options[0]).id);
}
const closeEditor = () => {
  document.body.classList.remove('editor-open');
  const button = $('rows').querySelector('[aria-pressed="true"]');
  (button || $('filter')).focus();
};
function inspect() {
  const row = activeRow();
  $('review').hidden = !row;
  drawSources();
  if (!row) return;
  $('selected').textContent = `Review row ${row.id} · OCR ${row.sku.raw || fieldText(row.sku)} / ${row.count.raw || fieldText(row.count)}`;
  $('row-state').textContent = rowState(row);
  $('row-state').className = 'chip ' + (row.verified ? 'approved' : row.exclusion_reason ? 'excluded' : '');
  $('sku').value = row.verified?.sku ?? (row.sku.model_disagreement || row.sku.segmentation_suggestion ? '' : row.sku.raw);
  const report = current().report;
  const disputed = row.count.model_disagreement || (report.quality_gate && (
    row.count.confidence < report.review_cutoff || report.scan_quality?.warnings.length));
  $('quantity').value = row.verified?.quantity ?? (disputed || row.count.state !== 'recognised' ? '' : row.count.raw);
  const readings = [['SKU', row.sku], ['Quantity', row.count]]
    .filter(([, field]) => field.model_disagreement)
    .map(([label, field]) => `${label}: Primary ${field.raw} · Second ${field.comparison_raw}. Verify from crop.`);
  if (row.sku.segmentation_suggestion) readings.push(`Possible SKU ${row.sku.segmentation_suggestion} · Verify from crop.`);
  $('model-comparison').textContent = readings.join(' ');
  $('model-comparison').hidden = !readings.length;
  $('exclusion-type').value = '';
  $('exclusion-reason').value = '';
  if (row.exclusion_reason) {
    const [type, ...note] = row.exclusion_reason.split(' · ');
    const option = [...$('exclusion-type').options].find(item => item.value === type);
    $('exclusion-type').value = option ? type : 'Other';
    $('exclusion-reason').value = option ? note.join(' · ') : row.exclusion_reason;
  }
  $('combine-instructions').hidden = true;
  $('suggestions').replaceChildren(...row.suggestions.map(sku => {
    const button = node('button', `Use ${sku} · ${report.catalogue.items[sku]}`);
    button.type = 'button';
    button.addEventListener('click', () => {
      $('sku').value = sku;
      $('sku').focus();
      syncControls();
    });
    return button;
  }));
  syncControls();
}
function approvedDuplicate(sku) {
  return current()?.report.rows.find(row => row.id !== selected && row.verified?.sku === sku);
}
const input = id => $(id).value.trim();
function syncControls() {
  const result = current(), row = activeRow();
  const saving = Boolean(result && pending.has(result.sheet));
  const sku = input('sku'), quantity = input('quantity');
  const known = result && Object.hasOwn(result.report.catalogue.items, sku);
  const duplicate = approvedDuplicate(sku);
  const approved = Boolean(row?.verified);
  const message = row && !approved ? (
    duplicate ? 'Already approved on this sheet. Inspect the approved row before reconciling repeated counts.' :
    sku && !known ? 'SKU not in catalogue · Review the crop.' :
    row.flags.includes('Repeated SKU') ? 'Repeated SKU · Verify that these counts refer to the same item.' :
    !quantity ? 'Enter a verified whole-number count. Leave blank while unresolved.' :
    !/^[0-9]{1,6}$/.test(quantity) ? 'Quantity must be a whole number from 0 to 999999.' : ''
  ) : '';
  $('field-message').textContent = message;
  $('duplicate-actions').hidden = !duplicate && !row?.flags.includes('Repeated SKU');
  $('inspect-approved').hidden = !duplicate;
  $('approve').disabled = saving || !row || approved || Boolean(row.exclusion_reason) || !known || !/^[0-9]{1,6}$/.test(quantity) || Boolean(duplicate);
  $('exclude').disabled = saving || !row || approved || Boolean(row.exclusion_reason) ||
    !input('exclusion-type') || (input('exclusion-type') === 'Other' && !input('exclusion-reason'));
  $('reopen').disabled = saving || !row || !resolved(row);
  for (const selector of ['#review input', '#review select', '#suggestions button', '.row-button']) {
    document.querySelectorAll(selector).forEach(control => { control.disabled = saving || (approved && ['sku','quantity'].includes(control.id)); });
  }
  $('total').disabled = saving;
  $('total-form').querySelector('button').disabled = saving;
  const stale = newerRevision();
  const stats = $('stats');
  stats.hidden = Boolean(stale);
  $('sheet-revision').hidden = !result;
  $('sheet-revision').textContent = result ? 'Revision ' + revisionOf(result) : '';
  $('revision-notice').hidden = !stale;
  $('revision-notice').textContent = stale ?
    `Session updated in another tab · Reload revision ${latestRevision(result.sheet)} before exporting.` : '';
  $('refresh-revision').hidden = !stale;
  const csv = $('download-csv'), json = $('download-json');
  for (const [format, link, available] of [['csv', csv, result?.csv_available], ['json', json, result]]) {
    if (available && !saving && !exportBlocked()) link.href = sheetExportUrl(result, format);
    else link.removeAttribute('href');
    link.setAttribute('aria-disabled', String(!available || saving || exportBlocked()));
  }
  $('csv-note').hidden = !result || result.csv_available;
  $('undo').hidden = !undo || undo.sheet !== result?.sheet || Date.now() >= undo.until;
  $('undo').disabled = saving;
  $('next-flagged').disabled = !result || saving;
}
function renderHistory(report) {
  $('history').replaceChildren(...(report?.history || []).map(event => {
    const value = state => state == null ? 'Unresolved' : typeof state !== 'object' ? String(state) :
      state.exclusion_reason || `${state.sku} · ${state.quantity}`;
    return node('li', `${event.row == null ? 'Printed total' : 'Row ' + event.row} · ${event.action} · ${value(event.before)} → ${value(event.after)} · ${event.time}`);
  }));
}
function render() {
  const result = current(), report = result?.report;
  const entry = session.sheets.find(item => item.id === session.active);
  const exported = result && entry?.exportedRevision === revisionOf(result);
  $('sheet-state').textContent = exported ? 'Exported' : stateLabel(result);
  $('sheet-state').className = 'chip ' + (result?.export_status || 'draft');
  $('source-content').hidden = !result;
  $('empty').hidden = Boolean(result) || !$('recovery').hidden;
  $('queue-controls').hidden = !result;
  $('total-form').hidden = !result;
  $('history-panel').hidden = !result;
  $('sheet-heading').textContent = entry?.name || 'Source sheet';
  $('model-provenance').textContent = report ? models(report).map(item => `${item.family} · ${item.sha256.slice(0, 12)}`).join(' / ') || 'Model identifier unavailable' : '';
  $('command-model').textContent = $('model-provenance').textContent;
  $('command-model').title = $('model-provenance').textContent;
  $('catalogue').textContent = report ? `Version ${report.catalogue.version} · ${Object.keys(report.catalogue.items).length} SKUs · ${report.rows.filter(row => row.flags.includes('Unknown or ambiguous SKU') && !resolved(row)).length} unknown` : 'Load a sheet to view its catalogue.';
  const warnings = report?.scan_quality?.warnings || [];
  $('scan-warnings').hidden = !warnings.length;
  $('scan-warnings').replaceChildren(...warnings.map(warning => node('li', warning)));
  if (result) {
    const rec = result.reconciliation;
    const source = rec.total_source === 'reviewed' ? 'Confirmed total' : 'OCR total';
    $('total').value = report.verified_total ?? report.total.raw;
    const oldStats = $('stats').textContent;
    $('stats').textContent = `${rec.unresolved} unresolved · ${rec.excluded} excluded · Approved sum ${rec.approved_sum} · ${rec.stated_total === null ? 'Printed total unconfirmed' : source + ' ' + rec.stated_total} · Difference ${rec.difference ?? 'pending'} · Export: ${result.export_status}`;
    if (oldStats !== $('stats').textContent && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      $('stats').animate([{opacity: .65}, {opacity: 1}], {duration: 120});
    }
  } else $('stats').textContent = 'No sheet selected';
  $('dock').classList.toggle('mismatch', result?.export_status === 'mismatch');
  renderSession();
  renderHistory(report);
  renderRows();
  setImage();
  inspect();
  syncControls();
}
$('refresh-revision').addEventListener('click', () => openSheet(session.active, false));
$('reload-revision').addEventListener('click', () => openSheet(session.active, false));
async function updateReview(fields, {recordUndo = true, message = ''} = {}) {
  const result = current();
  if (!result || pending.has(result.sheet)) return false;
  const id = result.sheet;
  if (newerRevision()) {
    $('review-conflict').showModal();
    return false;
  }
  const before = result.report.rows.find(row => row.id === fields.row);
  pending.add(id);
  syncControls();
  renderSession();
  try {
    const updated = await post(base(id) + '/review', {...fields, revision: result.report.revision ?? 0});
    reports.set(id, updated);
    try {
      localStorage.setItem(reviewChangeKey, JSON.stringify({sheet: id, revision: revisionOf(updated)}));
    } catch { /* Other tabs can still refresh on focus. */ }
    if (current()?.sheet !== id) { renderSession(); return false; }
    if (recordUndo && before) {
      const action = {sheet: id, row: before.id, before: before.verified || before.exclusion_reason,
        revision: updated.report.revision, until: Date.now() + 10_000};
      undo = action;
      setTimeout(() => { if (undo === action) { undo = null; syncControls(); } }, 10_000);
    } else if (fields.action === 'confirm-total') undo = null;
    render();
    $(fields.action === 'confirm-total' ? 'export-status' : 'review-status').textContent = message;
    const card = $('rows').querySelector(`[data-row="${fields.row}"]`);
    if (card && fields.action === 'exclude') card.classList.add('excluded-stroke');
    if (fields.action === 'approve' && recordUndo) $('row-state').classList.add('stamp');
    return true;
  } catch (error) {
    if (current()?.sheet === id && error.message.includes('This sheet changed')) {
      await refreshOverview([id]);
      if (current()?.sheet === id && !$('review-conflict').open) $('review-conflict').showModal();
    }
    if (current()?.sheet === id) $(fields.action === 'confirm-total' ? 'export-status' : 'review-status').textContent = error.message;
    return false;
  } finally {
    pending.delete(id);
    syncControls();
    renderSession();
  }
}
$('review').addEventListener('submit', event => {
  event.preventDefault();
  if (!$('approve').disabled) updateReview({row: selected, sku: input('sku'), quantity: input('quantity'), action: 'approve'}, {message: 'Row approved.'});
});
$('exclude').addEventListener('click', () => {
  if (!$('exclude').disabled) {
    const reason = [input('exclusion-type'), input('exclusion-reason')].filter(Boolean).join(' · ');
    updateReview({row: selected, action: 'exclude', reason}, {message: 'Row excluded.'});
  }
});
$('reopen').addEventListener('click', () => {
  if (!$('reopen').disabled) updateReview({row: selected, action: 'reopen'}, {message: 'Row reopened.'});
});
$('total-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!event.submitter.disabled) updateReview({row: null, quantity: input('total'), action: 'confirm-total'}, {message: 'Printed total confirmed.'});
});
$('undo').addEventListener('click', () => {
  const saved = undo;
  if (!saved || Date.now() >= saved.until || current()?.sheet !== saved.sheet || current().report.revision !== saved.revision) return;
  undo = null;
  const fields = saved.before == null ? {action: 'reopen'} : typeof saved.before === 'string'
    ? {action: 'exclude', reason: saved.before} : {action: 'approve', sku: saved.before.sku, quantity: String(saved.before.quantity)};
  updateReview({row: saved.row, ...fields}, {recordUndo: false, message: 'Previous row state restored.'});
});
for (const id of ['sku', 'quantity', 'exclusion-reason']) $(id).addEventListener('input', syncControls);
$('exclusion-type').addEventListener('change', syncControls);
$('filter').addEventListener('change', renderRows);
$('next-flagged').addEventListener('click', nextFlagged);
$('close-editor').addEventListener('click', closeEditor);
$('inspect-approved').addEventListener('click', () => {
  const approved = approvedDuplicate(input('sku'));
  if (approved) { $('filter').value = 'all'; selectRow(approved.id); }
});
$('combine-help').addEventListener('click', () => { $('combine-instructions').hidden = !$('combine-instructions').hidden; });

let alignedImage, alignedSheet;
const picture = $('sheet');
function setImage() {
  const result = current();
  if (!result) { imageGeneration++; alignedImage = null; alignedSheet = null; return; }
  const id = result.sheet;
  const source = base(id) + (isOriginal ? '/original' : '/image');
  $('aligned').setAttribute('aria-pressed', String(!isOriginal));
  $('original').setAttribute('aria-pressed', String(isOriginal));
  $('original-note').hidden = !isOriginal;
  if (alignedSheet !== id) {
    const generation = ++imageGeneration;
    alignedSheet = id;
    alignedImage = null;
    const image = new Image();
    image.onload = () => { if (generation === imageGeneration) { alignedImage = image; drawSources(); } };
    image.src = base(id) + '/image';
    $('source-content').classList.remove('sheet-enter');
    requestAnimationFrame(() => $('source-content').classList.add('sheet-enter'));
  }
  if (picture.getAttribute('src') !== source) {
    picture.alt = isOriginal ? 'Original stocktake scan' : 'Aligned stocktake sheet';
    picture.src = source;
    $('pan').scrollTo(0, 0);
  }
}
const svg = (name, attrs) => {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
};
function drawSources() {
  const row = activeRow(), overlay = $('overlay');
  overlay.replaceChildren();
  $('crops').replaceChildren();
  $('mobile-crops').replaceChildren();
  $('source-cells').hidden = !row || !alignedImage;
  if (!row || !alignedImage) return;
  const width = alignedImage.naturalWidth, height = alignedImage.naturalHeight;
  if (!isOriginal && picture.complete && picture.currentSrc.endsWith('/image')) {
    overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const holes = row.boxes.map(([l,t,r,b]) => `M${l},${t}H${r}V${b}H${l}Z`).join(' ');
    overlay.append(svg('path', {d: `M0,0H${width}V${height}H0Z ${holes}`, 'fill-rule': 'evenodd', class: 'cell-shade'}));
  }
  row.boxes.forEach(([left, top, right, bottom], index) => {
    const field = index ? row.count : row.sku;
    const label = index ? 'Quantity source crop' : 'SKU source crop';
    if (overlay.children.length && !isOriginal) {
      overlay.append(svg('rect', {x: left, y: top, width: right-left, height: bottom-top, class: 'cell-outline', pathLength: 100}));
      const mark = svg('text', {x: left+4, y: Math.max(14,top-4), 'font-size': 14, class: 'cell-label'});
      mark.textContent = `Row ${row.id} · ${field.raw || fieldText(field)}`;
      overlay.append(mark);
    }
    for (const destination of [$('crops'), $('mobile-crops')]) {
      const figure = node('figure');
      const canvas = document.createElement('canvas');
      canvas.width = right-left;
      canvas.height = bottom-top;
      canvas.getContext('2d').drawImage(alignedImage, left, top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', label);
      figure.append(canvas, node('figcaption', label + (field.state === 'blank' ? ' · No ink detected' : '')));
      destination.append(figure);
    }
  });
}
const pan = $('pan');
new ResizeObserver(() => {
  if (mobile.matches && document.body.dataset.step === 'export') return;
  document.documentElement.style.setProperty('--dock-space', Math.ceil($('dock').getBoundingClientRect().height) + 'px');
}).observe($('dock'));
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
function fitScale() {
  return picture.naturalWidth ? Math.min(1, (pan.clientWidth - 14) / picture.naturalWidth) : 1;
}
function renderZoom() {
  if (!picture.naturalWidth || !pan.clientWidth) return;
  $('sheet-frame').style.width = Math.max(32, picture.naturalWidth * (zoom ?? fitScale())) + 'px';
}
function zoomBy(factor) {
  zoom = clamp((zoom ?? fitScale()) * factor, .1, 4);
  renderZoom();
}
picture.addEventListener('load', () => { renderZoom(); drawSources(); });
new ResizeObserver(renderZoom).observe(pan);
$('aligned').addEventListener('click', () => { isOriginal = false; setImage(); drawSources(); });
$('original').addEventListener('click', () => { isOriginal = true; setImage(); drawSources(); });
$('fit').addEventListener('click', () => { zoom = null; renderZoom(); pan.scrollTo(0, 0); });
$('actual').addEventListener('click', () => { zoom = 1; renderZoom(); });
$('zoom-in').addEventListener('click', () => zoomBy(1.22));
$('zoom-out').addEventListener('click', () => zoomBy(1 / 1.22));
$('crop-help').addEventListener('click', () => {
  $('crop-tip').hidden = !$('crop-tip').hidden;
  $('crop-help').setAttribute('aria-expanded', String(!$('crop-tip').hidden));
});
pan.addEventListener('wheel', event => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  zoomBy(Math.exp(-event.deltaY / 220));
}, {passive: false});
const pointers = new Map();
const distance = values => Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y);
pan.addEventListener('pointerdown', event => {
  if (event.button !== 0 || event.target !== picture) return;
  pan.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
  pan.classList.add('panning');
});
pan.addEventListener('pointermove', event => {
  const previous = pointers.get(event.pointerId);
  if (!previous) return;
  const before = [...pointers.values()];
  pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
  if (pointers.size === 2) {
    const start = distance(before);
    if (start > 4) zoomBy(distance([...pointers.values()]) / start);
  } else if (pointers.size === 1) {
    pan.scrollLeft -= event.clientX - previous.x;
    pan.scrollTop -= event.clientY - previous.y;
  }
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) pan.addEventListener(event, e => {
  pointers.delete(e.pointerId);
  if (!pointers.size) pan.classList.remove('panning');
});

function confirmExport(message, label) {
  const dialog = $('confirmation');
  if (dialog.open) return Promise.resolve(false);
  $('confirm-copy').textContent = message;
  $('confirm-label').textContent = label;
  $('confirm-check').checked = false;
  $('confirm-export').disabled = true;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => {
    resolve(dialog.returnValue === 'confirm' && $('confirm-check').checked);
  }, {once: true}));
}
$('confirm-check').addEventListener('change', () => { $('confirm-export').disabled = !$('confirm-check').checked; });
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const status = $('export-status');
  status.textContent = 'Exported ' + filename + '.';
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    status.animate([{opacity: .35}, {opacity: 1}, {opacity: 1}, {opacity: .9}], {duration: 1450});
  }
}
for (const format of ['json', 'csv']) {
  $('download-' + format).addEventListener('click', async event => {
    event.preventDefault();
    const result = current();
    if (!result || exportBlocked() || pending.has(result.sheet) || (format === 'csv' && !result.csv_available)) return;
    const revision = revisionOf(result);
    let url = sheetExportUrl(result, format);
    const stillCurrent = () => current()?.sheet === result.sheet &&
      revisionOf(current()) === revision && !exportBlocked() && !pending.has(result.sheet);
    if (result.export_status === 'mismatch') {
      const allowed = await confirmExport(
        `Approved sum differs from the printed total by ${result.reconciliation.difference} units. Export this revision anyway?`,
        'I reviewed this mismatch and confirm exporting this revision.');
      if (!allowed || !stillCurrent()) return;
      url += '&confirm_revision=' + revision;
    }
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error((await response.json()).error);
      // A navigation during a request should never download a file for the previous sheet.
      if (!stillCurrent()) return;
      const filename = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || `stocktake-${result.export_status}.${format}`;
      const blob = await response.blob();
      if (!stillCurrent()) return;
      download(blob, filename);
      $('export-menu').open = false;
      const entry = session.sheets.find(item => item.id === result.sheet);
      entry.exportedRevision = revision;
      $('sheet-state').textContent = 'Exported';
      await persist({exportedSheet: entry.id, exportedRevision: revision});
    } catch (error) { $('export-status').textContent = error.message; }
  });
}
const csvCell = (value, text = false) => {
  const raw = String(value ?? '');
  const safe = text && /^[\s]*[=+\-@\t\r]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
};
function sessionCSV(stats, time) {
  const header = ['session_id', 'sheet_id', 'filename', 'row_id', 'sku', 'approved_quantity',
    'sheet_state', 'sheet_revision', 'printed_total', 'total_source', 'excluded_rows_and_reasons', 'repeated_across_sheets', 'repeated_sku_confirmed_distinct',
    'primary_model', 'comparison_model', 'session_state', 'export_timestamp'];
  const lines = [header.join(',')];
  for (const result of stats.results) {
    const entry = session.sheets.find(item => item.id === result.sheet);
    const excluded = result.report.rows.filter(row => row.exclusion_reason).map(row => ({row: row.id, reason: row.exclusion_reason}));
    const identifiers = models(result.report).map(item => item.family + ':' + item.sha256);
    for (const row of result.report.rows.filter(row => row.verified)) {
      const {sku, quantity} = row.verified;
      const fields = [session.id, result.sheet, entry.name, row.id, sku, quantity,
        result.export_status, result.report.revision ?? 0, result.reconciliation.stated_total, result.reconciliation.total_source,
        JSON.stringify(excluded), stats.duplicates.candidates.includes(sku), stats.duplicates.candidates.includes(sku) && !stats.duplicates.unreviewed.includes(sku), identifiers[0], identifiers[1], sessionState(stats), time];
      lines.push(fields.map((value, index) => csvCell(value, index === 2)).join(','));
    }
  }
  return new Blob([lines.join('\r\n') + '\r\n'], {type: 'text/csv;charset=utf-8'});
}
function reportContent(stats, time) {
  const article = node('article');
  article.append(node('h1', 'Stocktake verification record'), node('p', `${session.name} · ${session.id}`),
    node('p', `Prepared ${time} · Session ${sessionState(stats)}`),
    node('p', `${session.sheets.length} sheets · ${stats.approved} approved rows · ${stats.units} approved units on reconciled sheets · ${stats.unresolved.length} unresolved · ${stats.mismatch.length} mismatch · ${stats.missing} unavailable`));
  if (stats.duplicates.candidates.length) {
    article.append(node('h2', 'Repeated SKU across sheets'));
    for (const sku of stats.duplicates.candidates) article.append(node('p', sku + ' · ' +
      (stats.duplicates.unreviewed.includes(sku) ? 'Needs review' : 'Reviewer confirmed distinct counts') + ' · Source rows remain separate'));
  }
  for (const [index, entry] of session.sheets.entries()) {
    const result = stats.results.find(item => item.sheet === entry.id);
    const section = node('section');
    section.append(node('h2', `Sheet ${index + 1} · ${entry.name}`), node('p', entry.id));
    if (!result) section.append(node('p', 'Unavailable · Sheet must be reopened for reconciliation.'));
    else {
      const rec = result.reconciliation;
      const unknown = result.report.rows.filter(row => !resolved(row));
      const excluded = result.report.rows.filter(row => row.exclusion_reason);
      section.append(node('p', `${stateLabel(result)} · Approved sum ${rec.approved_sum} · Printed total ${rec.stated_total ?? 'unknown'} · Total source ${rec.total_source ?? 'unknown'} · Difference ${rec.difference ?? 'pending'}`),
        node('p', 'Models · ' + (models(result.report).map(item => `${item.family} · ${item.sha256}`).join(' / ') || 'Unrecorded')),
        node('p', 'Unresolved rows · ' + (unknown.map(row => row.id).join(', ') || 'None')),
        node('h3', 'Approved counts'));
      const approved = result.report.rows.filter(row => row.verified);
      const approvedList = node('ul');
      approvedList.append(...approved.map(row => node('li', `Row ${row.id} · SKU ${row.verified.sku} · Quantity ${row.verified.quantity}`)));
      if (approved.length) section.append(approvedList);
      else section.append(node('p', 'No approved counts.'));
      if (excluded.length) {
        const list = node('ul');
        list.append(...excluded.map(row => node('li', `Row ${row.id} · ${row.exclusion_reason}`)));
        section.append(node('h3', 'Exclusions'), list);
      } else section.append(node('p', 'Exclusions · None'));
    }
    article.append(section);
  }
  article.append(node('p', 'Reviewer confirmation __________________________________    Date __________________'));
  return article;
}
async function exportSession(kind) {
  if (sessionExportBusy()) return;
  refreshRegister();
  const id = session.id;
  const entries = [...session.sheets];
  restoring = true;
  syncControls();
  renderSession();
  try {
    const snapshot = () => post('/api/session-snapshot', {sheets: entries.map(entry => entry.id)});
    const results = await snapshot();
    if (id !== session.id) return;
    refreshRegister();
    if (importing || !membershipMatches(entries) || entries.some(entry => pending.has(entry.id))) {
      $('export-status').textContent = 'The session changed while checking it. Try the export again.';
      return;
    }
    results.forEach((result, index) => {
      const cached = reports.get(entries[index].id);
      if (result) {
        if (!cached || revisionOf(cached) <= revisionOf(result)) reports.set(entries[index].id, result);
        loadErrors.delete(entries[index].id);
      }
      else {
        reports.delete(entries[index].id);
        overviewReports.delete(entries[index].id);
        loadErrors.set(entries[index].id, 'Sheet not found.');
      }
    });
    if (results.some(item => item && latestRevision(item.sheet) > revisionOf(item))) {
      $('export-status').textContent = 'The session changed while checking it. Review the updated sheets and export again.';
      return;
    }
    render();
    const stats = sessionStats(), time = new Date().toISOString();
    const state = sessionState(stats);
    if (kind === 'csv') {
      if (!stats.approved) { $('export-status').textContent = 'Approve at least one count to export session CSV.'; return; }
      if (!stats.ready) {
        const accepted = await confirmExport(
          `Session incomplete. ${stats.mismatch.length} mismatches, ${stats.unresolved.length} sheets with unresolved rows and ${stats.duplicates.unreviewed.length} repeated SKUs needing review. Export approved records separately?`,
          'I reviewed the exceptions and confirm exporting an incomplete session.');
        if (!accepted) return;
        const expected = new Map(stats.results.map(item => [item.sheet, revisionOf(item)]));
        const checked = await snapshot();
        if (id !== session.id) return;
        const changed = checked.some((result, index) => {
          const revision = expected.get(entries[index].id);
          return result ? revision !== revisionOf(result) : revision !== undefined;
        });
        if (changed) {
          for (const item of checked) {
            if (!item) continue;
            if (!overviewReport(item.sheet) || revisionOf(item) > revisionOf(overviewReport(item.sheet))) {
              overviewReports.set(item.sheet, item);
            }
          }
          $('export-status').textContent = 'The session changed while confirming. Review the updated sheets and export again.';
          return;
        }
      }
      refreshRegister();
      if (id !== session.id) return;
      if (importing || !membershipMatches(entries) || entries.some(entry => pending.has(entry.id)) ||
          stats.results.some(item => latestRevision(item.sheet) !== revisionOf(item))) {
        $('export-status').textContent = 'The session changed while checking it. Review the updated sheets and export again.';
        return;
      }
      download(sessionCSV(stats, time), `stocktake-session-${state}.csv`);
    } else {
      const report = reportContent(stats, time);
      if (kind === 'print') { $('print-record').replaceChildren(report); window.print(); }
      else {
        const doc = document.implementation.createHTMLDocument('Stocktake verification record');
        const style = node('style', 'body{font:16px/1.5 system-ui;max-width:52rem;margin:3rem auto;padding:0 1rem;color:#1f241c}section{border-top:1px solid #aaa;margin:2rem 0;overflow-wrap:anywhere}@media print{body{margin:0}h2,h3{break-after:avoid}}');
        doc.head.append(style);
        doc.body.append(doc.adoptNode(report));
        download(new Blob(['<!doctype html>' + doc.documentElement.outerHTML], {type: 'text/html;charset=utf-8'}), `stocktake-session-${state}.html`);
      }
    }
  } catch (error) {
    $('export-status').textContent = error.message;
  } finally {
    restoring = false;
    syncControls();
    renderSession();
  }
}
$('session-csv').addEventListener('click', () => exportSession('csv'));
$('session-report').addEventListener('click', () => exportSession('report'));
$('print-report').addEventListener('click', () => exportSession('print'));
$('review-unresolved').addEventListener('click', async () => {
  const result = sessionStats().unresolved[0];
  if (!result) return;
  $('export-menu').open = false;
  await openSheet(result.sheet);
  $('filter').value = 'attention';
  selectRow(result.report.rows.find(row => !resolved(row)).id);
});
document.querySelectorAll('.steps button').forEach(button => button.addEventListener('click', () => {
  applyStep(button.dataset.step);
  document.body.classList.remove('editor-open');
  if (button.dataset.step === 'export') $('export-menu').open = true;
}));
$('rail-toggle').addEventListener('click', () => togglePanel('rail', !document.body.classList.contains('rail-open')));
$('inspector-toggle').addEventListener('click', () => togglePanel('inspector', !document.body.classList.contains('inspector-open')));
$('help-button').addEventListener('click', () => $('help').showModal());
$('empty-import').addEventListener('click', () => { togglePanel('rail', true); applyStep('session'); $('file').click(); });
$('recover-import').addEventListener('click', () => { togglePanel('rail', true); applyStep('session'); $('process').focus(); });
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('#export-menu, dialog') && document.body.dataset.step !== 'export') {
    $('export-menu').open = false;
  }
});
document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || document.querySelector('dialog[open]')) return;
  if (event.key === 'Escape') {
    if (document.body.classList.contains('editor-open')) closeEditor();
    else { togglePanel('rail', false); togglePanel('inspector', false); $('export-menu').open = false; }
    return;
  }
  if (event.target.closest('input,textarea,select,button,a,summary,[contenteditable]')) return;
  const keys = {n: 'next-flagged', a: 'approve', e: 'exclude', r: 'reopen', o: isOriginal ? 'aligned' : 'original',
    '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out'};
  const id = keys[event.key.toLowerCase()];
  if (id && current()) {
    event.preventDefault();
    if (id === 'approve') { if (!$('approve').disabled) $('review').requestSubmit($('approve')); }
    else $(id).click();
  }
});
render();
restore();
persist();
