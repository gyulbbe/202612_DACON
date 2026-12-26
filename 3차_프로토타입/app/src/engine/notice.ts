import type { Edit } from './apply.ts'
import { josa } from './josa.ts'
import type { Value } from './types.ts'
import { findValues, sameValue } from './values.ts'

/** 반영된 결정 하나. 공지와 답변은 모두 여기서 나온다. */
export interface Change {
  findingId: string
  title: string
  /** 정한 값(어긋남) 또는 넣은 문장(빈틈) */
  value?: string
  sentence?: string
  edits: Edit[]
}

/** 공지에는 한 줄로 적는다 */
const one = (t: string) => cells(t).replace(/\s*\n\s*/g, ' / ').replace(/\s+/g, ' ').trim()

/** 비율 칸처럼 이름과 숫자가 줄마다 나뉜 글은 "심사위원 50% + 상호평가 50%"로 잇는다. 맨 위 합계(100%)는 뺀다. 비율이 없는 글은 그대로 둔다. */
export function cells(t: string): string {
  const pct = /^(?:\d+(?:\.\d+)?%|추후 안내)$/
  const out: { who: string; pct?: string }[] = []
  for (const l of t.split('\n').map((x) => x.trim()).filter(Boolean)) {
    const last = out[out.length - 1]
    if (!pct.test(l)) out.push({ who: l })
    else if (last && !last.pct) last.pct = l
  }
  return out.some((x) => x.pct) ? out.map((x) => (x.pct === '추후 안내' ? `${x.who}(비율 추후 안내)` : [x.who, x.pct].filter(Boolean).join(' '))).join(' + ') : t.trim()
}

/** 공지에 싣는 "어디: 바꾸기 전 → 바꾼 뒤" 줄 */
export const changeLine = (e: Edit) => `   - ${e.where}: "${one(e.before)}" → "${one(e.after)}"`

/** 변경 공지 초안. 날짜와 숫자는 모두 정한 값에서 가져오므로 옮겨 적다 틀릴 일이 없다. */
export function draftNotice(host: string, changes: Change[], effective: string): { title: string; body: string } {
  if (!changes.length) return { title: '', body: '' }
  const fixed = changes.filter((c) => c.value !== undefined), added = changes.filter((c) => c.value === undefined)
  const head = changes[0]
  const title = `[안내] ${head.title}${changes.length > 1 ? ` 외 ${changes.length - 1}건` : ''} ${fixed.length && added.length ? '정정 및 추가 안내' : fixed.length ? '정정 안내' : '추가 안내'}`
  const L: string[] = [`안녕하세요. ${host}입니다.`]
  let n = 0
  if (fixed.length) {
    L.push('', '공고에 서로 다르게 적혀 있던 내용을 아래와 같이 바로잡습니다.')
    for (const c of fixed) {
      L.push('', `${++n}. ${c.title}: ${c.value}`)
      for (const e of c.edits) L.push(changeLine(e))
    }
  }
  if (added.length) {
    L.push('', fixed.length ? '공고에 없던 내용도 함께 적었습니다.' : '공고에 없던 내용을 아래와 같이 적었습니다.')
    for (const c of added) L.push('', `${++n}. ${c.title}`, `   - ${c.sentence}`)
  }
  L.push('', `이 안내는 ${effective}부터 적용합니다. 이용에 불편을 드려 죄송합니다.`, '감사합니다.')
  return { title, body: L.join('\n') }
}

/** 문의 답변 초안. fixed는 다르게 적혀 있어서 고친 곳들이다. */
export function draftReply(host: string, from: { title: string; value?: string; sentence?: string; where?: string; quote?: string; fixed?: string[] }): string {
  const L = [`안녕하세요. ${host}입니다.`, '']
  if (from.quote) L.push('문의하신 내용은 공고에 안내되어 있습니다.', `"${one(from.quote)}"`, from.where ? `(${from.where})` : '')
  else if (from.value !== undefined) {
    const long = /[다요][."”]?$|\s\|\s/.test(from.value) || from.value.length > 40, [first, ...more] = from.fixed ?? []
    L.push(long ? `${from.title}: 아래 내용이 맞습니다.\n"${from.value}"` : `${from.title}: ${josa(from.value, '이/가')} 맞습니다.`)
    L.push(`${first ? `공고의 "${first}"${more.length ? ` 등 ${more.length + 1}곳` : ''}에` : '공고에'} 다르게 적혀 있던 내용을 고쳤습니다. 혼란을 드려 죄송합니다.`)
  }
  else L.push(from.sentence ?? '', from.where ? `공고의 "${from.where}"에도 같은 내용을 적어 두었습니다.` : '공고에도 같은 내용을 적어 두었습니다.')
  L.push('', '감사합니다.')
  return L.filter((l, i) => l !== '' || L[i - 1] !== '').join('\n')
}

/** 초안의 날짜·숫자 가운데 이번에 정한 값이 아닌 것 */
export interface Odd {
  raw: string
  /** old: 바꾸기 전 값, none: 고친 공고에도 없는 값, other: 공고에는 있지만 이번에 정한 값은 아닌 것 */
  why: 'old' | 'none' | 'other'
}
/**
 * 사람이 다듬은 글을 내보내기 전에 날짜와 숫자를 하나씩 본다.
 * decided = 이번에 정한 값, before = 바꾸기 전에 적혀 있던 글, whole = 고친 뒤의 공고 전체.
 * quoted는 초안이 일부러 싣는 "바꾸기 전 → 바꾼 뒤" 줄이다. 그대로 남아 있으면 보지 않는다.
 */
export function oddValues(draft: string, o: { decided: string; before: string; whole: string; quoted?: string[] }, year: number): Odd[] {
  const [decided, before, whole] = [o.decided, o.before, o.whole].map((t) => findValues(t).map((f) => f.value))
  const has = (list: Value[], v: Value) => list.some((x) => sameValue(x, v, year))
  const text = (o.quoted ?? []).reduce((t, q) => t.replace(q, ''), draft)
  const out: Odd[] = []
  for (const f of findValues(text)) {
    if (f.value.t === 'format' || has(decided, f.value)) continue
    const raw = f.raw.trim()
    if (!out.some((x) => x.raw === raw)) out.push({ raw, why: has(whole, f.value) ? 'other' : has(before, f.value) ? 'old' : 'none' })
  }
  return out
}
