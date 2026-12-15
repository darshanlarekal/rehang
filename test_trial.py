import csv
import hashlib
import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory

from retrieval import DEPTH, rank, shortlist
from review import identifiers_digest
from savant import MODEL, archive_inputs, request_body
from trial import Trial, main, prepare, read_json, save


def decisions(archive, choices):
    body = request_body(*archive_inputs(archive))
    return {'format': 'rehang.decisions.v1', 'request_sha256': hashlib.sha256(body).hexdigest(),
            'identifiers_sha256': identifiers_digest(archive['identifiers']),
            'decisions': {label: {'record': target, 'comment': ''} for label, target in choices.items()}}


def recording(archive, picks, control=False):
    docs, labels, notes = archive_inputs(archive)
    if control:
        docs = shortlist(docs, rank(docs, labels | notes))
    body = request_body(docs, labels, notes)
    return {'model': MODEL, 'request_bytes': len(body), 'request_sha256': hashlib.sha256(body).hexdigest(),
            'matches': {k: {'record': i, 'quote': quote, 'why': 'Related material'} for k, (i, quote) in picks.items()}}


class TrialTest(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.source = Path(folder.name) / 'linked.csv'
        self.prefix = self.source.with_name('batch.v2')
        self.rows = [(f'000{i}', f'Object {i}, blue glass', f'Annotation {i}') for i in range(1, 9)]

    def sheet(self, rows):
        with self.source.open('w', encoding='utf-8-sig', newline='') as out:
            writer = csv.writer(out)
            writer.writerow(['note', 'record_id', 'ignored', 'description'])
            for name, text, note in rows:
                writer.writerow([note, name, 'private metadata ' + note, text])
        return self.source

    def test_skips_every_duplicate_and_leak_but_keeps_every_description(self):
        rows = [('0001', 'Ceramic, "blue"\nwith lid', 'Original α'), ('0002', 'Another bowl', 'Original β'),
                ('a', 'Marble', 'Fuß am\nBerg'), ('b', 'Wood', ' FUSS  AM\tberg '),
                ('c', 'Bronze', 'A gold bird'), ('d', 'Here: A GOLD\n  bird!', ' '),
                ('e', 'Enamel', 'etched mark'), ('Etched mark', 'Enamel', '')]
        archive, key = prepare(self.sheet(rows), 2)
        ids = archive['identifiers']
        self.assertEqual(dict(zip(ids['records'], archive['records'])), {name: text for name, text, _ in rows})
        self.assertEqual(set(archive['labels']), {'Original α', 'Original β'})
        self.assertTrue(set(ids['labels']).isdisjoint(ids['records']))
        docs, labels, _ = archive_inputs(archive)
        self.assertEqual({labels[k]: ids['records'][i-1] for k, i in key['answers'].items()},
                         {'Original α': '0001', 'Original β': '0002'})
        self.assertNotIn(b'0001', request_body(docs, labels))
        self.assertNotIn('private metadata', json.dumps(archive))
        with self.assertRaisesRegex(ValueError, 'Only 2 eligible'):
            prepare(self.source, 3)

    def test_shuffle_is_reproducible_and_does_not_encode_links(self):
        archive, key = prepare(self.sheet(self.rows), 4, 'study')
        self.assertEqual(prepare(self.sheet(reversed(self.rows)), 4, 'study'), (archive, key))
        moved = [(name, text, self.rows[i-1][2]) for i, (name, text, _) in enumerate(self.rows)]
        blind, other_key = prepare(self.sheet(moved), 4, 'study')
        self.assertEqual(blind, archive)  # even the opaque note IDs and ordering are independent of the links
        self.assertNotEqual(other_key['answers'], key['answers'])
        changed = [(name, 'New description', note) for name, _, note in self.rows]
        self.assertEqual(prepare(self.sheet(changed), 4, 'study')[0]['labels'], archive['labels'])
        self.assertNotEqual(prepare(self.source, 4, 'other')[0]['labels'], archive['labels'])

    def test_long_cells_and_record_ids_that_coincide_with_generated_note_ids(self):
        archive, _ = prepare(self.sheet(self.rows), 1)
        collision = archive['identifiers']['labels'][0]
        text = '陶' * 140000
        archive, _ = prepare(self.sheet(self.rows + [(collision, text, '')]), 1)
        ids = archive['identifiers']
        self.assertNotIn(collision, ids['labels'])
        self.assertEqual(archive['records'][ids['records'].index(collision)], text)

    def test_rejects_invalid_inputs_instead_of_dropping_records(self):
        for text in ('record_id,description\n1,x', 'record_id,description,note,note\n1,x,y,z',
                     'record_id,description,note\n1,x,y\n1,z,', 'record_id,description,note\n1,x,y\n2, ,',
                     'record_id,description,note\n1,x,y\n ,z,', 'record_id,description,note\n1,x,y\n2,z'):
            self.source.write_text(text, encoding='utf-8')
            with self.subTest(text=text), self.assertRaises(ValueError):
                prepare(self.source, 1)
        with self.assertRaises(ValueError):
            prepare(self.sheet(self.rows), 0)

    def test_refuses_either_existing_file_without_leaving_a_half_pair(self):
        archive, key = prepare(self.sheet(self.rows), 2)
        blind = self.source.with_name('batch.v2.archive.json')
        private = self.source.with_name('batch.v2.answers.json')
        for occupied, other in ((private, blind), (blind, private)):
            occupied.write_text('keep me', encoding='utf-8')
            with self.assertRaises(FileExistsError):
                save(self.prefix, archive, key)
            self.assertEqual(occupied.read_text('utf-8'), 'keep me')
            self.assertFalse(other.exists())
            occupied.unlink()

    def test_partial_review_distinguishes_unresolved_notes_without_revealing_them(self):
        archive, key = prepare(self.sheet(self.rows), 4)
        trial = Trial.from_key(archive, key)
        a, b, c, d = key['answers'].values()
        report = trial.report(decisions(archive, {'L01': a, 'L02': c, 'L03': None}))
        self.assertIn('1/4 correct', report)
        self.assertIn('1 wrong · 1 set aside · 1 pending', report)
        self.assertIn('1/2 correct among linked', report)
        ids = archive['identifiers']
        self.assertIn(ids['labels'][1], report)
        self.assertIn(ids['records'][b-1], report)
        self.assertIn(ids['records'][c-1], report)
        self.assertNotIn(repr(ids['records'][d-1]), report)
        self.assertIn('4/4 correct', trial.report(decisions(archive, key['answers'])))

    def test_key_and_decisions_bind_private_ids_even_with_identical_descriptions(self):
        archive, key = prepare(self.sheet([(name, 'Glass', note) for name, _, note in self.rows]), 2)
        trial = Trial.from_key(archive, key)
        for field in ('records', 'labels'):
            ids = archive['identifiers']
            other = archive | {'identifiers': ids | {field: ids[field][::-1]}}
            with self.assertRaises(ValueError):
                Trial.from_key(other, key)
            with self.assertRaises(ValueError):
                trial.report(decisions(other, {}))
        a, b = key['answers'].values()
        for answers in ({'L01': b, 'L02': a}, {'L01': a, 'L02': a}, {'L01': True, 'L02': b}, {'L01': a}):
            with self.assertRaises(ValueError):
                Trial.from_key(archive, key | {'answers': answers})
        with self.assertRaises(ValueError):
            Trial.from_key(archive | {'labels': archive['labels'][::-1]}, key)
        for bad in ({'L01': a, 'L02': a}, {'L01': True}, {'L01': 0}, {'L01': 9}, {'L03': None}):
            with self.assertRaises(ValueError):
                trial.report(decisions(archive, bad))

    def test_exact_quotes_and_ids_are_independent_and_invalid_matches_are_rejected(self):
        archive, key = prepare(self.sheet(self.rows), 2)
        trial = Trial.from_key(archive, key)
        a = key['answers']['L01']
        full = recording(archive, {'L01': (a, 'BLUE GLASS'), 'L02': (a, '  blue glass ')})
        report = trial.report(full)
        self.assertIn('1/2 correct', report)
        self.assertIn('1/2 exact quotes', report)
        self.assertIn('unverified quote', report.split('L02')[0])
        self.assertIn('wrong', report.split('L02')[1])
        matches = full['matches']
        for bad in ({'model': 'other'}, {'request_bytes': 0}, {'request_sha256': 'wrong'}, {'decisions': {}},
                    {'matches': {'L01': matches['L01']}}, {'matches': matches | {'L02': {}}},
                    {'matches': matches | {'L02': matches['L02'] | {'record': True}}},
                    {'matches': matches | {'L02': matches['L02'] | {'quote': None}}}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                trial.report(full | bad)

    def test_omitted_source_and_its_quote_cannot_earn_credit_even_when_guessed(self):
        rows = [('missing', 'Plain ceramic', 'Silver chain')] + [(str(i), 'Silver ring', '') for i in range(DEPTH)]
        archive, key = prepare(self.sheet(rows), 1)
        trial = Trial.from_key(archive, key)
        picks = {'L01': (key['answers']['L01'], 'Plain ceramic')}
        self.assertIn('1/1 correct', trial.report(recording(archive, picks)))
        report = trial.report(recording(archive, picks, control=True))
        self.assertIn('BM25', report)
        self.assertIn('0/1 correct', report)
        self.assertIn('0 wrong with source offered · 1 source absent', report)
        self.assertIn('0/1 exact quotes', report)
        self.assertIn('choice not offered', report)
        self.assertIn('missing', report)

    def test_cli_compares_files_only_after_validating_the_whole_batch(self):
        with redirect_stdout(io.StringIO()):
            main(['prepare', str(self.sheet(self.rows)), str(self.prefix), '--count', '1'])
        blind = self.source.with_name('batch.v2.archive.json')
        private = self.source.with_name('batch.v2.answers.json')
        archive, key = read_json(blind), read_json(private)
        human = self.source.with_name('review.json')
        model = self.source.with_name('model.json')
        human.write_text(json.dumps(decisions(archive, key['answers'])), encoding='utf-8')
        model.write_text(json.dumps(recording(archive, {'L01': (-1, 'blue glass')})), encoding='utf-8')
        args = ['score', str(blind), str(private), str(human), str(model)]
        with redirect_stdout(io.StringIO()) as out:
            main(args)
        self.assertIn('Human decisions: 1/1 correct', out.getvalue())
        self.assertIn('#-1 (unknown)', out.getvalue())
        self.assertIn('0/1 exact quotes', out.getvalue())
        model.write_text('{"matches":{}, "matches":{}}', encoding='utf-8')
        with redirect_stdout(io.StringIO()) as out, redirect_stderr(io.StringIO()) as err, self.assertRaises(SystemExit):
            main(args)
        self.assertEqual(out.getvalue(), '')
        self.assertIn('Duplicate JSON', err.getvalue())


if __name__ == '__main__':
    unittest.main()
