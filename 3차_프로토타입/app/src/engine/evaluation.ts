import type { Fact, Finding, Line, Mix, Place, Span } from './types.ts'
import { stageIn } from './label.ts'
import { sentencesOf, toLines } from './segment.ts'
import { josa } from './josa.ts'
import { mixText, sameValue } from './values.ts'

/** 누가 평가하는가 */
const WHO: [RegExp, string][] = [
  [/LLM(?:\s*AI)?|AI\s*(?=평가|심사|기반\s*(?:정성|정량)?\s*평가)|인공지능\s*(?=평가)/gi, 'LLM AI'],
  [/(?:참가자|참가팀|팀)(?:끼리|들이|들끼리|가|이)\s*(?:서로\s*)?(?:매긴|매기는|준|주는|한)\s*(?:점수|평가)|서로\s*(?:매긴|매기는|준)\s*점수/g, '상호평가'],
  [/(?:ELO|엘로|Elo)?\s*(?:기반\s*)?(?:참가팀\s*|참가자\s*)?상호\s*평가|ELO|엘로|Peer\s*Review|제출자/gi, '상호평가'],
  [/리더보드(?:\s*\(?(?:Private|Public)\)?)?|(?:모델|예측)\s*성능|(?:Private|Public)\s*(?:점수|스코어|Score)/gi, '리더보드'],
  [/(?:시민|청중|국민|도민|학생|일반인|관객)\s*(?:평가단|심사단|배심원단?)/g, '평가단'],
  [/발표\s*(?:평가|심사)(?=\s*(?:점수\s*)?\d{1,3}\s*%)|발표(?:\s*점수)?(?=\s*\d{1,3}\s*%|를?\s*(?:정확히\s*|똑같이\s*)?(?:절반|반반))/g, '심사위원'],
  [/(?:내부\s*|전문\s*)?(?:비공개\s*)?심사위원단?|(?:내부\s*)?전문가|심사단/gi, '심사위원'],
  [/(?:대중|온라인|참가자|시민|국민|현장|청중|관객|일반인?|도민|학생)\s*(?:평가단\s*)?투표|(?:관객|청중|시민|대중)\s*(?=점수)|투표(?=\s*(?:결과|점수))/gi, '투표'],
]
interface Hit { at: number; end: number; who: string }
function hits(t: string): Hit[] {
  const out: Hit[] = []
  for (const [re, who] of WHO) for (const m of t.matchAll(re)) out.push({ at: m.index + /^\s*/.exec(m[0])![0].length, end: m.index + m[0].length, who })
  out.sort((a, b) => a.at - b.at || b.end - a.end)
  const kept: Hit[] = []
  for (const h of out) if (!kept.some((k) => h.at < k.end && k.at < h.end)) kept.push(h)
  // "상호평가 없이 심사위원의 점수만으로"에서 상호평가는 평가하는 쪽이 아니다
  return kept.filter((h) => !/^\s*(?:평가|투표|점수)?[은는을를이가]?\s*(?:없이|없습|없으|하지\s*않|반영하지|제외)/.test(t.slice(h.end)))
}
/** 참가자나 대중이 고르는 방식은 부르는 말이 여럿이라 서로 다르다고 단정하지 않는다 */
const crowd = (w: string) => w === '투표' || w === '상호평가' || w === '평가단'

