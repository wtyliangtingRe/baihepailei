import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { loadPublicRelease } from './lib/load-public-release.mjs'

// Use the local lexical path as the control. The comparison target must be
// serving the same catalog. Only our fixed probes go over HTTP.
const cases = JSON.parse(readFileSync('tests/fixtures/story-retrieval.json','utf8'))
const base = process.argv[2]
const api = loadPublicRelease(process.cwd())
const known = new Set(api.getPublicCreatorGraphInput().map(w => w.workId))
const stats = { control: [0,0], candidate: [0,0] }
const ms = []
const rows = []
function assess(result, targets, name) {
  const ids = result.items.map(x => x.workId)
  assert.ok(ids.length <= 5 && ids.every(id => known.has(id)) && ids.length === new Set(ids).size)
  const rank = ids.findIndex(id => targets.includes(id)) + 1
  if (rank === 1) stats[name][0]++
  if (rank) stats[name][1]++
  return { rank, ids }
}
for (const [query, targets] of cases) {
  assert.ok(targets.every(id => known.has(id)), query)
  const control = assess(api.getPublicWorkList({ mode: 'story', query }), targets, 'control')
  let candidate
  if (base) {
    const t = performance.now()
    const url = new URL('/api/work-lineage/works', base)
    url.search = new URLSearchParams({ mode: 'story', q: query }).toString()
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) })
    assert.equal(res.status, 200)
    const payload = await res.json()
    ms.push(performance.now() - t)
    candidate = assess(payload, targets, 'candidate')
  }
  rows.push({ query, targets, control, candidate })
}
ms.sort((a,b) => a-b)
console.log(JSON.stringify({ total: rows.length, stats, medianMs: ms[Math.floor(ms.length/2)],
  p95Ms: ms[Math.ceil(ms.length*.95)-1], rows }, null, 2))
