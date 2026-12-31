import 'server-only'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PublicWorkRecord as Work } from './publicRelease'
import type { SearchNames } from './publicSearch'
import { fold } from './searchText'
import { storySelection } from './storyPolicy'

type Topic = { terms: string[]; related: Map<string, number> }
export type StoryIndex = { topics: Topic[]; text: Map<string, string> }
type Lookup = (w: Work) => SearchNames | undefined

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
  return { topics, text }
}

const stop = /(?:我记得|记不清|忘记了|叫什么|有一部|好像是|想找|作品|漫画|动画|小说|一部|两个|一个|一位|另一个|女主角|女主|女生|女孩|女人|少女|女性|她们|一起|女孩子|喜欢|百合|剧情|里面|这个|那个|然后|最后|关于|好像|的是|很像|一下|一个人|还是|应该|有个|什么|可能|特别|好像|[的了在是有和跟与我她他想])/gu

// The language model only produces a small, versioned set of associations offline.
// Without a recognized topic the same path works with free-form words and CJK bigrams.
export function rankStory(
  cache: { directory: string; stories?: StoryIndex }, all: Work[], pool: Work[], get: Lookup, raw: string,
) {
  const index = cache.stories ??= build(cache.directory, all, get)
  const query = fold(raw)
  // Consume the longest expression first. “虚拟主播” should count once, not
  // again as a second clue about streamers in general.
  let rest = raw.split(/[\s，、。？！；：,.?!]+/u).filter(Boolean).map(fold).join(' ')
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
  if (chosen.size || clean.length) for (const work of pool) {
    const id = work.workId
    const text = index.text.get(id)!
    const clues: string[] = []
    const topics = get(work)?.topics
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
    if (clues.length + near < Math.min(2, chosen.size) ||
        (!clues.length && !wordHits) || (score < 3 && clean.length > 1 && !near)) continue
    if (query.length > 2 && text.includes(query)) score += 9
    hints.set(id, clues.length ? '相关线索 · ' + clues.slice(0, 4).join('、') : '匹配站内关键词')
    ranked.push({ id, score })
    eligible.set(id, work)
  }
  ranked.sort((a, b) => b.score - a.score)
  // Broad recollections should produce a shortlist, not thousands of incidental hits.
  const minimum = (ranked[0]?.score || 0) * .45
  const items = storySelection(ranked.slice(0, 100).filter(entry => entry.score >= minimum).map(entry => entry.id), eligible)
  return { items, hint: (w: Work) => hints.get(w.workId) || '' }
}
