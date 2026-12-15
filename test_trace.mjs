import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { included, indexTrace, paths, pool } from './web/retrieval.js';
import { checkKeywordRanks, keywordIndex } from './web/bm25.js';
import { traceRoute } from './web/trace.js';
import { reconstruct, suppliedText, verify } from './web/proof.js';

const read = name => readFileSync(new URL(`web/${name}`, import.meta.url));
const fromJson = name => JSON.parse(read(name + '.json'));
const tapes = fromJson('traces');

test('a different query rescues an otherwise unreachable ID, without counting it twice', () => {
  const queries = [
    {key:'L01', method:'keyword', ids:[1,2,3], ranks:[3]},
    {key:'L02', method:'keyword', ids:[3,1,2], ranks:[1]},
    {key:'L01', method:'semantic', ids:[2,1,4], ranks:[null]},
  ];
  const all = pool(queries,4);
  assert.deepEqual(all.sizes,[3,3,4]);
  assert.equal(included(all.first,1,3),true);
  assert.equal(included(all.first,2,4),false);
  const solo = pool(paths(queries,0,'hybrid','L01'),4);
  assert.equal(included(solo.first,2,3),false);
  assert.equal(included(solo.first,3,3),true);
  assert.equal(paths(queries,0,'hybrid')[0].key,'L02');
  assert.equal(paths(queries,0,'semantic')[0].rank,null);
});

test('replay rejects swapped recordings, wrong cutoffs, duplicated candidates and changed shortlist order', () => {
  const run = fromJson('drawer');
  const tape = structuredClone(tapes.drawer);
  assert.throws(() => indexTrace(run, tapes.run), /recording/);
  const semantic = tape.queries.find(q => q.method === 'semantic' && q.ranks.includes(null));
  const i = semantic.ranks.indexOf(null);
  semantic.ranks[i] = 201;
  assert.throws(() => indexTrace(run,tape), /semantic cutoff/);
  semantic.ranks[i] = null;
  const first = semantic.ids[0];
  semantic.ids[0] = semantic.ids[1];
  assert.throws(() => indexTrace(run,tape), /candidates/);
  semantic.ids[0] = first;
  run.input.shortlist.reverse();
  assert.throws(() => indexTrace(run,tape), /shortlist/);
});

test('open-book queries handle ties, word folding, empty matches and irrelevant documents', async () => {
  const search = await keywordIndex(['ﬂower rose','Spring iris','Flower ROSE','rose iris']);
  assert.equal(search('and the she', 3, 2),null);
  assert.equal(search('unrelated', 3, 2),null);
  assert.deepEqual(search('FLOWER flower', 3, 2),{rank:2, ids:[1,3], shared:['flower'], positive:2});
  assert.deepEqual(search('iris', 3, 2),{rank:4, ids:[2,4], shared:[], positive:2});
  assert.deepEqual(search('IRIS rose', 3, 2),{rank:4, ids:[4,2], shared:['rose'], positive:4});
  assert.deepEqual(search('flower', 3, 3).ids, [1,3,2]);
});

test('the original query reproduces its redacted ranking; using an artist and subject is an open-book rescue', async () => {
  const rows = JSON.parse(gunzipSync(read('catalog.json.gz')));
  const run = fromJson('drawer');
  const cases = run.rooms[0].cases;
  const {documents} = reconstruct(rows,cases,true);
  const search = await keywordIndex(documents);
  const window = cases[5];
  const before = search(window.fragment,window.record,run.depth);
  const rescue = search('Bouts Annunciation Gabriel',window.record,run.depth);
  assert.equal(before.rank,802);
  assert.deepEqual(before.ids,tapes.drawer.queries[5].ids.slice(0,run.depth));
  assert.ok(!before.shared.includes('window'));
  assert.equal(rescue.ids[0],window.record);
  assert.deepEqual(rescue.shared,['annunciation','bouts','gabriel']);
});

test('a forged first result is caught even when the same records enter the request', async () => {
  const q = {method:'keyword',key:'L01',text:'FIRE',ids:[1,2,3],ranks:[1]};
  const rows = [{title:'House'}, {title:'Flames'}, {title:'Sea'}];
  const cases = [{id:'L01',record:1,top:'House'}];
  await assert.rejects(checkKeywordRanks(['river','ﬁre ﬁre','sea'],rows,cases,[q]), /BM25 search for L01/);
});

test('inspection omits the targeted text, not an unrelated catalog field', () => {
  const row = {title:'Hill',description:'Sun. Lost words. Evening.',note:'A different note.'};
  assert.equal(suppliedText(row,{fragment:'Lost words.'},false),'Hill | Sun. Evening. | A different note.');
  assert.equal(suppliedText(row,null,true),'Hill | Sun. Lost words. Evening.');
});

test('custom coverage URLs cannot claim another recording or semantic ranks in a gallery', () => {
  assert.deepEqual(traceRoute('#trace/sample/L06/hybrid/200/solo'),{tab:'sample',id:'L06',step:'depth',method:'hybrid',depth:200,solo:true});
  for (const route of ['#trace/results/L02/semantic/10','#trace/results/L02/full/20','#trace/sample/L06/keyword','#trace/sample/L01/hybrid/2/more']) {
    assert.equal(traceRoute(route),null);
  }
});

test('a real quote with a different proposed painting fails verification even if the totals match', async () => {
  const rows = JSON.parse(gunzipSync(read('catalog.json.gz')));
  const run = fromJson('drawer');
  const {queries} = indexTrace(run, tapes.drawer);
  const c = run.rooms[0].cases[5];
  c.control.accession = c.source.accession;
  await assert.rejects(verify(run, rows, true, queries), /L06: the proposed artwork differs/);
});

test('a clue added after the first recording can rescue a source without changing the fragment rank', () => {
  const hinted = fromJson('run'), plain = fromJson('ungrouped');
  const c = hinted.rooms[2].cases[2];
  const {queries, pools} = indexTrace(hinted, tapes.run);
  const solo = paths(queries, 8, 'keyword', c.id);
  assert.equal(solo[0].rank, 13990);
  assert.equal(c.rank, plain.rooms[2].cases[2].rank);
  assert.equal(pools.keyword.first[c.record], 1);
  assert.equal(included(indexTrace(plain, tapes.ungrouped).pools.keyword.first, 20, c.record), false);
  const late = hinted.rooms[0].cases[1].record;
  assert.equal(included(pools.keyword.first,73,late),false);
  assert.equal(included(pools.keyword.first,74,late),true);
});

test('the window is missing even in the deepest recorded search, not just its own results', () => {
  const run = fromJson('drawer');
  const {pools, limit} = indexTrace(run, tapes.drawer);
  const id = run.rooms[0].cases[5].record;
  assert.equal(pools.hybrid.sizes[run.depth-1],688);
  assert.equal(pools.hybrid.sizes[limit-1],5530);
  assert.equal(included(pools.hybrid.first,limit,id),false);
});

test('all three published pairs reproduce the full keyword rankings and exact request bytes', async () => {
  const rows = JSON.parse(gunzipSync(read('catalog.json.gz')));
  for (const name of ['run','ungrouped','drawer']) {
    const run = fromJson(name);
    const {queries} = indexTrace(run,tapes[name]);
    const [full, limited] = await verify(run, rows, name === 'drawer', queries);
    assert.equal(full.digest, tapes[name].full);
    assert.equal(limited.digest,tapes[name].control);
    assert.ok(limited.included < full.included);
  }
});
