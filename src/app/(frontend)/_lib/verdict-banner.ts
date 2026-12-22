import type { PublicWorkRecord } from '@/lib/publicRelease'

// Older imports can carry an age restriction in plain text only. This check
// affects ad placement alone, never the public rating or content tags.
const ageRestriction = /R[\s-]?18(?!\d)|18\s*(?:禁|歳未満禁止|歳以上限定|岁以上限定|\+)|成人(?:向|指定|専用|版|漫画|游戏|遊戲|動畫|动画)|成年(?:向け|コミック)|アダルトゲーム|未满18岁禁止|adults?\s+only|nsfw/iu

export function canShowVerdictBanner(work: PublicWorkRecord) {
  if (!work.rating.grade || work.publicTags.some(tag => tag.key === 'content-adult')) return false
  return ![
    work.title, ...work.aliases, ...work.localizedTitles.map(item => item.title),
    work.media.format, work.summary?.text, work.rating.reasoningSummary,
  ].some(text => text && ageRestriction.test(text.normalize('NFKC')))
}
