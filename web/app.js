import { $, asset, digits, number, esc, icon, frame, picture, sourceURL, link, showDialog } from './view.js';
import { openDesk } from './review.js';
import { makeQuiz, renderQuiz, scorecard } from './quiz.js';
import { saveCard } from './cards.js';
import { showProof } from './proof.js';
import { enlarge } from './loupe.js';
import { showTrace, traceRoute } from './trace.js';
import { coverageRoute, peerStudy } from './peers.js';
import { paperGame } from './paper.js';

const letters = 'ABC';
const viewer = $('#viewer');
const countMatches = room => room.cases.filter(c => c.savant.exact).length;
const descriptions = {
  '1965.233': 'A red sunset over dark mountains, trees and a lake',
  '1942.647': 'A yellow blaze across a river, with boats in the foreground',
  '1949.541': 'A fiery mountain and a river of lava under moonlit clouds',
  '1946.83': 'A wide painting of four figures bending over their ballet shoes',
  '2026.52': 'A monochrome print of two standing dancers behind a curtain',
  '1916.1043': 'Three dancers in glowing yellow, orange and pink',
  '1947.209': 'Huge, crooked trunks over small figures on a village street',
  '1958.32': 'Two tall leaning trees against a swirling sky',
  '1958.21': 'A mountain seen past a long branch reaching in from the left',
  '1941.14': 'A small group of loosely painted pink and pale roses in a green vase',
  '1960.108': 'An intricately detailed bouquet with insects in a glass against black',
  '1953.155': 'Banks of potted flowers cascading downwards against a dark background',
  '1924.971': 'Figures with hats crossing an arched bridge in snow',
  '1992.73': 'A huge oar in front of boats on dark water under the moon',
  '1921.318': 'People with umbrellas running across a bridge in diagonal rain',
};

let data, cases, roomIndex = 0, state, storageKey;
let grouped, ungrouped, drawer;
let quiz, quizIndex = 0;
const isQuiz = () => /^#quiz(?:\/L\d+)?$/.test(location.hash);
const empty = () => data.rooms.map(() => ({ picks: [], checked: false }));
const active = () => data.rooms[roomIndex];
const play = () => state[roomIndex];
const isResults = () => ['#results', '#fragments', '#sample'].includes(location.hash) || !!coverageRoute(location.hash) || !!traceRoute(location.hash);
const resultKey = () => data === drawer ? 'sample' : data === ungrouped ? 'fragments' : 'results';
const isReview = () => /^#review(?:\/(?:L\d+|import))?$/.test(location.hash);

function remember() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); }
  catch { /* The game also works without browser storage. */ }
}

