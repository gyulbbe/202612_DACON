import type { Format, Mix, Money, Num, Role, Unit, Value, When } from './types.ts'

export interface Found {
  start: number
  end: number
  raw: string
  value: Value
  role?: Role
}

const WD = '월화수목금토일'
const DATE = String.raw`(?:(?<y>20\d{2})\s*(?:년|[.\-/])\s*|[’'‘](?<yy>\d{2})\s*(?:년|[.\-/])\s*)?(?<m>\d{1,2})\s*(?<sep>월(?:\s+(?:첫|둘|셋|넷|다섯|마지막)째?[^\d.,]{0,12})?|[.\-/])\s*(?<d>\d{1,2})(?!\d|\s*월)\s*(?<dl>일)?\.?`
const WEEK = String.raw`(?:\s*\(\s*(?<wd>[${WD}])(?:요일)?\s*\)|\s*(?<wd2>[${WD}])요일)?`
const TIME = String.raw`(?:\s*,?\s*(?:으?로\s*넘어가는\s*|에는?\s+(?=(?:오전|오후|낮|밤|저녁|아침|새벽)?\s*\d{1,2}\s*[시:]))?(?:(?<ap>오전|오후|낮|밤|저녁|아침|새벽)?\s*(?<hh>\d{1,2})\s*(?::\s*(?<mm>\d{2})(?::\d{2})?|시(?:\s*(?<mm2>\d{1,2})\s*분|\s*(?<half>반))?)|(?<word>자정|정오)))?`
const reDate = () => new RegExp(DATE + WEEK + TIME, 'dg')
const reTimeOnly = new RegExp(String.raw`^\s*(?<ap>오전|오후|낮|밤|저녁)?\s*(?<hh>\d{1,2})\s*(?::\s*(?<mm>\d{2})|시(?:\s*(?<mm2>\d{1,2})\s*분)?)`, 'd')
const reDayOnly = new RegExp(String.raw`^\s*(?<d>\d{1,2})\s*(?<dl>일)?(?:\s*\(\s*(?<wd>[${WD}])[^)]*\))`, 'd')

type G = Record<string, string | undefined>

function toWhen(g: G): When | null {
  const m = Number(g.m), d = Number(g.d)
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null
  const w: When = { t: 'when', m, d }
  if (g.y) w.y = Number(g.y)
  else if (g.yy) w.y = 2000 + Number(g.yy)
  if (g.wd ?? g.wd2) w.wd = g.wd ?? g.wd2
  if (g.hh !== undefined) {
    const t = clock(g)
    if (t) { w.hh = t.hh; w.mm = t.mm }
  } else if (g.word) { w.hh = g.word === '정오' ? 12 : 24; w.mm = 0 }
  return w
}

function clock(g: G): { hh: number; mm: number } | null {
  let hh = Number(g.hh)
  const mm = g.half ? 30 : Number(g.mm ?? g.mm2 ?? 0)
  if (hh > 24 || mm > 59) return null
  if ((g.ap === '오후' || g.ap === '저녁' || g.ap === '밤' || g.ap === '낮') && hh < 12) hh += 12
  if (g.ap === '오전' && hh === 12) hh = 0
  return { hh, mm }
}

/** "11.26"이 날짜인지 소수·버전인지 가른다. */
function plausibleDate(text: string, s: number, e: number, g: G): boolean {
  const month = g.sep!.startsWith('월')
  if (g.y || g.yy || month) return !month || g.dl !== undefined
  const before = text.slice(Math.max(0, s - 2), s)
  const after = text.slice(e, e + 3)
  if (/[\d.\-/v:]$/i.test(before) || /^[\d%:]/.test(after)) return false
  if (/^\s*(점|배|명|팀|회|개|만|차|GB|MB|버전)/.test(after)) return false
  if (g.sep === '/') return true
  if (g.sep === '-') return false
  return g.wd !== undefined || g.hh !== undefined || /^\s*[~∼～–-]/.test(after) || /[~∼～]\s*$/.test(before)
}

