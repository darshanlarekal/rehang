"""Compare the full context against one pooled BM25 shortlist on the same task."""

from heapq import nlargest
import math
import re
from collections import Counter, defaultdict

DEPTH = 20
STOP = frozenset('''a an and are as at be been but by for from had has have he her here him his i in
into is it its may of on or she so that the their them they this these those to was were when which
while who whom whose with would'''.split())


def terms(text):
    return [word for word in re.findall(r'[^\W_]+', text.casefold()) if word not in STOP]


def rank(documents, labels, *, depth=None):
    """Okapi BM25 with positive IDF. Index just the terms appearing in the queries."""
    queries = {key: sorted(set(terms(text))) for key, text in labels.items()}
    vocabulary = set().union(*queries.values())
    postings = defaultdict(list)
    lengths = {}
    for i, text in documents.items():
        words = terms(text)
        lengths[i] = len(words)
        for term, tf in Counter(w for w in words if w in vocabulary).items():
            postings[term].append((i, tf))
    size = len(documents)
    avg = sum(lengths.values()) / size or 1
    k1, b = 1.5, 0.75
    norm = {i: k1 * (1 - b + b * length / avg) for i, length in lengths.items()}
    ranking = {}
    for key, query in queries.items():
        scores = dict.fromkeys(documents, 0.0)
        for term in query:
            hits = postings[term]
            idf = math.log1p((size - len(hits) + 0.5) / (len(hits) + 0.5))
            for i, tf in hits:
                scores[i] += idf * tf * (k1 + 1) / (tf + norm[i])
        # For a population pass, don't retain thousands of complete catalog permutations.
        ranking[key] = (sorted(documents, key=scores.get, reverse=True) if depth is None
                        else nlargest(depth, documents, key=scores.get))
    return ranking


def shortlist(documents, ranking):
    # Preserve the exact IDs, row order and wording from the full-context condition.
    keep = {i for candidates in ranking.values() for i in candidates[:DEPTH]}
    return {i: text for i, text in documents.items() if i in keep}
