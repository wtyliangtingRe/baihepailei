import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'

import { getPublicWorkById, getPublicSearchNames, type PublicCredit } from '@/lib/publicRelease'
import { collectWorkReferences, referenceDescription } from '@/lib/publicWorkReferences'
import {
  classTone,
  confidenceLabel,
  gradeLabel,
  gradeSummary,
  mediaLabel,
  publicStatusDescriptions,
  chineseEditionTitle,
  publicStatusLabels,
  rangeLabel,
  ratingClassEntries,
  ratingLead,
  ratingModeLabel,
} from '@/lib/radar/publicPresentation'

import DisplayAd from '../../_components/DisplayAd'
import { canonicalContentUrl, recordIdFromContentRoute } from '../../_lib/content-identity'
import { browseOnly, hasPublishedAssessment } from '../../_lib/discovery'
import { canShowVerdictBanner } from '../../_lib/verdict-banner'
import { editionGuides } from '../../reading-notes/editions/guides'
import { relationshipCases } from '../../reading-notes/relationship-cases'

export const dynamic = 'force-dynamic'

function feedbackHref(workId: string, title: string): string {
  const params = new URLSearchParams({ workId, title })
  return `/feedback?${params.toString()}`
}

function likelyEnglish(value: string): boolean {
  const latin = (value.match(/[A-Za-z]/g) || []).length
  return latin > Math.max(20, value.length * 0.35)
}

function normalizedTitle(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, ' ').trim()
}

const languageLabels: Record<string, string> = {
  zh: '中文',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁体中文',
  ja: '日文',
  en: '英文',
  ko: '韩文',
  th: '泰文',
  'ja-ro': '日语罗马字',
  ro: '罗马字',
}

const localizedTitleKindLabels: Record<string, string> = {
  primary: '收录名',
  original: '原名',
  official: '官方名',
  localized: '译名',
  romanized: '罗马字',
  alias: '别名',
}

const publicationPrecisionLabels: Record<string, string> = {
  day: '精确到日',
  month: '精确到月',
  year: '精确到年',
  unknown: '精度待确认',
}

function titleKindPriority(kind?: string): number {
  if (kind === 'original') return 0
  return kind === 'alias' ? 2 : 1
}

function localizedTitleLabel(language?: string, region?: string, kind?: string): string {
  if (kind === 'romanized') return '罗马字'
  if (kind === 'alias' && !language && !region) return '其他别名'
  const languageLabel = language ? languageLabels[language] || language : ''
  const regionalLabel = [languageLabel, region && `（${region}）`].filter(Boolean).join('')
  const kindLabel = kind ? localizedTitleKindLabels[kind] || kind : ''
  return [regionalLabel, kindLabel].filter(Boolean).join(' · ') || '其他名称'
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> },
): Promise<Metadata> {
  const { slug } = await params
  const workId = recordIdFromContentRoute('works', slug)
  const work = workId ? getPublicWorkById(workId) : null
  if (!work) return {}
  const title = chineseEditionTitle(work.title, work.localizedTitles) || work.title
  const edition = [mediaLabel(work.media.group, work.media.type), work.firstPublished?.slice(0, 4)].filter(Boolean).join(' · ')
  const description = work.rating.grade
    ? `《${title}》的评级为 ${work.rating.grade} 级（${gradeLabel(work.rating.grade)}），可查阅具体警示及依据。`
    : `《${title}》的作品资料与评级进度。`
  return {
    title: title + '（' + edition + '）', description,
    ...(hasPublishedAssessment(work)
      ? { alternates: { canonical: canonicalContentUrl('works', work.workId) } }
      : { robots: browseOnly }),
  }
}

