import 'server-only'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Corpus = { count: number; digest: string }
let stamp: Corpus | undefined
let active = 0
let retryAfter = 0

// A fixed private address: a reader can never select a model, URL or prompt.
// The packed little-endian float array follows the release order, not display order.
export async function semanticScores(directory: string, count: number, query: string) {
  if (process.env.BAIHEPAILEI_E5_ENABLED !== '1' || process.env.BAIHEPAILEI_RELEASE_DIR ||
      active >= 3 || Date.now() < retryAfter || query.length < 4 ||
      (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(query) &&
       !/\p{L}{2}.*\s.*\p{L}{2}/u.test(query))) return
  active++
  try {
    stamp ??= JSON.parse(readFileSync(join(directory, 'story-corpus.json'), 'utf8')) as Corpus
    if (stamp.count !== count || !/^[a-f0-9]{64}$/.test(stamp.digest)) return
    const res = await fetch('http://e5:8765/v1/scores', {
      method: 'POST', body: query, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(800),
      headers: { 'content-type': 'text/plain; charset=utf-8', 'x-index-digest': stamp.digest },
    })
    if (!res.ok || res.headers.get('x-index-digest') !== stamp.digest ||
        res.headers.get('content-type') !== 'application/octet-stream' ||
        Number(res.headers.get('content-length')) !== count * 4) {
      await res.body?.cancel()
      throw new Error('Index mismatch')
    }
    const bytes = await res.arrayBuffer()
    if (bytes.byteLength !== count * 4) return
    return new Float32Array(bytes)
  } catch {
    // A cold/offline service or a stale index must not take down search.
    retryAfter = Date.now() + 5_000
    return
  } finally {
    active--
  }
}