function guide() {
  if (location.hash === '#paper') {
    showDialog('Playing on paper', `<p>Print one-sided. Keep the curator’s key to one side.</p>
      <ol><li>Each room has three works and three loose slips. Write the matching letter on each slip or cut them out and place them under the pictures.</li>
      <li>For each archive note, circle the picture it belongs to. Both quotes are genuine, even though only one belongs to the right record.</li>
      <li>Open the last sheet to check your choices against the museum. Take one point for every correct letter.</li></ol>
      <button class="primary" data-action="dismiss">Back to the sheets</button>`);
    return;
  }
  if (coverageRoute(location.hash)) {
    showDialog('Reading the comparison', `<p>Each batch contains ${cases.length} loose notes. The missing field was removed from every museum record before search.</p>
      <ol><li>Change the number of results per query. Keyword search uses BM25, semantic search uses BGE, and hybrid search combines both lists. Duplicate records count once.</li>
      <li>A note can find another note’s original. Each solid slip means the combined pool included that source, not that Savant identified it.</li>
      <li>Browse batches to inspect the other notes. The CSV includes the recorded batch first, then the other batches. A blank first-hit depth means the source was still missing at the largest cutoff.</li></ol>
      <button class="primary" data-action="dismiss">Back to the comparison</button>`);
    return;
  }
  if (isResults()) {
    showDialog('Reading the results', `
      <p>Each experiment compares two recorded Savant requests. The model saw text only. One request included every record, the other only records selected by search.</p>
      <ol><li>Follow a record on the map. Each mark represents one of ${number(data.full.records)} catalog entries. Gold marks are included. The ring locates the museum original.</li>
      <li>Switch between the shortlist and the full catalog to compare real answers. Tap a mark to inspect the redacted record. An exact quote can still come from the wrong work.</li>
      <li>Test depth to see which originals could have been reached by a different search. That changes the available records, not the recorded scores.</li>
      <li>Open Try your own keyword search below the map. See if different wording can find the original, then inspect the records it returns.</li></ol>
      <a class="primary" href="#trace/sample/L06" data-action="dismiss">Follow the window ${icon('arrow')}</a>`);
    return;
  }
  if (isQuiz()) {
    showDialog('How the blind quiz works', `
      <p>Each note belongs to one of the works on the wall. The other choices are actual mistakes from two recorded Savant runs.</p>
      <ol><li>Choose the museum’s original by clicking a picture or pressing its letter. Use the expand icon to magnify a detail.</li>
      <li>After you choose, see which picture Savant picked from the full catalog and which it picked from a hybrid shortlist. Neither run saw the pictures.</li>
      <li>Open the evidence to see the catalog entry and both quotes. Finish all ${quiz.rounds.length} cases for a scorecard.</li></ol>
      <p class="caption">These are the cases where at least one run picked a different object. This is a game, not a comparison of human and model accuracy.</p>
      <button class="primary" data-action="dismiss">Back to the quiz ${icon('arrow')}</button>`);
    return;
  }
  if (isReview()) {
    showDialog('How to review', `
      <p>Review the museum sample or use Import CSV to open your own catalog and notes in this tab.</p>
      <ol><li>Compare recorded Savant proposals when available, or inspect local word matches. A verified quote does not guarantee the right object.</li>
      <li>Link a record, search the catalog for a better fit, or set the note aside. Use each record once.</li>
      <li>Use Links CSV for a spreadsheet. Export decisions saves resumable JSON. Open the same archive or packet first, then open the decisions.</li>
      <li>Choose Second opinion to compare another reviewer’s exported decisions without replacing your own. Filter for Differences to investigate disputed links.</li>
      <li>Running a blind trial? Use Open file for the archive, then the reviewer’s decisions, then your private answer key. Only the organizer needs the key.</li></ol>
      <a class="primary" href="#sample" data-action="dismiss">See the sample results ${icon('arrow')}</a>`);
    return;
  }
  showDialog('How to play', `
    <p>We lifted one sentence from each of 15 real museum descriptions. Can you put them back?</p>
    <ol>
      <li>Read the loose label. Pick the artwork it describes, or press <kbd>A</kbd>, <kbd>B</kbd> or <kbd>C</kbd>.</li>
      <li>Use the expand icon for a closer look. Each work takes one label. Undo a placement if you change your mind.</li>
      <li>Check all three together. Select any artwork after scoring to see the original passage and Savant’s answer.</li>
    </ol>
    <p>You get three images per room. SubQ Savant got all 15 fragments and ${number(grouped.full.records)} text records at once, without the images. In the main experiment, it also got five written clues, one per room. Select “Room clue” to read yours.</p>
    <p>Try the <a href="#quiz" data-action="dismiss">blind quiz</a>, <a href="#paper" data-action="dismiss">print the tabletop game</a> or bring your own archive to the <a href="#review" data-action="dismiss">review desk</a>.</p>
    <a class="primary" href="#results" data-action="dismiss">See the experiment ${icon('arrow')}</a>`);
}

function roomScore(room, session) {
  return session.picks.filter((pick, i) => room.works[pick] === room.cases[i].source.accession).length;
}

function roomHeader(rooms, index, label, completed) {
  $('#room-count').textContent = `${label} ${digits(index + 1)} / ${digits(rooms.length)}`;
  $('#room-name').textContent = rooms[index].name;
  $('#progress').innerHTML = rooms.map((item, i) => `
    <button data-room="${i}" aria-label="${label} ${i + 1}: ${esc(item.name)}${completed(i) ? ', checked' : ''}"
      ${i === index ? 'aria-current="step"' : ''} class="${completed(i) ? 'done' : ''}"></button>`).join('');
  $('#prev').disabled = index === 0;
  $('#next').disabled = index === rooms.length - 1;
  $('#prev').setAttribute('aria-label', `Previous ${label.toLowerCase()}`);
  $('#next').setAttribute('aria-label', `Next ${label.toLowerCase()}`);
}

function artwork(accession, i) {
  const { picks, checked } = play();
  const label = picks.indexOf(i);
  const placed = label !== -1;
  const key = letters[i];
  const correct = active().cases.findIndex(c => c.source.accession === accession);
  const source = active().cases[correct].source;
  let slot = `<span class="letter">${key}</span>`;
  if (checked) {
    const hit = label === correct;
    slot = `<span class="answer ${hit ? 'hit' : 'miss'}">${icon(hit ? 'check' : 'close')}
      <span class="desktop-text">Label ${digits(correct + 1)} · ${hit ? 'Correct' : `You chose ${digits(label + 1)}`}</span>
      <span class="mobile-text">Label ${digits(correct + 1)}<br>${hit ? 'Correct' : `You: ${digits(label + 1)}`}</span></span>`;
  } else if (placed) {
    slot = `<span class="attached">${key} <span>Label ${digits(label + 1)}</span></span>`;
  }
  const alt = descriptions[accession] || source.title;
  const action = checked ? `Inspect ${source.title}, label ${correct + 1}, you chose ${label + 1}` : placed ? `Read placed label ${label + 1}` : `Place label ${picks.length + 1} on ${key}`;
  return picture(i, accession, alt, action, placed, slot);
}

