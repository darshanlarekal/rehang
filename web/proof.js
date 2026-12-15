import { catalog, recordText } from './catalog.js';
import { checkKeywordRanks } from './bm25.js';
import { loadTrace } from './retrieval.js';
import { download, esc, icon, number } from './view.js';

function requireMatch(condition, message) {
  if (!condition) throw new Error(message);
}

// The replay inspector and the request verifier must show exactly the same text.
export function suppliedText(row, item, heldOut) {
  const description = item && !heldOut
    ? row.description.replaceAll(item.fragment, '').replaceAll('  ', ' ').replaceAll(' ”', '”').trim()
    : row.description;
  return recordText(row, description, heldOut ? '' : row.note);
}

// Recover the answer key from the museum fields, not the recorded scores.
export function reconstruct(rows, cases, heldOut) {
  const byAccession = new Map(cases.map(c => [c.source.accession, c]));
  const answers = new Map();
  const documents = rows.map((row, index) => {
    const item = byAccession.get(row.accession);
    if (item) {
      const found = heldOut ? row.note === item.fragment : row.description.includes(item.fragment);
      requireMatch(found && item.record === index + 1 && !answers.has(item.id)
        && Object.keys(row).every(key => item.source[key] === row[key]), `${item.id}: the original museum field does not match.`);
      answers.set(item.id, index + 1);
    }
    return suppliedText(row, item, heldOut);
  });
  requireMatch(answers.size === cases.length, 'The catalog is missing a source.');
  return { documents, answers };
}

export function requestBytes({payload, before, after}, text) {
  const [system, user] = payload.messages;
  return new TextEncoder().encode(JSON.stringify({ ...payload, messages: [system, { ...user, content: before + text + after }] }));
}

export async function sha256(body) {
  if (!crypto.subtle) throw new Error('Use HTTPS, localhost or the offline file for SHA-256 checks.');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function checkRequest(input, docs, rows, answers, cases, receipt, limited) {
  const label = limited ? 'Shortlist' : 'Full catalog';
  const ids = limited ? new Set(input.shortlist) : null;
  const offered = i => Number.isInteger(i) && i > 0 && i <= docs.length && (!ids || ids.has(i));
  const count = ids ? ids.size : docs.length;
  requireMatch(count === receipt.records && (!ids || (count === input.shortlist.length && input.shortlist.every(offered))), `${label}: unexpected record IDs.`);
  const lines = ids ? input.shortlist.map(i => `[${i}] ${docs[i-1]}`) : docs.map((text, i) => `[${i+1}] ${text}`);
  const text = lines.join('\n');
  const { payload, before, after } = input;
  let correct = 0, verified = 0, included = 0;
  for (const item of cases) {
    const { id, fragment } = item;
    const slip = `${id}: ${fragment}`;
    requireMatch(before.includes(slip) && after.includes(slip) && !text.includes(fragment), `${id}: the fragment is missing or was left in the catalog.`);
    const answer = answers.get(id);
    const pick = limited ? item.control : item.savant;
    const quote = pick.quote.trim();
    const row = offered(pick.record) ? rows[pick.record-1] : null;
    requireMatch(pick.title === (row?.title ?? null) && pick.accession === (row?.accession ?? null),
      `${label}, ${id}: the proposed artwork differs from the referenced record.`);
    const match = !!row && pick.record === answer;
    const literal = !!row && !!quote && docs[pick.record-1].includes(quote);
    requireMatch(pick.exact === match && pick.verified === literal && (!limited || item.pooled === offered(answer)), `${label}, ${id}: the published verdict differs from the catalog.`);
    correct += Number(match);
    verified += Number(literal);
    included += Number(offered(answer));
  }
  const body = requestBytes(input, text);
  const digest = await sha256(body);
  requireMatch(digest === receipt.request_sha256 && body.length === receipt.request_bytes, `${label}: the reconstructed bytes do not match the request receipt.`);
  requireMatch(receipt.model === payload.model && receipt.correct === correct && receipt.verified === verified && receipt.in_context === included, `${label}: model or totals do not match the recording.`);
  return { label, body, digest, count, included, correct, verified };
}

export async function verify(run, rows, heldOut, queries) {
  const cases = run.rooms.flatMap(room => room.cases);
  const { documents, answers } = reconstruct(rows, cases, heldOut);
  const full = await checkRequest(run.input, documents, rows, answers, cases, run.full, false);
  const control = await checkRequest(run.input, documents, rows, answers, cases, run.control, true);
  await checkKeywordRanks(documents, rows, cases, queries);
  return [full, control];
}

export async function showProof(target, run, heldOut) {
  if (!crypto.subtle) {
    target.textContent = 'SHA-256 needs HTTPS, localhost or the standalone offline file. Open one of those versions to check the requests.';
    return;
  }
  try {
    const [rows, {queries}] = await Promise.all([catalog(), loadTrace(run)]);
    if (!target.isConnected) return;
    const keywords = queries.filter(q => q.method === 'keyword').length;
    target.textContent = `Rebuilding both requests and ${keywords} keyword searches across ${number(rows.length)} records…`;
    const reports = await verify(run, rows, heldOut, queries);
    if (!target.isConnected) return;
    const total = reports[0].included;
    target.innerHTML = `<p class="proof-ok hit">${icon('check')} Both request hashes and all ${2 * total} verdicts match.</p>
      <p>Rebuilt here from the museum catalog. None of the ${total} loose texts appeared verbatim in the records Savant read.</p>
      ${reports.map((r, i) => `<section class="proof-row"><h3>${r.label}</h3>
        <p>${number(r.count)} records · ${r.included} originals present · ${r.correct} correct IDs · ${r.verified} verbatim quotes</p>
        <details><summary>SHA-256 and request file</summary><code>${r.digest}</code>
          <button class="quiet" data-body="${i}">${icon('save')} Save exact JSON (${number(r.body.length)} bytes)</button></details></section>`).join('')}
      <details><summary>Read Savant’s instructions</summary><p class="catalog-text">${esc(run.input.payload.messages[0].content)}</p></details>
      <p class="caption">Recomputed all ${keywords} BM25 searches and matched every top-200 ID, original’s rank and pooled shortlist.${heldOut ? ' Semantic ranks came from the saved BGE run; the browser did not rerun that model.' : ''} This checks the files against one another, not the provider’s identity. No API request was sent.</p>`;
    for (const button of target.querySelectorAll('[data-body]')) {
      const r = reports[button.dataset.body];
      button.addEventListener('click', () => download(new Blob([r.body], {type:'application/json'}), `rehang-${r.digest.slice(0, 10)}.request.json`));
    }
  } catch (error) {
    target.className = 'miss';
    target.textContent = `Check failed: ${error.message} Use the catalog and results from the same release, then try again.`;
  }
}
