import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadPublicRelease } from '../scripts/lib/load-public-release.mjs'

const release = loadPublicRelease(process.cwd())
const frontend = new URL('../src/app/(frontend)/', import.meta.url)

test('a creator links to the canonical edition once after a catalog merge', () => {
  const edition = release.getPublicWorkById('4429')
  assert.equal(edition.workId, '9505')
  const creator = edition.creators.find(row => row.name === '祁答院慎' || row.originalNames?.includes('祁答院慎'))
  assert.ok(creator?.creatorId)
  const titles = release.getPublicCreatorWorks(creator.creatorId, { limit: 100 }).items
  const matching = titles.filter(entry => ['4429', '9505'].includes(entry.work.workId))
  assert.deepEqual(matching.map(entry => entry.work.workId), ['9505'])
  assert.ok(matching[0].roles.includes(creator.role))
})

test('creator details show linked works and their ratings with dedicated list styles', () => {
  const page = readFileSync(new URL('creators/[slug]/page.tsx', frontend), 'utf8')
  const detail = readFileSync(new URL('_components/CreatorDetail.tsx', frontend), 'utf8')
  const styles = readFileSync(new URL('creators.css', frontend), 'utf8')
  assert.ok(page.includes('<CreatorDetail kind="person"'))
  assert.ok(detail.includes('getPublicCreatorWorks(creator.creatorId'))
  assert.ok(detail.includes("canonicalContentUrl('works', work.workId)"))
  assert.ok(detail.includes('work.rating.grade'))
  assert.ok(detail.includes('className="creator-works"') && styles.includes('.creator-works li'))
})
