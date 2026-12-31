"""Shared, CPU-only E5 encoder. Use this exact artifact for both sides."""
from pathlib import Path
import hashlib

import numpy as np
import onnxruntime as ort
import sentencepiece as sp

DIM = 384
VERSION = 'Xenova/multilingual-e5-small@761b726dd34fb83930e26aab4e9ac3899aa1fa78/int8-sp-v1'
ARTIFACTS = {
    'model_int8.onnx': '4d24e2bc01a447951524466ef533e52944bf48509e6552810bcee1a2711cb02c',
    'sentencepiece.bpe.model': 'cfc8146abe2a0488e9e2a0c56de7952f7c11ab059eca145a0a727afce0db2865',
}


def sha(path):
    with open(path, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


class Encoder:
    def __init__(self, directory, threads=1):
        directory = Path(directory)
        for file, expected in ARTIFACTS.items():
            if sha(directory / file) != expected:
                raise ValueError(f'Incorrect file: {file}')
        self.tokens = sp.SentencePieceProcessor(model_file=str(directory / 'sentencepiece.bpe.model'))
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        opts.inter_op_num_threads = 1
        opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        opts.enable_cpu_mem_arena = False
        opts.enable_mem_pattern = False
        opts.add_session_config_entry('session.intra_op.allow_spinning', '0')
        opts.add_session_config_entry('session.inter_op.allow_spinning', '0')
        self.session = ort.InferenceSession(str(directory / 'model_int8.onnx'), sess_options=opts,
                                            providers=['CPUExecutionProvider'])
        self.inputs = [x.name for x in self.session.get_inputs()]

    def ids(self, text, query=False):
        # XLM-R adds one reserved vocabulary item; unk=3, bos=0, pad=1, eos=2.
        tokens = self.tokens.encode(('query: ' if query else 'passage: ') + text)
        return [0] + [t + 1 if t else 3 for t in tokens[:510 if query else 190]] + [2]

    def encode(self, rows):
        ids = np.ones((len(rows), max(map(len, rows))), dtype=np.int64)
        mask = np.zeros_like(ids)
        for i, row in enumerate(rows):
            ids[i, :len(row)] = row
            mask[i, :len(row)] = 1
        feed = dict(input_ids=ids, attention_mask=mask, token_type_ids=np.zeros_like(ids))
        hidden = self.session.run(None, {k: feed[k] for k in self.inputs})[0]
        pooled = np.stack([hidden[i, :len(row)].mean(axis=0, dtype=np.float32)
                           for i, row in enumerate(rows)])
        pooled /= np.linalg.norm(pooled, axis=1, keepdims=True)
        if pooled.shape != (len(rows), DIM) or not np.isfinite(pooled).all():
            raise ValueError('Invalid embedding')
        return pooled
