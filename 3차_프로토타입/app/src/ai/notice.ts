import { nameOf } from '../engine/label.ts'
import { read, type Reading } from '../engine/read.ts'
import { toLines, whereOf } from '../engine/segment.ts'
import type { Fact, Finding, Line, Mention, Option, Place, Rewrite, Value } from '../engine/types.ts'
import { sameValue, show } from '../engine/values.ts'
import { yearResolver } from '../engine/compare.ts'
import type { Asker } from './client.ts'
import type { BankItem, Status } from '../engine/bank.ts'
import { askAnswers, askRedraft, askReview, type Answers, type Pair, type Redrafted, type Reviewed } from './tasks.ts'

/** AI가 공고 하나를 읽고 낸 것 */
export interface NoticeRead {
  /** 어긋났다고 고른 두 줄 */
  spots: Spotted[]
  /** 질문마다 답이 적힌 줄 */
  answers: Record<string, { status: Status; line: string }>
  /** 시험을 통과한 모델이면 true. 이 모델이 고른 것은 확인 칸이 아니라 앞에 보인다. */
  lead: boolean
}
/** 어긋난 두 줄. 줄 번호는 공고를 고치면 바뀌므로 자리와 글로 적어 둔다. */
export interface Spotted {
  a: Where; b: Where; what: string
  /** 값만 바꿔서는 맞출 수 없는 두 줄이면, a가 맞을 때와 b가 맞을 때 AI가 고쳐 쓴 글 */
  fix?: { a?: Drafted[]; b?: Drafted[] }
}
interface Drafted extends Where { to: string }
/** after: 같은 글이 여러 줄이면 어느 줄인지 알 수 있게 바로 위 두 줄도 적어 둔다 */
interface Where { place: string; text: string; after?: string }

