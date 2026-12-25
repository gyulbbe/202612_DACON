import type { Fact, Finding, Items, Line, Place } from './types.ts'
import { stageIn, thingAt, thingsIn } from './label.ts'
import { josa } from './josa.ts'
import { toLines } from './segment.ts'

/** 제출물 목록에만 나오는 문서들 */
const MORE: [RegExp, string][] = [
  [/포스터/, '포스터'], [/포트폴리오/, '포트폴리오'], [/이력서/, '이력서'], [/자기\s*소개서/, '자기소개서'], [/동의서/, '동의서'], [/서약서/, '서약서'], [/신청서|지원서/, '신청서'], [/요약(?:서|본)/, '요약서'], [/README/i, 'README'], [/모델\s*(?:파일|가중치)/, '모델 파일'],
]
const URLISH = /\bURL\b|배포\s*링크|서비스\s*링크|데모/i
/** "MVP 제안서"는 제안서 하나다. 앞에 붙은 말을 같은 길이의 빈칸으로 지운다. */
const plain = (t: string) => t.replace(/(?:MVP|서비스|프로토타입|시제품|데모)\s(?=(?:제안서|기획서|설명서|명세서|소개서|설계서))|(?:MVP|프로토타입|시제품|결과물)[을를]\s*(?:직접\s*)?(?:구현|개발|제작)(?:한|하여|해)\s*(?:뒤|후|다음)?/gi, (m) => ' '.repeat(m.length))
function listIn(t0: string): string[] {
  const t = plain(t0)
  const n = new Set([...thingsIn(t).filter((x) => x !== '산출물'), ...MORE.filter(([re]) => re.test(t)).map(([, k]) => k)])
  // 프로토타입과 데모 URL은 같은 것을 가리킨다
  if (URLISH.test(t)) { n.delete('프로토타입'); n.add('데모 URL') } else if (n.has('프로토타입')) { n.delete('프로토타입'); n.add('데모 URL') }
  return [...n].sort()
}

/** 제출물 이름이 적힌 자리. "결과물로 작성한 보고서와 코드"의 결과물은 목록에 넣지 않는다. */
function namesAt(t: string): At[] {
  const at: At[] = [...thingAt(t), ...MORE.flatMap(([re, name]) => { const m = re.exec(t); return m ? [{ start: m.index, end: m.index + m[0].length, name }] : [] })]
  const u = /(?:[A-Za-z가-힣]+\s)?(?:URL|배포\s*링크|서비스\s*링크)/i.exec(t)
  if (u) at.push({ start: u.index, end: u.index + u[0].length })
  const own = at.filter((x) => x.name !== '산출물')
  return own.length > 1 ? own : at
}
/** 문장에서 제출물을 나열한 부분의 위치 */
export function listSpan(t0: string): { start: number; end: number } | null {
  const t = plain(t0)
  const at = namesAt(t)
  return at.length < 2 ? null : spanOf(t, at)
}
type At = { start: number; end: number; name?: string }
/** 목록을 다른 문장에 옮겨 적을 글. 번호나 긴 괄호가 끼어 있으면 이름만 추려 쉼표로 잇는다. */
export function listText(t0: string): string | null {
  const s = listSpan(t0)
  if (!s) return null
  const own = t0.slice(s.start, s.end)
  if (!/[①-⑳(]|\d[.)]/.test(own) && own.length <= 40) return own
  const at = namesAt(plain(t0)).sort((a, b) => a.start - b.start).filter((x, i, l) => !l.slice(0, i).some((y) => x.start < y.end))
  return at.map((x) => t0.slice(x.start, x.end).trim()).join(', ')
}
function spanOf(t: string, at: At[]): { start: number; end: number } {
  const from = Math.min(...at.map((x) => x.start)), end = Math.max(...at.map((x) => x.end))
  // "① 발표자료 ② 보고서"처럼 번호를 매긴 목록은 첫 번호부터 바꾼다
  const start = /[②-⑳]/.test(t.slice(from, end)) ? from - (/①\s*$/.exec(t.slice(0, from))?.[0].length ?? 0) : from
  // "시연 영상 링크", "연구/기술 보고서"처럼 이름 앞뒤에 붙은 말도 목록에 넣는다
  const head = /(?:[가-힣A-Za-z/]+\s)?$/.exec(t.slice(0, start))![0]
  const lead = /^(?:최종적으로|반드시|모두|다음|아래)\s$/.test(head) ? 0 : head.length
  const tail = /^\s?(?:링크|파일|\(PDF\)|PDF|URL)/.exec(t.slice(end))?.[0].length ?? 0
  return { start: start - lead, end: end + tail }
}

