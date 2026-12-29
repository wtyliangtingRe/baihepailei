import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewedProviderAliases } from '../src/lib/reviewedProviderAliases.cjs'
import { loadPublicRelease } from '../scripts/lib/load-public-release.mjs'

const samples = ['A', 'B', 'C'].map((workId, index) => ({
  workId,
  title: index ? `Example (${index})` : 'Example',
  identity: { state: 'exact', provider: index ? 'bangumi-subject' : 'anilist',
    siteId: index ? `catalog-bangumi-${index}` : 'catalog-anilist-3' },
  media: { group: 'manga' },
}))

function example() {
  const editions = {
    B: { siteId: 'catalog-bangumi-1', volume: 1, publisherUrl: 'https://publisher.test/1' },
    C: { siteId: 'catalog-bangumi-2', volume: 2, publisherUrl: 'https://publisher.test/2' },
  }
  return {
    groupId: 'volumes', workIds: ['A', 'B', 'C'], primaryWorkId: 'A',
    sources: ['https://bgm.tv/subject/1', 'https://bgm.tv/subject/2', editions.B.publisherUrl, editions.C.publisherUrl],
    reviewedVolumes: { seriesSiteId: 'catalog-anilist-3', title: 'Example', editions },
  }
}

test('only a reviewed set can treat volumes as part of a manga series', () => {
  const group = example()
  const aliases = reviewedProviderAliases([group], samples)
  assert.deepEqual([...aliases], [['B', 'catalog-bangumi-1'], ['C', 'catalog-bangumi-1']])
  assert.equal(samples[2].identity.siteId, 'catalog-bangumi-2')
  delete group.reviewedVolumes
  assert.equal(reviewedProviderAliases([group], samples).size, 0)
})

test('an inconsistent volume identity, source, title or medium prevents the entire merge', () => {
  for (const change of [
    group => { group.primaryWorkId = 'B' },
    group => { group.reviewedVolumes.seriesSiteId = 'catalog-anilist-7' },
    group => { delete group.reviewedVolumes.editions.C },
    group => { group.reviewedVolumes.editions.C.volume = 1 },
    group => { group.reviewedVolumes.editions.C.siteId = 'catalog-bangumi-8' },
    group => { group.sources.pop() },
    group => { group.sources.shift() },
    (_, rows) => { rows[2].media.group = 'anime' },
    (_, rows) => { rows[2].title = 'Another title (2)' },
    (_, rows) => { rows[2].identity.state = 'partial' },
  ]) {
    const group = example()
    const rows = structuredClone(samples)
    change(group, rows)
    assert.throws(() => reviewedProviderAliases([group], rows), /volume/)
  }
})

