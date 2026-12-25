import type { Fact, Finding, Mention, Option, Place, Value, When } from './types.ts'
import { eventNames, modality, nameOf, samePlan, thingsOf } from './label.ts'
import { josa } from './josa.ts'
import { findDates, sameValue, show, weekdayOf, whenKey } from './values.ts'

/** 글에 연도가 없으면, 함께 적힌 요일이 가장 많이 맞는 해로 본다. */
export function guessYear(text: string, now = new Date().getFullYear()): number {
  const y = /20\d{2}/.exec(text)
  if (y) return Number(y[0])
  const ds = findDates(text).map((d) => d.value as When).filter((d) => d.wd)
  const hit = (y: number) => ds.filter((d) => weekdayOf(d, y) === d.wd).length
  return [now, now + 1, now - 1].reduce((a, b) => (hit(b) > hit(a) ? b : a))
}

/** 단계 이름이 없는 날짜의 연도를 정한다. 대회 시작 달보다 이른 달이면 이듬해로 본다. */
export function yearResolver(places: Place[], facts: Fact[]): (v: Value) => number {
  const ws = facts.map((f) => f.value).filter((v): v is When => v.t === 'when')
  const known = ws.filter((w) => w.y)
  const text0 = places.map((p) => p.text).join('\n')
  const dated = findDates(text0).map((d) => d.value as When)
  const first = facts.find((f) => f.subject.stage === '대회' && f.subject.attr === '시작')?.value as When | undefined
  const text = text0
  const y0 = known.filter((w) => !first || w.m === first.m).map((w) => w.y!).sort()[0] ?? known.map((w) => w.y!).sort()[0] ?? guessYear(text)
  // 무엇의 날짜인지 읽지 못한 날짜도 첫 달을 정할 때는 함께 본다
  const m0 = first?.m ?? Math.min(...[...ws, ...(known.length ? [] : dated)].filter((w) => (w.y ?? y0) === y0).map((w) => w.m), 12)
  // 연도를 적은 날짜가 있으면 그 날짜에 가장 가까운 해로 본다. 10월 6일만 2027년이라고 적은 공고의 9월 8일은 2027년이다.
  const sure = [...known, ...dated.filter((w) => w.y)].map((w) => Date.UTC(w.y!, w.m - 1, w.d))
  const memo = new Map<string, number>()
  return (v) => {
    if (v.t !== 'when') return y0
    if (v.y) return v.y
    if (!sure.length) return v.m < m0 ? y0 + 1 : y0
    const k = `${v.m}/${v.d}`
    if (!memo.has(k)) {
      const far = (y: number) => Math.min(...sure.map((s) => Math.abs(s - Date.UTC(y, v.m - 1, v.d))))
      memo.set(k, [y0, y0 + 1, y0 - 1].reduce((a, b) => (far(b) < far(a) ? b : a)))
    }
    return memo.get(k)!
  }
}

export type Same = (a: Value, b: Value) => boolean
export function sameBy(yr: (v: Value) => number): Same {
  return (a, b) => {
    if (a.t === 'when' && b.t === 'when') return sameValue({ ...a, y: yr(a) }, { ...b, y: yr(b) }, yr(a))
    return sameValue(a, b, yr(a))
  }
}

