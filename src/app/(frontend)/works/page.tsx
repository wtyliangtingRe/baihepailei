import type { Metadata } from 'next'
import Link from 'next/link'
import finder from './finder.module.css'
import { redirect } from 'next/navigation'

import {
  searchPublicWorks,
  publicMediaFilter,
  PUBLIC_ART_FORMATS,
  PUBLIC_GRADES,
  PUBLIC_MEDIA_GROUPS,
  PUBLIC_RATING_STATES,
  type PublicGrade,
  type PublicRatingState,
  type PublicWorkRecord,
} from '@/lib/publicRelease'
import {
  chineseEditionTitle,
  compactCredits,
  gradeLabel,
  mediaGroupLabels,
  mediaLabel,
  publicStatusLabels,
  ratingClassEntries,
  ratingLead,
  reviewedAssessment,
} from '@/lib/radar/publicPresentation'

import { browseOnly } from '../_lib/discovery'
import { canonicalContentUrl } from '../_lib/content-identity'
import { priorityReasons } from '@/lib/publicReviewQueue'

export const dynamic = 'force-dynamic'

const worksPerPage = 20

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = await searchParams
  const filtered = ['q', 'mode', 'clue', 'grade', 'status', 'source', 'media', 'collection', 'queue'].some(key => first(params[key]).trim())
  const paged = Number(first(params.page)) > 1
  return {
    title: filtered ? '作品筛选结果' : '作品资料库',
    description: '按作品名、别名、主创、类型与警示检索作品，逐条查看评级依据和资料出处。',
    ...(filtered || paged ? { robots: browseOnly } : { alternates: { canonical: '/works' } }),
  }
}

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || '' : value || ''
}

function pageHref(filters: URLSearchParams, page: number): string {
  const params = new URLSearchParams(filters)
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return query ? `/works?${query}` : '/works'
}

function workCredits(work: PublicWorkRecord): string {
  if (work.creators.length) return compactCredits(work.creators)
  if (work.organizations.length) return compactCredits(work.organizations)
  return ''
}

