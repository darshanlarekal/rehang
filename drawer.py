"""A second, deterministic reconstruction task: reconnect detached 'Did you know?' fields."""

import hashlib
import json
from collections import Counter

from collection import REVISION, ROOT, collection, describe
from retrieval import rank

FOLDER = ROOT / 'drawer'
SEMANTIC = FOLDER / 'semantic.json'
COUNT = 20
MAX_DEPTH = 200


def sample(records, excluded, count=COUNT):
    # Withhold the field on *every* record. Its absence must not identify the targets.
    documents = {i: describe(r, r['description'], include_note=False) for i, r in enumerate(records, 1)}
    frequencies = Counter(r['note'].casefold() for r in records)
    candidates = [i for i, r in enumerate(records, 1) if r['accession'] not in excluded
                  and 60 <= len(r['note']) <= 220 and frequencies[r['note'].casefold()] == 1]
    candidates.sort(key=lambda i: hashlib.sha256(f"{REVISION}:{records[i-1]['accession']}".encode()).digest())
    labels, answers = {}, {}
    surviving_text = '\n'.join(documents.values()).casefold()
    for i in candidates:
        note = records[i-1]['note']
        if note.casefold() in surviving_text:
            continue
        key = f'L{len(labels)+1:02d}'
        labels[key] = note
        answers[key] = i
        if len(labels) == count:
            return documents, labels, answers
    if count is None:
        return documents, labels, answers
    raise ValueError('Not enough unique notes outside the gallery')


def draw(*, count=COUNT):
    records, rooms = collection()
    excluded = {a for room in rooms for a in room['works']}
    return records, *sample(records, excluded, count)


def fingerprint(documents, labels):
    h = hashlib.sha256()
    for group in (documents, labels):
        for key, text in group.items():
            h.update(json.dumps([key, text], ensure_ascii=False).encode() + b'\n')
    return h.hexdigest()


def search(documents, labels, path=SEMANTIC):
    with path.open(encoding='utf-8') as f:
        return combine(documents, labels, json.load(f))


def combine(documents, labels, dense, *, depth=None):
    if dense['input_sha256'] != fingerprint(documents, labels) or set(dense['ranking']) != set(labels):
        raise ValueError('Semantic rankings were built for a different catalog or sample')
    for name, rows in dense['ranking'].items():
        if (len(rows) != MAX_DEPTH or len(set(rows)) != MAX_DEPTH
                or any(type(i) is not int or i not in documents for i in rows)):
            raise ValueError(f'Invalid semantic ranking for {name}')
    ranking = rank(documents, labels, depth=depth)
    ranking.update(('bge:' + name, rows) for name, rows in dense['ranking'].items())
    return ranking
