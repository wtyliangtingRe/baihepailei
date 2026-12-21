import type { Metadata } from 'next'
import Link from 'next/link'

import {
  getPublicCatalogMergeStats,
  getPublicReleaseManifest,
  getPublicRecentWorks,
  getPublicWorkById,
  getPublicWorkList,
} from '@/lib/publicRelease'
import { mediaLabel } from '@/lib/radar/publicPresentation'

import DisplayAd from './_components/DisplayAd'
import { canonicalContentUrl } from './_lib/content-identity'
import { relationshipCases } from './reading-notes/relationship-cases'
import { editionGuides } from './reading-notes/editions/guides'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  description: '查百合作品的关系走向与内容警示。并排对比动画、原作和不同卷次，按分集、分卷出处选择适合自己的版本。',
  alternates: { canonical: '/' },
}

function number(value: number): string {
  return value.toLocaleString('zh-CN')
}

// The copy describes a particular edition. Hide a pick if its record is merged
// or leaves the S/A shelf rather than transferring the note to a new edition.
const readingPicks = [
  ['4116', '想做料理的她与爱吃美食的她', '想读相爱以后的日常，可以从一顿饭跟到两人一起找房子。第 5 卷也写到了同性伴侣租房时碰到的阻力。'],
  ['6548', '牵牛花与加濑同学。', '适合想跳过漫长猜心、直接看交往日常的人。毕业将近，山田和加濑要把对方放进自己的升学计划里。'],
  ['70013', '电报俱乐部的最后一夜', '想读校园之外的故事，跟莉莉走进 1954 年的旧金山。唐人街的家与俱乐部里的新生活，牵动着她和凯丝的选择。'],
  ['23669', '恋语轻唱', '两个人都说自己一见钟情，一个说的是舞台上的憧憬，另一个已经心动。喜欢看误会慢慢解开的读者，可以从迎新演出看起。'],
  ['31583', '她的眼泪曾是我的光芒', '适合想玩短篇的人。时间可以一再回到遇见空间的那一刻。重来几次之后，再看看第三个人在这段相遇里失去了什么。'],
  ['32309', '愿你幸福', '想自己选路线，可以陪咪狐逛逛惠灵顿。喜欢听旧故事，去朱丽叶的图书馆。想看故事如何写成，去认识立志当作家的艾丝潘。'],
]

