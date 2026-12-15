import hashlib
import unittest
from unittest.mock import patch

from collection import blind, room_notes
from retrieval import rank, shortlist
from savant import MODEL, request_body
from score import exhibit
from test_rehang import work
from traces import query_rows, trace


class QueryTest(unittest.TestCase):
    def test_semantic_cutoff_is_inclusive_and_absence_is_unknown(self):
        candidates = list(range(201, 1, -1))
        rows = query_rows({'bge:L01': candidates}, {'L01': 2, 'L02': 201, 'L03': 1}, 201)
        self.assertEqual(rows['bge:L01'], {'key': 'L01', 'method': 'semantic',
                                           'ids': candidates, 'ranks': [200, 1, None]})

    def test_rejects_incomplete_or_invalid_candidate_lists(self):
        prefix = list(range(1, 200))
        for last in [[], [1], [0], [202], [200.0], [200, 201]]:
            with self.subTest(last=last), self.assertRaises(ValueError):
                query_rows({'bge:L01': prefix + last}, {'L01': 200}, 201)
        with self.assertRaises(ValueError):
            query_rows({'L01': prefix + [200]}, {'L01': 201}, 201)


class PairTest(unittest.TestCase):
    def setUp(self):
        # Each fragment retrieves the other's source, never its own in the first 200.
        self.records = [work(str(i), 'Paper') for i in range(200)]
        self.records.extend([work('A', 'Sunlit. Ink'), work('B', 'Ink. Sunlit')])
        self.rooms = [{'name': 'Prints', 'labels': ['Ink.', 'Sunlit.'], 'works': ['A', 'B'], 'note': 'Paper'}]
        self.notes = room_notes(self.rooms)
        self.task = blind(self.records, self.rooms)
        documents, labels, answers = self.task
        ranking = rank(documents, labels | self.notes)
        self.rows = query_rows(ranking, answers, len(self.records))
        self.recordings = {}
        for role, offered in [('full', documents), ('control', shortlist(documents, ranking))]:
            body = request_body(offered, labels, self.notes)
            self.recordings[role] = {
                'request_sha256': hashlib.sha256(body).hexdigest(), 'request_bytes': len(body), 'model': MODEL,
                'matches': {key: {'record': i, 'quote': documents[i]} for key, i in answers.items()},
            }
        with patch('score.load', return_value=(self.records, self.rooms, self.task)):
            self.run = exhibit(self.recordings['full'], self.recordings['control'], grouped=True)

    def build(self):
        return trace(self.run, self.recordings, self.records, self.task, self.rows, rooms=self.rooms, notes=self.notes)

    def test_cross_query_rescues_keep_exact_self_ranks_and_case_order(self):
        result = self.build()
        queries = result['queries']
        self.assertEqual([(q['key'], q['ranks']) for q in queries],
                         [('L01', [202, 1]), ('L02', [1, 202]), ('L01, L02', [202, 201])])
        self.assertEqual(queries[0]['ids'], [201, *range(1, 200)])
        self.assertEqual(result['control'], self.recordings['control']['request_sha256'])
        self.assertNotEqual(result['full'], result['control'])

    def test_rejects_stale_digests_even_if_both_files_agree(self):
        for role in ['full', 'control']:
            with self.subTest(role=role), patch.dict(self.run[role], request_sha256='0' * 64), \
                    patch.dict(self.recordings[role], request_sha256='0' * 64), self.assertRaisesRegex(ValueError, 'Recording'):
                self.build()

    def test_rejects_changed_sources_ranks_and_membership(self):
        case = self.run['rooms'][0]['cases'][0]
        for change in [{'id': 'L02'}, {'record': 201}, {'rank': 201}, {'pooled': False}]:
            with self.subTest(change=change), patch.dict(case, change), self.assertRaises(ValueError):
                self.build()

    def test_rejects_reordered_shortlist_even_with_identical_membership(self):
        self.run['input']['shortlist'].reverse()
        with self.assertRaisesRegex(ValueError, 'shortlist'):
            self.build()

    def test_rejects_wrong_cross_query_entry_depth(self):
        self.run['coverage']['keyword']['entry'][0] = 2
        with self.assertRaisesRegex(ValueError, 'coverage'):
            self.build()

    def test_rejects_missing_room_query(self):
        del self.rows['L01, L02']
        with self.assertRaisesRegex(ValueError, 'queries'):
            self.build()


if __name__ == '__main__':
    unittest.main()
