import { digits } from './view.js';
import { requestBytes, sha256 } from './proof.js';
import { isStopWord } from './bm25.js';

const nonblank = s => typeof s === 'string' && s.trim();

export async function bindIdentifiers(ids, records, labels) {
  if (ids === undefined) return {};
  for (const [key, size] of [['records', records], ['labels', labels]]) {
    const list = ids?.[key];
    if (!Array.isArray(list) || list.length !== size || !list.every(nonblank) || new Set(list).size !== size) {
      throw new Error(`Each entry in ${key} needs a unique, nonblank ID.`);
    }
  }
  const bytes = new TextEncoder().encode(JSON.stringify([ids.records, ids.labels]));
  return { identifiers: {records:ids.records, labels:ids.labels}, identifiers_sha256: await sha256(bytes) };
}

// Use the same ungrouped prompt and field order the CLI sent, without copying its instructions.
export async function localArchive(file, run) {
  const { records, labels } = file;
  if (![records, labels].every(list => Array.isArray(list) && list.length && list.every(nonblank))) {
    throw new Error('Provide a catalog and loose notes with no empty text fields.');
  }
  if (labels.length > records.length) throw new Error('There are more notes than records. Each needs its own record.');
  if (file.notes && Object.keys(file.notes).length) throw new Error('For archives with packing notes, open the packet made by review.py.');
  // Reject oversized sheets before expanding the response schema or encoding the whole catalog.
  const limit = 25 * 1024 * 1024;
  const tooLarge = 'Selected text exceeds the 25 MiB request limit. Choose a shorter column or split the catalog.';
  const chars = values => values.reduce((n, value) => n + value.length, 0);
  if (chars(records) + 2 * chars(labels) + labels.length * 100 > limit) throw new Error(tooLarge);
  const ids = await bindIdentifiers(file.identifiers, records.length, labels.length);
  const cases = labels.map((fragment, i) => ({id:`L${digits(i+1)}`, fragment}));
  const slips = items => items.map(c => `${c.id}: ${c.fragment}`).join('\n');
  const sample = slips(run.rooms[0].cases);
  const actual = slips(cases);
  const {before, after} = run.input;
  const payload = structuredClone(run.input.payload);
  const schema = payload.response_format.json_schema.schema;
  const fields = schema.properties.L01;
  schema.properties = Object.fromEntries(cases.map(c => [c.id, fields]));
  schema.required = cases.map(c => c.id);
  const layout = {payload, before:before.replace(sample, () => actual), after:after.replace(sample, () => actual)};
  const body = requestBytes(layout, records.map((text, i) => `[${i+1}] ${text}`).join('\n'));
  if (body.length > limit) throw new Error(tooLarge);
  return { ...ids, records, cases, notes:{}, local:true, decisions:{}, drafts:{},
    request_sha256:await sha256(body), request_bytes:body.length };
}

export function withRecording(batch, recording, model) {
  if (!batch?.local) throw new Error('Open the matching local archive or its two CSV files before adding a recording.');
  if (recording.request_sha256 !== batch.request_sha256 || recording.request_bytes !== batch.request_bytes || recording.model !== model) {
    throw new Error('The recording does not match this full catalog, note order and model. Your review has not changed.');
  }
  const matches = recording.matches;
  if (!matches || Object.keys(matches).length !== batch.cases.length) throw new Error('The recording does not cover every note.');
  const cases = batch.cases.map(c => {
    const m = matches[c.id];
    if (!Number.isSafeInteger(m?.record) || typeof m.quote !== 'string' || typeof m.why !== 'string') {
      throw new Error(`Invalid answer for ${c.id}. Your review has not changed.`);
    }
    const {record, quote, why} = m;
    return { ...c, savant: {record, quote, why, offered:record >= 1 && record <= batch.records.length} };
  });
  return { ...batch, cases };
}

// A transparent local aid, not a Savant answer or the benchmark's retrieval engine.
export function indexWords(records, cases) {
  // Keep a printed quantity intact: a 3 cm plate is not evidence for 3,364 bags of mail.
  const tokens = text => text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+(?:(?<=\p{N})[.,]\p{N}+)*/gu) ?? [];
  // Scan the catalog once per collection, and keep only words that could help with a note.
  const postings = new Map();
  for (const {fragment} of cases) {
    for (const word of tokens(fragment)) if (!isStopWord(word) && !postings.has(word)) postings.set(word, []);
  }
  for (let id = 1; id <= records.length; id++) {
    for (const word of tokens(records[id-1])) {
      const hits = postings.get(word);
      if (!hits || hits.at(-1) === id) continue;
      hits.push(id);
      if (hits.length > records.length / 2) postings.delete(word);
    }
  }
  return fragment => {
    const scores = new Map();
    const weights = new Map();
    for (const word of tokens(fragment)) {
      const hits = postings.get(word);
      if (!hits?.length || weights.has(word)) continue;
      const weight = Math.log((1+records.length) / (1+hits.length));
      weights.set(word, weight);
      for (const id of hits) scores.set(id, (scores.get(id) ?? 0) + weight);
    }
    const best = [];
    for (const [id, score] of scores) {
      const last = best[4];
      if (last && (score < last.score || (score === last.score && id > last.id))) continue;
      best.push({id, score});
      best.sort((a,b) => b.score - a.score || a.id - b.id);
      if (best.length > 5) best.pop();
    }
    // Only the five visible suggestions need an explanation in the queue.
    for (const result of best) {
      const words = new Set(tokens(records[result.id-1]).filter(word => weights.has(word)));
      result.words = [...words].sort((a,b) => weights.get(b) - weights.get(a)).slice(0,4);
    }
    return best;
  };
}

// Do not turn a catalog cell or reviewer comment into a spreadsheet formula.
function csvCell(value) {
  let s = String(value);
  if (/^\s*[=+@\-＝＋－＠]|^[\t\r\n]/u.test(s)) s = "'" + s;
  return `"${s.replaceAll('"', '""')}"`;
}

export function linksCSV(batch) {
  const lines = ['note_id,status,record_id,note,comment'];
  batch.cases.forEach((c, i) => {
    const choice = batch.decisions[c.id];
    const id = choice?.record;
    const status = !choice ? 'pending' : id === null ? 'set aside' : 'linked';
    const target = id ? batch.identifiers?.records[id-1] ?? batch.accessions?.[id-1] ?? id : '';
    lines.push([batch.identifiers?.labels[i] ?? c.id, status, target, c.fragment, choice?.comment ?? ''].map(csvCell).join(','));
  });
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
