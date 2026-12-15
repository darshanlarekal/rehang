import { asset, digits, download, esc, icon, link, number, sourceURL } from './view.js';
import { catalog, recordText } from './catalog.js';
import { methodTitle } from './retrieval.js';

export function coverageRoute(hash) {
  if (hash === '#sample/coverage') return {};
  const match = /^#sample\/coverage\/(keyword|semantic|hybrid)\/(\d{1,3})$/.exec(hash);
  return match ? {method:match[1], depth:Number(match[2])} : null;
}

// Numeric record positions match the replay. These are first hits in the combined
// pool for each batch, not ranks from a note's own query or predicted links.
export function coverageCSV(run, study, method, depth) {
  const lines = ['batch,note,record,keyword_first,semantic_first,hybrid_first,method,depth,present'];
  for (let b = 0; b <= study.groups.length; b++) {
    const ids = b ? study.groups[b-1] : study.sample;
    const entry = key => b ? study.coverage[key].entry[b-1] : run.coverage[key].entry;
    const keyword = entry('keyword'), semantic = entry('semantic'), hybrid = entry('hybrid');
    const selected = entry(method);
    for (let i = 0; i < ids.length; i++) {
      const present = selected[i] !== null && selected[i] <= depth;
      lines.push([b+1, i+1, ids[i], keyword[i], semantic[i], hybrid[i], method, depth, present].join(','));
    }
  }
  return lines.join('\r\n') + '\r\n';
}

// A batch contributes one observation. The recorded batch is the reference, not a peer.
export function distribution(entries, depth, reference) {
  const bins = Array.from({length:entries[0].length + 1}, () => []);
  let below = 0, included = 0;
  entries.forEach((row, i) => {
    let n = 0;
    for (const rank of row) if (rank !== null && rank <= depth) n++;
    bins[n].push(i);
    if (n < reference) below++;
    included += n;
  });
  const size = entries.length;
  const middle = pos => {
    for (let i = 0; i < bins.length; i++) {
      pos -= bins[i].length;
      if (pos < 0) return i;
    }
  };
  const median = (middle(Math.floor((size-1)/2)) + middle(Math.floor(size/2))) / 2;
  return {bins, included, median, below, same:bins[reference].length, above:size-below-bins[reference].length};
}

export function checkPeers(run, study) {
  const cases = run.rooms[0].cases;
  const width = cases.length;
  const fail = () => { throw new Error('The comparison batches do not match this archive.'); };
  if (study.revision !== run.revision || !study.groups.length || study.sample.length !== width
      || cases.some((c, i) => c.record !== study.sample[i])) fail();
  const used = new Set(study.sample);
  for (const ids of study.groups) {
    if (ids.length !== width) fail();
    for (const id of ids) {
      if (used.has(id) || !Number.isInteger(id) || id < 1 || id > run.full.records) fail();
      used.add(id);
    }
  }
  for (const [method, recorded] of Object.entries(run.coverage)) {
    const series = study.coverage[method];
    const limit = recorded.sizes.length;
    if (series.total.length !== limit || series.entry.length !== study.groups.length
        || series.entry.some(row => row.length !== width || row.some(rank => rank !== null
          && (!Number.isInteger(rank) || rank < 1 || rank > limit)))) fail();
  }
  const {keyword, semantic, hybrid} = study.coverage;
  for (let b = 0; b < study.groups.length; b++) {
    for (let i = 0; i < width; i++) {
      const first = Math.min(keyword.entry[b][i] ?? Infinity, semantic.entry[b][i] ?? Infinity);
      if ((hybrid.entry[b][i] ?? Infinity) !== first) fail();
    }
  }
  return study;
}

let pending;
function load(run) {
  pending ??= fetch(asset('peers.json')).then(async response => {
    if (!response.ok) throw new Error('The comparison batches could not be loaded.');
    return checkPeers(run, await response.json());
  }).catch(error => { pending = undefined; throw error; });
  return pending;
}

function plot(bins, reference) {
  const peak = Math.max(...bins.map(group => group.length));
  const pos = reference*20 + 10;
  const bars = bins.map((group, i) => {
    const h = group.length * 95 / peak;
    return `<rect x="${i*20+3}" y="${105-h}" width="14" height="${h}"><title>${i} sources: ${group.length} batches</title></rect>`;
  });
  return `<svg viewBox="0 0 ${bins.length*20} 116" preserveAspectRatio="none" aria-hidden="true">
    ${bars.join('')}<path d="M${pos} 6V106"/><path class="pointer" d="M${pos-6} 115l6-8 6 8z"/>
    </svg><div class="bin-ticks" aria-hidden="true">${bins.map((_, i) => `<span>${i%5 ? '' : i}</span>`).join('')}</div>
    <figcaption class="caption">Originals present out of ${bins.length-1}. Taller bars mean more batches. The gold line marks our sample.</figcaption>`;
}

