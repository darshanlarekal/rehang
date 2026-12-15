"""Package the public Rehang source and static site, offline."""

import argparse
from contextlib import ExitStack
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import stat
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).parent.resolve()
RUNS = ('web/run.json', 'web/ungrouped.json', 'web/drawer.json')
EVIDENCE = (*RUNS, *'''
    recording.json control.json ungrouped/recording.json ungrouped/control.json
    drawer/recording.json drawer/control.json drawer/semantic.json drawer/peers.json.gz
    rooms.json web/catalog.json.gz web/traces.json web/peers.json
'''.split())
FILES = '''
    .gitignore README.md annotations.py cohorts.py collection.py drawer.py offline.js
    release.py retrieval.py review.py savant.py score.py semantic.py traces.py trial.py
    test_annotations.py test_archive.mjs test_cohorts.py test_decisions.mjs test_drawer.py
    test_peers.mjs test_rehang.py test_release.py test_trace.mjs test_traces.py test_trial.py
    demo/Rehang-tabletop.pdf demo/comparison.png demo/coverage.png demo/gallery.png
    demo/import.png demo/quiz.png demo/rehang.mp4 demo/review.png demo/sample.png
    demo/trace.mp4 demo/trace.png demo/window.mp4
    web/app.js web/archive.js web/bm25.js web/cards.js web/catalog.js web/decisions.js
    web/fonts/karla-OFL.txt web/fonts/karla.woff2 web/fonts/literata-OFL.txt
    web/fonts/literata.woff2 web/index.html web/loupe.js web/mark.svg web/paper.css
    web/paper.js web/peers.js web/proof.js web/query.js web/quiz.js web/record-map.js
    web/retrieval.js web/review.css web/review.js web/sheets.js web/style.css
    web/trace.css web/trace.js web/view.js
'''.split()
STORED = ('.gz', '.mp4', '.pdf', '.png', '.webp', '.woff2')
TOKEN = re.compile(rb'''\b(?:(?:sk|sq|subq)[-_]|bearer\s+|(?:subq_)?api[_-]?key["']?\s*[:=]\s*["']?)[a-z0-9_./+=-]{16,}''', re.I)


def public_bytes(name):
    # Open each component relative to its checked parent. Never follow a link,
    # even if a directory entry changes while packaging.
    *parents, filename = name.split('/')
    with ExitStack() as stack:
        parent = None
        for part in (ROOT, *parents):
            parent = os.open(part, os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
            stack.callback(os.close, parent)
        fd = os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
        with os.fdopen(fd, 'rb') as stream:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                raise ValueError(f'Expected an unlinked regular file: {name}')
            data = stream.read()
    if TOKEN.search(data) or (name.endswith('.gz') and TOKEN.search(gzip.decompress(data))):
        raise ValueError(f'Possible API key in {name}; refusing release')
    return data


def evidence():
    # The manifest supplies checksums, never paths. Keep the exact bytes verified.
    pinned = {'SHA256SUMS': public_bytes('SHA256SUMS')}
    lines = pinned['SHA256SUMS'].splitlines()
    if len(lines) != len(EVIDENCE):
        raise ValueError('Unexpected SHA256SUMS coverage')
    for name in EVIDENCE:
        data = public_bytes(name)
        if f'{hashlib.sha256(data).hexdigest()}  {name}'.encode() not in lines:
            raise ValueError(f'SHA256SUMS does not match {name}')
        pinned[name] = data
    return pinned


def artwork(pinned):
    accessions = set()
    for name in RUNS:
        for room in json.loads(pinned[name])['rooms']:
            for case in room['cases']:
                for role in ('source', 'savant', 'control'):
                    number = (case.get(role) or {}).get('accession')
                    if number is None or number == '':
                        continue
                    if not isinstance(number, str) or not re.fullmatch(r'[0-9]{4}\.[0-9]+(?:\.[a-z0-9]+)*', number):
                        raise ValueError(f'Unsafe accession in {name}')
                    accessions.add(number)
    if len(accessions) != 64:
        raise ValueError('Expected 64 distinct published artworks')
    return (f'web/art/{number}.webp{suffix}' for number in accessions for suffix in ('', '.json'))


def add(archive, name, data):
    entry = ZipInfo(name)  # Fixed ZIP epoch; no machine paths or local timestamps.
    entry.create_system = 3
    entry.external_attr = 0o100644 << 16
    archive.writestr(entry, data, ZIP_STORED if name.endswith(STORED) else ZIP_DEFLATED)


def release(directory):
    pinned = evidence()
    names = sorted((*FILES, *pinned, *artwork(pinned)))
    directory = directory.parent.resolve(strict=True) / directory.name
    if directory.is_relative_to(ROOT / 'web'):
        raise ValueError('Choose a new directory outside web/')

    with ExitStack() as rollback:
        directory.mkdir(mode=0o700)
        rollback.callback(directory.rmdir)
        with ExitStack() as archives:
            def create(filename):
                path = directory / filename
                archive = archives.enter_context(ZipFile(path, 'x'))
                rollback.callback(path.unlink)
                return archive

            source = create('Rehang-source.zip')
            site = create('Rehang-site.zip')
            for name in names:
                data = pinned.pop(name) if name in pinned else public_bytes(name)
                add(source, name, data)
                if name.startswith('web/'):
                    add(site, name.removeprefix('web/'), data)
        rollback.pop_all()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', metavar='NEW_DIRECTORY', type=Path)
    args = parser.parse_args()
    try:
        release(args.directory)
    except (OSError, ValueError) as problem:
        parser.error(str(problem))
    print('Created Rehang-source.zip and Rehang-site.zip')


if __name__ == '__main__':
    main()
