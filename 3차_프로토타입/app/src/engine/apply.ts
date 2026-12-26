import type { Fact, Finding, Items, Line, Mention, Mix, Place, Span, Value, When } from './types.ts'
import { yearResolver } from './compare.ts'
import { readRatioBlock, readMix, renameRatio, renderRatio, renderWeights } from './evaluation.ts'
import { listSpan, listText } from './items.ts'
import { josa } from './josa.ts'
import { nameOf } from './label.ts'
import { fitTerm, TERM } from './named.ts'
import { sentencesOf, toLines, topOf, whereOf } from './segment.ts'
import { dayOf, findFormats, findValues, renderLike, sameValue, show } from './values.ts'

/** 사람이 내린 결정. 무엇이 맞는지는 언제나 사람이 정한다. */
export type Decision =
  | { type: 'value'; value: Value }
  | { type: 'sentence'; text: string }
  /** 두 줄 가운데 keep이 맞다고 정하고, 다른 줄을 text로 고쳐 쓴다. more는 초안이 함께 고친 다른 줄들의 글이다. */
  | { type: 'swap'; keep: 0 | 1; text: string; more?: string[] }
  | { type: 'later' }
  | { type: 'different' }

export interface Edit {
  id: string
  findingId: string
  place: string
  start: number
  end: number
  /** 줄 안에서 바꾼 글자가 시작하는 위치 */
  at?: number
  before: string
  after: string
  /** 바꾸면 함께 사라지는 값처럼, 사람이 문구를 확인해야 하는 까닭 */
  note?: string
  /** AI가 고쳐 쓴 초안을 사람이 그대로 받아들인 줄 */
  by?: 'ai'
  /** 화면에 보여 줄 줄 전체(고치기 전/후) */
  lineBefore: string
  lineAfter: string
  where: string
}

/** 줄 안에서 바꾼 글자가 시작하는 위치. 적어 두지 않았으면 글에서 찾는다. */
export const spotOf = (e: Edit) => (e.at !== undefined && e.lineBefore.startsWith(e.before, e.at) ? e.at : e.lineBefore.indexOf(e.before))

function lineAt(place: Place, at: number): Line {
  const ls = toLines(place)
  return ls.find((l) => l.start <= at && at <= l.end) ?? ls[ls.length - 1]
}

const PAIRS = ['이/가', '을/를', '은/는', '과/와', '으로/로'] as const
function makeEdit(places: Place[], findingId: string, span: Span, after: string): Edit {
  const p = places.find((x) => x.id === span.place)!
  const line = lineAt(p, span.start)
  // 바꾼 말의 받침이 달라지면 바로 뒤의 조사도 맞춘다: "오후 6시가" → "자정이"
  const tail = /^(으로|로|[이가을를은는과와])(?=[\s,.]|$)/.exec(p.text.slice(span.end))?.[1], pair = tail && PAIRS.find((x) => x.split('/').includes(tail))
  if (tail && pair && after.trim()) {
    const fit = (t: string) => { const w = t.replace(/\s*\([^)]*\)\s*$/, ''); return josa(w, pair).slice(w.length) }
    if (fit(p.text.slice(span.start, span.end)) === tail && fit(after) !== tail) { after += fit(after); span = { ...span, end: span.end + tail.length } }
  }
  // 비율 칸처럼 여러 줄을 한꺼번에 바꾸는 경우에는 바뀌는 줄 전체를 보여 준다
  const from = line.start, to = Math.max(line.end, span.end)
  const whole = p.text.slice(from, to), s = span.start - from, e = span.end - from
  // 비율 칸은 합계 숫자(100%)가 아니라 항목 이름으로 자리를 알려 준다
  const item = p.kind === 'ratio' ? readRatioBlock(p).find((x) => x.span.start <= span.start && span.start < x.span.end) : undefined
  return {
    id: `${findingId}:${span.place}:${span.start}`, findingId, place: span.place, start: span.start, end: span.end,
    before: whole.slice(s, e), after, at: s, lineBefore: whole, lineAfter: whole.slice(0, s) + after + whole.slice(e), where: item ? `${p.name} › ${item.name}` : whereOf(p, line),
  }
}

