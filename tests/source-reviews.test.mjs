import test from 'node:test'
import assert from 'node:assert/strict'
import { loadPublicModule, loadPublicRelease } from '../scripts/lib/load-public-release.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const { resolveReview, matchesReviewEdition, mergeSourceReviewDeltas } = loadPublicModule(process.cwd(), 'src/lib/sourceReview.ts')
const { PUBLIC_GRADES, getPublicWorkById, getPublicWorkList, getPublicReleaseManifest, getPublicRecentWorks } = loadPublicRelease(process.cwd())
const finding = (kind, grade, code) => ({ kind, grade, classes: [code], urls: [`https://example.org/${kind}`] })
const resolveRow = review => resolveReview(review, {state:'not_assessed',classes:[]}, PUBLIC_GRADES)
const resolve = findings => resolveRow({workId:'1', rationale:'test', findings})
const official = finding('official', 'S', 'S-RELATIONSHIP')
const community = finding('community', 'E', 'E-PAST-MALE-ROMANCE')
test('a lower supported grade intercepts from either source, independently of input order', () => {
  for (const findings of [[official, community], [community, official]]) {
    const result = resolve(findings)
    assert.equal(result.grade, 'E')
    assert.equal(result.decidingSource, 'community')
    assert.equal(result.evidenceUrl, community.urls[0])
  }
  assert.equal(resolve([finding('official','F','F-MALE-ROMANTIC-AXIS'),community]).decidingSource, 'official')
})
test('equal decisions prefer official evidence and community evidence can stand alone', () => {
  assert.equal(resolve([community, {...community, kind:'official'}]).decidingSource, 'official')
  assert.equal(resolve([community]).decidingSource, 'community')
})
test('a recovered book must match its original title, valid ISBN and edition page', () => {
  const edition = { catalogTitle: '青い花 (01)', isbn: '9784778320058', media: 'manga',
    sourceUrl: 'https://www.ohtabooks.com/publish/2005/12/15202731.html' }
  const row = { siteId: null, edition }
  assert.ok(matchesReviewEdition(row, edition.catalogTitle, null))
  assert.equal(matchesReviewEdition(row, '青い花 (02)', null), false)
  assert.equal(matchesReviewEdition(row, edition.catalogTitle, 'different-edition'), false)
  for (const changes of [{ isbn: '9784778320059' }, { sourceUrl: 'invalid' }, { sourceUrl: 'https://www.ohtabooks.com' }]) {
    assert.equal(matchesReviewEdition({ ...row, edition: { ...edition, ...changes } }, edition.catalogTitle, null), false)
  }
  const restored = { catalogTitle: edition.catalogTitle, siteId: 'catalog-bangumi-5663', isbn: edition.isbn }
  assert.ok(matchesReviewEdition(row, edition.catalogTitle, null, restored))
  assert.ok(matchesReviewEdition({ siteId: restored.siteId }, edition.catalogTitle, null, restored))
  assert.equal(matchesReviewEdition({ siteId: 'catalog-bangumi-1' }, edition.catalogTitle, null, restored), false)
  assert.equal(matchesReviewEdition(row, edition.catalogTitle, null, { ...restored, isbn: '9784778320065' }), false)
  const book = getPublicWorkById('32740')
  assert.equal(book.media.format, '漫画单行本')
  assert.equal(book.rating.grade, 'F')
  assert.ok(book.sources.some(s => s.url === edition.sourceUrl && s.title.includes(edition.isbn)))
})
test('every reviewed source identity resolves to a visible grade at least as conservative as its findings', () => {
  const readRows = path => readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse)
  const baseReviews = readRows('data/public-release/review-20261121/reviews.jsonl')
  const deltaPath = 'data/public-release/review-20261121/review-deltas.jsonl'
  const reviews = mergeSourceReviewDeltas(baseReviews, existsSync(deltaPath) ? readRows(deltaPath) : [])
  const manifest = JSON.parse(readFileSync('data/public-release/review-20261121/manifest.json', 'utf8'))
  const payload = readFileSync('data/public-release/review-20261121/reviews.jsonl')
  assert.equal(createHash('sha256').update(payload).digest('hex'), manifest.sha256)
  assert.equal(baseReviews.length, manifest.publishedReviewRows)
  const baseDir = 'data/public-release/v4/'
  const base = JSON.parse(readFileSync(baseDir+'manifest.json', 'utf8'))
  const catalog = new Map(base.shards.flatMap(s => readRows(baseDir+s.file)).map(w => [w.workId, w]))
  const recovered = new Map(readRows('data/public-release/identity-20261121/recovered-bangumi.jsonl')
    .map(row => [row.workId, row]))
  const grades = {...base.gradeCounts}
  const covered = new Set()
  const canonicalFindings = new Map()
  for (const row of reviews) {
    const before = catalog.get(row.workId)
    assert.ok(matchesReviewEdition(row, before.title, before.identity.siteId, recovered.get(row.workId)), row.workId)
    assert.ok(!covered.has(row.workId))
    covered.add(row.workId)
    const expected = [...row.findings].sort((a,b) => PUBLIC_GRADES.indexOf(b.grade)-PUBLIC_GRADES.indexOf(a.grade) ||
      Number(b.kind === 'official')-Number(a.kind === 'official'))[0]
    if (before.rating.grade) grades[before.rating.grade]--
    grades[expected.grade]++
    const shown = getPublicWorkById(row.workId)
    assert.ok(PUBLIC_GRADES.indexOf(shown.rating.grade) >= PUBLIC_GRADES.indexOf(expected.grade), row.workId)
    const tags = shown.publicTags.filter(t => t.group === '评级来源')
    assert.ok(tags.length <= 1)
    if (!canonicalFindings.has(shown.workId)) canonicalFindings.set(shown.workId, [])
    canonicalFindings.get(shown.workId).push(...row.findings)
  }
  for (const [workId, findings] of canonicalFindings) {
    const work = getPublicWorkById(workId)
    const winning = findings.filter(f => f.grade === work.rating.grade)
    if (!winning.length) continue // A more conservative historical member can decide the merged grade.
    const kind = winning.some(f => f.kind === 'official') ? 'official' : 'community'
    assert.equal(work.rating.decidingSource, kind, workId)
    assert.deepEqual(work.publicTags.filter(t => t.group === '评级来源').map(t => t.key), ['source-'+kind], workId)
  }
  assert.equal(baseReviews.filter(row => !catalog.get(row.workId).rating.grade).length, manifest.newlyRatedSourceRecords)
  const effectiveNewlyRated = reviews.filter(row => !catalog.get(row.workId).rating.grade).length
  const intake = JSON.parse(readFileSync('data/public-release/identity-20261121/recent-works.json', 'utf8'))
  const newlyListed = intake.entries.filter(entry => entry.edition)
  const featuredIds = new Set(getPublicRecentWorks().map(({ work }) => work.workId))
  const allIntakeIds = new Set(getPublicRecentWorks({ includeCatalogOnly: true }).map(({ work }) => work.workId))
  for (const entry of newlyListed) {
    assert.ok(allIntakeIds.has(entry.workId), entry.workId)
    assert.equal(featuredIds.has(entry.workId), !entry.catalogOnly, entry.workId)
  }
  for (const { workId, edition } of newlyListed) {
    const work = getPublicWorkById(workId)
    const expected = resolveRow(edition.review)
    assert.equal(work.rating.grade, expected.grade, edition.title)
    assert.equal(work.rating.decidingSource, expected.decidingSource, edition.title)
    assert.deepEqual(work.publicTags.filter(t => t.group === '评级来源').map(t => t.key),
      ['source-' + expected.decidingSource])
    grades[expected.grade]++
  }
  const collectionReviews = folder => readFileSync(`data/public-release/${folder}/reviews.jsonl`, 'utf8')
    .split(/\r?\n/).filter(Boolean).map(JSON.parse)
  const discoveryReviews = collectionReviews('tag-discovery')
  const allCollectionReviews = [...discoveryReviews, ...collectionReviews('world-arts')]
  // These two source records had a less conservative assessment than the
  // other member of their reviewed edition. Check both sides, not just the UI.
  const intercepted = new Map([
    ['62737', { primary: '21986', sourceGrade: 'B', finalGrade: 'D' }],
    ['61444', { primary: '60471', sourceGrade: 'C', finalGrade: 'D' }],
  ])
  for (const review of allCollectionReviews) {
    const work = getPublicWorkById(review.workId)
    const expected = resolveRow(review)
    const edition = intercepted.get(review.workId)
    if (edition) {
      assert.equal(work.workId, edition.primary)
      assert.equal(expected.grade, edition.sourceGrade)
      assert.ok(PUBLIC_GRADES.indexOf(edition.finalGrade) > PUBLIC_GRADES.indexOf(expected.grade))
      intercepted.delete(review.workId)
    }
    assert.equal(work.rating.grade, edition?.finalGrade ?? expected.grade, review.workId)
    assert.equal(work.rating.decidingSource, expected.decidingSource)
    assert.deepEqual(work.rating.continuity, expected.continuity, review.workId)
    for (const { workId } of expected.continuity || []) {
      assert.ok(['E', 'F'].includes(getPublicWorkById(workId)?.rating.grade), review.workId)
    }
    grades[expected.grade]++
  }
  assert.equal(intercepted.size, 0)
  const pending = getPublicWorkList({ collection: 'discovery', status: 'not_assessed', limit: 5 })
  // An intake alias can inherit an existing catalog assessment. Count each
  // visible edition once, even if both source records have their own review.
  const ratedIds = new Set(allCollectionReviews.map(row => getPublicWorkById(row.workId).workId))
  for (const row of catalog.values()) {
    if (row.rating.grade || covered.has(row.workId)) ratedIds.add(getPublicWorkById(row.workId).workId)
  }
  const discoveryIds = new Set()
  for (const row of readRows('data/public-release/tag-discovery/works.jsonl')) {
    const work = getPublicWorkById(row.workId)
    assert.ok(work.collection === 'discovery' || work.collections?.includes('discovery'), row.workId)
    assert.equal(Boolean(work.rating.grade), ratedIds.has(work.workId), row.workId)
    discoveryIds.add(work.workId)
  }
  assert.equal(discoveryIds.size, getPublicWorkList({ collection: 'discovery', limit: 1 }).total)
  assert.equal(pending.total, [...discoveryIds].filter(id => !ratedIds.has(id)).length)
  assert.ok(pending.items.every(work => !work.rating.grade && !work.rating.decidingSource))
  assert.equal(getPublicReleaseManifest().counts.ratedWorks, manifest.ratedSourceRecords - manifest.newlyRatedSourceRecords + effectiveNewlyRated + newlyListed.length + allCollectionReviews.length)
  assert.deepEqual(JSON.parse(JSON.stringify(getPublicReleaseManifest().gradeCounts)), grades)
})

