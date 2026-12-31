import { matchesReviewEdition, mergeSourceReviewDeltas, resolveReview, type SourceFinding, type SourceReview, type SourceReviewDelta } from './sourceReview'
import 'server-only'
import { storyInput } from './storyPolicy'
import { semanticScores } from './publicSemanticSearch'
import { searchCatalog, namesFor, searchWorks, prepareSearch } from './publicSearch'
import { readCatalogCollection } from './publicTagDiscovery'
import { buildReviewQueue, type PriorityReason } from './publicReviewQueue'
import { readRecentWorks } from './publicRecentWorks'

import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { addPublicMetadata, readPublicMetadata } from '@/lib/publicMetadata'
import { addBookCredits, addCatalogStaff, addVerifiedBookAuthors } from '@/lib/publicBibliography'
import { applyCatalogStaffIdentities } from '@/lib/publicCatalogStaffIdentities'
import { readHistoricalOrganizations } from '@/lib/publicHistoricalOrganizations'
import { mergeCredits } from '@/lib/publicDescriptiveMerge'
import { reviewedProviderAliases } from './reviewedProviderAliases.cjs'
import { addPrintPublisherCredits, applyBangumiMetadata, applyReviewedMetadata, readIdentityReview, type IdentityReview, type RecoveredBangumiWork } from '@/lib/publicIdentityReview'
import { readPublicCreatorGraph, withCreatorIds, type CreatorKind, type PublicCreatorGraph } from '@/lib/publicCreatorGraph'

import { isRadarRatingClass, radarClassDefinitions } from '@/lib/radar/ratingPolicy'
import { publicSearchTermsForRatingClass } from '@/lib/radar/publicSearchTerms'
import { publicTagsFor, type PublicTagKey } from '@/lib/radar/publicTags'

export const PUBLIC_GRADES = ['S', 'A', 'B', 'C', 'D', 'E', 'F'] as const
export const PUBLIC_RATING_STATES = [
  'rated',
  'research_record_only',
  'conflict',
  'blocked',
  'research_required',
  'not_assessed',
] as const
export const PUBLIC_MEDIA_GROUPS = ['anime', 'manga', 'novel', 'visual_novel', 'game', 'other', 'unknown'] as const
export const PUBLIC_ART_FORMATS = ['film', 'television', 'play', 'musical', 'poem'] as const
const mediaFilters: ReadonlySet<string> = new Set([...PUBLIC_MEDIA_GROUPS, ...PUBLIC_ART_FORMATS])
export function publicMediaFilter(value?: string): string {
  return value && mediaFilters.has(value) ? value : ''
}

export type PublicGrade = (typeof PUBLIC_GRADES)[number]
export type PublicRatingState = (typeof PUBLIC_RATING_STATES)[number]
export type PublicMediaGroup = (typeof PUBLIC_MEDIA_GROUPS)[number]

export type PublicCredit = {
  name: string
  role: string
  scope?: string
  sourceUrl?: string
  sourceUrls?: string[]
  creatorId?: string
  creatorKind?: CreatorKind
  originalName?: string
  originalNames?: string[]
}

export type PublicLocalizedTitle = {
  title: string
  language?: string
  region?: string
  kind?: 'original' | 'official' | 'localized' | 'romanized' | 'alias'
}

export type PublicCover = {
  url: string
  alt?: string
  width?: number
  height?: number
}

export type PublicWorkSource = {
  title: string
  url: string
  tier?: string
}

export type PublicWorkRating = {
  reviewMethod?: 'attribution' | 'assessment'
  gradeReviewed?: boolean
  decidingSource?: SourceFinding['kind']
  sourceFindings?: SourceFinding[]
  continuity?: SourceReview['continuity']
  supportingSources?: SourceReview['supportingSources']
  state: PublicRatingState
  grade?: PublicGrade
  bestGrade?: PublicGrade
  likelyGrade?: PublicGrade
  worstGrade?: PublicGrade
  class?: string
  classes: string[]
  mode?: string
  confidence?: string
  needsMoreResearch?: boolean
  reasoningSummary?: string
  evidenceUrl?: string
  evidenceSources?: { url: string; kind: 'official' | 'community' }[]
  uncertaintyKind?: 'evidence_insufficient'
}

type PublicCollection = 'discovery' | 'arts'

export type PublicWorkRecord = {
  schemaVersion: 'baihepailei-public-work-view-v2'
  collection?: PublicCollection
  /** All memberships for a reviewed edition shared by more than one collection. */
  collections?: PublicCollection[]
  reviewPriority?: { rank: number; reason?: PriorityReason }
  workId: string
  title: string
  aliases: string[]
  localizedTitles: PublicLocalizedTitle[]
  media: {
    group: PublicMediaGroup
    type: string
    format?: string
  }
  firstPublished?: string
  firstPublishedLabel?: string
  firstPublishedPrecision?: 'day' | 'month' | 'year' | 'unknown'
  printEditions?: Array<{ isbn: string; title: string; url: string; publisher?: string; onSale?: string; issued?: string }>
  cover?: PublicCover
  creators: PublicCredit[]
  organizations: PublicCredit[]
  publicTags: ReturnType<typeof publicTagsFor>
  summary?: {
    kind: 'source_summary' | 'identity_summary'
    text: string
    sourceUrl?: string
  }
  sources: PublicWorkSource[]
  catalogIdentifiers?: Array<{ provider: string; siteId: string; url: string }>
  rating: PublicWorkRating
}

// Earlier snapshots lost non-UTF-8 bytes in seven publisher links. Repair only those
// editions in the public view, after checking the original review and merge records.
// Houbunsha uses EUC-JP. URLSearchParams would corrupt these values a second time.
const restoredPublisherLinks = new Map<string, string>([
  ['14195', 'https://houbunsha.co.jp/comics/detail.php?p=%A4%A4%A4%C4%A4%AB%BB%E4%A4%CF%A1%A2%B7%AF%A4%F2%CE%A2%C0%DA%A4%EB'], // いつか私は、君を裏切る
  ['19577', 'https://houbunsha.co.jp/comics/detail.php?p=%B8%B5%A5%A2%A5%A4%A5%C9%A5%EB%A4%CE%A5%CF%A5%ED%A1%BC%A1%AA%A5%EF%A1%BC%A5%AF'], // 元アイドルのハロー！ワーク
  ['29575', 'https://www.toei-anim.co.jp/tv/yugioh/story/1_display014.html'],
  ['32625', 'https://houbunsha.co.jp/comics/detail.php?p=%A5%EC%A1%BC%A5%AB%A5%F3%A1%AA'], // レーカン！
  ['60506', 'https://houbunsha.co.jp/comics/detail.php?p=%A4%E8%A4%A6%A4%B3%A4%BD%B8%B8%B3%A6%BD%B8%CD%EE%A4%D8%A1%AA'], // ようこそ幻界集落へ！
  ['61095', 'https://houbunsha.co.jp/comics/detail.php?p=%C6%E6%A4%CE%A5%EA%A5%EA%A5%EA%A5%B9'], // 謎のリリリス
  ['61182', 'https://houbunsha.co.jp/comics/detail.php?p=%A4%E6%A4%E1%A4%B0%A4%EA%A4%C3%A1%AA'], // ゆめぐりっ！
])

function restorePublisherLinks(work: PublicWorkRecord) {
  const canonical = restoredPublisherLinks.get(work.workId)
  if (!canonical) return
  const prefix = canonical.startsWith('https://houbunsha.co.jp/') ?
    'https://houbunsha.co.jp/comics/detail.php?p=' : canonical + '?'
  const restore = (url: string) => url.startsWith(prefix) && url.includes('%EF%BF%BD') ? canonical : url
  const { rating, summary } = work
  if (summary?.sourceUrl) summary.sourceUrl = restore(summary.sourceUrl)
  if (rating.evidenceUrl) rating.evidenceUrl = restore(rating.evidenceUrl)
  for (const source of [...work.sources, ...(rating.evidenceSources || []), ...(rating.supportingSources || [])]) {
    source.url = restore(source.url)
  }
  for (const finding of rating.sourceFindings || []) finding.urls = finding.urls.map(restore)
}

