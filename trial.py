"""Make and score a blind Rehang trial locally. No credentials or network needed."""

import argparse
import csv
import hashlib
import json
import sys
from contextlib import ExitStack
from functools import cached_property
from pathlib import Path

from retrieval import rank, shortlist
from review import identifiers_digest
from savant import MODEL, archive_inputs, private_output, request_body


DEFAULT_SEED = 'rehang'


def normalized(text):
    return ' '.join(text.casefold().split())


def linked_rows(path):
    records, candidates = {}, {}
    with path.open(encoding='utf-8-sig', newline='') as source:
        rows = csv.reader(source, strict=True)
        headers = [cell.strip() for cell in next(rows, [])]
        required = ('record_id', 'description', 'note')
        if any(headers.count(name) != 1 for name in required):
            raise ValueError('Expected one column each for record_id, description and note')
        columns = [headers.index(name) for name in required]
        for row in rows:
            if not row:
                continue
            if len(row) != len(headers):
                raise ValueError(f'Wrong number of fields at CSV line {rows.line_num}')
            record_id, text, note = (row[i] for i in columns)
            if not record_id.strip() or record_id in records or not text.strip():
                raise ValueError(f'Expected a unique nonblank record_id and nonblank description at CSV line {rows.line_num}')
            records[record_id] = text
            key = normalized(note)
            if key:
                # Exclude every copy, not just the second occurrence.
                candidates[key] = None if key in candidates else (record_id, note)
    return records, candidates


def prepare(path, count, seed=DEFAULT_SEED):
    if count < 1:
        raise ValueError('--count must be positive')
    # CSV's default per-cell cap is much smaller than the permitted request.
    old_limit = csv.field_size_limit(sys.maxsize)
    try:
        records, candidates = linked_rows(path)
    finally:
        csv.field_size_limit(old_limit)

    def shuffle_key(group, value):
        return hashlib.sha256(f'{group}\0{seed}\0{value}'.encode()).digest()

    record_ids = sorted(records, key=lambda name: shuffle_key('record', name))
    positions = {name: i for i, name in enumerate(record_ids, 1)}
    # Normalization removes newlines, so matches cannot straddle fields or rows.
    retained = '\n'.join(normalized(s) for row in records.items() for s in row)
    # Even with the seed and all the private IDs, a reviewer cannot replay the
    # sample from record IDs: neither note order nor note IDs depend on them.
    order = sorted((shuffle_key('note', key), key) for key, pair in candidates.items() if pair)
    labels, note_ids, answers = [], [], {}
    for digest, key in order:
        if key in retained:
            continue
        record_id, note = candidates[key]
        labels.append(note)
        note_id = 'N-' + digest.hex()[-14:]
        while note_id in positions:
            note_id = 'N-' + note_id
        note_ids.append(note_id)
        answers[f'L{len(labels):02d}'] = positions[record_id]
        if len(labels) == count:
            break
    if len(labels) != count:
        raise ValueError(f'Only {len(labels)} eligible notes for --count {count}. Excluded blanks, duplicates and copies in retained text.')
    archive = {'records': [records[name] for name in record_ids], 'labels': labels,
               'identifiers': {'records': record_ids, 'labels': note_ids}}
    return archive, Trial(archive, answers).key


def request_info(documents, labels):
    body = request_body(documents, labels)
    return hashlib.sha256(body).hexdigest(), len(body)


