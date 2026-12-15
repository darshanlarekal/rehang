import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from collection import blind
from retrieval import rank, shortlist
from savant import api_key, private_output, receive, request_body
from score import grade


def work(accession, description):
    return dict(accession=accession, title='The same title', description=description,
                artist='', date='', culture='', medium='', note='')


class TestKeySource(unittest.TestCase):
    def test_project_dotenv_is_literal_and_never_overrides_the_environment(self):
        with TemporaryDirectory() as directory, patch.dict(os.environ, {}, clear=True):
            path = Path(directory) / '.env'
            self.assertEqual(api_key(path), '')
            path.write_text('# SUBQ_API_KEY=unused\nNOT_SUBQ_API_KEY=no\nSUBQ_API_KEY="literal$HOME"\n')
            self.assertEqual(api_key(path), 'literal$HOME')
            os.environ['SUBQ_API_KEY'] = 'override'
            self.assertEqual(api_key(path), 'override')
            os.environ['SUBQ_API_KEY'] = ''
            self.assertEqual(api_key(path), '')

    def test_rejects_trailing_commands_without_echoing_the_value(self):
        with TemporaryDirectory() as directory, patch.dict(os.environ, {}, clear=True):
            path = Path(directory) / '.env'
            path.write_text('SUBQ_API_KEY=private; echo something')
            with self.assertRaises(ValueError) as problem:
                api_key(path)
            self.assertNotIn('private', str(problem.exception))


class TestPrivateOutput(unittest.TestCase):
    @unittest.skipUnless(os.name == 'posix', 'POSIX permissions')
    def test_all_output_modes_protect_private_prose_and_keep_existing_files(self):
        with TemporaryDirectory() as folder:
            for binary in (True, False):
                path = Path(folder) / ('request.json' if binary else 'review.json')
                with private_output(path, binary=binary) as out:
                    out.write(b'original' if binary else 'original')
                self.assertEqual(path.stat().st_mode & 0o077, 0)
                with self.assertRaises(FileExistsError):
                    private_output(path, binary=binary)
                self.assertEqual(path.read_bytes(), b'original')


class TestStream(unittest.TestCase):
    def test_does_not_publish_partial_answers(self):
        stream = [b'data: {"choices":[{"delta":{"content":"{}"},"finish_reason":"length"}]}',
                  b'data: {"id":"c","model":"m","created":1,"usage":{"prompt_tokens":12},"choices":[]}']
        with self.assertRaisesRegex(ValueError, 'length'):
            receive(stream)

    def test_private_reasoning_is_not_part_of_the_recording(self):
        stream = [b': keep-alive', b'data: {"choices":[{"delta":{"reasoning":"private"}}]}',
                  b'data: {"choices":[{"delta":{"content":"{\\\"L01\\\":"}}]}',
                  b'data: {"choices":[{"delta":{"content":"3}"},"finish_reason":"stop"}]}',
                  b'data: {"id":"c","model":"m","created":1,"usage":{"prompt_tokens":12},"choices":[]}',
                  b'data: [DONE]']
        receipt, matches = receive(stream)
        self.assertNotIn('private', json.dumps(receipt))
        self.assertEqual(matches, {'L01': 3})


class TestRestoration(unittest.TestCase):
    def setUp(self):
        self.records = [work('A-100', 'Inside. Red drapes. Evening.'), work('B-200', 'Outside. Silver river.')]
        self.room = {'name': 'Hidden room', 'works': ['B-200', 'A-100'],
                     'labels': ['Silver river.', 'Red drapes.']}
        self.documents, self.labels, self.key = blind(self.records, [self.room])

    def test_no_visible_marker_or_answer_key(self):
        self.assertEqual(self.documents[1], 'The same title | Inside. Evening.')
        self.assertEqual(self.documents[2], 'The same title | Outside.')
        body = request_body(self.documents, self.labels)
        message = json.loads(body)['messages'][1]['content']
        for hidden in ['Hidden room', 'A-100', 'B-200']:
            self.assertNotIn(hidden, message)
        self.room['works'].reverse()
        docs, labels, _ = blind(self.records, [self.room])
        self.assertEqual(request_body(docs, labels), body)

    def test_rejects_sentence_duplicated_in_unrelated_record(self):
        self.records.append(work('C-300', 'Elsewhere. Red drapes.'))
        with self.assertRaisesRegex(ValueError, 'leaked'):
            blind(self.records, [self.room])

    def test_quote_does_not_rescue_a_wrong_id_or_vice_versa(self):
        result = {'request_sha256': hashlib.sha256(request_body(self.documents, self.labels)).hexdigest(),
                  'matches': {'L01': {'record': 2, 'quote': 'Invented quote'},
                              'L02': {'record': 2, 'quote': 'Outside.'}}}
        outcomes, stats = grade(result, self.documents, self.labels, self.key, self.records)
        self.assertEqual(stats['correct'], 1)
        self.assertTrue(outcomes['L01']['exact'])
        self.assertFalse(outcomes['L01']['verified'])
        self.assertFalse(outcomes['L02']['exact'])
        self.assertTrue(outcomes['L02']['verified'])

    def test_missing_source_cannot_be_credited_even_if_guessed(self):
        docs = {1: 'rain', 2: 'sun', **{i: 'rainy autumn' for i in range(3, 30)}}
        labels = {'L01': 'autumn'}
        subset = shortlist(docs, rank(docs, labels))
        self.assertNotIn(2, subset)
        result = {'request_sha256': hashlib.sha256(request_body(subset, labels)).hexdigest(),
                  'matches': {'L01': {'record': 2, 'quote': 'sun'}}}
        outcomes, stats = grade(result, subset, labels, {'L01': 2}, self.records)
        self.assertFalse(outcomes['L01']['exact'])
        self.assertEqual(stats['in_context'], 0)
        with self.assertRaisesRegex(ValueError, 'Recording'):
            grade(result, docs, labels, {'L01': 2}, self.records)


if __name__ == '__main__':
    unittest.main()
