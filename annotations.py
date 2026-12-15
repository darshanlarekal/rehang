"""Export human-linked notes from an original archive as a private Web Annotation Page."""

import argparse
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import quote, unquote, urlsplit
from uuid import NAMESPACE_URL, uuid5

from review import reconcile
from savant import archive_inputs, private_output, request_body


def has_dot_segments(path):
    return any(part in ('.', '..') for part in path.replace('\\', '/').split('/'))


def check_record_base(base):
    url = urlsplit(base)
    # Check the raw URI too: urlsplit strips some whitespace and empty ?/# suffixes.
    if (url.scheme != 'https' or not url.hostname or url.username is not None
            or url.port == 0 or url.netloc.endswith(':') or not url.path.endswith('/')
            or '?' in base or '#' in base or has_dot_segments(unquote(url.path))
            or re.search(r'[^\x21-\x7e]|[<>"{}|\\^`]|%(?![0-9a-fA-F]{2})', base)):
        raise ValueError('--record-base must be an HTTPS directory ending in / without login, query, fragment or dot segments')


def annotation_page(archive, decisions, record_base):
    check_record_base(record_base)
    if not isinstance(archive, dict) or 'identifiers' not in archive:
        raise ValueError('Use an original archive with external record and note identifiers')
    if not isinstance(decisions, dict):
        raise ValueError('Use the decisions file exported from review')
    documents, labels, notes = archive_inputs(archive)
    bundle = {
        'request_sha256': hashlib.sha256(request_body(documents, labels, notes)).hexdigest(),
        'records': archive['records'], 'identifiers': archive['identifiers'],
        'cases': [{'id': key, 'fragment': text} for key, text in labels.items()],
    }
    items = []
    for row in reconcile(bundle, decisions)['records']:
        note = row['linked_note']
        if note is None:
            continue
        if has_dot_segments(row['record_id']):
            raise ValueError('A linked record identifier contains an unsafe dot segment')
        target = record_base + quote(row['record_id'], safe='')
        text = note['text']
        # Only public link content contributes to the IDs, never private review data.
        items.append({
            'id': uuid5(uuid5(NAMESPACE_URL, target), text).urn,
            'type': 'Annotation', 'motivation': 'describing',
            'body': {'type': 'TextualBody', 'format': 'text/plain', 'value': text},
            'target': target,
        })
    if not items:
        raise ValueError('Approve at least one link before exporting annotations')
    return {
        '@context': 'http://www.w3.org/ns/anno.jsonld',
        'id': uuid5(NAMESPACE_URL, '\n'.join(item['id'] for item in items)).urn,
        'type': 'AnnotationPage', 'items': items,
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('decisions', type=Path)
    parser.add_argument('output', type=Path, help='New private file, e.g. collection.annotations.jsonld')
    parser.add_argument('--record-base', required=True, help='HTTPS directory preceding each external record ID')
    args = parser.parse_args(argv)
    try:
        archive = json.loads(args.archive.read_text('utf-8'))
        decisions = json.loads(args.decisions.read_text('utf-8'))
        page = annotation_page(archive, decisions, args.record_base)
        with private_output(args.output) as out:
            json.dump(page, out, ensure_ascii=False, indent=2)
            out.write('\n')
    except FileExistsError:
        parser.error('Choose a new output file; the originals are never overwritten')
    except (OSError, ValueError, KeyError) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