function desk(room) {
  const session = play();
  const n = session.picks.length;
  if (session.checked) {
    const pending = state.findIndex((s, i) => i > roomIndex && !s.checked);
    const next = pending < 0 ? state.findIndex(s => !s.checked) : pending;
    return `<div class="summary">
      <div><h2>You ${roomScore(room, session)}/3 <span>·</span> Savant ${countMatches(room)}/3</h2>
      <p>Select an artwork to inspect the original text.</p></div>
      ${next < 0 ? `<a class="primary" href="#results">See final results ${icon('arrow')}</a>` : `<button class="primary" data-room="${next}">Next room ${icon('arrow')}</button>`}
      </div><button class="quiet" data-action="redo">${icon('undo')} Play room again</button>`;
  }
  const undo = `<button class="quiet" data-action="undo">${icon('undo')} Undo</button>`;
  if (n === room.cases.length) {
    return `<div class="summary"><div><h2>All three labels placed</h2><p>Select a work to review its label before scoring.</p></div>
      <button class="primary" data-action="check">Check labels ${icon('check')}</button></div>${undo}`;
  }
  return `<div class="deck count-${n}">
    <div class="slip"><div class="stub">Label <strong>${digits(n + 1)}</strong><span>of 03</span></div>
    <blockquote>${esc(room.cases[n].fragment)}</blockquote></div>
    </div><div class="hint">${icon('hand')} Pick the artwork that matches this label.${n ? undo : ''}</div>`;
}

function gallery() {
  const blind = isQuiz();
  $('#gallery').classList.toggle('quiz', blind);
  $('#gallery').setAttribute('aria-label', blind ? 'Blind quiz' : 'Gallery game');
  if (blind) {
    roomHeader(quiz.rounds, quizIndex, 'Case', i => quiz.picks.has(quiz.rounds[i].c.id));
    $('#clue').hidden = true;
    renderQuiz(quiz, quizIndex);
    return;
  }
  const room = active();
  roomHeader(data.rooms, roomIndex, 'Room', i => state[i].checked);
  $('#wall').classList.remove('pair');
  $('#wall').innerHTML = room.works.map(artwork).join('');
  $('#desk').innerHTML = desk(room);
  const tokens = (data.full.usage.prompt_tokens / 1e6).toFixed(2);
  $('#note').innerHTML = `<span>You see <b>3 artworks.</b> Savant saw <b>${number(data.full.records)} records</b> in one <span class="scale">${tokens}M-token </span>request.</span>
    <div class="gallery-links"><a href="#trace/sample/L06">Trace a record ${icon('arrow')}</a><a href="#results">Compare results ${icon('arrow')}</a></div>`;
  $('#clue').hidden = !room.note;
}

function actionOnWork(i) {
  if (isQuiz()) {
    const {c, works} = quiz.rounds[quizIndex];
    if (!works[i]) return;
    if (quiz.picks.has(c.id)) return evidence(c);
    quiz.choose(quizIndex, i);
    gallery();
    $('#desk .primary').focus({preventScroll:true});
    $('#desk').scrollIntoView({block:'nearest'});
    return;
  }
  const room = active();
  const session = play();
  if (session.checked) {
    evidence(room.cases.find(c => c.source.accession === room.works[i]));
    return;
  }
  const label = session.picks.indexOf(i);
  if (label >= 0) {
    showDialog(`Label ${digits(label + 1)} on ${letters[i]}`, `<p>${esc(room.cases[label].fragment)}</p>
      <button class="primary" data-action="dismiss">Back to the wall</button>`);
    return;
  }
  session.picks.push(i);
  update();
}

function update() {
  remember();
  gallery();
  const next = active().works.findIndex((_, i) => !play().picks.includes(i));
  const focus = play().checked ? $('#desk .primary') : next < 0 ? $('[data-action="check"]') : $(`[data-work="${next}"]`);
  focus.focus({ preventScroll: true });
}

function zoom(i) {
  const round = isQuiz() ? quiz.rounds[quizIndex] : null;
  const work = round?.works[i];
  const accession = work?.accession ?? active().works[i];
  const action = round ? (quiz.picks.has(round.c.id) ? 'See evidence' : `Choose ${letters[i]}`)
    : play().checked ? 'See source' : play().picks.includes(i) ? 'Read label' : 'Place label here';
  enlarge(showDialog, accession, work?.alt ?? descriptions[accession], `Artwork ${letters[i]}`,
    `<button class="primary" data-choose="${i}">${action} ${icon('arrow')}</button>`);
}

