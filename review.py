"""Prepare a private review packet or join reviewed note links back to an archive."""

import argparse
import hashlib
import json
from pathlib import Path

from retrieval import rank, shortlist
from savant import archive_inputs, private_output, request_body


def checked_matches(recording, documents, labels, notes):
    digest = hashlib.sha256(request_body(documents, labels, notes)).hexdigest()
    if recording['request_sha256'] != digest:
        raise ValueError('Use the recording for this exact archive, packing notes and retrieval condition')
    matches = recording['matches']
    if set(matches) != set(labels):
        raise ValueError('Recording and archive have different labels')
    return {key: {**match, 'offered': match['record'] in documents} for key, match in matches.items()}


def packet(archive, recording, control=None):
    documents, labels, notes = archive_inputs(archive)
    matches = checked_matches(recording, documents, labels, notes)
    cases = [{'id': key, 'fragment': label, 'savant': matches[key]} for key, label in labels.items()]
    if control is not None:
        pool = shortlist(documents, rank(documents, labels | notes))
        limited = checked_matches(control, pool, labels, notes)
        for case in cases:
            case['control'] = limited[case['id']]
    data = {'format': 'rehang.review.v1', 'request_sha256': recording['request_sha256'],
            'records': archive['records'], 'cases': cases, 'notes': notes}
    if 'identifiers' in archive:
        data['identifiers'] = archive['identifiers']
    return data


def identifiers_digest(ids):
    # Keep the binding separate: changing accession numbers must never change a Savant request.
    pair = [ids['records'], ids['labels']]
    return hashlib.sha256(json.dumps(pair, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()


def reconcile(bundle, review):
    if review.get('format') != 'rehang.decisions.v1' or review.get('request_sha256') != bundle['request_sha256']:
        raise ValueError('These decisions do not belong to this archive')
    ids = bundle.get('identifiers')
    if review.get('identifiers_sha256') != (identifiers_digest(ids) if ids else None):
        raise ValueError('These decisions use different record or note identifiers')
    choices = review['decisions']
    if not isinstance(choices, dict) or not set(choices) <= {item['id'] for item in bundle['cases']}:
        raise ValueError('Unknown note in decisions')
    records = bundle['records']
    links = {}
    unresolved = []
    for index, case in enumerate(bundle['cases']):
        key = case['id']
        choice = choices.get(key)
        if choice is not None and not isinstance(choice, dict):
            raise ValueError(f'Invalid decision for {key}')
        item = {'id': key, 'text': case['fragment']}
        if ids:
            item['note_id'] = ids['labels'][index]
        if key not in choices:
            unresolved.append({**item, 'status': 'pending'})
            continue
        if not choice or 'record' not in choice or not isinstance(choice.get('comment', ''), str):
            raise ValueError(f'Incomplete decision for {key}')
        item['comment'] = choice.get('comment', '')
        target = choice['record']
        if target is None:
            unresolved.append({**item, 'status': 'set aside'})
        elif type(target) is not int or not 1 <= target <= len(records):
            raise ValueError(f'Unknown record for {key}')
        elif target in links:
            raise ValueError(f'Record {target} was assigned twice')
        else:
            links[target] = item
    # Never edit the source prose or infer the insertion position of a detached sentence.
    output = []
    for i, text in enumerate(records, 1):
        row = {'record': i, 'text': text, 'linked_note': links.get(i)}
        if ids:
            row['record_id'] = ids['records'][i-1]
        output.append(row)
    return {'request_sha256': bundle['request_sha256'], 'unresolved': unresolved, 'records': output}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('recording', type=Path)
    parser.add_argument('output', type=Path)
    option = parser.add_mutually_exclusive_group()
    option.add_argument('--control', type=Path, help='Also show proposals from a matching BM25 control recording')
    option.add_argument('--decisions', type=Path, help='Apply reviewed links to a new file rather than preparing a packet')
    args = parser.parse_args()
    if args.output.exists():
        parser.error('Choose a new output file; the originals are never overwritten')
    try:
        control = json.loads(args.control.read_text('utf-8')) if args.control else None
        review = packet(json.loads(args.archive.read_text('utf-8')), json.loads(args.recording.read_text('utf-8')), control)
        if args.decisions:
            review = reconcile(review, json.loads(args.decisions.read_text('utf-8')))
    except (ValueError, KeyError) as exc:
        parser.error(str(exc))
    with private_output(args.output) as out:
        json.dump(review, out, ensure_ascii=False, indent=2)
        out.write('\n')


if __name__ == '__main__':
    main()
