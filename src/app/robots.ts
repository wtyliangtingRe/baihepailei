import type { MetadataRoute } from 'next'
import { publicOrigin } from './(frontend)/_lib/discovery'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: publicOrigin + '/sitemap.xml',
  }
}
