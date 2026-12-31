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


def build(args):
    enc = Encoder(args.model, args.threads)
    start = time.monotonic()
    dest = Path(args.output)
    dest.mkdir(exist_ok=True)
    if (dest / 'index.json').exists():
        raise FileExistsError('Use an empty output directory for each generation')
    digest = hashlib.sha256()
    path = dest / 'vectors.f32'
    ids, described = [], []
    with (gzip.open if args.corpus.endswith('.gz') else open)(args.corpus, 'rb') as corpus, path.open('wb') as out:
        while chunk := list(islice(corpus, 512)):
            batch = []
            for i, line in enumerate(chunk):
                digest.update(line)
                wid, has_plot, text = json.loads(line)
                if not re.fullmatch('[1-9][0-9]{0,12}', wid) or not text or type(has_plot) is not bool:
                    raise ValueError('Invalid record')
                ids.append(wid)
                described.append(has_plot)
                batch.append((i, enc.ids(text)))
            batch.sort(key=lambda pair: len(pair[1]))
            result = np.empty((len(batch), DIM), dtype='<f4')
            for offset in range(0, len(batch), args.batch):
                indices, rows = zip(*batch[offset:offset + args.batch])
                result[list(indices)] = enc.encode(rows)
            result.tofile(out)
            print(len(ids), round(time.monotonic() - start, 2), flush=True)
    if not ids or len(ids) != len(set(ids)) or path.stat().st_size != len(ids) * DIM * 4:
        raise ValueError('Invalid catalog')
    data = dict(model=VERSION, digest=digest.hexdigest(), shape=[len(ids), DIM],
                ids=ids, described=described, sha256=sha(path))
    (dest / 'index.json').write_text(json.dumps(data, separators=(',', ':')), encoding='utf8')
    print('complete', len(ids), sum(described), data['digest'], data['sha256'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('corpus')
    parser.add_argument('model')
    parser.add_argument('output')
    parser.add_argument('--threads', type=int, default=1)
    parser.add_argument('--batch', type=int, default=4)
    build(parser.parse_args())