/** 문장 하나에서 "LLM AI 50% + 심사위원 50%" 같은 평가 방식을 읽는다. */
export function readMix(t: string): { mix: Mix; start: number; end: number } | null {
  if (!/평가|심사|투표|점수|\+/.test(t)) return null
  const hs = hits(t)
  if (!hs.length) return null
  const parts: { who: string; pct?: number; at: number; end: number }[] = []
  // "최종 점수의 30%가 투표 결과이고, 나머지 70%는 전문가 심사"처럼 비율이 앞에 오는 말
  const lead = hs.map((h) => /(\d{1,3})\s*%\s*(?:가|는|은|를|을)?\s*$/.exec(t.slice(Math.max(0, h.at - 9), h.at)))
  if (hs.length === 2 && hs[0].who !== hs[1].who && lead.every(Boolean) && Number(lead[0]![1]) + Number(lead[1]![1]) === 100)
    return pack(hs.map((h, i) => ({ who: h.who, pct: Number(lead[i]![1]), at: h.at - lead[i]![0].length, end: h.end })), t)
  hs.forEach((h, i) => {
    const stop = hs[i + 1]?.at ?? t.length
    const seg = t.slice(h.end, Math.min(stop, h.end + 34))
    const p = /^[^%\n]{0,28}?(\d{1,3})\s*(?:%|퍼센트|점(?!\s*(?:만점|수))|할(?![인당때수일]))/.exec(seg)
    // "절반"은 50%, "심사위원 점수로만"은 100%
    const w = p ? null : /^[^,.\n]{0,10}?(절반|로만|만으로)/.exec(seg)
    const tail = /^\s*(?:\([^)]*\)\s*)?(?:평가|심사)?/.exec(seg)![0].length
    parts.push({ who: h.who, pct: p ? Number(p[1]) * (/할$/.test(p[0]) ? 10 : 1) : w ? (w[1] === '절반' ? 50 : 100) : undefined, at: h.at, end: h.end + (p ? p[0].length : w ? w[0].length : tail) })
  })
  // "상호평가(Peer Review) 30%"처럼 같은 사람을 두 이름으로 부른 것은 하나로 합친다
  const uniq: typeof parts = []
  for (const p of parts) {
    const u = uniq.find((q) => q.who === p.who)
    if (!u) uniq.push({ ...p })
    else if (u.pct === undefined && p.pct !== undefined) { u.pct = p.pct; u.end = p.end }
  }
  // "심사위원 점수와 관객 점수는 5:5로 합산"
  const colon = uniq.length === 2 && uniq.every((p) => p.pct === undefined) ? /^[^.\n]{0,12}?(\d{1,2})\s*(?::|대)\s*(\d{1,2})(?=\s*(?:로|의|비율))/.exec(t.slice(uniq[1].end)) : null
  const half = !colon && uniq.length === 2 && uniq[0].pct === undefined && (uniq[1].pct === undefined || uniq[1].pct === 50) ? /^[^.\n]{0,10}?(?:절반씩|반반씩?|똑같이\s*반영)/.exec(t.slice(uniq[1].at + 2)) : null
  if (half) { uniq[0].pct = uniq[1].pct = 50; uniq[1].end = uniq[1].at + 2 + half[0].length }
  if (colon) {
    const [a, b] = [Number(colon[1]), Number(colon[2])]
    uniq[0].pct = Math.round((a / (a + b)) * 100); uniq[1].pct = 100 - uniq[0].pct
    uniq[1].end += colon[0].length
  }
  // 여러 사람이 이어져 적혔는지: +, 및, 와, · 로 이어진 것만 하나의 방식으로 본다
  if (uniq.length > 1) {
    for (let i = 1; i < uniq.length; i++) {
      const gap = t.slice(uniq[i - 1].end, uniq[i].at)
      if (!/^[^.。]{0,24}$/.test(gap) || !/[+·,&]|및|와|과|에\s|하고|더하|이고/.test(t.slice(Math.max(0, uniq[i - 1].end - 3), uniq[i].at + 1))) return null
    }
    const pcts = uniq.map((p) => p.pct)
    if (pcts.every((p) => p !== undefined) && pcts.reduce((a, b) => a! + b!, 0) !== 100) return null
    return pack(uniq, t)
  }
  const one = uniq[0]
  if (one.pct === 100) return pack(uniq, t)
  if (one.pct !== undefined) return null
  if (/방식으로\s*평가|(?:평가|심사)(?:를|로|가)?\s*(?:진행|실시|선정|합니다)/.test(t) || /^\s*\S*\s*(?:심사위원|전문가)\s*평가\s*$/.test(t)) return pack(uniq, t)
  return null
}
function pack(ps: { who: string; pct?: number; at: number; end: number }[], t: string) {
  const start = ps[0].at
  let end = ps[ps.length - 1].end
  const raw = t.slice(start, end)
  if (raw.split('(').length > raw.split(')').length && t[end] === ')') end++
  return { mix: { t: 'mix' as const, parts: ps.map((p) => ({ who: p.who, ...(p.pct === undefined ? {} : { pct: p.pct }) })) }, start, end }
}

