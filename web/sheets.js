import { $, esc, number } from './view.js';
import { localArchive } from './archive.js';
import { catalog, recordText } from './catalog.js';

// The first unquoted separator in the header distinguishes CSV, semicolon CSV and TSV.
export function parseSheet(text) {
  text = text.replace(/^\uFEFF/, '');
  let quoted = false, separator;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (quoted) continue;
    if (char === '\n' || char === '\r') break;
    if (',;\t'.includes(char)) { separator = char; break; }
  }
  if (!separator) throw new Error('Use UTF-8 CSV or TSV with at least two columns and a header row.');
  const rows = [];
  let i = 0, row = [], headers;
  while (i < text.length) {
    const line = rows.length + (headers ? 2 : 1);
    if (row.length === 0 && (text[i] === '\n' || text[i] === '\r')) { i++; continue; }
    let value = '';
    if (text[i] === '"') {
      i++;
      while (true) {
        const end = text.indexOf('"', i);
        if (end < 0) throw new Error(`Row ${line} has an unclosed quote.`);
        value += text.slice(i, end);
        i = end + 1;
        if (text[i] !== '"') break;
        value += '"';
        i++;
      }
      if (i < text.length && ![separator,'\n','\r'].includes(text[i])) throw new Error(`Unexpected text after a quote in row ${line}.`);
    } else {
      const start = i;
      while (i < text.length && text[i] !== separator && text[i] !== '\r' && text[i] !== '\n') {
        if (text[i] === '"') throw new Error(`Unexpected quote in row ${line}. Export the spreadsheet as CSV again.`);
        i++;
      }
      value = text.slice(start, i);
    }
    row.push(value);
    const sep = text[i++];
    if (sep === separator) {
      if (i < text.length) continue;
      row.push('');
    }
    if (sep === '\r' && text[i] === '\n') i++;
    if (!headers) {
      headers = row.map(h => h.trim());
      if (headers.some(h => !h) || new Set(headers).size !== headers.length) throw new Error('Give each column a distinct, nonblank header.');
    } else {
      if (row.length !== headers.length) throw new Error(`Row ${line} has ${row.length} fields. Expected ${headers.length}.`);
      rows.push(row);
    }
    row = [];
  }
  if (!rows.length) throw new Error('Add at least one data row below the headers.');
  return {headers, rows};
}

export function columns(sheet, id, text) {
  if (id === text) throw new Error('Choose different columns for ID and text.');
  const ids = [], values = [], seen = new Set();
  for (const [i, row] of sheet.rows.entries()) {
    const key = row[id];
    if (!key.trim()) throw new Error(`Missing ID in row ${i+2}.`);
    if (seen.has(key)) throw new Error(`Duplicate ID in row ${i+2}. Choose a unique ID column.`);
    if (!row[text].trim()) throw new Error(`Missing text in row ${i+2}.`);
    seen.add(key);
    ids.push(key);
    values.push(row[text]);
  }
  return {ids, values};
}