function prediction(title, result) {
  return `<section class="prediction"><h3>${title} ${badge(result)}</h3>
    <p>${result.accession ? link(sourceURL(result.accession), result.title) : 'Record outside the supplied catalog'} · #${result.record}</p>
    <p>${esc(result.why)}</p>
    <p class="quote">“${esc(result.quote)}” <span>${result.verified ? 'Exact catalog quote' : 'Quote not verified'}</span></p></section>`;
}

function evidence(c) {
  const row = c.source;
  const room = data.rooms.find(r => r.cases.includes(c));
  const localId = room.cases.indexOf(c) + 1;
  const heldOut = data === drawer;
  const [before, after] = heldOut ? ['', ''] : row.description.split(c.fragment);
  showDialog(`${room.name} · ${heldOut ? 'Note' : 'Label'} ${digits(localId)} · ${c.id}`, `
    <article class="source">
      <img src="${frame(row.accession)}" alt="${esc(descriptions[row.accession] || row.title)}">
      <div><h3>${esc(row.title)}</h3><p>${esc(row.artist || row.culture)} · ${esc(row.date)}</p>
      ${link(sourceURL(row.accession), `Cleveland Museum of Art · ${row.accession}`)}</div>
    </article>
    <p class="description">${esc(before)}<mark>${esc(c.fragment)}</mark>${esc(after)}</p>
    <p class="caption">Source #${number(c.record)} · ${heldOut ? 'The museum’s separate “Did you know?” field was hidden on every record.' : 'The highlighted sentence was removed before either run.'}</p>
    ${heldOut ? `<details><summary>Surviving museum description</summary><p>${esc(row.description)}</p></details>` : ''}
    ${room.note ? `<details><summary>Shared room clue</summary><p>${esc(room.note)}</p></details>` : ''}
    ${prediction('Savant · Full catalog', c.savant)}
    ${prediction(heldOut ? 'Savant · Hybrid shortlist' : 'Savant · Shortlist', c.control)}
    <p class="rank">Keyword search ranked this record <b>#${number(c.rank)}</b> for the fragment. Its first result was <i>${esc(c.top)}</i>. ${c.pooled ? 'The source reached the pooled shortlist.' : 'The source never reached the pooled shortlist.'}</p>
    <div class="proof-tools">
      ${traceRoute(location.hash) ? '' : `<a href="#trace/${resultKey()}/${c.id}" class="quiet">Trace this record ${icon('arrow')}</a>`}
      ${heldOut ? `<a href="#review/${c.id}" class="quiet">Review this note yourself ${icon('arrow')}</a>` : ''}
    </div>
    ${isQuiz() ? '<button class="primary" data-action="dismiss">Back to the quiz</button>' : traceRoute(location.hash) ? '<button class="primary" data-action="dismiss">Back to replay</button>' : `<div class="evidence-actions"><button class="quiet" data-action="dismiss">Close</button><button class="primary" data-case="${cases[(cases.indexOf(c) + 1) % cases.length].id}">Next ${heldOut ? 'note' : 'label'} ${icon('arrow')}</button></div>`}`, 'evidence');
}

function badge(result) {
  return `<span class="badge ${result.exact ? 'hit' : 'miss'}">${icon(result.exact ? 'check' : 'close')}${result.exact ? 'Match' : 'Miss'}</span>`;
}

function receipt(title, run) {
  return `<div><h3>${title}</h3><p>${esc(run.model)} · ${number(run.usage.prompt_tokens)} input tokens · ${number(run.usage.completion_tokens)} output tokens</p>
    <p>${run.verified} of ${cases.length} returned quotes found verbatim in their proposed records.</p>
    <p>Completion <code>${esc(run.id)}</code></p><p>Request SHA-256 <code>${esc(run.request_sha256)}</code></p></div>`;
}

function updateBudget(peers) {
  const key = $('#retriever').value;
  const { sizes, entry } = data.coverage[key];
  const depth = Number($('#depth').value);
  const present = entry.map(d => d !== null && d <= depth);
  $('#cutoff').textContent = depth;
  $('#reset-depth').disabled = depth === data.depth && key === (data === drawer ? 'hybrid' : 'keyword');
  const found = present.filter(Boolean).length;
  $('#budget-report').innerHTML = `<strong>${found}/${cases.length} sources</strong> remain in ${number(sizes[depth-1])} pooled records. ${key === 'hybrid' ? 'Each search method gets the same depth.' : ''}`;
  peers?.(key, depth, found);
  $('#slots').innerHTML = cases.map((c,i) => {
    const status = present[i] ? 'present' : 'missing';
    const label = `${c.id}, ${status}, ${entry[i] ? `first retrieved at depth ${entry[i]}` : `missing through depth ${sizes.length}`}`;
    return `<a href="#trace/${resultKey()}/${c.id}/${key}/${depth}" title="${label}" aria-label="${label}, trace this record" class="${present[i] ? 'present' : ''}">${c.id}</a>`;
  }).join('');
}

