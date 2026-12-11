import type { Metadata } from 'next'
import Link from 'next/link'

import { getPublicWorkById } from '@/lib/publicRelease'
import { canonicalContentUrl } from '../../_lib/content-identity'
import { editionGuides } from './guides'

export const metadata: Metadata = {
  title: '动画看完，原作从哪读起？三组百合作品的版本导读',
  description: '辨认《安达与岛村》的两套漫画，从《终将成为你》动画接读原作，分清《永别了蔷薇花园》的两段感情。附分卷和分集出处。',
  alternates: { canonical: '/reading-notes/editions' },
}

export default function EditionNotes() {
  return (
    <main className="page collection-page reading-notes">
      <header className="page-heading collection-heading">
        <p className="eyebrow">版本导读 · <time dateTime="2026-12-11">2026 年 12 月 11 日</time></p>
        <h1>动画看完，原作从哪读起？</h1>
        <p>有时差一卷就错过了关键的那场谈话，有时拿起同名的书，才发现是另一位画师画的。这里按读者最容易拿错的版本分了三组。先看选书建议，想知道关系走向时再展开剧透。</p>
        <nav className="library-shortcuts" aria-label="跳到作品">
          {editionGuides.map(item => <a href={'#' + item.slug} key={item.slug}>{item.title}</a>)}
        </nav>
      </header>
      {editionGuides.map(item => (
        <article key={item.slug} id={item.slug} className="detail-card reading-case edition-case">
          <p className="eyebrow">{item.title}</p>
          <h2>{item.question}</h2>
          <p className="edition-answer">{item.lead}</p>
          {item.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
          <details className="card-assessment-reason">
            <summary>展开关系走向与判断依据<span>含剧透</span></summary>
            <p>{item.spoiler}</p>
          </details>
          <ul className="edition-list" aria-label={item.title + '的站内版本'}>
            {item.editions.map(edition => {
              const work = getPublicWorkById(edition.id)
              return work && (
                <li key={edition.id}>
                  <Link href={canonicalContentUrl('works', work.workId)}>
                    <span>{edition.label}</span>
                    <span>{work.rating.grade ? work.rating.grade + ' 级' : '待评'} →</span>
                  </Link>
                </li>
              )
            })}
          </ul>
          <Link className="back-link" href={'/compare?left=' + item.pair[0] + '&right=' + item.pair[1]}>{item.action}</Link>
          <h3>分卷与分集出处</h3>
          <ul className="reading-sources">
            {item.sources.map(([label, url]) => <li key={url}><a href={url}>{label}</a></li>)}
          </ul>
        </article>
      ))}
      <footer className="reading-case">
        <p>百合排雷 · AI 辅助整理。卷次和情节线索取自上列出版方及动画官网，续读建议是本站的解读。具体评级随资料库更新，点开任一版本可查本版依据和社区资料。</p>
        <nav className="library-shortcuts" aria-label="延伸阅读">
          <Link href="/reading-notes">三部漫画里的关系证据</Link>
          <Link href="/compare">自己选两部作品对比</Link>
          <Link href="/feedback">补充版本或纠错</Link>
        </nav>
      </footer>
    </main>
  )
}
