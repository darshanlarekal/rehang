import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPeers, coverageCSV, coverageRoute, distribution } from './web/peers.js';

test('a shared study preserves its method and cutoff, separate from model answer links', () => {
  assert.deepEqual(coverageRoute('#sample/coverage/semantic/200'), {method:'semantic', depth:200});
  assert.equal(coverageRoute('#sample/coverage/full/20'), null);
  assert.equal(coverageRoute('#trace/sample/L06/hybrid/20'), null);
});

test('the downloaded coverage table preserves unreachable notes and labels the first batch separately', () => {
  const run = {coverage:{keyword:{entry:[null]}, semantic:{entry:[5]}, hybrid:{entry:[5]}}};
  const data = {sample:[9],groups:[[14],[13]],coverage:{keyword:{entry:[[1],[null]]}, semantic:{entry:[[null],[null]]}, hybrid:{entry:[[1],[null]]}}};
  assert.deepEqual(coverageCSV(run,data,'semantic',5).trimEnd().split('\r\n').slice(1), [
    '1,1,9,,5,5,semantic,5,true', '2,1,14,1,,1,semantic,5,false', '3,1,13,,,,semantic,5,false',
  ]);
});

test('the reference is excluded; null is never included, while a depth tie is', () => {
  const entries = [[null, null], [1, 2], [null, 1], [3, 5]];
  assert.deepEqual(distribution(entries, 2, 1), {
    bins:[[0, 3], [2], [1]], included:3, median:0.5, below:2, same:1, above:1,
  });
  assert.deepEqual(distribution(entries.slice(0, 3), 1, 0), {
    bins:[[0], [1, 2], []], included:2, median:1, below:0, same:1, above:2,
  });
  assert.equal(distribution(entries, 5, 2).median, 1.5);
});

test('a stale or overlapping batch cannot be shown as independent evidence', () => {
  const curve = {sizes:[2,4]};
  const run = {revision:'rev', full:{records:10}, rooms:[{cases:[{record:8}, {record:4}]}], coverage:{keyword:curve,semantic:curve,hybrid:curve}};
  const ranks = {entry:[[1,2],[null,1]], total:[4,8]};
  const data = {revision:'rev', sample:[8,4], groups:[[1,2],[9,3]], coverage:{keyword:ranks,semantic:ranks,hybrid:ranks}};
  const invalidUnion = {...ranks,entry:[[1,2],[2,1]]};
  assert.throws(() => checkPeers(run, {...data, coverage:{...data.coverage, hybrid:invalidUnion}}), /do not match/);
  for (const changed of [{sample:[4,8]}, {revision:'old'}, {groups:[[1,4],[9,3]]}, {groups:[[1,2],[9,2]]},
    {groups:[[1,2],[9]]}, {groups:[[0,1],[9,3]]}, {coverage:{keyword:{entry:[[1,null],[1,3]], total:[4,8]}}}]) {
    assert.throws(() => checkPeers(run, {...data, ...changed}), /do not match/);
  }
});
