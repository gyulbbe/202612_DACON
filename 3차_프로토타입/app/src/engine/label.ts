import type { Cell, Fact, Line, Mention, Place, Subject, When } from './types.ts'
import { labelPhrase } from './phrase.ts'
import { toLines } from './segment.ts'
import { findDates, findValues } from './values.ts'

/** 날짜만 적힌 칸인지: "5월 21일(금) 10:00", "2027-06-10", "금" */
const onlyDate = (t: string) => !/[가-힣]{2}/.test(t.replace(/오전|오후|자정|정오|요일|까지|부터/g, '')) && (findDates(t).length > 0 || /^\s*[월화수목금토일]\s*$/.test(t))
const FROM = /^(?:시작|개시|오픈|from|start|open)\s*(?:일\s*시|일\s*자|일|시각|시간|날짜|date|time)?$/i
const UNTIL = /^(?:마감|종료|완료|끝|to|until|end|close|deadline|due)\s*(?:일\s*시|일\s*자|일|시각|시간|날짜|기한|date|time)?$/i
/** 시작과 마감을 다른 칸에 적은 표에서 이 칸이 어느 쪽인지. 열 이름을 보고, 열 이름이 없으면 날짜 칸이 둘일 때 앞을 시작으로 본다. */
function sideOf(l: Line, c: Cell): 'start' | 'end' | undefined {
  const is = (re: RegExp, x: Cell) => re.test((x.col ?? '').replace(/\([^)]*\)/g, '').trim())
  const days = l.cells!.filter((x) => onlyDate(x.text) && findDates(x.text).length === 1), at = days.indexOf(c)
  const bare = days.length === 2 && l.cells!.every((x) => !x.col)
  const from = is(FROM, c) || (bare && at === 0), until = is(UNTIL, c) || (bare && at === 1)
  const mate = from ? days.find((x) => x.start > c.start && (bare || is(UNTIL, x))) : until ? days.slice(0, Math.max(at, 0)).reverse().find((x) => bare || !is(UNTIL, x)) : undefined
  // 하루짜리 일정은 두 칸에 같은 날을 적는다. 그때는 어느 칸이나 그날이다.
  if (mate && squeeze(mate.text) === squeeze(c.text)) return undefined
  return from ? 'start' : until && mate ? 'end' : undefined
}

/** 원문에서 비교할 수 있는 값을 모두 모은다. 값은 언제나 코드가 원문에서 잘라 온다. */
export function collectMentions(places: Place[]): Mention[] {
  const out: Mention[] = []
  for (const p of places) {
    for (const line of toLines(p)) {
      // 문답의 질문에 적힌 값은 사실이 아니다
      if (/[?？]\s*$/.test(line.text)) continue
      // "Q. …인가요? A. …"가 한 줄에 있으면 질문 쪽 값은 읽지 않는다
      const asked = /^\s*(?:Q|질문|문)\s*\d*\s*[.:)]/i.test(line.text) ? line.text.search(/[?？]\s/) : -1
      for (const f of findValues(line.text)) {
        if (f.start < asked) continue
        const start = line.start + f.start, end = line.start + f.end, cell = line.cells?.find((c) => c.start <= start && end <= c.end)
        out.push({
          id: `m${out.length}`,
          span: { place: p.id, start, end },
          raw: f.raw, value: f.value, role: f.role ?? (cell && f.value.t === 'when' ? sideOf(line, cell) : undefined), line, cell,
        })
      }
    }
  }
  return out
}

// ── 낱말 사전 ─────────────────────────────────────────

const STAGES: [RegExp, string][] = [
  [/([1-5])\s*차(?!원)/, '$1차'],
  [/([1-5])\s*단계(?!\s*(?:로|프로세스|별|구성|절차))/, '$1단계'],
  [/예선/, '예선'],
  [/본선/, '본선'],
  [/결선/, '결선'],
]
const THINGS: [RegExp, string][] = [
  [/발표\s*자료|발표\s*PDF|발표용|\bPPTX?\b|슬라이드/i, '발표자료'],
  [/기획서|기획안|계획서/, '기획서'],
  [/제안서/, '제안서'],
  [/설계서/, '설계서'],
  [/설명\s*자료/, '설명자료'],
  [/명세서/, '기능명세서'],
  [/보고서/, '보고서'],
  [/증빙/, '증빙자료'],
  [/프로토타입|시제품|\bMVP\b/i, '프로토타입'],
  [/코드/, '코드'],
  [/시연\s*영상|동영상|영상/, '영상'],
  [/산출물|결과물/, '산출물'],
  [/예측\s*(?:파일|결과|값)|리더보드(?=[^가-힣]*(?:제출|는\s|은\s))/, '예측 파일'],
]
/** 같은 자리에 오는 첫 문서. 한 대회에 하나만 있으면 서로 바꿔 부른다. */
const PLAN = new Set(['기획서', '제안서'])

const APPLY = /참가\s*(?:자|팀)?\s*(?:신청|접수|등록|모집)|^(?:[-•·○●▪*※□■◦]\s*)?(?:[가-하]\.\s*|\d{1,2}[.)]\s*)?(?:접수|신청|모집|응모|지원)(?:\s*[·/]\s*(?:접수|신청))?\s*[:：]?$|(?:응모|공모)\s*(?:기간|마감)|모집\s*(?:마감|기간)|(?:신청|접수|모집|응모|지원)\s*(?:기간|마감|기한)|신청\s*접수|(?:신청서|지원서)\s*(?:접수|제출)|^(?:[-•·○●▪*※□■◦]\s*)?(?:(?:참가|팀|대회|공모|개인|온라인)\s*)?(?:신청서?|접수|모집|응모|지원서?)(?:은|는)$/
const SUBMIT = /제출(?!물\s*(?:평가|심사))|업로드|내야|냅니다|내\s*주세요|내면|내시면|올려야|올려\s*주|올립니다|올리면|보내야|보내\s*주|보내면/
const RESULT = /(?:최종\s*)?(?:결과|(?:수상|당선|입상|선정)(?:자|팀|작)|합격자|합격팀|통과\s*팀|순위|명단|진출\s*(?:팀|자)?|대상자?\s*명단|참가팀\s*선정(?:\s*및)?)\s*(?:\([^)]*\)\s*)?(?:발표|공개|공지|공고|안내|통지|통보)|(?:선정|합격)\s*(?:통지|통보)|대상자\s*안내/
const AWARD = /시상식|시상\s*및|(?:및|·)\s*시상(?:\s|$)|^(?:[-•·○●▪*※□■◦]\s*)?(?:[가-하]\.\s*|\d{1,2}[.)]\s*)?시상\s*[:：]?$/
const PEER = /상호\s*평가|ELO|엘로|Peer\s*Review|(?:참가자|대중|온라인|시민|현장)\s*투표|투표\s*(?:화면|창|페이지|기간|마감|일정|[은는:：])|투표$/i
const SHOW = /발표\s*(?:심사|평가)|심사\s*\(\s*발표\s*\)|피칭|발표회|데모\s*데이|오프라인\s*발표|온라인\s*발표|PT\s*(?:발표|심사)/
const JUDGE = /(?:평가|심사|검증)(?!\s*결과)/
/** 대회 참가가 아닌 다른 것을 신청하는 말: 견학, 예약, 반출, 멘토링 … */
export const OTHER_APPLY = /(?:견학|예약|반출|반입|출입|대관|장비|숙박|숙소|교육|설명회|오리엔테이션|멘토링|특강|워크숍|버스|셔틀|주차|개발비|지원금|환불|이의|정정|열람|상담|체험|투어|크레딧)\s*(?:이용\s*|참가\s*|참석\s*|제기\s*)?(?:신청|접수|예약)/
/** 지난 대회 이야기. 이번 대회의 값과 견주지 않는다. */
export const PAST = /지난\s*(?:\d{1,2}\s*월|회차|대회|해|번|회\b|\d+\s*회)|작년|지난해|전년도|직전\s*(?:대회|회차)/
/** 상금을 모두 더한 값이라고 말하는 자리인가: "총 1,500만 원의 시상금", "시상 규모: 6팀, 총 1,200만 원" */
export const isTotal = (t: string, start: number, end: number) => TOTAL.test(t.slice(Math.max(0, start - 20), start) + ' ' + (start < 20 ? '' : t.slice(0, 14))) || (/총\s*$/.test(t.slice(0, start)) && (/^\s*(?:의\s*)?(?:시상금|상금)/.test(t.slice(end)) || /시상\s*(?:규모|금)|상금/.test(t.slice(Math.max(0, start - 24), start))))
const EVENTS: [RegExp, string][] = [
  [/오리엔테이션|설명회|\bOT\b|사전\s*모임|킥\s*오프/i, '오리엔테이션'],
  [/멘토링/, '멘토링'],
  [/교육|강의|특강/, '교육'],
  [/해커톤/, '해커톤'],
  [/네트워킹/, '네트워킹'],
  [/세미나|워크숍|컨퍼런스|웨비나/, '세미나'],
  [/개발/, '개발'],
  [/본선\s*진출|결선\s*진출/, '진출'],
]

