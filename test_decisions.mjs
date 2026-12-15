import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareDecisions, gradeTrial, validateDecisions } from './web/decisions.js';

const choice = (record, comment = '') => ({record, comment});
const archive = {
  request_sha256:'a'.repeat(64), identifiers_sha256:'b'.repeat(64),
  cases:Array.from({length:7}, (_,i) => ({id:`L0${i+1}`})),
  records:['A','B','C','D','E','F','G'],
  decisions:{L01:choice(1,'Mine'), L02:choice(2), L03:choice(null), L04:choice(4), L05:choice(null)}
};
const file = {request_sha256:archive.request_sha256, identifiers_sha256:archive.identifiers_sha256,
  decisions:{L01:choice(1,'Theirs'), L02:choice(4), L03:choice(null), L04:choice(null), L06:choice(6)}};

test('only reviewed pairs can disagree; different comments and shared deferrals are not mismatched links', () => {
  const other = validateDecisions(file, archive);
  const {counts, outcomes} = compareDecisions(archive, other);
  assert.deepEqual(outcomes, ['same','different','aside','different','yours','theirs','neither']);
  assert.deepEqual(counts, {same:1, different:2, aside:1, yours:1, theirs:1, neither:1});
  assert.deepEqual(archive.decisions.L01, choice(1,'Mine'));
  assert.deepEqual(archive.decisions.L02, choice(2));
  assert.equal(archive.decisions.L06, undefined);
  assert.deepEqual(other.L01, choice(1,'Theirs'));
});

test('text and external ID bindings must both match, including the absence of an ID column', () => {
  assert.throws(() => validateDecisions({...file, request_sha256:'c'.repeat(64)}, archive), /different archive/);
  for (const identifiers_sha256 of ['d'.repeat(64), undefined]) {
    assert.throws(() => validateDecisions({...file, identifiers_sha256}, archive), /different record or note IDs/);
  }
  assert.throws(() => validateDecisions(file, {...archive, identifiers_sha256:undefined}), /different record or note IDs/);
});

test('an invalid choice or duplicate target rejects the entire second review', () => {
  for (const decisions of [null, [], {L08:choice(1)}, {L01:choice(0)}, {L01:choice(8)}, {L01:choice('1')},
    {L01:choice(1,[])}, {L01:{comment:''}}, {L01:choice(3), L02:choice(3)}]) {
    assert.throws(() => validateDecisions({...file, decisions}, archive), /missing|Invalid/);
  }
});

// Checksums from Python's trial binding, independent of the browser serializer.
const trial = {...archive, local:true};
const key = {format:'rehang.answers.v1', request_sha256:archive.request_sha256, identifiers_sha256:archive.identifiers_sha256,
  answers:{L03:2,L01:1,L02:3,L04:4,L05:5,L06:6,L07:7},
  trial_sha256:'b6b5405f3fa59c89d90239e17c0aa0f50d08a24a363f5aeee57c1b8185d7aa6f'};

test('scoring a partial review reveals missed targets only for wrong links, never filling undecided notes', async () => {
  const saved = structuredClone(trial);
  assert.deepEqual(await gradeTrial(key, trial), {
    correct:2, wrong:[{i:1, chosen:2, original:3}], aside:2, pending:2
  });
  assert.deepEqual(trial, saved);
  assert.deepEqual(await gradeTrial(key, {...trial, decisions:{L05:choice(null)}}),
    {correct:0, wrong:[], aside:1, pending:6});
});

test('wrong archive, changed links, incomplete keys and unexported work cannot be scored', async () => {
  await assert.rejects(gradeTrial(key, archive), /archive.json/);
  await assert.rejects(gradeTrial(key, {...trial, changed:true}), /Export decisions/);
  await assert.rejects(gradeTrial(key, {...trial, decisions:{}}), /decisions.json/);
  for (const field of ['identifiers_sha256','request_sha256']) {
    await assert.rejects(gradeTrial({...key, [field]:'c'.repeat(64)}, trial), /different archive/);
  }
  const {L01, ...partial} = key.answers;
  for (const answers of [partial, {...key.answers,L02:L01}, {...partial,L01:8}, {...partial,L01:'1'}]) {
    await assert.rejects(gradeTrial({...key, answers}, trial), /distinct record/);
  }
  await assert.rejects(gradeTrial({...key, answers:{...key.answers,L02:2,L03:3}}, trial), /checksum/);
});

test('three-digit note numbers match the Python key even when file order is numerical', async () => {
  const cases = Array.from({length:101}, (_,i) => ({id:`L${String(i+1).padStart(2,'0')}`}));
  const answers = Object.fromEntries(cases.map(({id},i) => [id, i+1]));
  const trial_sha256 = 'b9b1cfdb4b884614cdaba69c4835e50b2a00d7c9d7a2fed7ee82a4067e6f1fe1';
  const result = await gradeTrial({...key, answers, trial_sha256},
    {...trial, cases, records:cases.map(c => c.id), decisions:{L100:choice(101)}});
  assert.deepEqual(result, {correct:0, wrong:[{i:99, chosen:101, original:100}], aside:0, pending:100});
});
