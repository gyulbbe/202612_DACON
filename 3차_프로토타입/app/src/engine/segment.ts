import type { Cell, Line, Place, PlaceKind } from './types.ts'

/** 복사해 온 글의 보이지 않는 글자와 표 구분을 정리한다. 이후의 모든 위치는 정리된 글 기준이다. */
export function clean(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u3164|\u200b|\u200c|\u200d|\ufeff/g, '')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/\n\s*\n*\t\n\s*\n*/g, '\t')
    .replace(/[ ]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

const HEADS: [RegExp, PlaceKind, string][] = [
  [/^대회 ?개요$/, 'overview', '대회 개요'],
  [/^평가 ?기준$/, 'evaluation', '평가 기준'],
  [/^단계별 평가 비율$/, 'ratio', '단계별 평가 비율'],
  [/^규칙\s*\/?\s*가이드라인$|^대회 ?규칙$|^규칙$/, 'rules', '규칙/가이드라인'],
  [/^상세 ?일정$|^일정$/, 'schedule', '상세 일정'],
  [/^상금 및 혜택$|^상금$|^시상 ?내역$/, 'prize', '상금 및 혜택'],
  [/^데이터 ?설명$|^데이터$/, 'data', '데이터 설명'],
  [/^제출 ?폼$|^제출 ?화면$|^제출 ?양식$/, 'form', '제출 폼'],
  [/^공지(사항)?$/, 'notice', '공지사항'],
  [/^동의사항$/, 'etc', '동의사항'],
]

const DATEY = /\d{1,2}\s*[월./]\s*\d{1,2}|\d{1,2}:\d{2}/
const TITLES: RegExp[] = [
  /^\[[^\]]{2,30}\]$/, /^【[^】]{2,30}】$/, /^<[^<>]{2,30}>$/, /^#{1,4}\s+\S/, /^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]\s*[.)]?\s*\S/, /^\d{1,2}[.)]\s*[^\d\s]/, /^[■◆●▶□❍◎★▣◇❏]\s*\S/, /^\p{Extended_Pictographic}\uFE0F?\s*\S/u,
]
const nameOfTitle = (t: string) => t.replace(/^(?:#{1,4}|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]\s*[.)]?|\d{1,2}[.)]|[■◆●▶□❍◎★▣◇❏]|\p{Extended_Pictographic}\uFE0F?)\s*/u, '').replace(/^[[【<]|[\]】>]$/g, '').replace(/\s*[:：]$/, '').trim()
const kindOfTitle = (t: string): PlaceKind => (/상금|시상|포상|혜택/.test(t) ? 'prize' : /심사|평가/.test(t) ? 'evaluation' : /유의|규칙|주의/.test(t) ? 'rules' : 'overview')
/** 공문, 게시판 안내문처럼 형식이 자유로운 글은 가장 바깥 제목을 찾아 나눈다. */
function splitFree(text: string): Place[] {
  const lines = text.split('\n')
  const isTitle = (re: RegExp, l: string) => { const t = l.trim(); return re.test(t) && t.length <= 34 && !/[:：]\s*\S/.test(t) && !DATEY.test(t) && !ENDS.test(t) }
  let best: { re: RegExp; at: number[] } | undefined
  for (const re of TITLES) {
    const at = lines.flatMap((l, i) => (isTitle(re, l) ? [i] : []))
    if (at.length >= 2 && (!best || at[0] < best.at[0])) best = { re, at }
  }
  if (!best) return [{ id: 'p0', kind: 'etc', name: '붙여 넣은 글', text, above: '' }]
  const out: Place[] = []
  const pre = lines.slice(0, best.at[0]).join('\n').trim()
  if (pre) out.push({ id: 'p0', kind: 'overview', name: '머리말', text: pre, head: '', above: '' })
  // 내용 없이 제목만 있는 줄은 다음 제목 위에 붙여 두어 잃어버리지 않는다
  let bare: string[] = []
  best.at.forEach((s, k) => {
    const body = lines.slice(s + 1, best!.at[k + 1] ?? lines.length).join('\n').replace(/^\s*\n|\s+$/g, '')
    const name = nameOfTitle(lines[s].trim())
    if (body) out.push({ id: `p${out.length}`, kind: kindOfTitle(name), name, text: body, head: lines[s], above: [...bare, lines[s]].join('\n') })
    bare = body ? [] : [...bare, lines[s]]
  })
  const last = out[out.length - 1]
  if (bare.length && last) last.text += `\n${bare.join('\n')}`
  return out
}

/** 데이커 공고 화면을 통째로 복사한 글을 자리별로 나눈다. 모르는 글이면 글 안의 제목을 따라 나눈다. */
export function splitPlaces(raw: string): Place[] {
  const text = clean(raw)
  const lines = text.split('\n')
  const marks: { at: number; kind: PlaceKind; name: string }[] = []
  let sawTop = false
  lines.forEach((l, i) => {
    const t = l.trim()
    if (!sawTop && t === '대회 기간') { marks.push({ at: i, kind: 'top', name: '상단 요약' }); sawTop = true; return }
    const h = HEADS.find(([re]) => re.test(t))
    if (!h) return
    // 왼쪽 메뉴처럼 제목만 잇달아 나오는 자리는 건너뛴다
    const next = (lines[i + 1] ?? '').trim()
    if (!next || HEADS.some(([re]) => re.test(next))) return
    marks.push({ at: i, kind: h[1], name: h[2] })
  })
  if (sawTop) {
    const topAt = marks.find((m) => m.kind === 'top')!.at
    for (let i = marks.length - 1; i >= 0; i--) if (marks[i].at < topAt) marks.splice(i, 1)
  }
  if (!text) return []
  // 이름이 두 개도 맞지 않으면 데이커 화면을 복사한 글이 아니다
  if (new Set(marks.map((m) => m.kind)).size < 2) return splitFree(text)
  const out: Place[] = []
  const pre = lines.slice(0, marks[0].at).join('\n').trim()
  // "대회 기간" 위에 메뉴 이름이 줄지어 있으면 화면을 통째로 복사한 것이다. 메뉴는 공고가 아니므로 버린다.
  const menu = sawTop && lines.slice(0, marks[0].at).filter((l) => HEADS.some(([re]) => re.test(l.trim()))).length > 2
  if (pre && !sawTop) out.push({ id: 'p0', kind: 'top', name: '상단 요약', text: pre, above: '' })
  let bare: string[] = pre && sawTop && !menu ? [pre] : []
  marks.forEach((m, k) => {
    const end = marks[k + 1]?.at ?? lines.length, top = m.kind === 'top'
    const body = lines.slice(top ? m.at : m.at + 1, end).join('\n').trim(), own = top ? [] : [lines[m.at]]
    if (!body) { bare.push(...own); return }
    const same = out.find((p) => p.kind === m.kind && p.kind !== 'etc'), above = [...bare, ...own].join('\n')
    bare = []
    if (same) same.text += `\n${above}\n${body}`
    else out.push({ id: `p${out.length}`, kind: m.kind, name: m.name, text: body, above })
  })
  return out
}

const ENDS = /(다|(?<!개)요|(?<=[시하])오|까|죠|함|됨|(?<![다마])음|(?<![게책모])임|것|바람|있음|없음|불가|금지|가능)[.!?)\]]*$/
const BULLET = /^(?:[-•·*▪◦]|🔹|🔸|■|□|▶|▷|◆|◇|●|○|※|⚠️?|★|☆|✅|📌|🎁|🏆|🎯|🥇|🥈|🥉|🏅)\s*/u

