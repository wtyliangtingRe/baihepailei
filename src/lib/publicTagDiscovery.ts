import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { publicTagsFor } from './radar/publicTags'
import { resolveReview, type SourceReview } from './sourceReview'
import type { PublicGrade, PublicWorkRating, PublicWorkRecord, PublicWorkSource } from './publicRelease'
import type { CreditEdge, PublicCreator } from './publicCreatorGraph'

type Entry = Pick<PublicWorkRecord, 'workId' | 'title' | 'aliases' | 'localizedTitles' | 'media' | 'firstPublished' | 'summary'> & {
  catalogs: { provider: string; siteId: string; url: string; title: string; labels: string[]; tier?: string }[]
  additionalSources?: PublicWorkSource[]
  credits: { creatorId: string; kind: PublicCreator['kind']; role: string; name: string; sourceUrl: string }[]
}

export function readCatalogCollection(directory: string, grades: readonly PublicGrade[], collection: 'discovery' | 'arts') {
  const root = join(directory, '..', collection === 'arts' ? 'world-arts' : 'tag-discovery')
  function read<T>(file: string): T[] {
    return readFileSync(join(root, file + '.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
  }
  const reviews = new Map<string, SourceReview>()
  for (const row of read<SourceReview>('reviews')) {
    if (reviews.has(row.workId)) throw new Error('Repeated discovery review ' + row.workId)
    reviews.set(row.workId, row)
  }
  const entities = read<PublicCreator & { canonicalCreatorId?: string }>('entities')
  const redirects = new Map(entities.filter(entity => entity.canonicalCreatorId)
    .map(entity => [entity.creatorId, entity.canonicalCreatorId!]))
  const additions: PublicWorkRecord[] = []
  const credits = new Map<string, CreditEdge[]>()
  const ids = new Set<string>()
  for (const { catalogs, credits: rawCredits, additionalSources = [], ...metadata } of read<Entry>('works')) {
    const { workId, title, firstPublished } = metadata
    if (!/^\d{5,9}$/.test(workId) || credits.has(workId) || !title.trim() || !catalogs.length) {
      throw new Error('Invalid discovery work ' + workId)
    }
    const sources: PublicWorkSource[] = catalogs.map(catalog => {
      const url = new URL(catalog.url)
      if (url.protocol !== 'https:' || url.username || url.password || !catalog.labels.length || !catalog.siteId ||
          ids.has(catalog.siteId)) throw new Error('Invalid discovery source ' + catalog.siteId)
      ids.add(catalog.siteId)
      return { title: [catalog.title, ...catalog.labels].join(' · '), url: catalog.url, tier: catalog.tier || 'catalog' }
    })
    for (const item of additionalSources) {
      const url = new URL(item.url)
      if (url.protocol !== 'https:' || url.username || url.password || !item.title.trim()) throw new Error('Invalid collection source ' + workId)
      if (!sources.some(source => source.url === item.url)) sources.push(item)
    }
    if (metadata.summary && !sources.some(source => source.url === metadata.summary?.sourceUrl)) throw new Error('Unbound collection summary ' + workId)
    const edges = rawCredits.map(credit => {
      if (!sources.some(source => source.url === credit.sourceUrl)) throw new Error('Unbound discovery credit ' + workId)
      return { workId, creatorId: redirects.get(credit.creatorId) || credit.creatorId, creditKind: credit.kind, role: credit.role, name: credit.name,
        displayName: credit.name, sourceUrls: [credit.sourceUrl], bindingBasis: 'catalog_credit' }
    })
    credits.set(workId, edges)
    const review = reviews.get(workId)
    const initial = { state: 'not_assessed' as const, classes: [] }
    if (review && (!catalogs.some(catalog => catalog.siteId === review.siteId) || review.attributionOnly || review.edition)) {
      throw new Error('Discovery review belongs to a different work ' + workId)
    }
    const rating: PublicWorkRating = review ? { ...resolveReview(review, initial, grades), gradeReviewed: true } : initial
    if (review) {
      reviews.delete(workId)
      for (const finding of [...review.findings.flatMap(f => f.urls.map(url => ({ kind: f.kind, url }))), ...(review.supportingSources || [])]) {
        if (!sources.some(s => s.url === finding.url)) sources.push({
          title: finding.kind === 'official' ? '原作或官方资料' : '社区剧情核验', tier: finding.kind, url: finding.url,
        })
      }
    }
    const creditRows = (kind: PublicCreator['kind']) => rawCredits.filter(c => c.kind === kind)
      .map(({ name, role, sourceUrl }) => ({ name, role, sourceUrl }))
    additions.push({ schemaVersion: 'baihepailei-public-work-view-v2', ...metadata, collection,
      ...(firstPublished && { firstPublishedLabel: firstPublished,
        firstPublishedPrecision: firstPublished.length === 10 ? 'day' : firstPublished.length === 7 ? 'month' : 'year' }),
      sources, catalogIdentifiers: catalogs.map(({ provider, siteId, url }) => ({ provider, siteId, url })),
      creators: creditRows('person'), organizations: creditRows('organization'), rating,
      publicTags: publicTagsFor([], rating.classes),
    })
  }
  if (reviews.size) throw new Error('Unknown works in discovery reviews')
  return { additions, credits, entities, redirects }
}