type BasePublicWorkRecord = {
  schemaVersion: 'baihepailei-public-work-v1'
  workId: string
  ordinal: number
  title: string
  identity: {
    state: 'exact' | 'partial' | 'repair_required'
    provider: string
    siteId: string
    coverage: string
  }
  audited: boolean
  rating: {
    state: PublicRatingState
    grade?: PublicGrade
    bestGrade?: PublicGrade
    likelyGrade?: PublicGrade
    worstGrade?: PublicGrade
    class?: string
    mode?: string
    confidence?: string
    needsMoreResearch?: boolean
    reasoningSummary?: string
    reasonCode?: string
    source?: string
  }
}

type MediaEnrichment = {
  schemaVersion: 'baihepailei-public-media-enrichment-v1'
  rows: number
  groups: Array<{
    mediaGroup: string
    mediaType: string
    workIds: string[]
  }>
}

type WorkAssetEnrichment = {
  schemaVersion: 'baihepailei-public-work-asset-v1'
  workId: string
  aliases?: string[]
  localizedTitles?: PublicLocalizedTitle[]
  format?: string
  firstPublished?: string
  firstPublishedLabel?: string
  firstPublishedPrecision?: PublicWorkRecord['firstPublishedPrecision']
  cover?: PublicCover
  creators?: PublicCredit[]
  organizations?: PublicCredit[]
  publicTags?: PublicTagKey[]
  summary?: PublicWorkRecord['summary']
  sources?: PublicWorkSource[]
}

type RatingDetailEnrichment = {
  schemaVersion: 'baihepailei-public-rating-detail-v1'
  workId: string
  grade: PublicGrade
  mode?: string
  bestGrade?: PublicGrade
  likelyGrade?: PublicGrade
  worstGrade?: PublicGrade
  classes?: string[]
  reasoningSummary?: string
  evidenceUrl?: string
  evidenceSources?: { url: string; kind: 'official' | 'community' }[]
}

export type CatalogEquivalenceGroup = {
  schemaVersion: 'baihepailei-public-catalog-equivalence-v1'
  groupId: string
  decision: 'merge'
  workIds: string[]
  providerDuplicate?: { provider: string; siteIds: Record<string, string> }
  primaryWorkId?: string
  sources?: string[]
  reviewedVolumes?: {
    seriesSiteId: string
    title: string
    seriesPeer?: { workId: string; siteId: string; title: string }
    editions: Record<string, { siteId: string; volume: number; publisherUrl: string }>
  }
  resolvedMedia?: {
    group: PublicMediaGroup
    type: string
  }
}

type CatalogTitleEvidence = {
  schemaVersion: 'baihepailei-public-catalog-title-evidence-v1'
  workId: string
  titles: Array<PublicLocalizedTitle & { source?: string }>
  sources?: PublicWorkSource[]
}

export type PublicEnrichmentManifest = {
  schemaVersion: 'baihepailei-public-enrichment-manifest-v1'
  generatedAt: string
  bindingPolicy: string
  inheritedRatingsAllowed: boolean
  sources: {
    media: {
      blobSha: string
      rows: number
      file: string
      bytes: number
      sha256: string
    }
    workAssets: {
      blobSha: string
      rows: number
      summaries: number
      creatorCreditWorks: number
      organizationCreditWorks: number
      firstPublishedWorks: number
      file: string
      bytes: number
      sha256: string
    }
    ratingDetails: {
      frozenAssessmentRows: number
      authoredV24Rows: number
      uniqueRows: number
      authoredAuthorityBlobSha: string
      file: string
      bytes: number
      sha256: string
    }
  }
  displayRules: Record<string, boolean>
}

export type PublicReleaseManifest = {
  schemaVersion: 'baihepailei-public-release-manifest-v1'
  releaseId: string
  generatedAt: string
  displayIdentityBaseline?: string
  publicationPolicy: {
    currentDurableDataOnly: boolean
    waitForAdditionalData: boolean
    preserveFrozenHistory: boolean
    forceGradesForNonratingTerminalStates: boolean
    dUnclear: string
    catalogExclusions: Array<{ rows: number; reason: string }>
  }
  counts: {
    catalogWorks: number
    publicIdentityBindings: number
    partialIdentityBindings: number
    identityRepairRequired: number
    auditedWorks: number
    ratedWorks: number
    nonratingTerminalWorks: number
    notAssessedWorks: number
    ratingsNeedingMoreResearch: number
    dUnclearRatings: number
  }
  ratingStatusCounts: Record<PublicRatingState, number>
  nonratingTerminalBreakdown: Record<string, number>
  gradeCounts: Record<PublicGrade, number>
  invariants: Record<string, string | number | boolean>
  shards: Array<{ file: string; rows: number; bytes: number; sha256: string }>
}

export type PublicCatalogMergeStats = {
  sourceWorks: number
  visibleWorks: number
  sourcedPlotSummaries: number
  ratedVisibleWorks: number
  reviewedVisibleWorks: number
  mergedAway: number
  multiWorkGroups: number
  largestGroup: number
}

type PublicReleaseCache = {
  search: ReturnType<typeof searchCatalog>
  recent: ReturnType<typeof readRecentWorks>['featured']
  identityReview?: IdentityReview
  creatorGraph?: PublicCreatorGraph
  manifest: PublicReleaseManifest
  enrichmentManifest: PublicEnrichmentManifest
  records: PublicWorkRecord[]
  displayRecords: PublicWorkRecord[]
  reviewQueue: PublicWorkRecord[]
  byWorkId: Map<string, PublicWorkRecord>
  memberIdsByPrimary: Map<string, string[]>
  mergeStats: PublicCatalogMergeStats
}

declare global {
  var __baihepaileiPublicRelease: PublicReleaseCache | undefined
}

const gradeOrder = new Map(PUBLIC_GRADES.map((grade, index) => [grade, index]))
const stateOrder = new Map(PUBLIC_RATING_STATES.map((state, index) => [state, index]))
const terminalSelectionOrder = new Map<PublicRatingState, number>([
  ['conflict', 0],
  ['blocked', 1],
  ['research_required', 2],
  ['research_record_only', 3],
  ['not_assessed', 4],
  ['rated', 5],
])

function releaseDirectory(): string {
  const configured = String(process.env.BAIHEPAILEI_RELEASE_DIR || '').trim()
  return configured ? resolve(configured) : join(process.cwd(), 'data', 'public-release', 'v4')
}

function parseJsonLines<T>(content: string, file: string): T[] {
  return content
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      try {
        return JSON.parse(line) as T
      } catch (error) {
        throw new Error(`${file}:${index + 1} is not valid JSON: ${String(error)}`)
      }
    })
}

function normalizeMediaGroup(value: string): PublicMediaGroup {
  if (value === 'anime' || value === 'manga' || value === 'novel' || value === 'game' || value === 'other') {
    return value
  }
  if (value === 'visual_novel') return 'visual_novel'
  return 'unknown'
}

function normalizeMergeTitle(value: string): string {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, '')
}

function normalizeIdentityMergeTitle(value: string): string {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, '')
}

function mediaMergeBucket(group: PublicMediaGroup): string {
  if (group === 'game' || group === 'visual_novel') return 'game'
  if (group === 'other' || group === 'unknown') return 'unknown'
  return group
}

