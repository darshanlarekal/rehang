"""Validate the requests, grade the returned IDs, and publish the inspectable exhibit."""

import argparse
import hashlib
import json
from pathlib import Path

from collection import ROOT, REVISION, load, room_notes
from drawer import FOLDER, MAX_DEPTH, draw, search
from retrieval import DEPTH, rank, shortlist
from savant import request_body, request_layout


def grade(recording, documents, labels, answers, records, notes=None):
    body = request_body(documents, labels, notes)
    if recording['request_sha256'] != hashlib.sha256(body).hexdigest():
        raise ValueError('Recording is not for this catalog, prompt and set of fragments')
    predictions = recording['matches']
    if set(predictions) != set(answers):
        raise ValueError('Recording must contain exactly one answer for each label')
    outcomes = {}
    for key, expected in answers.items():
        prediction = predictions[key]
        i = prediction['record']
        if type(i) is not int:
            raise ValueError(f'Invalid record ID for {key}')
        offered = i in documents
        quote = prediction['quote'].strip()
        outcomes[key] = {
            **prediction,
            'title': records[i-1]['title'] if offered else None,
            'accession': records[i-1]['accession'] if offered else None,
            'exact': offered and i == expected,
            'verified': offered and bool(quote) and quote in documents[i],
        }
    receipt = {key: value for key, value in recording.items() if key != 'matches'}
    receipt.update({
        'records': len(documents),
        'correct': sum(p['exact'] for p in outcomes.values()),
        'verified': sum(p['verified'] for p in outcomes.values()),
        'in_context': sum(i in documents for i in answers.values()),
    })
    return outcomes, receipt


def coverage(ranking, cases):
    """Counterfactual source availability, never an estimate of model accuracy."""
    pools = {'keyword': [v for k, v in ranking.items() if not k.startswith('bge:')]}
    neural = [v for k, v in ranking.items() if k.startswith('bge:')]
    if neural:
        pools.update(semantic=neural, hybrid=pools['keyword'] + neural)
    result = {}
    for name, lists in pools.items():
        sizes = []
        first = {}
        for depth, batch in enumerate(zip(*lists), 1):
            if depth > MAX_DEPTH:
                break
            for i in batch:
                first.setdefault(i, depth)
            sizes.append(len(first))
        result[name] = {'sizes': sizes, 'entry': [first.get(c['record']) for c in cases]}
    return result


def exhibit(full, control, grouped, *, drawer=False):
    if drawer:
        records, documents, labels, answers = draw()
        rooms = [{'name': 'Archive sample', 'labels': labels, 'works': []}]
        notes = {}
        ranking = search(documents, labels)
    else:
        records, rooms, (documents, labels, answers) = load()
        notes = room_notes(rooms) if grouped else {}
        ranking = rank(documents, labels | notes)
    pool = shortlist(documents, ranking)
    main, receipt = grade(full, documents, labels, answers, records, notes)
    limited, comparison = grade(control, pool, labels, answers, records, notes)
    if receipt['model'] != comparison['model']:
        raise ValueError('Run both conditions with the same model')
    cases = []
    for key, i in answers.items():
        row = records[i-1]
        best = ranking[key][0]
        cases.append({
            'id': key, 'fragment': labels[key], 'source': row, 'record': i,
            'rank': ranking[key].index(i) + 1, 'pooled': i in pool,
            'top': records[best-1]['title'], 'savant': main[key], 'control': limited[key],
        })
    galleries = []
    offset = 0
    for room in rooms:
        end = offset + len(room['labels'])
        galleries.append({'name': room['name'], 'works': room['works'], 'cases': cases[offset:end],
                          'note': room['note'] if notes else None})
        offset = end
    return {'full': receipt, 'control': comparison, 'depth': DEPTH, 'revision': REVISION,
            'input': {**request_layout(labels, notes), 'shortlist': list(pool)},
            'coverage': coverage(ranking, cases), 'rooms': galleries}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--full', type=Path)
    parser.add_argument('--control', type=Path)
    parser.add_argument('--out', type=Path)
    source = parser.add_mutually_exclusive_group()
    source.add_argument('--ungrouped', action='store_true', help='Evaluate the fragment-only condition')
    source.add_argument('--drawer', action='store_true', help='Evaluate the automatically drawn museum notes')
    args = parser.parse_args()
    base = FOLDER if args.drawer else ROOT / 'ungrouped' if args.ungrouped else ROOT
    full = args.full or base / 'recording.json'
    control = args.control or base / 'control.json'
    name = 'drawer' if args.drawer else 'ungrouped' if args.ungrouped else 'run'
    output = args.out or ROOT / 'web' / (name + '.json')
    data = exhibit(json.loads(full.read_text('utf-8')), json.loads(control.read_text('utf-8')),
                   not args.ungrouped, drawer=args.drawer)
    for name in ['full', 'control']:
        r = data[name]
        print(f"{name}: {r['records']:,} records, {r['usage']['prompt_tokens']:,} input tokens, "
              f"{r['in_context']} sources in context, {r['correct']} exact matches, {r['verified']} literal quotes")
    print('Label   BM25 rank    Source    Savant    Control')
    for room in data['rooms']:
        for case in room['cases']:
            print(f"{case['id']:5} {case['rank']:>10} {case['record']:>9} {case['savant']['record']:>9} {case['control']['record']:>10}")
    output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