/** "2~4명"과 "최대 5명"은 적는 모양이 다르다. 원래 적힌 모양에 맞춰 바꿀 수를 고른다. */
function fitNum(cur: Value, next: Value): Value {
  if (cur.t !== 'num' || next.t !== 'num') return next
  if (cur.hi !== undefined && next.hi === undefined) {
    if (next.bound === 'max') return { ...next, n: Math.min(cur.n, next.n), hi: next.n }
    if (next.bound === 'min' && next.n < cur.hi) return { ...next, hi: cur.hi }
  }
  if (cur.hi === undefined && next.hi !== undefined) {
    if (cur.bound === 'max') return { ...next, n: next.hi, hi: undefined }
    if (cur.bound === 'min') return { ...next, hi: undefined }
  }
  return next
}

/** "4/30 14:00 ~ 4/30 14:00"의 뒤쪽 날짜. 결과 발표처럼 끝을 사실로 세지 않는 일정에서도 찾는다. */
function endOf(places: Place[], { span, line }: Fact): Pick<Fact, 'span' | 'raw' | 'value'> | undefined {
  const t = places.find((p) => p.id === span.place)!.text.slice(span.end, line.end), at = /^\s*[~∼～–-]\s*/.exec(t)?.[0].length, v = at === undefined ? undefined : findValues(t.slice(at))[0]
  return at !== undefined && v?.value.t === 'when' && !v.start ? { raw: v.raw, value: v.value, span: { place: span.place, start: span.end + at, end: span.end + at + v.end } } : undefined
}

