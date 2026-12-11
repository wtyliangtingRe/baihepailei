import type { PublicWorkRecord } from '@/lib/publicRelease'
import { reviewedAssessment } from '@/lib/radar/publicPresentation'

export const publicOrigin = 'https://baihepailei.com'
export const browseOnly = { index: false, follow: true } as const

// Use the same evidence threshold for the sitemap and the work's own metadata.
// Catalogue and attribution-only records remain available in search on the site.
export function hasPublishedAssessment({ rating }: PublicWorkRecord): boolean {
  return Boolean(rating.state === 'rated' && rating.grade && reviewedAssessment(rating) && rating.evidenceUrl)
}
