"""Private, single-worker retrieval service. No reader text in access/error logs."""
import json
import re
import socket
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from encoder import DIM, VERSION, Encoder, np, sha


class Search:
    def __init__(self, model, folder):
        self.encoder = Encoder(model)
        meta = json.loads((folder / 'index.json').read_bytes())
        ids = meta['ids']
        self.digest = meta['digest']
        path = folder / 'vectors.f32'
        if (meta['model'] != VERSION or not re.fullmatch('[0-9a-f]{64}', self.digest)
                or not ids or not all(re.fullmatch('[1-9][0-9]{0,12}', wid) for wid in ids)
                or len(set(ids)) != len(ids) or meta['shape'] != [len(ids), DIM]
                or len(meta['described']) != len(ids)
                or path.stat().st_size != len(ids) * DIM * 4 or sha(path) != meta['sha256']):
            raise ValueError('Incompatible or damaged catalog')
        self.matrix = np.memmap(path, mode='r', dtype='<f4', shape=(len(ids), DIM))
        for i in range(0, len(ids), 256):
            norms = np.linalg.norm(self.matrix[i:i + 256], axis=1)
            if not np.allclose(norms, 1.0, atol=0.0001):
                raise ValueError('Invalid vector')
        self.count = len(ids)
        self.described = sum(meta['described'])
        self.scores('水族馆的转学生')
        self.queries = 0

    def scores(self, text):
        q = self.encoder.encode([self.encoder.ids(text, query=True)])[0]
        return (self.matrix @ q).astype('<f4', copy=False).tobytes()


class PrivateServer(HTTPServer):
    request_queue_size = 3

    def handle_error(self, request, client_address):
        # Even malformed input must not end up in tracebacks or request logs.
        print('Request failed', flush=True)

    def get_request(self):
        sock, address = super().get_request()
        sock.settimeout(1.0)
        return sock, address


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body=b'', content_type='application/octet-stream'):
        self.send_response(code)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Content-Type', content_type)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Index-Digest', self.server.engine.digest)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path != '/health':
            return self.reply(404)
        engine = self.server.engine
        self.reply(200, json.dumps(dict(model=VERSION, count=engine.count, described=engine.described,
                                        digest=engine.digest, queries=engine.queries)).encode(), 'application/json')

    def do_POST(self):
        if self.path != '/v1/scores':
            return self.reply(404)
        engine = self.server.engine
        if self.headers.get('X-Index-Digest') != engine.digest:
            return self.reply(409)
        length = self.headers.get('Content-Length', '')
        if (self.headers.get('Transfer-Encoding') or not re.fullmatch('[1-9][0-9]{0,2}', length)
                or int(length) > 800 or self.headers.get_content_type() != 'text/plain'):
            return self.reply(400)
        try:
            raw = self.rfile.read(int(length))
            query = raw.decode('utf8')
        except (UnicodeError, socket.timeout):
            return self.reply(400)
        if len(raw) != int(length) or len(query.encode('utf-16le')) > 400 or not query.strip():
            return self.reply(400)
        try:
            scores = engine.scores(query)
        except Exception:
            return self.reply(503)
        engine.queries += 1
        self.reply(200, scores)


if __name__ == '__main__':
    search = Search(Path('/model'), Path('/index'))
    with PrivateServer(('0.0.0.0', 8765), Handler) as server:
        server.engine = search
        print(f'Ready: {search.count} vectors', flush=True)
        server.serve_forever()