test('a legacy volume needs a matching local key, series, catalogue and print record', () => {
  const group = example()
  group.workIds.pop()
  delete group.reviewedVolumes.editions.C
  group.reviewedVolumes.seriesSiteId = 'catalog-bangumi-3'
  const printEdition = { isbn: '9784832242289', url: 'https://www.books.or.jp/book-details/9784832242289' }
  group.sources.push('https://bgm.tv/subject/3', printEdition.url)
  const rows = samples.slice(0, 2).map(row => ({
    ...row, identity: { state: 'partial', provider: 'other', siteId: 'work:mgv2-' + row.workId },
  }))
  const bindings = new Map(rows.map(({ workId, identity, media, title }, index) => [workId, {
    workId, media, catalogSiteId: identity.siteId, catalogTitle: title, originalTitle: title,
    url: 'https://bgm.tv/subject/' + (index ? 1 : 3), siteId: 'catalog-bangumi-' + (index ? 1 : 3),
    ...(index && { printEdition }),
  }]))
  const resolve = map => reviewedProviderAliases([group], rows, undefined, undefined, map)
  assert.deepEqual([...resolve(bindings)], [['B', 'work:mgv2-A']])
  const peer = { workId: 'D', title: 'Series', identity: samples[0].identity, media: { group: 'manga' } }
  const shared = structuredClone(group)
  shared.workIds.push('D')
  shared.sources.push('https://anilist.co/manga/3')
  shared.reviewedVolumes.seriesPeer = { workId: 'D', siteId: 'catalog-anilist-3', title: 'Series' }
  const resolveShared = (g, r) => reviewedProviderAliases([g], [...rows, r], undefined, undefined, bindings)
  assert.deepEqual([...resolveShared(shared, peer)], [['B', 'work:mgv2-A']])
  for (const mutate of [
    g => { delete g.reviewedVolumes.seriesPeer },
    g => { g.sources.pop() },
    g => { g.reviewedVolumes.seriesPeer.workId = 'B' },
    g => { g.reviewedVolumes.seriesPeer.siteId = 'catalog-anilist-9' },
    g => { g.reviewedVolumes.seriesPeer.title = 'Another manga' },
    (_, r) => { r.media.group = 'anime' },
    (_, r) => { r.identity.state = 'partial' },
  ]) {
    const g = structuredClone(shared)
    const r = structuredClone(peer)
    mutate(g, r)
    assert.throws(() => resolveShared(g, r), /volume/)
  }
  for (const mutate of [
    map => map.delete('A'), map => map.delete('B'),
    map => { map.get('B').originalTitle = 'Another (1)' },
    map => { map.get('A').catalogSiteId = 'work:mgv2-B' },
    map => { delete map.get('B').printEdition },
    map => { delete map.get('B').printEdition.isbn },
    map => { map.get('B').printEdition.url = 'https://publisher.test/99' },
  ]) {
    const map = structuredClone(bindings)
    mutate(map)
    assert.throws(() => resolve(map), /volume/)
  }
  for (const suffix of ['01', '001', '02']) {
    const title = `Example (${suffix})`
    rows[1].title = title
    const map = structuredClone(bindings)
    map.get('B').catalogTitle = title
    assert.throws(() => resolve(map), /volume/)
    map.get('B').originalTitle = title
    if (suffix === '01') assert.equal(resolve(map).get('B'), 'work:mgv2-A')
    else assert.throws(() => resolve(map), /volume/)
  }
})

test('reviewed series retain their volume identities and keep adaptations separate', () => {
  const { getPublicWorkById } = loadPublicRelease(process.cwd())
  const manga = getPublicWorkById('13380')
  assert.equal(manga.media.group, 'manga')
  assert.doesNotMatch(manga.title, /\([2-5]\)$/)
  for (const [id, source] of [['33028', '111592'], ['33029', '111593'], ['33036', '134892'], ['32910', '152265']]) {
    assert.equal(getPublicWorkById(id).workId, '13380')
    assert.ok(manga.catalogIdentifiers.some(row => row.siteId === `catalog-bangumi-${source}`))
  }
  const bamboo = getPublicWorkById('6907')
  assert.equal(bamboo.media.group, 'manga')
  assert.equal(getPublicWorkById('6906').media.group, 'anime')
  for (const [id, source] of [['32746', '8569'], ['32747', '8571']]) {
    assert.equal(getPublicWorkById(id).workId, '6907')
    assert.ok(bamboo.catalogIdentifiers.some(row => row.siteId === `catalog-bangumi-${source}`))
  }
  const sekai = getPublicWorkById('3840')
  assert.equal(sekai.workId, '4037')
  assert.ok(sekai.printEditions.some(book => book.isbn === '9784832242289'))
  for (const source of ['61558', '61559']) {
    assert.ok(sekai.catalogIdentifiers.some(row => row.siteId === `catalog-bangumi-${source}`))
  }
  const sorani = getPublicWorkById('4398')
  assert.equal(sorani.workId, '3860')
  assert.equal(getPublicWorkById('29453').workId, '3860')
  // The primary snapshot already has its exact AniList identity. Only
  // recovered catalogue bindings live in catalogIdentifiers.
  assert.ok(sorani.sources.some(source => source.url === 'https://anilist.co/manga/87032'))
  assert.ok(sorani.aliases.includes('Yorumori no Kuni no Sora ni'))
  assert.ok(sorani.printEditions.some(book => book.isbn === '9784832243026'))
  for (const source of ['68273', '78983']) {
    assert.ok(sorani.catalogIdentifiers.some(row => row.siteId === `catalog-bangumi-${source}`))
  }
})
