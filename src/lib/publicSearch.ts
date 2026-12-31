import 'server-only'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { pinyin } from 'pinyin-pro'
import { fold } from './searchText'
import { distance } from 'fastest-levenshtein'
import type { PublicWorkRecord } from './publicRelease'
import { rankStory, type StoryIndex } from './publicStorySearch'

type ExtraTitle = [name: string, language: string, source: string]
export type SearchNames = {
  id: string
  title: string
  names?: ExtraTitle[]
  site?: Partial<Record<'zh' | 'en' | 'ja', string>>
  reading?: string[]
  romanized?: string
  chinese?: string
  people?: string[]
  labels?: Partial<Record<'zh' | 'ja' | 'en', string>>
  topics?: string[]
  clues?: string[]
  edition?: string
}
type Document = { titles: string; other: string; readings: string; people: string }
type Catalog = {
  directory: string
  extras?: Map<string, SearchNames>
  documents?: Map<string, Document>
  stories?: StoryIndex
}
type Match = { score: number; why: string }
type Work = PublicWorkRecord
export const searchCatalog = (directory: string): Catalog => ({ directory: join(directory, '..', 'search') })

// Supplemental names have no role in edition matching, ratings, creator IDs or evidence.
function extras(catalog: Catalog) {
  if (catalog.extras) return catalog.extras
  const file = join(catalog.directory, 'names.jsonl')
  const data = new Map<string, SearchNames>()
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue
      const row: SearchNames = JSON.parse(line)
      if (data.has(row.id)) throw new Error('Repeated search supplement ' + row.id)
      data.set(row.id, row)
    }
  }
  return catalog.extras = data
}

export function namesFor(catalog: Catalog, work: Work) {
  const names = extras(catalog).get(work.workId)
  return names?.title === work.title ? names : undefined
}

// A newline always separates fields. A query must never straddle two names.
function fields(values: string[]) {
  return '\n' + [...new Set(values.filter(Boolean).map(fold))].join('\n') + '\n'
}

function titles(w: Work, extra?: SearchNames) {
  return [w.title, ...w.aliases, ...w.localizedTitles.map(n => n.title), ...(extra?.names || []).map(n => n[0])]
}

function documentFor(w: Work, metadata: string[], e?: SearchNames): Document {
  const readings = [...(e?.reading || [])]
  const chinese = [e?.chinese, e?.site?.zh, ...w.localizedTitles.filter(title => title.language?.startsWith('zh')).map(title => title.title)]
  for (const label of new Set(chinese)) {
    if (!label || label.length > 80 || !/\p{Script=Han}/u.test(label)) continue
    const text = fold(label)
    const syllables = pinyin(text, { toneType: 'none', type: 'array' })
    readings.push(syllables.join(''))
    if (syllables.length >= 3) readings.push(syllables.map(s => s[0]).join(''))
  }
  return {
    titles: fields([...titles(w, e), ...Object.values(e?.site || {})]),
    other: fields(metadata),
    readings: fields(readings),
    people: fields(e?.people || []),
  }
}

// Build-time index for the immutable release. Development and custom datasets use the
// very same normalizer without relying on generated files.
export function prepareSearch(catalog: Catalog, all: Work[], metadata: (work: Work) => string[]) {
  return all.map(w => [w.workId, documentFor(w, metadata(w), namesFor(catalog, w))] as const)
}

function loadDocuments(catalog: Catalog, all: Work[], metadata: (work: Work) => string[]) {
  const path = join(catalog.directory, 'index-v1.json.gz')
  if (process.env.NODE_ENV === 'production' && !process.env.BAIHEPAILEI_RELEASE_DIR && existsSync(path)) {
    const rows: [string, Document][] = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'))
    if (rows.length === all.length && rows.every(([id], i) => id === all[i].workId)) return new Map(rows)
  }
  return new Map(prepareSearch(catalog, all, metadata))
}

