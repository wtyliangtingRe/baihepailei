import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { getPublicWorkById, getPublicWorkList, type PublicWorkRecord } from '@/lib/publicRelease'
import {
  chineseEditionTitle, compactCredits, gradeLabel, mediaLabel, publicStatusLabels, ratingClassEntries,
} from '@/lib/radar/publicPresentation'

import { canonicalContentUrl } from '../_lib/content-identity'
import { browseOnly } from '../_lib/discovery'
import { editionGuides } from '../reading-notes/editions/guides'

export const dynamic = 'force-dynamic'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }
const pageSize = 8

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return {
    title: '作品对比',
    description: '选择两部作品或同一故事的两个版本，并排核对主创、评级、警示和出处。剧情依据可分别展开。',
    ...(Object.keys(await searchParams).length ? { robots: browseOnly } : { alternates: { canonical: '/compare' } }),
  }
}

function single(value?: string | string[]) {
  return (Array.isArray(value) ? value[0] : value)?.trim() || ''
}

function selection(left?: string, right?: string, q?: string, page = 1) {
  const params = new URLSearchParams()
  if (left) params.set('left', left)
  if (right) params.set('right', right)
  if (q) params.set('q', q)
  if (q && page > 1) params.set('page', String(page))
  if (!params.size) params.set('new', '1')
  return '/compare?' + params.toString()
}

function title(work: PublicWorkRecord) {
  return chineseEditionTitle(work.title, work.localizedTitles) || work.title
}

function edition(work: PublicWorkRecord) {
  const credits = work.creators.length ? work.creators : work.organizations
  return [mediaLabel(work.media.group, work.media.type), work.firstPublished?.slice(0, 4),
    credits.length ? compactCredits(credits, 2) : ''].filter(Boolean).join(' · ')
}

function WorkColumn({ work, other, position }: {
  work: PublicWorkRecord | null
  other: PublicWorkRecord | null
  position: string
}) {
  if (!work) return (
    <section className="compare-slot is-empty">
      <h2>{position}部</h2>
      <a href="#compare-query">搜索并选入作品</a>
    </section>
  )

  const path = canonicalContentUrl('works', work.workId)
  const { rating } = work
  const classes = ratingClassEntries(rating)
  const prefs = work.publicTags.filter(tag => tag.group !== '评级来源')
  const sourced = work.publicTags.find(tag => tag.group === '评级来源')
  return (
    <section className="compare-slot">
      <span className="reading-edition">{position}部 · {edition(work)}</span>
      <h2><Link href={path}>{title(work)}</Link></h2>
      {title(work) !== work.title && <p className="reading-edition">{work.title}</p>}
      <div className="compare-grade">
        {rating.grade && <span className={'rating-chip grade-' + rating.grade}>{rating.grade}</span>}
        <strong>{rating.grade ? gradeLabel(rating.grade) : publicStatusLabels[rating.state]}</strong>
      </div>
      {classes.length > 0 && <ul className="compare-labels">
        {classes.map(({ code, definition }) => (
          <li key={code}>{definition.label}
            {other?.rating.grade && other.rating.classes.includes(code) && <small>两部都有</small>}
          </li>
        ))}
      </ul>}
      {prefs.length > 0 && <p>另有提示 · {prefs.map(tag => tag.label).join('、')}</p>}
      {!rating.grade && <p>本条还没有评级，不能据此排除雷点。</p>}
      {sourced && <p className="reading-edition">评级依据 · {sourced.label}</p>}
      {rating.reasoningSummary && <details className="card-assessment-reason">
        <summary>展开本版依据<span>含剧透</span></summary>
        <p>{rating.reasoningSummary}</p>
      </details>}
      <nav className="library-shortcuts" aria-label={position + '部作品的资料'}>
        <Link href={path}>查看详情</Link>
        {rating.evidenceUrl && <Link href={path + '#work-sources'}>核对出处</Link>}
      </nav>
    </section>
  )
}

