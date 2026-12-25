import { guessYear } from './compare.ts'
import { EXCEPT, eventNames, OPEN, OTHER_APPLY, resultOf, stageIn, thingsIn, WORKS } from './label.ts'
import { sentencesOf, toLines } from './segment.ts'
import type { Fact, Mention, Place, Subject, When } from './types.ts'
import { findDates, weekdayOf } from './values.ts'

/**
 * 문장으로 풀어 쓴 날짜가 무엇의 날짜인지 읽는다.
 * "접수 창은 5월 20일 오후 6시가 되면 닫힙니다"처럼 이름표가 없는 줄을, 값이 든 토막의 낱말과 뒤따르는 동사로 가른다.
 */
const CLOSE = /^\s*(?:(?:이|가|에|을|를|로|으로)\s*)?(?:되면\s*|기준으로\s*)?(?:[가-힣]+\s*(?:은|는|이|가|을|를|도)?\s*)?(?:창이\s*|화면이\s*|자동으로\s*|정각에\s*)?(?:까지|전까지|마감|사라지|사라집|닫히|닫힙|닫습|닫는|닫아|잠기|잠깁|잠급|끝나|끝납|끝내|종료|마칩|마칠|마무리|지나|지난|넘기|넘겨|넘으면|넘어|이후(?:에|로|엔))/
const SEND = /제출|업로드|올려|올리|올립|내\s*주|내야|냅니다|내면|내시|보내|송부|등록해|들어온|도착한|보낸|낸\s/
const APPLY = /신청|접수|모집|응모|지원(?:서|은|을|\s*(?:기간|마감|접수|가능|하실|하시|해\s*주|할\s*수))|참가\s*등록|원서/
const DOCS = /서류|작품|파일|결과물|출품작|원고|과제/
const TELL = /발표|공개|게시|공지|공고|알려|알립|안내|확인|통보|통지|올립|올려|올라|나오|나옵|나와|연락|드러|볼\s*수|보실\s*수/
const WHO = /(?:수상|당선|입상|합격|선정|선발|진출|통과)\s*(?:팀|자|작|여부|명단)|(?:심사|평가|최종|선정|서류|예선|본선|1차|2차)?\s*결과|명단|순위|합격\s*여부|이름을\s*올린|누가\s/
const NEXT = /진출|통과|선발|다음\s*단계|본선에\s*(?:갈|나갈|오를)|(?:서류|예선|1\s*차)[^,.]{0,8}(?:결과|합격|선정)/

function topic(c: string, open: boolean, close: boolean, stage?: string): Subject | null {
  const st = stageIn(c) ?? stage
  const edge = (a: string, b: string, one = b) => (open ? a : close ? b : one)
  if (/시상(?!금)|수여식|(?:상은|상을|상장은|상장을|상장과|트로피)[^.]{0,30}(?:드릴|드립|드려|드리|수여|전달|받으)/.test(c)) return { attr: edge('시상식 날짜', '시상식 끝', '시상식 날짜') }
  if (/투표|상호\s*평가|서로\s*(?:채점|평가)/.test(c)) return { attr: edge('상호평가 시작', '상호평가 끝', '상호평가 시작') }
  if (/(?:문의|질문)/.test(c) && /게시판|접수|받|창구|답변|글/.test(c)) return close ? { attr: '문의 마감' } : null
  if (WHO.test(c) && TELL.test(c) && !SEND.test(c.replace(/올려/g, ''))) return resultOf(c, NEXT.test(c), stageIn(c) ?? (NEXT.test(c) ? undefined : st))
  if (eventNames(c).filter((e) => e !== '진출').length) return { stage: stageIn(c), attr: edge('행사 시작', '행사 끝', '행사 시작') }
  if (close && /팀\s*(?:등록|만들기|구성|결성|빌딩)|팀(?:을|원을?)\s*(?:꾸|짜|만들|모)/.test(c) && !/참가\s*신청|제출|업로드/.test(c)) return { attr: '팀 구성 마감', name: '팀 구성' }
  if (OTHER_APPLY.test(c)) return null
  if (WORKS.test(c) && /응모|접수|출품/.test(c)) return { stage: st, attr: edge('제출 시작', '제출 마감') }
  if (APPLY.test(c) && (!SEND.test(c) || /(?:신청|접수|모집|응모|지원)\s*(?:은|는|이|가|을|를)?\s*(?:창|시스템|페이지|화면|버튼|기간|마감|받|닫|끝)/.test(c))) return { attr: edge('참가 신청 시작', '참가 신청 마감'), name: '참가 신청' }
  const things = thingsIn(c)
  if (close && (SEND.test(c) || things.length || DOCS.test(c)) && !/심사\s*(?:기간|는|은)|보관|유지/.test(c)) return { stage: st, thing: things[0] ?? (/서류/.test(c) ? '서류' : undefined), attr: '제출 마감' }
  if (/발표회|데모\s*데이|피칭|심사위원\s*앞에서/.test(c) || /본선|결선|최종|\bPT\b|대면/.test(c) && /발표(?!\s*(?:자료|문))|무대|당일|열립|열리|모여|진행|개최|치르|치릅/.test(c)) return { stage: stageIn(c), attr: edge('발표 평가 날짜', '발표 평가 끝', '발표 평가 날짜') }
  return null
}