/** 정한 값과 다른 곳을 모두 찾아, 적힌 모양 그대로 값만 바꾼 수정안을 만든다. */
export function editsForValue(places: Place[], facts: Fact[], finding: Finding, value: Value): Edit[] {
  const yr = yearResolver(places, facts)
  if (value.t === 'mix') return finding.id.startsWith('g-') ? editsForWeights(places, finding, value) : editsForMix(places, finding, value)
  if (finding.id.startsWith('d-')) return editsForLength(places, facts, finding, value)
  if (value.t === 'items') return editsForItems(places, finding, value)
  if (value.t === 'stance') return editsForStance(places, finding, value.yes)
  const out: Edit[] = []
  const seen = new Set<string>()
  for (const o of finding.options)
    for (const f of o.facts) {
      const k = `${f.span.place}:${f.span.start}`
      if (seen.has(k)) continue
      seen.add(k)
      const part = value.t === 'range' ? (f.role === 'end' ? value.to : value.from) : value
      const target = part.t === 'when' ? { ...part, y: yr(part) } : part
      const cur = f.value.t === 'when' ? { ...f.value, y: yr(f.value) } : f.value
      // 공고의 후보 어디에도 없던 시각을 직접 적었으면 줄에도 적는다. 공지에만 시각이 있고 공고에는 없으면 또 어긋난다.
      const timed = cur.t === 'when' && target.t === 'when' && cur.hh === undefined && target.hh !== undefined && (value.t === 'range' || !finding.options.some((x) => x.value?.t === 'when' && x.value.hh !== undefined))
      // 요일 검사는 날짜가 같아도 요일 글자를 고쳐야 한다
      if (finding.check !== '요일' && sameValue(cur, target, yr(f.value)) && !timed) continue
      const said = renderLike(f.raw, fitNum(cur, target), yr(target))
      // "PDF 또는 HWP 중 택1하여 제출"을 하나로 정하면 "PDF로 제출"이 된다
      const files = finding.id.startsWith('t-files-'), next = files ? places.find((x) => x.id === f.span.place)!.text.slice(f.span.end) : ''
      const kept = files && target.t === 'format' ? (new RegExp(`${target.name}X?[)）]?${TERM}(?=.)`, 'is').exec(f.raw)?.[1] ?? '').replace(/^ ?파일/, (x) => (/^ ?파일/.test(next) ? '' : x)) : ''
      const like = said + kept + (files && /(?:하여|해서?|골라서?)$/.test(f.raw) ? josa(said, '으로/로').slice(said.length) : '')
      const after = timed && !findValues(like).some((x) => x.value.t === 'when' && x.value.hh !== undefined) ? `${like} ${[target.hh!, target.mm ?? 0].map((n) => String(n).padStart(2, '0')).join(':')}` : like
      if (after === f.raw) continue
      const [to, eat] = files && target.t === 'text' && cur.t === 'format' ? fitTerm(after, cur.name, next) : [after, 0]
      out.push(makeEdit(places, finding.id, { ...f.span, end: f.span.end + eat }, to))
      // 요일이 맞다고 보고 날짜를 옮기면, 같은 일정 항목에 적힌 그 날짜도 함께 옮긴다
      if (finding.check === '요일' && cur.t === 'when' && target.t === 'when' && f.line.item && dayOf(target, yr(target)) !== dayOf(cur, yr(cur))) for (const g of facts) {
        const at = `${g.span.place}:${g.span.start}`
        if (g.value.t !== 'when' || seen.has(at) || g.span.place !== f.span.place || g.line.item !== f.line.item || dayOf(g.value, yr(g.value)) !== dayOf(cur, yr(cur))) continue
        seen.add(at)
        const to = renderLike(g.raw, { ...g.value, y: target.y, m: target.m, d: target.d }, yr(target))
        if (to !== g.raw) out.push(makeEdit(places, finding.id, g.span, to))
      }
      // "10/28 13:00 ~ 10/28 18:00"처럼 하루에 끝나는 일정은 날을 옮길 때 시작과 끝을 함께 옮긴다
      if (f.value.t !== 'when' || target.t !== 'when' || !f.role || finding.check === '순서') continue
      const from = cur as When, mate = facts.find((g) => g.value.t === 'when' && g.role && g.role !== f.role && g.span.place === f.span.place && g.line.n === f.line.n && Math.abs(g.span.start - f.span.start) < 60) ?? (f.role === 'start' ? endOf(places, f) : undefined)
      if (!mate || !/\d\s*[월./-]\s*\d/.test(mate.raw) || finding.options.some((x) => x.facts.some((y) => y.span.place === mate.span.place && y.span.start === mate.span.start))) continue
      const w = { ...(mate.value as When), y: yr(mate.value) }, once = w.hh === from.hh && (w.mm ?? 0) === (from.mm ?? 0)
      if (dayOf(w, w.y) !== dayOf(from, yr(from)) || (!once && dayOf(target, yr(target)) === dayOf(from, yr(from)))) continue
      // 시작과 끝이 같은 한때면 시각도 함께 옮긴다
      const moved = renderLike(mate.raw, { ...w, y: target.y, m: target.m, d: target.d, ...(once && target.hh !== undefined ? { hh: target.hh, mm: target.mm } : {}) }, yr(target))
      if (moved !== mate.raw) { seen.add(`${mate.span.place}:${mate.span.start}`); out.push(makeEdit(places, finding.id, mate.span, moved)) }
    }
  return joined(places, out)
}

/** "3/26 13:00 ~ 3/26 18:00"처럼 한 기간의 시작과 끝을 함께 고칠 때는 두 곳이 아니라 한 곳으로 보인다. */
function joined(places: Place[], edits: Edit[]): Edit[] {
  const out: Edit[] = []
  for (const e of edits) {
    const text = places.find((p) => p.id === e.place)!.text
    const i = out.findIndex((x) => x.place === e.place && /^\s*[~∼～–-]\s*$/.test(x.end <= e.start ? text.slice(x.end, e.start) : text.slice(e.end, x.start)))
    if (i < 0) { out.push(e); continue }
    const [a, b] = out[i].start < e.start ? [out[i], e] : [e, out[i]]
    out[i] = makeEdit(places, e.findingId, { place: e.place, start: a.start, end: b.end }, a.after + text.slice(a.end, b.start) + b.after)
  }
  return out
}

