import { $, esc, frame, icon, link, number, sourceURL } from './view.js';
import { defaultMethod, included, loadTrace, methodTitle, paths, pool } from './retrieval.js';
import { recordMap, inspectRecord } from './record-map.js';
import { enlarge } from './loupe.js';
import { saveCase } from './cards.js';
import { queryLab } from './query.js';

const experiment = {
  sample: {title:'Archive sample', short:'Archive'},
  results: {title:'With room clues', short:'Clues'},
  fragments: {title:'Fragments only', short:'No clues'},
};
const stories = [
  ['sample', 'L06', 'A window the search missed'],
  ['results', 'L02', 'The wrong eruption'],
  ['results', 'L09', 'A second route to Van Gogh'],
  ['sample', 'L16', 'Two quotes, one wrong print'],
  ['sample', 'L19', 'When the shortlist won'],
];

export function traceRoute(hash) {
  if (hash === '#trace') return {tab:'sample', id:'L06', step:'short'};
  const m = /^#trace\/(sample|results|fragments)\/(L\d{2})(?:\/(full|keyword|semantic|hybrid)(?:\/(\d{1,3})(\/solo)?)?)?$/.exec(hash);
  if (!m) return null;
  const [,tab,id,method,d,only] = m;
  if (!method || method === 'full') return d ? null : {tab,id,step:method || 'short'};
  if (!d || (tab !== 'sample' && method !== 'keyword')) return null;
  return {tab,id,step:'depth',method,depth:Number(d),solo:!!only};
}

function address({tab,id,step,method,depth,solo}) {
  const base = `#trace/${tab}/${id}`;
  return base + (step === 'short' ? '' : step === 'full' ? '/full' : `/${method}/${depth}${solo ? '/solo' : ''}`);
}

function titleFor(tab, c) {
  const example = stories.find(([t,id]) => tab === t && c.id === id);
  if (example) return example[2];
  if (!c.pooled) return c.savant.exact ? 'Found beyond the shortlist' : 'An original left out';
  if (c.control.exact !== c.savant.exact) return c.savant.exact ? 'Only the full catalog got it' : 'Only the shortlist got it';
  return c.savant.exact ? 'Two routes to the original' : 'An original both runs missed';
}

function switcher(tab, c, runs) {
  return `<div class="trace-nav"><a class="quiet" aria-label="Back to results" href="#${tab}">${icon('arrow')} <span>Results</span></a>
    <select id="trace-case" aria-label="Choose a recorded case">${Object.entries(experiment).map(([t, info]) =>
      `<optgroup label="${info.title}">${runs[t].rooms.flatMap(room => room.cases).map(item =>
        `<option value="#trace/${t}/${item.id}" ${t === tab && c === item ? 'selected' : ''}>${item.id} · ${info.short} · ${esc(item.source.title)}</option>`).join('')}</optgroup>`).join('')}</select>
    <button class="quiet" id="trace-next">Next case ${icon('arrow')}</button></div>`;
}

function sourceArt(c) {
  const row = c.source;
  return `<figure class="trace-art">
    <button class="trace-frame" aria-label="Enlarge the museum original: ${esc(row.title)}" id="trace-zoom">
      <span class="frame"><img src="${frame(row.accession)}" alt="${esc(row.title)}"></span>${icon('expand')}
    </button>
    <figcaption>${link(sourceURL(row.accession),row.title)}
      <p class="caption">${esc(row.artist || row.culture)}${row.date ? ` · ${esc(row.date)}` : ''}</p>
      <button class="quiet" data-inspect="${c.record}">Read source #${number(c.record)} ${icon('arrow')}</button>
    </figcaption></figure>`;
}

function searchControls(run, c, limit) {
  const options = Object.keys(run.coverage);
  return `<div id="depth-tools" hidden><div class="trace-choices">
    <label ${options.length === 1 ? 'hidden' : ''}>Search <select id="trace-method">${options.map(key => `<option value="${key}">${methodTitle[key]}</option>`).join('')}</select></label>
    <label>Queries <select id="trace-scope"><option value="pool">All ${options.length > 1 ? 'notes' : run.rooms[0].note ? 'labels & clues' : 'labels'}</option><option value="solo">${c.id} alone</option></select></label>
    </div><div class="trace-range"><label for="trace-depth">Top <output id="trace-cutoff" for="trace-depth"></output></label>
      <input type="range" id="trace-depth" min="1" max="${limit}" step="1">
      <button class="quiet" id="trace-jump"></button></div></div>`;
}