export default async function WorkDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const workId = recordIdFromContentRoute('works', slug)
  if (!workId) notFound()
  const work = getPublicWorkById(workId)
  if (!work) notFound()
  if (work.workId !== workId) permanentRedirect(canonicalContentUrl('works', work.workId))

  const search = getPublicSearchNames(work)
  const languageByTitle = new Map(Object.entries(search.labels).map(([lang, title]) => [title, lang]))
  const rating = work.rating
  const translated = chineseEditionTitle(work.title, work.localizedTitles)
  const localizedTitleKeys = new Set([
    normalizedTitle(work.title),
    ...work.localizedTitles.map((title) => normalizedTitle(title.title)),
  ])
  const displayAliases = work.aliases.filter((title) => !localizedTitleKeys.has(normalizedTitle(title)))
  const mainLanguage = languageByTitle.get(work.title)
  const titleRows = [
    ...(mainLanguage && !work.localizedTitles.some(t => t.title === work.title)
      ? [{ title: work.title, kind: 'primary', language: mainLanguage, region: undefined }] : []),
    ...work.localizedTitles,
    ...displayAliases.map(title => ({ title, kind: 'alias', language: undefined, region: undefined })),
  ].sort((left, right) => {
    return titleKindPriority(left.kind) - titleKindPriority(right.kind)
  })
  const names = titleRows.map(title => (
    <div key={`${title.language || 'und'}-${title.region || ''}-${title.kind || ''}-${title.title}`}>
      <dt>{search.romanized === title.title && title.kind !== 'official' && title.kind !== 'original'
        ? '罗马字' : localizedTitleLabel(title.language || languageByTitle.get(title.title), title.region, title.kind)}</dt>
      <dd>{title.title}</dd>
    </div>
  ))
  for (const [title, language, source] of search.names) {
    const series = /^https:\/\/baihepailei\.com\/works\/w-\d+$/.test(source)
    names.push(<div key={'search-' + title}>
      <dt>{series ? '系列检索名' : (languageLabels[language] || '检索') + (language === 'ro' ? '' : '别名')}</dt>
      <dd>{title}{series
        ? <> · <Link href={new URL(source).pathname}>查看系列</Link></>
        : source && /^https:\/\//.test(source) && <> · <a href={source} rel="noreferrer" target="_blank">查看出处</a></>}</dd>
    </div>)
  }
  const visibleNames = names.length > 4 ? 3 : names.length
  const classes = ratingClassEntries(rating)
  const range = rangeLabel(rating)
  const readingNote = relationshipCases.find(note => note.workId === work.workId)
  const guide = editionGuides.find(item => item.editions.some(edition => edition.id === work.workId))
  const contentTags = work.publicTags.filter(tag => tag.group !== '评级来源')
  const references = collectWorkReferences(work)
  function referenceMarks(urls: Array<string | undefined>) {
    const numbers = [...new Set(urls.flatMap(url => {
      const reference = references.find(row => row.url === url?.trim())
      return reference ? [reference.number] : []
    }))].sort((a, b) => a - b)
    return numbers.length ? <sup className="work-reference-marks">
      {numbers.map(number => <a key={number} href={`#ref-${number}`} role="doc-noteref" aria-label={`查看注释 ${number}`}>[{number}]</a>)}
    </sup> : null
  }

  function creditGroup(heading: string, credits: PublicCredit[], defaultKind: 'person' | 'organization') {
    if (!credits.length) return null
    const visible = 6
    const items = credits.map(credit => (
      <li key={`${credit.creatorId}-${credit.role}-${credit.name}`}>
        <div>
          <Link href={canonicalContentUrl((credit.creatorKind || defaultKind) === 'person' ? 'creators' : 'organizations', credit.creatorId!)}>{credit.name}</Link>
          {referenceMarks([credit.sourceUrl, ...(credit.sourceUrls || [])])}
        </div>
        <span>{credit.role}{credit.scope && `（${credit.scope}）`}</span>
      </li>
    ))
    return <section>
      <h3>{heading}</h3>
      <ul>{items.slice(0, visible)}</ul>
      {items.length > visible && <details className="release-credit-more">
        <summary>其余 {items.length - visible} 条署名</summary>
        <ul>{items.slice(visible)}</ul>
      </details>}
    </section>
  }

  return (
    <main className="page collection-page release-detail-page">
      <section className="release-detail-hero release-detail-hero-public">
        <div className="release-detail-visual">
          {work.cover ? (
            <img
              alt={work.cover.alt || `${work.title} 封面`}
              className="release-work-cover"
              height={work.cover.height || 360}
              loading="eager"
              src={work.cover.url}
              width={work.cover.width || 240}
            />
          ) : null}
          <div className="release-detail-grade">
            {rating.grade ? (
              <span className={`rating-chip rating-chip-large grade-${rating.grade}`}>{rating.grade}</span>
            ) : (
              <span className={`status-symbol status-symbol-large status-${rating.state}`}>—</span>
            )}
            <small>{rating.grade ? gradeLabel(rating.grade) : publicStatusLabels[rating.state]}</small>
          </div>
        </div>
        <div className="release-detail-heading">
          <p className="eyebrow">
            {mediaLabel(work.media.group, work.media.type)}
          </p>
          <h1>{translated || work.title}</h1>
          {translated ? <p className="edition-original-title">{work.title}</p> : null}
          <p className="release-detail-lead">{ratingLead(rating)}</p>
          <div className="release-warning-row" aria-label="评级依据与警示">
            {work.publicTags.map((tag) => (
              <span className="release-warning-chip warning-preference" key={tag.key}>{tag.label}</span>
            ))}
            {classes.map(({ code, definition }) => (
              <span className={`release-warning-chip warning-grade-${definition.grade}`} key={code}>
                {definition.label}
              </span>
            ))}
            {rating.uncertaintyKind ? <span className="release-warning-chip warning-data">具体雷点未确认</span> : null}
            {rating.needsMoreResearch && !rating.gradeReviewed ? <span className="release-warning-chip warning-data">资料仍待补充</span> : null}
          </div>
          {rating.reasoningSummary && (
            <details className="work-story-evidence">
              <summary>为什么这样评<span>含剧情</span></summary>
              <p lang={likelyEnglish(rating.reasoningSummary) ? 'en' : 'zh-CN'}>
                {rating.reasoningSummary}{referenceMarks([rating.evidenceUrl])}
              </p>
              {rating.continuity?.map(({ workId, character }) => {
                const related = getPublicWorkById(workId)
                return related && (
                  <p key={workId + '|' + character}>
                    {character}的相关剧情见 <Link href={canonicalContentUrl('works', related.workId)}>{related.title}（{related.rating.grade} 级）</Link>
                  </p>
                )
              })}
            </details>
          )}
          <div className="collection-actions">
            <Link className="back-link" href="/works">返回作品列表</Link>
            <Link className="back-link" href={'/compare?left=' + work.workId} prefetch={false}>与其他作品对比</Link>
            {guide && <Link className="back-link" href={'/reading-notes/editions#' + guide.slug}>阅读版本导读</Link>}
            {rating.grade ? <Link className="back-link" href={`/works?grade=${rating.grade}`}>查看同级作品</Link> : null}
            {readingNote && <Link className="back-link" href={`/reading-notes#case-${work.workId}`}>阅读本作的评级手记</Link>}
            <Link className="back-link" href={feedbackHref(work.workId, work.title)}>补充或纠错</Link>
          </div>
        </div>
      </section>

      {rating.grade === 'E' || rating.grade === 'F' ? (
        <section className={`release-risk-banner risk-grade-${rating.grade}`} role="note">
          <strong>{rating.grade === 'F' ? '高危排雷：建议先读完具体警示' : '重度排雷：可能明显影响观看体验'}</strong>
          <p>{gradeSummary(rating.grade)}</p>
        </section>
      ) : null}

      <nav className="work-section-nav" aria-label="作品页目录">
        <a href="#work-info">作品资料</a>
        <a href="#work-verdict">查看评级依据</a>
        {references.length > 0 && <a href="#work-sources">查看来源</a>}
      </nav>

      {process.env.NEXT_PUBLIC_ADSTERRA_ENABLED === 'true' && canShowVerdictBanner(work) && (
        <DisplayAd workId={work.workId} />
      )}

      <section id="work-info" className="detail-card release-title-alias-card" aria-label="译名与别名">
        <p className="eyebrow">名称资料</p>
        <h2>译名与别名</h2>
        {search.edition && <p>{search.edition}</p>}
        {names.length ? (
          <>
            <dl className="release-detail-list">{names.slice(0, visibleNames)}</dl>
            {names.length > visibleNames && (
              <details className="release-credit-more work-title-more">
                <summary>其余 {names.length - visibleNames} 个名称</summary>
                <dl className="release-detail-list">{names.slice(visibleNames)}</dl>
              </details>
            )}
          </>
        ) : (
          <dl className="release-detail-list"><div><dt>当前收录名</dt><dd>{work.title}</dd></div></dl>
        )}
        {Object.keys(search.site).length > 0 && <>
          <h3>站内暂译</h3>
          <p>由 AI 根据已有名称试译，供检索参考，可能有误。欢迎补充正式译名。</p>
          <dl className="release-detail-list">
            {Object.entries(search.site).map(([lang, title]) => (
              <div key={lang}><dt>{languageLabels[lang]}暂译</dt><dd lang={lang}>{title}</dd></div>
            ))}
          </dl>
        </>}
      </section>

      <div className="release-detail-grid release-public-info-grid">
        <section className="detail-card">
          <p className="eyebrow">作品基本资料</p>
          <h2>作品信息</h2>
          <dl className="release-detail-list">
            <div><dt>作品类型</dt><dd>{mediaLabel(work.media.group, work.media.type)}</dd></div>
            {work.media.format ? <div><dt>作品形态</dt><dd>{work.media.format}</dd></div> : null}
            {work.firstPublished || work.firstPublishedLabel ? (
              <div><dt>首次发行</dt><dd>{work.firstPublishedLabel || work.firstPublished}</dd></div>
            ) : null}
            {work.printEditions?.map(edition => (
              <div key={edition.isbn}>
                <dt>纸书版本</dt>
                <dd>{[edition.publisher, edition.onSale ? `${edition.onSale} 发售` : edition.issued && `${edition.issued} 出版`,
                  `ISBN ${edition.isbn}`].filter(Boolean).join(' · ')}{referenceMarks([edition.url])}</dd>
              </div>
            ))}
            {work.firstPublishedPrecision ? (
              <div><dt>日期精度</dt><dd>{publicationPrecisionLabels[work.firstPublishedPrecision]}</dd></div>
            ) : null}
          </dl>
        </section>

        {(work.creators.length > 0 || work.organizations.length > 0) && <section className="detail-card">
          <p className="eyebrow">作者与创作机构</p>
          <h2>创作信息</h2>
          <div className="release-credit-groups">
            {creditGroup('作者 / 主创', work.creators, 'person')}
            {creditGroup('制作 / 出版方', work.organizations, 'organization')}
          </div>
        </section>}
      </div>

      {work.summary && <section className="detail-card release-summary-card">
        <p className="eyebrow">作品介绍</p>
        <h2>{work.summary.kind === 'identity_summary' ? '作品识别信息' : '简短介绍'}</h2>
        <p className="release-source-summary">{work.summary.text}{referenceMarks([work.summary.sourceUrl])}</p>
      </section>}

      <section id="work-verdict" className="detail-card release-conclusion-card">
        <div className="release-section-heading release-section-heading-top">
          <div>
            <p className="eyebrow">排雷结论</p>
            <h2>{rating.grade ? `${rating.grade} 级 · ${gradeLabel(rating.grade)}` : publicStatusLabels[rating.state]}</h2>
          </div>
          {rating.grade ? <span className={`release-grade-pill grade-outline-${rating.grade}`}>{ratingModeLabel(rating.mode)}</span> : null}
        </div>

        <p className="release-grade-explanation">
          {rating.grade ? gradeSummary(rating.grade) : publicStatusDescriptions[rating.state]}
        </p>

        {contentTags.length ? (
          <section className="release-preference-notices" aria-label="独立设定与内容提示">
            <div>
              <p className="eyebrow">独立设定与内容提示</p>
              <h3>这些提示与核心等级分开阅读</h3>
            </div>
            <div className="release-preference-grid">
              {contentTags.map((tag) => (
                <article key={tag.key}>
                  <span>{tag.group}</span>
                  <strong>{tag.label}</strong>
                  <p>{tag.description}</p>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {classes.length ? (
          <div className="release-class-grid">
            {classes.map(({ code, definition }) => (
              <article className={`release-class-card class-tone-${classTone(code)}`} key={code}>
                <div>
                  <span>{definition.grade} 级细则</span>
                  <code>{code}</code>
                </div>
                <h3>{definition.label}</h3>
                <p>{definition.summary}</p>
                <details>
                  <summary>查看这条规则的判定边界</summary>
                  <div className="release-rule-boundaries">
                    <section>
                      <strong>需要满足</strong>
                      <ul>{definition.inclusionCriteria.map((item) => <li key={item}>{item}</li>)}</ul>
                    </section>
                    <section>
                      <strong>不应误判为</strong>
                      <ul>{definition.exclusionCriteria.map((item) => <li key={item}>{item}</li>)}</ul>
                    </section>
                  </div>
                </details>
              </article>
            ))}
          </div>
        ) : rating.state === 'rated' ? (
          <div className="release-missing-detail">
            <strong>{rating.uncertaintyKind ? '当前没有确认具体雷点' : '当前只保留了等级结论'}</strong>
            <p>
              {rating.uncertaintyKind
                ? '这是一条资料不足型 D：不能据此推断男性结局、NTR 或其他具体情节。'
                : '具体细分类与评级依据仍待补充。'}
            </p>
          </div>
        ) : null}

        <dl className="release-detail-list release-rating-facts">
          <div><dt>评级状态</dt><dd>{publicStatusLabels[rating.state]}{referenceMarks([rating.evidenceUrl, ...(rating.evidenceSources || []).map((source) => source.url)])}</dd></div>
          {rating.reviewMethod === 'attribution' ? <div><dt>复核范围</dt><dd>本次补核评级出处，沿用原调查结论。</dd></div> : null}
          {rating.sourceFindings?.map((finding, index) => (
            <div key={index}><dt>{finding.kind === 'official' ? '官方来源' : '社区来源'}</dt>
              <dd>{finding.grade} · {gradeLabel(finding.grade)}{referenceMarks(finding.urls)}</dd></div>
          ))}
          {rating.grade ? <div><dt>核心等级</dt><dd>{rating.grade} · {gradeLabel(rating.grade)}</dd></div> : null}
          {range ? <div><dt>结论范围</dt><dd>{range}</dd></div> : null}
          {rating.confidence ? <div><dt>资料把握</dt><dd>{confidenceLabel(rating.confidence)}</dd></div> : null}
          {rating.gradeReviewed ? (
            <div><dt>逐作复评</dt><dd>本轮已按所列版本和来源核定当前等级。</dd></div>
          ) : (
            <div><dt>仍需补充</dt><dd>{!rating.grade || rating.needsMoreResearch ? '是' : '否'}</dd></div>
          )}
        </dl>
      </section>

      {references.length > 0 && <section id="work-sources" className="detail-card release-sources-card">
        <div className="release-section-heading release-section-heading-top">
          <div>
            <p className="eyebrow">注释与外部入口</p>
            <h2>资料来源与获取方式</h2>
          </div>
          <span>{references.length} 条</span>
        </div>
        <ol className="work-reference-list" role="doc-endnotes">
          {references.map((reference) => (
            <li id={`ref-${reference.number}`} key={reference.url}>
              <span className="work-reference-number">[{reference.number}]</span>
              <div>
                <a href={reference.url} rel="noreferrer" target="_blank">{reference.title} ↗</a>
                <small>{referenceDescription(reference)}</small>
                {reference.usages.length ? <p>{reference.usages.join('；')}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      </section>}

      <section className="release-snapshot-note release-snapshot-note-public">
        <div>
          <p className="eyebrow">补充与纠错</p>
          <h2>发现遗漏或错误？告诉我们。</h2>
        </div>
        <p>
          欢迎补充作品资料、评级依据或报告错误。从这里提交反馈时会自动关联当前作品。
        </p>
        <Link className="result-link" href={feedbackHref(work.workId, work.title)}>为这部作品补充资料</Link>
      </section>
    </main>
  )
}
