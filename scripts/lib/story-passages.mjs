import { createHash } from 'node:crypto'
import { openSync, closeSync, writeSync } from 'node:fs'

// The service and the web build must agree on the *contents* as well as the IDs.
// Never use a role, warning label, rating grade or a neighbouring edition as plot.
export function storyPassages(release, output) {
  const hash = createHash('sha256')
  const fd = output ? openSync(output, 'w') : undefined
  const records = release.getPublicCreatorGraphInput()
  const unique = values => [...new Set(values.filter(Boolean).map(s => s.normalize('NFKC').replace(/\s+/gu, ' ').trim()))].filter(Boolean)
  let described = 0
  try {
    for (const work of records) {
      const e = release.getPublicStoryInput(work) || {}
      const clues = unique([...(e.clues || []), ...(e.topics || [])]).join(' ')
      const plot = unique([clues, work.summary?.kind === 'source_summary' && work.summary.text?.slice(0, 300),
        work.rating.reasoningSummary?.slice(0, 260), ...(e.people || []).slice(0, 6)])
      const titles = unique([work.title, ...work.localizedTitles.map(t => t.title), ...work.aliases,
        ...(e.names || []).map(t => t[0]), ...Object.values(e.site || {})])
      const text = unique([...plot, ...titles.slice(0, plot.length ? 2 : 6)]).join(' · ')
      if (!text || !/^[1-9]\d{0,12}$/.test(work.workId)) throw new Error('Invalid story row ' + work.workId)
      const line = JSON.stringify([work.workId, Boolean(plot.length), text]) + '\n'
      hash.update(line)
      if (fd !== undefined) writeSync(fd, line)
      if (plot.length) described++
    }
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
  return { count: records.length, described, digest: hash.digest('hex') }
}
