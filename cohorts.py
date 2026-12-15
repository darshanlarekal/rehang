"""Compare shortlist coverage in the recorded drawer with every other full batch of notes."""

import argparse
import gzip
import json
from pathlib import Path

import semantic
from collection import REVISION, ROOT
from drawer import COUNT, FOLDER, MAX_DEPTH, combine, draw, fingerprint
from score import coverage

WEB = ROOT / 'web'
PEERS = FOLDER / 'peers.json.gz'


def partition(labels, reference):
    """Take consecutive, disjoint groups. Never wrap a short group into the reference."""
    keys = list(labels)
    width = len(reference)
    if keys[:width] != list(reference) or any(labels[k] != text for k, text in reference.items()):
        raise ValueError('The published sample is not the first group of eligible notes')
    tail = len(keys) % width
    groups = [keys[i:i+width] for i in range(width, len(keys) - tail, width)]
    if not groups:
        raise ValueError('No complete comparison batches')
    return groups, tail


def embed(documents, labels, groups, folder, output):
    if output.exists():
        raise ValueError('Choose a new file for the semantic rankings')
    batches = ({k: labels[k] for k in group} for group in groups)
    ranking = {}
    for batch in semantic.rank_batches(documents, batches, folder):
        ranking.update(batch)
    result = {'model': semantic.MODEL, 'revision': semantic.REVISION, 'batch': COUNT,
              'input_sha256': fingerprint(documents, labels), 'ranking': ranking}
    with output.open('xb') as raw, gzip.GzipFile(filename='', fileobj=raw, mode='wb', mtime=0) as f:
        f.write(json.dumps(result, separators=(',', ':')).encode() + b'\n')


def summarize(groups, answers, ranking):
    """A note can rescue a neighbor in its own batch only. Deduplicate within each pool."""
    result = {}
    for group in groups:
        searches = {k: ranking[k] for label in group for k in (label, 'bge:' + label)}
        curves = coverage(searches, [{'record': answers[k]} for k in group])
        for method, curve in curves.items():
            summary = result.setdefault(method, {'entry': [], 'total': [0] * len(curve['sizes'])})
            summary['entry'].append(curve['entry'])
            for i, size in enumerate(curve['sizes']):
                summary['total'][i] += size
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--semantic', type=Path, default=PEERS, help='Pinned .json.gz rankings')
    parser.add_argument('--embed', type=Path, metavar='WEIGHTS', help='Only build new BGE rankings using local weights')
    parser.add_argument('--out', type=Path, default=WEB / 'peers.json')
    args = parser.parse_args()
    _, documents, eligible, answers = draw(count=None)
    sample = json.loads((WEB / 'drawer.json').read_text('utf-8'))
    cases = sample['rooms'][0]['cases']
    if len(cases) != COUNT or sample['revision'] != REVISION or any(answers.get(c['id']) != c['record'] for c in cases):
        raise ValueError('Published drawer and eligible catalog do not match')
    groups, tail = partition(eligible, {c['id']: c['fragment'] for c in cases})
    labels = {k: eligible[k] for group in groups for k in group}
    print(f'{len(eligible):,} eligible notes: {COUNT} recorded, {len(groups)} other batches of {COUNT}, {tail} left over.', flush=True)
    if args.embed:
        embed(documents, labels, groups, args.embed, args.semantic)
        print(f'Wrote {len(labels):,} BGE lists to {args.semantic}')
        return
    with gzip.open(args.semantic, 'rt', encoding='utf-8') as f:
        dense = json.load(f)
    if (dense['model'], dense['revision'], dense['batch']) != (semantic.MODEL, semantic.REVISION, COUNT):
        raise ValueError('Expected the same BGE model and group size as the archive experiment')
    rankings = combine(documents, labels, dense, depth=MAX_DEPTH)
    result = {'revision': REVISION, 'sample': [c['record'] for c in cases], 'remainder': tail,
              'groups': [[answers[k] for k in group] for group in groups],
              'coverage': summarize(groups, answers, rankings)}
    args.out.write_text(json.dumps(result, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'Wrote per-batch availability to {args.out}. No additional model answers.')


if __name__ == '__main__':
    main()