class Trial:
    def __init__(self, archive, answers):
        if set(archive) != {'records', 'labels', 'identifiers'}:
            raise ValueError('Use the .archive.json created by trial.py prepare')
        self.documents, self.labels, _ = archive_inputs(archive)
        ids = archive['identifiers']
        if set(ids) != {'records', 'labels'} or set(ids['labels']).intersection(ids['records']):
            raise ValueError('Expected distinct record and note identifiers')
        self.record_ids = ids['records']
        self.note_ids = dict(zip(self.labels, ids['labels']))
        if (not isinstance(answers, dict) or answers.keys() != self.labels.keys()
                or any(type(i) is not int or i not in self.documents for i in answers.values())
                or len(set(answers.values())) != len(answers)):
            raise ValueError('Expected one distinct source record per note in the answer key')
        self.answers = answers
        self.full = request_info(self.documents, self.labels)
        # Only the private file carries the commitment to the correct links.
        # The request itself intentionally contains no private identifiers.
        self.identifiers_sha256 = identifiers_digest(ids)
        binding = json.dumps([self.full[0], self.identifiers_sha256, answers], sort_keys=True).encode()
        self.key = {'format': 'rehang.answers.v1', 'answers': answers, 'request_sha256': self.full[0],
                    'identifiers_sha256': self.identifiers_sha256, 'trial_sha256': hashlib.sha256(binding).hexdigest()}

    @classmethod
    def from_key(cls, archive, key):
        trial = cls(archive, key.get('answers'))
        if trial.key != key:
            raise ValueError('The answer key does not match this archive, its identifiers and the original links')
        return trial

    @cached_property
    def control(self):
        pool = shortlist(self.documents, rank(self.documents, self.labels))
        return pool, request_info(pool, self.labels)

    def link(self, label, target, status):
        def name(i):
            return f'#{i} ({self.record_ids[i-1]!r})' if i in self.documents else f'#{i} (unknown)'

        return (f'  {label} ({self.note_ids[label]!r}) {status}: chose {name(target)}; '
                f'expected {name(self.answers[label])}')

    def review_report(self, result):
        if result.get('request_sha256') != self.full[0] or result.get('identifiers_sha256') != self.identifiers_sha256:
            raise ValueError('Decisions do not match the archive and its private identifiers')
        choices = result.get('decisions')
        if not isinstance(choices, dict) or not choices.keys() <= self.labels.keys():
            raise ValueError('Missing decisions or unknown note')
        used, wrong = set(), []
        for label, choice in choices.items():
            if not isinstance(choice, dict) or 'record' not in choice or not isinstance(choice.get('comment', ''), str):
                raise ValueError(f'Invalid decision for {label}')
            target = choice['record']
            if target is None:
                continue
            if type(target) is not int or target not in self.documents or target in used:
                raise ValueError(f'Unknown or reused record for {label}')
            used.add(target)
            if target != self.answers[label]:
                wrong.append(self.link(label, target, 'wrong'))
        n, linked = len(self.labels), len(used)
        correct = linked - len(wrong)
        summary = (f'Human decisions: {correct}/{n} correct · {len(wrong)} wrong · '
                   f'{len(choices)-linked} set aside · {n-len(choices)} pending')
        precision = f'{correct}/{linked} correct among linked notes' if linked else 'No links made'
        return '\n'.join([summary, precision, *wrong])

    def model_report(self, result):
        matches = result['matches']
        if not isinstance(matches, dict) or matches.keys() != self.labels.keys():
            raise ValueError('Recording must contain exactly one match per note')
        if result.get('model') != MODEL or type(result.get('request_bytes')) is not int:
            raise ValueError('Expected the model and request size from a savant.py recording')
        receipt = (result.get('request_sha256'), result['request_bytes'])
        if receipt == self.full:
            condition, offered = 'full catalog', self.documents
        # A different valid request can only be a strictly shorter catalog.
        elif 0 < receipt[1] < self.full[1] and receipt == self.control[1]:
            condition, offered = 'BM25 shortlist', self.control[0]
        else:
            raise ValueError('Recording does not match the full or BM25 request for this archive')

        correct = absent = verified = 0
        details = []
        for label in self.labels:
            match = matches[label]
            if (not isinstance(match, dict) or type(match.get('record')) is not int
                    or not isinstance(match.get('quote'), str) or not isinstance(match.get('why'), str)):
                raise ValueError(f'Invalid recorded match for {label}')
            target, quote = match['record'], match['quote'].strip()
            expected = self.answers[label]
            cited = target in offered and bool(quote) and quote in offered[target]
            verified += cited
            if expected not in offered:
                absent += 1
                status = 'source absent'
            elif target == expected:
                correct += 1
                if cited:
                    continue
                status = 'correct'
            else:
                status = 'wrong'
            line = self.link(label, target, status)
            if target not in offered:
                line += '; choice not offered'
            details.append(line + ('; exact quote' if cited else '; unverified quote'))
        n = len(self.labels)
        summary = (f'Savant · {condition} ({len(offered):,}/{len(self.documents):,} records): {correct}/{n} correct · '
                   f'{n-absent-correct} wrong with source offered · {absent} source absent')
        evidence = f'{n-absent}/{n} sources offered · {verified}/{n} exact quotes'
        return '\n'.join([summary, evidence, *details])

    def report(self, result):
        if result.get('format') == 'rehang.decisions.v1' and 'matches' not in result:
            return self.review_report(result)
        if 'matches' in result and 'decisions' not in result and 'format' not in result:
            return self.model_report(result)
        raise ValueError('Choose exported decisions JSON or a savant.py recording, not a packet or request')


