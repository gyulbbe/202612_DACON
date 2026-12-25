import { sameBy, yearResolver } from './compare.ts'
import { OPEN } from './label.ts'
import { sentencesOf, toLines } from './segment.ts'
import type { Fact, Finding, Line, Mention, Num, Option, Place, Span, Value, When } from './types.ts'
import { dayOf, KO, koNum, show } from './values.ts'

/**
 * 일정 이름에만 나오는 낱말로 본문과 일정을 잇는다.
 * "크레딧은 9월 15일에 들어갑니다"와 일정 "클라우드 크레딧 지급"처럼, 신청·제출·발표 같은 정해진 이름이 없는 일정을 견준다.
 */

/** 어느 대회에나 나오는 말. 이 말만 같아서는 같은 일이라고 할 수 없다. */
const COMMON = new Set(('대회 행사 공모전 공모 해커톤 경진대회 참가 참가자 참가팀 참여 신청 신청자 신청서 접수 모집 응모 제출 제출물 발표 평가 심사 결과 최종 본선 예선 결선 서류 단계 팀 팀원 팀장 기간 일정 일시 날짜 마감 안내 시작 종료 진행 운영 선정 선발 공개 공지 작품 온라인 오프라인 현장 비대면 대면 자료 파일 기획서 제안서 설계서 결과물 산출물 보고서 코드 상세 전체 사전 사후 준비 확인 등록 개최 이용 사용 지급 투표 상호 상호평가 개발 시상 시상식 수상 수상팀 수상자 발표회 발표자료 진출 진출팀 진출자 합격 합격자 대상 대상자 심사위원 서비스 링크 데이터 프로토타입 시제품 아이디어 기획 설계 구현 완성 통과 후보 명단 순위 검토 검증 보완 수정 교체 배포 제공 서면 상금 혜택 문의 답변 질문 참석 장소 시간 회차 이번 모든 전문 심층 추가 별도 개별 리더보드 신청자용').split(' '))
const plainWord = (w: string): boolean => COMMON.has(w) || [...COMMON].some((c) => w.length > c.length && w.startsWith(c) && plainWord(w.slice(c.length)))
/** 이 일정을 다른 일정과 가려 주는 낱말 */
const needles = (name: string) => [...new Set(name.split(/[\s·/(),&+:~\-[\]'"‘’“”]+/).filter((w) => /^[가-힣A-Za-z]{2,}$/.test(w) && !plainWord(w)))]

interface Slot { name: string; line: Line; from: Mention; to?: Mention; words: string[] }
/** 이름과 날짜가 짝을 이룬 줄: 상세 일정의 항목, "오리엔테이션: 5/18(화) 18:00" */
function slotsOf(places: Place[], mentions: Mention[]): Slot[] {
  const out: Slot[] = []
  const kind = new Map(places.map((p) => [p.id, p.kind]))
  const rows = new Map<string, Mention[]>()
  for (const m of mentions) if (m.value.t === 'when') { const k = `${m.span.place}:${m.line.n}`; rows.set(k, [...(rows.get(k) ?? []), m]) }
  for (const ms of rows.values()) {
    const l = ms[0].line, at = ms[0].span.start - l.start
    const name = kind.get(l.place) === 'schedule' ? (l.item && l.item !== l.text.trim() ? l.item : '') : /^\s*(?:[-•·○●▪*※□■◦]\s*)?(?:[가-하]\.\s*|\d{1,2}[.)]\s*)?([가-힣A-Za-z][가-힣A-Za-z·\s]{1,22}?)\s*[:：\t]\s*$/.exec(l.text.slice(0, at))?.[1] ?? ''
    if (!name || ms.length > 2) continue
    const words = needles(name)
    if (words.length) out.push({ name: name.trim(), line: l, from: ms[0], to: ms[1], words })
  }
  return out
}

const finding = (id: string, title: string, weight: 'high' | 'low', why: string, options: Option[], spans: Span[]): Finding => ({ id, kind: 'conflict', check: '값', title, weight, why, options, spans, source: 'rule' })
const factOf = (m: Mention, attr: string, value: Value = m.value): Fact => ({ ...m, value, subject: { attr }, by: 'rule' })
/** 이름은 같아도 다른 일을 말하는 낱말. 일정 이름에 없는 말이 본문에만 있으면 잇지 않는다. */
const ELSE = /신청|예약|접수|문의|취소|환불|변경|자료|영상|녹화|후기|설문|안내|공지|명단|주소|결과|제출|투표|발표|모집|동의|서약/g

export function findByName(places: Place[], mentions: Mention[], facts: Fact[]): Finding[] {
  const year = yearResolver(places, facts), same = sameBy(year)
  const slots = slotsOf(places, mentions)
  const day = (v: Value) => dayOf({ ...(v as When), y: year(v) }, year(v)) / 86_400_000
  const known = new Set(facts.map((f) => f.id)), isSlot = new Set(slots.map((s) => `${s.line.place}:${s.line.n}`))
  const kind = new Map(places.map((p) => [p.id, p.kind]))
  const out: Finding[] = []
  for (const m of mentions) {
    const l = m.line
    if (m.value.t !== 'when' || known.has(m.id) || l.cells || isSlot.has(`${l.place}:${l.n}`) || ['schedule', 'top', 'data', 'form', 'ratio'].includes(kind.get(l.place)!)) continue
    const s = sentencesOf(l).find((s) => s.start <= m.span.start && m.span.end <= s.end)
    if (!s) continue
    const pre = s.text.slice(0, m.span.start - s.start), post = s.text.slice(m.span.end - s.start).split(/,\s|(?:며|고|지만|는데),?\s/)[0]
    const clause = pre.split(/,\s|(?:며|고|지만|는데),?\s/).pop()! + ' ' + post, head = l.path[l.path.length - 1] ?? ''
    // 값이 든 토막에서 찾고, 없으면 바로 위 제목에서 찾는다
    const hit = [clause, `${head} ${clause}`].map((c) => ({ c, on: slots.map((x) => ({ x, n: x.words.filter((w) => c.includes(w)).length })).filter((h) => h.n && !(c.match(ELSE) ?? []).some((w) => !h.x.name.includes(w))) })).find((h) => h.on.length)
    if (!hit) continue
    const v = m.value as When, top = Math.max(...hit.on.map((h) => h.n))
    const near = hit.on.filter((h) => h.n === top).map((h) => {
      const a = day(h.x.from.value), b = h.x.to ? day(h.x.to.value) : a, d = day(v)
      return { x: h.x, a, b, d, gap: d < a ? a - d : d > b ? d - b : 0 }
    }).sort((p, q) => p.gap - q.gap || Number(kind.get(q.x.line.place) === 'schedule') - Number(kind.get(p.x.line.place) === 'schedule'))
    if (near[0].gap > 21 || (near[1] && near[1].gap === near[0].gap && (near[1].a !== near[0].a || near[1].b !== near[0].b))) continue
    const { x, a, b } = near[0]
    // 전시를 여는 날의 일정과 전시가 끝나는 날은 견주지 않는다
    if (m.role === 'end' && a === b && /개막|개회|개시|개강|오픈|킥오프|시작/.test(x.name)) continue
    const open = m.role === 'start' || (m.role !== 'end' && OPEN.test(s.text.slice(m.span.end - s.start)))
    const target = m.role === 'end' ? x.to ?? x.from : open || a === b ? x.from : near[0].gap === 0 ? undefined : near[0].d < a ? x.from : x.to
    if (!target || same(target.value, v) || (x.to && m.role !== 'end' && !open && same(x.to.value, v))) continue
    if (mentions.some((o) => o !== m && o.line === l && o.value.t === 'when' && same(o.value, target.value))) continue
    const end = target === x.to && a !== b, attr = `${x.name} ${end ? '종료' : '시작'}`
    const fs = [factOf(target, attr), factOf(m, attr)]
    out.push(finding(`n-${x.line.n}-${l.n}-${m.span.start}`, attr, m.role === 'end' ? 'high' : 'low', `일정 이름에 나온 "${x.words.find((w) => hit.c.includes(w))}"${m.role === 'end' ? ' 기한' : ' 날짜'}이 본문에는 다르게 적혀 있습니다.`,
      fs.map((f) => ({ label: show(f.value, year(f.value)), value: f.value, facts: [f] })), fs.map((f) => f.span)))
  }
  out.push(...findLengths(places, slots, year), ...findHours(places))
  return out
}

const SPELL: Record<string, number> = { 하루: 1, 이틀: 2, 사흘: 3, 나흘: 4, 닷새: 5, 엿새: 6, 일주일: 7, 열흘: 10, 보름: 15 }
const LENGTH = new RegExp(String.raw`(약|최소|최대|적어도|대략)?\s*(?<![\d가-힣.~-])(?:(\d{1,3}|${KO})\s*(일|주일|주|개월|달)|(${Object.keys(SPELL).join('|')}))\s*(?:간|동안|이내|안에|내에|내로)(?!\s*(?:전에|전까지|앞서))`, 'g')
/** "4주 동안 전담 멘토링"과 일정표의 멘토링 기간, "5일 이내에 원본 파일을 올려야"와 원본 파일 제출 기간의 길이를 견준다. */
function findLengths(places: Place[], slots: Slot[], year: (v: Value) => number): Finding[] {
  const out: Finding[] = []
  const long = slots.filter((s) => s.to)
  for (const p of places) {
    if (['schedule', 'top', 'data', 'form', 'ratio'].includes(p.kind)) continue
    for (const l of toLines(p)) {
      if (l.cells || /[?？]\s*$/.test(l.text)) continue
      for (const s of sentencesOf(l)) for (const m of s.text.matchAll(LENGTH)) {
        if (m[1] || /보관|유지|무료|입금|환불|답변|회신/.test(s.text)) continue
        const unit = m[4] ? '일' : m[3], n = m[4] ? SPELL[m[4]] : /\d/.test(m[2]) ? Number(m[2]) : koNum(m[2])
        const days = /주/.test(unit) ? n * 7 : /월|달/.test(unit) ? n * 30.4 : n, slack = /주/.test(unit) ? 2 : /월|달/.test(unit) ? 4 : 1
        const on = long.map((x) => ({ x, n: x.words.filter((w) => s.text.includes(w)).length })).filter((h) => h.n && !(h.x.name.match(/신청|접수|예약|모집/) && !/신청|접수|예약|모집/.test(s.text))).sort((a, b) => b.n - a.n)
        const days2 = (x: Slot) => `${show(x.from.value, 0)}~${show(x.to!.value, 0)}`.replace(/\([^)]*\)|\s*\d{1,2}:\d{2}/g, '')
        if (!on.length || (on[1] && on[1].n === on[0].n && days2(on[1].x) !== days2(on[0].x))) continue
        const { x } = on[0], a = x.from.value as When, b = x.to!.value as When
        const len = (dayOf({ ...b, y: year(b) }, year(b)) - dayOf({ ...a, y: year(a) }, year(a))) / 86_400_000
        if (len < 1 || Math.abs(days - len) <= slack || Math.abs(days - len - 1) <= (slack > 1 ? slack : 0)) continue
        const at = s.start + m.index + m[0].search(/[\d가-힣]/), raw = m[0].trim(), v: Num = { t: 'num', n: days, unit: '일' }
        const said: Fact = { id: `len${out.length}`, span: { place: l.place, start: at, end: at + raw.length }, raw, value: v, line: l, subject: { attr: `${x.name} 기간` }, by: 'rule' }
        const end = factOf(x.to!, `${x.name} 기간`)
        out.push(finding(`d-${x.line.n}-${l.n}-${m.index}`, `${x.name} 기간의 길이`, 'low', `본문은 "${raw}"이라고 하는데, 일정에 적힌 기간은 ${len}일입니다.`,
          [{ label: raw, value: v, facts: [said] }, { label: `${show(a, year(a))} ~ ${show(b, year(b))} (${len}일)`, value: b, facts: [end] }], [said.span, x.from.span, end.span]))
      }
    }
  }
  return out
}

const T = String.raw`(?:(오전|오후|낮|밤|저녁)\s*)?(\d{1,2})\s*(?::\s*(\d{2})|시(?:\s*(\d{1,2})\s*분|\s*(반))?)`
const HOURS = new RegExp(String.raw`(평일|주말|토요일|일요일|매일)(?:은|에는|에)?\s*${T}\s*(?:부터|에서|[~∼～–-])\s*${T}(?:\s*까지)?`, 'g')
const minutes = (ap?: string, h?: string, mm?: string, m2?: string, half?: string) => (Number(h) + (ap && ap !== '오전' && Number(h) < 12 ? 12 : 0)) * 60 + (half ? 30 : Number(mm ?? m2 ?? 0))
/** 같은 곳이 문을 여는 시각이 두 자리에서 다른가: "평일 09:00~18:00" ↔ "평일 오전 10시부터 오후 6시까지" */
function findHours(places: Place[]): Finding[] {
  const seen: { key: string; from: number; to: number; words: string[]; ask: boolean; f: Fact }[] = []
  for (const p of places) {
    if (p.kind === 'data' || p.kind === 'ratio') continue
    const ls = toLines(p)
    for (const [i, l] of ls.entries()) for (const s of sentencesOf(l)) for (const m of s.text.matchAll(HOURS)) {
      // "시청 별관 : 평일 09:00 ~ 18:00"처럼 곳의 이름이 앞에 있으면 그 이름만, 없으면 둘레의 줄까지 본다
      const own = /([^:：\n]{2,40})[:：]\s*$/.exec(s.text.slice(0, m.index))?.[1] ?? ''
      const around = own && !/(?:시간|시각)\s*$/.test(own) ? own : [...l.path.slice(-2), l.item ?? '', ...ls.slice(Math.max(0, i - 3), i).map((x) => x.text), s.text].join(' ')
      const start = s.start + m.index
      seen.push({
        key: m[1], from: minutes(...(m.slice(2, 7) as string[])), to: minutes(...(m.slice(7, 12) as string[])), words: needles(around), ask: /문의|전화|상담|고객|사무국/.test(around),
        f: { id: `h${seen.length}`, span: { place: p.id, start, end: start + m[0].length }, raw: m[0], value: { t: 'text', text: m[0] }, line: l, subject: { attr: '여는 시각' }, by: 'rule' },
      })
    }
  }
  for (const [i, a] of seen.entries()) for (const b of seen.slice(i + 1)) {
    const word = a.words.find((w) => b.words.includes(w) && w !== a.key && !/시부터|시까지|오전|오후|운영|이용/.test(w))
    if (a.key !== b.key || a.ask !== b.ask || !word || (a.from === b.from && a.to === b.to) || (a.f.line.place === b.f.line.place && a.f.line.n === b.f.line.n)) continue
    return [finding('h-open', `${a.key} 여는 시각`, 'low', '같은 장소가 문을 여는 시각이 두 곳에 다르게 적혀 있습니다.', [a.f, b.f].map((f) => ({ label: f.raw, value: f.value, facts: [f] })), [a.f.span, b.f.span])]
  }
  return []
}
