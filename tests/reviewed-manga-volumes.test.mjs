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

test('Houseki no Kuni keeps its manga identity and all four volume identifiers', () => {
  const { getPublicWorkById } = loadPublicRelease(process.cwd())
  const manga = getPublicWorkById('13380')
  assert.equal(manga.media.group, 'manga')
  assert.doesNotMatch(manga.title, /\([2-5]\)$/)
  for (const [id, source] of [['33028', '111592'], ['33029', '111593'], ['33036', '134892'], ['32910', '152265']]) {
    assert.equal(getPublicWorkById(id).workId, '13380')
    assert.ok(manga.catalogIdentifiers.some(row => row.siteId === `catalog-bangumi-${source}`))
  }
})
