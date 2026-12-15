from contextlib import redirect_stderr, redirect_stdout
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZIP_STORED, ZipFile

import release


class TestRelease(unittest.TestCase):
    def setUp(self):
        folder = Path(self.enterContext(TemporaryDirectory()))
        self.root = folder / 'project'
        self.output = folder / 'out'
        self.enterContext(patch.object(release, 'ROOT', self.root))
        self.public = {*release.FILES, *release.EVIDENCE, 'SHA256SUMS'}
        for name in self.public:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            data = name.encode()
            path.write_bytes(gzip.compress(data, mtime=0) if name.endswith('.gz') else data)

        (self.root / 'web/art').mkdir()
        cases = [[{'source': None, 'control': {}}] for _ in release.RUNS]
        for i in range(64):
            number = f'1900.{i}.b'
            cases[i % 3].append({('source', 'control', 'savant')[i // 3 % 3]: {'accession': number}})
            for suffix in ('.webp', '.webp.json'):
                name = f'web/art/{number}{suffix}'
                self.public.add(name)
                (self.root / name).write_bytes(name.encode())
        for name, rows in zip(release.RUNS, cases):
            (self.root / name).write_text(json.dumps({'rooms': [{'cases': rows}]}))
        self.pin()

    def pin(self):
        (self.root / 'SHA256SUMS').write_text(''.join(
            f'{hashlib.sha256((self.root / name).read_bytes()).hexdigest()}  {name}\n'
            for name in sorted(release.EVIDENCE)))

    def test_only_public_files_with_reproducible_paths_and_bytes(self):
        for name in ('.private', 'saved.zip', 'web/study.csv', 'web/art/1900.999.webp'):
            (self.root / name).write_bytes(b'not for release')
        release.release(self.output)
        self.assertEqual({p.name for p in self.output.iterdir()}, {'Rehang-source.zip', 'Rehang-site.zip'})
        with ZipFile(self.output / 'Rehang-source.zip') as source, ZipFile(self.output / 'Rehang-site.zip') as site:
            self.assertEqual(source.namelist(), sorted(self.public))
            self.assertEqual(site.namelist(), sorted(n[4:] for n in self.public if n.startswith('web/')))
            self.assertEqual(site.read('index.html'), source.read('web/index.html'))
            self.assertEqual(site.read('art/1900.63.b.webp.json'), b'web/art/1900.63.b.webp.json')
            self.assertEqual(source.getinfo('demo/rehang.mp4').compress_type, ZIP_STORED)
            self.assertEqual(site.getinfo('catalog.json.gz').compress_type, ZIP_STORED)

        index = self.root / 'web/index.html'
        index.chmod(0o755)
        os.utime(index, (0, 0))
        again = self.root / 'second'
        release.release(again)
        for path in self.output.iterdir():
            self.assertEqual(path.read_bytes(), (again / path.name).read_bytes())

    def test_never_overwrites_or_releases_into_web_even_through_alias(self):
        self.output.write_bytes(b'keep')
        with self.assertRaises(FileExistsError):
            release.release(self.output)
        self.assertEqual(self.output.read_bytes(), b'keep')
        self.output.unlink()
        self.output.mkdir()
        with self.assertRaises(FileExistsError):
            release.release(self.output)
        self.assertFalse(list(self.output.iterdir()))
        alias = self.root / 'alias'
        alias.symlink_to(self.root / 'web', target_is_directory=True)
        with self.assertRaisesRegex(ValueError, 'outside web'):
            release.release(alias / 'out')
        self.assertFalse((self.root / 'web/out').exists())

    def test_manifest_cannot_add_redirect_or_excuse_changed_evidence(self):
        manifest = self.root / 'SHA256SUMS'
        original = manifest.read_text()
        for text in (original + '0' * 64 + '  ../private\n', original.replace('rooms.json', '../private')):
            manifest.write_text(text)
            with self.assertRaisesRegex(ValueError, 'SHA256SUMS'):
                release.release(self.output)
        manifest.write_text(original)
        (self.root / 'recording.json').write_text('changed')
        with self.assertRaisesRegex(ValueError, 'recording.json'):
            release.release(self.output)
        self.assertFalse(self.output.exists())

    def test_pinned_runs_cannot_select_hidden_or_traversing_paths_or_omit_art(self):
        path = self.root / release.RUNS[0]
        original = path.read_text()
        for replacement in ('.hidden', '../private', '1900.3.b'):
            path.write_text(original.replace('1900.0.b', replacement))
            self.pin()
            with self.assertRaisesRegex(ValueError, 'accession|64 distinct'):
                release.release(self.output)
        self.assertFalse(self.output.exists())

    def test_no_file_directory_or_hard_link_substitution(self):
        for name in ('web/index.html', 'web/art', 'drawer'):
            path = self.root / name
            outside = self.output.parent / 'outside'
            path.rename(outside)
            path.symlink_to(outside, target_is_directory=outside.is_dir())
            with self.assertRaises(OSError):
                release.release(self.output)
            self.assertFalse(self.output.exists())
            path.unlink()
            outside.rename(path)
        outside.hardlink_to(self.root / 'README.md')
        with self.assertRaises(ValueError):
            release.release(self.output)
        self.assertFalse(self.output.exists())

    def test_api_token_is_rejected_without_echo_or_partial_output(self):
        token = b'sk-' + b'example' * 6
        for name in ('web/view.js', 'drawer/peers.json.gz'):
            path = self.root / name
            original = path.read_bytes()
            path.write_bytes(gzip.compress(token, mtime=0) if name.endswith('.gz') else token)
            self.pin()
            log = io.StringIO()
            with redirect_stdout(log), redirect_stderr(log), patch('sys.argv', ['release.py', str(self.output)]):
                with self.assertRaises(SystemExit) as error:
                    release.main()
            self.assertNotEqual(error.exception.code, 0)
            self.assertIn('API key', log.getvalue())
            self.assertNotIn(token.decode(), log.getvalue())
            self.assertFalse(self.output.exists())
            path.write_bytes(original)


if __name__ == '__main__':
    unittest.main()