export interface RatioItem {
  name: string
  stage?: string
  /** 이름 줄부터 마지막 비율 줄까지 */
  span: Span
  /** 이름 다음 줄부터 */
  body: Span
  parts: { who: string; pct: number; raw: string }[]
  line: Line
}

/** "단계별 평가 비율" 칸을 읽는다: 이름 / 합계들 / (평가하는 사람 / 비율)… */
export function readRatioBlock(place: Place): RatioItem[] {
  const ls = toLines(place).filter((l) => l.text.trim())
  const out: RatioItem[] = []
  const pct = (t: string) => { const m = /^(\d{1,3})\s*%$/.exec(t.trim()); return m ? Number(m[1]) : null }
  let i = 0
  while (i < ls.length) {
    if (pct(ls[i].text) !== null || pct(ls[i + 1]?.text ?? '') === null) { i++; continue }
    const head = ls[i]
    let j = i + 1
    while (j < ls.length && pct(ls[j].text) !== null) j++
    const parts: RatioItem['parts'] = []
    let last = ls[j - 1]
    while (j + 1 < ls.length && pct(ls[j].text) === null && pct(ls[j + 1].text) !== null && whoName(ls[j].text)) {
      // 다음 항목의 이름이면 멈춘다: 이름 뒤에는 합계와 평가자가 한 번 더 온다
      const after = ls[j + 2]?.text ?? ''
      if (parts.length && pct(after) === null && whoName(after) && pct(ls[j + 3]?.text ?? '') !== null && ls[j].text.trim().length > 8) break
      parts.push({ who: whoName(ls[j].text)!, pct: pct(ls[j + 1].text)!, raw: ls[j].text.trim() })
      last = ls[j + 1]
      j += 2
    }
    if (parts.length) out.push({ name: head.text.trim(), stage: stageIn(head.text), span: { place: place.id, start: head.start, end: last.end }, body: { place: place.id, start: ls[i + 1].start, end: last.end }, parts, line: head })
    i = Math.max(j, i + 1)
  }
  return out
}
function whoName(t: string): string | null {
  const s = t.trim()
  if (s.length > 14) return null
  const h = hits(s)
  return h.length ? h[0].who : null
}

const has = (m: { who: string }[], who: string) => m.some((p) => p.who === who)

