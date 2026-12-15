// Independent browser replay of retrieval.py. The only non-lowercase Unicode folds
// in the pinned catalog are sharp S, final sigma and the two typographic ligatures.
const folded = { 'ß':'ss', 'ς':'σ', 'ﬁ':'fi', 'ﬂ':'fl' };
const stop = new Set(`a an and are as at be been but by for from had has have he her here him his i in
into is it its may of on or she so that the their them they this these those to was were when which
while who whom whose with would`.split(/\s+/));

export const isStopWord = word => stop.has(word);

function words(text) {
  const normalized = text.toLowerCase().replace(/[ßςﬁﬂ]/gu, char => folded[char]);
  return normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
}

function terms(text) {
  return [...new Set(words(text).filter(w => !isStopWord(w)))].sort();
}

// The fixed audit only needs words that appear in its queries. In open-book mode
// the next query is unknown, so build a full index once, on the first submission.
async function ranker(documents, vocabulary) {
  const postings = vocabulary ?? new Map();
  const n = documents.length;
  const norm = new Float64Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) {
    for (const word of words(documents[i])) {
      if (isStopWord(word)) continue;
      norm[i]++;
      let matches = postings.get(word);
      if (!matches) {
        if (vocabulary) continue;
        matches = [];
        postings.set(word, matches);
      }
      // A posting alternates document index and frequency.
      const end = matches.length;
      if (end && matches[end-2] === i) matches[end-1]++;
      else matches.push(i, 1);
    }
    total += norm[i];
    if (i % 512 === 511 && globalThis.scheduler?.yield) await scheduler.yield();
  }
  const avg = total/n || 1;
  const k1 = 1.5, b = .75;
  for (let i = 0; i < n; i++) norm[i] = k1 * (1-b + b*norm[i]/avg);
  const scores = new Float64Array(n);
  const order = Array.from({length:n}, (_, i) => i);
  return (query, source) => {
    scores.fill(0);
    const shared = [];
    for (const word of query) {
      const hits = postings.get(word);
      if (!hits) continue;
      const count = hits.length/2;
      const idf = Math.log1p((n-count+.5) / (count+.5));
      for (let j = 0; j < hits.length; j+=2) {
        const i = hits[j], tf = hits[j+1];
        scores[i] += idf * tf * (k1+1) / (tf+norm[i]);
        if (i+1 === source) shared.push(word);
      }
    }
    // Python's stable sort breaks ties by the original request order, not the previous query.
    order.sort((a,b) => scores[b]-scores[a] || a-b);
    return {order, scores, shared};
  };
}

export async function keywordIndex(documents) {
  const rank = await ranker(documents);
  return (text, source, depth) => {
    const {order, scores, shared} = rank(terms(text), source);
    if (!scores[order[0]]) return null;
    const cutoff = order.findIndex(i => scores[i] === 0);
    const ids = order.slice(0, depth).map(i => i+1);
    return {rank:order.indexOf(source-1)+1, ids, shared, positive:cutoff === -1 ? order.length : cutoff};
  };
}

export async function checkKeywordRanks(documents, rows, cases, queries) {
  const vocabulary = new Map();
  const searches = [];
  for (const query of queries) {
    if (query.method !== 'keyword') continue;
    const tokens = terms(query.text);
    searches.push({query, tokens});
    for (const word of tokens) if (!vocabulary.has(word)) vocabulary.set(word, []);
  }
  const rank = await ranker(documents, vocabulary);
  for (const {query, tokens} of searches) {
    const {order} = rank(tokens);
    const self = cases.find(c => c.id === query.key);
    if (query.ids.some((id, i) => order[i]+1 !== id)
        || cases.some((c, i) => order[query.ranks[i]-1]+1 !== c.record)
        || (self && rows[order[0]].title !== self.top)) {
      throw new Error(`BM25 search for ${query.key} differs from the saved ranking.`);
    }
  }
}
