import { asset } from './view.js';

let tapes;
const checked = new WeakMap();

export async function loadTrace(run) {
  if (checked.has(run)) return checked.get(run);
  tapes ??= fetch(asset('traces.json')).then(response => {
    if (!response.ok) throw new Error('Search data unavailable.');
    return response.json();
  }).catch(error => { tapes = null; throw error; });
  const data = Object.values(await tapes).find(t => t.full === run.full.request_sha256);
  const index = indexTrace(run, data);
  checked.set(run, index);
  return index;
}

// The search ranks are evidence of availability, never new model answers.
export const defaultMethod = run => run.coverage.hybrid ? 'hybrid' : 'keyword';
export const methodTitle = { keyword:'Keyword', semantic:'Semantic', hybrid:'Hybrid' };

// The first depth at which an ID appears in ANY eligible query determines membership.
// Store zero for never seen. The index uses the same one-based numbers as the prompt.
export function pool(queries, count) {
  const first = new Uint16Array(count + 1);
  const sizes = [];
  let size = 0;
  for (let d = 0; d < queries[0].ids.length; d++) {
    for (const q of queries) {
      const id = q.ids[d];
      if (!first[id]) {
        first[id] = d + 1;
        size++;
      }
    }
    sizes.push(size);
  }
  return { first, sizes };
}

export function included(first, depth, id) {
  return first[id] > 0 && first[id] <= depth;
}

export function paths(queries, index, method, only) {
  return queries.filter(q => (method === 'hybrid' || q.method === method) && (!only || q.key === only))
    .map(q => ({ ...q, rank:q.ranks[index] }))
    .sort((a,b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}

// Check the tape against the same results that supply the images and verdicts. A stale
// static asset must never put a record in a request that didn't actually contain it.
export function indexTrace(run, tape) {
  const check = (ok, reason) => { if (!ok) throw new Error(`Search replay mismatch: ${reason}.`); };
  check(tape?.full === run.full.request_sha256 && tape.control === run.control.request_sha256, 'recording IDs');
  const cases = run.rooms.flatMap(r => r.cases);
  const expected = cases.map(c => ({key:c.id, method:'keyword', text:c.fragment}));
  if (run.coverage.semantic) {
    expected.push(...expected.map(q => ({...q, method:'semantic'})));
  } else {
    for (const room of run.rooms) {
      if (room.note) expected.push({key:room.cases.map(c => c.id).join(', '), method:'keyword', text:room.note, room:room.name});
    }
  }
  const count = run.full.records;
  const limit = run.coverage.keyword.sizes.length;
  check(tape.queries?.length === expected.length, 'query count');
  const queries = expected.map((descriptor, i) => {
    const q = tape.queries[i];
    const {key, method} = descriptor;
    check(q?.key === key && q.method === method && q.ranks.length === cases.length, 'query order');
    check(q.ids.length === limit && new Set(q.ids).size === limit && q.ids.every(id => Number.isInteger(id) && id > 0 && id <= count), `${key} candidates`);
    const used = new Set();
    cases.forEach((c, j) => {
      const position = q.ids.indexOf(c.record) + 1;
      const rank = q.ranks[j];
      if (position) check(rank === position, `${key} rank of ${c.id}`);
      else if (method === 'semantic') check(rank === null, `${key} semantic cutoff`);
      else check(Number.isInteger(rank) && rank > limit && rank <= count, `${key} keyword cutoff`);
      if (method === 'keyword') {
        check(!used.has(rank), `${key} repeated rank`);
        used.add(rank);
        if (key === c.id) check(rank === c.rank, `${key} source rank`);
      }
    });
    return {...descriptor, ids:q.ids, ranks:q.ranks};
  });
  const pools = {};
  for (const [method, recorded] of Object.entries(run.coverage)) {
    const p = pool(queries.filter(q => method === 'hybrid' || q.method === method), count);
    check(p.sizes.length === recorded.sizes.length && p.sizes.every((size, d) => size === recorded.sizes[d]), `${method} pool sizes`);
    check(cases.every((c, j) => (p.first[c.record] || null) === recorded.entry[j]), `${method} entries`);
    pools[method] = p;
  }
  const actual = pools[defaultMethod(run)];
  const ids = run.input.shortlist;
  check(actual.sizes[run.depth-1] === run.control.records && ids.length === run.control.records
    && ids.every((id, i) => (!i || ids[i-1] < id) && included(actual.first, run.depth, id)), 'recorded shortlist');
  check(cases.every(c => included(actual.first, run.depth, c.record) === c.pooled), 'source availability');
  return {queries, pools, limit};
}