/** 한 문장에 제출물을 모두 나열한 곳끼리 견준다. "… 등"으로 끝나는 목록은 전부가 아니므로 뺀다. */
export function findItemLists(places: Place[]): Finding[] {
  const facts: Fact[] = []
  // 일정표가 제출물을 여러 항목으로 나누어 받으면 한 항목만 보고 빠졌다고 할 수 없다
  const slots = new Map<string, Set<string>>()
  for (const p of places) if (p.kind === 'schedule') for (const l of toLines(p)) {
    if (!l.item || l.text.trim() !== l.item || !/제출/.test(l.item)) continue
    const st = stageIn(l.item) ?? ''
    slots.set(st, new Set([...(slots.get(st) ?? []), ...listIn(l.item)]))
  }
  for (const p of places) {
    if (['prize', 'data', 'top', 'ratio', 'form'].includes(p.kind)) continue
    for (const l of toLines(p)) {
      if (l.cells || l.heading) continue
      // "소스 코드는 받지 않습니다"의 소스 코드는 내는 것이 아니다
      const all0 = l.text.split(/(?<=[가-힣][.!?])\s+(?!\()/)
      const kept = all0.filter((s) => !/(?:받지|내지|제출하지)\s*않|필요\s*(?:는\s*|가\s*)?없/.test(s) || /빠지면|하나라도/.test(s))
      // 뺀 문장이 없으면 제출물이 가장 많이 나오는 문장 하나만 본다. 다른 이야기를 하는 문장의 낱말까지 모으지 않는다.
      const t = kept.length < all0.length ? kept.join(' ') : [...all0].sort((a, b) => listIn(b).length - listIn(a).length)[0]
      if (/\s등(?:\s|을|의|,|\.|모든)|명시|기반으로|책임|평가에서|활용|바탕|그대로/.test(t)) continue
      const names = listIn(t)
      // 둘만 적혀 있어도 그것이 전부라고 밝힌 문장이면 견줄 수 있다
      const all = kept.length < all0.length || /(?:두|세|네|\d)\s*(?:가지|종)|모두|하나라도|빠짐없이/.test(t)
      if (names.length < (all ? 2 : 3) || t.length > 160) continue
      if (!/제출|내야|접수|(?:낼|내는|내실)\s*(?:것|자료)/.test(t + l.path.join(' ') + (l.item ?? ''))) continue
      facts.push({ id: `i${facts.length}`, span: { place: p.id, start: l.start, end: l.end }, raw: kept.length < all0.length ? t : l.text, value: { t: 'items', names }, line: l, subject: { stage: stageIn(t) ?? l.path.map(stageIn).find(Boolean), attr: '제출물 목록' }, by: 'rule' })
    }
  }
  const out: Finding[] = []
  for (let i = 0; i < facts.length; i++)
    for (let j = i + 1; j < facts.length; j++) {
      const a = facts[i], b = facts[j]
      if (a.subject.stage && b.subject.stage && a.subject.stage !== b.subject.stage) continue
      const x = (a.value as Items).names, y = (b.value as Items).names
      const both = x.filter((n) => y.includes(n)).length
      if (both < 2 || (both === x.length && both === y.length)) continue
      const only = [...x.filter((n) => !y.includes(n)), ...y.filter((n) => !x.includes(n))]
      const st = a.subject.stage ?? b.subject.stage
      const kindOf = (f: Fact) => places.find((p) => p.id === f.span.place)!.kind
      const [sch, other] = kindOf(a) === 'schedule' ? [x, y] : kindOf(b) === 'schedule' ? [y, x] : [null, null]
      const apart = new Set([...(slots.get(st ?? '') ?? []), ...(slots.get('') ?? [])])
      if (sch && other.filter((n) => !sch.includes(n)).every((n) => apart.has(n)) && sch.every((n) => other.includes(n))) continue
      out.push({
        id: `l-${i}-${j}`, kind: 'conflict', check: '제출물', title: `${st ? st + ' ' : ''}제출물 목록`, weight: 'high',
        why: `두 곳의 제출물 목록이 다릅니다. 한쪽에만 있는 것: ${only.join(', ')}`,
        options: [a, b].map((f) => ({ label: (f.value as Items).names.join(' · '), value: f.value, facts: [f] })), spans: [a.span, b.span], source: 'rule',
      })
    }
  return out
}

export interface FormField { stage?: string; name: string; required: boolean; line: Line }
export function readForm(place: Place): FormField[] {
  const out: FormField[] = []
  let stage: string | undefined
  for (const l of toLines(place)) {
    const t = l.text.trim()
    if (!t) continue
    const st = stageIn(t)
    if (st && !/[*＊]|필수|선택/.test(t)) { stage = st; continue }
    out.push({ stage: st ?? stage, name: t.replace(/\s*[*＊]\s*$|\s*\((?:필수|선택)\)\s*$/, ''), required: /[*＊]|\(필수\)/.test(t), line: l })
  }
  return out
}

/** 공고가 내라고 한 것과 제출 화면의 칸을 맞대어 본다. */
export function findForm(places: Place[]): Finding[] {
  const form = places.find((p) => p.kind === 'form')
  if (!form) return []
  const fields = readForm(form)
  const out: Finding[] = []
  for (const st of new Set(fields.map((f) => f.stage))) {
    if (!st) continue
    const mine = fields.filter((f) => f.stage === st)
    // 공고: 표의 "필수 제출물" 칸을 기준으로 삼는다
    let said: { names: string[]; line: Line; at: { place: string; start: number; end: number } } | null = null
    for (const p of places) {
      if (p.kind === 'form') continue
      for (const l of toLines(p)) {
        const c = l.cells?.find((c) => /필수\s*제출물|제출물/.test(c.col ?? ''))
        if (c && stageIn(l.item ?? '') === st) said = { names: listIn(c.text), line: l, at: { place: p.id, start: c.start, end: c.end } }
      }
    }
    if (!said) continue
    const covered = new Set(mine.flatMap((f) => (/PDF|파일|첨부/i.test(f.name) && !listIn(f.name).length ? ['*문서'] : listIn(f.name))))
    if (/GitHub|깃허브/i.test(mine.map((f) => f.name).join())) covered.add('코드')
    const docs = said.names.filter((n) => n !== '데모 URL')
    const lacking = said.names.filter((n) => !covered.has(n) && !(covered.has('*문서') && n !== '데모 URL' && docs.indexOf(n) === 0))
    const extra = mine.filter((f) => f.required && !/제목|이름|팀명/.test(f.name) && !listIn(f.name).some((n) => said!.names.includes(n)) && !(/PDF|파일|첨부/i.test(f.name) && docs.length))
    const git = mine.some((f) => /GitHub|깃허브/i.test(f.name)), file = mine.some((f) => /PDF|파일|첨부/i.test(f.name))
    for (const n of lacking) {
      const url = n === '데모 URL'
      const instead = url ? (file ? `${josa(n, '은/는')} 제출하는 PDF 안에 적어 주세요. 따로 입력하는 칸은 없습니다.` : `${josa(n, '은/는')} 게시판의 안내 글에 댓글로 제출합니다.`)
        : git ? `${josa(n, '은/는')} GitHub 저장소의 README에 넣어 제출합니다. 따로 올리는 칸은 없습니다.` : `${josa(n, '은/는')} 다른 제출 파일과 하나로 합쳐 제출합니다. 따로 올리는 칸은 없습니다.`
      out.push({
        id: `f-${st}-${n}`, kind: 'gap', check: '제출물', title: `${st} ${n} 제출 칸`, weight: 'high', question: `${josa(n, '은/는')} 어디에 내나요?`,
        why: `공고는 ${st}에 ${josa(n, '을/를')} 내라고 하는데, 제출 화면에는 받을 칸이 없습니다.`,
        options: [], spans: [said.at, ...mine.slice(0, 1).map((f) => ({ place: form.id, start: f.line.start, end: f.line.end }))],
        choices: [
          { label: '다른 곳에 함께 내기', sentence: instead },
          { label: '제출 화면에 칸 추가', sentence: `제출 화면에 ${n} 칸을 추가했습니다. 이 칸에 ${url ? '적어' : '올려'} 주세요.` },
        ], source: 'rule',
      })
    }
    for (const f of extra)
      out.push({
        id: `f-${st}-${f.name}`, kind: 'gap', check: '제출물', title: `${st} ${f.name} 칸`, weight: 'high', question: `공고에 없는 ${f.name}도 꼭 내야 하나요?`,
        why: `제출 화면은 ${josa(f.name, '을/를')} 필수로 받는데, 공고의 ${st} 제출물에는 없습니다.`,
        options: [], spans: [said.at, { place: form.id, start: f.line.start, end: f.line.end }],
        choices: [
          { label: '꼭 내야 함', sentence: `${st}에는 ${f.name} 주소도 함께 제출합니다. 제출 화면의 필수 칸이므로 비워 두면 제출할 수 없습니다.` },
          { label: '내지 않아도 됨', sentence: `${f.name} 칸은 선택입니다. 비워 두어도 제출할 수 있습니다.` },
        ], source: 'rule',
      })
  }
  return out
}

/** 배점표의 합계가 맞는지 */
export function findPointSum(places: Place[]): Finding[] {
  const out: Finding[] = []
  for (const p of places) {
    let sum = 0, rows: Line[] = [], col = -1
    for (const l of toLines(p)) {
      if (!l.cells) { if (l.text.trim()) { sum = 0; rows = []; col = -1 } continue }
      if (l.heading || col < 0) { const c = l.cells.findIndex((c) => /배점|점수/.test(c.text)); if (c >= 0) { col = c; sum = 0; rows = [] ; continue } }
      if (col < 0) continue
      const cell = l.cells[col]
      const n = /^\s*(\d{1,3})\s*점?\s*$/.exec(cell?.text ?? '')
      if (!n) continue
      if (/^(?:합계|총점|총계|계)$/.test(l.cells[0].text.trim())) {
        if (rows.length > 1 && sum !== Number(n[1])) {
          out.push({
            id: `s-${p.id}-${l.n}`, kind: 'conflict', check: '배점', title: '배점 합계', weight: 'high', why: `항목 배점을 더하면 ${sum}점인데 합계는 ${n[1]}점입니다.`,
            options: [{ label: `${n[1]}점`, facts: [] }, { label: `${sum}점`, facts: [] }], spans: [{ place: p.id, start: cell.start, end: cell.end }], source: 'rule',
          })
        }
        col = -1
      } else { sum += Number(n[1]); rows.push(l) }
    }
  }
  return out
}