const SKIP = /^(?:#\d+|완료|진행중|진행 중|예정|기타|제출|평가|최종|발표|합계)$/
const flat = (t: string) => t.replace(/\t/g, ' | ').trim()
const readable = (places: Place[]) => places.flatMap((p) => toLines(p).filter((l) => l.text.trim().length > 1 && !SKIP.test(l.text.trim())).map((line) => ({ line, where: whereOf(p, line) })))

const rowsOf = (places: Place[]) => readable(places).map((x) => ({ where: x.where, text: flat(x.line.text) }))
export const reviewAsk = (places: Place[]) => askReview(rowsOf(places))
export const answersAsk = (places: Place[], items: BankItem[]) => askAnswers(rowsOf(places), items)
/** 줄을 자리와 글로 적는다. 줄 번호는 공고를 고치면 바뀐다. */
function whereIs(places: Place[], l: Line): Where {
  const ls = toLines(places.find((p) => p.id === l.place)!)
  return { place: l.place, text: l.text, ...(ls.filter((x) => x.text === l.text).length > 1 && { after: above(ls, l) }) }
}
type Lines = Map<string, Line[]>
const linesOf = (places: Place[]): Lines => new Map(places.map((p) => [p.id, toLines(p)]))
/** 적어 둔 자리와 글로 지금 공고의 줄을 다시 찾는다. 그사이 고쳐서 없어졌으면 찾지 못한다. */
function findLine(lines: Lines, w: Where): Line | undefined {
  const ls = lines.get(w.place) ?? []
  return ls.find((l) => l.text === w.text && (w.after === undefined || above(ls, l) === w.after))
}
const above = (ls: Line[], l: Line) => { const i = ls.findIndex((x) => x.start === l.start); return ls.slice(Math.max(0, i - 2), i).map((x) => x.text).join('\n') }
/** AI가 고른 번호를 줄로 되돌린다. 없는 번호와 같은 줄끼리 고른 것은 버린다. */
export function spotted(places: Place[], got: Reviewed): Spotted[] {
  const rows = readable(places), at = (l: Line) => whereIs(places, l)
  return got.pairs.flatMap(({ a, b, what }) => {
    const [x, y] = [rows[a - 1]?.line, rows[b - 1]?.line]
    return !x || !y || x === y || flat(x.text) === flat(y.text) ? [] : [{ a: at(x), b: at(y), what: what.replace(/\s+/g, ' ').trim().slice(0, 40) }]
  })
}
/** 질문마다 고른 줄 번호를 글로 되돌린다. "있음"인데 가리킨 줄이 없으면 답이 있다고 치지 않는다. */
export function answered(places: Place[], got: Answers): NoticeRead['answers'] {
  const rows = readable(places)
  return Object.fromEntries(got.answers.map((a) => {
    const line = rows[a.line - 1]?.line.text ?? ''
    return [a.q, { status: a.verdict === '있음' && line ? 'answered' as const : a.verdict === '없음' ? 'absent' as const : 'vague' as const, line }]
  }))
}
/** 공고 하나를 두 번 묻는다: 어긋난 두 줄, 질문의 답이 있는 줄 */
export async function readByAi(places: Place[], items: BankItem[], ai: Asker, lead = false): Promise<NoticeRead> {
  const [a, b] = await Promise.all([ai.ask(reviewAsk(places)), ai.ask(answersAsk(places, items))])
  return { spots: spotted(places, a as Reviewed), answers: answered(places, b as Answers), lead }
}

/** 이 가운데 문장을 고쳐 써야 하는 두 줄. 값을 하나 고르면 되는 것은 코드가 고치므로 묻지 않는다. at은 spots에서 몇 번째인지. */
export function toRedraft(places: Place[], spots: Spotted[]): (Pair & { at: number })[] {
  const rows = readable(places), lines = linesOf(places)
  const num = (w: Where) => { const l = findLine(lines, w); return rows.findIndex((x) => x.line.place === l?.place && x.line.start === l.start) + 1 }
  return merge(read(places), spots).filter((f) => f.source === 'ai' && f.options.every((o) => !o.value)).map((f) => f.spots![0])
    .map((at) => ({ at, a: num(spots[at].a), b: num(spots[at].b), what: spots[at].what })).filter((p) => p.a > 0 && p.b > 0)
}
export const redraftAsk = (places: Place[], pairs: Pair[]) => askRedraft(rowsOf(places), pairs.map(({ a, b, what }) => ({ a, b, what })))
/**
 * AI가 고쳐 쓴 글을 원래 줄에 잇는다. 맞지 않는 줄을 고치지 않은 것, 칸 수가 달라진 것, 지나치게 긴 것은 버린다.
 * 값이 새로 들어가거나 빠졌는지는 고칠 때마다 apply.ts의 oddRewrite가 본다.
 */
export function drafted(places: Place[], spots: Spotted[], pairs: (Pair & { at: number })[], got: Redrafted): Spotted[] {
  const rows = readable(places), out = spots.map((s) => ({ ...s }))
  const write = (n: number, text: string): Drafted | null => {
    const line = rows[n - 1]?.line, to = text.replace(/^\s*\d+\.\s*\[[^\]]*\]\s*/, '').replace(/\s*\n\s*/g, ' ').trim()
    if (!line || !to || to === flat(line.text) || to.length > Math.max(200, line.text.length * 3)) return null
    const cells = to.split(' | '), table = line.text.includes('\t')
    return table && cells.length !== line.text.split('\t').length ? null : { ...whereIs(places, line), to: table ? cells.join('\t') : to }
  }
  for (const { pair, keep, lines } of got.fixes) {
    const p = pairs[pair - 1]
    if (!p) continue
    const [right, wrong] = keep === 'a' ? [p.a, p.b] : [p.b, p.a]
    const made = new Map(lines.filter((x) => x.n !== right).map((x) => [x.n, write(x.n, x.text)]))
    const main = made.get(wrong)
    if (!main) continue
    made.delete(wrong)
    out[p.at].fix = { ...out[p.at].fix, [keep]: [main, ...[...made.values()].filter((x) => x !== null)] }
  }
  return out
}

/** 달력, 더하기, 칸 견주기처럼 계산으로 확인되는 검사. AI가 고르지 않아도 앞에 둔다. */
const CALC = new Set<Finding['check']>(['요일', '순서', '배점', '평가 방식', '제출물', '규칙'])
/**
 * 앞에 보일지, "확인해 볼 것"에 둘지.
 * 시험을 통과한 AI라면 AI가 고른 것을 앞에 두고 규칙만 짚은 값은 확인 칸에 둔다. 통과하지 못한 AI라면 그 반대다.
 */
export const inFront = (f: Finding, ai?: NoticeRead) => !ai || f.source === 'both' || (f.source === 'ai' ? ai.lead : !ai.lead || CALC.has(f.check))

