import { Converter } from 'opencc-js/t2cn'
import { toHiragana } from 'wanakana'

let converter: ReturnType<typeof Converter> | undefined
const kana = /[ァ-ヶ]/
export function fold(value: string): string {
  let t = value.normalize('NFKC').toLowerCase()
  if (/\p{Script=Han}/u.test(t)) {
    converter ??= Converter({ from: 'tw', to: 'cn' })
    t = converter(t)
  }
  if (kana.test(t)) t = toHiragana(t, { passRomaji: true })
  // A long vowel can be entered on a plain Latin keyboard.
  t = t.replace(/ō/g, 'ou').replace(/ū/g, 'uu').replace(/ā/g, 'aa').replace(/ī/g, 'ii').replace(/ē/g, 'ee')
  if (/[\u00c0-\u017f]/.test(t)) t = t.normalize('NFD').replace(/([a-z])[\u0300-\u036f]+/g, '$1').normalize('NFC')
  return t.replace(/[\p{P}\p{Z}\p{S}\p{C}\s_]/gu, '') || t.trim()
}
