"""Create a reproducible blind catalog from the Cleveland Museum of Art's CC0 export."""

import csv
import gzip
import hashlib
import html
import json
import re
import sys
from pathlib import Path

REVISION = 'db3ce96a4879404fcb3bc0ef36ecff1526bb9cb5'
SOURCE = f'https://media.githubusercontent.com/media/ClevelandMuseumArt/openaccess/{REVISION}/data.csv'
DIGEST = 'a471d1a33bf4a637dab0b10ac3e36b7fa899e4af9169d3acc64bb92c327be55f'
ROOT = Path(__file__).parent
CATALOG = ROOT / 'web' / 'catalog.json.gz'
ROOMS = ROOT / 'rooms.json'


def clean(value):
    return ' '.join(html.unescape(re.sub(r'<[^>]+>', ' ', value)).split())


def extract(path):
    with path.open('rb') as data:
        if hashlib.file_digest(data, 'sha256').hexdigest() != DIGEST:
            raise ValueError(f'Not the pinned CMA snapshot. Download {SOURCE}')
    csv.field_size_limit(10_000_000)
    records = []
    with path.open(encoding='utf-8-sig', newline='') as data:
        for row in csv.DictReader(data):
            if (row['share_license_status'] != 'CC0' or not row['image_web']
                    or row['type'] == 'Arms and Armor' or not row['description'].strip()):
                continue
            records.append({
                'accession': row['accession_number'],
                'title': clean(row['title']),
                'artist': clean(row['creators']).removesuffix(', artist').replace('[]', ''),
                'date': clean(row['creation_date']),
                'culture': clean(row['culture']),
                'medium': clean(row['technique']),
                'description': clean(row['description']),
                'note': clean(row['did_you_know']),
            })
    # Neighboring accession numbers must not reveal sets or acquisition order.
    records.sort(key=lambda r: hashlib.sha256(r['accession'].encode()).digest())
    return records


def describe(row, description, *, include_note=True):
    fields = (row['title'], row['artist'], row['date'], row['culture'], row['medium'],
              description, row['note'] if include_note else '')
    return ' | '.join(x for x in fields if x)


def blind(records, rooms):
    """Keep the answer key separate. Changing the display order cannot change the prompt."""
    index = {row['accession']: i for i, row in enumerate(records, start=1)}
    labels, answers, cuts = {}, {}, {}
    for room in rooms:
        if len(room['works']) != len(room['labels']):
            raise ValueError('One label required per work')
        for text in room['labels']:
            matches = [index[k] for k in room['works'] if text in records[index[k]-1]['description']]
            if not text or len(matches) != 1 or matches[0] in cuts:
                raise ValueError(f'Expected a single unused source for {text!r}')
            key = f'L{len(labels)+1:02d}'
            labels[key] = text
            answers[key] = matches[0]
            cuts[matches[0]] = text

    documents = {}
    for i, row in enumerate(records, start=1):
        desc = row['description']
        if i in cuts:
            desc = desc.replace(cuts[i], '').replace('  ', ' ').replace(' ”', '”').strip()
        documents[i] = describe(row, desc)
    for text in labels.values():
        if any(text in doc for doc in documents.values()):
            raise ValueError(f'Label leaked into the catalog: {text}')
    return documents, labels, answers


def room_notes(rooms):
    notes = {}
    start = 1
    for room in rooms:
        end = start + len(room['labels'])
        notes[', '.join(f'L{i:02d}' for i in range(start, end))] = room['note']
        start = end
    return notes


def collection():
    with gzip.open(CATALOG, 'rt', encoding='utf-8') as data:
        records = json.load(data)
    return records, json.loads(ROOMS.read_text(encoding='utf-8'))


def load():
    records, rooms = collection()
    return records, rooms, blind(records, rooms)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(f'Usage: python collection.py data.csv\nSource: {SOURCE}')
    rows = extract(Path(sys.argv[1]))
    with gzip.GzipFile(CATALOG, 'wb', mtime=0, compresslevel=7) as out:
        out.write(json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode())
    print(f'Packed {len(rows):,} CC0 records into {CATALOG.name}')