function mergeRating(
  base: BasePublicWorkRecord['rating'],
  detail: RatingDetailEnrichment | undefined,
): PublicWorkRating {
  const matchingDetail = detail?.grade === base.grade ? detail : undefined
  const baseClass = base.class && isRadarRatingClass(base.class) ? base.class : undefined
  const classes = [...new Set([
    ...(baseClass ? [baseClass] : []),
    ...(matchingDetail?.classes || []).filter(isRadarRatingClass),
  ])]

  return {
    state: base.state,
    grade: base.grade,
    bestGrade: base.bestGrade || matchingDetail?.bestGrade,
    likelyGrade: base.likelyGrade || matchingDetail?.likelyGrade,
    worstGrade: base.worstGrade || matchingDetail?.worstGrade,
    class: baseClass || classes[0],
    classes,
    mode: base.mode || matchingDetail?.mode,
    confidence: base.confidence,
    needsMoreResearch: base.needsMoreResearch,
    reasoningSummary: base.reasoningSummary || matchingDetail?.reasoningSummary,
    evidenceUrl: matchingDetail?.evidenceUrl,
    evidenceSources: matchingDetail?.evidenceSources,
    uncertaintyKind: base.class === 'D-UNCLEAR' ? 'evidence_insufficient' : undefined,
  }
}

function toPublicRecord(
  base: BasePublicWorkRecord,
  media: PublicWorkRecord['media'] | undefined,
  asset: WorkAssetEnrichment | undefined,
  detail: RatingDetailEnrichment | undefined,
): PublicWorkRecord {
  const rating = mergeRating(base.rating, detail)
  return {
    schemaVersion: 'baihepailei-public-work-view-v2',
    workId: base.workId,
    title: base.title,
    aliases: asset?.aliases || [],
    localizedTitles: asset?.localizedTitles || [],
    media: { ...(media || { group: 'unknown', type: 'unknown' }), format: asset?.format },
    firstPublished: asset?.firstPublished,
    firstPublishedLabel: asset?.firstPublishedLabel,
    firstPublishedPrecision: asset?.firstPublishedPrecision,
    cover: asset?.cover,
    creators: asset?.creators || [],
    organizations: asset?.organizations || [],
    publicTags: publicTagsFor(asset?.publicTags, rating.classes),
    summary: asset?.summary,
    sources: asset?.sources || [],
    rating,
  }
}

function uniqueStrings(values: string[], excludedTitle?: string): string[] {
  const seen = new Set<string>()
  const excluded = normalizeMergeTitle(excludedTitle || '')
  const result: string[] = []
  for (const raw of values) {
    const value = String(raw || '').trim()
    const key = normalizeMergeTitle(value)
    if (!value || !key || key === excluded || seen.has(key)) continue
    seen.add(key)
    result.push(value)
  }
  return result
}

function uniqueIdentityMergeNames(record: PublicWorkRecord): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of [
    record.title,
    ...record.aliases,
    ...record.localizedTitles.map((title) => title.title),
  ]) {
    const value = String(raw || '').trim()
    const key = normalizeIdentityMergeTitle(value)
    if (!value || key.length < 2 || seen.has(key)) continue
    seen.add(key)
    result.push(value)
  }
  return result
}

function uniqueLocalizedTitles(values: PublicLocalizedTitle[]): PublicLocalizedTitle[] {
  const seen = new Set<string>()
  const result: PublicLocalizedTitle[] = []
  for (const value of values) {
    const title = String(value.title || '').trim()
    const normalized = normalizeMergeTitle(title)
    if (!normalized) continue
    const key = [normalized, value.language || '', value.region || '', value.kind || ''].join('|')
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ ...value, title })
  }
  return result
}

function uniqueCredits(values: PublicCredit[]): PublicCredit[] {
  return mergeCredits(values)
}

