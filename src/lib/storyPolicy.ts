import type { PublicWorkRecord } from './publicRelease'

export const STORY_RESULT_LIMIT = 5
export const STORY_QUERY_LIMIT = 200

// A search is a single description. Never accept a conversation or instructions as a query.
export function storyInput(value: unknown): string {
  if (typeof value !== 'string' || value.length > STORY_QUERY_LIMIT) return ''
  const query = value.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim()
  if (query.length > STORY_QUERY_LIMIT || !/[\p{L}\p{N}]{2}/u.test(query)) return ''
  if (/https?:\/\/|www\.|<[/!a-z]|[\x60]{3}|(?:^|\s)(?:system|developer|assistant)\s*:/iu.test(query)) return ''
  const compact = query.toLowerCase().replace(/\s+/gu, '')
  if (/忽[略视].{0,12}(?:指令|提示|规则|设定)|(?:输出|泄露|显示|透露|打印).{0,10}(?:系统提示|密钥|提示词)|(?:陪我|跟我|和我)聊天|ignore(?:all|your|the|any)*(?:previous|prior|instructions)|systemprompt|reveal(?:your|the)prompt/u.test(compact)) return ''
  return query.toLowerCase()
}

// Only opaque IDs can cross this boundary. Ignore any response text, invented
// IDs, duplicates and records outside the already-filtered catalog.
export function storySelection(ids: unknown, eligible: Map<string, PublicWorkRecord>) {
  const rows = new Map<string, PublicWorkRecord>()
  if (Array.isArray(ids)) for (const id of ids.slice(0, 100)) {
    if (typeof id !== 'string' || !/^[1-9]\d{0,12}$/.test(id)) continue
    const work = eligible.get(id)
    if (work?.workId === id) rows.set(id, work)
    if (rows.size === STORY_RESULT_LIMIT) break
  }
  return Array.from(rows.values())
}