const ASK = /^(?:Q\s*\d*\s*[.:)]|질문\s*\d*\s*[:：.)]|문\s*\d*\s*[:：.)])\s*\S/i
function headLevel(t: string, next: string | undefined): number {
  // 문답의 질문 줄은 바로 아래 답의 제목이다
  if (ASK.test(t) && !/[?？]\s+\S/.test(t)) return 5
  if (!t || t.includes('\t') || t.length > 46) return 0
  if (/^\[[^\]]+\]\s*(\([^)]*\))?$/.test(t)) return 1
  if (/^#{1,4}\s/.test(t)) return 1
  if (/^(?:\d{1,2}[.)]|[①-⑩]|[가-하][.)])\s*\S/.test(t) && !ENDS.test(t) && !/[:：]/.test(t) && t.length <= 40) return 2
  if (/^(?:🔹|■|▶|◆|●|📌|🎁|🏆|🎯|🏅)\s*\S/u.test(t) && !ENDS.test(t) && !/[:：]\s*\S/.test(t)) return 3
  // 뒤에 설명이 이어지는 짧은 명사구
  if (next && t.length <= 22 && !ENDS.test(t) && !/[:：,~]|\d{1,2}[/:]\d/.test(t) && !BULLET.test(t) && /^(\S+\s?){1,5}$/.test(t) && (next.length > t.length || /^\s*제출/.test(next))) return 4
  return 0
}

const STATUS = /^(완료|진행중|진행 중|예정|기타|제출|평가|최종|발표)$/

