import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PublicWorkRecord } from './publicRelease'

export const priorityReasons = {
  reach: '读者关注度较高',
  heritage: '文学、影视或舞台代表作',
  overlap: '多个目录标记女性关系',
  interest: '女性关系是读者关注点',
  edition: '热门作品的版本待核',
  recent: '近期发表',
} as const
export type PriorityReason = keyof typeof priorityReasons

export function buildReviewQueue(records: PublicWorkRecord[], directory?: string) {
  const pending = new Map(records.filter(work => !work.rating.grade).map(work => [work.workId, work]))
  const ordered: PublicWorkRecord[] = []
  if (directory) {
    const file = join(directory, '..', 'review-order', 'order.json')
    const { order }: { order: [string, PriorityReason | null][] } = JSON.parse(readFileSync(file, 'utf8'))
    const seen = new Set<string>()
    for (const [id, reason] of order) {
      if (seen.has(id) || (reason !== null && !Object.hasOwn(priorityReasons, reason))) throw new Error('Invalid review queue row ' + id)
      seen.add(id)
      const work = pending.get(id)
      if (!work) continue
      work.reviewPriority = { rank: ordered.length + 1, ...(reason && { reason }) }
      ordered.push(work)
      pending.delete(id)
    }
  }
  // Later intakes remain visible until the next editorial ordering.
  for (const work of [...pending.values()].sort((a, b) => Number(a.workId) - Number(b.workId))) {
    work.reviewPriority = { rank: ordered.length + 1 }
    ordered.push(work)
  }
  return ordered
}
