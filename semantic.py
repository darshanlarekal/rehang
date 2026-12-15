"""Optional CPU rebuild of the drawer's pinned dense retrieval rankings."""

import argparse
import hashlib
import json
from pathlib import Path

from drawer import MAX_DEPTH, draw, fingerprint

MODEL = 'Xenova/bge-small-en-v1.5'
REVISION = 'ea104dacec62c0de699686887e3f920caeb4f3e3'
INSTRUCTION = 'Represent this sentence for searching relevant passages: '
FILES = {
    'model_quantized.onnx': '6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4',
    'tokenizer.json': 'd241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66',
}


def rank_batches(documents, batches, folder):
    """Embed the same records once. Keep query batches intact for dynamic quantization."""
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer

    for name, digest in FILES.items():
        with (folder / name).open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != digest:
                raise ValueError(f'Expected {name} from {MODEL} at {REVISION}')
    tokenizer = Tokenizer.from_file(str(folder / 'tokenizer.json'))
    tokenizer.enable_truncation(max_length=512)
    tokenizer.enable_padding()
    config = ort.SessionOptions()
    config.intra_op_num_threads = 4
    model = ort.InferenceSession(str(folder / 'model_quantized.onnx'), config, providers=['CPUExecutionProvider'])

    def embed(texts):
        tokens = tokenizer.encode_batch(texts)
        inputs = {arg.name: np.asarray([getattr(t, field) for t in tokens], dtype=np.int64)
                  for arg in model.get_inputs()
                  for field in [{'input_ids': 'ids', 'attention_mask': 'attention_mask', 'token_type_ids': 'type_ids'}[arg.name]]}
        cls = model.run(['last_hidden_state'], inputs)[0][:, 0, :]
        return cls / np.linalg.norm(cls, axis=1, keepdims=True)

    ids = sorted(documents, key=lambda i: len(documents[i]))
    blocks = []
    for start in range(0, len(ids), 16):
        batch = ids[start:start+16]
        blocks.append((np.asarray(batch) - 1, embed([documents[i] for i in batch]).T))
    for labels in batches:
        queries = embed([INSTRUCTION + label for label in labels.values()])
        scores = np.empty((len(labels), len(documents)), dtype=np.float32)
        for positions, vectors in blocks:
            scores[:, positions] = queries @ vectors
        # Catalog order resolves equal similarities. No answer key enters the search.
        top = np.argsort(-scores, axis=1, kind='stable')[:, :MAX_DEPTH] + 1
        yield dict(zip(labels, top.tolist()))


def build(documents, labels, folder):
    return {'model': MODEL, 'revision': REVISION, 'input_sha256': fingerprint(documents, labels),
            'ranking': next(rank_batches(documents, [labels], folder))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('weights', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    if args.output.exists():
        parser.error('Choose a new file to preserve the recorded rankings')
    _, documents, labels, _ = draw()
    results = build(documents, labels, args.weights)
    with args.output.open('x', encoding='utf-8') as f:
        json.dump(results, f, separators=(',', ':'))
        f.write('\n')


if __name__ == '__main__':
    main()