export default async function ComparePage({ searchParams }: Props) {
  const params = await searchParams
  const example = Object.keys(params).length === 0
  const a = example ? '5409' : single(params.left)
  const b = example ? '5410' : single(params.right)
  const left = a ? getPublicWorkById(a) : null
  const candidate = b ? getPublicWorkById(b) : null
  const duplicate = Boolean(candidate && candidate.workId === left?.workId)
  const right = duplicate ? null : candidate
  const query = single(params.q).slice(0, 200)
  const page = Math.max(1, Math.min(10000, Math.floor(Number(single(params.page))) || 1))
  const result = query ? getPublicWorkList({ query, limit: pageSize, offset: (page - 1) * pageSize }) : null
  const pages = Math.max(1, Math.ceil((result?.total || 0) / pageSize))
  if (result && page > pages) redirect(selection(left?.workId, right?.workId, query, pages))
  const guide = editionGuides.find(item => item.editions.some(e => e.id === left?.workId || e.id === right?.workId))

  return (
    <main className="page collection-page compare-page">
      <header className="page-heading collection-heading">
        <h1>作品对比</h1>
        <p>选两部作品，或同一部作品的两个版本。先看主创与警示，想知道具体情节时再分别展开。复制地址就能分享这组对比。</p>
        <nav className="library-shortcuts" aria-label="试读对比">
          {editionGuides.map(item => <Link key={item.slug} href={selection(...item.pair)}>{item.title}</Link>)}
          <Link href="/compare?new=1">清空重选</Link>
        </nav>
      </header>

      <section className="detail-card compare-picker">
        <form action="/compare#matches" className="library-search" role="search">
          {left && <input type="hidden" name="left" value={left.workId} />}
          {right && <input type="hidden" name="right" value={right.workId} />}
          <label htmlFor="compare-query">查找要加入对比的作品</label>
          <div>
            <input type="search" id="compare-query" name="q" key={query} defaultValue={query} maxLength={200} placeholder="作品名、别名或作者" required />
            <button type="submit">搜索</button>
          </div>
        </form>
        {duplicate && <p role="status">两个选择指向同一条记录，已保留一份。请再选一部。</p>}
        {((a && !left) || (b && !candidate)) && <p role="status">有一条作品链接无效，其他选择仍然保留。</p>}
        {result && <div id="matches">
          {(left || right) && <p className="reading-edition">
            第一部 · {left ? title(left) + '（' + edition(left) + '）' : '未选'}<br />
            第二部 · {right ? title(right) + '（' + edition(right) + '）' : '未选'}
          </p>}
          <p role="status">{result.total ? '找到 ' + result.total.toLocaleString('zh-CN') + ' 部作品' : '没有匹配的作品。试试原名、别名或作者名。'}</p>
          <ul className="compare-results">
            {result.items.map(work => {
              const chosen = work.workId === left?.workId || work.workId === right?.workId
              return (
                <li key={work.workId}>
                  <div>
                    <Link href={canonicalContentUrl('works', work.workId)} prefetch={false}>{title(work)}</Link>
                    <span className="reading-edition">{edition(work)}</span>
                  </div>
                  {chosen ? <span>已选第{work.workId === left?.workId ? '一' : '二'}部</span> : (
                    <div className="compare-actions">
                      <Link prefetch={false} href={selection(work.workId, right?.workId) + '#pair'}>{left ? '替换' : '选为'}第一部</Link>
                      <Link prefetch={false} href={selection(left?.workId, work.workId) + '#pair'}>{right ? '替换' : '选为'}第二部</Link>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          <nav className="library-shortcuts" aria-label="对比搜索结果">
            {page > 1 && <Link prefetch={false} href={selection(left?.workId, right?.workId, query, page - 1) + '#matches'}>上一页</Link>}
            {pages > 1 && <span>第 {page} / {pages} 页</span>}
            {page < pages && <Link prefetch={false} href={selection(left?.workId, right?.workId, query, page + 1) + '#matches'}>下一页</Link>}
            <Link href={selection(left?.workId, right?.workId)}>收起搜索结果</Link>
          </nav>
        </div>}
      </section>

      <div id="pair">
        {example && <p className="reading-edition">示例 · 《安达与岛村》的电视动画和原作小说</p>}
        <div className="compare-board">
          <WorkColumn work={left} other={right} position="第一" />
          <WorkColumn work={right} other={left} position="第二" />
        </div>
        <nav className="library-shortcuts" aria-label="继续对比">
          <a href="#compare-query">继续选作品</a>
          {left && right && <Link href={selection(right.workId, left.workId) + '#pair'}>交换顺序</Link>}
          {guide && <Link href={'/reading-notes/editions#' + guide.slug}>读《{guide.title}》的版本导读</Link>}
          <Link href="/rules">查看警示的判定条件</Link>
        </nav>
      </div>
    </main>
  )
}
