import type { Metadata } from 'next'
import Link from 'next/link'

import { canonicalContentUrl } from '../_lib/content-identity'
import { relationshipCases } from './relationship-cases'

export const metadata: Metadata = {
  alternates: { canonical: '/reading-notes' },
  title: '评级手记 · 三部漫画里的关系证据',
  description: '从《苹果芭菲》的一段悼词，到伊藤ハチ笔下的婚姻与猫之城的姐妹，逐例查看版本、原作出处，以及哪些剧情决定了本站评级。',
}

export default function ReadingNotesPage() {
  return (
    <main className="page collection-page reading-notes">
      <header className="page-heading collection-heading">
        <p className="eyebrow">评级手记 · <time dateTime="2026-12-01">2026 年 12 月 1 日</time></p>
        <h1>三部漫画里的关系证据</h1>
        <p>买一整本合集、找一段已有承诺的恋爱、追一部还在连载的群像，读者想知道的是三件不同的事。我们从三部漫画各挑了一处影响选择的细节。具体情节收在可以自行展开的段落里。</p>
        <nav aria-label="本篇目录" className="library-shortcuts">
          {relationshipCases.map(note => <a href={`#case-${note.workId}`} key={note.workId}>{note.title}</a>)}
        </nav>
      </header>
      {relationshipCases.map(note => (
        <article className="detail-card reading-case" id={`case-${note.workId}`} key={note.workId}>
          <h2>{note.question}</h2>
          <p className="reading-edition">{note.scope}</p>
          <p>{note.reading}</p>
          <details className="card-assessment-reason">
            <summary>展开剧情与评级依据<span>含剧透</span></summary>
            {note.evidence.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
          </details>
          <ul className="reading-sources" aria-label={`${note.title}的核验来源`}>
            {note.sources.map(source => <li key={source.url}><a href={source.url}>{source.label}</a></li>)}
          </ul>
          <Link className="back-link" href={canonicalContentUrl('works', note.workId)}>查看《{note.title}》的当前评级</Link>
        </article>
      ))}
      <footer className="library-shortcuts" aria-label="延伸阅读">
        <Link href="/reading-notes/editions">接着读《动画看完，原作从哪读起？》</Link>
        <Link href="/compare">并排查看两部作品</Link>
        <Link href="/rules">查阅评级细则</Link>
        <Link href="/feedback">补充版本或指出错误</Link>
      </footer>
    </main>
  )
}