export default async function WorksPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  const story = first(params.mode) === 'story'
  const mode = story ? 'story' : ''
  const rawQuery = [first(params.q).trim(), story ? first(params.clue).trim() : ''].filter(Boolean).join(' ')
  const q = rawQuery.slice(0, 200)
  const gradeRaw = first(params.grade).toUpperCase()
  const grade = PUBLIC_GRADES.includes(gradeRaw as PublicGrade) ? gradeRaw : ''
  const statusRaw = first(params.status)
  const status = PUBLIC_RATING_STATES.includes(statusRaw as PublicRatingState) ? statusRaw : ''
  const mediaRaw = first(params.media)
  const media = publicMediaFilter(mediaRaw)
  const rawSource = first(params.source)
  const source = rawSource === 'official' || rawSource === 'community' ? rawSource : ''
  const rawCollection = first(params.collection)
  const collection = rawCollection === 'discovery' || rawCollection === 'arts' ? rawCollection : ''
  const queue = first(params.queue) === 'priority' ? 'priority' : ''
  const rawPage = first(params.page)
  const page = /^\d+$/.test(rawPage) ? Math.max(1, Math.min(Number(rawPage), 10_000)) : 1
  const filters = Object.entries({ q, mode, grade, status, source, media, collection, queue }).filter(([, value]) => value)
  const paginationParams = new URLSearchParams(filters)
  const switchMode = new URLSearchParams(filters)
  if (story) switchMode.delete('mode')
  else switchMode.set('mode', 'story')
  const result = await searchPublicWorks({
    query: story ? rawQuery : q,
    mode,
    collection,
    queue,
    source,
    grade,
    status,
    media,
    limit: worksPerPage,
    offset: (page - 1) * worksPerPage,
  })
  const totalPages = Math.max(1, Math.ceil(result.total / worksPerPage))

  if (page > totalPages) {
    redirect(pageHref(paginationParams, totalPages))
  }

  const options = (
    <>
      {!queue && <label>
        <span>评级</span>
        <select defaultValue={grade} name="grade">
          <option value="">全部等级</option>
          {PUBLIC_GRADES.map((value) => (
            <option key={value} value={value}>{value} · {gradeLabel(value)}</option>
          ))}
        </select>
      </label>}
      <label>
        <span>作品类型</span>
        <select defaultValue={media} name="media">
          <option value="">全部类型</option>
          {PUBLIC_MEDIA_GROUPS.filter((value) => value !== 'unknown' && value !== 'other').map((value) => (
            <option key={value} value={value}>{mediaGroupLabels[value]}</option>
          ))}
          {PUBLIC_ART_FORMATS.map(format => <option key={format} value={format}>{mediaLabel('other', format)}</option>)}
          <option value="other">其他类型（含影视、舞台与诗歌）</option>
          <option value="unknown">类型待补</option>
        </select>
      </label>
      {!queue && <label>
        <span>评级进度</span>
        <select defaultValue={status} name="status">
          <option value="">全部进度</option>
          {PUBLIC_RATING_STATES.map((value) => (
            <option key={value} value={value}>{publicStatusLabels[value]}</option>
          ))}
        </select>
      </label>}
      {!queue && <label>
        <span>评级来源</span>
        <select defaultValue={source} name="source">
          <option value="">全部来源</option>
          <option value="official">官方来源</option>
          <option value="community">社区来源</option>
        </select>
      </label>}
    </>
  )

  return (
    <main className="page collection-page release-works-page">
      <section className={`page-heading collection-heading ${finder.heading}`}>
        <h1>{story ? '凭印象找作品' : queue ? '全站待评顺序' : collection === 'arts' ? '文学、影视与舞台' : collection === 'discovery' ? '标签补录作品' : '作品资料库'}</h1>
        <p>
          {story
            ? '还记得哪一幕？试试场景、人物或关系。'
            : queue
            ? '先查读者关注度高、女性关系常引起讨论的作品，也参考文学与影视作品的文化影响。每部作品评完后会移出队列。'
            : collection === 'arts'
            ? '从华语文学到泰国剧集，按作品与版本收录。原著、电影和舞台改编各有自己的条目与出处。'
            : collection === 'discovery'
            ? '这些作品来自百合、轻百合等目录标签与商店介绍。点开作品可查看收录出处，已评级的条目另列剧情依据。'
            : '可以搜中日英文名、罗马字、拼音首字母、角色、主创或警示。用空格组合线索，例如「终将成为你 漫画」。'}
        </p>
        <nav className={finder.tabs} aria-label="查找方式">
          <Link href={story ? pageHref(switchMode, 1) : pageHref(paginationParams, 1)} prefetch={false} aria-current={!story ? 'page' : undefined}>按名称查找</Link>
          <Link href={story ? pageHref(paginationParams, 1) : pageHref(switchMode, 1)} prefetch={false} aria-current={story ? 'page' : undefined}>凭印象找作品</Link>
        </nav>
        <form action="/works" className="works-filter-panel release-filter-panel">
          {story && <input name="mode" type="hidden" value="story" />}
          {collection && <input name="collection" value={collection} type="hidden" />}
          {queue && <input name="queue" value={queue} type="hidden" />}
          <div className={`works-filter-grid release-filter-grid${queue ? ' review-queue-filters' : ''}`}>
            <label>
              <span>{story ? '还记得哪些细节？' : '作品、角色、作者、机构或警示'}</span>
              <input key={mode + q} defaultValue={q} maxLength={200} name="q" required={story} placeholder={story ? '比如，学姐在学生会排练话剧' : '例如：终将成为你、Bloom Into You、NTR'} type="search" />
            </label>
            {story && q && q.length < 198 && <label className={finder.refine}>
              <span>再补充一条线索（选填）</span>
              <input key={q} maxLength={199 - q.length} name="clue" placeholder="职业、地点或相遇方式" type="search" />
            </label>}
            {story ? (
              <details className={finder.narrow} open={Boolean(grade || media || status || source)}>
                <summary>按类型、评级等条件缩小范围</summary>
                <div className={finder.options}>{options}</div>
              </details>
            ) : options}
          </div>
          <div className="works-filter-actions">
            <button className="result-link" type="submit">{story ? '找找看' : '应用筛选'}</button>
            <Link className="back-link" href={story ? '/works?mode=story' : queue ? '/works?queue=priority' : collection ? `/works?collection=${collection}` : '/works'}>清除筛选</Link>
            {(queue || collection) && <Link className="back-link" href="/works">全部作品</Link>}
            {!story && !collection && !queue && <Link className="back-link" href="/works?collection=discovery">查看本轮补录</Link>}
            {!story && !collection && !queue && <Link className="back-link" href="/works?collection=arts">文学与影视选目</Link>}
            {!story && !queue && <Link className="back-link" href="/works?queue=priority">全站待评顺序</Link>}
            {collection === 'discovery' && !queue && <Link className="back-link" href="/works?collection=discovery&status=not_assessed">本批待评作品</Link>}
          </div>
        </form>
        {story && <p className={finder.note}>只查本站已收录作品，每次最多列出 5 部。描述相似不代表剧情完全吻合，加上地点、职业或相遇方式更容易找准。</p>}
        {(!story || q) && <div className="collection-actions">
          <span>{result.total.toLocaleString('zh-CN')} {story ? '部候选' : '条结果'}</span>
          {!story && result.total > 0 && <span>第 {page} / {totalPages} 页</span>}
        </div>}
      </section>

      {story && !q ? (
        <section className={finder.examples} aria-labelledby="find-examples">
          <h2 id="find-examples">试试这些线索</h2>
          {['邻居，一个喜欢做饭，另一个很能吃', '高中学生会，学姐，校园舞台剧', '暗恋的朋友迷上了自己的虚拟主播身份'].map(example => {
            const params = new URLSearchParams(paginationParams)
            params.set('q', example)
            return <Link key={example} href={pageHref(params, 1)} prefetch={false}>{example} <span aria-hidden="true">→</span></Link>
          })}
        </section>
      ) : result.items.length ? (
        <section className="release-work-list">
          {result.items.map((work) => {
            const classes = ratingClassEntries(work.rating)
            const assessment = reviewedAssessment(work.rating)
            const credits = workCredits(work)
            const translated = chineseEditionTitle(work.title, work.localizedTitles)
            const hint = result.hints?.[work.workId]
            return (
              <article className="release-work-card release-work-card-public" key={work.workId}>
                <div className="release-work-rating">
                  {work.rating.grade ? (
                    <>
                      <span className={`rating-chip grade-${work.rating.grade}`}>{work.rating.grade}</span>
                      <small>{gradeLabel(work.rating.grade)}</small>
                    </>
                  ) : (
                    <>
                      <span className={`status-symbol status-${work.rating.state}`}>—</span>
                      <small>{publicStatusLabels[work.rating.state]}</small>
                    </>
                  )}
                </div>
                <div className="release-work-body">
                  <div className="result-card-header release-public-meta">
                    <span>{mediaLabel(work.media.group, work.media.type)}</span>
                    {(queue || status === 'not_assessed') && work.reviewPriority && <span>
                      全站待评第 {work.reviewPriority.rank.toLocaleString('zh-CN')} 位
                      {work.reviewPriority.reason && ' · ' + priorityReasons[work.reviewPriority.reason]}
                    </span>}
                    {work.rating.state !== 'rated' ? <span>{publicStatusLabels[work.rating.state]}</span> : null}
                  </div>
                  <h2><Link href={canonicalContentUrl('works', work.workId)}>{translated || work.title}</Link></h2>
                  {translated ? <p className="edition-original-title">{work.title}</p> : null}
                  {hint && hint !== '匹配名称 · ' + translated && <p className={finder.hint}>{hint}</p>}
                  {credits ? <p className="release-credit-line">{credits}</p> : null}
                  {!assessment && <p className="result-text">{ratingLead(work.rating)}</p>}
                  <div className="release-warning-row" aria-label="评级依据与警示">
                    {work.publicTags.slice(0, 2).map((tag) => (
                      <span className="release-warning-chip warning-preference" key={tag.key}>{tag.label}</span>
                    ))}
                    {classes.map(({ code, definition }) => (
                      <span className={`release-warning-chip warning-grade-${definition.grade}`} key={code}>
                        {definition.label}
                      </span>
                    ))}
                    {work.rating.uncertaintyKind ? <span className="release-warning-chip warning-data">具体雷点未确认</span> : null}
                    {work.rating.needsMoreResearch && !work.rating.gradeReviewed ? <span className="release-warning-chip warning-data">资料仍待补充</span> : null}
                    {work.rating.state === 'rated' && !classes.length && !work.rating.uncertaintyKind ? (
                      <span className="release-warning-chip warning-data">细分依据待补录</span>
                    ) : null}
                  </div>
                  {assessment && (
                    <details className="card-assessment-reason">
                      <summary>评级理由<span>含剧透</span></summary>
                      <p>{assessment}</p>
                      {work.rating.evidenceUrl && (
                        <Link href={`${canonicalContentUrl('works', work.workId)}#work-sources`}>核对这部作品的出处</Link>
                      )}
                    </details>
                  )}
                  <div className="release-work-footer">
                    {work.firstPublished && <span>首发 <time dateTime={work.firstPublished}>{work.firstPublishedLabel || work.firstPublished.slice(0, 10)}</time></span>}
                    <Link className="result-link" href={'/compare?left=' + work.workId} prefetch={false}>加入对比</Link>
                    <Link className="result-link" href={canonicalContentUrl('works', work.workId)}>查看详情</Link>
                  </div>
                </div>
              </article>
            )
          })}
        </section>
      ) : (
        <section className="empty-state small">
          <h2>没有匹配记录</h2>
          <p>{story ? '换一个更具体的场景，或去掉一条不确定的线索。' : '试试别名、作者或角色名，也可以放宽筛选条件。'}</p>
          <Link href={pageHref(switchMode, 1)} prefetch={false}>{story ? '改用名称查找' : '只记得剧情？用这段话找作品'}</Link>
        </section>
      )}

      {(!story || q) && totalPages > 1 && (
        <nav className="collection-actions release-pagination" aria-label="作品分页">
          {page > 1 ? (
            <Link className="back-link" href={pageHref(paginationParams, page - 1)} rel="prev">上一页</Link>
          ) : <span aria-disabled="true">上一页</span>}
          <span aria-current="page">第 {page} / {totalPages} 页</span>
          {page < totalPages ? (
            <Link className="back-link" href={pageHref(paginationParams, page + 1)} rel="next">下一页</Link>
          ) : <span aria-disabled="true">下一页</span>}
          <form action="/works" className="works-page-jump" method="get">
            {filters.map(([name, value]) => (
              <input key={name} name={name} type="hidden" value={value} />
            ))}
            <label>
              页码
              <input
                key={page}
                defaultValue={page}
                inputMode="numeric"
                max={totalPages}
                min={1}
                name="page"
                required
                step={1}
                type="number"
              />
            </label>
            <button className="back-link" type="submit">跳转</button>
          </form>
        </nav>
      )}
    </main>
  )
}