export function findDates(text: string): Found[] {
  const out: Found[] = []
  for (const m of text.matchAll(reDate())) {
    const g = m.groups as G
    let s = m.index
    let e = s + m[0].length
    const raw0 = m[0].replace(/\s+$/, '')
    e = s + raw0.length
    if (!plausibleDate(text, s, e, g)) continue
    const w = toWhen(g)
    if (!w) continue
    out.push({ start: s, end: e, raw: text.slice(s, e), value: w })
  }
  // "8월의 마지막 날", 앞에서 9월을 말한 뒤의 "말일까지"
  for (const m of text.matchAll(/(\d{1,2})월(?:의)?\s*(?:마지막\s*날|말일)|(?<![가-힣\d])말일(?=까지|에|\s)/g)) {
    const mo = Number(m[1] ?? [...text.slice(0, m.index).matchAll(/(\d{1,2})월/g)].pop()?.[1] ?? 0)
    if (mo >= 1 && mo <= 12 && !out.some((x) => m.index < x.end && x.start < m.index + m[0].length)) out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], value: { t: 'when', m: mo, d: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1] } })
  }
  out.sort((a, b) => a.start - b.start)
  // 범위(A ~ B)를 시작·끝으로 나눈다. B에 날짜가 없으면 A에서 이어받는다.
  const done: Found[] = []
  for (let i = 0; i < out.length; i++) {
    const a = out[i]
    const b = out[i + 1]
    const gap = text.slice(a.end, b ? b.start : a.end + 40)
    if (b && /^\s*(?:\([^)]*\)\s*)?(?:부터\s*)?[~∼～–-]\s*$/.test(gap)) {
      const av = a.value as When, bv = b.value as When
      if (bv.y === undefined && av.y !== undefined) bv.y = bv.m < av.m ? av.y + 1 : av.y
      a.role = 'start'; b.role = 'end'
      done.push(a, b); i++
      continue
    }
    const tail = /^\s*(?:부터\s*)?[~∼～]/.exec(text.slice(a.end))
    if (tail) {
      const from = a.end + tail[0].length
      const rest = text.slice(from)
      const av = a.value as When
      const t = reTimeOnly.exec(rest)
      const d = reDayOnly.exec(rest)
      if (d) {
        a.role = 'start'
        const lead = /^\s*/.exec(rest)![0].length
        const s = from + lead, e = from + d[0].length
        const wds = d[0].match(new RegExp(`[${WD}]`, 'g')) ?? []
        done.push(a, { start: s, end: e, raw: text.slice(s, e), role: 'end', value: { t: 'when', y: av.y, m: av.m, d: Number(d.groups!.d), wd: wds[wds.length - 1] } })
        continue
      }
      if (t) {
        a.role = 'start'
        const c = clock(t.groups as G)
        if (c && !t.groups!.ap && av.hh !== undefined && c.hh < av.hh && c.hh < 12 && /오후|낮|저녁|밤/.test(a.raw)) c.hh += 12
        const lead = /^\s*/.exec(rest)![0].length
        const s = from + lead, e = from + t[0].length
        if (c) done.push(a, { start: s, end: e, raw: text.slice(s, e), role: 'end', value: { t: 'when', y: av.y, m: av.m, d: av.d, hh: c.hh, mm: c.mm } })
        else done.push(a)
        continue
      }
      a.role = 'start'
      done.push(a)
      continue
    }
    // "8월 2일부터 8일까지"의 끝은 같은 달이다
    const upto = new RegExp(String.raw`^\s*부터\s*(?<d>\d{1,2})\s*일\s*(?:\(?(?<wd>[${WD}])(?:요일)?\)?)?(?:\s*(?<ap>오전|오후|낮|밤|저녁)?\s*(?<hh>\d{1,2})\s*시)?(?=\s*까지)`).exec(text.slice(a.end))
    if (upto) {
      const g = upto.groups as G, av = a.value as When, c = g.hh === undefined ? null : clock(g)
      const s = a.end + upto[0].search(/\d/), e = a.end + upto[0].length
      a.role = 'start'
      done.push(a, { start: s, end: e, raw: text.slice(s, e), role: 'end', value: { t: 'when', y: av.y, m: av.m, d: Number(g.d), ...(g.wd ? { wd: g.wd } : {}), ...(c ?? {}) } })
      continue
    }
    const pre = text.slice(Math.max(0, a.start - 4), a.start)
    const post = text.slice(a.end, a.end + 8)
    // "6시까지", "6시에 닫힙니다", "6시가 지나면", "6시를 넘겨"는 모두 끝나는 때를 말한다
    if (/[~∼～]\s*$/.test(pre) || /^\s*(?:까지|마감|전까지|이전)/.test(post) || /^\s*(?:[이가을를]|에|으?로)?\s*(?:[가-힣]+(?:이|가|은|는|을|를)\s*)?(?:자동으로\s*)?(?:되면\s*)?(?:자동으로\s*)?(?:사라지|사라집|지나|지난|넘기|넘겨|넘으면|닫히|닫힙|닫습|닫는|잠기|잠깁|잠급|마감|끝나|끝납|종료|마칩|마칠)/.test(text.slice(a.end, a.end + 30))) a.role = 'end'
    else if (/^\s*(부터|이후|시작)/.test(post)) a.role = 'start'
    // 표에서 "시작 3/2(화)", "마감 3/19(금)"처럼 앞에 적은 말
    else if (/(?:^|\s)(?:시작|개시)(?:일)?\s*[:：]?\s*$/.test(text.slice(Math.max(0, a.start - 8), a.start))) a.role = 'start'
    else if (/(?:^|\s)(?:마감|종료)(?:일)?\s*[:：]?\s*$/.test(text.slice(Math.max(0, a.start - 8), a.start))) a.role = 'end'
    done.push(a)
  }
  return done
}