/** 더하는 비율: 적힌 순서와 말은 그대로 두고 숫자만 바꾼다. */
function editsForWeights(places: Place[], finding: Finding, mix: Mix): Edit[] {
  return finding.options.flatMap((o) => o.facts).filter((f) => !sameValue(f.value, mix, 0)).map((f) => makeEdit(places, finding.id, f.span, renderWeights(f.raw, mix)))
}

/** 기간의 길이: 본문의 길이를 고르면 일정의 끝을, 일정을 고르면 본문의 길이를 고친다. */
function editsForLength(places: Place[], facts: Fact[], finding: Finding, value: Value): Edit[] {
  const [said, end] = finding.options.map((o) => o.facts[0]), start = finding.spans[1], yr = yearResolver(places, facts)
  const from = facts.find((f) => f.span.place === start.place && f.span.start === start.start)?.value ?? findValues(places.find((p) => p.id === start.place)!.text.slice(start.start, start.end))[0]?.value
  if (from?.t !== 'when' || end.value.t !== 'when') return []
  const a = dayOf(from, yr(from))
  if (value.t === 'num') {
    const d = new Date(a + Math.round(value.n) * 86_400_000), to: When = { ...end.value, y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }
    return [makeEdit(places, finding.id, end.span, renderLike(end.raw, to, to.y!))]
  }
  const n = Math.round((dayOf(end.value, yr(end.value)) - a) / 86_400_000), tail = /\s*(?:간|동안|이내|안에|내에|내로)$/.exec(said.raw)?.[0] ?? ''
  const text = /주/.test(said.raw) && n % 7 === 0 ? `${n / 7}주` : `${n}일`
  return [makeEdit(places, finding.id, said.span, text + tail)]
}

/** 평가 방식: 본문 문장은 말로, 비율 칸은 칸 모양 그대로 다시 쓴다. */
function editsForMix(places: Place[], finding: Finding, mix: Mix): Edit[] {
  const block = places.find((p) => p.kind === 'ratio')
  const items = block ? readRatioBlock(block) : []
  const names = (m: Mix) => m.parts.map((p) => p.who).sort().join()
  const out: Edit[] = []
  for (const o of finding.options) {
    if (o.value?.t === 'mix' && names(o.value) === names(mix) && sameValue(o.value, mix, 0)) continue
    for (const f of o.facts) {
      const it = items.find((i) => i.body.start === f.span.start && f.span.place === block?.id)
      if (it) {
        const mine = items.filter((i) => o.facts.some((x) => x.span.start === i.body.start))
        out.push(makeEdit(places, finding.id, f.span, renderRatio(mine, it, mix)))
      } else {
        // "상호평가 없이 심사위원의 점수만으로"는 숫자만 바꿔서는 말이 되지 않는다. 문장을 새로 쓴다.
        const s = sentencesOf(f.line).find((s) => s.start <= f.span.start && f.span.start < s.end)
        if (s && /없이|만으로|로만/.test(s.text)) {
          const how = mix.parts.map((p) => (p.pct === undefined ? p.who : `${p.who} ${p.pct}%`)).join(mix.parts.every((p) => p.pct !== undefined) ? ', ' : '·')
          out.push(makeEdit(places, finding.id, { place: f.span.place, start: s.start, end: s.end }, `${f.subject.stage ? f.subject.stage + ' ' : ''}평가는 ${josa(how, '으로/로')} ${/[함음됨임]\.?$/.test(s.text) ? '진행함' : '진행합니다.'}`))
        } else out.push(makeEdit(places, finding.id, f.span, renderLike(f.raw, mix, 0)))
      }
    }
  }
  // 비율 칸의 항목 이름이 정한 방식과 맞지 않으면 이름도 고친다
  for (const o of finding.options) for (const f of o.facts) {
    const it = items.find((i) => i.body.start === f.span.start && f.span.place === block?.id)
    const name = it && renameRatio(it, mix)
    if (!it || !name) continue
    out.push(makeEdit(places, finding.id, { place: it.span.place, start: it.line.start, end: it.line.end }, name))
    // 상세 일정에 적힌 같은 이름과 그 설명도 함께 고친다
    for (const p of places) if (p !== block) for (const l of toLines(p)) {
      if (l.item !== it.name || out.some((e) => e.place === p.id && e.start < l.end && l.start < e.end)) continue
      const to = renameRatio({ ...it, name: l.text }, mix)
      if (to) out.push(makeEdit(places, finding.id, { place: p.id, start: l.start, end: l.end }, to))
    }
  }
  return out
}