function recordedAnswer(pick, receipt) {
  const match = pick.exact ? `${icon('check')} Right object` : `${icon('close')} Wrong object`;
  if (!pick.accession) return '<p class="miss">Savant gave a record number outside this request.</p>';
  return `<button class="picked-record" data-inspect="${pick.record}">
    <img src="${frame(pick.accession)}" alt="">
    <span><span class="pick-result"><span class="${pick.exact ? 'hit' : 'miss'}">${match}</span> Savant 1.4 · ${number(receipt.usage.prompt_tokens)} reported input tokens</span>
      <strong>${esc(pick.title)}</strong>
      <span class="pick-quote">“${esc(pick.quote)}” <span class="${pick.verified ? 'hit' : 'miss'}">${pick.verified ? 'Exact quote' : 'Unverified quote'}</span></span>
      <span class="pick-why"><b>Savant:</b> ${esc(pick.why)}</span>
    </span>${icon('arrow')}</button>`;
}

function rankName(q) {
  return q.room ? `Room clue: ${esc(q.room)}` : `${methodTitle[q.method]} · ${esc(q.key)}`;
}

function sourceRoutes(c, sorted, limit, run) {
  const best = sorted[0];
  const own = sorted.filter(q => q.key === c.id);
  const others = sorted.some(q => q.key !== c.id);
  const note = own.map(q => q.rank === null ? `Semantic search put it outside the top ${limit}.` : `${methodTitle[q.method]} search ranked it #${number(q.rank)}.`).join(' ');
  let lead = '';
  if (others && best.rank && best.key !== c.id && own.every(q => !q.rank || q.rank > best.rank)) {
    lead = ` ${rankName(best)} ranked it #${number(best.rank)}.`;
  }
  const entry = c.pooled
    ? `A top-${run.depth} hit in any one of ${sorted.length} searches was enough to include the original.`
    : `None of the ${sorted.length} searches ranked the original in its top ${run.depth}.`;
  return `<p><b>For ${c.id} alone:</b> ${note}${lead}</p>
    <p><b>Recorded shortlist:</b> ${entry} The ${number(run.control.records)} records are the combined results, not a single ranking.</p>
    <details class="trace-ranks"><summary>Which searches found the source?</summary>
    <p class="caption">Each search ranked the same catalog without the loose text. Known ranks are listed in order.${own.some(q => q.method === 'semantic') ? ` Only the top ${limit} semantic results were saved. Unknown ranks are listed last.` : ''}</p>
    ${sorted.map(q => `<div class="trace-query"><div><strong>${rankName(q)}</strong><span>${esc(q.text)}</span></div>
      <div><strong>${q.rank ? `#${number(q.rank)}` : `Beyond ${limit}`}</strong><button class="quiet" data-inspect="${q.ids[0]}" aria-label="Inspect the top result for ${rankName(q)}">Top result ${icon('arrow')}</button></div></div>`).join('')}</details>`;
}

function comparison(c, tab, runs) {
  if (tab === 'sample') return `<p>These notes came from a separate museum field. We hid it on all ${number(runs.sample.full.records)} records. Neither run saw pictures or room clues.</p>
    <a class="quiet" href="#review/${c.id}">Review this note ${icon('arrow')}</a>`;
  const other = tab === 'results' ? 'fragments' : 'results';
  const room = runs.results.rooms.find(r => r.cases.some(x => x.id === c.id));
  const alt = runs[other].rooms.flatMap(r => r.cases).find(x => x.id === c.id);
  return `<details><summary>What changed with the room clue?</summary><p>${esc(room.note)}</p>
    <p class="caption">${experiment[other].title}: the full catalog ${alt.savant.exact ? 'matched' : 'missed'} the original. The shortlist ${alt.pooled ? 'included' : 'excluded'} it. These are separate recorded requests. We wrote the clues after seeing the first results.</p>
    <a class="quiet" href="#trace/${other}/${c.id}">Compare ${other === 'results' ? 'with clues' : 'without clues'} ${icon('arrow')}</a></details>`;
}