const UNITS: [RegExp, Unit][] = [
  [/(\d{1,3})(?:\s*[~∼～-]\s*(\d{1,3}))?\s*(?:페이지|쪽|(?:장|매)(?=\s*(?:이내|이하|내외|분량|미만|이상|안팎|까지|입니다|을|이|의|\s|$|[).,]))|p(?:age)?s?(?![a-z]))/gi, '쪽'],
  [/(\d{1,5}(?:\.\d+)?)\s*(MB|GB)(?![a-z])/gi, 'MB'],
  [/(\d{1,3})(?:\s*[~∼～-]\s*(\d{1,3}))?\s*(?:개\s*)?팀/g, '팀'],
  [/(\d{1,4})(?:\s*[~∼～-]\s*(\d{1,4}))?\s*(?:명|인(?=\s*(?:이내|이하|팀|까지|으로|\)|,|$|\s)))/g, '명'],
  [/(\d{1,3}(?:\.\d+)?)\s*(?:%|퍼센트|프로(?![가-힣])|할(?![인당때수일]))/g, '%'],
  [/(?<!시\s?)(\d{1,3})(?:\s*[~∼～-]\s*(\d{1,3}))?\s*분(?![야류기석포산])/g, '분'],
  [/(?<!제\s?)(?<!\d)(\d{1,3})\s*(?:회|표|번)(?![사의차원째호])/g, '회'],
  [/(?<!\d)(\d{1,2})\s*년(?=\s*(?:이내|이하|미만|이상|초과|을\s*넘|이\s*(?:안|지나|넘)|까지))/g, '년'],
  [/(?<!\d)(\d{1,2})\s*세(?=\s*(?:이상|이하|미만|초과|까지|부터))/g, '세'],
]
const COUNT: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 하나: 1, 둘: 2, 셋: 3, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9 }
const TENS: Record<string, number> = { 열: 10, 스물: 20, 스무: 20, 서른: 30, 마흔: 40, 쉰: 50 }
/** 우리말로 적은 수: 두, 열다섯, 스물네, 스무 */
export const KO = String.raw`(?:열|스물|서른|마흔|쉰)?(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉)|열|스무|서른|마흔|쉰`
export function koNum(t: string): number {
  const ten = Object.keys(TENS).find((k) => t.startsWith(k))
  return (ten ? TENS[ten] : 0) + (COUNT[ten ? t.slice(ten.length) : t] ?? 0)
}
/** 기간의 길이: 하루, 사흘, 48시간 */
const DAYS: Record<string, number> = { 하루: 1, 이틀: 2, 사흘: 3, 나흘: 4, 닷새: 5, 엿새: 6, 이레: 7, 일주일: 7, 열흘: 10, 보름: 15 }