const mediaTerms = new Map(Object.entries({
  漫画: 'manga', 动画: 'anime', 动漫: 'anime', 番剧: 'anime', 动画片: 'anime', 小说: 'novel',
  轻小说: 'novel', 游戏: 'game', 视觉小说: 'visual_novel', 电影: 'film', 电视剧: 'television',
}))
function exact(field: string, term: string) {
  return field.includes('\n' + term + '\n')
}
function titleScore(doc: Document, word: string) {
  if (!doc.titles.includes(word)) return 0
  if (doc.titles.startsWith('\n' + word + '\n')) return 100
  if (exact(doc.titles, word)) return 96
  return doc.titles.includes('\n' + word) ? 82 : 74
}
function compare(doc: Document, q: string, terms: string[], hasMedia: boolean): Match | undefined {
  const score = titleScore(doc, q)
  if (score) return { score, why: '名称' }
  if (hasMedia && terms.length === 0) return { score: 40, why: '作品类型' }
  const reading = q.length >= 3 && exact(doc.readings, q)
  if (reading) return { score: 91, why: '读音或拼音' }
  if (doc.people.includes(q)) return { score: exact(doc.people, q) ? 88 : 69, why: '角色名' }
  if (q.length >= 4 && doc.readings.includes(q)) return { score: 56, why: '读音或拼音' }
  if (doc.other.includes(q)) return { score: 46, why: '作者、机构、标签或编号' }
  if (terms.length > 1) {
    let titleHits = 0
    for (const term of terms) {
      if (doc.titles.includes(term)) titleHits++
      else if (!doc.people.includes(term) && !doc.other.includes(term) &&
        !(term.length >= 3 && exact(doc.readings, term))) return
    }
    return { score: 48 + Math.round(22 * titleHits / terms.length), why: '多条线索' }
  }
}

function similar(doc: Document, q: string): Match | undefined {
  const allowance = q.length >= 9 ? 2 : 1
  for (const title of doc.titles.split('\n')) {
    if (Math.abs(title.length - q.length) > allowance) continue
    const edits = distance(title, q)
    if (edits <= allowance) return { score: 25 - edits, why: '近似名称' }
  }
}

export function searchWorks(
  catalog: Catalog, all: Work[], pool: Work[], metadata: (work: Work) => string[], raw: string, story: boolean, scores?: Float32Array,
) {
  const get = (w: Work) => namesFor(catalog, w)
  if (story) return rankStory(catalog, all, pool, get, raw, scores)
  const docs = catalog.documents ??= loadDocuments(catalog, all, metadata)
  const clean = raw.normalize('NFKC').trim()
  const parts = clean.split(/\s+/).map(fold).filter(Boolean)
  // A medium can also be part of a title. The explicit media selector was
  // already applied to pool and takes precedence over every name match.
  const media = parts.length > 1 ? parts.find(t => mediaTerms.has(t)) : undefined
  const filter = media && mediaTerms.get(media)
  const terms = parts.filter(t => t !== media)
  const full = fold(clean)
  const q = media && terms.length ? terms.join('') : full
  const result = new Map<string, Match>()
  const complete = new Set<string>()
  const eligible = filter ? pool.filter(w => {
    if (exact(docs.get(w.workId)!.titles, full)) {
      complete.add(w.workId)
      return true
    }
    return w.media.group === filter || w.media.type === filter ||
      (filter === 'game' && w.media.group === 'visual_novel')
  }) : pool
  if (q) for (const work of eligible) {
    const doc = docs.get(work.workId)!
    const match = complete.has(work.workId)
      ? { score: titleScore(doc, full) + 5, why: '名称' }
      : compare(doc, q, terms, Boolean(media))
    if (match) result.set(work.workId, match)
  }
  if (!result.size && q.length >= 4 && q.length <= 48 && /^[\p{L}\p{N}]+$/u.test(q)) {
    for (const work of eligible) {
      const match = similar(docs.get(work.workId)!, q)
      if (match) result.set(work.workId, match)
    }
  }
  const items = eligible.filter(w => result.has(w.workId))
  items.sort((a, b) => result.get(b.workId)!.score - result.get(a.workId)!.score)
  return { items, hint: (w: Work) => {
    const match = result.get(w.workId)!
    if (match.why !== '名称' && match.why !== '近似名称') return match.why
    const e = get(w)
    const originals = titles(w, e)
    const siteTitles = Object.values(e?.site || {})
    const names = [...originals, ...siteTitles]
    const lookup = complete.has(w.workId) ? full : q
    const label = names.find(n => fold(n) === lookup) || names.find(n => fold(n).includes(lookup))
    if (label && siteTitles.includes(label)) return '站内暂译（AI） · ' + label
    if (label && label !== w.title) return '匹配名称 · ' + label
    return match.why === '名称' ? '' : match.why
  } }
}
