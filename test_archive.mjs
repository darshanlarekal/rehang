import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { parseSheet, columns } from './web/sheets.js';
import { indexWords, linksCSV, localArchive, withRecording } from './web/archive.js';
import { recordText } from './web/catalog.js';
import { verify } from './web/proof.js';

const read = name => readFileSync(new URL(name, import.meta.url));
const run = JSON.parse(read('web/drawer.json'));

test('preserves leading zeros, newlines and quoted delimiters; excludes unselected metadata', () => {
  const csv = '\uFEFFid,description,owner\r\n0007,"A river, a ""blue"" hill\r\nnear Paris",Private\r\n\r\n青,Moon,\r\n';
  assert.deepEqual(columns(parseSheet(csv), 0, 1), {ids:['0007','青'], values:['A river, a "blue" hill\r\nnear Paris','Moon']});
  assert.deepEqual(parseSheet('id\tnote\nA\t"one\ttwo"').rows, [['A','one\ttwo']]);
  assert.deepEqual(parseSheet('"key,old";text\nQ;"a;b"').rows, [['Q','a;b']]);
});

test('rejects damaged rows and ambiguous mappings instead of shifting identifiers', () => {
  for (const input of ['a,b\n1', 'a,b\n1,2,3', 'a,a\n1,2', 'a,b\n1,"two', 'a,b\n"one"x,two', 'a,b\n""']) {
    assert.throws(() => parseSheet(input), /row|header|quote/i);
  }
  for (const rows of ['A,one\nA,two', ',unknown', 'A, ']) {
    assert.throws(() => columns(parseSheet('id,text\n' + rows), 0, 1), /ID|text/);
  }
  assert.throws(() => columns(parseSheet('id,text\nA,one'), 1, 1), /different columns/);
});

test('private accession swaps change the decision binding but not the text sent to Savant', async () => {
  const file = {records:['same','same'], labels:['confusing $& fragment'], identifiers:{records:['A','B'], labels:['01']}};
  const a = await localArchive(file, run);
  const b = await localArchive({...file, identifiers:{records:['B','A'], labels:['01']}}, run);
  assert.equal(a.request_sha256, b.request_sha256);
  assert.notEqual(a.identifiers_sha256, b.identifiers_sha256);
  await assert.rejects(localArchive({...file, identifiers:{records:['A','A'], labels:['01']}}, run), /unique/);
  await assert.rejects(localArchive({...file, labels:['one','two','three']}, run), /more notes/);
});

test('a common article alone cannot drown out an uncommon word or suggest a spurious match', () => {
  const records = ['the bright blue sea','the sea','a statue','the statue'];
  const matches = indexWords(records,[{fragment:'the blue'}, {fragment:'the'}]);
  assert.deepEqual(matches('the blue').map(m => m.id), [1]);
  assert.deepEqual(matches('the'), []);
});

test('terse catalog fields do not turn rare articles or pieces of printed quantities into evidence', () => {
  const records = ['a plate, 3 cm', 'the red stamp', 'box 364', 'cargo: 3,364', '12.5 cm', 'ink 12', 'row 5'];
  const note = 'The liner carried a cargo of 3,364 sacks.';
  const matches = indexWords(records, [note, '12.5', 'a', '3'].map(fragment => ({fragment})));
  assert.deepEqual(matches(note).map(m => [m.id, m.words]), [[4, ['cargo', '3,364']]]);
  assert.deepEqual(matches('12.5').map(m => m.id), [5]);
  assert.deepEqual(matches('3').map(m => m.id), [1]);
  assert.deepEqual(matches('a'), []);
});

test('word evidence counts distinct records once per term, breaking ties by catalog order', () => {
  const records = ['moon','図','garden','moon','図 図 図','garden garden','sea','sunset','sunrise'];
  const find = indexWords(records,[{fragment:'図 garden moon'}, {fragment:'moon'}]);
  assert.deepEqual(find('図 garden moon').map(m => [m.id,m.words]), [[1,['moon']],[2,['図']],[3,['garden']],[4,['moon']],[5,['図']]]);
  assert.deepEqual(find('moon').map(m => m.id),[1,4]);
  assert.deepEqual(find('図 garden moon moon').map(m => m.id),[1,2,3,4,5]);
});

test('CSV quotes comments and neutralizes formulas; pending suggestions never become links', () => {
  const batch = {cases:[{id:'L01',fragment:'a, b'}, {id:'L02',fragment:'=A1'}, {id:'L03',fragment:'c',savant:{record:1}}],
    identifiers:{records:['001','002','003'],labels:['D1','D2','D3']},
    decisions:{L01:{record:2,comment:'"Yes"\nConfirmed'}, L02:{record:null,comment:' +1'}}};
  assert.deepEqual(parseSheet(linksCSV(batch)).rows, [
    ['D1','linked','002','a, b','"Yes"\nConfirmed'], ['D2','set aside','',"'=A1","' +1"], ['D3','pending','','c','']
  ]);
});

test('the evidence checker catches a missing note even when the museum totals have not changed', async () => {
  const rows = JSON.parse(gunzipSync(read('web/catalog.json.gz')));
  const input = {...run.input, after:run.input.after.replace(run.rooms[0].cases[0].fragment, '')};
  const queries = JSON.parse(read('web/traces.json')).drawer.queries;
  await assert.rejects(verify({...run, input}, rows, true, queries), /L01: the fragment is missing/);
});

test('only the exact full catalog recording attaches, without overwriting a human choice', async () => {
  const rows = JSON.parse(gunzipSync(read('web/catalog.json.gz')));
  const input = {records:rows.map(r => recordText(r, r.description)), labels:run.rooms[0].cases.map(c => c.fragment)};
  const batch = await localArchive(input, run);
  const recording = JSON.parse(read('drawer/recording.json'));
  batch.decisions.L01 = {record:null,comment:'Uncertain'};
  const restored = withRecording(batch, recording, run.full.model);
  assert.equal(restored.cases[0].savant.record, recording.matches.L01.record);
  assert.equal(restored.decisions.L01.record, null);
  assert.throws(() => withRecording(batch, JSON.parse(read('drawer/control.json')), run.full.model), /does not match/);
  assert.throws(() => withRecording(batch, {...recording, matches:{}}, run.full.model), /every note/);
});