export function findNumbers(text: string): Found[] {
  const out: Found[] = []
  const span = /(?:최소\s*)?(?<![\d.])(\d{1,2})\s*(명|인)\s*(?:이상|에서|부터)?\s*(?:[~∼～,·-]\s*)?(?:최대\s*)?(\d{1,2})\s*(?:명|인)(?=\s*(?:이하|이내|까지|으로|입니다|이에요|예요|사이|$|[.),]))/g
  for (const m of text.matchAll(span))
    out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], value: { t: 'num', n: Number(m[1]), hi: Number(m[3]), unit: '명' } })
  // "만 19세 ~ 39세", "19~34세"는 가장 적은 나이와 가장 많은 나이다
  for (const m of text.matchAll(/(?<![\d.])(\d{1,2})\s*세?\s*[~∼～-]\s*만?\s*(\d{1,2})\s*세/g)) {
    const s = m.index, e = s + m[0].length, k = m[0].lastIndexOf(m[2])
    out.push({ start: s, end: s + m[1].length, raw: m[1], value: { t: 'num', n: Number(m[1]), unit: '세', bound: 'min' } })
    out.push({ start: s + k, end: e, raw: text.slice(s + k, e), value: { t: 'num', n: Number(m[2]), unit: '세', bound: 'max' } })
  }
  // "두 명에서 네 명 사이"
  for (const m of text.matchAll(new RegExp(String.raw`(?<![가-힣])(${KO})\s*(명|팀)\s*(?:에서|부터|이상|~)\s*(?:최대\s*)?(${KO})\s*(?:명|팀)`, 'g')))
    out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], value: { t: 'num', n: koNum(m[1]), hi: koNum(m[3]), unit: m[2] === '팀' ? '팀' : '명' } })
  const taken = [...out]
  for (const m of text.matchAll(/(?<![가-힣\d])(?:(하루|이틀|사흘|나흘|닷새|엿새|이레|일주일|열흘|보름)(?=\s*(?:간|동안|내내))|(\d{1,3})\s*시간(?=\s*(?:동안|간|뒤|후))|(\d{1,2})\s*일(?=\s*(?:간|동안)))/g)) {
    const n = m[1] ? DAYS[m[1]] : m[2] ? Number(m[2]) / 24 : Number(m[3])
    out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], value: { t: 'num', n, unit: '일' } })
  }
  for (const [re, unit] of UNITS) {
    for (const m of text.matchAll(re)) {
      const s = m.index, e = s + m[0].length
      if (/[\d.,:]$/.test(text.slice(Math.max(0, s - 1), s))) continue
      if (taken.some((t) => s < t.end && t.start < e)) continue
      // "1인 참가"는 사람 수가 아니라 혼자 참가한다는 말이다
      if (/^1\s*인$/.test(m[0].trim()) && /^\s*(?:참가|참여|응모|\d*표)/.test(text.slice(e, e + 6))) continue
      let n = Number(m[1])
      const v: Num = { t: 'num', n, unit }
      if (unit === 'MB') { if (/gb/i.test(m[2])) n *= 1024; v.n = n }
      else if (/할$/.test(m[0])) v.n = n * 10
      else if (m[2]) v.hi = Number(m[2])
      const pre = /[^,.;:(\n]{0,14}$/.exec(text.slice(0, s))![0]
      const post = text.slice(e, e + 8)
      if (/^\s*(이내|이하|미만|까지|안쪽|안으로|안에|이?\s*(?:상한|한도)|[을를이]?\s?(?:넘지|넘기지|초과하지|초과할\s*수\s*없))/.test(post) || /^\s*[을를]?\s*(?:넘|초과)[^.,]{0,6}(?:수\s*없|안\s*[돼되됩]|않|금지)/.test(text.slice(e, e + 20)) || /최대/.test(pre)) v.bound = 'max'
      else if (/^\s*(이상|초과)/.test(post) || /최소/.test(pre)) v.bound = 'min'
      else if (/^\s*(내외|정도|안팎)/.test(post) || /약\s*$/.test(pre)) v.bound = 'about'
      if (/^\s*[을를이가]?\s*(?:넘는|넘으면|넘긴|넘을\s*경우|초과하는|초과하면|초과한|초과\s*시)[^.]{0,30}(?:않|없|제외|실격|위반|감점|못|안\s)/.test(text.slice(e, e + 44))) v.bound = 'max'
      // "2명으로도", "2명부터"는 가장 적은 수를 말한다
      if (v.bound === undefined && v.hi === undefined && /^\s*(?:으로도|부터)/.test(post)) v.bound = 'min'
      out.push({ start: s, end: e, raw: m[0], value: v })
    }
  }
  // 초로 적은 길이는 분으로 바꿔 견준다: "60초 이상 180초 이내" → 1~3분
  for (const m of text.matchAll(/(?:(\d{1,4})\s*초\s*(?:이상|부터)?\s*[~∼～,-]?\s*)?(\d{1,4})\s*초(?=\s*(?:이내|이하|까지|미만))/g)) {
    const hi = Number(m[2]) / 60, lo = m[1] ? Number(m[1]) / 60 : undefined
    out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], value: lo ? { t: 'num', n: lo, hi, unit: '분' } : { t: 'num', n: hi, unit: '분', bound: 'max' } })
  }
  // "넷까지", "둘이서"처럼 세는 말 없이 사람 수만 적은 것
  for (const m of text.matchAll(/(?<![가-힣])(둘|셋|넷|다섯|여섯|일곱|여덟|아홉)(?=까지|\s*이내|\s*이하|이서)/g)) out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], value: { t: 'num', n: COUNT[m[1]], unit: '명', bound: /^이서/.test(text.slice(m.index + m[0].length)) ? undefined : 'max' } })
  for (const m of text.matchAll(new RegExp(String.raw`(?<![가-힣])(${KO})\s*(명|팀|번|차례|사람|쪽|장(?=\s*(?:이내|이하|까지|안팎|을\s*넘)))(?![의째])`, 'g'))) {
    const s = m.index, e = s + m[0].length
    if (taken.some((t) => s < t.end && t.start < e) || out.some((t) => s < t.end && t.start < e)) continue
    if (m[1] === '한' && /^\s*(?:[은이의당에]|씩|마다|한테)/.test(text.slice(e, e + 4))) continue
    const v: Num = { t: 'num', n: koNum(m[1]), unit: m[2] === '번' || m[2] === '차례' ? '회' : m[2] === '팀' ? '팀' : m[2] === '쪽' || m[2] === '장' ? '쪽' : '명' }
    const pre = text.slice(Math.max(0, s - 8), s), post = text.slice(e, e + 8)
    if (/^\s*(이내|이하|까지|안쪽|안으로|안에|이?\s*(?:상한|한도))/.test(post) || /최대/.test(pre) || /^\s*[을를이가]?\s*(?:넘|초과)[^.,]{0,6}(?:수\s*없|안\s*[돼되됩]|않|금지|지)/.test(text.slice(e, e + 20))) v.bound = 'max'
    else if (/^\s*(이상|부터|으로도)/.test(post) || /최소/.test(pre)) v.bound = 'min'
    out.push({ start: s, end: e, raw: m[0], value: v })
  }
  return out.sort((a, b) => a.start - b.start)
}