/** 제출물 목록: 고른 문장의 목록 부분을 다른 문장에 그대로 옮긴다. */
function editsForItems(places: Place[], finding: Finding, items: Items): Edit[] {
  const pick = finding.options.find((o) => o.value?.t === 'items' && o.value.names.join() === items.names.join())
  const src = pick?.facts[0]
  const text = (src && listText(src.line.text)) ?? items.names.join(', ')
  // "소스 코드는 받지 않습니다"처럼 뺀 것을 따로 말한 줄이 있으면 목록만 바꿔서는 앞뒤가 맞지 않는다. 줄을 통째로 맞춘다.
  const bare = (l: Line) => /^\s*(?:[-•·○●▪*※□■◦▶]\s*)?/.exec(l.text)![0].length
  const odd = (x: Fact) => x.raw.trim() !== x.line.text.trim()
  return finding.options.filter((o) => o !== pick).flatMap((o) => o.facts).flatMap((f) => {
    if (src && (odd(src) || odd(f))) return [makeEdit(places, finding.id, { place: f.span.place, start: f.line.start + bare(f.line), end: f.line.end }, src.line.text.slice(bare(src.line)))]
    const at = listSpan(f.line.text)
    return at ? [makeEdit(places, finding.id, { place: f.span.place, start: f.line.start + at.start, end: f.line.start + at.end }, text)] : []
  })
}

/** 된다/안 된다: 맞지 않는 문장을 고른 문장으로 바꿔 두 자리가 같은 말을 하게 한다. 문구는 사람이 다듬을 수 있다. */
function editsForStance(places: Place[], finding: Finding, yes: boolean): Edit[] {
  const right = finding.options.find((o) => o.value?.t === 'stance' && o.value.yes === yes)?.facts[0]
  if (!right) return []
  return finding.options.filter((o) => o.value?.t === 'stance' && o.value.yes !== yes).flatMap((o) => o.facts).map((f) => {
    // 바꿀 줄에만 있던 날짜와 장소가 함께 지워지면 사람에게 알린다
    const lost = findValues(f.raw).map((v) => f.raw.slice(v.start, v.end).trim()).filter((v) => !right.raw.includes(v))
    const e = makeEdit(places, finding.id, f.span, right.raw)
    return lost.length ? { ...e, note: `원래 줄에 있던 ${lost.join(', ')}도 함께 지워집니다. 문구를 다듬어 주세요.` } : e
  })
}

const PROSE = new Set(['rules', 'overview', 'evaluation', 'notice', 'etc', 'schedule'])
/** 빠진 내용을 적어 넣을 자리: 관련 문장이 있으면 그 아래, 없으면 규칙의 맨 끝 */
export function anchorFor(places: Place[], finding: Finding): { place: Place; line: Line; near: boolean } {
  for (const s of finding.spans) {
    const p = places.find((x) => x.id === s.place)
    if (!p || !PROSE.has(p.kind)) continue
    const ls = toLines(p)
    let i = ls.findIndex((l) => l.start <= s.start && s.start <= l.end)
    if (i < 0) continue
    // 표 안이면 표가 끝난 뒤에 넣는다
    while (ls[i].cells && ls[i + 1]?.cells) i++
    return { place: p, line: ls[i], near: true }
  }
  const p = places.find((x) => x.kind === 'rules') ?? places.find((x) => x.kind === 'overview' && !toLines(x).findLast((l) => l.text.trim())?.heading) ?? places.find((x) => x.kind === 'overview') ?? places.find((x) => PROSE.has(x.kind)) ?? places[places.length - 1]
  const ls = toLines(p).filter((l) => l.text.trim()), last = ls[ls.length - 1]
  // "8. 문의: …"로 끝나는 공고문에서는 문의처 앞에 넣는다
  const tail = ls.length > 1 && /^\s*(?:\d{1,2}[.)]|[■□◆◇▶●○◎※☎]|[가-하][.)])?\s*(?:문의|연락)\s*(?:처|사항|전화)?\s*[:：]/.test(last.text)
  return { place: p, line: tail ? ls[ls.length - 2] : last, near: false }
}