test('source filters retain the deciding source when combined with grade and pagination', () => {
  for (const source of ['official', 'community']) {
    const samples = getPublicWorkList({ source, limit: 5, offset: 2 })
    assert.ok(samples.total > samples.items.length)
    assert.ok(samples.items.every(work => work.rating.decidingSource === source))
    const grade = samples.items[0].rating.grade
    const filtered = getPublicWorkList({ source, grade, limit: 3 })
    assert.ok(filtered.items.length)
    assert.ok(filtered.items.every(work => work.rating.decidingSource === source && work.rating.grade === grade))
  }
})

test('edition research can resolve an obsolete grade and retain a supported lower grade', () => {
  const cases = [
    ['10891', 'S', 'official', 'S-MARRIAGE'],
    ['11646', 'A', 'official', 'A-YURI-HAREM'],
    ['10579', 'D', 'community', 'D-GENERAL'],
    ['37189', 'E', 'official', 'E-PAST-MALE-ROMANCE'],
    ['38240', 'B', 'community', 'B-POWER-IMBALANCE'],
    ['38574', 'B', 'official', 'B-LIGHT'],
    ['6400', 'E', 'official', 'E-PAST-MALE-ROMANCE'],
    ['37354', 'E', 'official', 'E-PAST-MALE-ROMANCE'],
  ]
  for (const [workId, grade, source, code] of cases) {
    const work = getPublicWorkById(workId)
    assert.equal(work.rating.grade, grade, workId)
    assert.equal(work.rating.decidingSource, source, workId)
    assert.ok(work.rating.classes.includes(code), workId)
    assert.deepEqual(work.publicTags.filter(tag => tag.group === '评级来源').map(tag => tag.key), ['source-' + source], workId)
  }
})

