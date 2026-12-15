import { sha256 } from './proof.js';

// Both restored decisions and read-only comparisons use the archive's internal IDs.
export function validateDecisions(file, archive) {
  if (file.request_sha256 !== archive.request_sha256) throw new Error('These decisions belong to a different archive. Open its review packet first.');
  if (file.identifiers_sha256 !== archive.identifiers_sha256) throw new Error('These decisions use different record or note IDs. Open the matching archive first.');
  const choices = file.decisions;
  if (!choices || typeof choices !== 'object' || Array.isArray(choices)) throw new Error('This file is missing its decisions.');
  const ids = new Set(archive.cases.map(c => c.id));
  const used = new Set();
  for (const [id, value] of Object.entries(choices)) {
    const target = value?.record;
    if (!ids.has(id) || typeof value?.comment !== 'string' || (target !== null
        && (!Number.isInteger(target) || target < 1 || target > archive.records.length || used.has(target)))) {
      throw new Error('Invalid decision or duplicate record. The current review has not changed.');
    }
    if (target !== null) used.add(target);
  }
  return choices;
}

// A missing decision is not a vote to set a note aside. Comments never count as links.
export function compareDecisions(archive, other) {
  const counts = { same:0, different:0, aside:0, neither:0, yours:0, theirs:0 };
  const outcomes = archive.cases.map(({id}) => {
    const a = archive.decisions[id], b = other[id];
    let outcome;
    if (!a) outcome = b ? 'theirs' : 'neither';
    else if (!b) outcome = 'yours';
    else if (a.record !== b.record) outcome = 'different';
    else outcome = a.record === null ? 'aside' : 'same';
    counts[outcome]++;
    return outcome;
  });
  return { counts, outcomes };
}

// A trial key is held by the organizer, not attached to the review or any export.
export async function gradeTrial(key, archive) {
  if (!archive?.local || !archive.identifiers_sha256) {
    throw new Error('Open the trial’s .archive.json first, then the reviewer’s decisions and the answer key.');
  }
  const { request_sha256, identifiers_sha256, answers } = key;
  if (request_sha256 !== archive.request_sha256 || identifiers_sha256 !== archive.identifiers_sha256) {
    throw new Error('This answer key belongs to a different archive or set of IDs.');
  }
  const { cases, records } = archive;
  if (key.format !== 'rehang.answers.v1' || Object.keys(key).length !== 5
      || !answers || typeof answers !== 'object' || Array.isArray(answers)
      || Object.keys(answers).length !== cases.length || new Set(Object.values(answers)).size !== cases.length
      || cases.some(({id}) => !Number.isInteger(answers[id]) || answers[id] < 1 || answers[id] > records.length)) {
    throw new Error('The answer key must have one distinct record per note.');
  }
  // Match trial.py's json.dumps(..., sort_keys=True) including spaces and L100 before L11.
  const entries = Object.keys(answers).sort().map(id => `"${id}": ${answers[id]}`).join(', ');
  const binding = `["${request_sha256}", "${identifiers_sha256}", {${entries}}]`;
  if (await sha256(new TextEncoder().encode(binding)) !== key.trial_sha256) {
    throw new Error('The original links do not match the answer key’s checksum.');
  }
  if (archive.changed) throw new Error('Export decisions before opening the answer key.');
  if (!Object.keys(archive.decisions).length) throw new Error('Open the reviewer’s .decisions.json before the answer key.');
  const score = {correct:0, wrong:[], aside:0, pending:0};
  cases.forEach(({id}, i) => {
    const choice = archive.decisions[id];
    if (!choice) score.pending++;
    else if (choice.record === null) score.aside++;
    else if (choice.record === answers[id]) score.correct++;
    else score.wrong.push({i, chosen:choice.record, original:answers[id]});
  });
  return score;
}