export function stageIn(t: string): string | undefined {
  let best: { at: number; name: string } | undefined
  // "1차 기획 대비 변경 사항"은 1차 이야기가 아니다
  t = t.replace(/(?:[1-5]\s*차|예선)\s*(?:\S+\s+)?대비/g, (x) => ' '.repeat(x.length))
  for (const [re, name] of STAGES) {
    const m = re.exec(t)
    if (m && (!best || m.index < best.at)) best = { at: m.index, name: name.replace('$1', m[1] ?? '') }
  }
  return best?.name
}
export function thingsIn(t: string): string[] {
  return THINGS.filter(([re]) => re.test(t)).map(([, n]) => n)
}
/** 제출물 이름이 적힌 위치 */
export function thingAt(t: string): { start: number; end: number; name: string }[] {
  return THINGS.flatMap(([re, name]) => { const m = re.exec(t); return m ? [{ start: m.index, end: m.index + m[0].length, name }] : [] })
}
export const thingsOf = (s: Subject) => s.thing?.split('·') ?? []
export const samePlan = (a: string, b: string) => a === b || (PLAN.has(a) && PLAN.has(b))

/** 단계 이름과 제출물 이름을 잇는다. "1차 | 기획서 PDF" 같은 줄에서 배운다. */
export function learnLinks(places: Place[]): Map<string, string> {
  const score = new Map<string, Map<string, number>>()
  const add = (thing: string, stage: string, w: number) => {
    const m = score.get(thing) ?? new Map<string, number>()
    m.set(stage, (m.get(stage) ?? 0) + w)
    score.set(thing, m)
  }
  for (const p of places) {
    if (p.kind === 'prize' || p.kind === 'data') continue
    for (const l of toLines(p)) {
      const own = l.item ?? (l.heading ? l.text : '')
      const st = stageIn(own)
      if (st) for (const t of thingsIn(l.text)) add(t, st, l.heading || l.item ? 3 : 1)
      else {
        const s2 = stageIn(l.text)
        if (s2 && l.text.length < 80) for (const t of thingsIn(l.text)) add(t, s2, 1)
      }
    }
  }
  const out = new Map<string, string>()
  for (const [t, m] of score) {
    const [a, b] = [...m].sort((x, y) => y[1] - x[1])
    if (a && a[1] >= 2 && (!b || a[1] >= b[1] * 2)) out.set(t, a[0])
  }
  return out
}

/** "5월 3일 오전 10시에 열고"처럼 시작을 말하는 끝말 */
export const OPEN = /^\s*(?:에|부터|에는)?\s*(?:[가-힣]+(?:을|를|이|가|은|는)\s*)?(?:열고|열며|열어|엽니다|열립니다|열리고|시작|개시|오픈)/
/** 다음 단계로 가는 팀을 알리는 날과 그 단계의 결과를 알리는 날은 같은 날이다: "본선 진출팀 발표" = "예선 결과 발표" */
export function resultOf(t: string, next: boolean, stage?: string): Subject {
  const to = /(본선|결선|[2-4]\s*차|[2-4]\s*단계)\s*(?:에\s*|으?로\s*)?(?:진출|오른|오를|올라|이름을\s*올린|나갈|나가는|갈\s)/.exec(t)
  const from = to ? BEFORE[to[1].replace(/\s/g, '')] : /서류/.test(t) && !stageIn(t) ? '서류' : stageIn(t)
  if (from) return { stage: from, attr: '결과 발표' }
  if (next) return { stage, attr: '진출자 발표' }
  // 단계를 말하지 않은 "합격 여부"는 서류 결과일 수도, 최종 결과일 수도 있다
  if (!stage && /합격/.test(t) && !/최종/.test(t)) return { stage: '최종', attr: '결과 발표', loose: true }
  return { stage: /최종|수상|당선|입상/.test(t) || !stage ? '최종' : stage, attr: '결과 발표' }
}
/** "시상은 수상작 발표 일주일 뒤인"에서 다른 날을 기준으로 삼은 말을 뺀다 */
const dropRef = (t: string) => t.replace(/(?:(?<=[은는]\s)|^)(?:(?![은는]\s)[^,.])*?[을를이가]?\s*(?:마친|끝난|끝낸|거친|마치고|거쳐)\s*(?:뒤|후|다음)?(?:에|인)?\s*$/, '').replace(/^[^,.]*?[을를]?\s*(?:통과한|거친|뽑힌)\s+(?=(?:팀|분|참가자|작품)\S*$)/, '').replace(/(?:(?<=[은는]\s)|^)(?:(?![은는]\s).)*?(?:하루|이틀|사흘|나흘|닷새|열흘|보름|일주일|한\s*주|한\s*달|\d+\s*(?:일|주|개월|달))\s*(?:뒤|후|전)(?:인|에)?\s*$/, '')
/** 공모전에서 내는 작품을 부르는 말. 이 말이 붙은 응모·접수는 제출이다. */
export const WORKS = /(?:작품|사진|원고|출품작|응모작|시나리오)[은는을를의]?(?=\s|$)/
/** 일부에게만 따로 주는 기한이나 조건 */
export const EXCEPT = /(?<![것분품]에\s?)(?:한해|한하여)|예외|장애|부득이|천재지변|보완|대신\s*받|추가로\s*(?:받(?!지)|제출)|연장(?:될|할|하는\s*경우)/
const before = (m: Mention, n = 60) => {
  const cell = m.cell ?? m.line.cells?.find((c) => c.start <= m.span.start && m.span.start <= c.end)
  const from = cell ? cell.start : m.line.start
  return m.line.text.slice(Math.max(from, m.span.start - n) - m.line.start, m.span.start - m.line.start)
}
const after = (m: Mention, n = 24) => m.line.text.slice(m.span.end - m.line.start, m.span.end - m.line.start + n)
const squeeze = (t: string) => t.replace(/\s+/g, ' ').trim()