async function inspectBatches(showDialog, study, bins, method, depth) {
  const filters = bins.map((group, i) => group.length
    ? `<option value="${i}">${i} present · ${group.length} ${group.length === 1 ? 'batch' : 'batches'}</option>` : '').join('');
  showDialog('The other batches', `<p>${methodTitle[method]} · Top ${depth} per search. No Savant answers for these notes.</p>
    <div class="peer-filters"><label>Coverage <select id="peer-count"><option value="">All ${study.groups.length} batches</option>${filters}</select></label>
      <label>Batch <select id="peer-batch"></select></label></div>
    <p id="peer-status" class="caption" role="status">Opening the museum catalog…</p>
    <div id="peer-items"></div>
    <button class="quiet" data-action="dismiss">Back to the comparison</button>`, 'evidence');
  const items = document.getElementById('peer-items');
  const status = document.getElementById('peer-status');
  const counts = document.getElementById('peer-count');
  const batches = document.getElementById('peer-batch');
  const series = study.coverage[method];
  const present = rank => rank !== null && rank <= depth;
  let rows;
  function display() {
    if (!rows) return;
    const i = Number(batches.value);
    const entry = series.entry[i];
    status.textContent = `${entry.filter(present).length} of ${entry.length} originals present. Open a note for its original record without the note field.`;
    items.innerHTML = study.groups[i].map((id, j) => {
      const rank = entry[j];
      const row = rows[id-1];
      const first = rank === null ? `Still missing at top ${series.total.length}` : `First available at top ${rank}`;
      return `<details><summary><span class="${present(rank) ? 'hit' : 'miss'}">${present(rank) ? 'Present' : 'Missing'}</span> ${esc(row.note)}</summary>
        <p class="caption">${first} · Record #${number(id)} · ${link(sourceURL(row.accession),row.accession)}</p>
        <p>${esc(recordText(row, row.description))}</p></details>`;
    }).join('');
  }
  function choose() {
    const options = counts.value === '' ? study.groups.keys() : bins[Number(counts.value)];
    batches.innerHTML = Array.from(options, i => `<option value="${i}">${digits(i+2)} · ${series.entry[i].filter(present).length}/${study.sample.length}</option>`).join('');
    display();
  }
  counts.addEventListener('change', choose);
  batches.addEventListener('change', display);
  choose();
  try { rows = await catalog(); }
  catch (error) { status.textContent = `Could not open the museum catalog. ${error.message}`; return; }
  if (items.isConnected) display();
}

export function peerStudy(root, run, showDialog) {
  const n = run.rooms[0].cases.length;
  let study, method, depth, reference, bins;
  function draw() {
    const curve = study.coverage[method];
    const stats = distribution(curve.entry, depth, reference);
    bins = stats.bins;
    const peers = study.groups.length;
    const average = number(Math.round(curve.total[depth-1]/peers));
    root.querySelector('figure').innerHTML = plot(bins, reference);
    root.querySelector('.peer-counts').innerHTML = `
      <h3>${reference}/${n} here. Median elsewhere: ${stats.median}/${n}.</h3>
      <p>Of ${peers} other batches, ${stats.below} had fewer originals in the pool, ${stats.same} tied and ${stats.above} had more.</p>
      <p class="caption">${methodTitle[method]} · Top ${depth} per search. Pools averaged ${average} records and left out ${number(n*peers - stats.included)} of ${number(n*peers)} originals in total. ${bins[n].length} of ${peers} pools contained all ${n}.</p>`;
  }
  load(run).then(data => {
    if (!root.isConnected) return;
    study = data;
    const total = n*(data.groups.length+1) + data.remainder;
    root.innerHTML = `<h2>Was our sample typical?</h2>
      <div class="peer-grid"><figure></figure><div><div class="peer-counts" aria-live="polite"></div>
        <div class="proof-tools"><button class="quiet" id="browse-peers">Browse batches ${icon('arrow')}</button>
        <button class="quiet" id="peer-export">${icon('save')} Coverage CSV</button></div></div></div>
      <p class="caption">We split all ${number(total)} eligible notes into batches of ${n} in the same hash order. Only the first went to Savant. ${data.remainder ? `The last ${data.remainder} did not fill a batch. ` : ''}These comparisons measure what search could supply, not what Savant would get right.</p>`;
    root.querySelector('#browse-peers').addEventListener('click', () => inspectBatches(showDialog, study, bins, method, depth));
    root.querySelector('#peer-export').addEventListener('click', () => {
      const file = new Blob([coverageCSV(run, study, method, depth)], {type:'text/csv;charset=utf-8'});
      download(file, `rehang-coverage-${method}-${depth}.csv`);
    });
    draw();
  }).catch(error => { root.textContent = error.message; });
  return (key, cutoff, available) => {
    method = key;
    depth = cutoff;
    reference = available;
    if (study) draw();
  };
}