/** 같은 대상에 대한 이야기인가(규칙판). 2: 분명히 같다, 1: 한쪽 이름이 비어 있다, 0: 다르다 */
export function sameSubject(a: Fact, b: Fact): 0 | 1 | 2 {
  const x = a.subject, y = b.subject
  if (x.attr !== y.attr) return 0
  // 개인과 단체, 1차 모집과 2차 모집처럼 갈래가 다르면 값이 달라도 된다
  if (x.who?.some((w) => y.who?.some((v) => w !== v && w.split(':')[0] === v.split(':')[0]))) return 0
  if (x.stage && y.stage && x.stage !== y.stage) return 0
  if (/^행사/.test(x.attr)) {
    const nx = x.name ?? '', ny = y.name ?? ''
    const mx = modality(nx), my = modality(ny)
    if (mx && my && mx !== my) return 0
    const ex = eventNames(nx), ey = eventNames(ny)
    if (!ex.length && !ey.length) return x.stage && x.stage === y.stage ? 2 : 0
    return ex.some((e) => ey.includes(e)) ? 2 : 0
  }
  const tx = thingsOf(x), ty = thingsOf(y)
  if (tx.length && ty.length) {
    if (tx.some((t) => ty.some((u) => samePlan(t, u)))) return 2
    // "2차 결과물"은 그 단계에 내는 것을 통틀어 이르는 말이다
    const all = (t: string[]) => t.length === 1 && t[0] === '산출물'
    return /^[1-4]차$/.test(x.stage ?? '') && x.stage === y.stage && (all(tx) || all(ty)) && ![...tx, ...ty].includes('발표자료') ? 2 : 0
  }
  // 서류를 거친 15팀과 발표를 거친 8팀은 다른 수다. 한쪽만 어느 심사인지 밝혔으면 같다고 단정하지 않는다.
  const phase = (s: Fact['subject']) => s.who?.some((w) => w.startsWith('심사:')) ?? false
  if (x.attr === '선발 규모' && phase(x) !== phase(y)) return x.stage && x.stage === y.stage ? 2 : 1
  if (tx.length !== ty.length) return x.stage && x.stage === y.stage ? 2 : 1
  return x.stage === y.stage ? 2 : 1
}

/** 이름이 얼마나 비슷한가(글자 두 개씩 겹치는 정도) */
export function likeness(a = '', b = ''): number {
  const grams = (t: string) => {
    const s = t.replace(/[^가-힣a-z0-9]/gi, '').toLowerCase()
    return new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)))
  }
  const x = grams(a), y = grams(b)
  if (!x.size || !y.size) return 0
  let n = 0
  for (const g of x) if (y.has(g)) n++
  return (2 * n) / (x.size + y.size)
}

const HIGH = /팀 구성|팀 수|행사 횟수|상호평가 길이|업력|참가 나이|문의 마감|제출 마감|신청 마감|분량|파일|팀 인원|발표 평가|시상식|선발 규모|투표|행사 시작|상금/

interface Cluster {
  facts: Fact[]
}
const keyOfRow = (f: Fact) => (f.line.item ? `${f.span.place}:${f.line.n}` : null)
/** 같은 표의 다른 줄, 일정표의 다른 항목은 서로 다른 일이다 */
const sibling = (a: Fact, b: Fact) => {
  if (a.span.place !== b.span.place) return false
  const ra = keyOfRow(a), rb = keyOfRow(b)
  return Boolean(ra && rb && ra !== rb && a.line.item !== b.line.item)
}