export function labelPhrase(m: Mention): Subject[] {
  if (m.line.cells && !m.line.heading) return []
  const ss = sentencesOf(m.line), i = ss.findIndex((s) => s.start <= m.span.start && m.span.end <= s.end)
  if (i < 0) return []
  if (EXCEPT.test(ss[i].text)) return []
  const s = ss[i], a = m.span.start - s.start, b = m.span.end - s.start
  const pre = s.text.slice(0, a), post = s.text.slice(b)
  const cut = Math.max(0, ...[...pre.matchAll(/,\s+|(?:며|고|지만|는데|되),?\s+/g)].map((x) => x.index + x[0].length))
  const right = post.split(/,\s|(?:며|고|지만|는데),?\s/)[0]
  const close = m.role === 'end' || (m.role !== 'start' && CLOSE.test(post))
  const open = m.role === 'start' || (!close && OPEN.test(post))
  const head = m.line.path[m.line.path.length - 1] ?? ''
  const name = s.text.slice(0, 60)
  // 값이 든 토막 → 문장 전체 → 제목 → 바로 앞 문장. 괄호로만 된 문장은 바로 앞 문장에 딸린 말이다.
  const prev = i > 0 ? `${ss[i - 1].text} ${s.text}` : '', aside = prev && /^\(.*\)[.!]?$/.test(s.text)
  const tries: [string, boolean, string?][] = [[pre.slice(cut) + ' ● ' + right, true], [pre + ' ● ' + post, true], ...(aside ? [[prev, true, ss[i - 1].text.slice(0, 60)] as [string, boolean, string]] : []), [`${head} ${s.text}`, false], [prev, i > 0 && /[?？]$/.test(ss[i - 1].text)]]
  for (const [c, sure, called] of tries) {
    if (!c) continue
    const t = topic(c, open, close, [head, ...m.line.path].map(stageIn).find(Boolean))
    // 제목이나 앞 문장까지 넓혀 읽은 것은 신청·제출 마감일 때만 믿는다
    if (t && (sure || /^(?:참가 신청|제출 마감|팀 구성)/.test(t.attr))) return [{ name: called ?? name, ...t }]
  }
  return []
}

