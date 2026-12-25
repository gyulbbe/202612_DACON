import type { Fact, Finding, Mention, Option, Place, When } from './types.ts'
import { findBackwards, findConflicts, findOrder, findWrongWeekdays, yearResolver } from './compare.ts'
import { findByName } from './byname.ts'
import { findEvaluation, findRubric, findWeights } from './evaluation.ts'
import { findForm, findItemLists, findPointSum } from './items.ts'
import { collectMentions, labelAll } from './label.ts'
import { findFileSets, findLabeled, findMetric, findPrize, findSpots, findTalk, findWays } from './named.ts'
import { fillDates, spokenTimes } from './phrase.ts'
import { findStances } from './stance.ts'
import { show } from './values.ts'

export interface Reading {
  places: Place[]
  mentions: Mention[]
  facts: Fact[]
  findings: Finding[]
}

const linesOf = (o: Option) => [...new Set(o.facts.map((f) => `${f.span.place}:${f.line.n}`))].sort().join()
/** 시작과 끝이 같은 두 자리에서 함께 다르면 두 번 묻지 않고 기간으로 한 번 묻는다. */
export function mergeRanges(found: Finding[], places: Place[], facts: Fact[]): Finding[] {
  const yr = yearResolver(places, facts)
  const out = [...found]
  for (const a of found) {
    if (a.check !== '값' || !a.options.every((o) => o.value?.t === 'when' && o.facts.every((f) => f.role === 'start'))) continue
    const b = found.find((x) => x !== a && x.check === '값' && x.options.length === a.options.length && x.options.every((o) => o.facts.every((f) => f.role === 'end')) && a.options.every((o) => x.options.some((p) => linesOf(o) === linesOf(p))))
    if (!b) continue
    const options = a.options.map((o): Option => {
      const e = b.options.find((p) => linesOf(p) === linesOf(o))!
      const value = { t: 'range' as const, from: o.value as When, to: e.value as When }
      return { label: show(value, yr(value.from)), value, facts: [...o.facts, ...e.facts] }
    })
    const title = a.title.replace(/\s*(시작|날짜)$/, '') + (/(시작|날짜)$/.test(a.title) && /대회/.test(a.title) ? ' 기간' : ' 일정')
    out.splice(out.indexOf(a), 1, { ...a, title, weight: a.weight === 'high' || b.weight === 'high' ? 'high' : 'low', options, spans: options.flatMap((o) => o.facts.map((f) => f.span)) })
    out.splice(out.indexOf(b), 1)
  }
  return out
}

const FILES = ['PDF', 'PPT', 'HWP', 'DOC', 'ZIP', 'MP4', 'MOV', 'AVI', 'JPG', 'PNG']
/** 값은 읽었지만 무엇에 대한 값인지 몰라 견주지 못한 자리. 사람이 직접 보도록 화면에 표시한다. */
export function unread({ places, mentions, facts, findings }: Reading): Mention[] {
  const known = new Set(facts.map((f) => `${f.span.place}:${f.span.start}`))
  const spans = findings.flatMap((f) => [...f.spans, ...f.options.flatMap((o) => o.facts.map((x) => x.span))])
  return mentions.filter((m) => {
    const v = m.value, kind = places.find((p) => p.id === m.span.place)!.kind
    // 비율과 배점은 평가 방식 검사가, 상금표는 상금 검사가 따로 본다
    if (kind === 'top' || kind === 'prize' || kind === 'ratio' || kind === 'form' || (v.t === 'num' && (v.unit === '%' || v.unit === '점')) || (v.t === 'format' && !FILES.includes(v.name)) || (v.t === 'money' && /\d\s*(?:등|위)|대상|우수|장려|상금/.test(m.line.text))) return false
    return !known.has(`${m.span.place}:${m.span.start}`) && !spans.some((s) => s.place === m.span.place && s.start < m.span.end && m.span.start < s.end)
  })
}

/** 공고를 읽어 어긋난 곳을 찾는다. AI 없이 언제나 같은 결과를 낸다. */
export function read(places: Place[]): Reading {
  const mentions = collectMentions(places)
  mentions.push(...fillDates(places, mentions))
  const facts = labelAll(places, mentions)
  // "시상식 당일 오전 10시"처럼 시각만 적힌 말은 그 행사의 날짜를 빌려 견준다
  for (const f of spokenTimes(places, facts)) { mentions.push(f); facts.push(f) }
  const conflicts = mergeRanges(findConflicts(places, facts), places, facts)
  // 대회 종료가 이미 어긋난 것으로 잡혔으면 "마지막 일정" 검사는 겹치므로 뺀다
  const order = findOrder(places, facts).filter((f) => f.id !== 'o-period' || !conflicts.some((c) => c.title === '대회 종료' || c.title === '대회 기간'))
  const evaluation = findEvaluation(places)
  const rowsOf = (f: Finding) => f.options.flatMap((o) => o.facts.map((x) => `${x.span.place}:${x.line.n}`))
  // 평가하는 사람으로 이미 물은 두 자리의 비율을 또 묻지 않는다
  const weights = findWeights(places).filter((w) => !evaluation.some((e) => e.spans.filter((s) => w.spans.some((x) => x.place === s.place && x.start < s.end && s.start < x.end)).length > 1))
  // 총상금이 두 가지로 적힌 것을 이미 물었으면 합계로 또 묻지 않는다
  const prize = findPrize(places).filter((f) => f.id !== '$-sum' || !conflicts.some((c) => c.title === '총 상금'))
  const linked = findByName(places, mentions, facts).filter((n) => !conflicts.some((c) => rowsOf(n).every((r) => rowsOf(c).includes(r))))
  const values = [...conflicts, ...evaluation, ...weights, ...linked, ...findItemLists(places), ...findForm(places), ...findPointSum(places), ...prize, ...findSpots(places), ...findWays(places), ...findMetric(places), ...findLabeled(places), ...findFileSets(places, facts), ...findTalk(facts), ...findRubric(places)]
  // 같은 두 줄을 값으로 이미 물었으면 된다/안 된다로 또 묻지 않는다. 평가 방식이 어긋난 공고의 "투표의 순위 반영"도 같은 이야기다.
  const asked = (f: Finding) => values.some((g) => g.kind === 'conflict' && new Set(f.options.map((o) => g.options.findIndex((p) => o.facts.some((x) => p.facts.some((y) => y.span.place === x.span.place && y.line.n === x.line.n))))).size === 2 && f.options.every((o) => g.options.some((p) => o.facts.some((x) => p.facts.some((y) => y.span.place === x.span.place && y.line.n === x.line.n)))))
  const stances = findStances(places).filter((f) => !asked(f) && !(f.id.startsWith('r-투표반영') && evaluation.length))
  const findings = [...values, ...stances, ...findWrongWeekdays(places, facts, mentions), ...findBackwards(places, facts), ...order]
  return { places, mentions, facts, findings }
}
