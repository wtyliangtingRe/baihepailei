import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadPublicRelease } from './lib/load-public-release.mjs'

const release = loadPublicRelease(process.cwd())
const { getPublicWorkList: list, getPublicWorkById: work, getPublicSearchNames: names } = release
const rows = readFileSync('data/public-release/search/names.jsonl', 'utf8').trim().split('\n').map(JSON.parse)
const all = release.getPublicCreatorGraphInput()
const records = new Map(all.map(w => [w.workId, w]))
const seen = new Set()
let translations = 0
for (const row of rows) {
  assert.ok(!seen.has(row.id), row.id)
  seen.add(row.id)
  assert.equal(row.title, records.get(row.id)?.title, 'Check search supplement anchor ' + row.id)
  for (const [name, , url] of row.names || []) {
    assert.ok(name && name.length <= 180)
    if (url) assert.equal(new URL(url).protocol, 'https:')
    if (url?.startsWith('https://baihepailei.com/works/w-')) {
      const series = records.get(url.split('w-').pop())
      assert.ok(series && series.workId !== row.id, url)
      assert.equal(series.media.group, records.get(row.id).media.group)
    }
  }
  for (const [lang, title] of Object.entries(row.site || {})) {
    assert.ok(['zh', 'ja', 'en'].includes(lang) && title.length <= 160 && !/[<>\r\n]/.test(title))
    assert.ok(!records.get(row.id).localizedTitles.some(t => t.title === title), row.id)
    translations++
  }
}
const results = (query, opts = {}) => list({ query, limit: 20, ...opts })
const ids = result => result.items.map(w => w.workId)
for (const query of ['终将成为你', '終將成為你', 'やが君', 'ヤガテキミニナル', 'zjcwn', 'zhong jiang cheng wei ni',
  'YagateKimiNiNaru', 'Ｂｌｏｏｍ　Ｉｎｔｏ　Ｙｏｕ', 'BloomIntoYou', '七海燈子', '小糸侑', 'Blom Into You']) {
  const hit = ids(results(query)).slice(0, 5)
  assert.ok(hit.includes('29019') && hit.includes('29020'), query + ' ' + hit)
}
assert.equal(ids(results('终将成为你 漫画'))[0], '29020')
assert.equal(ids(results('Bloom Into You', {media: 'anime'}))[0], '29019')
assert.ok(ids(results('安島')).includes('5409'))
assert.equal(ids(results('ちっちゃな彼女にせまった結果。'))[0], '8169')
assert.equal(ids(results('轻声密语 (3)'))[0], '3743')
assert.equal(ids(results('Whispered Words (7)'))[0], '3778')
assert.equal(ids(results('Kyrie'))[0], '17344')
assert.equal(work('8928').workId, '38430')
assert.equal(ids(results('#8928'))[0], '38430')
assert.equal(ids(results('Daisuki na Shinyuu ga VTuber no Jibun ni Gachi Koishiteta Hanashi'))[0], '38430')
const editions = results('邻居，一个喜欢做饭，另一个很能吃', {mode: 'story'})
assert.match(editions.hints['4116'], /商业连载/)
assert.match(editions.hints['27571'], /短篇/)
const translated = names(work('38430')).site.zh
assert.ok(translated)
assert.match(results(translated).hints['38430'], /站内暂译/)
for (const [query, targets] of [
  ['邻居，一个喜欢做饭，另一个很能吃', ['4116', '27571']],
  ['高中学生会，学姐，校园舞台剧', ['29019', '29020']],
  ['暗恋的朋友迷上了自己的虚拟主播身份', ['38430']],
  ['在体育馆二楼逃课打乒乓球', ['5409', '5410', '5411', '5412']],
]) {
  const found = results(query, {mode: 'story'})
  assert.ok(targets.includes(found.items[0]?.workId), query + ' ' + ids(found))
  assert.ok(found.total <= 100)
  for (const [id, text] of Object.entries(found.hints)) {
    assert.ok(records.has(id) && text.length < 200)
    assert.ok(!text.includes(records.get(id).rating.reasoningSummary || 'N/A'))
  }
}
for (const mode of ['story', 'title']) {
  const opts = { mode, media: 'manga', status: 'rated', source: 'official' }
  const q = mode === 'story' ? '学姐 高中' : '少女'
  const all = results(q, opts)
  assert.ok(all.total > 5)
  assert.ok(all.items.every(w => w.media.group === 'manga' && w.rating.grade && w.rating.decidingSource === 'official'))
  assert.deepEqual(ids(results(q, {...opts, offset: 3, limit: 2})), ids(all).slice(3, 5))
}
assert.equal(results('udbxzq741928390874k', {mode:'story'}).total, 0)
assert.equal(results('udbxzq741928390874k').total, 0)
assert.deepEqual(ids(list({ queue:'priority' })), ids(list({ status:'not_assessed' })))
console.log({ works: records.size, supplements: rows.length, translations, result: 'PASS' })
