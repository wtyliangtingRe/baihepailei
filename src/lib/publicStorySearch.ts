import 'server-only'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PublicWorkRecord as Work } from './publicRelease'
import type { SearchNames } from './publicSearch'
import { fold } from './searchText'
import { storySelection } from './storyPolicy'

type Topic = { terms: string[]; related: Map<string, number> }
export type StoryIndex = { topics: Topic[]; text: Map<string, string>; normalize: (query: string) => string }
type Lookup = (w: Work) => SearchNames | undefined

// Only normalize reader clues. Never infer new facts or edit work evidence.
function clueNormalizer(lines: string[]) {
  const words = new Map<string, string>()
  for (const line of lines) {
    const [key, ...terms] = line.split(/\s+/u)
    for (const term of terms) words.set(term.replaceAll('_', ' '), key)
  }
  const sorted = [...words.keys()].sort((a, b) => b.length - a.length)
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const latin = sorted.filter(t => /^[a-z]/u.test(t)).map(escape)
  const jp = sorted.filter(t => !/^[a-z]/u.test(t)).map(escape)
  if (!latin.length || !jp.length) return (query: string) => query
  const pattern = new RegExp('(?<![a-z0-9])(?:' + latin.join('|') + ')(?![a-z0-9])|' + jp.join('|'), 'gu')
  return (query: string) => {
    const result = query.replace(pattern, key => ' ' + words.get(key)! + ' ')
    if (query === result) return query
    return result.replace(/\b(?:a|an|the|this|that|as|at|for|in|from|to|of|and|by|is|are|was|it|be|her|she|they|two|girl|girls|woman|women|who|with|one|their|his|he|them|during|on|or|gets|instead)\b/gu, ' ')
  }
}

function build(directory: string, all: Work[], extra: Lookup): StoryIndex {
  const read = (file: string) => {
    const path = join(directory, file)
    return existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean) : []
  }
  const neighbors = new Map<string, string[]>(read('neighbors.jsonl').map(line => JSON.parse(line)))
  const topics = read('subjects.txt').map(line => {
    const raw = line.split(/\s+/)
    const ids = neighbors.get(raw[0]) || []
    return { terms: [...new Set(raw.map(fold))], related: new Map(ids.map((id, index) => [id, 1 - index / 300])) }
  })
  const text = new Map<string, string>()
  for (const w of all) {
    const e = extra(w)
    // Do not publish plot excerpts or inject AI-generated titles into story evidence.
    const summary = w.summary?.kind === 'source_summary' ? w.summary.text : ''
    const origin = [w.title, ...w.aliases, ...(e?.people || []), ...(e?.clues || [])].join('\n')
    text.set(w.workId, [origin, summary, w.rating.reasoningSummary].filter(Boolean)
      .join('\n').normalize('NFKC').toLowerCase())
  }
  return { topics, text, normalize: clueNormalizer(read('query-terms.txt')) }
}

const stop = /(?:我记得|记不清|忘记了|叫什么|有一部|好像是|想找|作品|漫画|动画|小说|一部|两个|一个|一位|另一个|女主角|女主|女生|女孩|女人|少女|女性|她们|一起|女孩子|喜欢|百合|剧情|里面|这个|那个|然后|最后|关于|好像|的是|很像|一下|一个人|还是|应该|有个|什么|可能|特别|好像|[的了在是有和跟与我她他想])/gu

// Cosines vary by language and query. Compare with the entire catalog first,
// then apply the reader's filters. Never let the model return arbitrary IDs.
export function semanticMatches(all: Work[], scores?: Float32Array) {
  const matches = new Map<string, { boost: number; independent: boolean }>()
  if (!scores || scores.length !== all.length || scores.length < 2) return matches
  let total = 0, squares = 0
  for (const s of scores) {
    if (!Number.isFinite(s) || Math.abs(s) > 1.0001) return matches
    total += s
    squares += s * s
  }
  const mean = total / scores.length
  const sd = Math.sqrt(Math.max(0, squares / scores.length - mean * mean))
  if (sd < 0.001) return matches
  const near: { i: number; score: number }[] = []
  const floor = Math.max(.76, mean + 1.65 * sd)
  for (let i = 0; i < scores.length; i++) if (scores[i] >= floor) near.push({ i, score: scores[i] })
  near.sort((a, b) => b.score - a.score)
  for (const [rank, row] of near.slice(0, 100).entries()) {
    const z = (row.score - mean) / sd
    const boost = rank === 0 ? 7 : rank < 3 ? 5.5 : rank < 8 ? 4 : rank < 25 ? 2.5 : 1
    matches.set(all[row.i].workId, {
      boost,
      independent: rank < 5 && row.score >= near[0].score - .018 &&
        ((z >= 3.6 && row.score >= .805) || (z >= 2 && row.score >= .90)),
    })
  }
  return matches
}