function budgetPanel(study = false) {
  const drawerMode = data === drawer;
  return `<section id="budget" aria-label="Retrieval experiment">
    <div class="budget-head">${study ? '<h1>What does search leave out?</h1>' : '<h2>What does retrieval leave out?</h2>'}
      <label ${drawerMode ? '' : 'hidden'}>Method <select id="retriever"><option value="keyword">Keywords</option>${drawerMode ? '<option value="semantic">Semantic</option><option value="hybrid">Hybrid</option>' : ''}</select></label>
    </div>
    ${study ? `<p class="study-intro">We hid the note field in all ${number(data.full.records)} museum records. How many of the ${cases.length} original works could Savant see? Change the cutoff to see what search would have supplied.</p>` :
      '<p class="caption">Change how many records each query retrieves. This measures available sources, not model accuracy. No new API calls.</p>'}
    <div class="capacity-bar"><label for="depth">Top <output id="cutoff" for="depth"></output> per query</label>
      <input id="depth" type="range" min="1" max="${data.coverage.keyword.sizes.length}" step="1">
      <button id="reset-depth" class="quiet">Recorded settings</button></div>
    <p id="budget-report" aria-live="polite"></p>
    <div id="slots"></div>
    <p class="caption">Solid slips are present. Dashed ones are missing. Select one to trace the record at this depth, then compare the recorded answers.</p>
    ${study ? '<div id="peer-study">Loading the comparison batches…</div>' :
      drawerMode ? `<a id="peer-link" class="quiet" href="#sample/coverage">Compare other batches at this cutoff ${icon('arrow')}</a>` : ''}
  </section>`;
}

function setupBudget(route) {
  const depth = $('#depth'), method = $('#retriever');
  const peers = route ? peerStudy($('#peer-study'), data, showDialog) : null;
  const peerLink = $('#peer-link');
  const update = () => updateBudget(peers);
  function address() {
    if (!route && !peerLink) return;
    const path = '#sample/coverage' + ($('#reset-depth').disabled ? '' : `/${method.value}/${depth.value}`);
    if (route) history.replaceState(null, '', path);
    else peerLink.href = path;
  }
  function start(key, cutoff) {
    method.value = key ?? (data === drawer ? 'hybrid' : 'keyword');
    depth.value = cutoff ?? data.depth;
    update();
    address();
  }
  method.addEventListener('change', () => { update(); address(); });
  depth.addEventListener('input', update);
  depth.addEventListener('change', address);
  $('#reset-depth').addEventListener('click', () => start());
  start(route?.method, route?.depth);
}

function compareBatches(route) {
  const root = $('#results');
  if (route.depth !== undefined && (route.depth < 1 || route.depth > data.coverage.keyword.sizes.length)) {
    root.innerHTML = `<h1>Unknown search depth</h1><a class="quiet" href="#sample/coverage">Use the recorded settings ${icon('arrow')}</a>`;
    return;
  }
  root.innerHTML = `<div class="study-header"><a class="quiet" href="#sample">${icon('arrow')} Archive results</a>
    <span>Coverage only · No new Savant calls</span></div>
    ${budgetPanel(true)}<footer>Art and descriptions: ${link('https://www.clevelandart.org/open-access', 'The Cleveland Museum of Art, CC0')} · Independent experiment</footer>`;
  setupBudget(route);
}

const outcomeNames = {both:'Both right', gain:'Only full catalog right', reverse:'Only shortlist right', neither:'Both wrong'};

function outcome(c) {
  if (c.savant.exact) return c.control.exact ? 'both' : 'gain';
  return c.control.exact ? 'reverse' : 'neither';
}

function pairedOutcomes() {
  const counts = {both:0, gain:0, reverse:0, neither:0};
  let shared = 0, recovered = 0, fullCited = 0, shortCited = 0;
  for (const c of cases) {
    counts[outcome(c)]++;
    if (c.pooled) shared++;
    else if (c.savant.exact) recovered++;
    if (c.savant.exact && c.savant.verified) fullCited++;
    if (c.control.exact && c.control.verified) shortCited++;
  }
  const fullShared = counts.both + counts.gain - recovered;
  const n = cases.length;
  return `<div class="outcomes" role="group" aria-label="Inspect paired outcomes">${Object.entries(counts).map(([key,count]) =>
    `<button data-outcome="${key}" ${count ? '' : 'disabled'}><b>${count}</b> ${outcomeNames[key]}</button>`).join('')}</div>
    <p class="explain"><strong>Where both saw the original:</strong> full catalog ${fullShared}/${shared}, shortlist ${counts.both+counts.reverse}/${shared}.
      ${shared < n ? `Full context recovered ${recovered} of the ${n-shared} originals left out of the shortlist.` : 'Every source reached the shortlist.'}</p>
    <details class="strict"><summary>Require a correct ID and an exact quote: ${fullCited}/${n} vs. ${shortCited}/${n}</summary>
      <p>The main score counts correct record IDs. Here the model must also quote the chosen record verbatim. A literal quote alone does not establish a link.</p>
      ${cases.filter(c => [c.savant,c.control].some(p => p.exact && !p.verified)).map(c =>
        `<button class="quiet" data-case="${c.id}">Inspect ${c.id}: right ID, unverified quote ${icon('arrow')}</button>`).join('')}
    </details>`;
}