const WON: Record<string, number> = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 }
export function findMoney(text: string): Found[] {
  const out: Found[] = []
  // "1억 2,000만 원", "천만 원", "오백만 원"
  const put = (m: RegExpMatchArray, won: number) => { if (won) out.push({ start: m.index!, end: m.index! + m[0].length, raw: m[0], value: { t: 'money', won } }) }
  for (const m of text.matchAll(/(\d+)\s*억\s*([\d,]+)\s*만\s*원/g)) put(m, Number(m[1]) * 1e8 + Number(m[2].replace(/,/g, '')) * 1e4)
  for (const m of text.matchAll(/(?<![가-힣\d]|\d\s)(?:([일이삼사오육칠팔구])?천\s?)?(?:([일이삼사오육칠팔구])?백\s?)?(?:([일이삼사오육칠팔구])?십\s?)?만\s*원/g)) {
    const d = (x?: string) => (x ? '일이삼사오육칠팔구'.indexOf(x) + 1 : 1)
    put(m, ((m[0].includes('천') ? d(m[1]) * 1000 : 0) + (m[0].includes('백') ? d(m[2]) * 100 : 0) + (m[0].includes('십') ? d(m[3]) * 10 : 0) || 1) * 1e4)
  }
  for (const m of text.matchAll(/([\d,]+(?:\.\d+)?)\s*(억|천만|백만|만|천)?\s*원/g)) {
    if (out.some((x) => m.index < x.end && x.start < m.index + m[0].length)) continue
    const won = Number(m[1].replace(/,/g, '')) * (m[2] ? WON[m[2]] : 1)
    if (!won) continue
    const v: Money = { t: 'money', won }
    out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], value: v })
  }
  return out
}

const FORMATS: [RegExp, string][] = [
  [/\bPDF\b|피디에프/gi, 'PDF'],
  [/\bPPTX?\b|파워포인트/gi, 'PPT'],
  [/\bHWPX?\b|한글\s*파일/gi, 'HWP'],
  [/\bDOCX?\b|워드\s*파일/gi, 'DOC'],
  [/\bZIP\b/gi, 'ZIP'],
  [/\bMP4\b/gi, 'MP4'],
  [/\bMOV\b/gi, 'MOV'],
  [/\bAVI\b/gi, 'AVI'],
  [/\bJPE?G\b/gi, 'JPG'],
  [/\bPNG\b/gi, 'PNG'],
  [/\bCSV\b/gi, 'CSV'],
  [/\bPARQUET\b/gi, 'PARQUET'],
  [/\bXLSX?\b|엑셀\s*파일/gi, 'XLSX'],
  [/\bJSONL?\b/gi, 'JSON'],
  [/유튜브|\bYou\s?Tube\b/gi, 'YouTube'],
  [/깃\s?허브|\bGit\s?Hub\b/gi, 'GitHub'],
  [/\bURL\b|배포\s*링크/gi, 'URL'],
]
export function findFormats(text: string): Found[] {
  const out: Found[] = []
  for (const [re, name] of FORMATS)
    for (const m of text.matchAll(re)) {
      const v: Format = { t: 'format', name }
      out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], value: v })
    }
  return out
}