/** 날짜: 상세 일정의 항목을 기준점으로 삼고, 다른 자리의 날짜를 가장 잘 맞는 항목에 붙인다. */
function clusterDates(facts: Fact[], same: Same, places: Place[]): Cluster[] {
  const isSchedule = new Set(places.filter((p) => p.kind === 'schedule').map((p) => p.id))
  // 일정표에 본선만(또는 예선만) 있으면 그 페이지 전체가 그 단계의 공고다. 다른 단계의 날짜는 지난 일정 소개로 본다.
  const seen = new Set(facts.filter((f) => isSchedule.has(f.span.place)).map((f) => f.subject.stage).filter((s) => s === '예선' || s === '본선'))
  const scope = seen.size === 1 ? [...seen][0] : undefined
  const period = facts.filter((f) => f.subject.stage === '대회')
  const rest = facts.filter((f) => f.subject.stage !== '대회')
  const clusters: Cluster[] = []
  for (const attr of new Set(period.map((f) => f.subject.attr))) clusters.push({ facts: period.filter((f) => f.subject.attr === attr) })

  const anchors = rest.filter((f) => isSchedule.has(f.span.place))
  // 여러 제출물이 한 항목에 묶여 있으면 하나의 기준점이다
  const byLine = new Map<string, Cluster>()
  for (const f of anchors) {
    const k = `${f.span.start}|${f.subject.attr}`
    const c = byLine.get(k)
    if (c) c.facts.push(f)
    else { const n = { facts: [f] }; byLine.set(k, n); clusters.push(n) }
  }
  const open = clusters.slice(new Set(period.map((f) => f.subject.attr)).size)
  const others = rest.filter((f) => !isSchedule.has(f.span.place))
  type Pair = { f: Fact; c: Cluster; eq: boolean; sure: number; like: number }
  const left = new Set(others)
  const scoreOf = (f: Fact, c: Cluster): Pair | null => {
    let sure = 0, like = 0, eq = false
    if (scope && f.subject.stage && f.subject.stage !== scope && /예선|본선/.test(f.subject.stage)) return null
    for (const g of c.facts) {
      const s = sameSubject(f, g)
      if (!s) continue
      sure = Math.max(sure, s)
      like = Math.max(like, likeness(f.subject.name, g.subject.name))
      if (same(f.value, g.value)) eq = true
    }
    return sure ? { f, c, eq, sure, like } : null
  }
  const blocked = (f: Fact, c: Cluster) => c.facts.some((g) => sibling(f, g) && !same(f.value, g.value))
  // 값이 같은 짝부터, 그다음 이름이 가장 잘 맞는 짝 순서로 붙인다
  for (;;) {
    let best: Pair | null = null
    for (const f of left)
      for (const c of open) {
        const p = scoreOf(f, c)
        if (!p || blocked(f, c)) continue
        // 상단에 "제출 마감"이라고만 적힌 값은 값이 같은 곳이 있을 때만 붙인다
        const loose = !f.subject.stage && !f.subject.thing && /제출/.test(f.subject.attr)
        if (!p.eq && loose && places.find((x) => x.id === f.span.place)?.kind === 'top') continue
        if (!p.eq && p.sure === 1 && !loose && p.like < 0.25) continue
        if (!best || Number(p.eq) - Number(best.eq) > 0 || (p.eq === best.eq && (p.sure > best.sure || (p.sure === best.sure && p.like > best.like + 1e-9)))) best = p
      }
    if (!best) break
    best.c.facts.push(best.f)
    left.delete(best.f)
  }
  // 어느 일정에도 붙지 않은 날짜끼리 다시 묶는다
  for (const f of left) {
    const c = clusters.find((c) => !open.includes(c) && c.facts[0].subject.stage !== '대회' && c.facts.some((g) => sameSubject(f, g) === 2) && !blocked(f, c))
    if (c) c.facts.push(f)
    else clusters.push({ facts: [f] })
  }
  return clusters
}

function clusterOthers(facts: Fact[]): Cluster[] {
  const out: Cluster[] = []
  for (const f of facts) {
    const c = out.find((c) => c.facts.some((g) => sameSubject(f, g) === 2))
    if (c) c.facts.push(f)
    else out.push({ facts: [f] })
  }
  return out
}

const detail = (v: Value) => (v.t === 'when' ? (v.hh !== undefined ? 2 : 0) + (v.y ? 1 : 0) : 0)

export function optionsOf(facts: Fact[], same: Same, yr: (v: Value) => number): Option[] {
  const opts: Option[] = []
  const seen = new Set<string>()
  for (const f of facts) {
    const k = `${f.span.place}:${f.span.start}`
    if (seen.has(k)) continue
    seen.add(k)
    const o = opts.find((o) => o.facts.every((x) => same(x.value, f.value)))
    if (o) o.facts.push(f)
    else opts.push({ label: '', value: f.value, facts: [f] })
  }
  for (const o of opts) {
    const v = o.facts.map((f) => f.value).sort((a, b) => detail(b) - detail(a))[0]
    o.value = v
    o.label = show(v, yr(v))
  }
  return opts.sort((a, b) => b.facts.length - a.facts.length)
}

