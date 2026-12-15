import contextlib
import hashlib
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from uuid import UUID

from annotations import annotation_page, main
from review import identifiers_digest
from savant import archive_inputs, request_body


BASE = 'https://museum.example/art/'


def reviewed(archive):
    return {
        'format': 'rehang.decisions.v1',
        'request_sha256': hashlib.sha256(request_body(*archive_inputs(archive))).hexdigest(),
        'identifiers_sha256': identifiers_digest(archive['identifiers']),
        'decisions': {
            'L01': {'record': 3, 'comment': 'Confidential provenance'},
            'L02': {'record': None, 'comment': 'Not yet verified'},
            'L03': {'record': 1},
        },
    }


class AnnotationTests(unittest.TestCase):
    def setUp(self):
        self.archive = {
            'records': ['Restricted catalog', 'Other text', 'More prose', 'Last record'],
            'labels': ['  Original “note”\n第二行  ', 'Aside note', 'Another note', 'Pending note'],
            'notes': {'L01, L03': 'Private packing note'},
            'identifiers': {
                'records': ['001/鶴 #7?x=5%', 'unrelated', '00042', 'unused'],
                'labels': ['private-a', 'private-b', 'private-c', 'private-d'],
            },
        }
        self.decisions = reviewed(self.archive)

    def test_only_public_link_fields_and_exact_text(self):
        self.decisions['matches'] = {'L04': {'record': 2, 'why': 'Machine suggestion'}}
        page = annotation_page(self.archive, self.decisions, BASE)
        self.assertEqual(set(page), {'@context', 'id', 'type', 'items'})
        self.assertEqual(page['@context'], 'http://www.w3.org/ns/anno.jsonld')
        self.assertEqual(page['type'], 'AnnotationPage')
        first, second = page['items']
        ids = [page['id'], first['id'], second['id']]
        self.assertEqual(len(set(ids)), 3)
        for urn in ids:
            self.assertEqual(UUID(urn).urn, urn)
        for item, target, text in [(first, '001%2F%E9%B6%B4%20%237%3Fx%3D5%25', 'Another note'),
                                   (second, '00042', self.archive['labels'][0])]:
            self.assertEqual(set(item), {'id', 'type', 'motivation', 'body', 'target'})
            self.assertEqual(item['type'], 'Annotation')
            self.assertEqual(item['motivation'], 'describing')
            self.assertEqual(item['target'], BASE + target)
            self.assertEqual(item['body'], {'type': 'TextualBody', 'format': 'text/plain', 'value': text})

    def test_ids_depend_on_linked_content_not_private_inputs(self):
        original = annotation_page(self.archive, self.decisions, BASE)
        self.archive['identifiers']['labels'][0] = 'different private ID'
        self.archive['records'][2] = 'Updated catalog'
        self.archive['labels'][3] = 'Revised pending note'
        decisions = reviewed(self.archive)
        decisions['decisions']['L01']['comment'] = 'Revised confidential comment'
        self.assertEqual(annotation_page(self.archive, decisions, BASE), original)
        decisions['decisions']['L01']['record'] = 2
        moved = annotation_page(self.archive, decisions, BASE)
        self.assertNotEqual(moved['id'], original['id'])
        self.assertEqual(moved['items'][0], original['items'][0])
        self.assertNotEqual(moved['items'][1]['id'], original['items'][1]['id'])
        self.archive['labels'][0] += '!'
        edited = annotation_page(self.archive, reviewed(self.archive), BASE)
        self.assertNotEqual(edited['items'][1]['id'], original['items'][1]['id'])

    def test_binds_request_including_packing_notes_and_both_identifier_lists(self):
        for field in ('records', 'labels'):
            with self.subTest(field=field):
                ids = self.archive['identifiers'][field]
                ids.reverse()
                with self.assertRaisesRegex(ValueError, 'identifiers'):
                    annotation_page(self.archive, self.decisions, BASE)
                ids.reverse()
        del self.decisions['identifiers_sha256']
        with self.assertRaisesRegex(ValueError, 'identifiers'):
            annotation_page(self.archive, self.decisions, BASE)
        self.archive['notes'].clear()
        with self.assertRaisesRegex(ValueError, 'do not belong'):
            annotation_page(self.archive, self.decisions, BASE)

    def test_no_positional_fallback_or_duplicate_links(self):
        self.decisions['decisions']['L03']['record'] = 3
        with self.assertRaisesRegex(ValueError, 'assigned twice'):
            annotation_page(self.archive, self.decisions, BASE)
        self.decisions = reviewed(self.archive)
        del self.archive['identifiers'], self.decisions['identifiers_sha256']
        with self.assertRaisesRegex(ValueError, 'identifiers'):
            annotation_page(self.archive, self.decisions, BASE)

    def test_unsafe_directories_and_dot_segments(self):
        for base in ('http://museum.example/', 'https:///art/', BASE[:-1], BASE + '?q=/', BASE + '#here/',
                     'https://user:pass@museum.example/', 'https://museum.example:bad/',
                     BASE + '../', BASE + '%2E./', BASE + 'bad path/', BASE + 'bad\\path/'):
            with self.subTest(base=base), self.assertRaises(ValueError):
                annotation_page(self.archive, self.decisions, base)
        for identifier in ('.', '..', '../42', 'one/../two'):
            self.archive['identifiers']['records'][0] = identifier
            with self.subTest(identifier=identifier), self.assertRaisesRegex(ValueError, 'dot segment'):
                annotation_page(self.archive, reviewed(self.archive), BASE)

    def test_cli_no_empty_page_private_creation_and_no_overwrite(self):
        with TemporaryDirectory() as folder:
            source, choices, output = [Path(folder) / name for name in
                                       ('archive.json', 'decisions.json', 'collection.annotations.jsonld')]
            source.write_text(json.dumps(self.archive), 'utf-8')
            args = [str(source), str(choices), str(output), '--record-base', BASE]
            for links in ({}, {'L01': {'record': None}}):
                choices.write_text(json.dumps({**self.decisions, 'decisions': links}), 'utf-8')
                with contextlib.redirect_stderr(io.StringIO()) as err, self.assertRaises(SystemExit):
                    main(args)
                self.assertIn('at least one link', err.getvalue())
                self.assertFalse(output.exists())
            choices.write_text(json.dumps(self.decisions), 'utf-8')
            main(args)
            self.assertEqual(output.stat().st_mode & 0o777, 0o600)
            saved = output.read_bytes()
            self.assertEqual(json.loads(saved), annotation_page(self.archive, self.decisions, BASE))
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                main([*args[:-1], BASE + 'new/'])
            self.assertEqual(output.read_bytes(), saved)


if __name__ == '__main__':
    unittest.main()
