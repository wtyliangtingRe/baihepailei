import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'

import {
  getPublicCatalogMergeStats,
  getPublicRecentWorks,
  getPublicWorkById,
  getPublicWorkList,
  type PublicWorkRecord,
} from '@/lib/publicRelease'
import { mediaLabel } from '@/lib/radar/publicPresentation'

import DisplayAd from './_components/DisplayAd'
import { canonicalContentUrl } from './_lib/content-identity'
import styles from './home.module.css'
import { editionGuides } from './reading-notes/editions/guides'
import { relationshipCases } from './reading-notes/relationship-cases'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  description: '查百合作品的关系走向与内容警示。并排对比动画、原作和不同卷次，按分集、分卷出处选择适合自己的版本。',
  alternates: { canonical: '/' },
}

function number(value: number): string {
  return value.toLocaleString('zh-CN')
}

// Each caption describes one specific edition. Don't transfer it to another
// edition after a merge, or keep it on this shelf if the rating changes.
const readingPicks = [
  ['4116', '想做料理的她与爱吃美食的她', '从一起吃饭，到一起找房子。'],
  ['6548', '牵牛花与加濑同学。', '毕业后，还能在同一座城市吗？'],
  ['70013', '电报俱乐部的最后一夜', '跟莉莉走进 1954 年的旧金山。'],
  ['23669', '恋语轻唱', '同是一见钟情，她们却会错了意。'],
  ['31583', '她的眼泪曾是我的光芒', '让时间倒流，再和她相遇。'],
  ['32309', '愿你幸福', '陪咪狐在惠灵顿邂逅爱情。'],
]

function ShelfEntry({ work, title, children }: {
  work: PublicWorkRecord
  title: string
  children: ReactNode
}) {
  return (
    <li>
      <Link href={canonicalContentUrl('works', work.workId)} className={styles.entry}>
        <span className={`rating-chip grade-${work.rating.grade}`}>{work.rating.grade}</span>
        <span className={styles.entryCopy}>
          <strong>{title}</strong>
          <span>{mediaLabel(work.media.group, work.media.type)} · {children}</span>
        </span>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
      </Link>
    </li>
  )
}

export default function HomePage() {
  const recent = getPublicRecentWorks().slice(0, 6)
  const merge = getPublicCatalogMergeStats()
  const ratedVisible = merge.ratedVisibleWorks
  const safeVisible =
    getPublicWorkList({ grade: 'S', status: 'rated', limit: 1 }).total +
    getPublicWorkList({ grade: 'A', status: 'rated', limit: 1 }).total
  const notAssessedVisible = merge.visibleWorks - ratedVisible
  const featured = readingPicks.flatMap(([id, title, note]) => {
    const work = getPublicWorkById(id)
    return work?.workId === id && (work.rating.grade === 'S' || work.rating.grade === 'A')
      ? [{ work, title, note }] : []
  })

  return (
    <main className={styles.home}>
      <section aria-labelledby="library-title" className={styles.cover}>
        <div className={styles.art} aria-hidden="true" />
        <div className={styles.intro}>
          <h1 id="library-title">百合排雷资料库</h1>
          <p>
            查关系走向，避开你在意的情节。
            <Link className={styles.find} href="/works?mode=story" prefetch={false}>凭印象找作品 <span aria-hidden="true">→</span></Link>
          </p>
          <form action="/search" className={styles.search} role="search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="7.5" /><path d="m16 16 5 5" />
            </svg>
            <input
              id="home-search-input"
              aria-label="搜索作品、读音、别名、角色、作者、机构或警示"
              name="q"
              placeholder="作品名、读音、角色或作者"
              type="search"
            />
            <button type="submit">搜索</button>
          </form>
          <nav aria-label="浏览资料库" className={styles.stats}>
            <Link href="/works">全部作品 <b>{number(merge.visibleWorks)}</b></Link>
            <Link href="/works?status=rated">已评级 <b>{number(ratedVisible)}</b></Link>
            <Link href="/recommendations">S / A 级 <b>{number(safeVisible)}</b></Link>
          </nav>
        </div>
      </section>

      <aside className={styles.notice} aria-labelledby="rating-reminder" role="note">
        <strong id="rating-reminder">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10 4a2 2 0 0 1 4 0m-4 16a2.3 2.3 0 0 0 4 0M5 11a7 7 0 0 1 14 0c0 4 2 4 2 6H3c0-2 2-2 2-6Z" />
          </svg>
          排雷提醒
        </strong>
        <p>
          <span>本站借助 AI 整理资料，也参考社区反馈，评级可能有误或遗漏。</span>
          <span>连载作品可能出现意外转折，最新剧情未必已计入评级。</span>
        </p>
        <Link href="/feedback">补充纠错 <span aria-hidden="true">→</span></Link>
      </aside>

      <div className={styles.shelves}>
        {featured.length > 0 && (
          <section aria-labelledby="home-picks">
            <div className={styles.heading}>
              <h2 id="home-picks">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-4-7 4Z" />
                  <path d="M12 13s-3.6-2.4-3.6-4.3A1.97 1.97 0 0 1 12 7.6a1.97 1.97 0 0 1 3.6 1.1c0 1.9-3.6 4.3-3.6 4.3Z" fill="currentColor" stroke="none" />
                </svg>
                安心向作品
              </h2>
              <Link href="/recommendations">更多推荐 <span aria-hidden="true">→</span></Link>
            </div>
            <ul>
              {featured.map(({ work, title, note }) => (
                <ShelfEntry key={work.workId} work={work} title={title}>{note}</ShelfEntry>
              ))}
            </ul>
          </section>
        )}

        {recent.length > 0 && (
          <section aria-labelledby="home-recent-title">
            <div className={styles.heading}>
              <h2 id="home-recent-title">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M10 4C9 10 8 11 2 12c6 1 7 2 8 8 1-6 2-7 8-8-6-1-7-2-8-8Zm8-2v6m-3-3h6m-2 11v5m-2.5-2.5h5" />
                </svg>
                新作评级
              </h2>
              <Link href="/updates#recent-works">全部新作 <span aria-hidden="true">→</span></Link>
            </div>
            <ul>
              {recent.map(({ work, releasedOn, title }) => (
                <ShelfEntry key={work.workId} work={work} title={title}>
                  <time dateTime={releasedOn}>{releasedOn}</time> 发行
                </ShelfEntry>
              ))}
            </ul>
          </section>
        )}
      </div>

      {process.env.NEXT_PUBLIC_ADSTERRA_ENABLED === 'true' && <DisplayAd />}

      <section className={styles.progress} aria-labelledby="catalog-progress">
        <h2 id="catalog-progress">资料完善进度</h2>
        <progress aria-label="已评级作品占比" value={ratedVisible} max={merge.visibleWorks} />
        <p>已评级 {number(ratedVisible)} 部，另有 {number(notAssessedVisible)} 部待评。</p>
        <Link href="/works?queue=priority">查看待评顺序 <span aria-hidden="true">→</span></Link>
      </section>

      <details className={styles.index}>
        <summary>按作品查看版本导读与评级手记</summary>
        <nav aria-label="导读与手记索引">
          <div>
            {editionGuides.map(({ slug, title, question }) => (
              <Link key={slug} href={`/reading-notes/editions#${slug}`}>《{title}》{question}</Link>
            ))}
          </div>
          <div>
            {relationshipCases.map(({ workId, title, question }) => (
              <Link key={workId} href={`/reading-notes#case-${workId}`}>《{title}》{question}</Link>
            ))}
          </div>
        </nav>
      </details>
    </main>
  )
}
