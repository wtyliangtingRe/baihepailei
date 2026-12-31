import { writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { storyPassages } from './lib/story-passages.mjs'
import { loadPublicRelease } from './lib/load-public-release.mjs'

const release = loadPublicRelease(process.cwd())
const stamp = storyPassages(release)
writeFileSync(join('data', 'public-release', 'search', 'story-corpus.json'), JSON.stringify(stamp))
const rows = release.buildPublicSearchIndex()
const file = join('data', 'public-release', 'search', 'index-v1.json.gz')
writeFileSync(file, gzipSync(JSON.stringify(rows), { level: 5 }))
console.log('Indexed %d visible works for local search', rows.length)
