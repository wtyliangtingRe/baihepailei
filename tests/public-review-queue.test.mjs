import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadPublicRelease } from '../scripts/lib/load-public-release.mjs'

const api = loadPublicRelease(process.cwd())
const all = api.getPublicCreatorGraphInput()
const list = input => api.getPublicWorkList({ queue: 'priority', ...input })

test('an imported OVA and its earlier record share one searchable edition', () => {
  const original = api.getPublicWorkById('24954')
  const imported = api.getPublicWorkById('62246')
  assert.equal(imported.workId, original.workId)
  assert.deepEqual(imported.rating, original.rating)
  assert.ok(imported.catalogIdentifiers.some(id => id.url === 'https://bgm.tv/subject/5961'))
  assert.ok(imported.sources.some(source => source.url === 'https://bgm.tv/subject/5961'))
  const results = api.getPublicWorkList({ query: 'Innocent Lovers', collection: 'discovery' }).items
  assert.equal(results.filter(work => work.workId === original.workId).length, 1)
  assert.equal(all.filter(work => ['24954', '62246'].includes(work.workId)).length, 1)
  assert.notEqual(api.getPublicWorkById('24955').workId, original.workId)
})

test('a translation shared by arts and discovery stays in both collections with one rating', () => {
  const book = api.getPublicWorkById('70000')
  assert.equal(book.collection, 'arts')
  assert.equal(api.getPublicWorkById('67138').workId, book.workId)
  assert.equal(all.filter(work => ['70000', '67138'].includes(work.workId)).length, 1)
  assert.ok(book.rating.grade)
  for (const collection of ['arts', 'discovery']) {
    for (const query of ['鱷魚手記', 'ある鰐の手記', '67138']) {
      const result = api.getPublicWorkList({ collection, query })
      assert.equal(result.total, 1)
      assert.equal(result.items[0].workId, book.workId)
      assert.equal(list({ collection, query }).total, 0)
    }
  }
})

test('the queue contains every visible ungraded work once, following the saved order across pages', () => {
  const pending = new Set(all.filter(work => !work.rating.grade).map(work => work.workId))
  const { order } = JSON.parse(readFileSync('data/public-release/review-order/order.json', 'utf8'))
  const saved = order.map(([id]) => id).filter(id => pending.has(id))
  assert.equal(new Set(saved).size, saved.length)
  const known = new Set(saved)
  const expected = [...saved, ...[...pending].filter(id => !known.has(id)).sort((a, b) => Number(a) - Number(b))]
  const count = list({ limit: 1 }).total
  assert.equal(count, pending.size)
  for (let offset = 0; offset < count; offset += 100) {
    const { items } = list({ offset, limit: 100 })
    assert.deepEqual(items.map(work => work.workId), expected.slice(offset, offset + 100))
    assert.ok(items.every((work, i) => work.reviewPriority.rank === offset + i + 1))
  }
  const rated = all.find(work => work.rating.grade)
  assert.equal(list({ query: rated.workId }).total, 0)
})

test('edition and collection filters preserve the global rank', () => {
  const works = all.filter(work => work.collection === 'arts' || work.collections?.includes('arts'))
  assert.ok(works.some(work => work.media.type === 'musical'))
  assert.ok(works.some(work => work.media.type === 'television'))
  for (const work of works) assert.ok(work.sources.some(source => source.url === work.summary?.sourceUrl))
  const { items, total } = list({ collection: 'arts', limit: 100 })
  assert.equal(total, works.filter(work => !work.rating.grade).length)
  assert.ok(items.every((w, i) => i === 0 || items[i - 1].reviewPriority.rank < w.reviewPriority.rank))
  for (const media of ['film', 'television', 'play', 'musical', 'poem']) {
    const format = api.getPublicWorkList({ collection: 'arts', media, limit: 100 })
    assert.equal(format.total, works.filter(work => work.media.type === media).length)
    assert.ok(format.items.every(work => work.media.type === media))
  }
  const versions = api.getPublicWorkList({ query: 'Fingersmith', limit: 20 }).items
  assert.ok(versions.some(work => work.media.group === 'novel'))
  assert.ok(versions.some(work => work.media.group === 'other'))
})
