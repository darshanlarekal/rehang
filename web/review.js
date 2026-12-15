import { $, digits, download, esc, frame, icon, link, number, showDialog, sourceURL } from './view.js';
import { catalog, recordText } from './catalog.js';
import { bindIdentifiers, indexWords, linksCSV, localArchive, withRecording } from './archive.js';
import { compareDecisions, gradeTrial, validateDecisions } from './decisions.js';
import { importSheets } from './sheets.js';

const desk = $('#review');
const sampleKey = 'rehang:review:';
const exportFormat = 'rehang.decisions.v1';
let batch, sample, catalogLoad, museum, opinion;
let index = 0, filter = 'all', candidate, mode;
const current = () => batch.cases[index];
const isConflict = c => c.control && c.savant.record !== c.control.record;
const recordExists = id => Number.isInteger(id) && id > 0 && id <= batch.records.length;
const progress = () => Object.keys(batch.decisions).length;
const recordName = id => batch.identifiers ? `${batch.identifiers.records[id-1]} (#${id})` : `#${id}`;
const noteName = (c, i) => batch.identifiers ? batch.identifiers.labels[i] : c.id;
const statusOf = id => {
  const choice = batch.decisions[id];
  return choice ? (choice.record ? `Linked to ${esc(recordName(choice.record))}` : 'Set aside') : 'Pending';
};

async function validatePacket(file) {
  const text = s => typeof s === 'string' && s.trim();
  const validMatch = m => Number.isSafeInteger(m?.record) && typeof m.quote === 'string'
    && typeof m.why === 'string' && typeof m.offered === 'boolean';
  const validCase = (c, i) => c?.id === `L${digits(i + 1)}` && text(c.fragment) && validMatch(c.savant)
    && (c.control === undefined || validMatch(c.control));
  if (file?.format !== 'rehang.review.v1' || !/^[a-f0-9]{64}$/.test(file.request_sha256)
      || !Array.isArray(file.records) || !file.records.every(text) || !Array.isArray(file.cases) || !file.cases.length
      || file.cases.length > file.records.length || !file.cases.every(validCase) || !file.notes
      || typeof file.notes !== 'object' || Array.isArray(file.notes) || !Object.values(file.notes).every(text)) {
    throw new Error('Choose an archive, a .review.json packet or exported decisions. For spreadsheets, choose Import CSV.');
  }
  // Only the bundled museum sample is allowed to supply answers, image paths or external links.
  const ids = await bindIdentifiers(file.identifiers, file.records.length, file.cases.length);
  return { ...ids, request_sha256: file.request_sha256, records: file.records, notes: file.notes,
    cases: file.cases.map(({ id, fragment, savant, control }) => ({ id, fragment, savant, control })), decisions: {}, drafts: {} };
}

async function openCatalog(run) {
  const rows = await catalog();
  const records = rows.map(r => recordText(r, r.description));
  const cases = run.rooms[0].cases;
  if (rows.length !== run.full.records || cases.some(c => rows[c.record - 1]?.accession !== c.source.accession)) {
    throw new Error('Catalog revision does not match');
  }
  const result = { cases, records, accessions: rows.map(r => r.accession), notes: {}, decisions: {}, drafts: {},
    request_sha256: run.full.request_sha256, name: 'Cleveland Museum of Art' };
  try {
    const saved = localStorage.getItem(sampleKey + result.request_sha256);
    if (saved) result.decisions = validateDecisions(JSON.parse(saved), result);
  } catch { /* Saved demo choices are optional. Imported archives are kept in memory only. */ }
  return result;
}

export async function openDesk(run, note) {
  museum = run;
  if (note === 'import') {
    history.replaceState(null, '', '#review');
    importSheets(run, replaceReview);
  }
  const requested = run.rooms[0].cases.findIndex(c => c.id === note);
  if (batch) {
    if (requested >= 0 && batch === sample) showNote(requested);
    if (requested >= 0 && batch !== sample) $('#file-message').textContent = 'This note is in the museum sample. Export any private decisions before returning to the sample.';
    return;
  }
  $('#review-body').innerHTML = '<p role="status">Opening the museum catalog for local search…</p>';
  try {
    catalogLoad ??= openCatalog(run);
    sample = await catalogLoad;
    if (!batch) switchBatch(sample, requested);
  } catch {
    catalogLoad = null;
    if (!batch) $('#review-body').innerHTML = '<p role="alert">The museum catalog could not open. Serve web/catalog.json.gz alongside the exhibit in a current browser, then <a href="">reload</a>. You can still open a private packet.</p>';
  }
}