def save(prefix, archive, key):
    paths = [Path(f'{prefix}.{suffix}.json') for suffix in ('archive', 'answers')]
    # Exclusive creation protects both files; unwind only our own new files if either fails.
    with ExitStack() as rollback:
        for path, data in zip(paths, (archive, key)):
            with private_output(path) as out:
                rollback.callback(path.unlink, missing_ok=True)
                json.dump(data, out, ensure_ascii=False, indent=2)
                out.write('\n')
        rollback.pop_all()
    return paths


def read_json(path):
    def invalid_number(value):
        raise ValueError(f'Invalid JSON number: {value}')

    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError('Duplicate JSON field')
        return obj

    try:
        with path.open(encoding='utf-8-sig') as source:
            data = json.load(source, object_pairs_hook=unique, parse_constant=invalid_number)
        if not isinstance(data, dict):
            raise ValueError('Expected a JSON object')
        return data
    except ValueError as exc:
        raise ValueError(f'{path}: {exc}') from exc


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog='''Example:
  python3 trial.py prepare linked.csv private/test --count 20 --seed study-1
  Open private/test.archive.json in Review desk > Open file, then Export decisions.
  python3 trial.py score private/test.archive.json private/test.answers.json review.decisions.json

Keep the CSV, answer key and score report away from reviewers. Use a private
folder outside web/ that already exists. See prepare --help and score --help for details.''')
    commands = parser.add_subparsers(dest='action', required=True)
    make = commands.add_parser('prepare', help='Detach a sample and keep a private answer key', description='''
Read UTF-8 CSV with record_id, description and note headers. Other columns are ignored.
Every record needs a unique nonblank ID and a description. All descriptions and IDs
stay in the archive, but the note column is removed from every row. Leave notes
blank for decoys. All copies of repeated notes and notes found anywhere in retained
text are ineligible (case folded, whitespace collapsed). Check prose for other clues.
The seed shuffles records by ID and eligible notes independently by note text, so
reordering the CSV does not change the trial. Share only the archive with reviewers.''')
    make.add_argument('linked', type=Path, help='Linked UTF-8 CSV, one record per row')
    make.add_argument('prefix', help='Write PREFIX.archive.json and PREFIX.answers.json; never overwrite')
    make.add_argument('--count', required=True, type=int, help='Exact number of eligible notes to detach')
    make.add_argument('--seed', default=DEFAULT_SEED, help='Reproducible shuffle seed (default: %(default)s)')
    score = commands.add_parser('score', help='Check decisions or recordings against the private key', description='''
Use Export decisions JSON (not Links CSV) or recordings from savant.py --archive,
with or without --control. Compare several by naming each file. Every note counts,
including pending, set-aside and absent sources. A guessed record outside the request
never earns credit. Quotes are checked separately against the chosen record, verbatim
after trimming their edges. If BM25 returned every record, the requests are identical
and both appear as full catalog. Recordings bind the submitted text, not private IDs.
The score report reveals original IDs for mistakes. Keep it private.''')
    score.add_argument('archive', type=Path, help='Prepared .archive.json')
    score.add_argument('answers', type=Path, help='Matching private .answers.json')
    score.add_argument('results', type=Path, nargs='+', help='Exported decisions or Savant recording(s)')
    args = parser.parse_args(argv)
    try:
        if args.action == 'prepare':
            archive, key = prepare(args.linked, args.count, args.seed)
            blind, private = save(args.prefix, archive, key)
            print(f'Review desk > Open file: {blind} ({len(archive["records"]):,} records, {args.count} notes)')
            print(f'Keep private: {private}')
        else:
            trial = Trial.from_key(read_json(args.archive), read_json(args.answers))
            reports = []
            for path in args.results:
                result = read_json(path)
                try:
                    reports.append(f'{path}\n{trial.report(result)}')
                except ValueError as exc:
                    raise ValueError(f'{path}: {exc}') from exc
            # Do not disclose a partial report if another file belongs to a different trial.
            print('\n\n'.join(reports))
    except (OSError, ValueError, csv.Error) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