function uniqueSources(values: PublicWorkSource[]): PublicWorkSource[] {
  const seen = new Set<string>()
  return values.filter((source) => {
    const key = String(source.url || '').trim() || `${source.title}|${source.tier || ''}`
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function recordRichness(record: PublicWorkRecord): number {
  return (
    (record.rating.state === 'rated' ? 10_000 : record.rating.state === 'not_assessed' ? 0 : 4_000) +
    record.localizedTitles.length * 25 +
    record.aliases.length * 15 +
    record.creators.length * 80 +
    record.organizations.length * 80 +
    record.sources.length * 20 +
    record.publicTags.length * 15 +
    (record.summary?.text.length || 0) +
    (record.cover ? 120 : 0) +
    (record.firstPublished ? 80 : 0) +
    record.rating.classes.length * 80 +
    (record.rating.reasoningSummary?.length || 0)
  )
}

export function selectMergedRating(records: PublicWorkRecord[]): PublicWorkRating {
  const rated = records.filter((record) => record.rating.state === 'rated' && record.rating.grade)
  let candidates: PublicWorkRecord[]
  if (rated.length) {
    const worstIndex = Math.max(...rated.map((record) => gradeOrder.get(record.rating.grade as PublicGrade) ?? -1))
    candidates = rated.filter((record) => (gradeOrder.get(record.rating.grade as PublicGrade) ?? -1) === worstIndex)
  } else {
    const bestTerminalRank = Math.min(...records.map((record) => terminalSelectionOrder.get(record.rating.state) ?? 99))
    candidates = records.filter((record) => (terminalSelectionOrder.get(record.rating.state) ?? 99) === bestTerminalRank)
  }

  const selected = [...candidates].sort((left, right) => recordRichness(right) - recordRichness(left))[0] || records[0]
  const selectedGrade = selected.rating.grade
  const sameGrade = selectedGrade
    ? records.filter((record) => record.rating.grade === selectedGrade)
    : candidates
  const classes = [...new Set(sameGrade.flatMap((record) => record.rating.classes))]
    .filter((ratingClass) => {
      if (!isRadarRatingClass(ratingClass)) return false
      return !selectedGrade || radarClassDefinitions[ratingClass].grade === selectedGrade
    })
  // A reason and its evidence are one assessment: records with the same grade
  // may describe different facts, so an unrelated URL must not be attached to it.
  const reasonRecord = [...sameGrade]
    .filter((record) => Boolean(record.rating.reasoningSummary))
    .sort((left, right) => Number(right.rating.decidingSource === 'official') - Number(left.rating.decidingSource === 'official') ||
      Number(Boolean(right.rating.decidingSource)) - Number(Boolean(left.rating.decidingSource)) ||
      (right.rating.reasoningSummary?.length || 0) - (left.rating.reasoningSummary?.length || 0))[0]
  const evidenceRecord = reasonRecord || (selected.rating.evidenceUrl ? selected : sameGrade.find((record) => record.rating.evidenceUrl))

  const reviewedFindings = [...new Map(records.flatMap(record => record.rating.sourceFindings || [])
    .map(finding => [JSON.stringify(finding), finding])).values()]
  return {
    ...selected.rating,
    class: selected.rating.class && classes.includes(selected.rating.class)
      ? selected.rating.class
      : classes[0],
    classes,
    reasoningSummary: reasonRecord?.rating.reasoningSummary,
    reviewMethod: evidenceRecord?.rating.reviewMethod,
    ...(selectedGrade && candidates.some(record => record.rating.reviewMethod === 'assessment') && { gradeReviewed: true }),
    decidingSource: evidenceRecord?.rating.decidingSource,
    continuity: classes.includes('C-CONTINUITY-EF')
      ? [...new Map(sameGrade.flatMap(record => record.rating.continuity || [])
          .map(link => [link.workId + '|' + link.character, link])).values()]
      : undefined,
    supportingSources: sameGrade.some(record => record.rating.supportingSources?.length)
      ? [...new Map(sameGrade.flatMap(record => record.rating.supportingSources || [])
          .map(source => [source.kind + '|' + source.url, source])).values()]
      : undefined,
    sourceFindings: reviewedFindings.length ? reviewedFindings : undefined,
    evidenceUrl: evidenceRecord?.rating.evidenceUrl,
    evidenceSources: evidenceRecord?.rating.evidenceSources,
    needsMoreResearch: records.some((record) => record.rating.needsMoreResearch),
    uncertaintyKind: selectedGrade === 'D' && records.some((record) => record.rating.uncertaintyKind)
      ? 'evidence_insufficient'
      : selected.rating.uncertaintyKind,
  }
}

function selectPublishedMetadata(records: PublicWorkRecord[]) {
  const dated = records.filter((record) => record.firstPublished).sort((left, right) =>
    String(left.firstPublished).localeCompare(String(right.firstPublished)),
  )[0]
  return {
    firstPublished: dated?.firstPublished || records.find((record) => record.firstPublished)?.firstPublished,
    firstPublishedLabel: dated?.firstPublishedLabel || records.find((record) => record.firstPublishedLabel)?.firstPublishedLabel,
    firstPublishedPrecision: dated?.firstPublishedPrecision || records.find((record) => record.firstPublishedPrecision)?.firstPublishedPrecision,
  }
}

function mergeRecordGroup(
  records: PublicWorkRecord[],
  ordinals: Map<string, number>,
  titleEvidenceByWorkId: Map<string, CatalogTitleEvidence>,
  resolvedMedia?: CatalogEquivalenceGroup['resolvedMedia'],
  stablePrimaryWorkId?: string,
): PublicWorkRecord {
  const primary = records.find(record => record.workId === stablePrimaryWorkId) || [...records].sort((left, right) => {
    const richness = recordRichness(right) - recordRichness(left)
    if (richness) return richness
    return (ordinals.get(left.workId) ?? Number.MAX_SAFE_INTEGER) -
      (ordinals.get(right.workId) ?? Number.MAX_SAFE_INTEGER)
  })[0]
  const titleEvidence = records.flatMap((record) => {
    const evidence = titleEvidenceByWorkId.get(record.workId)
    return evidence ? [evidence] : []
  })
  const localizedTitles = uniqueLocalizedTitles([
    ...records.flatMap((record) => record.localizedTitles),
    ...titleEvidence.flatMap((evidence) => evidence.titles.map((title) => ({
      title: title.title,
      language: title.language,
      region: title.region,
      kind: title.kind,
    }))),
  ])
  const aliases = uniqueStrings([
    ...records.flatMap((record) => [record.title, ...record.aliases]),
  ], primary.title)
  const mediaSource = primary.media.group !== 'unknown' && primary.media.group !== 'other'
    ? primary
    : records.find((record) => record.media.group !== 'unknown' && record.media.group !== 'other') || primary
  const summary = [...records]
    .map((record) => record.summary)
    .filter((value): value is NonNullable<PublicWorkRecord['summary']> => Boolean(value))
    .sort((left, right) => right.text.length - left.text.length)[0]
  const cover = primary.cover || records.find((record) => record.cover)?.cover
  const publication = selectPublishedMetadata(records)
  const publicTags = [...new Map(
    records.flatMap((record) => record.publicTags).map((tag) => [tag.key, tag]),
  ).values()]

  return {
    ...primary,
    aliases,
    localizedTitles,
    media: {
      ...(resolvedMedia || mediaSource.media),
      format: primary.media.format || records.find((record) => record.media.format)?.media.format,
    },
    ...publication,
    cover,
    creators: uniqueCredits(records.flatMap((record) => record.creators)),
    organizations: uniqueCredits(records.flatMap((record) => record.organizations)),
    publicTags,
    summary,
    sources: uniqueSources([
      ...records.flatMap((record) => record.sources),
      ...titleEvidence.flatMap((evidence) => evidence.sources || []),
    ]),
    rating: selectMergedRating(records),
  }
}

function deduplicateCatalog(
  records: PublicWorkRecord[],
  baseRecords: BasePublicWorkRecord[],
  ordinals: Map<string, number>,
  equivalenceGroups: CatalogEquivalenceGroup[],
  titleEvidenceByWorkId: Map<string, CatalogTitleEvidence>,
  stablePrimaryByWorkId?: Map<string, string>,
  recovered?: ReadonlyMap<string, RecoveredBangumiWork>,
  legacyBindings?: NonNullable<IdentityReview>['legacyBindings'],
) {
  const parent = records.map((_, index) => index)
  const find = (index: number): number => {
    let cursor = index
    while (parent[cursor] !== cursor) {
      parent[cursor] = parent[parent[cursor]]
      cursor = parent[cursor]
    }
    return cursor
  }
  const union = (left: number, right: number): number => {
    const leftRoot = find(left)
    const rightRoot = find(right)
    if (leftRoot === rightRoot) return leftRoot
    const root = Math.min(leftRoot, rightRoot)
    parent[Math.max(leftRoot, rightRoot)] = root
    return root
  }

  const identityOwner = new Map<string, number>()
  records.forEach((_, index) => {
    const base = baseRecords[index]
    if (base.identity.state !== 'exact' || !base.identity.provider || !base.identity.siteId) return
    const key = `${base.identity.provider.toLowerCase()}|${base.identity.siteId}`
    const owner = identityOwner.get(key)
    if (owner === undefined) identityOwner.set(key, index)
    else union(owner, index)
  })

  const ambiguousTitleClaims = new Map<string, Map<string, Set<string>>>()
  records.forEach((record, index) => {
    if (recovered?.has(record.workId)) return
    const base = baseRecords[index]
    if (!base.identity.provider || !base.identity.siteId) return
    const provider = base.identity.provider.toLowerCase()
    const bucket = mediaMergeBucket(record.media.group)
    for (const name of uniqueIdentityMergeNames(record)) {
      const normalized = normalizeIdentityMergeTitle(name)
      const key = `${bucket}|${normalized}`
      const providerClaims = ambiguousTitleClaims.get(key) || new Map<string, Set<string>>()
      const siteIds = providerClaims.get(provider) || new Set<string>()
      siteIds.add(base.identity.siteId)
      providerClaims.set(provider, siteIds)
      ambiguousTitleClaims.set(key, providerClaims)
    }
  })
  const ambiguousTitleKeys = new Set(
    [...ambiguousTitleClaims.entries()]
      .filter(([, providerClaims]) => [...providerClaims.values()].some((siteIds) => siteIds.size > 1))
      .map(([key]) => key),
  )

  const duplicateSiteIds = reviewedProviderAliases(equivalenceGroups, baseRecords, records, recovered, legacyBindings)
  const identityClaimsByRoot = new Map<number, Map<string, string>>()
  records.forEach((_, index) => {
    const base = baseRecords[index]
    if (!base.identity.provider || !base.identity.siteId) return
    const root = find(index)
    const claims = identityClaimsByRoot.get(root) || new Map<string, string>()
    claims.set(base.identity.provider.toLowerCase(), duplicateSiteIds.get(base.workId) || base.identity.siteId)
    identityClaimsByRoot.set(root, claims)
  })

  const unionTitleSafe = (left: number, right: number): boolean => {
    const leftRoot = find(left)
    const rightRoot = find(right)
    if (leftRoot === rightRoot) return true
    const leftClaims = identityClaimsByRoot.get(leftRoot) || new Map<string, string>()
    const rightClaims = identityClaimsByRoot.get(rightRoot) || new Map<string, string>()
    for (const [provider, siteId] of leftClaims) {
      const otherSiteId = rightClaims.get(provider)
      if (otherSiteId && otherSiteId !== siteId) return false
    }
    const root = union(leftRoot, rightRoot)
    const mergedClaims = new Map<string, string>(leftClaims)
    for (const [provider, siteId] of rightClaims) mergedClaims.set(provider, siteId)
    identityClaimsByRoot.delete(leftRoot)
    identityClaimsByRoot.delete(rightRoot)
    identityClaimsByRoot.set(root, mergedClaims)
    return true
  }

  const indexByWorkId = new Map(records.map((record, index) => [record.workId, index]))
  const resolvedMediaByWorkId = new Map<string, NonNullable<CatalogEquivalenceGroup['resolvedMedia']>>()
  for (const group of equivalenceGroups) {
    if (group.schemaVersion !== 'baihepailei-public-catalog-equivalence-v1' || group.decision !== 'merge') {
      throw new Error(`Invalid catalog-equivalence group ${group.groupId || '(missing group ID)'}`)
    }
    const indices = group.workIds.map((workId) => {
      const index = indexByWorkId.get(workId)
      if (index === undefined) throw new Error(`${group.groupId} references missing Work ${workId}`)
      return index
    })
    if (indices.length < 2 || new Set(indices).size !== indices.length) {
      throw new Error(`${group.groupId} must contain at least two distinct Work IDs`)
    }
    for (const index of indices.slice(1)) {
      if (!unionTitleSafe(indices[0], index)) {
        throw new Error(`${group.groupId} conflicts with a same-provider identity claim`)
      }
    }
    if (group.resolvedMedia) {
      for (const workId of group.workIds) resolvedMediaByWorkId.set(workId, group.resolvedMedia)
    }
  }

  const titleOwner = new Map<string, number>()
  records.forEach((record, index) => {
    if (recovered?.has(record.workId)) return
    const bucket = mediaMergeBucket(record.media.group)
    for (const name of uniqueIdentityMergeNames(record)) {
      const normalized = normalizeIdentityMergeTitle(name)
      const key = `${bucket}|${normalized}`
      if (ambiguousTitleKeys.has(key)) continue
      const owner = titleOwner.get(key)
      if (owner === undefined) titleOwner.set(key, index)
      else unionTitleSafe(owner, index)
    }
  })

  const components = new Map<number, number[]>()
  records.forEach((_, index) => {
    const root = find(index)
    const component = components.get(root) || []
    component.push(index)
    components.set(root, component)
  })

  const mergedRecords: PublicWorkRecord[] = []
  const byWorkId = new Map<string, PublicWorkRecord>()
  const memberIdsByPrimary = new Map<string, string[]>()
  let multiWorkGroups = 0
  let largestGroup = 1
  for (const indices of components.values()) {
    const members = indices.map((index) => records[index])
    const mediaOverrides = [...new Map(
      members
        .map((record) => resolvedMediaByWorkId.get(record.workId))
        .filter((value): value is NonNullable<CatalogEquivalenceGroup['resolvedMedia']> => Boolean(value))
        .map((value) => [`${value.group}|${value.type}`, value]),
    ).values()]
    if (mediaOverrides.length > 1) {
      throw new Error(`Conflicting resolved media for Work IDs ${members.map((record) => record.workId).join(', ')}`)
    }
    const stablePrimaryWorkId = stablePrimaryByWorkId?.get(members[0].workId)
    if (stablePrimaryByWorkId && (!stablePrimaryWorkId ||
      !members.some(record => record.workId === stablePrimaryWorkId) ||
      members.some(record => stablePrimaryByWorkId.get(record.workId) !== stablePrimaryWorkId))) {
      throw new Error(`Display identity baseline conflicts with Work group ${members.map(record => record.workId).join(', ')}`)
    }
    const merged = mergeRecordGroup(members, ordinals, titleEvidenceByWorkId, mediaOverrides[0], stablePrimaryWorkId)
    mergedRecords.push(merged)
    const memberIds = members.map((record) => record.workId)
    memberIdsByPrimary.set(merged.workId, memberIds)
    for (const workId of memberIds) byWorkId.set(workId, merged)
    if (members.length > 1) multiWorkGroups += 1
    largestGroup = Math.max(largestGroup, members.length)
  }

  return {
    records: mergedRecords,
    byWorkId,
    memberIdsByPrimary,
    stats: {
      sourceWorks: records.length,
      visibleWorks: mergedRecords.length,
      ratedVisibleWorks: mergedRecords.filter(record => record.rating.state === 'rated' && record.rating.grade).length,
      reviewedVisibleWorks: mergedRecords.filter(record => record.rating.gradeReviewed).length,
      mergedAway: records.length - mergedRecords.length,
      multiWorkGroups,
      largestGroup,
    } satisfies Omit<PublicCatalogMergeStats, 'sourcedPlotSummaries'>,
  }
}

function compareForDisplay(
  left: PublicWorkRecord,
  right: PublicWorkRecord,
  ordinals: Map<string, number>,
): number {
  const stateDifference =
    (stateOrder.get(left.rating.state) ?? 99) - (stateOrder.get(right.rating.state) ?? 99)
  if (stateDifference) return stateDifference
  const gradeDifference =
    (gradeOrder.get(left.rating.grade as PublicGrade) ?? 99) -
    (gradeOrder.get(right.rating.grade as PublicGrade) ?? 99)
  if (gradeDifference) return gradeDifference
  return (ordinals.get(left.workId) ?? 0) - (ordinals.get(right.workId) ?? 0)
}

function loadRelease(): PublicReleaseCache {
  if (globalThis.__baihepaileiPublicRelease) return globalThis.__baihepaileiPublicRelease

  const directory = releaseDirectory()
  const manifest = JSON.parse(
    readFileSync(join(directory, 'manifest.json'), 'utf8'),
  ) as PublicReleaseManifest
  const enrichmentManifest = JSON.parse(
    readFileSync(join(directory, 'enrichment-manifest.json'), 'utf8'),
  ) as PublicEnrichmentManifest
  const baseRecords = manifest.shards.flatMap((shard) =>
    parseJsonLines<BasePublicWorkRecord>(
      readFileSync(join(directory, shard.file), 'utf8'),
      shard.file,
    ),
  )

  const mediaDocument = JSON.parse(
    readFileSync(join(directory, 'enrichment-media.json'), 'utf8'),
  ) as MediaEnrichment
  const mediaByWorkId = new Map<string, PublicWorkRecord['media']>()
  for (const group of mediaDocument.groups) {
    for (const workId of group.workIds) {
      mediaByWorkId.set(workId, {
        group: normalizeMediaGroup(group.mediaGroup === 'game' && group.mediaType === 'visual_novel'
          ? 'visual_novel'
          : group.mediaGroup),
        type: group.mediaType,
      })
    }
  }

  const assets = parseJsonLines<WorkAssetEnrichment>(
    readFileSync(join(directory, 'enrichment-work-assets.jsonl'), 'utf8'),
    'enrichment-work-assets.jsonl',
  )
  const details = parseJsonLines<RatingDetailEnrichment>(
    readFileSync(join(directory, 'enrichment-rating-details.jsonl'), 'utf8'),
    'enrichment-rating-details.jsonl',
  )
  const equivalenceGroups = parseJsonLines<CatalogEquivalenceGroup>(
    readFileSync(join(directory, 'equivalence', 'catalog-equivalence-groups.jsonl'), 'utf8'),
    'equivalence/catalog-equivalence-groups.jsonl',
  )
  const titleEvidence = parseJsonLines<CatalogTitleEvidence>(
    readFileSync(join(directory, 'equivalence', 'catalog-title-evidence.jsonl'), 'utf8'),
    'equivalence/catalog-title-evidence.jsonl',
  )
  const assetByWorkId = new Map(assets.map((asset) => [asset.workId, asset]))
  const detailByWorkId = new Map(details.map((detail) => [detail.workId, detail]))
  // Rating text and source counts must not rename previously published Work nodes.
  const stablePrimaryByWorkId = manifest.displayIdentityBaseline
    ? new Map((JSON.parse(gunzipSync(readFileSync(join(directory, manifest.displayIdentityBaseline))).toString('utf8')) as
      Array<{ sourceWorkId: string; primaryWorkId: string }>).map(row => [row.sourceWorkId, row.primaryWorkId]))
    : undefined
  const identities = new Map(baseRecords.map(record => [record.workId, record.identity.siteId]))
  const identityReview = readIdentityReview(directory, identities, stablePrimaryByWorkId)
  const recovered = identityReview?.recovered
  const effectiveBase = baseRecords.map(record => {
    const correction = identityReview?.bangumiCorrections.get(record.workId)
    if (correction && record.title !== correction.catalogTitle) throw new Error(`Catalog title changed for ${record.workId}`)
    if (correction?.previous && (mediaByWorkId.get(record.workId)?.group ?? 'unknown') !== correction.previous) {
      throw new Error(`Previous media changed for ${record.workId}`)
    }
    const row = recovered?.get(record.workId)
    if (!row) return record
    if (record.title !== row.catalogTitle || record.identity.siteId || record.identity.state !== 'repair_required') {
      throw new Error(`Recovered catalog identity drift: ${record.workId}`)
    }
    return { ...record, identity: { ...record.identity, state: 'exact' as const, provider: 'bangumi-subject', siteId: row.siteId } }
  })
  const ordinals = new Map(baseRecords.map((record) => [record.workId, record.ordinal]))
  const rawRecords = baseRecords.map((record) =>
    toPublicRecord(
      record,
      mediaByWorkId.get(record.workId),
      assetByWorkId.get(record.workId),
      detailByWorkId.get(record.workId),
    ),
  )
  if (!String(process.env.BAIHEPAILEI_RELEASE_DIR || '').trim()) {
    const reviewDir = join(directory, '..', 'review-20261121')
    const baseReviews = parseJsonLines<SourceReview>(readFileSync(join(reviewDir, 'reviews.jsonl'), 'utf8'), 'reviews.jsonl')
    const deltaPath = join(reviewDir, 'review-deltas.jsonl')
    const reviews = mergeSourceReviewDeltas(baseReviews, existsSync(deltaPath)
      ? parseJsonLines<SourceReviewDelta>(readFileSync(deltaPath, 'utf8'), 'review-deltas.jsonl') : [])
    const indexes = new Map(baseRecords.map((record, index) => [record.workId, index]))
    const seen = new Set<string>()
    for (const review of reviews) {
      const index = indexes.get(review.workId)
      if (index === undefined || seen.has(review.workId) || !matchesReviewEdition(
        review, baseRecords[index].title, baseRecords[index].identity.siteId, recovered?.get(review.workId))) {
        throw new Error(`Assessment identity mismatch: ${review.workId}`)
      }
      seen.add(review.workId)
      const work = rawRecords[index]
      if (review.edition) {
        const { isbn, media, sourceUrl } = review.edition
        work.media = { group: media, type: media, format: media === 'manga' ? '漫画单行本' : '小说单行本' }
        work.sources = [...work.sources, { title: `出版社书目 · ISBN ${isbn}`, url: sourceUrl }]
      }
      const previous = work.rating
      const rating = resolveReview(review, previous, PUBLIC_GRADES)
      if (previous.grade) manifest.gradeCounts[previous.grade]--
      manifest.gradeCounts[rating.grade!]++
      manifest.ratingStatusCounts[previous.state]--
      manifest.ratingStatusCounts.rated++
      if (previous.state !== 'rated') {
        if (previous.state === 'not_assessed') manifest.counts.auditedWorks++
        else manifest.nonratingTerminalBreakdown[previous.state]--
      }
      manifest.counts.dUnclearRatings += Number(Boolean(rating.uncertaintyKind)) - Number(Boolean(previous.uncertaintyKind))
      manifest.counts.ratingsNeedingMoreResearch += Number(Boolean(rating.needsMoreResearch)) - Number(Boolean(previous.needsMoreResearch))
      work.rating = rating
      work.publicTags = publicTagsFor(work.publicTags.map(t => t.key), review.findings.flatMap(f => f.classes))
    }
    manifest.counts.ratedWorks = manifest.ratingStatusCounts.rated
    manifest.counts.notAssessedWorks = manifest.ratingStatusCounts.not_assessed
    manifest.counts.nonratingTerminalWorks = manifest.counts.auditedWorks - manifest.counts.ratedWorks
    manifest.releaseId = 'baihepailei-reviewed-catalog-20261121'
    manifest.generatedAt = '2026-11-21T00:00:00+08:00'
    manifest.invariants.finalDecisionScopePartition = `${manifest.counts.ratedWorks} + ${manifest.counts.nonratingTerminalWorks} = ${manifest.counts.auditedWorks}`
  }
  const rawByWorkId = new Map(rawRecords.map((record) => [record.workId, record]))
  const titleEvidenceByWorkId = new Map(titleEvidence.map((evidence) => [evidence.workId, evidence]))

  if (rawRecords.length !== manifest.counts.catalogWorks) {
    throw new Error(`Public release row-count drift: ${rawRecords.length}`)
  }
  if (rawByWorkId.size !== rawRecords.length) {
    throw new Error('Public release contains duplicate Work IDs')
  }
  if (titleEvidenceByWorkId.size !== titleEvidence.length) {
    throw new Error('Catalog title evidence contains duplicate Work IDs')
  }
  if (titleEvidence.some((evidence) => !rawByWorkId.has(evidence.workId))) {
    throw new Error('Catalog title evidence references a non-public Work ID')
  }

  if (stablePrimaryByWorkId && recovered) {
    for (const [id, primary] of stablePrimaryByWorkId) {
      if (recovered.has(id) || recovered.has(primary)) stablePrimaryByWorkId.set(id, id)
    }
  }
  const snapshotGroups = (identityReview?.groups || []).filter(group => group.workIds.every(id => identities.has(id)))
  for (const group of snapshotGroups) {
    for (const id of group.workIds) stablePrimaryByWorkId?.set(id, group.primaryWorkId)
  }
  const merged = deduplicateCatalog(
    rawRecords,
    effectiveBase,
    ordinals,
    [...equivalenceGroups, ...snapshotGroups],
    titleEvidenceByWorkId,
    stablePrimaryByWorkId,
    recovered,
    identityReview?.legacyBindings,
  )
  const metadata = readPublicMetadata(directory, identities)
  const historicalOrganizations = readHistoricalOrganizations(directory, Boolean(identityReview))
  if (identityReview) {
    addBookCredits(directory, identities, merged.byWorkId, identityReview.entities, identityReview.creditsByWork)
    addVerifiedBookAuthors(directory, identities, merged.byWorkId, identityReview)
    addCatalogStaff(directory, identities, merged.byWorkId, identityReview)
    addPrintPublisherCredits(identityReview, merged.byWorkId)
    applyCatalogStaffIdentities(directory, merged.byWorkId, identityReview)
    historicalOrganizations.applyStaff(identityReview)
  }
  const records = merged.records.map(record => {
    const members = merged.memberIdsByPrimary.get(record.workId) || [record.workId]
    const described = addPublicMetadata(record, members.map(id => metadata.get(id)!))
    let work = applyReviewedMetadata(historicalOrganizations.applyMetadata(described, members), identityReview, members)
    for (const id of members) {
      const legacy = identityReview?.legacyBindings.get(id)
      if (legacy) {
        const media = work.media.group === 'unknown' ? legacy.media :
          work.media.group === legacy.media?.group && !work.media.format ? { ...work.media, format: legacy.media.format } : undefined
        work = applyBangumiMetadata(work, { ...legacy, media })
      }
      const row = recovered?.get(id) || identityReview?.bangumiCorrections.get(id)
      if (row) work = applyBangumiMetadata(work, row)
    }
    return work
  })
  const enhancedByPrimary = new Map(records.map(record => [record.workId, record]))
  const byWorkId = new Map([...merged.byWorkId].map(([id, record]) => [id, enhancedByPrimary.get(record.workId)!]))
  let recent: PublicReleaseCache['recent'] = []
  if (identityReview) {
    const siteIds = [...identities.values(), ...records.flatMap(record => record.catalogIdentifiers?.map(id => id.siteId) || [])]
    const intake = readRecentWorks(directory, PUBLIC_GRADES, byWorkId, siteIds)
    recent = intake.featured
    identityReview.entities.push(...intake.entities)
    identityReview.creatorAliases = intake.redirects
    for (const [workId, credits] of intake.credits) identityReview.creditsByWork.set(workId, credits)
    const additions = [...intake.additions]
    for (const collection of ['discovery', 'arts'] as const) {
      const discovered = readCatalogCollection(directory, PUBLIC_GRADES, collection)
      identityReview.entities.push(...discovered.entities)
      for (const [alias, canonical] of discovered.redirects) identityReview.creatorAliases.set(alias, canonical)
      for (const [id, credits] of discovered.credits) identityReview.creditsByWork.set(id, credits)
      additions.push(...discovered.additions)
    }
    const registered = new Set(siteIds)
    for (const work of additions) {
      if (byWorkId.has(work.workId)) throw new Error('Repeated public work ' + work.workId)
      for (const { siteId } of work.catalogIdentifiers || []) {
        if (registered.has(siteId)) throw new Error('Repeated public catalog identifier ' + siteId)
        registered.add(siteId)
      }
      records.push(work)
      byWorkId.set(work.workId, work)
      merged.memberIdsByPrimary.set(work.workId, [work.workId])
      ordinals.set(work.workId, Number(work.workId))
      if (work.rating.grade) manifest.gradeCounts[work.rating.grade]++
      if (work.rating.needsMoreResearch) manifest.counts.ratingsNeedingMoreResearch++
    }
    const added = additions.length
    const rated = additions.filter(work => work.rating.state === 'rated').length
    manifest.ratingStatusCounts.rated += rated
    manifest.ratingStatusCounts.not_assessed += added - rated
    manifest.counts.notAssessedWorks += added - rated
    manifest.counts.catalogWorks += added
    manifest.counts.publicIdentityBindings += added
    manifest.counts.auditedWorks += rated
    manifest.counts.ratedWorks += rated
    manifest.invariants.finalDecisionScopePartition = `${manifest.counts.ratedWorks} + ${manifest.counts.nonratingTerminalWorks} = ${manifest.counts.auditedWorks}`
    merged.stats.sourceWorks += added
    merged.stats.visibleWorks += added
    merged.stats.ratedVisibleWorks += rated
    merged.stats.reviewedVisibleWorks += rated

    // Intake editions can match an older work after both catalogs have been reviewed.
    // Keep all source IDs addressable while counting the edition only once in the public list.
    const collectionGroups = identityReview.groups.filter(group => group.workIds.some(id => !identities.has(id)))
    for (const group of collectionGroups) {
      const members = group.workIds.map(id => byWorkId.get(id))
      if (group.decision !== 'merge' || group.schemaVersion !== 'baihepailei-public-catalog-equivalence-v1' ||
          members.length < 2 || !group.workIds.includes(group.primaryWorkId) || new Set(group.workIds).size !== members.length ||
          !members.every((work, index): work is PublicWorkRecord => work !== undefined && work.workId === group.workIds[index])) {
        throw new Error(`Invalid collection equivalence group ${group.groupId}`)
      }
      const joined = mergeRecordGroup(members, ordinals, titleEvidenceByWorkId, group.resolvedMedia, group.primaryWorkId)
      const collections = [...new Set(members.flatMap(work => work.collections ?? (work.collection ? [work.collection] : [])))]
      // Keep the primary edition's provenance and make its aliases searchable in each intake.
      joined.collection ??= collections[0]
      if (collections.length > 1) joined.collections = collections
      joined.catalogIdentifiers = [...new Map(members.flatMap(work => work.catalogIdentifiers || [])
        .map(id => [id.siteId, id])).values()]
      const memberIds = members.flatMap(work => merged.memberIdsByPrimary.get(work.workId)!)
      for (const work of members) {
        const index = records.indexOf(work)
        if (work.workId === joined.workId) records[index] = joined
        else records.splice(index, 1)
        if (merged.memberIdsByPrimary.get(work.workId)!.length > 1) merged.stats.multiWorkGroups--
        merged.memberIdsByPrimary.delete(work.workId)
      }
      for (const id of memberIds) byWorkId.set(id, joined)
      merged.memberIdsByPrimary.set(joined.workId, memberIds)
      merged.stats.visibleWorks -= members.length - 1
      merged.stats.mergedAway += members.length - 1
      merged.stats.multiWorkGroups++
      merged.stats.largestGroup = Math.max(merged.stats.largestGroup, memberIds.length)
      merged.stats.ratedVisibleWorks += Number(Boolean(joined.rating.grade)) - members.filter(work => work.rating.grade).length
      merged.stats.reviewedVisibleWorks += Number(Boolean(joined.rating.gradeReviewed)) - members.filter(work => work.rating.gradeReviewed).length
    }
  }
  for (const work of records) {
    restorePublisherLinks(work)
    for (const link of work.rating.continuity || []) {
      const anchor = byWorkId.get(link.workId)
      if (!anchor || anchor.workId === work.workId || !['E', 'F'].includes(anchor.rating.grade || '')) {
        throw new Error(`Recheck continuity for ${work.workId}: ${link.workId} no longer has an E/F rating`)
      }
    }
    if (work.rating.decidingSource) {
      const key = work.rating.decidingSource === 'official' ? 'source-official' : 'source-community'
      work.publicTags = publicTagsFor([key, ...work.publicTags.map(tag => tag.key)])
    }
  }
  globalThis.__baihepaileiPublicRelease = {
    search: searchCatalog(directory),
    manifest,
    enrichmentManifest,
    records,
    displayRecords: [...records].sort((left, right) => compareForDisplay(left, right, ordinals)),
    reviewQueue: buildReviewQueue(records, identityReview ? directory : undefined),
    byWorkId,
    identityReview,
    memberIdsByPrimary: merged.memberIdsByPrimary,
    recent,
    mergeStats: { ...merged.stats, sourcedPlotSummaries: records.filter(work => work.summary?.kind === 'source_summary').length },
  }
  return globalThis.__baihepaileiPublicRelease
}

function normalizeLimit(value: number | undefined): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) return 30
  return Math.min(Number(value), 100)
}

function normalizeOffset(value: number | undefined): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) return 0
  return Math.min(Number(value), 1_000_000)
}