/** 본문이 말하는 평가 방식과 "단계별 평가 비율" 칸을 맞대어 본다. */
export function findEvaluation(places: Place[]): Finding[] {
  const block = places.find((p) => p.kind === 'ratio')
  const texts: Fact[] = []
  for (const p of places) {
    if (p.kind === 'ratio' || p.kind === 'prize' || p.kind === 'data' || p.kind === 'top') continue
    for (const l of toLines(p)) {
      const segs = l.cells && !l.heading ? l.cells.map((c) => ({ t: c.text, at: c.start })) : sentencesOf(l).map((s) => ({ t: s.text, at: s.start }))
      for (const s of segs) {
        const r = readMix(s.t)
        if (!r) continue
        const own = l.item && l.item !== l.text.trim() ? l.item : ''
        const stage = stageIn(own) ?? stageIn(s.t.slice(0, r.start)) ?? [...l.path].reverse().map(stageIn).find(Boolean)
        texts.push({
          id: `x${texts.length}`, span: { place: p.id, start: s.at + r.start, end: s.at + r.end }, raw: s.t.slice(r.start, r.end), value: r.mix, line: l,
          subject: { stage, attr: '평가 방식', name: own || undefined }, by: 'rule',
        })
      }
    }
  }
  const out: Finding[] = []
  // 본문끼리: 비율까지 다 적은 문장들이 서로 다르면 어긋남이다
  const full = texts.filter((f) => (f.value as Mix).parts.every((p) => p.pct !== undefined))
  // 단계 이름 없이 적힌 비율은, 단계가 하나뿐이고 평가하는 사람이 같으면 그 단계의 이야기로 본다
  const whoOf = (f: Fact) => (f.value as Mix).parts.map((p) => p.who).sort().join()
  const staged = [...new Set(full.map((f) => f.subject.stage).filter(Boolean))]
  for (const f of full) if (!f.subject.stage && staged.length === 1 && full.some((g) => g.subject.stage && whoOf(g) === whoOf(f))) f.subject = { ...f.subject, stage: staged[0] }
  for (const st of new Set(full.map((f) => f.subject.stage))) {
    const opts: { value: Mix; facts: Fact[] }[] = []
    for (const f of full.filter((f) => f.subject.stage === st)) {
      const o = opts.find((o) => sameValue(o.value, f.value, 0))
      if (o) o.facts.push(f)
      else opts.push({ value: f.value as Mix, facts: [f] })
    }
    if (opts.length < 2) continue
    out.push({
      id: `m-${st ?? 'all'}`, kind: 'conflict', check: '평가 방식', title: `${st ? st + ' ' : ''}평가 방식`, weight: 'high',
      why: `평가 비율이 ${opts.reduce((s, o) => s + o.facts.length, 0)}곳에 적혀 있고 값이 ${opts.length}가지입니다.`,
      options: opts.map((o) => ({ label: mixText(o.value), value: o.value, facts: o.facts })), spans: opts.flatMap((o) => o.facts.map((f) => f.span)), source: 'rule',
    })
  }
  const items = block ? readRatioBlock(block) : []
  const stages = new Set<string | undefined>([...texts.map((f) => f.subject.stage), ...items.map((i) => i.stage)])
  const named = new Set(texts.map((f) => f.subject.stage).filter(Boolean))
  for (const st of stages) {
    // 단계 이름이 없는 칸은 본문에도 단계가 하나뿐일 때만 견준다
    const mine = texts.filter((f) => f.subject.stage === st || (f.subject.stage === undefined && named.size <= 1 && st !== undefined && items.filter((i) => i.stage).length <= 1))
    const its = items.filter((i) => i.stage === st || (i.stage === undefined && named.size === 0 && items.length === 1))
    if (st === undefined && named.size) continue
    if (!its.length) continue
    // 가장 자세히 적힌 문장을 대표로
    const said = [...mine].sort((a, b) => rank(b.value as Mix) - rank(a.value as Mix))[0]
    const inBlock = [...new Set(its.flatMap((i) => i.parts.map((p) => p.who)))]
    const byName = its.filter((i) => { const h = hits(i.name).map((x) => x.who).filter((w) => w === 'LLM AI' || w === '상호평가'); return h.length && !h.some((w) => has(i.parts, w)) })
    const missing = said ? (said.value as Mix).parts.map((p) => p.who).filter((w) => !inBlock.includes(w) && !(crowd(w) && inBlock.some(crowd))) : []
    // 칸에도 나눈 비율이 적혀 있으면 숫자까지 견준다
    const one = its.length === 1 && its[0].parts.length > 1 && its[0].parts.reduce((s, p) => s + p.pct, 0) === 100 ? its[0] : undefined
    const sm = said ? (said.value as Mix) : undefined
    if (!byName.length && !missing.length && one && said && sm && sm.parts.length === one.parts.length && sm.parts.some((p) => p.pct !== undefined && one.parts.some((q) => q.who === p.who && q.pct !== p.pct))) {
      const v: Mix = { t: 'mix', parts: one.parts.map(({ who, pct }) => ({ who, pct })) }
      const same = mine.filter((f) => sameValue(f.value, sm, 0) && (f.value as Mix).parts.every((p) => p.pct !== undefined))
      const at: Fact = { id: `r${one.span.start}`, span: one.body, raw: '', value: v, line: one.line, subject: { stage: st, attr: '평가 방식', name: one.name }, by: 'rule' }
      out.push({
        id: `e-${st ?? 'all'}`, kind: 'conflict', check: '평가 방식', title: `${st ? st + ' ' : ''}평가 비율`, weight: 'high', why: '본문에 적힌 비율과 단계별 평가 비율 칸의 비율이 다릅니다.',
        options: [{ label: mixText(sm), value: sm, facts: same }, { label: mixText(v), value: v, facts: [at] }], spans: [...same.map((f) => f.span), at.span], source: 'rule',
      })
      continue
    }
    // 본문은 한쪽의 점수만으로 정한다고 하는데 칸에는 다른 평가자가 더 있다
    if (!byName.length && !missing.length && one && said && sm && sm.parts.length === 1 && sm.parts[0].pct === 100 && has(one.parts, sm.parts[0].who) && mine.some((f) => /만으로|로만/.test(f.line.text))) {
      const v: Mix = { t: 'mix', parts: one.parts.map(({ who, pct }) => ({ who, pct })) }
      const same = mine.filter((f) => sameValue(f.value, sm, 0))
      const at: Fact = { id: `r${one.span.start}`, span: one.body, raw: '', value: v, line: one.line, subject: { stage: st, attr: '평가 방식', name: one.name }, by: 'rule' }
      out.push({
        id: `e-${st ?? 'all'}`, kind: 'conflict', check: '평가 방식', title: `${st ? st + ' ' : ''}평가 방식`, weight: 'high', why: `본문은 ${sm.parts[0].who}만 평가한다고 하는데, 단계별 평가 비율 칸에는 ${one.parts.filter((p) => p.who !== sm.parts[0].who).map((p) => p.raw).join('·')}도 있습니다.`,
        options: [{ label: mixText(sm), value: sm, facts: same }, { label: mixText(v), value: v, facts: [at] }], spans: [...same.map((f) => f.span), at.span], source: 'rule',
      })
      continue
    }
    if (!byName.length && !missing.length) continue
    const blockMix: Mix = { t: 'mix', parts: inBlock.map((who) => ({ who, pct: 100 })) }
    const blockFacts: Fact[] = its.map((i) => ({
      id: `r${i.span.start}`, span: i.body, raw: '', value: blockMix, line: i.line, subject: { stage: st, attr: '평가 방식', name: i.name }, by: 'rule' as const,
    }))
    const same = said ? mine.filter((f) => (f.value as Mix).parts.length === (said.value as Mix).parts.length && (f.value as Mix).parts.every((p) => has((said.value as Mix).parts, p.who))) : []
    const named2: Mix | null = said ? (said.value as Mix) : byName.length ? { t: 'mix', parts: [...new Set(its.flatMap((i) => hits(i.name).map((h) => h.who)))].map((who) => ({ who })) } : null
    out.push({
      id: `e-${st ?? 'all'}`, kind: 'conflict', check: '평가 방식', title: `${st ? st + ' ' : ''}평가 방식`, weight: 'high',
      why: said
        ? `본문은 "${mixText(said.value as Mix)}"${josa(mixText(said.value as Mix), '이라고/라고').slice(mixText(said.value as Mix).length)} 하는데, 단계별 평가 비율 칸에는 ${inBlock.join('·')}만 있습니다.`
        : `평가 이름은 "${byName[0].name}"인데, 평가하는 사람은 ${josa(inBlock.join('·'), '으로/로')} 되어 있습니다.`,
      options: [
        ...(named2 ? [{ label: mixText(named2), value: named2, facts: same }] : []),
        { label: `${inBlock.join(' + ')} 100%`, value: blockMix, facts: blockFacts },
      ],
      spans: [...same.map((f) => f.span), ...blockFacts.map((f) => f.span)], source: 'rule',
    })
  }
  return out
}
const rank = (m: Mix) => m.parts.length * 10 + m.parts.filter((p) => p.pct !== undefined).length * 3