const hash = (t: string) => { let h = 5381; for (const c of t) h = (h * 33 + c.codePointAt(0)!) >>> 0; return h.toString(36) }
/** 두 줄에서 견줄 값을 하나씩 고른다. 같은 종류의 값이 한 개씩 있고 서로 다를 때만 "이 값으로 맞추기"를 권한다. */
function valuesOf(r: Reading, a: Line, b: Line, year: (v: Value) => number): [Mention, Mention] | null {
  const on = (l: Line) => r.mentions.filter((m) => m.span.place === l.place && m.span.start >= l.start && m.span.end <= l.end)
  const [A, B] = [on(a), on(b)]
  const kind = (m: Mention) => (m.value.t === 'num' ? `num:${m.value.unit}` : m.value.t)
  const pairs = [...new Set(A.map(kind))].flatMap((k): [Mention, Mention][] => {
    const x = A.filter((m) => kind(m) === k), y = B.filter((m) => kind(m) === k)
    return x.length === 1 && y.length === 1 && !sameValue(x[0].value, y[0].value, year(x[0].value)) ? [[x[0], y[0]]] : []
  })
  return pairs.length === 1 ? pairs[0] : null
}

/** AI가 고쳐 쓴 글을 지금 공고의 줄에 맞춘다. 하나라도 없어진 줄이 있으면 낡은 초안이므로 쓰지 않는다. */
function draftOf(lines: Lines, fix: Drafted[]): Rewrite[] | undefined {
  const out = fix.map((w) => ({ line: findLine(lines, w), to: w.to }))
  return out.every((x) => x.line) ? out.map(({ line, to }) => ({ span: { place: line!.place, start: line!.start, end: line!.end }, text: to })) : undefined
}

/**
 * 규칙이 찾은 것과 AI가 고른 두 줄을 합친다. 둘 다 짚은 것은 source가 both가 된다.
 * 고쳐서 없어진 줄을 가리키는 것은 내지 않는다.
 */
export function merge(r: Reading, list: Spotted[]): Finding[] {
  const rule = r.findings.map((f) => ({ ...f })), out: Finding[] = []
  if (!list.length) return rule
  const year = yearResolver(r.places, r.facts)
  const lines = linesOf(r.places), kinds = new Map(r.places.map((p) => [p.id, p.kind]))
  // 비율 칸은 이름, 주체, 비율이 서로 다른 줄에 있어 바로 옆 줄까지 같은 칸으로 본다
  const near = (l: Line): [number, number] => {
    if (kinds.get(l.place) !== 'ratio') return [l.start, l.end]
    const ls = lines.get(l.place)!, i = ls.findIndex((x) => x.n === l.n)
    return [ls[Math.max(0, i - 1)].start, ls[Math.min(ls.length - 1, i + 1)].end]
  }
  const covers = (f: Finding, l: Line) => { const [from, to] = near(l); return [...f.spans, ...f.options.flatMap((o) => o.facts.map((x) => x.span))].some((s) => s.place === l.place && s.start <= to && from <= s.end) }
  for (const [i, s] of list.entries()) {
    const a = findLine(lines, s.a), b = findLine(lines, s.b)
    if (!a || !b) continue
    const same = [...rule, ...out].filter((f) => f.kind === 'conflict' && covers(f, a) && covers(f, b))
    for (const f of same) { f.spots = [...(f.spots ?? []), i]; if (f.source === 'rule') f.source = 'both' }
    if (same.length) continue
    const v = valuesOf(r, a, b, year)
    const facts = v?.map((m): Fact => ({ ...m, subject: r.facts.find((f) => f.id === m.id)?.subject ?? { attr: s.what }, by: 'ai' }))
    const named = facts?.map((f) => r.facts.find((x) => x.id === f.id)).filter((f) => f !== undefined).map((f) => nameOf(f.subject)).filter(Boolean)[0]
    out.push({
      id: `s-${hash(`${s.a.place}${s.a.text}${s.a.after ?? ''}|${s.b.place}${s.b.text}${s.b.after ?? ''}`)}`, kind: 'conflict', check: '값', title: named ?? (s.what || '서로 다르게 적힌 두 줄'), weight: 'high',
      why: 'AI가 공고를 읽고 같은 사실이 다르게 적혔다고 본 두 줄입니다. 맞는지 읽어 보고 정해 주세요.',
      options: facts ? facts.map((f): Option => ({ label: show(f.value, year(f.value)), value: f.value, facts: [f] })) : ([[a, s.fix?.a], [b, s.fix?.b]] as const).map(([l, fix]): Option => ({ label: flat(l.text), facts: [], draft: fix && draftOf(lines, fix) })),
      spans: facts ? facts.map((f) => f.span) : [a, b].map((l) => ({ place: l.place, start: l.start, end: l.end })),
      source: 'ai', spots: [i],
    })
  }
  return [...rule, ...out]
}