/** 한 줄에서 비교할 수 있는 값을 모두 찾는다. 날짜와 겹치는 숫자는 버린다. */
export function findValues(text: string): Found[] {
  const dates = findDates(text)
  const rest = [...findMoney(text), ...findNumbers(text), ...findFormats(text)]
    .filter((f) => !dates.some((d) => f.start < d.end && d.start < f.end))
  return [...dates, ...rest].sort((a, b) => a.start - b.start || b.end - a.end)
}

// ── 비교 ──────────────────────────────────────────────

const DAY = 86_400_000
export function whenKey(w: When, year: number): number {
  let y = w.y ?? year, hh = w.hh ?? 0
  const base = Date.UTC(y, w.m - 1, w.d)
  if (hh === 24) return base + DAY
  return base + (hh * 60 + (w.mm ?? 0)) * 60_000
}
export const dayOf = (w: When, year: number) => Date.UTC(w.y ?? year, w.m - 1, w.d)
export const hasTime = (w: When) => w.hh !== undefined

/** 두 값이 같은가. 더 자세히 적힌 쪽은 덜 자세한 쪽과 모순으로 보지 않는다. */
export function sameValue(a: Value, b: Value, year: number): boolean {
  if (a.t !== b.t) return false
  if (a.t === 'when' && b.t === 'when') {
    if (hasTime(a) && hasTime(b)) {
      // 09:59와 10:00처럼 1분 차이는 같은 마감을 다르게 적은 것으로 본다
      return Math.abs(whenKey(a, year) - whenKey(b, year)) <= 60_000
    }
    const da = dayOf(a, year), db = dayOf(b, year)
    if (da === db) return true
    // 날짜만 적힌 "28일까지"와 "29일 00:00"
    if (!hasTime(a) && b.hh === 0 && b.mm === 0) return db - da === DAY
    if (!hasTime(b) && a.hh === 0 && a.mm === 0) return da - db === DAY
    return false
  }
  if (a.t === 'num' && b.t === 'num') {
    // 1인 팀 대회에서는 '12명'과 '12팀'이 같은 말이다
    const people = (u: string) => u === '명' || u === '팀'
    if (a.unit !== b.unit && !(people(a.unit) && people(b.unit))) return false
    const lo1 = a.n, hi1 = a.hi ?? a.n, lo2 = b.n, hi2 = b.hi ?? b.n
    // 한쪽은 최소만, 다른 쪽은 최대만 말하면 함께 맞을 수 있다
    if (a.hi === undefined && b.hi === undefined && ((a.bound === 'max' && b.bound === 'min' && b.n <= a.n) || (a.bound === 'min' && b.bound === 'max' && a.n <= b.n))) return true
    if (a.bound === 'max' && a.hi === undefined && hi2 === a.n) return true
    if (b.bound === 'max' && b.hi === undefined && hi1 === b.n) return true
    if (a.bound === 'min' && a.hi === undefined && lo2 === a.n) return true
    if (b.bound === 'min' && b.hi === undefined && lo1 === b.n) return true
    return lo1 === lo2 && hi1 === hi2
  }
  if (a.t === 'money' && b.t === 'money') return a.won === b.won
  if (a.t === 'format' && b.t === 'format') return a.name === b.name
  if (a.t === 'mix' && b.t === 'mix') {
    // 비율이 안 적힌 쪽은 평가하는 사람만 맞으면 같은 것으로 본다
    if (a.parts.length !== b.parts.length) return false
    return a.parts.every((p) => b.parts.some((q) => q.who === p.who && (p.pct === undefined || q.pct === undefined || p.pct === q.pct)))
  }
  if (a.t === 'range' && b.t === 'range') return sameValue(a.from, b.from, year) && sameValue(a.to, b.to, year)
  if (a.t === 'stance' && b.t === 'stance') return a.topic === b.topic && a.yes === b.yes
  if (a.t === 'text' && b.t === 'text') return a.text.replace(/\s/g, '') === b.text.replace(/\s/g, '')
  if (a.t === 'items' && b.t === 'items') return a.names.length === b.names.length && a.names.every((n) => b.names.includes(n))
  return false
}