/** 빠진 내용을 정했을 때: 정한 문장을 공고에 넣는 수정안 */
export function editForSentence(places: Place[], finding: Finding, text: string): Edit {
  const { place, line, near } = anchorFor(places, finding)
  return {
    id: `${finding.id}:add`, findingId: finding.id, place: place.id, start: line.end, end: line.end,
    before: '', after: `\n${text}`, lineBefore: line.text, lineAfter: `${line.text}\n${text}`, where: near ? whereOf(place, line) : `${topOf(place, line)} 맨 아래`,
  }
}

/** 결정 하나가 공고를 어떻게 바꾸는지 */
export function editsFor(places: Place[], facts: Fact[], finding: Finding, d: Decision): Edit[] {
  if (d.type === 'value') return editsForValue(places, facts, finding, d.value)
  if (d.type === 'sentence') return d.text.trim() ? [editForSentence(places, finding, d.text.trim())] : []
  if (d.type === 'swap') return editsForLines(places, finding, d.keep, [d.text, ...(d.more ?? [])])
  return []
}

/** 두 줄 가운데 하나가 맞을 때: 맞지 않는 줄을(초안이 있으면 함께 고칠 줄도) 새 글로 바꾼다. */
function editsForLines(places: Place[], finding: Finding, keep: 0 | 1, texts: string[]): Edit[] {
  const draft = finding.options[keep].draft ?? [], textAt = (s: Span) => places.find((p) => p.id === s.place)!.text.slice(s.start, s.end)
  const right = textAt(finding.spans[keep]), told = new Set<string>()
  return [finding.spans[1 - keep], ...draft.slice(1).map((x) => x.span)].flatMap((s, i) => {
    const now = textAt(s), text = texts[i]?.trim()
    if (!text || text === now.trim()) return []
    const note = oddRewrite(now, right, text), say = note && !told.has(note)
    if (say) told.add(note)
    return [{ ...makeEdit(places, finding.id, s, text), ...(say && { note }), ...(draft[i]?.text === text && { by: 'ai' as const }) }]
  })
}

/** 고쳐 쓴 글에 두 줄 어디에도 없던 값이 들어갔거나, 원래 줄의 값이 맞는 줄의 값으로 바뀐 것도 아닌데 빠졌는지 본다. */
export function oddRewrite(old: string, right: string, next: string): string | undefined {
  const [o, r, n] = [old, right, next].map(findValues), has = (list: typeof o, v: Value) => list.some((x) => sameValue(x.value, v, 0))
  const words = (list: typeof o) => [...new Set(list.map((x) => x.raw.trim()))].join(', ')
  // 맞는 줄이 70%라고 하면 나머지 30%는 지어낸 것이 아니다
  const rest = (v: Value) => v.t === 'num' && v.unit === '%' && r.some((x) => x.value.t === 'num' && x.value.unit === '%' && x.value.n + v.n === 100)
  const extra = n.filter((x) => !has(o, x.value) && !has(r, x.value) && !rest(x.value))
  const lost = o.filter((x) => !has(n, x.value) && !n.some((y) => y.value.t === x.value.t && !has(o, y.value)))
  if (extra.length) return `두 줄 어디에도 없던 ${josa(words(extra), '이/가')} 들어 있습니다. 맞는지 확인해 주세요.`
  return lost.length ? `원래 줄에 있던 ${josa(words(lost), '이/가')} 빠졌습니다. 그래도 되는지 확인해 주세요.` : undefined
}