export function rankStory(
  cache: { directory: string; stories?: StoryIndex }, all: Work[], pool: Work[], get: Lookup, raw: string, scores?: Float32Array,
) {
  const index = cache.stories ??= build(cache.directory, all, get)
  const semantic = semanticMatches(all, scores)
  const query = fold(raw)
  // Consume the longest expression first. “虚拟主播” should count once, not
  // again as a second clue about streamers in general.
  const normalized = semantic.size ? index.normalize(raw) : raw
  let rest = normalized.split(/[\s，、。？！；：,.?!]+/u).filter(Boolean).map(fold).join(' ')
  const matches = index.topics.flatMap(topic => topic.terms
    .filter(term => rest.includes(term)).map(term => ({ term, topic })))
    .sort((a, b) => b.term.length - a.term.length)
  const chosen = new Set<Topic>()
  for (const { term, topic } of matches) {
    if (!rest.includes(term)) continue
    chosen.add(topic)
    rest = rest.replaceAll(term, ' ')
    if (chosen.size >= 10) break
  }
  const words = new Set<string>()
  for (const part of rest.replace(stop, ' ').match(/[\p{L}\p{N}]{2,}/gu) || []) {
    const word = fold(part)
    if (word.length <= 4 || /^[a-z0-9]+$/.test(word)) words.add(word)
    else for (let i = 1; i < word.length && words.size < 18; i++) words.add(word.slice(i - 1, i + 1))
    if (words.size >= 18) break
  }
  const clean = [...words].slice(0, 18)
  const hints = new Map<string, string>()
  const ranked: { id: string; score: number }[] = []
  const eligible = new Map<string, Work>()
  if (chosen.size || clean.length || semantic.size) for (const work of pool) {
    const id = work.workId
    const text = index.text.get(id)!
    const clues: string[] = []
    const extra = get(work)
    const topics = extra?.topics
    let score = 0, near = 0, wordHits = 0
    for (const topic of chosen) {
      const related = topic.related.get(id) || 0
      const direct = topics?.includes(topic.terms[0])
      if (direct || topic.terms.some(term => text.includes(term))) {
        clues.push(topic.terms[0])
        score += (direct ? 7 : 6) + 1.5 * related
      } else if (related) {
        score += related * 2.5
        near++
      }
    }
    for (const word of clean) {
      if (text.includes(word)) {
        score += word.length > 2 ? 4 : 1.7
        wordHits++
      }
    }
    let sceneBonus = 0
    if (semantic.size && extra?.clues?.length) {
      const hits = new Set<string>()
      for (const line of extra.clues) for (const phrase of line.split(/\s+/u)) {
        if (phrase.length >= 2 && normalized.includes(phrase)) hits.add(phrase)
      }
      if (hits.size >= 2) sceneBonus = Math.min(10, hits.size * 3 + ([...hits].some(t => t.length >= 4) ? 4 : 0))
    }
    const lexical = sceneBonus > 0 || (clues.length + near >= Math.min(2, chosen.size) &&
      (clues.length || wordHits) && (score >= 3 || clean.length <= 1 || near))
    const match = semantic.get(id)
    if (!lexical) {
      if (!match?.independent || !(topics?.length || extra?.clues?.length || extra?.people?.length ||
          work.summary?.kind === 'source_summary' || work.rating.reasoningSummary)) continue
      score = Math.min(score, 5)
    }
    // Several explicit scene clues should outweigh a broad thematic resemblance.
    score += sceneBonus + (match?.boost || 0)
    if (query.length > 2 && text.includes(query)) score += 9
    hints.set(id, !lexical ? '描述相似 · 仅供参考' :
      clues.length ? '相关线索 · ' + clues.slice(0, 4).join('、') : '匹配站内关键词')
    ranked.push({ id, score })
    eligible.set(id, work)
  }
  ranked.sort((a, b) => b.score - a.score)
  // Broad recollections should produce a shortlist, not thousands of incidental hits.
  const minimum = (ranked[0]?.score || 0) * .45
  const items = storySelection(ranked.slice(0, 100).filter(entry => entry.score >= minimum).map(entry => entry.id), eligible)
  return { items, hint: (w: Work) => hints.get(w.workId) || '' }
}