export function weekdayOf(w: When, year: number): string {
  return '일월화수목금토'[new Date(dayOf(w, year)).getUTCDay()]
}

const p2 = (n: number) => String(n).padStart(2, '0')
/** 사람이 읽는 표기 */
export function show(v: Value, year?: number): string {
  if (v.t === 'when') {
    const y = v.y ?? year
    const wd = y ? `(${weekdayOf(v, y)})` : ''
    return `${v.m}월 ${v.d}일${wd}${v.hh !== undefined ? ` ${p2(v.hh)}:${p2(v.mm ?? 0)}` : ''}`
  }
  if (v.t === 'num') {
    const n = v.hi !== undefined ? `${v.n}~${v.hi}` : `${v.n}`
    const u = v.unit === '%' ? '%' : v.unit === 'MB' ? 'MB' : v.unit
    const b = v.bound === 'max' ? ' 이내' : v.bound === 'min' ? ' 이상' : v.bound === 'about' ? ' 내외' : ''
    return `${n}${u}${b}`
  }
  if (v.t === 'money') {
    if (v.won % 1e4 === 0) return `${(v.won / 1e4).toLocaleString('ko-KR')}만 원`
    return `${v.won.toLocaleString('ko-KR')}원`
  }
  if (v.t === 'mix') return mixText(v)
  if (v.t === 'range') return `${show(v.from, year)} ~ ${show(v.to, year)}`
  if (v.t === 'items') return v.names.join(' · ')
  if (v.t === 'text') return v.text
  if (v.t === 'stance') return v.label
  return v.name
}

export const mixText = (v: Mix) => v.parts.map((p) => (p.pct === undefined ? p.who : `${p.who} ${p.pct}%`)).join(' + ')

/** 시각을 말로 적는다. "오후 12시"는 낮인지 밤인지 헷갈리므로 밤 12시는 24시나 자정으로, 그날이 시작하는 때는 "오전 0시"로 적는다. */
const sayHour = ({ hh: h = 0, mm }: When) => `${h === 24 ? 24 : `${h === 12 ? '낮' : h > 12 ? '오후' : '오전'} ${h % 12 || h}`}시${mm ? ` ${mm}분` : ''}`
const sayTime = (w: When) => (w.mm ? sayHour(w) : w.hh === 12 ? '정오' : w.hh === 24 ? '자정' : sayHour(w))

/**
 * 원문에 적힌 모양을 그대로 두고 값만 바꾼다.
 * "2027년 1월 23일 10:00" → "2027년 1월 27일 10:00", "1/23 10:00" → "1/27 10:00"
 */