function replaceReview(next) {
  if (!mayReplace()) return false;
  if (location.hash.startsWith('#review/')) history.replaceState(null, '', '#review');
  switchBatch(next);
  return true;
}

function switchBatch(next, requested = -1, comparison = null) {
  batch = next;
  opinion = comparison;
  $('#file-message').textContent = '';
  filter = 'all';
  $('#return-sample').hidden = next === sample;
  $('#local-tools').hidden = !next.local;
  $('#local-tools details').open = false;
  $('#use-museum').hidden = !next.local || next.request_sha256 !== museum.full.request_sha256 || !!next.cases[0].savant;
  const origin = next.local ? (next.cases[0].savant ? 'Savant recording attached' : 'Local review · nothing uploaded') : 'Private packet · stays in this tab';
  $('#review-origin').innerHTML = `${esc(next.name)} · ${number(next.records.length)} records · ${next === sample
    ? '<a href="#sample">View the experiment</a>' : origin}`;
  const conflict = next.cases.findIndex(c => isConflict(c) && !next.decisions[c.id]);
  showNote(requested >= 0 ? requested : Math.max(0, conflict));
}

const outcomeNames = {
  same:'Same link', different:'Decisions differ', aside:'Both set aside',
  neither:'Neither reviewed', yours:'Only you reviewed', theirs:'Only they reviewed'
};

// Keep the other file out of the batch: it never enters storage, exports or the comment editor.
function compareWith(name, decisions) {
  opinion = { name, decisions, ...compareDecisions(batch, decisions) };
}

function opinionTools() {
  if (!opinion) return `<button class="quiet" id="second-opinion" aria-labelledby="opinion-label" aria-describedby="opinion-hint" ${$('#choose-file').disabled ? 'disabled' : ''}>
    <span id="opinion-label">Second opinion</span><span class="caption" id="opinion-hint">Compare a .decisions.json file</span>
  </button><input type="file" id="opinion-file" accept=".json,application/json" hidden>`;
  const {counts} = opinion;
  return `<section class="opinion-summary" tabindex="-1" aria-labelledby="opinion-title" aria-describedby="opinion-source opinion-tally">
    <div><strong id="opinion-title">Second opinion</strong><button class="quiet" id="dismiss-opinion">Dismiss</button></div>
    <p class="caption" id="opinion-source"><bdi>${esc(opinion.name)}</bdi><br>Read only. Exports use your decisions.</p>
    <dl id="opinion-tally">
      <div><dt>Same link</dt><dd>${counts.same}</dd></div>
      <div><dt>Differences</dt><dd>${counts.different}</dd></div>
      <div><dt>Both set aside</dt><dd>${counts.aside}</dd></div>
      <div><dt>Unreviewed</dt><dd>${counts.neither}</dd></div>
      <div><dt>Only you</dt><dd>${counts.yours}</dd></div>
      <div><dt>Only them</dt><dd>${counts.theirs}</dd></div>
    </dl>
  </section>`;
}

function queueStatus(c, i) {
  if (opinion) {
    const result = opinion.outcomes[i];
    const color = result === 'different' ? 'miss' : result === 'same' ? 'hit' : '';
    return `<span class="${color}">${outcomeNames[result]}</span>`;
  }
  if (batch.decisions[c.id]) return `<span class="hit">${statusOf(c.id)}</span>`;
  return `<span>${isConflict(c) ? 'Runs disagree' : 'Pending'}</span>`;
}