// ── 날짜 ──────────────────────────────────────────────

/** 값 바로 앞에 붙은 날짜 조각. "접수", "대회 일시"의 글자까지 지우지 않도록 날짜 모양만 지운다. */
const DATE_TAIL = /(?:[\s.,/:~∼～(\-–]|\)|20\d{2}\s*년?|\d{1,2}\s*[년월일시분]?|\((?:월|화|수|목|금|토|일)(?:요일)?\)|(?:오전|오후|자정|정오|낮|밤|부터)(?=\s|$))+$/u

function labelWhen(m: Mention, place: Place, links: Map<string, string>): Subject[] {
  const heads = [...m.line.path].reverse()
  const head = heads[0] ?? ''
  const row = m.line.cells && !m.line.heading ? m.line.cells.filter((c) => c.end <= (m.cell?.start ?? m.span.start) && !onlyDate(c.text) && /[가-힣A-Za-z\d]/.test(c.text)).map((c) => c.text).join(' ') : ''
  // "10.5(화) 14:00 | 입상자 발표"처럼 날짜가 앞에 오는 표는 다음 칸이 이름이다
  const follow = m.line.cells && !m.line.heading && !row && m.cell && !/[가-힣]{2}/.test(m.cell.text.replace(/오전|오후|요일|까지|부터/g, '')) ? m.line.cells.find((c) => c.start >= m.span.end && !findDates(c.text).length && /[가-힣]{2}/.test(c.text))?.text ?? '' : ''
  const item = !follow && m.line.item && m.line.item !== squeeze(m.line.text) ? m.line.item : ''
  // "신청 마감 10월 1일 / 서류 결과 10월 11일"처럼 이어 적은 줄은 자기 토막만 본다
  const full = before(m), parts = full.split(/\s[/|]\s|\s*(?:→|➜|▶)\s*/)
  const pre = parts.length > 1 && findDates(parts.slice(0, -1).join(' ')).length ? parts[parts.length - 1] : full, post = after(m)
  // 정식으로 알리기 전에 먼저 연락하는 날은 발표일이 아니다
  if (/^\s*에?\s*(?:먼저|미리)\s*(?:전화|문자|메일|연락|알려)/.test(post)) return []
  // 범위의 끝 값이면 앞의 시작 값까지는 문맥이 아니다
  const cut = (t: string) => t.split(/(?<=[가-힣)])[.,!]\s+/).pop() ?? t
  const tidy = (t: string) => squeeze(dropRef(cut(t)))
  // 문답은 답에서 읽고, 답이 "네, 5월 27일이에요"처럼 무엇의 날짜인지 말하지 않으면 질문에서 읽는다
  const qa = /^(.*[?？])\s+(?:A\s*[.:)]\s*)?(.*)$/.exec(pre.replace(DATE_TAIL, ''))
  const reply = tidy(qa ? qa[2] : pre.replace(DATE_TAIL, ''))
  const own = qa && reply.replace(/^(?:네|예|아니요|아니오|아뇨)[,.]?\s*/, '').replace(/[^가-힣]/g, '').length < 3 ? tidy(qa[1].replace(/[?？]\s*$/, '')) : reply
  // "제출 시연", "제출 방법 안내"는 내는 일이 아니라 알려 주는 일이다
  // "제출물 | 제출 기한", "구분 | 접수 마감 | 결과 발표"처럼 열마다 다른 일정을 적은 표는 열 이름이 그 날짜의 이름이다
  const col = !follow && m.cell?.col && /접수|신청|모집|응모|공모|제출|기한|발표|심사|평가|시상|예선|본선|결선/.test(m.cell.col) && !/[?？]/.test(m.cell.col) ? m.cell.col : ''
  const near = squeeze([row || follow || (col ? '' : item), col, own].join(' ')).replace(/제출\s*(?:시연|연습|실습|방법|예시|안내|교육)/g, '설명')
  // 글을 쓴 날은 대회의 날짜가 아니다
  if (/(?:작성|등록|게시|공고|수정)일(?:자|시)?\s*[:：]?$/.test(near)) return []
  if (!m.line.item && EXCEPT.test(m.line.text.slice(Math.max(0, m.span.start - m.line.start - 40)).split(/(?<=[가-힣)][.!?])\s+/).find((s) => s.includes(m.raw)) ?? '')) return []
  const end = m.role === 'end' || (!m.role && /^\s*\)?\s*(?:까지|마감|이전)/.test(post))
  const open = m.role === 'start' || (!end && OPEN.test(post))
  const edge = <T,>(s: T, e: T, a: T) => (open ? s : end ? e : a)
  // "리더보드 운영", "리더보드 경쟁"은 예측 파일을 내는 기간이다
  if (m.line.item && /리더보드\s*(?:운영|기간|경쟁|제출|오픈|도전)|예측\s*(?:파일|결과)?\s*제출/.test(m.line.item)) return [{ stage: stageIn(m.line.item), thing: '예측 파일', attr: edge('제출 시작', '제출 마감', '제출 마감'), name: m.line.item }]

  if (place.kind === 'top') {
    const key = `${near} ${head}`
    if (APPLY.test(key) || /신청\s*기간/.test(key)) return [{ attr: edge('참가 신청 시작', '참가 신청 마감', '참가 신청 마감'), name: '참가 신청' }]
    if (/대회\s*기간/.test(key)) return [{ stage: '대회', attr: edge('시작', '종료', '기간') }]
    if (/제출\s*마감/.test(key)) return [{ attr: '제출 마감', name: '제출 마감' }]
    return []
  }
  if (place.kind === 'schedule' && !m.line.item) return [{ stage: '대회', attr: edge('시작', '종료', '기간') }]
  if (/^(?:[-•·○●▪*※□■◦]\s*)?(?:[가-하]\.\s*|\d{1,2}[.)]\s*)?(?:대회|행사|해커톤|공모전)\s*(?:전체\s*)?(?:기간|일시|일자)\s*[:：]?$/.test(near || head) || (place.kind !== 'schedule' && /^\s*(?:[-•·○●▪*※□■◦]\s*)?(?:대회|행사|해커톤|공모전)\s*일정\s*[:：]/.test(pre))) return [{ stage: '대회', attr: edge('시작', '종료', '기간') }]

  const line = m.line.text
  if (/접근\s*가능|접속\s*가능|유지되어야|운영되어야|접속할 수 있/.test(line)) return [{ attr: edge('접속 유지 시작', '접속 유지 종료', '접속 유지 종료'), name: near }]
  if (/Updated|수정일|게시일/i.test(near)) return []

  if (/^(?:[-•·○●▪*※□■◦]\s*)?(?:이\s*|본\s*)?(?:대회|행사|해커톤|공모전)[은는]$/.test(near)) {
    if (/^\s*에?\s*(?:시작|개막|막을\s*올)/.test(post)) return [{ stage: '대회', attr: '시작' }]
    if (/^\s*(?:에|까지)?\s*(?:끝|종료|마칩|마무리|폐막|막을\s*내)/.test(post)) return [{ stage: '대회', attr: '종료' }]
  }
  if (place.kind !== 'schedule' && /^\s*개(?:회|막)/.test(post)) return [{ stage: '대회', attr: '시작' }]
  if (place.kind !== 'schedule' && /^[^,.]{0,10}폐(?:회|막)/.test(post)) return [{ stage: '대회', attr: '종료' }]

  // "10월 31일까지 전시합니다", "6월 24일까지 이용할 수 있습니다"는 내는 기한이 아니다
  if (/^\s*까지\s*(?:계속\s*)?(?:전시|상영|보관|개방|운영|이용)/.test(post)) return []
  if (/(?:순위표|리더보드)(?:\s*(?:제출|운영|화면|창|기간))?[은는이가]?$/.test(near)) return [{ stage: stageIn(near), thing: '예측 파일', attr: edge('제출 시작', '제출 마감', '제출 마감'), name: near }]
  // 견학이나 예약처럼 대회 참가가 아닌 다른 것을 신청하는 기한
  const other = OTHER_APPLY.exec(`${own} ● ${post.replace(/^\s*까지[는만]?\s*/, '')}`) ?? OTHER_APPLY.exec(near)
  if (other && !/참가\s*신청/.test(near)) return [{ attr: edge('행사 신청 시작', '행사 신청 마감', '행사 신청 마감'), name: other[0] }]
  if (/^\s*,?\s*(?:응모|참가|신청)\s*(?:예정|희망)자?/.test(post)) return []
  // 우편은 소인이 찍힌 날로 마감을 센다
  if (/^\s*(?:까지의?\s*)?자?\s*(?:우체국\s*)?소인/.test(post)) return [/신청/.test(near) ? { attr: '참가 신청 마감', name: '참가 신청' } : { stage: stageIn(near), attr: '제출 마감', name: near }]
  // 신청이나 제출을 고치고 물리는 기한은 마감과 다르다
  if (/^\s*까지(?:는|만)?\s*(?:[가-힣]+\s+)?(?:고치|고칠|수정|변경|바꾸|바꿀|취소|철회|환불|교체)/.test(post) || (/(?:수정|변경|취소|철회|환불|교체)\s*(?:은|는|기한|마감|가능\s*(?:기간|기한))?\s*[:：]?$/.test(near) && !SUBMIT.test(near))) return [{ attr: '수정 마감', name: near }]
  // 팀을 꾸리는 기한은 참가 신청이나 제출 마감과 다를 수 있다
  if ((/(?:^|\s)팀\s*(?:등록|구성|빌딩|결성|병합)\s*(?:기한|마감|기간|일정|완료)?\s*(?:은|는|[:：])?$/.test(near) && !/참가|신청/.test(near)) || /^\s*까지\s*(?:[가-힣]+\s+)?팀(?:을|원을?)?\s*(?:등록|구성|결성|꾸|짜)/.test(post)) return [{ attr: edge('팀 구성 시작', '팀 구성 마감', '팀 구성 마감'), name: '팀 구성' }]
  if (/^\s*(?:자정)?까지\s*(?:[가-힣]{1,8}(?:에서|으로|로)?\s*)?(?:신청|접수|응모|등록)(?!\s*때)/.test(post) && !SUBMIT.test(near) && !WORKS.test(near) && !thingsIn(near).length) return [{ attr: '참가 신청 마감', name: '참가 신청' }]
  if (/^\s*에?\s*(?:신청|접수|모집|응모)[을를이가]?\s*(?:마칩|마감|닫|끝|종료)/.test(post) && !thingsIn(near).length) return [{ attr: '참가 신청 마감', name: '참가 신청' }]
  const ctx = near || squeeze(head)
  const stageNear = stageIn(near)
  let stage = stageNear ?? heads.map(stageIn).find(Boolean)
  const name = squeeze(near || heads.slice(0, 2).reverse().join(' ')).slice(0, 60)
  const out: Subject[] = []

  // 순위·선정 결과를 알리는 날. "진출 안내를 받은 뒤"는 알리는 날이 아니다
  if ((RESULT.test(ctx) || /(?:^|\s)(?:서류|예선|본선|결선|최종|선정|심사|평가|[1-4]차)\s*(?:심사\s*|평가\s*)?결과\s*[:：]?$/.test(near)) && !/(?:안내|발표|공지|결과)[을를]?\s*(?:받은|확인한|한|된)\s*(?:뒤|후)/.test(ctx) && !AWARD.test(ctx) && !/산출물|자료\s*제출/.test(ctx.replace(/최종\s*제출물\s*안내/, ''))) {
    if (m.role === 'end' && !SUBMIT.test(ctx) && !APPLY.test(ctx)) return []
    if (m.role !== 'end') return [{ ...resultOf(ctx, /대상|진출|참가팀\s*선정/.test(ctx), stageNear), name }]
  }
  const told = /(결과|순위|명단|(?:수상|당선|입상|선정|합격|진출|통과|선발)\s*(?:팀|자|작)?)[은는이가을를]?\s*$/.exec(before(m, 16).trimEnd())
  if (told && /^[^.]{0,30}(?:(?:발표|공개|공지|공고|안내|통보|통지|게시)(?:될|됩|예정|합니다|한다|하며|할|함)|알려\s*드|알립니다|올립니다|올려\s*(?:드|둡|두)|올릴\s*예정|확인하(?:세|실|십|시)|(?:볼|보실)\s*수)/.test(after(m, 40)) && !/^\s*시상식/.test(post)) {
    if (m.role === 'end') return []
    // 다음 단계로 가는 팀을 알리는 날과 최종 결과를 알리는 날은 다르다
    return [{ ...resultOf(near, /진출|통과|선발/.test(told[1]) || /(?:서류|예선|1\s*차)[^,.]{0,6}(?:합격|선정)/.test(before(m, 24)), stage), name }]
  }
  // "본선은 5월 10일 오후 1시 센터에서 열립니다"
  if (/^(?:[-•·○●▪*※□■◦]\s*)?(?:오프라인\s*)?(?:본선|결선|최종\s*발표)[은는]$/.test(near) && /(?:열립|열리|열\s*예정|개최)/.test(after(m, 40)) && m.role !== 'end') return [{ stage: stageNear, attr: '발표 평가 날짜', name }]

  // "작품 접수 기간"은 신청이 아니라 작품을 내는 기간이다
  if (WORKS.test(ctx) && /접수|응모|출품|공모/.test(ctx)) return [{ stage: stageNear, attr: edge('제출 시작', '제출 마감', '제출 마감'), name }]
  if (APPLY.test(ctx) && !/오리엔테이션|\bOT\b|체크인|현장\s*등록/.test(ctx)) out.push({ stage: stageNear, attr: edge('참가 신청 시작', '참가 신청 마감', '참가 신청 마감'), name })
  if (AWARD.test(ctx) || (!out.length && /^\s*시상식/.test(post))) out.push({ attr: edge('시상식 날짜', '시상식 끝', '시상식 날짜'), name })
  const things0 = thingsIn(near)
  // "시제품 링크는 5월 3일 오후 3시가 마감입니다", "결과물은 5월 3일까지 받습니다"
  const due = things0.length > 0 && !JUDGE.test(ctx) && (/^\s*(?:까지|전에|이전에?)\s*(?:모두\s*|꼭\s*|반드시\s*)?(?:[가-힣]+(?:에|에서|으로|로)\s*)?(?:받|등록|올|보내|내|제출|업로드|들어와|도착)/.test(post) || /^\s*[이가에]?\s*마감/.test(post))
  const submitting = due || SUBMIT.test(ctx) || (things0.length > 0 && /접수/.test(ctx)) || (!out.length && /마감|기한|시한/.test(near) && !PEER.test(near)) || (!out.length && SUBMIT.test(post.slice(0, 16)) && !JUDGE.test(ctx))
  if (SHOW.test(ctx) && !SUBMIT.test(ctx)) out.push({ attr: edge('발표 평가 날짜', '발표 평가 끝', '발표 평가 날짜'), name })
  else if (PEER.test(ctx) && !SUBMIT.test(ctx) && !/전문가|심사위원/.test(ctx)) out.push({ stage, attr: edge('상호평가 시작', '상호평가 끝', '상호평가 시작'), name })
  else if (JUDGE.test(ctx) && !SUBMIT.test(ctx) && !AWARD.test(ctx)) out.push({ stage, attr: edge('평가 시작', '평가 끝', '평가 시작'), name })

  // "마감일인 5월 14일에는 밤 11시 59분까지 신청 창구를 열어 둡니다"
  if (submitting && !things0.length && !out.length && (/신청서|지원서/.test(line) ? !thingsIn(line).length : /신청|접수/.test(line) && !SUBMIT.test(line))) return [{ attr: open ? '참가 신청 시작' : '참가 신청 마감', name: '참가 신청' }]
  if (submitting) {
    let things = things0.length ? things0 : thingsIn(squeeze(pre + post))
    if (!things.length && !APPLY.test(ctx)) for (const h of heads) { things = thingsIn(h); if (things.length) break }
    if (!stage && things.length) stage = links.get(things[0])
    // 제출물이 다른 단계에 묶여 있으면 제출물 쪽을 믿는다: "최종 발표자료"가 3차 제목 아래 있을 때
    if (stage && things.length && !stageNear && links.get(things[0]) && links.get(things[0]) !== stage) stage = links.get(things[0])
    const attr = open && !/마감\s*(?:시점|시한|시각|기한|일시|일)?\s*(?:인|은|:)?\s*$/.test(pre) ? '제출 시작' : '제출 마감'
    if (!(APPLY.test(ctx) && !things.length)) for (const t of things.length ? things : [undefined]) out.push({ stage, thing: t, attr, name })
  }
  if (out.length) return out

  if (stageNear && /^\s*\)?\s*(?:본선|결선|경연|발표|행사|대회)?\s*당일/.test(post)) return [{ stage: stageNear, attr: '발표 평가 날짜', name }]
  const ev = eventNames(ctx)
  if (ev.length) return [{ stage: stageNear, attr: edge('행사 시작', '행사 끝', '행사 시작'), name }]
  // 이름표 없이 문장으로 풀어 쓴 날짜
  const said = labelPhrase(m)
  if (said.length) return said
  // 하루에 끝나는 "본선 7.24(토) 09:00~18:00"은 본선이 열리는 날이다
  const to = m.role === 'start' && m.cell ? findDates(post)[0]?.value as When | undefined : undefined, day = m.value as When
  const oneDay = (!m.role && !end) || (to && to.m === day.m && to.d === day.d) || /^\s*[~∼～–-]\s*(?:오전|오후)?\s*\d{1,2}\s*(?::\s*\d{2}|시)/.test(post) || !/[월./]\s*\d/.test(m.raw)
  if (oneDay && /^(?:[-•·○●▪*※□■◦]\s*)?(?:본선|결선)\s*(?:대회|행사|경연|무대)?\s*(?:일시|날짜|일자|일정|당일)?\s*[:：]?$/.test(ctx)) return [{ stage: stageIn(ctx), attr: edge('발표 평가 날짜', '발표 평가 끝', '발표 평가 날짜'), name }]
  if (stageNear && (item || row || follow || /[:：]/.test(pre))) return [{ stage: stageNear, attr: edge('행사 시작', '행사 끝', '행사 시작'), name }]
  return []
}

