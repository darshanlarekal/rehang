import unittest

from cohorts import partition, summarize
from drawer import MAX_DEPTH, combine, fingerprint
from retrieval import rank


class CohortTest(unittest.TestCase):
    def test_reference_and_tail_never_join_neighbors_or_change_order(self):
        labels = dict(zip('ABCDEFG', 'abcdefg'))
        self.assertEqual(partition(labels, {'A': 'a', 'B': 'b'}), ([['C', 'D'], ['E', 'F']], 1))
        del labels['G']
        self.assertEqual(partition(labels, {'A': 'a', 'B': 'b'}), ([['C', 'D'], ['E', 'F']], 0))
        for other in ({'B': 'b', 'A': 'a'}, {'A': 'a', 'B': 'c'}):
            with self.assertRaisesRegex(ValueError, 'first group'):
                partition(labels, other)
        with self.assertRaisesRegex(ValueError, 'No complete'):
            partition({'A': 'a', 'B': 'b', 'C': 'c'}, {'A': 'a', 'B': 'b'})

    def test_nearby_notes_can_rescue_a_source_but_another_group_cannot(self):
        groups = [['a', 'b'], ['c', 'd']]
        answers = dict(zip('abcd', (1, 2, 3, 4)))
        ranking = {'a': [2, 3], 'b': [3, 2], 'bge:a': [5, 1], 'bge:b': [5, 6],
                   'c': [1, 4], 'd': [4, 5], 'bge:c': [4, 5], 'bge:d': [3, 4]}
        curves = summarize(groups, answers, ranking)
        self.assertEqual(curves['keyword'], {'entry': [[None, 1], [None, 1]], 'total': [4, 5]})
        self.assertEqual(curves['semantic'], {'entry': [[2, None], [1, 1]], 'total': [3, 6]})
        self.assertEqual(curves['hybrid'], {'entry': [[2, 1], [1, 1]], 'total': [6, 9]})

    def test_truncation_preserves_score_ties_including_no_overlap(self):
        rows = {7: 'ink', 9: 'oil', 8: 'ink', 1: 'ink', 2: 'gold'}
        queries = {'A': 'ink', 'B': 'oil', 'C': 'woodcut'}
        self.assertEqual(rank(rows, queries, depth=2), {'A': [7, 8], 'B': [9, 7], 'C': [7, 9]})

    def test_dense_ranks_cannot_cross_samples_or_inject_other_record_ids(self):
        docs = {i: 'paper' for i in range(1, MAX_DEPTH+1)}
        labels = {'A': 'print'}
        dense = {'input_sha256': fingerprint(docs, labels), 'ranking': {'A': list(docs)}}
        with self.assertRaisesRegex(ValueError, 'different catalog'):
            combine(docs, {'A': 'cloth'}, dense)
        for first in (True, 0, 2, MAX_DEPTH+1):
            dense['ranking']['A'][0] = first
            with self.assertRaisesRegex(ValueError, 'Invalid semantic'):
                combine(docs, labels, dense)
