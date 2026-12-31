/** @type {import('next').NextConfig} */
const nextConfig = {
  compress: true,
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  outputFileTracingIncludes: {
    '/*': [
      './data/public-release/v4/**/*',
      './data/public-release/search/**/*',
      './data/public-release/tag-discovery/**/*',
      './data/public-release/review-20261121/**/*',
      './data/public-release/identity-20261121/**/*',
      './data/public-release/bibliography-20261121/**/*',
      './data/public-release/world-arts/**/*',
      './data/public-release/review-order/order.json',
    ],
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }]
  },
}

export default nextConfig