/** 사람이 다듬은 문구에서 제안한 문장의 날짜나 숫자가 빠졌는지 본다. "3월 15일 18:00"이 "3월 15일"이 된 것도 빠진 것이다. */
export function lostIn(proposal: string, next: string): string | undefined {
  const n = findValues(next).map((x) => x.value), time = (v: Value) => (v.t === 'when' ? `${v.hh}:${v.mm}` : '')
  // 해를 지운 것은 빠진 것으로 보지 않는다
  const year = (v: Value) => (v.t === 'when' ? (v.y ?? 0) : 0)
  const gone = [...new Set(findValues(proposal).filter((x) => !n.some((v) => sameValue(x.value, v, year(x.value)) && time(x.value) === time(v))).map((x) => x.raw.trim()))].join(', ')
  return gone ? `제안한 문장에 있던 ${josa(gone, '이/가')} 빠졌습니다. 그래도 되는지 확인해 주세요.` : undefined
}

/** 바꾸기 전 값이 적힌 다른 곳. about은 무엇에 대한 값인지. */
export interface Rest extends Edit { about: string }
/**
 * 바꾸기 전 값과 같은 값이 적혀 있지만 다른 사실로 보아 고치지 않는 곳.
 * "3월 12일"을 모두 바꾸면 참가 신청 마감까지 바뀐다. 그래서 고치지 않고 알려 주며, 사람이 표시하면 함께 고친다.
 */
export function restOf(places: Place[], mentions: Mention[], facts: Fact[], findings: Finding[], finding: Finding, d: Decision, edits: Edit[]): Rest[] {
  if (d.type !== 'value' || !['when', 'range', 'num', 'money', 'format'].includes(d.value.t)) return []
  const yr = yearResolver(places, facts), at = (s: Span) => `${s.place}:${s.start}`, value = d.value
  // 다른 어긋남에 들어 있는 값은 그 항목에서 따로 정한다
  const taken = new Set(findings.filter((f) => f.kind === 'conflict').flatMap((f) => f.options.flatMap((o) => o.facts.map((x) => at(x.span)))))
  const out: Rest[] = []
  for (const f of finding.options.flatMap((o) => o.facts)) {
    if (!edits.some((e) => e.place === f.span.place && e.start === f.span.start)) continue
    const target = value.t === 'range' ? (f.role === 'end' ? value.to : value.from) : value
    for (const m of mentions) {
      const v = m.value
      if (v.t !== f.value.t || taken.has(at(m.span)) || (v.t === 'num' && f.value.t === 'num' && (v.unit !== f.value.unit || v.n !== f.value.n || v.hi !== f.value.hi || v.unit === '%' || v.unit === '점'))) continue
      if (!sameValue(v, f.value, yr(f.value)) || [...edits, ...out].some((e) => e.place === m.span.place && e.start < m.span.end && m.span.start < e.end)) continue
      const after = renderLike(m.raw, fitNum(v, target.t === 'when' ? { ...target, y: yr(target) } : target), yr(target)), g = facts.find((x) => x.id === m.id)
      if (after !== m.raw) out.push({ ...makeEdit(places, finding.id, m.span, after), about: g ? nameOf(g.subject) : '' })
    }
  }
  return out
}

/** 사람이 고친 문구로 수정안을 바꾼다. 줄 전체를 고쳐 쓸 수 있다. */
export function rewrite(places: Place[], e: Edit, line: string): Edit {
  const p = places.find((x) => x.id === e.place)!
  const from = lineAt(p, e.start).start, to = from + e.lineBefore.length
  return { ...e, at: 0, start: from, end: to, before: e.lineBefore, after: line, lineAfter: line, note: lostIn(e.lineAfter, line) }
}

/** 한 구역에 실제로 넣는 수정을 뒤의 것부터. 같은 글자를 겹쳐 고친 것은 하나만 넣는다. */
export function putIn(edits: Edit[], place: string): Edit[] {
  const mine = edits.map((e, i) => ({ e, i })).filter((x) => x.e.place === place).sort((a, b) => b.e.start - a.e.start || b.e.end - a.e.end), out: Edit[] = []
  for (const { e } of mine) if (!out.length || e.end <= out[out.length - 1].start) out.push(e)
  return out
}
/**
 * 반영한 뒤 그 줄이 실제로 어떻게 되었는지 적는다. 한 줄을 두 항목이 함께 고치면 어느 한쪽의 lineAfter도 고친 공고에 없는 글이 된다.
 * after는 before에 edits를 모두 넣은 공고다.
 */