function moreStories(tab, c, runs) {
  return `<aside class="more-traces"><h2>Other cases</h2>${stories.filter(([t,id]) => tab !== t || c.id !== id).slice(0,4).map(([t,id,title]) => {
    const item = runs[t].rooms.flatMap(r => r.cases).find(x => x.id === id);
    return `<a href="#trace/${t}/${id}"><img loading="lazy" src="${frame(item.source.accession)}" alt=""><span>${esc(title)}</span>${icon('arrow')}</a>`;
  }).join('')}</aside>`;
}

export async function showTrace(target, route, runs, showDialog) {
  const {tab,id} = route;
  const run = runs[tab];
  const cases = run.rooms.flatMap(r => r.cases);
  const index = cases.findIndex(c => c.id === id);
  const c = cases[index];
  const root = document.createElement('div');
  root.className = 'trace';
  root.innerHTML = '<p role="status">Rebuilding the shortlist from local rankings…</p>';
  target.replaceChildren(root);
  let tape;
  try {
    tape = await loadTrace(run);
    if (!root.isConnected || target.hidden) return;
    if (!c || (route.step === 'depth' && (!route.depth || route.depth > tape.limit))) throw new Error('This recording has no such case or search depth.');
  } catch (error) {
    root.innerHTML = `<div class="trace-error"><h1>Could not open the replay</h1><p role="alert">${esc(error.message)} Use the ranking files and results from the same release.</p><a class="quiet" href="#${tab}">Return to results ${icon('arrow')}</a></div>`;
    return;
  }
  const total = run.full.records;
  const recorded = defaultMethod(run);
  const label = tab === 'sample' ? 'Note' : 'Label';
  const title = titleFor(tab, c);
  const state = {method:recorded, depth:tape.limit, solo:false, ...route};
  root.innerHTML = `${switcher(tab,c,runs)}
    <article class="trace-spread">
      <h1>${esc(title)}</h1>${sourceArt(c)}
      <div class="slip"><div class="stub">${label}<strong>${id.slice(1)}</strong></div><blockquote>${esc(c.fragment)}</blockquote></div>
      <section class="map-panel" aria-label="What Savant could read">
        <div class="options" role="group" aria-label="Compare the inputs">
          <button data-step="short">${methodTitle[recorded]} shortlist</button><button data-step="depth">Test depth</button><button data-step="full">Full catalog</button>
        </div>
        ${searchControls(run,c,tape.limit)}
        <div id="trace-metrics" aria-live="polite" aria-atomic="true"></div>
        <p id="trace-rule" class="caption"></p>
        <canvas id="trace-map" role="button" tabindex="0" aria-label="Inspect a catalog record. Press Enter for the museum source." aria-describedby="trace-metrics map-key"></canvas>
        <div id="map-key"><span>Gold records are included. The ring marks the original.</span><button class="quiet" data-inspect="${c.record}">Inspect ${icon('lookup-icon')}</button></div>
        <div id="trace-answer"></div>
      </section>
    </article>
    <div class="trace-foot"><section class="trace-analysis"><h2>How did search rank it?</h2><div id="trace-paths"></div>
      <details class="query-lab"></details>
      ${comparison(c,tab,runs)}
      <div class="proof-tools"><button class="quiet" data-case="${c.id}">Both answers ${icon('arrow')}</button>
        <button class="quiet" id="verify-runs">${icon('check')} Verify both runs locally</button>
        <button class="quiet" id="case-card">${icon('save')} Save case image</button></div>
      <p class="caption" id="case-status" role="status"></p>
      <p class="caption">Each mark is one record, in catalog order. Each recording used one text-only request. The local check verifies the files against one another, not who produced the answers or token counts.</p></section>
      ${moreStories(tab,c,runs)}</div>`;
  const sorted = paths(tape.queries, index, recorded);
  $('#trace-paths').innerHTML = sourceRoutes(c, sorted, tape.limit, run);
  queryLab(root.querySelector('.query-lab'), run, c, showDialog);
  const select = $('#trace-case');
  const controls = $('#depth-tools');
  const slider = $('#trace-depth');
  const jump = $('#trace-jump');
  const metrics = $('#trace-metrics');
  const rule = $('#trace-rule');
  const answer = $('#trace-answer');
  const canvas = $('#trace-map');
  const cache = {};
  let selection;
  const inspect = n => inspectRecord(showDialog,run,c,n,selection);
  const paint = recordMap(canvas,total,c.record,inspect);
  const poolFor = method => {
    if (!state.solo) return tape.pools[method];
    cache[method] ??= pool(paths(tape.queries,index,method,id), total);
    return cache[method];
  };
  function update() {
    const full = state.step === 'full';
    const simulate = state.step === 'depth';
    const depth = simulate ? state.depth : run.depth;
    const current = simulate ? poolFor(state.method) : tape.pools[recorded];
    const size = full ? total : current.sizes[depth-1];
    const has = n => full || included(current.first,depth,n);
    const available = has(c.record);
    selection = {has, name:full ? 'the full request' : simulate ? 'this test pool' : 'the recorded shortlist',
      pick:simulate ? null : full ? c.savant : c.control};
    for (const btn of root.querySelectorAll('[data-step]')) btn.setAttribute('aria-pressed',btn.dataset.step === state.step);
    controls.hidden = !simulate;
    metrics.innerHTML = `<strong>${number(size)} of ${number(total)} records</strong><span class="${available ? 'hit' : 'miss'}">${icon(available ? 'check' : 'close')} #${number(c.record)} ${available ? 'included' : 'missing'}</span>`;
    rule.textContent = full ? 'One text-only request, without a search cutoff.'
      : simulate ? 'Coverage test only. No new Savant request.'
      : `Top ${run.depth} per search · ${sorted.length} searches pooled, duplicates removed`;
    paint(has);
    if (simulate) {
      $('#trace-method').value = state.method;
      $('#trace-scope').value = state.solo ? 'solo' : 'pool';
      slider.value = String(depth);
      $('#trace-cutoff').textContent = String(depth);
      const first = current.first[c.record];
      const at = current.sizes[first-1];
      jump.textContent = first ? `First hit: ${first}` : `Max: ${tape.limit}`;
      jump.disabled = depth === (first || tape.limit);
      answer.innerHTML = `<p class="test-finding"><b>${first ? `The original first appears at depth ${first}, in a pool of ${number(at)} records.` : `The original is missing even at ${tape.limit} results per query.`}</b>
        ${state.solo ? 'Only this slip is used as a query.' : 'Any query can bring the original into the pool.'}</p>
        <p class="caption">The recorded scores do not change with this test.</p>`;
    } else answer.innerHTML = recordedAnswer(selection.pick,full ? run.full : run.control);
    history.replaceState(null,'',address(state));
  }
  select.addEventListener('change', () => { location.hash = select.value; });
  $('#trace-next').addEventListener('click', () => { location.hash = select.options[(select.selectedIndex+1) % select.length].value; });
  $('#case-card').addEventListener('click', event => saveCase(event.currentTarget,run,c,tab,experiment[tab].title));
  $('#trace-zoom').addEventListener('click', () => enlarge(showDialog,c.source.accession,c.source.title,c.source.title,
    `<button class="primary" data-action="dismiss">Back to replay</button>`));
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.step && button.dataset.step !== state.step) {
      state.step = button.dataset.step;
      update();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        canvas.animate([{filter:'brightness(1.45)'},{filter:'none'}], {duration:320, easing:'ease-out'});
      }
    }
    if (button.dataset.inspect) inspect(Number(button.dataset.inspect));
  });
  $('#trace-method').addEventListener('change', e => { state.method = e.target.value; update(); });
  $('#trace-scope').addEventListener('change', e => { state.solo = e.target.value === 'solo'; update(); });
  slider.addEventListener('input', () => { state.depth = slider.valueAsNumber; update(); });
  jump.addEventListener('click', () => {
    state.depth = poolFor(state.method).first[c.record] || tape.limit;
    update();
    slider.focus({preventScroll:true});
  });
  update();
}