/** 같은 이야기인데 값이 다른 곳을 찾는다. */
export function findConflicts(places: Place[], facts: Fact[]): Finding[] {
  const yr = yearResolver(places, facts)
  const same = sameBy(yr)
  const plain = facts.filter((f) => f.value.t !== 'mix' && f.value.t !== 'items')
  const clusters = [
    ...clusterDates(plain.filter((f) => f.value.t === 'when'), same, places),
    ...clusterOthers(plain.filter((f) => f.value.t !== 'when')),
  ]
  const out: Finding[] = []
  const used = new Set<string>()
  for (const { facts: g } of clusters) {
    const opts = optionsOf(g, same, yr)
    if (opts.length < 2) continue
    // 한 줄에 여러 값이 나란히 적힌 경우는 모순이 아니다
    if (new Set(g.map((f) => `${f.span.place}:${f.line.n}`)).size < 2) continue
    const lead = [...g].sort((a, b) => score(b) - score(a))[0]
    const title = nameOf(lead.subject)
    // 같은 두 자리가 다른 이름으로 또 걸렸으면 하나만 남긴다
    const sig = opts.map((o) => o.facts.map((f) => `${f.span.place}:${f.span.start}`).sort().join()).sort().join('|')
    if (used.has(sig)) continue
    used.add(sig)
    const n = opts.reduce((s, o) => s + o.facts.length, 0)
    out.push({
      id: `c-${title.replace(/\s+/g, '_')}${out.some((x) => x.title === title) ? `-${out.length}` : ''}`,
      kind: 'conflict', check: lead.value.t === 'format' ? '파일 형식' : '값', title,
      weight: HIGH.test(lead.subject.attr) ? 'high' : 'low',
      why: `같은 내용이 ${n}곳에 적혀 있고 값이 ${opts.length}가지입니다.`,
      options: opts, spans: opts.flatMap((o) => o.facts.map((f) => f.span)), source: 'rule',
    })
  }
  return out
}
const score = (f: Fact) => (f.subject.stage ? 2 : 0) + (f.subject.thing ? 1 : 0) + (f.line.item ? 0.5 : 0)

/** 적힌 요일이 달력과 다른 날짜. 같은 날짜를 여러 번 잘못 적었으면 한 번에 묻는다. */
export function findWrongWeekdays(places: Place[], facts: Fact[], mentions: Mention[] = []): Finding[] {
  const yr = yearResolver(places, facts)
  const groups = new Map<string, Fact[]>()
  const seen = new Set<string>()
  // 무엇의 날짜인지 읽지 못했어도 요일은 확인할 수 있다
  const named = new Set(facts.map((f) => f.id))
  for (const f of [...facts, ...mentions.filter((m) => !named.has(m.id)).map((m): Fact => ({ ...m, subject: { attr: '날짜' }, by: 'rule' }))]) {
    const v = f.value
    if (v.t !== 'when' || !v.wd) continue
    const at = `${f.span.place}:${f.span.start}`
    if (seen.has(at) || weekdayOf(v, yr(v)) === v.wd) continue
    seen.add(at)
    const k = `${v.m}-${v.d}-${v.wd}`
    groups.set(k, [...(groups.get(k) ?? []), f])
  }
  return [...groups].map(([k, fs]): Finding => {
    const v = fs[0].value as When, y = yr(v), real = weekdayOf(v, y)
    // 적힌 요일이 맞다면 가장 가까운 그 요일의 날짜였을 것이다
    const base = Date.UTC(v.y ?? y, v.m - 1, v.d)
    const near = [-1, 1, -2, 2, -3, 3].map((n) => new Date(base + n * 86_400_000)).find((d) => '일월화수목금토'[d.getUTCDay()] === v.wd)!
    const moved: When = { ...v, y: near.getUTCFullYear(), m: near.getUTCMonth() + 1, d: near.getUTCDate() }
    return {
      id: `w-${k}`, kind: 'conflict', check: '요일', title: `${v.m}월 ${v.d}일의 요일`, weight: 'high',
      why: `${v.wd}요일이라고 적혀 있지만 달력으로는 ${real}요일입니다. 날짜와 요일 가운데 하나가 틀렸습니다.`,
      options: [{ label: show(v, y), value: { ...v, wd: real }, facts: fs }, { label: show(moved, y), value: moved, facts: [] }], spans: fs.map((f) => f.span), source: 'rule',
    }
  })
}

