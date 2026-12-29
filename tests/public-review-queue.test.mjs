import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadPublicRelease } from '../scripts/lib/load-public-release.mjs'

const api = loadPublicRelease(process.cwd())
const all = api.getPublicCreatorGraphInput()
const list = input => api.getPublicWorkList({ queue: 'priority', ...input })

test('an exact work title precedes substring hits across search pages', () => {
  const first = api.getPublicWorkList({ query: '  kYrIe  ', limit: 1 })
  const rest = api.getPublicWorkList({ query: 'Kyrie', offset: 1, limit: 4 })
  const together = api.getPublicWorkList({ query: 'kyrie', limit: 5 })
  assert.equal(first.items[0].workId, '17344')
  assert.ok(first.total > 5)
  assert.equal(rest.total, first.total)
  assert.deepEqual([...first.items, ...rest.items], together.items)
  assert.ok(rest.items.every(work => work.workId !== '17344'))
  assert.equal(api.getPublicWorkList({ query: 'work 17344' }).total, 1)
  assert.equal(list({ query: 'Kyrie' }).items.some(work => work.workId === '17344'), false)
})

test('legacy publisher URLs point to the right work in every public evidence field', () => {
  // Read the original query bytes without treating them as UTF-8.
  const decode = new TextDecoder('euc-jp', { fatal: true })
  for (const [id, title] of [
    ['14195', 'いつか私は、君を裏切る'],
    ['19577', '元アイドルのハロー！ワーク'],
    ['32625', 'レーカン！'],
    ['60506', 'ようこそ幻界集落へ！'],
    ['61095', '謎のリリリス'],
    ['61182', 'ゆめぐりっ！'],
  ]) {
    const work = api.getPublicWorkById(id)
    const { rating } = work
    const urls = [
      work.summary?.sourceUrl,
      ...work.sources.map(source => source.url),
      rating.evidenceUrl,
      ...(rating.evidenceSources || []).map(source => source.url),
      ...(rating.supportingSources || []).map(source => source.url),
      ...(rating.sourceFindings || []).flatMap(finding => finding.urls),
    ].filter(url => url?.startsWith('https://houbunsha.co.jp/comics/detail.php?p='))
    assert.ok(urls.length > 0, id)
    for (const url of urls) {
      const query = new URL(url).search.slice(3)
      assert.match(query, /^(?:%[A-F0-9]{2})+$/)
      const bytes = Buffer.from(query.replaceAll('%', ''), 'hex')
      assert.equal(decode.decode(bytes), title, id)
    }
  }

  const episode = api.getPublicWorkById('29575').rating.supportingSources.map(source => source.url)
  assert.ok(episode.includes('https://www.toei-anim.co.jp/tv/yugioh/story/1_display014.html'))
  assert.ok(episode.includes('https://lineup.toei-anim.co.jp/ja/tv/yugioh/'))
})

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