/** "21일 금요일"처럼 달이 빠진 날짜. 공고에 나오는 달 가운데 요일이 맞는 달이 하나뿐일 때만 채운다. */
export function fillDates(places: Place[], mentions: Mention[]): Mention[] {
  const whens = mentions.map((m) => m.value).filter((v): v is When => v.t === 'when')
  const y = whens.find((w) => w.y)?.y ?? (whens.some((w) => w.wd) ? guessYear(places.map((p) => p.text).join('\n')) : 0)
  if (!y) return []
  const months = [...new Set(whens.map((w) => w.m))]
  const out: Mention[] = []
  for (const p of places) for (const line of toLines(p)) {
    if (line.cells || line.item || findDates(line.text).length) continue
    for (const m of line.text.matchAll(/(?<![\d월./]\s?)(\d{1,2})일\s*(?:\(([월화수목금토일])(?:요일)?\)|([월화수목금토일])요일)(?:\s*(?:(오전|오후|낮|밤|저녁)\s*)?(\d{1,2})시)?/g)) {
      const d = Number(m[1]), wd = m[2] ?? m[3]
      const fit = months.filter((mo) => weekdayOf({ t: 'when', m: mo, d }, y) === wd)
      if (fit.length !== 1) continue
      const hh = m[5] ? Number(m[5]) + (m[4] && m[4] !== '오전' && Number(m[5]) < 12 ? 12 : 0) : undefined
      const start = line.start + m.index
      out.push({ id: `d${out.length}`, span: { place: p.id, start, end: start + m[0].length }, raw: m[0], value: { t: 'when', m: fit[0], d, wd, ...(hh === undefined ? {} : { hh, mm: 0 }) }, line, role: /^\s*(?:까지|마감)/.test(line.text.slice(m.index + m[0].length)) ? 'end' : undefined })
    }
    // "일요일 정오까지": 공고에서 끝나는 날로 적힌 그 요일이 하루뿐이면 그날이다
    for (const m of line.text.matchAll(/(?<![가-힣\d(]\s?)([월화수목금토일])요일\s*(?:(?:(오전|오후|낮|밤|저녁)\s*)?(\d{1,2})시(?:\s*(\d{1,2})\s*분|\s*(반))?|(정오|자정))(?=\s*(?:까지|전까지|에\s*(?:마감|닫|끝)))/g)) {
      const all = mentions.filter((x) => x.value.t === 'when' && x.role === 'end' && weekdayOf(x.value as When, (x.value as When).y ?? y) === m[1])
      // 신청 마감도 일요일이고 제출 마감도 일요일이면, 문장이 말하는 쪽을 고른다
      const kind = /신청|접수|모집/.test(line.text) ? /신청|접수|모집/ : SEND.test(line.text) || /붙여|링크/.test(line.text) ? /제출|결과물|산출물/ : null
      const own = kind ? all.filter((x) => kind.test(`${x.line.item ?? ''} ${x.line.text}`)) : []
      const ends = (own.length ? own : all).map((x) => x.value as When)
      const days = [...new Map(ends.map((w) => [`${w.m}/${w.d}`, w])).values()]
      if (days.length !== 1) continue
      const hh = m[6] ? (m[6] === '정오' ? 12 : 24) : Number(m[3]) + (m[2] && m[2] !== '오전' && Number(m[3]) < 12 ? 12 : 0)
      const start = line.start + m.index
      out.push({ id: `d${out.length}`, span: { place: p.id, start, end: start + m[0].length }, raw: m[0], value: { t: 'when', y: days[0].y, m: days[0].m, d: days[0].d, hh, mm: m[5] ? 30 : Number(m[4] ?? 0) }, line, role: 'end' })
    }
  }
  return out
}

const HAPPENS: [RegExp, (f: Fact) => boolean, string][] = [
  [/시상식/, (f) => f.subject.attr === '시상식 날짜', '시상식 날짜'],
  [/설명회|오리엔테이션|\bOT\b|사전\s*모임/i, (f) => f.subject.attr === '행사 시작' && eventNames(f.subject.name ?? '').includes('오리엔테이션'), '행사 시작'],
  [/(?:본선|최종|대면|\bPT\b)\s*(?:발표|심사|대회)|발표회|데모\s*데이/, (f) => f.subject.attr === '발표 평가 날짜', '발표 평가 날짜'],
]
/** 날짜 없이 시각만 말한 행사. 그 행사의 날이 하루로 정해져 있고 시각도 적혀 있을 때만 견준다. */
export function spokenTimes(places: Place[], facts: Fact[]): Fact[] {
  const out: Fact[] = []
  for (const p of places) for (const line of toLines(p)) {
    if (line.item || line.cells || findDates(line.text).length) continue
    for (const s of sentencesOf(line)) {
      // "접수 마감일 오후 5시 이후에 도착한 것은 받지 않습니다"
      const late = /(접수|신청|응모|제출)\s*마감일(?:인|의)?\s*(오전|오후|낮|밤|저녁)?\s*(\d{1,2})시(?:\s*(\d{1,2})\s*분)?(?=\s*(?:까지|이후|가?\s*지나|를?\s*넘|전))/.exec(s.text)
      if (late) {
        const of = (attr: string) => facts.filter((f) => f.subject.attr === attr && f.value.t === 'when' && (f.value as When).hh !== undefined)
        const all = late[1] === '제출' || !of('참가 신청 마감').length ? of('제출 마감') : of('참가 신청 마감')
        // "접수 마감일"이면 접수라고 적힌 줄의 마감을 먼저 본다
        const near = all.filter((f) => !f.subject.thing && `${f.line.item ?? ''} ${f.line.text}`.includes(late[1])), due = near.length ? near : all
        if (new Set(due.map((f) => `${(f.value as When).m}/${(f.value as When).d}`)).size === 1) {
          const v = due[0].value as When, start = s.start + late.index
          out.push({ ...due[0], id: `t${out.length}`, span: { place: p.id, start, end: start + late[0].length }, raw: late[0], value: { t: 'when', y: v.y, m: v.m, d: v.d, hh: Number(late[3]) + (late[2] && late[2] !== '오전' && Number(late[3]) < 12 ? 12 : 0), mm: Number(late[4] ?? 0) }, role: 'end', line, cell: undefined })
        }
        continue
      }
      const hit = HAPPENS.find(([re]) => re.test(s.text))
      const t = /(?:(오전|오후|낮|밤|저녁)\s*)?(\d{1,2})\s*(?:시(?:\s*(\d{1,2})\s*분|\s*(반))?|:\s*(\d{2}))(?=\s*(?:에|부터|정각)[^.]{0,14}(?:시작|열|개최|모이|모여|만나|진행))/.exec(s.text)
      if (!hit || !t) continue
      const days = facts.filter((f) => hit[1](f) && f.value.t === 'when' && (f.value as When).hh !== undefined)
      const one = new Set(days.map((f) => `${(f.value as When).m}/${(f.value as When).d}`))
      if (one.size !== 1) continue
      const v = days[0].value as When, start = s.start + t.index
      const hh = Number(t[2]) + (t[1] && t[1] !== '오전' && Number(t[2]) < 12 ? 12 : 0)
      out.push({ ...days[0], id: `t${out.length}`, span: { place: p.id, start, end: start + t[0].length }, raw: t[0], value: { t: 'when', y: v.y, m: v.m, d: v.d, hh, mm: t[4] ? 30 : Number(t[3] ?? t[5] ?? 0) }, role: undefined, line, cell: undefined })
    }
  }
  return out
}