/** 한 줄 안에서 시작이 끝보다 늦은 기간. 값을 하나만 고쳤을 때 자주 생긴다. */
export function findBackwards(places: Place[], facts: Fact[]): Finding[] {
  const yr = yearResolver(places, facts)
  const key = (f: Fact) => whenKey({ ...(f.value as When), y: yr(f.value) }, yr(f.value))
  const out: Finding[] = []
  const starts = facts.filter((f) => f.value.t === 'when' && f.role === 'start')
  const seen = new Set<string>()
  for (const a of starts) {
    const k = `${a.span.place}:${a.span.start}`
    const b = facts.find((f) => f.role === 'end' && f.span.place === a.span.place && f.line.n === a.line.n && f.span.start > a.span.end && f.span.start - a.span.end < 12)
    if (!b || seen.has(k) || key(a) <= key(b)) continue
    seen.add(k)
    const p = places.find((x) => x.id === a.span.place)!
    out.push({
      id: `b-${k}`, kind: 'conflict', check: '순서', title: `${a.line.item ?? p.name} 기간`, weight: 'high', why: '시작이 끝보다 늦습니다. 둘 가운데 하나를 고쳐야 합니다.',
      options: [{ label: `끝 ${show(b.value, yr(b.value))}`, value: b.value, facts: [b] }, { label: `시작 ${show(a.value, yr(a.value))}`, value: a.value, facts: [a] }], spans: [a.span, b.span], source: 'rule',
    })
  }
  return out
}

/** 대회 기간보다 늦게 끝나는 일정, 시상식 뒤에 끝나는 평가처럼 순서가 맞지 않는 곳 */
export function findOrder(places: Place[], facts: Fact[]): Finding[] {
  const yr = yearResolver(places, facts)
  const key = (f: Fact) => whenKey({ ...(f.value as When), y: yr(f.value) }, yr(f.value))
  const sched = new Set(places.filter((p) => p.kind === 'schedule').map((p) => p.id))
  const top = facts.find((f) => f.subject.stage === '대회' && f.subject.attr === '종료' && places.find((p) => p.id === f.span.place)?.kind === 'top')
  const items = facts.filter((f) => sched.has(f.span.place) && f.line.item && f.value.t === 'when' && f.role === 'end')
  const out: Finding[] = []
  const push = (id: string, title: string, why: string, a: Fact, b: Fact, weight: 'high' | 'low') =>
    out.push({
      id, kind: 'conflict', check: '순서', title, weight, why,
      options: [a, b].map((f) => ({ label: show(f.value, yr(f.value)), value: f.value, facts: [f] })), spans: [a.span, b.span], source: 'rule',
    })
  if (top && items.length) {
    const last = [...items].sort((a, b) => key(b) - key(a))[0]
    if (key(last) - key(top) - ((top.value as When).hh === undefined ? 86_400_000 : 0) > 60_000)
      push('o-period', '대회 종료와 마지막 일정', `대회 기간은 ${show(top.value, yr(top.value))}에 끝나는데 "${last.line.item}"${josa(last.line.item!, '은/는').slice(last.line.item!.length)} 그 뒤에 끝납니다.`, top, last, 'low')
  }
  const award = items.find((f) => f.subject.attr === '시상식 끝')
  if (award) {
    const late = items.find((f) => /평가 끝$/.test(f.subject.attr) && key(f) - key(award) > 60_000)
    if (late) push('o-award', '시상식 뒤에 끝나는 평가', `"${late.line.item}"${josa(late.line.item!, '이/가').slice(late.line.item!.length)} "${award.line.item}"보다 늦게 끝납니다.`, award, late, 'high')
  }
  return out
}