/** 행사 이름에 든 열쇳말. "오프라인 교육·멘토링" → 오프라인, 교육, 멘토링 */
export function eventNames(t: string): string[] {
  return EVENTS.filter(([re]) => re.test(t)).map(([, n]) => n)
}
export const modality = (t: string) => (/오프라인|현장/.test(t) ? '오프라인' : /온라인|비대면/.test(t) ? '온라인' : undefined)

// ── 숫자·금액·형식 ─────────────────────────────────────

/** "본선 진출 10팀"과 "예선에서 10팀 선발"은 같은 말이다. 어느 단계에서 뽑는지로 이름을 맞춘다. */
const BEFORE: Record<string, string> = { 예선: '서류', 본선: '예선', 결선: '본선', '2차': '1차', '3차': '2차', '4차': '3차', '2단계': '1단계', '3단계': '2단계', '4단계': '3단계' }
function pickedAt(t: string, at: number): string | undefined {
  const near = t.slice(Math.max(0, at - 16), at + 24)
  if (/본선\s*(?:초대|티켓|행)/.test(near)) return BEFORE['본선']
  const to = /(예선|본선|결선|[2-4]\s*차|[2-4]\s*단계)\s*(?:에서?|으로|로)?는?\s*(?:\d+\s*(?:개\s*)?팀[이가]?\s*)?(?:진출|오르|오른|오릅|오를|올라|나가|나갈|갈\s|갑니|가는\s|참가|겨루|겨룹|발표하|발표합)/.exec(near)
  return to ? BEFORE[to[1].replace(/\s/g, '')] : undefined
}