export function getPublicReleaseManifest(): PublicReleaseManifest {
  return loadRelease().manifest
}

export function getPublicEnrichmentManifest(): PublicEnrichmentManifest {
  return loadRelease().enrichmentManifest
}

export function getPublicCatalogMergeStats(): PublicCatalogMergeStats {
  return loadRelease().mergeStats
}

export function getPublicWorkById(workId: string): PublicWorkRecord | null {
  const exactWorkId = String(workId || '').trim()
  if (!exactWorkId || exactWorkId.length > 200) return null
  const work = loadRelease().byWorkId.get(exactWorkId)
  return work ? withCreatorIds(work, getCreatorGraph()) : null
}

function getCreatorGraph(): PublicCreatorGraph {
  const cache = loadRelease()
  if (!cache.creatorGraph) {
    cache.creatorGraph = readPublicCreatorGraph(releaseDirectory(), cache.records, cache.identityReview)
    // Only the graph builder needs the temporary identity and correction maps.
    cache.identityReview = undefined
  }
  return cache.creatorGraph
}

// Descriptive export stays independent of the graph so a refresh can assign new credits.
export function getPublicCreatorGraphInput(): PublicWorkRecord[] {
  return loadRelease().records
}

export function getPublicCreatorById(creatorId: string) {
  if (!/^\d{7,12}$/.test(creatorId)) return null
  const graph = getCreatorGraph()
  return graph.entities.get(graph.redirects.get(creatorId) || creatorId) || null
}