function results() {
  const { full, control, depth } = data;
  const withClues = data === grouped;
  const heldOut = data === drawer;
  const hybrid = data.coverage.hybrid;
  const unreachable = hybrid && cases.find((c, i) => c.savant.exact && hybrid.entry[i] === null);
  const find = unreachable || cases.filter(c => c.savant.exact && !c.pooled).sort((a,b) => b.rank - a.rank)[0];
  const sharedMiss = cases.find(c => !c.savant.exact && c.savant.record === c.control.record && c.savant.verified && c.control.verified);
  const checked = state.filter(s => s.checked).length;
  const you = state.reduce((sum, s, i) => sum + (s.checked ? roomScore(grouped.rooms[i], s) : 0), 0);
  const n = cases.length;
  const file = `${heldOut ? 'drawer' : withClues ? 'run' : 'ungrouped'}.json`;
  const resultRow = (name, run) => `<tr><th scope="row">${name}</th><td>${number(run.records)}</td><td>${number(run.usage.prompt_tokens)}</td><td>${run.in_context}/${n}</td><td><strong>${run.correct}/${n}</strong></td></tr>`;
  $('#results').innerHTML = `
    <div class="result-head"><h1>Full catalog vs. shortlist</h1><a class="quiet" href="#gallery">${icon('gallery-icon')} ${checked ? `Your score: ${you}/${checked * 3}` : 'Play the gallery'}</a></div>
    <p class="lede">${heldOut ? `A script selected ${n} “Did you know?” notes from outside the gallery. Can Savant recover their exact sources with no curator clues?` : `We cut ${n} sentences from real museum descriptions. Could SubQ Savant put each one back in the exact record, without seeing a single picture?`}</p>
    <div class="experiments">
      <div class="options" role="group" aria-label="Experiment">
        <button data-run="results" aria-pressed="${withClues}">With room clues</button>
        <button data-run="fragments" aria-pressed="${data === ungrouped}">Fragments only</button>
        <button data-run="sample" aria-pressed="${heldOut}">Archive sample</button>
      </div>
      ${heldOut ? `<a class="quiet" href="#review${find ? '/' + find.id : ''}">Review the proposals ${icon('arrow')}</a>` : `<a class="quiet" href="#sample">New notes with hybrid search ${icon('arrow')}</a>`}
    </div>
    <div class="comparison"><table>
      <thead><tr><th scope="col">Savant 1.4</th><th scope="col">Records</th><th scope="col">Input tokens</th><th scope="col">Sources present</th><th scope="col">Correct</th></tr></thead>
      <tbody>${resultRow('Full catalog', full)}${resultRow(heldOut ? 'Hybrid' : 'Shortlist', control)}</tbody></table></div>
    ${pairedOutcomes()}
    <p class="caption">Same model and instructions, one recorded request each. ${heldOut ? `The hybrid shortlist pooled the top ${depth} keyword matches and top ${depth} semantic matches per note.` : `The shortlist pooled the top ${depth} keyword results per sentence${withClues ? ' and per room clue' : ''}. Both conditions kept the handpicked sentences in room order.`}</p>
    ${find ? `<a class="spotlight" href="#trace/${resultKey()}/${find.id}">
      <img src="${frame(find.source.accession)}" alt="">
      <span><strong>${unreachable ? `Still missing at ${number(hybrid.sizes.at(-1))} retrieved records` : `Found at keyword rank #${number(find.rank)}`}</strong>
      <span>${esc(find.fragment)}</span><b>Trace this record through the catalog ${icon('arrow')}</b></span>
    </a>` : ''}
    ${unreachable ? `<p class="caption">At ${hybrid.sizes.length} results per method per note, this source was still absent. That is a coverage check, not another Savant run.</p>` : ''}
    ${sharedMiss ? `<button class="shared-miss" data-case="${sharedMiss.id}">Both runs quoted the same wrong object. Inspect ${sharedMiss.id} ${icon('arrow')}</button>` : ''}
    <div class="proof-tools">
      <button class="quiet" id="verify-runs">${icon('check')} Verify both runs locally</button>
      ${heldOut ? `<a class="quiet" href="#sample/coverage">Was this sample typical? ${icon('arrow')}</a>
        <a class="quiet" href="#quiz">Play the mistakes ${icon('arrow')}</a>` : ''}
    </div>
    <details><summary>Method &amp; API receipts</summary><div class="method">
      <p>We used the ${link('https://github.com/ClevelandMuseumArt/openaccess/tree/' + data.revision, 'Cleveland Museum of Art’s open catalog')} (CC0). The test covers image-backed CC0 works with a description, excluding Arms and Armor. No records were actually damaged.</p>
      <p>These are recorded runs, not live queries. Each pair gets the same fragments and identical text for any record both see. BM25 ranks by keywords. A different retriever could do better. The request hashes check the submitted text, not the authenticity of the saved answers or reported usage.</p>
      ${heldOut ? `<p>We removed the separate note field from every record. Excluding the gallery works, we ordered unique notes of 60–220 characters by a hash of the dataset revision and accession number. We took the first ${n} not repeated in the remaining text. No retrieval scores or human clues were used to select them.</p>
        <p>The hybrid pool combines BM25 with cosine search using BGE-small-en-v1.5. This is a different task from the gallery, not a direct comparison across tabs. Public data may have been seen during training.</p>` :
        `<p>The gallery is exploratory. Adjacent sentences belong to the same room in both conditions. ${withClues ? 'We wrote five packing notes after seeing the fragment-only results. Both runs saw those clues, and each clue also got its own BM25 search.' : 'Neither Savant nor BM25 saw the packing notes or explicit groups. The order could still hint at a connection.'}</p>`}
      ${receipt('Full context', full)}${receipt('Pooled shortlist', control)}
      <a href="${asset(file)}" download="${file}">Download results and source excerpts ${icon('external')}</a>
    </div></details>
    ${budgetPanel()}
    <div class="audit-head"><h2>Inspect the matches</h2><label>Show <select id="filter"><option value="all">All ${heldOut ? 'notes' : 'labels'}</option><option value="miss">Full-context misses</option><option value="lost">Outside shortlist</option>${Object.entries(outcomeNames).map(([key,name]) => `<option value="${key}">${name}</option>`).join('')}</select></label></div>
    <div id="audit"></div><footer>Art and descriptions: ${link('https://www.clevelandart.org/open-access', 'The Cleveland Museum of Art, CC0')} · Independent experiment</footer>`;
  setupBudget();
  $('#filter').addEventListener('change', audit);
  $('.outcomes').addEventListener('click', event => {
    const picked = event.target.closest('button');
    if (!picked) return;
    $('#filter').value = picked.dataset.outcome;
    audit();
    $('.audit-head').scrollIntoView({block:'start'});
    $('#filter').focus({preventScroll:true});
  });
  audit();
}