function mapping(sheet, key) {
  const headings = sheet.headers.map(h => h.toLowerCase().replace(/[ _-]/g, ''));
  const find = choices => choices.map(h => headings.indexOf(h)).find(i => i >= 0);
  const id = find(['accession','accessionnumber','recordid','objectid','noteid','labelid','id']) ?? 0;
  const text = find(key === 'records' ? ['description','text','record'] : ['note','text','label','fragment']) ?? (id === 0 ? 1 : 0);
  const select = (name, label, index) => `<label>${label}<select id="${key}-${name}">${sheet.headers.map((h,i) =>
    `<option value="${i}" ${i === index ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></label>`;
  return `<div class="mapping">${select('id','ID column',id)}${select('text','Text column',text)}</div>
    <p class="row-preview"></p><p class="sheet-error" role="alert"></p>`;
}

export function importSheets(run, accept) {
  const dialog = $('#import-dialog');
  const error = $('#import-error');
  const submit = $('#start-review');
  const example = $('#example-data');
  const demoStatus = $('#example-status');
  const demoLabel = example.querySelector('span');
  const chooseDemo = demoLabel.textContent;
  const fields = ['records','labels'];
  const sheets = {}, mapped = {};
  const events = new AbortController();
  const {signal} = events;
  const controls = key => $(`#${key}-mapping`);
  function ready() {
    const valid = mapped.records && mapped.labels;
    const tooMany = valid && mapped.labels.ids.length > mapped.records.ids.length;
    error.textContent = tooMany ? 'There are more notes than records. Use one record per note.' : '';
    submit.disabled = !valid || tooMany;
  }
  function preview(key) {
    const area = controls(key);
    const warning = area.querySelector('.sheet-error');
    const sample = area.querySelector('.row-preview');
    mapped[key] = null;
    warning.textContent = sample.textContent = '';
    try {
      const selection = columns(sheets[key], +$(`#${key}-id`).value, +$(`#${key}-text`).value);
      mapped[key] = selection;
      sample.textContent = `${number(selection.ids.length)} rows · ${selection.ids[0]}: ${selection.values[0]}`;
    } catch (err) { warning.textContent = err.message; }
    ready();
  }
  function set(key, sheet) {
    sheets[key] = sheet;
    controls(key).innerHTML = mapping(sheet,key);
    preview(key);
  }
  function busy(value) {
    for (const element of dialog.querySelectorAll('input,select,#example-data')) element.disabled = value;
    submit.disabled = value || submit.disabled;
  }
  function clean() {
    demoLabel.textContent = chooseDemo;
    demoStatus.textContent = '';
    for (const key of fields) {
      delete mapped[key];
      delete sheets[key];
      const file = $(`#${key}-file`);
      file.hidden = false;
      file.value = '';
      controls(key).replaceChildren();
    }
    error.textContent = '';
    busy(false);
    submit.disabled = true;
  }
  clean();
  dialog.addEventListener('close', () => { events.abort(); clean(); }, {once:true});
  $('#close-import').addEventListener('click', () => dialog.close(), {signal});
  for (const key of fields) {
    controls(key).addEventListener('change', () => preview(key), {signal});
    $(`#${key}-file`).addEventListener('change', async event => {
      const file = event.target.files[0];
      if (!file) return;
      mapped[key] = null;
      busy(true);
      controls(key).textContent = 'Reading in this tab…';
      try {
        if (file.size > 64 * 1024 * 1024) throw new Error('Select a file under 64 MiB. Remove unused columns first.');
        const bytes = await file.arrayBuffer();
        if (signal.aborted) return;
        const text = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
        set(key, parseSheet(text));
      } catch (err) {
        if (!signal.aborted) controls(key).textContent = err instanceof TypeError ? 'Save as UTF-8 CSV or TSV and try again.' : err.message;
      } finally { if (!signal.aborted) { busy(false); ready(); } }
    }, {signal});
  }
  example.addEventListener('click', async () => {
    if ($('#records-file').hidden) {
      clean();
      $('#records-file').focus();
      return;
    }
    busy(true);
    demoStatus.textContent = 'Opening the museum catalog…';
    try {
      const rows = await catalog();
      if (signal.aborted) return;
      clean();
      demoLabel.textContent = 'Use my own files';
      demoStatus.textContent = 'Example loaded: Cleveland Museum of Art. Recorded Savant suggestions are available after import.';
      for (const key of fields) $(`#${key}-file`).hidden = true;
      set('records',{ headers:['accession','description'], rows:rows.map(r => [r.accession,recordText(r,r.description)]) });
      set('labels',{ headers:['note_id','note'], rows:run.rooms[0].cases.map(c => [c.id,c.fragment]) });
    } catch {
      if (!signal.aborted) {
        demoStatus.textContent = '';
        error.textContent = 'The example could not load. Select your own files or reopen the offline edition.';
      }
    }
    finally { if (!signal.aborted) busy(false); }
  }, {signal});
  submit.addEventListener('click', async () => {
    busy(true);
    error.textContent = 'Checking the archive…';
    try {
      const archive = {records:mapped.records.values, labels:mapped.labels.values,
        identifiers:{records:mapped.records.ids, labels:mapped.labels.ids}};
      const batch = await localArchive(archive, run);
      if (signal.aborted) return;
      const name = $('#records-file').files[0]?.name ?? 'Cleveland Museum of Art';
      error.textContent = '';
      if (accept({...batch, name})) dialog.close();
    } catch (err) { if (!signal.aborted) error.textContent = err.message; }
    finally { if (!signal.aborted) { busy(false); submit.disabled = false; } }
  }, {signal});
  dialog.showModal();
}