export default function HomePage() {
  const manifest = getPublicReleaseManifest()
  const recent = getPublicRecentWorks().slice(0, 4)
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
    <main className="home release-home">
      <div className="home-stack">
        <section aria-labelledby="library-title" className="library-cover">
          <div className="library-intro">
            <h1 id="library-title">百合排雷资料库</h1>
            <p>查关系走向，避开在意的情节。遇到同名作品，还可以对比动画、原作和不同卷次。</p>
            <form action="/search" className="library-search" role="search">
              <label htmlFor="home-search-input">搜索作品、作者、机构或警示</label>
              <div>
                <input id="home-search-input" name="q" placeholder="作品名、别名或关键词" type="search" />
                <button type="submit">搜索</button>
              </div>
            </form>
            <nav aria-label="浏览资料库" className="library-shortcuts">
              <Link href="/works">全部作品</Link>
              <Link href="/works?status=rated">已有评级</Link>
              <Link href="/compare">作品对比</Link>
              <Link href="/rules">警示细则</Link>
            </nav>
          </div>
          <div aria-hidden="true" className="library-art" />
        </section>

        <section className="release-section" aria-labelledby="home-editions">
          <div className="release-section-heading">
            <h2 id="home-editions">版本导读</h2>
            <Link className="back-link" href="/reading-notes/editions">阅读三组导读</Link>
          </div>
          <div className="reading-previews">
            {editionGuides.map(item => (
              <article key={item.slug}>
                <p className="reading-edition">{item.title}</p>
                <h3><Link href={'/reading-notes/editions#' + item.slug}>{item.question}</Link></h3>
                <p>{item.teaser}</p>
                <Link className="edition-jump" href={'/compare?left=' + item.pair[0] + '&right=' + item.pair[1]}>{item.action} →</Link>
              </article>
            ))}
          </div>
        </section>

        <section className="release-section" aria-labelledby="home-reading-notes">
          <div className="release-section-heading">
            <h2 id="home-reading-notes">评级手记</h2>
            <Link className="back-link" href="/reading-notes">阅读全文与出处</Link>
          </div>
          <div className="reading-previews">
            {relationshipCases.map(note => (
              <article key={note.workId}>
                <p className="reading-edition">{note.title}</p>
                <h3><Link href={`/reading-notes#case-${note.workId}`}>{note.question}</Link></h3>
                <p>{note.teaser}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="release-stat-grid release-stat-grid-public" aria-label="公开资料概览">
          <article>
            <span>已有评级</span>
            <strong>{number(ratedVisible)}</strong>
            <small>S–F 评级作品</small>
          </article>
          <article>
            <span>S / A 级</span>
            <strong>{number(safeVisible)}</strong>
            <small>安心向优先入口</small>
          </article>
          <article>
            <span>可浏览作品</span>
            <strong>{number(merge.visibleWorks)}</strong>
            <small>动画、漫画、小说与游戏等</small>
          </article>
          <article>
            <span>已有来源简介</span>
            <strong>{number(merge.sourcedPlotSummaries)}</strong>
            <small>附有来源的剧情简介</small>
          </article>
        </section>

        {recent.length > 0 && <section className="release-section" aria-labelledby="home-recent-title">
          <div className="release-section-heading">
            <div><h2 id="home-recent-title">新作评级</h2></div>
            <Link className="back-link" href="/updates#recent-works">查看本期新作</Link>
          </div>
          <div className="release-featured-grid">
            {recent.map(({ work, releasedOn, title }) => (
              <Link className="release-featured-card" href={canonicalContentUrl('works', work.workId)} key={work.workId}>
                <span className={`rating-chip grade-${work.rating.grade}`}>{work.rating.grade}</span>
                <div><h3>{title}</h3><p><time dateTime={releasedOn}>{releasedOn}</time> · {mediaLabel(work.media.group, work.media.type)}</p></div>
              </Link>
            ))}
          </div>
        </section>}

        <section className="release-section">
          <div className="release-section-heading">
            <div>
              <h2>安心向作品</h2>
            </div>
            <Link className="back-link" href="/recommendations">浏览全部 S / A 级作品</Link>
          </div>
          <div className="release-featured-grid">
            {featured.map(({ work, title, note }) => {
              return (
                <Link className="release-featured-card" href={canonicalContentUrl('works', work.workId)} key={work.workId}>
                  <span className={`rating-chip grade-${work.rating.grade}`}>{work.rating.grade}</span>
                  <div>
                    <h3>{title}</h3>
                    <p>{mediaLabel(work.media.group, work.media.type)} · {note}</p>
                  </div>
                </Link>
              )
            })}
          </div>
        </section>

        {process.env.NEXT_PUBLIC_ADSTERRA_ENABLED === 'true' && <DisplayAd />}

        <section className="release-method-note release-method-note-public">
          <div>
            <h2>资料完善进度</h2>
          </div>
          <p>
            目前有 {number(notAssessedVisible)} 部作品尚未评级。目录标签只用于发现作品，评级另查原作、出版资料和社区记录。有争议时按证据支持的较低等级标注，并保留出处。
            {manifest.counts.dUnclearRatings > 0 && `另有 ${number(manifest.counts.dUnclearRatings)} 条早期记录的具体雷点仍待核实。`}
          </p>
          <Link className="result-link" href="/works?queue=priority">查看待评顺序</Link>
        </section>
        <details className="library-disclaimer">
          <summary>评级说明与免责声明</summary>
          <p>本站借助 AI 收集资料、辅助评级，可能出现误判或遗漏。评级以已核实的版本和剧情为准，连载进展、改编和新资料都可能改变结论。尚未评级或缺少警示的作品仍需核验。</p>
          <p>如发现错误，可在<Link href="/feedback">补充纠错页</Link>提交作品名、版本与相关依据。</p>
        </details>
      </div>
    </main>
  )
}