function audit() {
  const filter = $('#filter').value;
  const rows = cases.filter(c => filter === 'all' || (filter === 'miss' && !c.savant.exact)
    || (filter === 'lost' && !c.pooled) || filter === outcome(c));
  $('#audit').innerHTML = rows.length ? `<div class="audit-grid titles"><span>ID</span><span>${data === drawer ? 'Detached note' : 'Removed sentence'}</span><span>BM25 rank</span><span>Full catalog</span><span>Shortlist</span></div>` + rows.map(c => `
    <button class="audit-grid audit-row" data-case="${c.id}">
      <span>${c.id} <img src="${frame(c.source.accession)}" loading="lazy" alt=""></span>
      <span>${esc(c.fragment)}</span><span class="rank-number">#${number(c.rank)}</span>
      <span><span class="mobile-text">Full </span>${badge(c.savant)}</span><span><span class="mobile-text">Shortlist </span>${badge(c.control)}</span>${icon('arrow')}
    </button>`).join('') : '<p>No labels in this group. Choose another filter.</p>';
}

function changeRoom(i) {
  if (isQuiz()) {
    if (!quiz.rounds[i]) return;
    quizIndex = i;
    history.replaceState(null, '', '#quiz/' + quiz.rounds[i].c.id);
  } else {
    if (i < 0 || i >= data.rooms.length) return;
    roomIndex = i;
  }
  if (viewer.open) viewer.close();
  gallery();
  window.scrollTo(0, 0);
  if (isQuiz()) $('#wall .work').focus({preventScroll:true});
}

function chooseRun(run) {
  data = run;
  cases = data.rooms.flatMap(r => r.cases);
}

