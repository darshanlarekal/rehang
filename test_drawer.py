import hashlib
import unittest

from drawer import sample
from retrieval import rank, shortlist
from review import identifiers_digest, packet, reconcile
from savant import archive_inputs, request_body
from score import coverage
from test_rehang import work


class DrawerTest(unittest.TestCase):
    def test_sample_hides_every_note_and_skips_duplicates_leaks_and_gallery(self):
        rows = [work(c, 'An untouched description.') for c in 'ABCDEF']
        for row in rows:
            row['note'] = row['accession'] + ' An archival note long enough to have a distinct identity for this test.'
        rows[1]['note'] = rows[0]['note'].upper()
        rows[2]['title'] = rows[3]['note'].lower()
        documents, labels, key = sample(rows, {'E'}, count=2)
        self.assertEqual(set(key.values()), {3, 6})
        self.assertEqual({labels[k] for k in key}, {rows[i-1]['note'] for i in (3, 6)})
        for i, doc in documents.items():
            self.assertNotIn(rows[i-1]['note'], doc)
        # Sample order cannot depend on an input ID or the retrieval ranking.
        self.assertEqual(sample(rows[::-1], {'E'}, count=2)[1], labels)
        with self.assertRaisesRegex(ValueError, 'Not enough'):
            sample(rows, {'E'}, count=3)

    def test_pool_counts_cross_query_rescues_at_the_first_depth_only(self):
        ranks = {'L01': [4, 6, 8], 'L02': [8, 4, 6], 'bge:L01': [2, 6, 4], 'bge:L02': [2, 8, 4]}
        cases = [{'record': i} for i in (8, 2, 6, 9)]
        curves = coverage(ranks, cases)
        self.assertEqual(curves['hybrid'], {'sizes': [3, 4, 4], 'entry': [1, 1, 2, None]})
        self.assertEqual(curves['keyword']['entry'], [1, None, 2, None])
        self.assertEqual(curves['semantic']['entry'], [2, 1, 2, None])


class ReviewTest(unittest.TestCase):
    def setUp(self):
        self.archive = {'records': ['A', 'B', 'B'], 'labels': ['first', 'second', 'third'], 'notes': {'L01, L02': 'Group'}}
        digest = hashlib.sha256(request_body(*archive_inputs(self.archive))).hexdigest()
        self.raw = {'request_sha256': digest, 'matches': {f'L0{i}': {'record': i, 'why': 'candidate', 'quote': 'B'}
                                                       for i in (1, 2, 3)}}
        self.bundle = packet(self.archive, self.raw)
        self.decisions = {'format': 'rehang.decisions.v1', 'request_sha256': digest,
                          'decisions': {'L01': {'record': 3, 'comment': 'object stamp'}, 'L02': {'record': None}}}

    def test_manual_link_beats_model_without_altering_duplicate_text(self):
        result = reconcile(self.bundle, self.decisions)
        rows = result['records']
        self.assertEqual([r['text'] for r in rows], self.archive['records'])
        self.assertEqual(rows[2]['linked_note'], {'id': 'L01', 'text': 'first', 'comment': 'object stamp'})
        self.assertIsNone(rows[0]['linked_note'])
        self.assertIsNone(rows[1]['linked_note'])
        self.assertEqual([(r['id'], r['status']) for r in result['unresolved']], [('L02', 'set aside'), ('L03', 'pending')])

    def test_private_ids_survive_repeated_text_and_cannot_be_swapped(self):
        ids = {'records': ['ACT-42', '0005', '0006'], 'labels': ['α', 'β', 'γ']}
        archive = self.archive | {'identifiers': ids}
        # The existing receipt still applies: no private ID goes to the model.
        self.assertNotIn(b'ACT-42', request_body(*archive_inputs(archive)))
        bundle = packet(archive, self.raw)
        choices = self.decisions | {'identifiers_sha256': identifiers_digest(ids)}
        result = reconcile(bundle, choices)
        self.assertEqual(result['records'][2]['record_id'], '0006')
        self.assertEqual(result['records'][2]['linked_note']['note_id'], 'α')
        self.assertEqual([n['note_id'] for n in result['unresolved']], ['β', 'γ'])
        for mismatch in (self.bundle, bundle | {'identifiers': ids | {'records': ['ACT-42', '0006', '0005']}}):
            with self.assertRaisesRegex(ValueError, 'identifiers'):
                reconcile(mismatch, choices)
        with self.assertRaisesRegex(ValueError, 'identifiers'):
            reconcile(bundle, self.decisions)

    def test_ambiguous_or_incomplete_identifiers_cannot_be_sent(self):
        for names in (['x', 'y', 'x'], ['1', ' ', '2'], ['1', '2'], ['A', 1, 'C']):
            with self.subTest(names=names), self.assertRaisesRegex(ValueError, 'identifier'):
                archive_inputs(self.archive | {'identifiers': {'records': names, 'labels': ['1', '2', '3']}})

    def test_rejects_unknowns_double_links_and_incomplete_decisions(self):
        for bad in ({'record': 0}, {'record': 4}, {'record': True}, {'record': 3}, {}, None):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                reconcile(self.bundle, {**self.decisions, 'decisions': self.decisions['decisions'] | {'L02': bad}})
        for bad in ({'decisions': {'L04': {'record': 1}}}, {'request_sha256': 'different'}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                reconcile(self.bundle, self.decisions | bad)

    def test_control_cannot_claim_a_real_record_that_was_not_retrieved(self):
        archive = {'records': ['opaque'] + ['river'] * 21, 'labels': ['river']}
        docs, labels, notes = archive_inputs(archive)
        full = {'request_sha256': hashlib.sha256(request_body(docs, labels, notes)).hexdigest(),
                'matches': {'L01': {'record': 1, 'quote': 'opaque', 'why': 'unseen in control'}}}
        pool = shortlist(docs, rank(docs, labels))
        limited = full | {'request_sha256': hashlib.sha256(request_body(pool, labels, notes)).hexdigest()}
        case = packet(archive, full, limited)['cases'][0]
        self.assertTrue(case['savant']['offered'])
        self.assertFalse(case['control']['offered'])
        with self.assertRaisesRegex(ValueError, 'retrieval condition'):
            packet(archive, full, full)

    def test_stale_or_malformed_archive_cannot_produce_a_packet(self):
        for bad in ({'records': ['B', 'B', 'A']}, {'labels': 'first'}, {'notes': {}}, {'labels': ['']}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                packet(self.archive | bad, self.raw)
