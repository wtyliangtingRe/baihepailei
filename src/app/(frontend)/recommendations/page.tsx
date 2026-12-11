import Link from 'next/link'

import { getRecommendationBatch } from './get-batch'
import RecommendationList from './RecommendationList'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: '安心向浏览',
  description: '从 S、A 级作品里挑选下一部，按卷核对关系进展和评级出处。',
  alternates: { canonical: '/recommendations' },
}

export default function RecommendationsPage() {
  const batch = getRecommendationBatch()

  return (
    <main className="page collection-page">
      <section className="page-heading collection-heading">
        <p className="eyebrow">从高等级开始</p>
        <h1>安心向浏览</h1>
        <div className="collection-actions">
          <Link className="back-link" href="/works?grade=S">全部 S 级</Link>
          <Link className="back-link" href="/works?grade=A">全部 A 级</Link>
        </div>
      </section>
      <section className="detail-card reading-case" aria-labelledby="recommendation-note">
        <h2 id="recommendation-note">《轻声密语》该看哪一卷的评级？</h2>
        <p>同样写纯夏和汐，资料库给第六卷 A、第九卷 S。第六卷写的是两人终于察觉对方的心意，第九卷才回答她们愿意怎样向身边的人介绍这段关系。如果你正读到中途，可以只翻手里那一卷的依据，把毕业时的选择留到读完再看。</p>
        <div className="library-shortcuts">
          <Link href="/works/w-3777">第六卷的评级与出处</Link>
          <Link href="/works/w-3780">第九卷的评级与出处</Link>
          <Link href="/compare?left=3777&right=3780">并排看两卷的差别</Link>
        </div>
      </section>
      <RecommendationList initialBatch={batch} />
    </main>
  )
}