/** 어느 심사를 거친 수인가: "서류 평가를 통과한 15팀"은 서류, "발표 평가에 오른 6팀"은 발표에 들어가는 수 */
function phaseOf(pre: string, cell = ''): string[] | undefined {
  const m = [...pre.matchAll(/((?:서류|서면|면접)(?=\s*(?:평가|심사|검증|전형|검토|에서|를\s|만\s))|(?:발표|코드)(?=\s*(?:평가|심사|검증|전형|검토)))\s*(?:평가|심사|검증|전형|검토)?([은는을를에서로이가]*\s*(?:오|올|진출|나가|나갈|가는|갈|초대|참가|참여)?)/g)].pop() ?? /^\s*(서류|서면|발표|면접|코드)\s*(?:평가|심사|검증|전형|검토)?()\s*$/.exec(cell)
  if (!m) return undefined
  return [`심사:${m[1] === '서면' ? '서류' : m[1]}${/(?:오|올|진출|나가|나갈|가는|갈|초대|참가|참여)$/.test(m[2]) ? ' 전' : ''}`]
}

function labelOther(m: Mention, place: Place, links: Map<string, string>): Subject[] {
  const v = m.value
  const pre = before(m, 40)
  if (EXCEPT.test(m.line.text.slice(m.span.start - m.line.start).split(/[.!?]\s/)[0])) return []
  if (PAST.test(m.line.text.split(/(?<=[가-힣][.!?])\s+/).find((s) => s.includes(m.raw)) ?? '')) return []
  const heads = [...m.line.path].reverse()
  const near = squeeze([m.line.item && m.line.item !== m.line.text.trim() ? m.line.item : '', before(m)].join(' '))
  const text = m.line.text
  let stage = stageIn(near) ?? heads.map(stageIn).find(Boolean)
  let things = thingsIn(near)
  if (!things.length) things = thingsIn(text)
  if (!things.length) for (const h of heads) { things = thingsIn(h); if (things.length) break }
  if (!stage && things.length) stage = links.get(things[0])
  const thing = things.length ? things.join('·') : undefined
  const one = (s: Subject | null | false) => (s ? [s] : [])

  if (v.t === 'num') {
    if (v.unit === '년') return one(/창업|업력|설립|개업/.test(text) && !/보관|유지|지원\s*기간/.test(text) && { attr: '업력' })
    if (v.unit === '세') return one(v.bound !== undefined && { attr: v.bound === 'min' ? '참가 나이(부터)' : '참가 나이(까지)' })
    if (v.unit === '쪽') return one(v.bound !== undefined && /이내|이하|미만|분량|최대|넘|초과|안쪽|안으로|안에|까지/.test(text) && { stage, thing, attr: '분량' })
    if (v.unit === 'MB') return one(v.bound === 'max' && { stage, thing, attr: '파일 크기' })
    if (v.unit === '일') return one(/상호\s*평가|투표/.test(text.slice(0, m.span.start - m.line.start)) && !/심사/.test(pre) && { attr: '상호평가 길이' })
    if (v.unit === '분') {
      const said = text.split(/(?<=[가-힣][.!?])\s+/).find((s) => s.includes(m.raw)) ?? text
      if (!/^\s*(?:전|뒤|후|간격|일찍|먼저|미리)/.test(after(m, 6)) && (/(?:질의\s*응답|질의|질문|Q&A)[^.\d]{0,12}(?:합쳐|합하여|합해|합한|포함)/i.test(said.slice(0, said.indexOf(m.raw))) || /^\s*\(\s*발표\s*\d+\s*분/.test(after(m, 16)) || /^\s*\([^)]*(?:질의|질문|Q&A)[^)\d]*포함/i.test(after(m, 20)))) return [{ attr: '발표·질의 전체 시간' }]
      if (/^\s*(?:동안|간)\s*[^.,]{0,16}(?:질의|질문)/.test(after(m, 26))) return [{ attr: '질의응답 시간' }]
      if (!/발표|PT|시연|질의|영상|상영/.test(text)) return []
      if (/^\s*(?:전|뒤|후|간격|일찍|먼저|미리)/.test(after(m, 6))) return []
      if (/질의|질문|Q&A/i.test(pre.slice(-14))) return [{ attr: '질의응답 시간' }]
      return [{ attr: /영상|상영|러닝\s*타임/.test(text + (/(?:시간|길이)/.test(pre) ? heads.join(' ') : '')) && !/발표|PT/.test(pre) ? '영상 길이' : '발표 시간' }]
    }
    if (v.unit === '회') {
      const ev = eventNames(text).find((e) => !/해커톤|개발|진출/.test(e))
      if (ev && /열|여니|여는|개최|진행|치르|운영/.test(after(m, 14))) return [{ attr: '행사 횟수', name: ev }]
    }
    if (v.unit === '회') return one(/(?:1일|하루|일일|매일)/.test(text.slice(0, m.span.start - m.line.start).slice(-24)) && /제출|올릴|올리|업로드|낼\s*수/.test(text + ' ' + heads.join(' ') + ' ' + (m.line.item ?? '')) ? { attr: '하루 제출 횟수' } : /투표/.test(text) && /이상|최소|해야|까지|최대/.test(after(m, 12) + pre.slice(-6)) && { attr: '최소 투표 수' })
    if (v.unit === '명' || v.unit === '팀') {
      if (place.kind === 'prize' && m.line.cells && /^\s*(?:합\s*계|총\s*계|계)\s*$/.test(m.line.cells[0].text)) return [{ attr: '수상 팀 수' }]
      // "우수상 3팀"과 "우수상은 다섯 팀에게"처럼 상마다 적은 팀 수
      const rank = new RegExp(String.raw`${RANK}(?:\s*(?:은|는|[:：(]))?\s*(?:총\s*)?$`).exec(before(m, 14)) ?? (m.line.cells && !m.line.heading ? new RegExp(String.raw`^\s*${RANK}\s*$`).exec(m.line.cells[0].text) : null)
      if (rank && !/상위/.test(before(m, 8))) return [{ attr: `${rank[1].replace(/\s/g, '').replace(/^(최우수|우수|장려)$/, '$1상')} 팀 수` }]
      if (place.kind === 'top' || place.kind === 'prize') return []
      if (/권장/.test(after(m, 30)) || /예비\s*(?:팀\s*)?$/.test(before(m, 10)) || /^\s*(?:이상|씩)?\s*(?:이|을|를)?\s*(?:섞|포함)/.test(after(m, 16))) return []
      if (/하루|동시에|한\s*번에/.test(pre) && /들어|입장|출입|이용|앉|예약/.test(after(m, 24)) || /무대에|입장|동행|함께\s*(?:올|와)/.test(after(m, 16))) return []
      // "검증(10팀) → 발표(6팀) → 시상(3팀)"처럼 이어 적은 줄은 자기 칸만 본다
      const around = pre.split(/→|➜|▶|=>/).pop()!.slice(-18) + '|' + after(m, 14).split(/→|➜|▶|=>/)[0]
      if (/(?:수상|시상)[^가-힣]{0,6}(?:팀[^가-힣]{0,4})?\|/.test(around) || /\|\s*(?:에게?|을|를|이|만)?\s*(?:수상|시상|상을\s*(?:드|줍|수여))/.test(around)) return [{ attr: '수상 팀 수' }]
      if (/선발|진출|상위|선정|발표합니다|오르|오릅|올라|나갈|뽑|가려|가립|고릅|골라|붙습|붙어|붙는|통과|오른|(?:본선|결선|다음\s*단계)(?:에|으?로)?\s*(?:갑|가는|가게|간다)/.test(around) || /선발|진출|통과|다음\s*단계|합격/.test(m.cell?.col ?? '')) return [{ stage: pickedAt(text, m.span.start - m.line.start) ?? stageIn(pre) ?? stage ?? stageIn(text.slice(0, m.span.start - m.line.start)), attr: '선발 규모', who: phaseOf(`${/[?？]\s*$/.test(heads[0] ?? '') ? heads[0] : ''} ${pre.split(/→|➜|▶|=>|(?<=[가-힣])[.!]\s/).pop()!}`, m.line.cells?.[0]?.text) }]
      // "60명 모집, 2~5명이 한 팀"의 2~5명은 모집 인원이 아니다
      if (/모집|선착순|정원/.test(around) && !/팀원/.test(around) && !(v.unit === '명' && v.hi !== undefined && v.hi <= 10)) return [{ attr: '모집 인원' }]
      if (/발표자|참석|입장|심사위원|평가단|멘토|시민|안내|나설|나서|나와/.test(around) || /(?:친구|학생|외부|비전공|졸업생|직장인|다른\s*학교)[^,.]{0,10}한\s*팀에/.test(pre)) return []
      // 문답에서는 바로 위 질문이 무엇을 세는지 알려 준다
      if (v.unit === '명' && /팀|개인|참가|혼자|뭉치|뭉쳐|꾸리|꾸려/.test(/[?？]\s*$/.test(heads[0] ?? '') ? `${heads[0]} ${text}` : text) && (v.bound !== undefined || v.hi !== undefined || /팀으로만|구성|이내/.test(text))) return [{ attr: '팀 인원' }]
    }
    return []
  }
  if (v.t === 'money') {
    if (TOTAL.test(before(m, 20) + ' ' + text.slice(0, 14)) || isTotal(text, m.span.start - m.line.start, m.span.end - m.line.start)) return [{ attr: '총 상금' }]
    // 참가비: 그 줄이나 바로 위 제목(문답이면 질문)이 참가비 이야기일 때
    return one(/참가\s*비|등록비|참가\s*비용/.test(before(m, 30) + ' ' + (heads[0] ?? '')) && !/환불|취소|돌려|할인|지원/.test(before(m, 24)) && { attr: '참가비' })
  }
  if (v.t === 'format') {
    if (place.kind === 'data' || place.kind === 'prize' || !['PDF', 'PPT', 'HWP', 'DOC', 'MP4', 'MOV', 'AVI', 'JPG', 'PNG', 'CSV', 'PARQUET', 'XLSX', 'JSON'].includes(v.name)) return []
    if (/^\s*(?:으?로|를|은|는)?\s*(?:바꾸지|변환하지|만들지|내지|올리지)\s*(?:마|않)/.test(after(m))) return []
    // 허용하지 않는다는 말, 둘 중 하나를 고르라는 말은 비교하지 않는다
    if (/(?:허용되지\s*않|불가|깨져|금지|원본(?!(?:파일)?\s*(?:만|으?로만)\s*(?:받|인정|제출|내)))/.test(text) || /(?<!(?:다른|그\s*외의?|이\s*외의?|나머지)\s*형식은[^.]{0,10})제외/.test(text) || /또는|혹은|중\s*(?:하나|택)|PDF\s*[/,]\s*PPT|PPTX?\s*[/,]\s*PDF/i.test(text)) return []
    // "지정 양식(HWP)을 내려받아"의 HWP는 내는 형식이 아니라 받는 양식이다
    if (/(?:양식|서식|템플릿|틀)\s*(?:파일)?\s*[(:：]?\s*$/.test(before(m, 10))) return []
    if (/^\s*(?:파일\s*)?양식을?\s*(?:바탕|기반|활용|사용|참고|다운|에\s*맞)/.test(after(m)) || /제공(?:된|하는|되는)\s*$/.test(before(m, 10))) return []
    if (!/제출|작성|양식|형식|변환|인정|1부|만들어|올려|올리|보내|송부|내보내|저장|받습|받아|받는|받음|끌어|채점/.test(text + ' ' + (m.cell?.col ?? '') + ' ' + (m.line.item ?? ''))) return []
    const just = thingsIn(before(m, 24))
    // "영상 부문은 MP4만 받습니다. 디자인 부문은 JPG로 냅니다."에서 JPG는 영상의 형식이 아니다
    const at = m.span.start - m.line.start, cuts = [0, ...[...text.matchAll(/(?<=[가-힣][.!?])\s+/g)].map((x) => x.index + x[0].length), text.length]
    const own = text.slice(cuts.filter((c) => c <= at).pop() ?? 0, cuts.find((c) => c > at) ?? text.length)
    const t = v.name === 'PPT' ? '발표자료' : just.length ? just[just.length - 1] : thingsIn(own)[0] ?? (/부문|분야|트랙/.test(own) ? undefined : things[0])
    if (t) return [{ stage: links.get(t) ?? stage, thing: t, attr: '파일 형식' }]
    // "제출 파일은 PDF로 변환한 것만"은 모든 제출물에 걸리는 말이다
    return one(/(?:제출|응모|모든|첨부)\s*파일/.test(text) && /만\s|통일|반드시/.test(text + ' ') && { attr: '파일 형식', name: '모든 제출물' })
  }
  return []
}

export function labelByRule(m: Mention, place: Place, links: Map<string, string>): Subject[] {
  return m.value.t === 'when' ? labelWhen(m, place, links) : labelOther(m, place, links)
}

/** 상금을 모두 더한 값을 부르는 말 */
export const TOTAL = /총\s*상금|상금\s*총|상금\s*규모|상금을?\s*(?:모두|전부|다)\s*(?:합|더)|전체\s*상금|(?<!상\s?)상금\s*(?:합계|전체)/
const RANK = '(대상|최우수상?|우수상?|장려상?|금상|은상|동상|특별상|인기상|입선|가작|[1-9]\\s*(?:등|위))'
/** 갈래마다 값이 따로 있는 말. 앞의 이름이 같고 뒤가 다르면 다른 갈래다. */
const GROUPS: [RegExp, string][] = [
  [/개인\s*(?:참가|신청|접수|부문)/, '참가:개인'], [/단체\s*(?:참가|신청|접수|부문)|팀\s*(?:참가|신청|접수)(?!\s*(?:서|기간|마감))/, '참가:단체'],
  [/학생\s*부|청소년\s*부|고등\s*부|대학\s*부|초등\s*부/, '부문:학생'], [/일반\s*부|성인\s*부/, '부문:일반'],
  [/온라인\s*(?:접수|신청|제출)/, '방법:온라인'], [/(?:방문|우편|현장)\s*(?:접수|신청|제출)/, '방법:방문'],
  [/1\s*차\s*(?:모집|접수|신청)/, '모집:1차'], [/(?:2\s*차|추가)\s*(?:모집|접수|신청)/, '모집:2차'],
  [/신규\s*(?:신청|참가|접수)/, '신청:신규'], [/기존\s*(?:참가|신청)|재참가/, '신청:기존'],
  [/(?<![A-Za-z])A\s*(?:트랙|부문|코스|유형)/, '트랙:A'], [/(?<![A-Za-z])B\s*(?:트랙|부문|코스|유형)/, '트랙:B'], [/(?<![A-Za-z])C\s*(?:트랙|부문|코스|유형)/, '트랙:C'],
]
export const groupsOf = (t: string) => GROUPS.filter(([re]) => re.test(t)).map(([, n]) => n)
/** 두 줄이 서로 다른 갈래(개인/단체, 학생부/일반부, 트랙 …)를 말하는가 */
export const otherGroup = (a: string, b: string) => groupsOf(a).some((x) => groupsOf(b).some((y) => x !== y && x.split(':')[0] === y.split(':')[0]) && !groupsOf(b).includes(x))
function groupsIn(f: Mention): string[] {
  const at = f.span.start - f.line.start
  const own: string = f.line.cells ? f.line.text : f.line.text.split(/(?<=[가-힣][.!?])\s+/).reduce((a, s) => (a.end >= 0 ? a : a.pos + s.length >= at ? { ...a, end: 1, s } : { pos: a.pos + s.length + 1, end: -1, s }), { pos: 0, end: -1, s: '' }).s
  const t = [...f.line.path.slice(-2), f.line.item ?? '', own].join(' ')
  const hit = GROUPS.filter(([re]) => re.test(t)).map(([, n]) => n)
  // "대상은 본선 무대에서, 장려상은 따로" 주는 시상은 상마다 날이 다르다
  const prize = f.value.t === 'when' && new RegExp(`^\\s*(?:[-•·○●▪*※□■◦]\\s*)?${RANK}[은는]\\s`).exec(own)
  if (prize) hit.push(`상:${prize[1]}`)
  // 한 문장에 두 갈래가 함께 나오면 어느 쪽 값인지 모른다. 값에 가까운 쪽만 남긴다.
  const kinds = [...new Set(hit.map((h) => h.split(':')[0]))]
  return kinds.flatMap((k) => {
    const hs = hit.filter((h) => h.startsWith(`${k}:`))
    if (hs.length === 1) return hs
    const pre = f.line.text.slice(0, at)
    const last = hs.map((h) => ({ h, p: Math.max(-1, ...[...pre.matchAll(new RegExp(GROUPS.find(([, n]) => n === h)![0].source, 'g'))].map((m) => m.index)) })).sort((a, b) => b.p - a.p)[0]
    return last.p >= 0 ? [last.h] : []
  })
}

export function labelAll(places: Place[], mentions: Mention[]): Fact[] {
  const links = learnLinks(places)
  const byId = new Map(places.map((p) => [p.id, p]))
  const out: Fact[] = []
  for (const m of mentions) for (const s of labelByRule(m, byId.get(m.span.place)!, links)) out.push({ ...m, subject: s, by: 'rule' })
  // 단계를 적지 않은 "합격 여부"는, 공고에 서류 결과가 따로 있으면 그 결과로 본다
  const told = [...new Set(out.filter((f) => f.subject.attr === '결과 발표' && !f.subject.loose).map((f) => f.subject.stage))]
  for (const f of out) if (f.subject.loose && told.length === 1) f.subject = { ...f.subject, stage: told[0], loose: undefined }
  // 발표 평가나 상호평가가 한 단계에만 있으면, 단계를 적지 않은 줄도 그 단계의 이야기다
  for (const re of [/^발표 평가/, /^상호평가/]) {
    const st = [...new Set(out.filter((f) => re.test(f.subject.attr) && f.subject.stage).map((f) => f.subject.stage))]
    if (st.length === 1) for (const f of out) if (re.test(f.subject.attr) && !f.subject.stage) f.subject = { ...f.subject, stage: st[0] }
  }
  // 결과를 한 번만 알리는 공고에서는 "결과 발표"와 "최종 결과 발표"가 같은 날이다
  if (out.every((f) => f.subject.attr !== '결과 발표' || !f.subject.stage || f.subject.stage === '최종')) for (const f of out) if (f.subject.attr === '결과 발표') f.subject = { ...f.subject, stage: '최종' }
  // 신청을 따로 받지 않는 공모전에서는 응모가 곧 제출이다
  const applies = (f: Fact) => /^참가 신청/.test(f.subject.attr)
  const word = (f: Fact) => f.line.text + ' ' + (f.line.item ?? '')
  if (out.some((f) => f.subject.attr === '제출 마감') && !out.some((f) => applies(f) && /신청|등록|모집|지원|참가/.test(word(f)))) for (const f of out) if (applies(f) && /응모|접수|공모|출품/.test(word(f))) f.subject = { ...f.subject, attr: f.subject.attr.replace('참가 신청', '제출') }
  // "작품 접수"가 일정에 있으면 "접수는 9월 10일까지"도 작품을 내는 마감이다
  if (out.some((f) => f.subject.attr === '제출 마감' && f.line.item && WORKS.test(f.line.item) && /접수|응모/.test(f.line.item))) for (const f of out) if (applies(f) && /접수|응모|출품/.test(word(f)) && !/신청/.test(word(f))) f.subject = { ...f.subject, attr: f.subject.attr.replace('참가 신청', '제출') }
  // 리더보드 마감을 문장으로만 적은 공고에서는 "예선: 5/19 ~ 6/6"의 끝이 리더보드 마감이다
  if (out.some((f) => f.subject.thing === '예측 파일' && f.subject.attr === '제출 마감') && !out.some((f) => f.subject.thing === '예측 파일' && f.subject.attr === '제출 시작'))
    for (const f of [...out]) if (f.subject.attr === '행사 끝' && f.subject.stage === '예선' && /^[^가-힣]*예선(?:\s*기간)?[^가-힣]*$/.test(f.subject.name ?? '')) out.push({ ...f, subject: { stage: '예선', thing: '예측 파일', attr: '제출 마감', name: '예선' } })
  // 트랙마다 상이 따로 있으면 한 자리에 같은 상의 수가 여러 번 나온다. 그런 상은 견주지 않는다.
  const listed = (f: Fact) => Boolean(f.line.cells) || /^\s*[-•·○●▪*※□■◦]/.test(f.line.text)
  const many = (f: Fact) => /^(?!수상).+ 팀 수$/.test(f.subject.attr) && listed(f) && out.some((g) => g !== f && g.subject.attr === f.subject.attr && g.span.place === f.span.place && g.line.n !== f.line.n && listed(g))
  for (const f of out.filter(many)) out.splice(out.indexOf(f), 1)
  // 모든 제출물에 걸리는 형식은 제출물마다 적힌 것으로 본다
  const docs = [...new Set(out.filter((f) => f.subject.attr === '파일 형식' && f.subject.thing).map((f) => `${f.subject.stage ?? ''}|${f.subject.thing}`))]
  // "1차(서류) 합격자"라고 적은 공고에서는 서류 결과가 곧 1차 결과다
  const whole = places.map((p) => p.text).join('\n')
  const alias = /(1\s*차|예선|1\s*단계)\s*[(·]?\s*서류/.exec(whole) ?? /서류\s*(?:심사|평가|전형)?\s*\(\s*(1\s*차|예선)/.exec(whole)
  for (const f of out) {
    if (alias && f.subject.attr === '결과 발표' && f.subject.stage === '서류') f.subject = { ...f.subject, stage: alias[1].replace(/\s/g, '') }
    const who = groupsIn(f)
    if (who.length) f.subject = { ...f.subject, who: [...(f.subject.who ?? []), ...who] }
  }
  return out.flatMap((f) => (f.subject.name === '모든 제출물' ? docs.map((d) => ({ ...f, subject: { stage: d.split('|')[0] || undefined, thing: d.split('|')[1], attr: '파일 형식' } })) : [f]))
}

/** 화면에 보일 이름: "4차 발표자료 제출 마감" */
export function nameOf(s: Subject): string {
  if (/^행사/.test(s.attr)) {
    const n = (s.name ?? s.stage ?? '').replace(/\s*[:：]\s*$/, '').replace(/^\s*(?:(?:[-•·○●▪*※□■◦▶]|[가-하]\.|\d{1,2}[.)](?=\s))\s*)+/, '')
    return `${n} ${s.attr.slice(3) === '끝' ? '종료' : '시작'}`.trim()
  }
  return [s.stage, s.thing?.split('·')[0], s.attr].filter(Boolean).join(' ')
}
export type { Line }