export function renderLike(raw: string, next: Value, year: number): string {
  if (next.t === 'when') {
    const m = reDate().exec(raw)
    if (m?.groups && m.indices?.groups) {
      const g = m.groups as G
      const ix = m.indices.groups as Record<string, [number, number] | undefined>
      const edits: [number, number, string][] = []
      // 08.07처럼 0을 채워 적었는지는 날짜 부분만 보고 판단한다
      const padded = /^0/.test(g.m!) || /^0/.test(g.d!) || (g.y !== undefined && g.sep === '.' && g.m!.length === 2)
      const pad = (old: string, n: number) => (padded && old.length === 2 ? p2(n) : String(n))
      if (g.y && ix.y) edits.push([...ix.y, String(next.y ?? year)])
      if (g.yy && ix.yy) edits.push([...ix.yy, p2((next.y ?? year) % 100)])
      edits.push([...ix.m!, pad(g.m!, next.m)])
      edits.push([...ix.d!, pad(g.d!, next.d)])
      if (g.wd && ix.wd) edits.push([...ix.wd, weekdayOf(next, year)])
      if (g.wd2 && ix.wd2) edits.push([...ix.wd2, weekdayOf(next, year)])
      const was = clock(g)
      // 시각이 그대로면 "밤 11시 59분" 같은 말도 그대로 둔다
      if (g.hh !== undefined && ix.hh && next.hh !== undefined && !(was && was.hh === next.hh && (was.mm ?? 0) === (next.mm ?? 0))) {
        const ap = g.ap, si = raw.indexOf('시', ix.hh[1]), minute = ix.mm2 ? raw.indexOf('분', ix.mm2[1]) + 1 : 0
        let hh = next.hh
        if (ap && ix.ap && hh === 24) edits.push([ix.ap[0], Math.max(ix.hh[1], si + 1, minute, ix.mm?.[1] ?? 0, ix.half?.[1] ?? 0), '자정'])
        else {
          if (ap && ix.ap) {
            edits.push([...ix.ap, hh === 12 ? '낮' : hh > 12 ? '오후' : '오전'])
            hh = hh % 12 || hh
          }
          edits.push([...ix.hh, g.hh.startsWith('0') || g.mm !== undefined && !ap ? p2(hh) : String(hh)])
          // "오후 6시"에 분이 새로 필요하면 덧붙이고, "반"은 분으로 바꾼다
          if (g.half && ix.half && next.mm !== 30) edits.push(next.mm ? [...ix.half, `${next.mm}분`] : [si + 1, ix.half[1], ''])
          else if (g.mm === undefined && g.mm2 === undefined && !g.half && next.mm && si >= 0) edits.push([si + 1, si + 1, ` ${next.mm}분`])
          if (g.mm !== undefined && ix.mm) edits.push([...ix.mm, p2(next.mm ?? 0)])
          else if (g.mm2 !== undefined && ix.mm2) edits.push(next.mm || si < 0 ? [...ix.mm2, String(next.mm ?? 0)] : [si + 1, minute, ''])
        }
      }
      if (g.word && ix.word && next.hh !== undefined && ((g.word === '정오' ? 12 : 24) !== next.hh || next.mm)) edits.push([...ix.word, sayTime(next)])
      let out = raw
      for (const [s, e, t] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + t + out.slice(e)
      return out
    }
    // "11.26 ~ 27(목·금)"처럼 끝에 날만 적힌 경우: 월까지 바뀌면 월도 적는다
    if (/^\d{1,2}\s*일?\s*\([월화수목금토일]/.test(raw)) return `${next.m}.${next.d}(${weekdayOf(next, year)})`
    // "접수 마감일 오후 5시", "일요일 정오"처럼 날짜 없이 말한 시각: 말은 두고 시각만 바꾼다
    const said = /^(.*?마감일(?:인|의)?\s*|[월화수목금토일]요일\s*)(?:(?:오전|오후|낮|밤|저녁)?\s*\d{1,2}시(?:\s*\d{1,2}\s*분|\s*반)?|정오|자정)$/.exec(raw)
    if (said && next.hh === undefined && /마감일/.test(said[1])) return raw
    if (said && next.hh !== undefined && (/마감일/.test(said[1]) || said[1].startsWith(weekdayOf(next, year)))) return said[1] + sayTime(next)
    // 범위의 끝에 시각만 적힌 경우
    const t = reTimeOnly.exec(raw)
    if (t && next.hh !== undefined) {
      return /시/.test(raw) ? sayHour(next) : `${p2(next.hh)}:${p2(next.mm ?? 0)}`
    }
    return show(next, year)
  }
  if (next.t === 'num') {
    const n = next.hi !== undefined ? `${next.n}~${next.hi}` : String(next.n)
    if (!/\d/.test(raw)) return `${n}${next.unit === '회' ? '번' : next.unit}`
    // 초로 적힌 길이, "3명에서 5명"처럼 두 수로 적힌 범위
    if (/초/.test(raw) && next.unit === '분') return next.hi !== undefined ? `${Math.round(next.n * 60)}초 이상 ${Math.round(next.hi * 60)}초` : `${Math.round(next.n * 60)}초`
    // 사이에 적힌 말은 그대로 두고 두 수만 바꾼다: "2인 이상 5인" → "2인 이상 4인"
    if (/\d\s*(?:명|인)[^\d]*\d/.test(raw)) return next.hi !== undefined ? raw.replace(/\d+([^\d]+)\d+/, (_, mid: string) => `${next.n}${mid}${next.hi}`) : `${n}명`
    return raw.replace(/\d+(?:\.\d+)?(?:\s*[~∼～-]\s*\d+)?/, n)
  }
  if (next.t === 'money') {
    const m = /([\d,]+(?:\.\d+)?)(\s*)(억|천만|백만|만|천)?/.exec(raw)
    if (m) {
      const unit = m[3] ? WON[m[3]] : 1
      if (next.won % unit === 0) return raw.replace(m[1], (next.won / unit).toLocaleString('ko-KR'))
    }
    return show(next)
  }
  if (next.t === 'mix') return mixText(next)
  if (next.t === 'range') return show(next, year)
  if (next.t === 'items') return next.names.join('·')
  if (next.t === 'text') return next.text
  if (next.t === 'stance') return next.label
  return next.name
}