export function getPublicCreatorWorks(creatorId: string, input: { year?: string; offset?: number; limit?: number } = {}) {
  const graph = getCreatorGraph()
  const all = graph.works.get(graph.redirects.get(creatorId) || creatorId) || []
  const years = [...new Set(all.map(entry => entry.year))]
  const matched = input.year ? all.filter(entry => entry.year === input.year) : all
  const offset = normalizeOffset(input.offset), limit = normalizeLimit(input.limit)
  return { items: matched.slice(offset, offset + limit), total: matched.length, allTotal: all.length, years, offset, limit }
}

export function getPublicCreatorList(input: { kind: CreatorKind; query?: string; offset?: number; limit?: number }) {
  const graph = getCreatorGraph()
  const query = String(input.query || '').normalize('NFKC').toLowerCase().trim().slice(0, 200)
  const matched = [...graph.entities.values()]
    .filter(creator => creator.kind === input.kind && graph.works.has(creator.creatorId) && (!query ||
      creator.creatorId === query || creator.names.some(name => name.normalize('NFKC').toLowerCase().includes(query))))
    .map(creator => ({ ...creator, workCount: graph.works.get(creator.creatorId)!.length }))
    .sort((a, b) => b.workCount - a.workCount || a.name.localeCompare(b.name, 'zh-CN') || Number(a.creatorId) - Number(b.creatorId))
  const offset = normalizeOffset(input.offset), limit = normalizeLimit(input.limit)
  return { items: matched.slice(offset, offset + limit), total: matched.length, offset, limit }
}