/** 배점표에 적힌 항목 점수와 문장에서 말한 점수가 다른가: "완성도 30점" ↔ "완성도에 가장 큰 50점을" */
export function findRubric(places: Place[]): Finding[] {
  const bare = (s: string) => s.replace(/\s/g, '')
  const rows: { name: string; f: Fact; n: number }[] = []
  let k = 0
  const fact = (l: Line, start: number, end: number, n: number): Fact => ({ id: `b${k++}`, span: { place: l.place, start: l.start + start, end: l.start + end }, raw: l.text.slice(start, end), value: { t: 'num', n, unit: '점' }, line: l, subject: { attr: '배점' }, by: 'rule' })
  const text = places.filter((p) => !['prize', 'data', 'top', 'form', 'ratio'].includes(p.kind))
  for (const p of text) for (const l of toLines(p)) {
    const ms = [...l.text.matchAll(/(?:^|[\t,/:：;]|\s[-–]\s)\s*(?:[-•·○●▪*]\s*)?([가-힣][가-힣·\s]{1,16}?)\s*[\t(]?\s*(\d{1,3}점)(?!\s*(?:만점|이상|이하|가운데|중))/g)]
    // "현장 적용성 | 30 | 설명"처럼 열 제목이 배점인 칸, "실현 가능성 | 설명 | 30점"처럼 이름과 떨어진 칸
    if (l.cells && !l.heading && l.cells.length > 1) {
      const num = l.cells.filter((c) => /^\s*\d{1,3}\s*점?\s*$/.test(c.text)), c = num[0]
      if (num.length === 1 && c !== l.cells[0] && (/배점|점수|비중/.test(c.col ?? '') || /점/.test(c.text)) && !/^\s*(?:합\s*계|총점|총\s*계|계)\s*$/.test(l.cells[0].text)) {
        const at = c.start - l.start + c.text.search(/\d/), raw = c.text.trim()
        rows.push({ name: l.cells[0].text.trim(), n: parseInt(raw), f: fact(l, at, at + raw.length, parseInt(raw)) })
      }
      continue
    }
    if (ms.length < 2 && !l.cells) continue
    for (const m of ms) { const at = m.index + m[0].length - m[2].length; rows.push({ name: m[1].trim(), n: parseInt(m[2]), f: fact(l, at, at + m[2].length, parseInt(m[2])) }) }
  }
  const out: Finding[] = []
  for (const r of rows) {
    // 단계마다 배점이 다른 항목은 견주지 않는다
    const twin = rows.filter((x) => x !== r && bare(x.name) === bare(r.name)), st = r.f.line.path.map(stageIn).find(Boolean)
    if (bare(r.name).length < 3 || (twin.length && !st) || out.some((o) => o.id === `b-${bare(r.name)}`)) continue
    for (const p of text) for (const l of toLines(p)) for (const s of sentencesOf(l)) {
      if ((l.place === r.f.line.place && l.n === r.f.line.n) || l.cells || !bare(s.text).includes(bare(r.name)) || rows.some((x) => x !== r && bare(x.name) !== bare(r.name) && bare(s.text).includes(bare(x.name)))) continue
      if (twin.length && stageIn(s.text) !== st) continue
      const m = [...s.text.matchAll(/(\d{1,3})점(?!\s*(?:만점|이상|이하|가운데|중|을?\s*넘))|절반/g)]
      if (m.length !== 1 || !/배점|배정|점수|가장|걸|절반|비중/.test(s.text)) continue
      const n = m[0][1] ? Number(m[0][1]) : 50
      if (n === r.n) continue
      const g = fact(l, s.start - l.start + m[0].index, s.start - l.start + m[0].index + m[0][0].length, n)
      out.push({
        id: `b-${bare(r.name)}`, kind: 'conflict', check: '평가 방식', title: `${r.name} 배점`, weight: 'high', why: '배점표에 적힌 점수와 다른 문장에서 말한 점수가 다릅니다.',
        options: [r.f, g].map((f) => ({ label: `${(f.value as { n: number }).n}점`, value: f.value, facts: [f] })), spans: [r.f.span, g.span], source: 'rule',
      })
    }
  }
  return out
}

/** 비율 칸 한 항목을 정한 방식으로 다시 쓴다. */
export function renderRatio(items: RatioItem[], item: RatioItem, mix: Mix): string {
  const own = hits(item.name).map((h) => h.who).filter((w) => has(mix.parts, w))
  // 항목 이름이 특정 평가자를 가리키고 항목이 여럿이면 그 사람 몫만 적는다
  const parts = items.length > 1 && own.length ? mix.parts.filter((p) => own.includes(p.who)) : mix.parts
  const total = parts.every((p) => p.pct !== undefined) ? parts.reduce((s, p) => s + p.pct!, 0) : 100
  // 칸에 적힌 이름을 그대로 쓴다. "투표"와 "참가자 상호평가"처럼 부르는 말만 다른 것은 바꾸지 않는다.
  const label = (who: string) => (item.parts.find((q) => q.who === who) ?? (crowd(who) ? item.parts.find((q) => crowd(q.who)) : undefined))?.raw ?? who
  return [`${total}%`, ...parts.flatMap((p) => [label(p.who), p.pct === undefined ? '추후 안내' : `${p.pct}%`])].join('\n')
}

/** 항목 이름에 정한 방식에 없는 평가자가 적혀 있으면 이름도 고친다: "LLM 평가" → "심사위원 평가" */
export function renameRatio(item: RatioItem, mix: Mix): string | null {
  const off = hits(item.name).filter((h) => !has(mix.parts, h.who))
  if (!off.length || hits(item.name).some((h) => has(mix.parts, h.who))) return null
  return item.name.slice(0, off[0].at) + mix.parts.map((p) => p.who).join('·') + item.name.slice(item.name.slice(0, off[off.length - 1].end).trimEnd().length)
}

// ── 무엇을 몇 %로 더하는가 ─────────────────────────────

const PLUS = /더하|더해|더한|합산|합쳐|합하|합해|반영|환산|가중|비율|비중|종합/
const PAIR = /([가-힣A-Za-z0-9·\s]{2,26}?)(?:의|를|을|는|은|이|가)?\s*\(?\s*(\d{1,3})\s*(%|점|퍼센트)(?!\s*만점)/g
/** "최종 순위는 발표심사 점수" → "발표", "Private 리더보드" → "리더보드" */
function core(t: string): string | undefined {
  const ws = t.split(/\s+/).map((w) => w.replace(/(?:점수|성적|평점)$/, '').replace(/(?:심사|평가)$/, ''))
  const keep = ws.filter((w) => w && !/^(?:은|는|이|가|을|를|의|과|와|에|및|총|각|각각|최종|종합|상위|전체|나머지|Private|Public|심사위원|전문가|더한|합한)$/i.test(w) && !/^\d/.test(w))
  return keep.pop() ?? ws.filter((w) => /^[1-4]차$/.test(w)).pop()
}
export function readWeights(t: string): { mix: Mix; start: number; end: number } | null {
  const ps = [...t.matchAll(PAIR)].map((m) => ({ who: core(m[1]), pct: Number(m[2]), at: m.index + /^\s*/.exec(m[1])![0].length, end: m.index + m[0].length }))
  if (ps.length < 2 || ps.some((p) => !p.who) || new Set(ps.map((p) => p.who)).size !== ps.length || ps.reduce((s, p) => s + p.pct, 0) !== 100) return null
  return { mix: { t: 'mix', parts: ps.map((p) => ({ who: p.who!, pct: p.pct })) }, start: ps[0].at, end: ps[ps.length - 1].end }
}
/** 같은 두 가지를 더하는 비율이 자리마다 다른가: "서면심사 40%, 발표심사 60%" ↔ "발표심사 70%에 서면심사 30%" */
export function findWeights(places: Place[]): Finding[] {
  const facts: Fact[] = []
  const add = (l: Line, start: number, end: number, raw: string, mix: Mix) => facts.push({ id: `g${facts.length}`, span: { place: l.place, start, end }, raw, value: mix, line: l, subject: { attr: '반영 비율' }, by: 'rule' })
  for (const p of places) {
    if (p.kind === 'data' || p.kind === 'form') continue
    const ls = toLines(p).filter((l) => l.text.trim())
    if (p.kind === 'ratio') {
      const pct = (l?: Line) => { const m = /^\s*(\d{1,3})\s*%\s*$/.exec(l?.text ?? ''); return m ? Number(m[1]) : null }
      for (let i = 0; i + 3 < ls.length; i++) {
        let j = i, sum = 0
        while (pct(ls[j]) === null && pct(ls[j + 1]) !== null && pct(ls[j + 1])! < 100) { sum += pct(ls[j + 1])!; j += 2 }
        if (sum !== 100 || j - i < 4) continue
        const raw = p.text.slice(ls[i].start, ls[j - 1].end), r = readWeights(raw)
        if (r) add(ls[i], ls[i].start, ls[j - 1].end, raw, r.mix)
        i = j - 1
      }
      continue
    }
    for (const l of ls) if (!l.cells) for (const s of sentencesOf(l)) {
      const r = PLUS.test(s.text) ? readWeights(s.text) : null
      if (r) add(l, s.start + r.start, s.start + r.end, s.text.slice(r.start, r.end), r.mix)
    }
  }
  const names = (f: Fact) => (f.value as Mix).parts.map((p) => p.who).sort().join('·')
  const out: Finding[] = []
  for (const k of new Set(facts.map(names))) {
    const opts: { value: Mix; facts: Fact[] }[] = []
    for (const f of facts.filter((f) => names(f) === k)) {
      const o = opts.find((o) => sameValue(o.value, f.value, 0))
      if (o) o.facts.push(f)
      else opts.push({ value: f.value as Mix, facts: [f] })
    }
    if (opts.length < 2) continue
    out.push({
      id: `g-${k}`, kind: 'conflict', check: '평가 방식', title: `${k} 반영 비율`, weight: 'high', why: `같은 점수를 더하는 비율이 ${opts.reduce((s, o) => s + o.facts.length, 0)}곳에 적혀 있고 값이 ${opts.length}가지입니다.`,
      options: opts.map((o) => ({ label: mixText(o.value), value: o.value, facts: o.facts })), spans: opts.flatMap((o) => o.facts.map((f) => f.span)), source: 'rule',
    })
  }
  return out
}
/** 적힌 모양은 그대로 두고 숫자만 바꾼다: "발표심사 점수 70%에 서면심사 점수 30%" */
export function renderWeights(raw: string, mix: Mix): string {
  return raw.replace(PAIR, (all: string, name: string, n: string) => {
    const p = mix.parts.find((x) => x.who === core(name))
    return p?.pct === undefined ? all : all.replace(new RegExp(`${n}(?=\\s*(?:%|점|퍼센트)$)`), String(p.pct))
  })
}