function route() {
  const trace = traceRoute(location.hash);
  const showResults = isResults(), review = isReview(), paper = location.hash === '#paper';
  $('#gallery').hidden = showResults || review || paper;
  $('#paper').hidden = !paper;
  $('#results').hidden = !showResults;
  $('#review').hidden = !review;
  $('#play-link').setAttribute('aria-current', showResults || review || isQuiz() ? 'false' : 'page');
  $('#quiz-link').setAttribute('aria-current', isQuiz() ? 'page' : 'false');
  $('#results-link').setAttribute('aria-current', showResults ? 'page' : 'false');
  $('#review-link').setAttribute('aria-current', review ? 'page' : 'false');
  const help = review ? 'How to review' : isQuiz() ? 'How to play the quiz' : showResults ? 'How to read' : 'How to play';
  $('#how').lastChild.textContent = help;
  $('#how').setAttribute('aria-label', help);
  if (viewer.open) viewer.close();
  if ($('#import-dialog').open) $('#import-dialog').close();
  if (review) openDesk(drawer, location.hash.split('/')[1]);
  else if (paper) paperGame($('#paper'), grouped, drawer);
  else if (showResults) {
    const runs = {sample:drawer, results:grouped, fragments:ungrouped};
    chooseRun(runs[trace?.tab ?? location.hash.slice(1).split('/')[0]]);
    const study = coverageRoute(location.hash);
    if (trace) showTrace($('#results'), trace, runs, showDialog);
    else if (study) compareBatches(study);
    else results();
  } else if (isQuiz()) {
    chooseRun(drawer);
    quiz ??= makeQuiz(drawer);
    const requested = quiz.rounds.findIndex(({c}) => location.hash === '#quiz/' + c.id);
    quizIndex = requested < 0 ? quiz.pending() : requested;
    gallery();
  } else {
    chooseRun(grouped);
    gallery();
  }
  window.scrollTo(0, 0);
}

function interact(event) {
  const button = event.target.closest('button, a[data-action]');
  if (!button) return;
  const d = button.dataset;
  if ('room' in d) changeRoom(+d.room);
  if ('work' in d) actionOnWork(+d.work);
  if ('zoom' in d) zoom(+d.zoom);
  if ('choose' in d) { viewer.close(); actionOnWork(+d.choose); }
  if ('case' in d) evidence(cases.find(c => c.id === d.case));
  if ('run' in d && location.hash !== '#' + d.run) {
    history.pushState(null, '', '#' + d.run);
    route();
    $(`[data-run="${d.run}"]`).focus({preventScroll: true});
  }
  switch (d.action || button.id) {
    case 'how': guide(); break;
    case 'clue': showDialog(active().name, `<p>${esc(active().note)}</p><p class="caption">Savant got this same room clue, but no images or artwork IDs to choose from.</p><button class="primary" data-action="dismiss">Back to the wall</button>`); break;
    case 'dismiss': viewer.close(); break;
    case 'prev': changeRoom((isQuiz() ? quizIndex : roomIndex) - 1); break;
    case 'next': changeRoom((isQuiz() ? quizIndex : roomIndex) + 1); break;
    case 'quiz-score': showDialog(`You found ${quiz.score()} of ${quiz.rounds.length} originals`, scorecard(quiz)); break;
    case 'again': quiz.reset(); changeRoom(0); break;
    case 'postcard': saveCard(quiz, button); break;
    case 'verify-runs':
      showDialog('Check the recordings', '<div id="proof-report" role="status">Reading the local catalog…</div>', 'evidence');
      showProof($('#proof-report'), data, data === drawer);
      break;
    case 'undo': play().picks.pop(); update(); break;
    case 'check': play().checked = true; update(); break;
    case 'redo': state[roomIndex] = {picks: [], checked: false}; update(); break;
  }
}

function keyboard(event) {
  if (viewer.open || $('#gallery').hidden || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  const key = event.key.toUpperCase();
  if (key.length === 1 && letters.includes(key)) actionOnWork(letters.indexOf(key));
  const index = isQuiz() ? quizIndex : roomIndex;
  if (key === 'ARROWLEFT') changeRoom(index - 1);
  if (key === 'ARROWRIGHT') changeRoom(index + 1);
}

async function readRun(path) {
  const response = await fetch(asset(path));
  if (!response.ok) throw new Error(`Run unavailable (${response.status})`);
  return response.json();
}

async function start() {
  [grouped, ungrouped, drawer] = await Promise.all([readRun('run.json'), readRun('ungrouped.json'), readRun('drawer.json')]);
  chooseRun(grouped);
  storageKey = 'rehang:' + data.full.request_sha256;
  state = empty();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved) && saved.length === data.rooms.length && saved.every((s,i) =>
      Array.isArray(s?.picks) && typeof s.checked === 'boolean' && (!s.checked || s.picks.length === data.rooms[i].works.length)
      && new Set(s.picks).size === s.picks.length && s.picks.every(n => Number.isInteger(n) && data.rooms[i].works[n]))) {
      state = saved;
    }
  }
  catch { /* Storage may be disabled. */ }
  $('#loading').hidden = true;
  viewer.addEventListener('close', () => {
    if (!viewer.open) $('#detail').replaceChildren();
  });
  document.addEventListener('click', interact);
  document.addEventListener('keydown', keyboard);
  window.addEventListener('hashchange', route);
  route();
}

start().catch(error => {
  console.error(error);
  $('#loading').hidden = false;
  $('#loading').innerHTML = 'The recorded exhibit could not open. Serve the web directory over HTTP with run.json present. <a href="">Try again</a>';
});