export function getPublicRecentWorks({ includeCatalogOnly = false } = {}) {
  const release = loadRelease()
  const graph = getCreatorGraph()
  return release.recent.filter(entry => includeCatalogOnly || !entry.catalogOnly)
    .map(({ workId, releasedOn, scope, title }) => ({
      releasedOn, scope, title, work: withCreatorIds(release.byWorkId.get(workId)!, graph),
    }))
}

function belongsToCollection(record: PublicWorkRecord, collection: PublicCollection) {
  return record.collection === collection || Boolean(record.collections?.includes(collection))
}

// Internal export for the offline encoder, independent of the public names response.
export function getPublicStoryInput(work: PublicWorkRecord) {
  return namesFor(loadRelease().search, work)
}

export function getPublicSearchNames(work: PublicWorkRecord) {
  const extra = namesFor(loadRelease().search, work)
  return { names: extra?.names || [], site: extra?.site || {}, labels: extra?.labels || {}, romanized: extra?.romanized, edition: extra?.edition }
}

function searchMetadata(cache: PublicReleaseCache, record: PublicWorkRecord) {
  const memberIds = cache.memberIdsByPrimary.get(record.workId) || [record.workId]
  return [
    ...(belongsToCollection(record, 'discovery') ? record.sources.filter(source => source.tier === 'catalog').map(source => source.title) : []),
    ...record.localizedTitles.flatMap((title) => [title.language || '', title.region || '']),
    ...record.creators.flatMap((credit) => [credit.name, ...(credit.originalNames || []), credit.originalName || '', credit.role]),
    ...record.organizations.flatMap((credit) => [credit.name, ...(credit.originalNames || []), credit.originalName || '', credit.role]),
    ...record.publicTags.flatMap((tag) => [tag.label, tag.group, tag.description]),
    ...record.rating.classes.flatMap((ratingClass) => {
      if (!isRadarRatingClass(ratingClass)) return []
      const definition = radarClassDefinitions[ratingClass]
      return [
        ratingClass,
        definition.label,
        definition.summary,
        ...publicSearchTermsForRatingClass(ratingClass),
      ]
    }),
    record.media.group,
    record.media.type,
    record.media.format || '',
    ...memberIds.flatMap((workId) => [workId, `work ${workId}`]),
  ]
}

