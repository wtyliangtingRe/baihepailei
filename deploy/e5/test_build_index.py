"""Run inside the encoder environment with python -m unittest test_build_index."""
import gzip
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from build_index import build, DIM, np


class FixtureEncoder:
    calls = []

    def __init__(self, *args):
        pass

    def ids(self, text):
        return [ord(c) for c in text]

    def encode(self, batch):
        a = np.zeros((len(batch), DIM), dtype='<f4')
        for i, seq in enumerate(batch):
            self.calls.append(''.join(map(chr, seq)))
            a[i, sum(seq) % DIM] = 1
        return a


class IncrementalIndex(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        encoding = patch('build_index.Encoder', FixtureEncoder)
        self.addCleanup(encoding.stop)
        encoding.start()
        self.orig = [['1', True, 'alpha'], ['2', False, 'beta'], ['3', True, 'removed']]
        self.write('old', self.orig)
        build(self.args('old'))
        FixtureEncoder.calls.clear()

    def write(self, name, rows):
        with gzip.open(self.base / (name + '.gz'), 'wt', encoding='utf8') as f:
            for row in rows:
                f.write(json.dumps(row) + '\n')

    def args(self, name):
        return SimpleNamespace(corpus=self.base / (name + '.gz'), output=self.base / name,
                               batch=2, threads=1, model='fixture',
                               previous=self.base / 'old' if name != 'old' else None,
                               previous_corpus=self.base / 'old.gz' if name != 'old' else None)

    def test_no_change_does_not_load_model(self):
        self.write('same', self.orig)
        with patch('build_index.Encoder', side_effect=AssertionError):
            build(self.args('same'))
        self.assertEqual((self.base / 'same/vectors.f32').read_bytes(),
                         (self.base / 'old/vectors.f32').read_bytes())

    def test_reorder_edit_delete_insert(self):
        self.write('new', [self.orig[1], ['1', True, 'new'], ['4', True, 'newer']])
        build(self.args('new'))
        meta = json.loads((self.base / 'new/index.json').read_bytes())
        self.assertEqual(meta['ids'], ['2', '1', '4'])
        self.assertEqual(meta['reused'], 1)
        self.assertEqual(FixtureEncoder.calls, ['new', 'newer'])
        first = (self.base / 'new/vectors.f32').read_bytes()[:4 * DIM]
        self.assertEqual(first, (self.base / 'old/vectors.f32').read_bytes()[4 * DIM:8 * DIM])

    def test_corpus_mismatch(self):
        self.write('old', [['1', True, 'different'], *self.orig[1:]])
        with self.assertRaises(ValueError):
            build(self.args('new'))

    def test_corruption(self):
        with (self.base / 'old/vectors.f32').open('r+b') as f:
            f.write(b'abcd')
        with self.assertRaises(ValueError):
            build(self.args('new'))

    def test_reject_duplicate_and_incomplete_arguments(self):
        self.write('new', self.orig * 2)
        args = self.args('new')
        with self.assertRaises(ValueError):
            build(args)
        self.assertFalse((self.base / 'new/index.json').exists())
        args.previous_corpus = None
        with self.assertRaises(ValueError):
            build(args)


if __name__ == '__main__':
    unittest.main()