function queue() {
  const rows = batch.cases.map((c, i) => ({ c, i })).filter(({ c, i }) => i === index || filter === 'all'
    || (filter === 'pending' && !batch.decisions[c.id]) || (filter === 'conflict' && isConflict(c))
    || (filter === 'decided' && batch.decisions[c.id]) || (filter === 'differences' && opinion.outcomes[i] === 'different'));
  const filters = { all: 'All notes', pending: 'Pending', decided: 'Reviewed' };
  if (opinion) filters.differences = `Differences (${opinion.counts.different})`;
  if (batch.cases.some(c => c.control)) filters.conflict = 'Runs disagree';
  const caption = filter === 'differences' && !opinion.counts.different
    ? 'No differences among notes you both reviewed. Choose All notes to see the full queue.'
    : 'The current note stays in view.';
  return `<aside class="inbox" aria-label="Review queue">
    <div class="inbox-head"><label for="queue-filter">${progress()} of ${batch.cases.length} reviewed</label>
      <select id="queue-filter">${Object.entries(filters).map(([v, label]) => `<option value="${v}" ${filter === v ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
    <select id="jump-note" aria-label="Select note">${rows.map(({ c, i }) => `<option value="${i}" ${i === index ? 'selected' : ''}>${esc(noteName(c,i))} · ${opinion ? outcomeNames[opinion.outcomes[i]] + ' · ' : ''}${esc(c.fragment.slice(0, 50))}</option>`).join('')}</select>
    ${opinionTools()}
    <div class="queue-list">${rows.map(({c, i}) => `<button data-note="${i}" ${i === index ? 'aria-current="true"' : ''}>
      <span>${esc(noteName(c,i))} ${queueStatus(c,i)}</span>
      <span>${esc(c.fragment)}</span></button>`).join('')}</div>
    ${filter === 'all' ? '' : `<p class="caption">${caption}</p>`}</aside>`;
}

function centerNote() {
  const list = $('.queue-list'), active = $('.queue-list [aria-current]');
  list.scrollTop = Math.max(0, active.offsetTop - (list.clientHeight - active.offsetHeight) / 2);
}

// Loading or dismissing a comparison must not reset a search, inspection or unsaved comment.
function refreshLedger(focus) {
  $('.inbox').outerHTML = queue();
  centerNote();
  $(focus).focus({preventScroll:true});
}

function refreshOutcome() {
  $('#review-outcome').innerHTML = verdict(current(), batch.decisions[current().id]);
}

function showNote(i) {
  index = i;
  const c = current();
  const saved = batch.decisions[c.id];
  const n = batch.cases.length;
  const comment = batch.drafts[c.id] ?? saved?.comment ?? '';
  const clues = Object.entries(batch.notes).filter(([ids]) => ids.split(',').map(s => s.trim()).includes(c.id));
  $('#export-links').disabled = $('#export-decisions').disabled = !progress();
  $('#review-body').innerHTML = `${queue()}<section class="case-file" aria-label="Active note">
    <div class="slip"><div class="stub">Note<strong>${digits(i+1)}</strong><span>of ${digits(n)}</span></div>
      <blockquote>${esc(c.fragment)}</blockquote></div>
    ${batch.identifiers ? `<p class="caption">Note ID: ${esc(noteName(c,i))}</p>` : ''}
    ${clues.map(([ids, clue]) => `<p class="caption">${esc(ids)}: ${esc(clue)}</p>`).join('')}
    <div id="review-outcome">${verdict(c, saved)}</div>
    <div class="tools"><div class="options" role="group" aria-label="Proposed matches">
      ${c.savant ? `<button data-option="savant">${batch.local ? 'Savant' : 'Full catalog'}</button>` : ''}
      ${batch.local ? '<button data-option="words">Word matches</button>' : ''}
      ${c.control ? `<button data-option="control">${batch === sample ? 'Hybrid shortlist' : 'Keyword shortlist'}</button>` : ''}
      <button data-option="search">${icon('lookup-icon')} Search</button></div>
      ${c.control ? `<span class="caption">${isConflict(c) ? 'The two runs disagree' : 'Both runs chose the same record'}</span>` : ''}</div>
    <div id="lookup" hidden><div id="search-box"><label for="record-search">Search by words, ID or #record number</label>
      <input id="record-search" type="search" autocomplete="off" spellcheck="false"></div>
      <div id="hits"></div></div>
    <div id="proposal"></div>
    <details class="comment-box" ${comment ? 'open' : ''}><summary>Reviewer comment</summary>
      <textarea id="comment" aria-label="Reviewer comment" rows="2" maxlength="2000">${esc(comment)}</textarea>
      <p class="caption">Comments are saved when you link a record or set the note aside.</p></details>
    <div id="decision-actions"><button id="accept" class="primary"></button>
      <button class="quiet" id="defer">Set aside</button>
      ${saved ? `<button class="quiet" id="clear-link">${icon('undo')} Undo decision</button>` : ''}</div>
    <p class="caption">${batch === sample ? 'Review recorded suggestions before revealing the original. Only demo decisions are saved in this browser.' : 'Export decisions before closing this tab. Links CSV includes pending and set-aside notes. Import IDs as text in a spreadsheet.'}</p>
  </section>`;
  centerNote();
  if (saved?.record && ![c.savant?.record, c.control?.record].includes(saved.record)) selectProposal('manual', saved.record);
  else if (!c.savant) selectProposal('words');
  else selectProposal(c.control && saved?.record === c.control.record && saved.record !== c.savant.record ? 'control' : 'savant');
}

function reviewer(label, choice) {
  const id = choice?.record;
  const name = id && (batch.accessions ? `${batch.accessions[id-1]} (#${id})` : recordName(id));
  return `<div role="group" aria-label="${label}"><strong>${label}</strong> · ${!choice ? 'Pending' : id ? 'Linked' : 'Set aside'}
    ${id ? `<button class="quiet" data-id="${id}">Inspect <bdi>${esc(name)}</bdi> ${icon('arrow')}</button>` : ''}
    ${choice?.comment ? `<p dir="auto">${esc(choice.comment)}</p>` : ''}</div>`;
}

function nextAction(saved) {
  if (filter === 'differences') {
    const states = opinion.outcomes;
    let next = states.indexOf('different', index + 1);
    if (next < 0) next = states.indexOf('different');
    return next < 0 || next === index ? '' : `<button id="next-difference" class="quiet" data-note="${next}">Next difference ${icon('arrow')}</button>`;
  }
  if (!saved) return '';
  return progress() < batch.cases.length ? `<button id="next-pending" class="quiet">Next pending ${icon('arrow')}</button>` : '<span>All reviewed</span>';
}

function verdict(c, saved) {
  if (!saved && !opinion) return '';
  const reveal = batch === sample && saved;
  const hit = c.record === saved?.record;
  let status = opinion ? outcomeNames[opinion.outcomes[index]] : statusOf(c.id);
  if (reveal && saved.record) {
    if (opinion) status += hit ? ' · Your link matches the museum' : ' · Your link differs from the museum';
    else status += hit ? ' · Museum match' : ' · Different source';
  }
  const pair = opinion ? `<div class="review-pair">${reviewer('Your decision', saved)}${reviewer('Second opinion', opinion.decisions[c.id])}</div>` : '';
  return `${pair}<div class="verdict" role="status">
    ${reveal ? `<img src="${frame(c.source.accession)}" alt="${esc(c.source.title)}">` : ''}
    <div><strong>${status}</strong>
    ${reveal ? `<p>Original: ${link(sourceURL(c.source.accession), c.source.title)} · #${c.record}</p>
      <div class="proof-tools">${hit ? '' : `<button class="quiet" data-id="${c.record}">Inspect original ${icon('arrow')}</button>`}
      <a class="quiet" href="#trace/sample/${c.id}">Trace this record ${icon('arrow')}</a></div>` : ''}</div>
    ${nextAction(saved)}</div>`;
}

function selectProposal(next, id) {
  mode = next;
  const proposal = current()[mode];
  candidate = id ?? proposal?.record;
  for (const el of desk.querySelectorAll('[data-option]')) {
    el.setAttribute('aria-pressed', el.dataset.option === mode || (mode === 'manual' && el.dataset.option === 'search'));
  }
  $('#lookup').hidden = !['words','search'].includes(mode);
  $('#search-box').hidden = mode !== 'search';
  if (mode === 'words') {
    const c = current();
    batch.wordMatches ??= indexWords(batch.records, batch.cases);
    c.nearby ??= batch.wordMatches(c.fragment);
    $('#hits').innerHTML = c.nearby.length ? `<p class="caption">These records share words or numbers with the note. Common English words don’t count. Select a record to inspect it.</p>` + c.nearby.map(({id, words}) =>
      `<button data-id="${id}"><b>${esc(recordName(id))}</b> ${esc(batch.records[id-1].slice(0,135))}
        <span class="shared-words">Shared: ${esc(words.join(', '))}</span></button>`).join('') :
      '<p class="caption" role="status">No distinctive words in common. Search by ID or another word, or set this note aside.</p>';
  }
  if (mode === 'search') {
    $('#record-search').focus();
    searchRecords();
  }
  const submit = $('#accept');
  submit.disabled = !recordExists(candidate) || proposal?.offered === false
    || (batch === sample && proposal && !proposal.accession);
  submit.hidden = !$('#lookup').hidden;
  submit.textContent = submit.disabled ? 'No valid record' : `Link to ${recordName(candidate)}`;
  if (submit.disabled) {
    $('#proposal').innerHTML = submit.hidden ? '' : '<p class="miss">The proposed ID was not in this request. Use Search to check the full catalog manually.</p>';
    return;
  }
  const conflict = Object.entries(batch.decisions).find(([key, choice]) => key !== current().id && choice.record === candidate);
  const doc = batch.records[candidate-1];
  const quote = proposal?.quote.trim();
  const pos = quote ? doc.indexOf(quote) : -1;
  const accession = batch.accessions?.[candidate-1];
  const marked = pos < 0 ? esc(doc) : `${esc(doc.slice(0, pos))}<mark>${esc(quote)}</mark>${esc(doc.slice(pos + quote.length))}`;
  const museumProposal = batch === sample && proposal;
  const heading = museumProposal ? esc(proposal.title) : `Record ${esc(recordName(candidate))}`;
  $('#proposal').innerHTML = `<div class="proposal-intro">
    ${museumProposal ? `<img src="${frame(accession)}" alt="${heading}">` : ''}
    <div><h2 tabindex="-1">${heading}</h2>
      ${accession ? `<p class="caption">${museumProposal ? `Record #${candidate} · ` : ''}${link(sourceURL(accession), accession)}</p>` : ''}
      <p class="reason">${proposal ? esc(proposal.why) : 'Selected manually. Check the catalog text before linking.'}</p>
      ${proposal ? (pos < 0 ? `<p class="miss">Unverified quote: “${esc(quote)}”</p>` :
        `<p class="excerpt">“${esc(quote)}” <span>${icon('check')} Exact quote</span></p>`) : ''}
    </div></div>
    <details class="original" ${!proposal || pos < 0 ? 'open' : ''}><summary>Read full record</summary><p class="catalog-text">${marked}</p></details>
    ${conflict ? `<p class="miss">Already linked to ${esc(batch.identifiers?.labels[Number(conflict[0].slice(1))-1] ?? conflict[0])}. Undo that decision first.</p>` : ''}`;
  submit.disabled = !!conflict;
}

function searchRecords() {
  const text = $('#record-search').value.trim().toLowerCase();
  const hits = $('#hits');
  if (!text) { hits.textContent = ''; return; }
  const words = text.split(/\s+/);
  const id = /^#\d+$/.test(text) ? Number(text.slice(1)) : null;
  const rows = [];
  const add = i => rows.push(`<button data-id="${i+1}"><b>${esc(recordName(i+1))}</b> ${esc(batch.records[i].slice(0, 160))}</button>`);
  const external = batch.identifiers?.records ?? batch.accessions;
  // An accession can itself start with # or occur in dozens of descriptions.
  const exact = external?.findIndex(key => key.toLowerCase() === text) ?? -1;
  if (exact !== -1) add(exact);
  if (id !== null) {
    if (recordExists(id) && id-1 !== exact) add(id-1);
  } else {
    for (let i = 0; i < batch.records.length && rows.length < 13; i++) {
      if (i === exact) continue;
      const field = `${external?.[i] ?? ''} ${batch.records[i]}`.toLowerCase();
      if (words.every(w => field.includes(w))) add(i);
    }
  }
  const status = !rows.length ? 'No matches. Try fewer words or another number.' : rows.length > 12 ? 'First 12 matches. Add words to narrow the list.' : `${rows.length} found. Choose one to inspect.`;
  hits.innerHTML = `<p class="caption" role="status">${status}</p>${rows.slice(0, 12).join('')}`;
}

function saveDemo() {
  if (batch !== sample) return;
  try { localStorage.setItem(sampleKey + batch.request_sha256, JSON.stringify({request_sha256: batch.request_sha256, decisions: batch.decisions})); }
  catch { $('#file-message').textContent = 'Browser storage unavailable. Export decisions before leaving.'; }
}

function decide(record) {
  const id = current().id;
  if (record === undefined) delete batch.decisions[id];
  else batch.decisions[id] = { record, comment: $('#comment').value.trim() };
  delete batch.drafts[id];
  batch.changed = true;
  if (opinion) compareWith(opinion.name, opinion.decisions);
  saveDemo();
  go(index);
}

function go(i, focusQueue = false) {
  if (batch === sample) history.replaceState(null, '', '#review/' + batch.cases[i].id);
  showNote(i);
  if (focusQueue) {
    $('#queue-filter').focus({preventScroll:true});
    return;
  }
  const note = $('.case-file');
  if (note.getBoundingClientRect().top < 0) note.scrollIntoView({block: 'start'});
  const focus = $('#next-difference') || $('#next-pending') || $('.case-file [aria-pressed="true"]');
  focus.focus({preventScroll: true});
}

function exportDecisions() {
  const decisions = {format: exportFormat, request_sha256: batch.request_sha256,
    identifiers_sha256:batch.identifiers_sha256, decisions:batch.decisions};
  const blob = new Blob([JSON.stringify(decisions, null, 2) + '\n'], {type: 'application/json'});
  download(blob, `rehang-${batch.request_sha256.slice(0, 10)}.decisions.json`);
  batch.changed = false;
}

function trialResults({correct, wrong, aside, pending}) {
  const linked = correct + wrong.length;
  const differences = wrong.map(({i, chosen, original}) => {
    const c = batch.cases[i];
    return `<details><summary>Note ${digits(i+1)} · <bdi>${esc(noteName(c,i))}</bdi></summary>
      <p dir="auto">${esc(c.fragment)}</p>
      <div class="review-pair">
        <div><strong>Linked to</strong><p><bdi>${esc(recordName(chosen))}</bdi></p></div>
        <div><strong>Original</strong><p><bdi>${esc(recordName(original))}</bdi></p></div>
      </div></details>`;
  }).join('');
  showDialog('Blind trial results', `<div class="trial-sheet">
    <p class="trial-total"><strong>${number(correct)} / ${number(batch.cases.length)}</strong> original links recovered</p>
    <p>${linked ? `${number(correct)} correct out of ${number(linked)} linked` : 'No links made'} · ${number(aside)} set aside · ${number(pending)} pending</p>
    ${differences ? `<h3>${number(wrong.length)} wrong ${wrong.length === 1 ? 'link' : 'links'}</h3>${differences}` : ''}
    <p class="caption">Only saved decisions were scored. Closing this report discards the key and leaves the review unchanged.</p>
    <button class="primary" data-action="dismiss">Back to review</button>
  </div>`);
}

function mayReplace() {
  return !batch?.changed || confirm('Replace this review? Export decisions first if you want to keep your changes.');
}

async function importFile(input) {
  const file = input.files[0];
  if (!file) return;
  input.value = '';
  const message = $('#file-message');
  const comparing = input.id === 'opinion-file';
  const archive = batch;
  $('#choose-file').disabled = $('#import-csv').disabled = true;
  if ($('#second-opinion')) $('#second-opinion').disabled = true;
  message.textContent = 'Opening file locally…';
  try {
    const data = JSON.parse(await file.text());
    if (comparing && archive !== batch) return;
    if (comparing && data?.format !== exportFormat) throw new Error('Choose an exported .decisions.json file for this archive.');
    if (data?.format === 'rehang.answers.v1') {
      const score = await gradeTrial(data, archive);
      if (archive === batch && !desk.hidden && !$('#viewer').open) trialResults(score);
    } else if (data?.format === exportFormat) {
      if (!batch) throw new Error('Open the matching review packet first.');
      const decisions = validateDecisions(data, batch);
      if (comparing) {
        compareWith(file.name, decisions);
        refreshOutcome();
        refreshLedger('.opinion-summary');
      } else if (mayReplace()) {
        batch.decisions = decisions;
        batch.changed = false;
        batch.drafts = {};
        saveDemo();
        switchBatch(batch);
      }
    } else if (data?.matches) {
      switchBatch(withRecording(batch, data, museum.full.model), index, opinion);
    } else {
      const next = data?.labels && data?.records ? await localArchive(data, museum) : await validatePacket(data);
      replaceReview({...next, name:file.name});
    }
    message.textContent = '';
  } catch (error) {
    message.textContent = error instanceof SyntaxError
      ? (comparing ? 'Unreadable JSON. Choose an exported .decisions.json file.' : 'Unreadable JSON. Choose an archive, review packet, recording or decisions file.')
      : error.message;
  } finally {
    $('#choose-file').disabled = $('#import-csv').disabled = false;
    if ($('#second-opinion')) $('#second-opinion').disabled = false;
  }
}

desk.addEventListener('input', e => {
  if (e.target.id === 'record-search') searchRecords();
  if (e.target.id === 'comment') batch.drafts[current().id] = e.target.value;
});
desk.addEventListener('change', e => {
  const input = e.target;
  if (input.id === 'review-file' || input.id === 'opinion-file') importFile(input);
  if (input.id === 'jump-note') go(+input.value);
  if (input.id === 'queue-filter') {
    const previous = filter;
    filter = input.value;
    if (filter === 'differences' && opinion.outcomes[index] !== 'different' && opinion.counts.different) {
      go(opinion.outcomes.indexOf('different'), true);
      return;
    }
    if (previous === 'differences' || filter === 'differences') refreshOutcome();
    refreshLedger('#queue-filter');
  }
});
desk.addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  const d = button.dataset;
  if ('note' in d) go(+d.note);
  if ('option' in d) selectProposal(d.option);
  if ('id' in d) {
    selectProposal('manual', +d.id);
    const inspecting = button.closest('.review-pair');
    $('#proposal').scrollIntoView({block:inspecting ? 'start' : 'nearest'});
    (inspecting ? $('#proposal h2') : $('#accept')).focus({preventScroll:true});
  }
  switch (button.id) {
    case 'import-csv': importSheets(museum, replaceReview); break;
    case 'export-links':
      download(new Blob([linksCSV(batch)], {type:'text/csv;charset=utf-8'}), 'collection.links.csv');
      break;
    case 'save-archive': {
      const data = {records:batch.records, labels:batch.cases.map(c => c.fragment), identifiers:batch.identifiers};
      download(new Blob([JSON.stringify(data)], {type:'application/json'}), 'collection.archive.json');
      break;
    }
    case 'use-museum': {
      const matches = Object.fromEntries(museum.rooms[0].cases.map(c => [c.id,c.savant]));
      switchBatch(withRecording(batch, {...museum.full, matches}, museum.full.model), index, opinion);
      break;
    }
    case 'choose-file': $('#review-file').click(); break;
    case 'second-opinion': $('#opinion-file').click(); break;
    case 'dismiss-opinion':
      opinion = null;
      if (filter === 'differences') filter = 'all';
      refreshOutcome();
      refreshLedger('#second-opinion');
      break;
    case 'export-decisions': exportDecisions(); break;
    case 'return-sample':
      if (mayReplace()) {
        batch = null;
        if (sample) switchBatch(sample, sample.cases.findIndex(c => location.hash === '#review/' + c.id));
        else location.reload();
      }
      break;
    case 'accept': decide(candidate); break;
    case 'defer': decide(null); break;
    case 'clear-link': decide(); break;
    case 'next-pending': {
      const n = batch.cases.length;
      let i = (index+1) % n;
      while (batch.decisions[batch.cases[i].id]) i = (i+1) % n;
      go(i); break;
    }
  }
});
window.addEventListener('beforeunload', e => {
  if (batch && batch !== sample && batch.changed) { e.preventDefault(); e.returnValue = true; }
});