export function settleLines(before: Place[], after: Place[], edits: Edit[]): Edit[] {
  return edits.map((e) => {
    if (e.start === e.end) return e
    const p = before.find((x) => x.id === e.place)!, l = lineAt(p, e.start), done = putIn(edits, p.id)
    const to = (n: number) => done.filter((x) => x.start < n).reduce((sum, x) => sum + x.after.length - (x.end - x.start), n)
    return { ...e, lineAfter: after.find((x) => x.id === e.place)!.text.slice(to(l.start), to(Math.max(l.end, e.end))) }
  })
}

/** 원문을 직접 고쳐 달라진 곳. 줄 수가 그대로면 줄마다 나눈다. */
export function handEdits(place: Place, next: string): Edit[] {
  const a = place.text.split('\n'), b = next.split('\n'), whole = a.length !== b.length
  let at = 0
  return (whole ? [place.text] : a).flatMap((old, i) => {
    const now = whole ? next : b[i], from = at
    let s = 0, z = 0
    at += old.length + 1
    if (old === now) return []
    while (s < old.length && s < now.length && old[s] === now[s]) s++
    while (z < old.length - s && z < now.length - s && old.at(-1 - z) === now.at(-1 - z)) z++
    return [{ id: '', findingId: '', place: place.id, start: from + s, end: from + old.length - z, before: old.slice(s, old.length - z), after: now.slice(s, now.length - z), lineBefore: old, lineAfter: now, where: '' }]
  })
}

export function applyEdits(places: Place[], edits: Edit[]): Place[] {
  return places.map((p) => ({ ...p, text: putIn(edits, p.id).reduce((t, e) => t.slice(0, e.start) + e.after + t.slice(e.end), p.text) }))
}

/** 직접 적은 글에 담긴 파일 형식들. "한글"이나 "워드"라고만 적어도 읽고, DOCX처럼 적은 확장자는 그대로 둔다. */
export function formatsIn(text: string): string[] {
  const all = findFormats(text.replace(/(한글|워드|엑셀)(?!\s*(?:파일|[(（]))/g, '$1 파일')).map(({ raw, value }) => ({ raw, base: value.t === 'format' ? value.name : '', ext: /HWPX|DOCX|PPTX|XLSX?/i.exec(raw)?.[0].toUpperCase() }))
  return [...new Set(all.filter((x) => x.ext || /[A-Za-z]/.test(x.raw) || !all.some((y) => y.base === x.base && y.ext)).map((x) => x.ext ?? x.base))]
}
/** 직접 입력한 글에서 같은 종류의 값을 읽는다. 읽지 못하면 null. */
export function parseLike(text: string, like: Value): Value | null {
  if (like.t === 'mix') return readMix(/평가|심사|\+/.test(text) ? text : `${text} 평가`)?.mix ?? null
  if (like.t === 'items' || like.t === 'stance') return null
  if (like.t === 'text') return text.trim() ? { t: 'text', text: text.trim() } : null
  if (like.t === 'format') { const names = formatsIn(text); return names.length === 1 ? { t: 'format', name: names[0] } : null }
  if (like.t === 'range') {
    const [a, b] = findValues(text).map((f) => f.value)
    return a?.t === 'when' ? { t: 'range', from: a, to: b?.t === 'when' ? b : a } : null
  }
  const hit = findValues(text).find((f) => f.value.t === like.t)
  if (!hit) return null
  if (hit.value.t === 'num' && like.t === 'num') return hit.value.unit === like.unit || /[명팀]/.test(hit.value.unit + like.unit) ? { ...hit.value, bound: hit.value.bound ?? like.bound } : null
  return hit.value
}

/** 이어지는 결정과 공지에서 쓰는 값의 표기 */
export const valueText = (v: Value, year?: number) => show(v, year)
