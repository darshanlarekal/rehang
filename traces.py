"""Rebuild the per-query retrieval evidence for all three published pairs, offline."""

import json

from collection import REVISION, ROOT, blind, collection, room_notes
from drawer import FOLDER, MAX_DEPTH, SEMANTIC, sample, search
from retrieval import DEPTH, rank, shortlist
from savant import MODEL, request_layout
from score import coverage, grade
from semantic import MODEL as BGE_MODEL, REVISION as BGE_REVISION

WEB = ROOT / 'web'


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def pair(name, folder):
    return read(WEB / f'{name}.json'), {'full': read(folder / 'recording.json'),
                                       'control': read(folder / 'control.json')}


def query_rows(ranking, answers, count):
    """Keep the first 200 IDs, but locate every target before truncating BM25."""
    columns = {record: j for j, record in enumerate(answers.values())}
    rows = {}
    for key, candidates in ranking.items():
        dense = key.startswith('bge:')
        if len(candidates) != (MAX_DEPTH if dense else count) or len(candidates) < MAX_DEPTH:
            raise ValueError(f'Incomplete ranking for {key}')
        seen = bytearray(count + 1)
        ranks = [None] * len(answers)
        for position, record in enumerate(candidates, 1):
            if type(record) is not int or not 1 <= record <= count or seen[record]:
                raise ValueError(f'Invalid record in ranking for {key}')
            seen[record] = 1
            if record in columns:
                ranks[columns[record]] = position
        rows[key] = {'key': key.removeprefix('bge:'), 'method': 'semantic' if dense else 'keyword',
                     'ids': candidates if dense else candidates[:MAX_DEPTH], 'ranks': ranks}
    return rows


def trace(run, recordings, records, task, rows, *, rooms=None, notes=None):
    documents, labels, answers = task
    keys = [*labels, *(notes or {})]
    if rooms is None:
        keys.extend('bge:' + key for key in labels)
        rooms = [{'name': 'Archive sample', 'works': [], 'labels': labels.values()}]
    if list(rows) != keys or list(answers) != list(labels):
        raise ValueError('Retrieval queries do not match the labels and packing notes in order')
    if run['revision'] != REVISION or run['depth'] != DEPTH:
        raise ValueError('Published catalog revision or retrieval depth changed')

    # Verify the actual retained IDs, not a second retrieval pass or a saved pool.
    ranking = {key: row['ids'] for key, row in rows.items()}
    pool = shortlist(documents, ranking)
    layout = {**request_layout(labels, notes), 'shortlist': list(pool)}
    if compact(run['input']) != compact(layout):
        raise ValueError('Published request layout or ordered shortlist differs')
    cases = []
    for gallery, room in zip(run['rooms'], rooms, strict=True):
        if (gallery['name'] != room['name'] or gallery['works'] != room['works']
                or gallery['note'] != (room['note'] if notes else None)
                or [c['fragment'] for c in gallery['cases']] != list(room['labels'])):
            raise ValueError('Published fragments or room clues differ')
        cases.extend(gallery['cases'])
    for j, (key, case) in enumerate(zip(labels, cases, strict=True)):
        record = answers[key]
        if (case['id'] != key or type(case['record']) is not int or case['record'] != record
                or case['source'] != records[record - 1] or case['fragment'] != labels[key]):
            raise ValueError(f'Published source differs for {key}')
        if (type(case['rank']) is not int or case['rank'] != rows[key]['ranks'][j]
                or case['top'] != records[ranking[key][0] - 1]['title']):
            raise ValueError(f'Published BM25 rank or first result differs for {key}')
        if case['pooled'] is not (record in pool):
            raise ValueError(f'Published shortlist membership differs for {key}')
    if compact(run['coverage']) != compact(coverage(ranking, cases)):
        raise ValueError('Published coverage differs from retained rankings')

    result = {}
    for role, offered, field in [('full', documents, 'savant'), ('control', pool, 'control')]:
        # grade rebuilds and hashes the exact request against the original recording.
        matches, receipt = grade(recordings[role], offered, labels, answers, records, notes)
        if (receipt != run[role] or receipt['model'] != MODEL
                or any(case[field] != matches[case['id']] for case in cases)):
            raise ValueError(f'Published {role} receipt or matches differ from the recording')
        result[role] = receipt['request_sha256']
    return {**result, 'queries': list(rows.values())}


def gallery_traces(records, rooms):
    task = blind(records, rooms)
    documents, labels, answers = task
    notes = room_notes(rooms)
    # Individual BM25 scores are independent of the other queries in the index.
    rows = query_rows(rank(documents, labels | notes), answers, len(records))
    return {
        'run': trace(*pair('run', ROOT), records, task, rows, rooms=rooms, notes=notes),
        'ungrouped': trace(*pair('ungrouped', ROOT / 'ungrouped'), records, task,
                           {key: rows[key] for key in labels}, rooms=rooms),
    }


def main():
    records, rooms = collection()
    traces = gallery_traces(records, rooms)
    dense = read(SEMANTIC)
    if dense['model'] != BGE_MODEL or dense['revision'] != BGE_REVISION:
        raise ValueError('Expected the pinned BGE model and revision')
    task = sample(records, {a for room in rooms for a in room['works']})
    documents, labels, answers = task
    rows = query_rows(search(documents, labels), answers, len(records))
    traces['drawer'] = trace(*pair('drawer', FOLDER), records, task, rows)
    (WEB / 'traces.json').write_text(compact(traces) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