/** 줄마다 상위 제목과 일정 항목 이름, 표의 열 제목을 붙인다. */
export function toLines(place: Place): Line[] {
  const rows = place.text.split('\n')
  const out: Line[] = []
  let pos = 0
  const path: { level: number; text: string }[] = place.head ? [{ level: 0, text: place.name }] : []
  const rank = new Map<number, number>()
  let header: string[] | null = null
  let item: string | undefined
  let expectName = false
  let bodyLeft = 0
  rows.forEach((text, n) => {
    const start = pos, end = pos + text.length
    pos = end + 1
    const t = text.trim()
    const line: Line = { place: place.id, n, start, end, text, path: [] }
    if (place.kind === 'schedule') {
      if (/^#\d+$/.test(t)) { expectName = true; item = undefined; out.push(line); return }
      if (expectName) { item = t; expectName = false; bodyLeft = 3; line.item = item; line.heading = true; out.push(line); return }
      if (STATUS.test(t)) { if (bodyLeft <= 2) item = undefined; out.push(line); return }
      if (item && bodyLeft > 0) { line.item = item; bodyLeft--; line.path = [item]; out.push(line); return }
    }
    if (text.includes('\t')) {
      const cells: Cell[] = []
      let c = start
      const parts = text.split('\t')
      // 첫 줄에 날짜가 있으면 열 제목이 아니라 내용이다
      // "접수 방법 | 대회 누리집에서 온라인으로 접수"처럼 이름과 내용이 짝을 이룬 줄도 마찬가지다
      if (!header && (DATEY.test(text) || (parts.length === 2 && parts[1].trim().length >= 12) || parts.slice(1).some((c) => /\d\s*(?:층|호|명|팀|쪽|장|원|점|%|시|분)(?![가-힣])/.test(c)))) header = []
      const isHead = !header
      for (let i = 0; i < parts.length; i++) {
        cells.push({ start: c, end: c + parts[i].length, text: parts[i], col: isHead ? undefined : header?.[i] })
        c += parts[i].length + 1
      }
      if (isHead) { header = parts.map((p) => p.trim()); line.heading = true }
      line.cells = cells
      line.path = path.map((p) => p.text)
      if (!isHead) line.item = parts[0].trim() || undefined
      out.push(line)
      return
    }
    if (header && t) {
      // 표가 끝났는지: 탭이 없는 짧은 줄 하나는 칸 안의 줄바꿈일 수 있다
      const more = rows.slice(n + 1, n + 3).some((r) => r.includes('\t'))
      if (!more) header = null
    }
    const style = headLevel(t, rows[n + 1]?.trim())
    // 먼저 나온 모양의 제목이 바깥 제목이다. 짧은 명사구 제목은 늘 가장 안쪽으로 둔다.
    if (style && style < 4 && !rank.has(style)) rank.set(style, rank.size + 1)
    const lv = style === 5 ? 10 : style === 4 ? 9 : style ? rank.get(style)! : 0
    if (lv) {
      while (path.length && path[path.length - 1].level >= lv) path.pop()
      path.push({ level: lv, text: t.replace(/^\[|\]$/g, '').replace(BULLET, '').trim() })
      line.heading = true
      line.path = path.slice(0, -1).map((p) => p.text)
    } else line.path = path.map((p) => p.text)
    out.push(line)
  })
  return out
}

/** 줄을 문장으로 나눈다. 날짜의 점("5. 28.")에서는 나누지 않는다. */
export function sentencesOf(l: Line): { text: string; start: number; end: number }[] {
  const out: { text: string; start: number; end: number }[] = []
  const cells = l.cells && !l.heading ? l.cells.map((c) => ({ t: c.text, at: c.start })) : [{ t: l.text, at: l.start }]
  for (const c of cells) {
    let from = 0
    for (const m of [...c.t.matchAll(/(?<=[가-힣][.!?])\s+/g), { index: c.t.length, 0: '' }]) {
      const raw = c.t.slice(from, m.index), lead = /^\s*(?:[-•·○●▪*※□■◦▶]\s*|A\s*[.:]\s*)*/.exec(raw)![0].length
      const text = raw.slice(lead).trimEnd()
      if (text.length > 5) out.push({ text, start: c.at + from + lead, end: c.at + from + lead + text.length })
      from = m.index + m[0].length
    }
  }
  return out
}

/** 줄이 든 구역의 이름. "1)"을 제목으로 잡은 구역이나 머리말 안에 "바. 시상 규모" 같은 바깥 제목이 있으면 그 제목이 구역의 이름이다. */
export function topOf(place: Place, line: Line): string {
  // 제목으로 읽지 못한 "마) 상금 (세금 포함)" 같은 줄을 지나왔으면 앞 제목의 구역이 아니다
  const head = place.text.slice(0, line.end).split('\n').findLast((t) => /^\s*[가-하][.)]\s*\S/.test(t))?.trim()
  const mine = head && (line.path.includes(head) || (line.heading && line.text.trim() === head))
  return mine && (/^(?:머리말|붙여 넣은 글)$/.test(place.name) || /^\s*\d{1,2}\)/.test(place.head ?? '')) ? head : place.name
}
/** 이 줄을 화면에서 가리키는 이름: "규칙/가이드라인 › 4. 최종 발표자료" */
export function whereOf(place: Place, line: Line): string {
  const tail = line.item ?? line.path[line.path.length - 1], top = topOf(place, line)
  return tail && tail !== top ? `${top} › ${tail}` : top
}
