import type { MetadataRoute } from 'next'
import { getPublicCreatorGraphInput } from '@/lib/publicRelease'
import { canonicalContentUrl } from './(frontend)/_lib/content-identity'
import { hasPublishedAssessment, publicOrigin } from './(frontend)/_lib/discovery'

// A release is immutable. Build the map once from the merged records, without
// loading the creator graph or re-running a full search for every results page.
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = [
    '/', '/reading-notes/editions', '/reading-notes', '/compare', '/works',
    '/ratings', '/rules', '/recommendations', '/updates', '/feedback', '/privacy',
  ]
  const works = getPublicCreatorGraphInput().filter(hasPublishedAssessment)
  return [
    ...pages.map(path => ({ url: publicOrigin + path })),
    ...works.map(work => ({ url: publicOrigin + canonicalContentUrl('works', work.workId) })),
  ]
}