export function buildPublicSearchIndex() {
  const cache = loadRelease()
  return prepareSearch(cache.search, cache.records, record => searchMetadata(cache, record))
}

type PublicListInput = {
  collection?: string
  queue?: string
  query?: string
  mode?: string
  source?: string
  grade?: string
  status?: string
  media?: string
  limit?: number
  offset?: number
}

// Both the web page and JSON route use this entry point. Offline readers and
// name-only calls still work synchronously without a running E5 service.
export async function searchPublicWorks(input: PublicListInput) {
  const query = input.mode === 'story' ? storyInput(input.query) : ''
  if (!query) return getPublicWorkList(input)
  const cache = loadRelease()
  const scores = await semanticScores(cache.search.directory, cache.records.length, query)
  return getPublicWorkList(input, scores)
}

export function getPublicWorkList(input: PublicListInput = {}, scores?: Float32Array) {
  const story = input.mode === 'story'
  const query = story ? storyInput(input.query) : String(input.query || '').trim().toLocaleLowerCase('zh-CN').slice(0, 200)
  const grade = PUBLIC_GRADES.includes(input.grade as PublicGrade) ? input.grade : ''
  const status = PUBLIC_RATING_STATES.includes(input.status as PublicRatingState)
    ? input.status
    : ''
  const media = publicMediaFilter(input.media)
  const filterByFormat = (PUBLIC_ART_FORMATS as readonly string[]).includes(media)
  const limit = normalizeLimit(input.limit)
  const offset = normalizeOffset(input.offset)
  const cache = loadRelease()
  const exactWorkId = !story && query.normalize('NFKC').match(/^(?:(?:work|w-|#)\s*)?(\d+)$/)?.[1]
  const exactRecord = exactWorkId ? cache.byWorkId.get(exactWorkId) : undefined
  const priority = input.queue === 'priority' || status === 'not_assessed'
  const source = exactRecord ? [exactRecord] : priority ? cache.reviewQueue : cache.displayRecords
  const decidingSource = input.source === 'official' || input.source === 'community' ? input.source : ''
  const filtered = source.filter((record) => {
    if (priority && record.rating.grade) return false
    if ((input.collection === 'discovery' || input.collection === 'arts') && !belongsToCollection(record, input.collection)) return false
    if (decidingSource && record.rating.decidingSource !== decidingSource) return false
    if (grade && record.rating.grade !== grade) return false
    if (status && record.rating.state !== status) return false
    if (media && (filterByFormat ? record.media.type : record.media.group) !== media) return false
    return true
  })
  const ranked = query && !exactRecord ? searchWorks(cache.search, cache.records, filtered, w => searchMetadata(cache, w), query, story, scores) : null
  const matched = ranked?.items || (story ? [] : filtered)
  const items = matched.slice(offset, offset + limit)
  const hints: Record<string, string> = {}
  if (ranked) for (const item of items) {
    const hint = [namesFor(cache.search, item)?.edition, ranked.hint(item)].filter(Boolean).join(' · ')
    if (hint) hints[item.workId] = hint
  }
  return {
    items,
    ...(ranked && { hints }),
    total: matched.length,
    limit,
    offset,
  }
}