test('review deltas replace only the expected prior row and are idempotent', () => {
  const keep = { workId: '9', siteId: 'site-9', rationale: 'untouched', findings: [official] }
  const before = { workId: '37354', siteId: 'site-37354', rationale: 'old', findings: [official] }
  const after = { ...before, rationale: 'revised', findings: [community] }
  const added = { ...after, workId: '6400', siteId: 'site-6400' }
  const base = [keep, before]
  const deltas = [{ prior: before, review: after }, { prior: null, review: added }]
  const merged = mergeSourceReviewDeltas(base, deltas)
  assert.deepEqual(merged, [keep, after, added])
  assert.equal(merged[0], keep)
  assert.deepEqual(base, [keep, before])
  assert.deepEqual(mergeSourceReviewDeltas(merged, deltas), merged)
  assert.throws(() => mergeSourceReviewDeltas([keep, { ...before, rationale: 'changed' }], deltas), /Stale/)
  assert.throws(() => mergeSourceReviewDeltas(base, [...deltas, deltas[0]]), /Invalid/)
  assert.throws(() => mergeSourceReviewDeltas([keep, before, before], deltas), /Duplicate/)
  assert.throws(() => mergeSourceReviewDeltas(base, [{ prior: keep, review: after }]), /Invalid/)
  assert.throws(() => mergeSourceReviewDeltas(base, [{ prior: null, review: after }]), /Stale/)
})
