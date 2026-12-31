"""Build a private immutable index. Only publish a fully validated output directory."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import time
from itertools import islice

from encoder import DIM, VERSION, Encoder, np, sha


def open_rows(path):
    return (gzip.open if str(path).endswith('.gz') else open)(path, 'rb')


def previous_rows(directory, corpus):
    """Bind each old vector to its exact input bytes, never just to a work ID."""
    base = Path(directory)
    meta = json.loads((base / 'index.json').read_bytes())
    path = base / 'vectors.f32'
    ids = meta['ids']
    if (meta['model'] != VERSION or not ids or meta['shape'] != [len(ids), DIM]
            or len(meta['described']) != len(ids) or len(ids) != len(set(ids))
            or path.stat().st_size != len(ids) * DIM * 4 or sha(path) != meta['sha256']):
        raise ValueError('Previous index is incompatible or damaged')
    locations = {}
    digest = hashlib.sha256()
    with open_rows(corpus) as rows:
        for index, line in enumerate(rows):
            digest.update(line)
            wid, described, _ = json.loads(line)
            if index >= len(ids) or wid != ids[index] or described is not meta['described'][index]:
                raise ValueError('Previous corpus order differs from the index')
            locations[wid] = (hashlib.sha256(line).digest(), index)
    if digest.hexdigest() != meta['digest'] or len(locations) != len(ids):
        raise ValueError('Previous corpus does not match the index')
    return locations, np.memmap(path, mode='r', dtype='<f4', shape=(len(ids), DIM))


def build(args):
    if bool(args.previous) != bool(args.previous_corpus):
        raise ValueError('Supply both --previous and --previous-corpus for incremental builds')
    if args.batch <= 0 or args.threads <= 0:
        raise ValueError('Expected positive batch size and thread count')
    start = time.monotonic()
    dest = Path(args.output)
    dest.mkdir(exist_ok=True)
    path = dest / 'vectors.f32'
    if path.exists() or (dest / 'index.json').exists():
        raise FileExistsError('Use an empty output directory for each generation')
    locations, prior = previous_rows(args.previous, args.previous_corpus) if args.previous else ({}, None)
    enc = None
    digest = hashlib.sha256()
    ids, described = [], []
    reused = 0
    with open_rows(args.corpus) as corpus, path.open('xb') as out:
        while chunk := list(islice(corpus, 512)):
            batch = []
            result = np.empty((len(chunk), DIM), dtype='<f4')
            for i, line in enumerate(chunk):
                digest.update(line)
                wid, has_plot, text = json.loads(line)
                if (not re.fullmatch('[1-9][0-9]{0,12}', wid) or not isinstance(text, str)
                        or not text.strip() or type(has_plot) is not bool):
                    raise ValueError('Invalid record')
                ids.append(wid)
                described.append(has_plot)
                old = locations.get(wid)
                if old and old[0] == hashlib.sha256(line).digest():
                    result[i] = prior[old[1]]
                    reused += 1
                else:
                    if enc is None:
                        enc = Encoder(args.model, args.threads)
                    batch.append((i, enc.ids(text)))
            batch.sort(key=lambda pair: len(pair[1]))
            for offset in range(0, len(batch), args.batch):
                indices, rows = zip(*batch[offset:offset + args.batch])
                result[list(indices)] = enc.encode(rows)
            if not np.allclose(np.linalg.norm(result, axis=1), 1.0, atol=0.0001):
                raise ValueError('Invalid vector')
            result.tofile(out)
            print(len(ids), 'encoded', len(ids) - reused, 'reused', reused,
                  round(time.monotonic() - start, 2), flush=True)
    if not ids or len(ids) != len(set(ids)) or path.stat().st_size != len(ids) * DIM * 4:
        raise ValueError('Invalid catalog')
    data = dict(model=VERSION, digest=digest.hexdigest(), shape=[len(ids), DIM],
                ids=ids, described=described, sha256=sha(path), reused=reused)
    (dest / 'index.json').write_text(json.dumps(data, separators=(',', ':')), encoding='utf8')
    print('complete', len(ids), sum(described), data['digest'], data['sha256'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('corpus')
    parser.add_argument('model')
    parser.add_argument('output')
    parser.add_argument('--threads', type=int, default=1)
    parser.add_argument('--batch', type=int, default=4)
    parser.add_argument('--previous', help='Read-only directory containing a known-good index')
    parser.add_argument('--previous-corpus', help='Exact preceding JSONL or JSONL.GZ passage export')
    build(parser.parse_args())
