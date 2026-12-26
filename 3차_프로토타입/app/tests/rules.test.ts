import { describe, expect, it } from 'vitest'
import { splitPlaces } from '../src/engine/segment.ts'
import { read, unread } from '../src/engine/read.ts'
import { applyEdits, editsFor, lostIn } from '../src/engine/apply.ts'
import { declare, stanceOf, TOPICS } from '../src/engine/stance.ts'
import { changeLine, draftNotice, draftReply, oddValues } from '../src/engine/notice.ts'
import { findDates, renderLike } from '../src/engine/values.ts'
import { answered, merge, reviewAsk, spotted } from '../src/ai/notice.ts'
import { routeByAi } from '../src/ai/route.ts'
import { openDesk, reduce, view } from '../src/state/desk.ts'
import { hitl } from '../src/data/hitl.ts'
import { virtual } from '../src/data/virtual.ts'
import type { Value, When } from '../src/engine/types.ts'

const open = (t: string) => read(splitPlaces(t))
const found = (t: string) => open(t).findings.filter((f) => f.kind === 'conflict').map((f) => f.title)

/** 만들면서 실제로 틀렸던 것들. 다시 틀리지 않는지 지킨다. */
describe('고친 버그가 되살아나지 않는다', () => {
  it('목록 번호를 날짜로 읽지 않는다: "1. 5월 22일"', () => {
    expect(findDates('1. 5월 22일 토요일').map((f) => f.value)).toEqual([expect.objectContaining({ m: 5, d: 22 })])
  })
  it('날짜만 적힌 줄이 끼어 있어도 시각이 다른 두 줄을 찾는다', () => {
    const t = '참가 신청 마감: 5월 20일 18:00\n안내\n참가 신청은 5월 20일까지 받습니다.\n자주 묻는 질문\n참가 신청은 5월 20일 23:59에 마감합니다.'
    expect(found(t)).toEqual(['참가 신청 마감'])
  })
  it('상금표의 합계를 다시 더해 본다: 대회가 지은 상 이름과 숫자만 적힌 팀 수도 센다', () => {
    const table = (total: string, sum: string) => `상금\n총상금 ${total}\n상\t작품 수\t작품당 상금\n대상\t1점\t300만 원\n우수상\t3점\t80만 원\n시민공감상\t2점\t30만 원\n합계\t6점\t총상금 ${sum}`
    const found = (t: string) => read(splitPlaces(t)).findings.filter((f) => f.title === '총상금')
    expect(found(table('600만 원', '600만 원'))).toHaveLength(0)
    expect(found(table('700만 원', '600만 원'))).toHaveLength(1)
    // 두 곳을 모두 700만 원으로 맞춰도 상마다 더한 값과 다르면 알린다
    expect(found(table('700만 원', '700만 원'))[0].why).toContain('더하면 600만 원')
    expect(found('상금\n총상금 1,500만 원\n상\t팀 수\t팀당 상금\n대상\t1\t500만 원\n최우수상\t2\t250만 원\n우수상\t2\t200만 원\n현장공감상\t1\t100만 원')).toHaveLength(0)
  })
  it('다듬은 문구에서 날짜나 시각이 빠지면 알린다', () => {
    expect(lostIn('제출 기한: 2027년 3월 15일 18:00', '제출 기한: 2027년 3월 15일')).toContain('빠졌습니다')
    expect(lostIn('제출 기한: 2027년 3월 15일 18:00', '기획서는 3월 15일(월) 오후 6시까지 냅니다')).toBeUndefined()
  })
  it('상금 목록의 머리 글자 "다."를 문장 끝으로 보지 않는다', () => {
    const t = '시상 내역\n총상금: 200만 원\n가. 대상: 100만 원\n나. 최우수상: 60만 원\n다. 우수상: 40만 원'
    expect(found(t)).toEqual([])
    expect(found(t.replace('총상금: 200만', '총상금: 250만'))).toHaveLength(1)
  })
  it('고친 줄은 원래 말투를 따른다', () => {
    const v = (hh: number, mm = 0): When => ({ t: 'when', m: 5, d: 21, hh, mm })
    expect(renderLike('5월 20일 오후 6시', v(23, 59), 2027)).toBe('5월 21일 오후 11시 59분')
    expect(renderLike('5. 20.(목) 18:00', v(17), 2027)).toBe('5. 21.(금) 17:00')
    expect(renderLike('5월 20일 낮 12시', v(15), 2027)).toBe('5월 21일 오후 3시')
  })
  it('인원은 줄마다 적힌 모양에 맞춰 바꾼다', () => {
    const r = open('참가 규칙\n팀은 2~4명으로 구성합니다.\n자주 묻는 질문\nQ. 팀은 몇 명까지인가요?\nA. 최대 5명까지 됩니다.')
    const f = r.findings.find((x) => x.title === '팀 인원')!
    const pick = (s: string) => editsFor(r.places, r.facts, f, { type: 'value', value: f.options.find((o) => o.label.includes(s))!.value! }).map((e) => e.lineAfter)
    expect(pick('5')[0]).toContain('2~5명')
    expect(pick('4')[0]).toContain('최대 4명')
    const g = open('참가 규칙\n팀 구성: 2인 이상 5인 이하\n유의 사항\n팀원은 최대 4명까지 등록할 수 있습니다.'), h = g.findings.find((x) => x.title === '팀 인원')!
    expect(editsFor(g.places, g.facts, h, { type: 'value', value: h.options.find((o) => o.label.startsWith('4'))!.value! }).map((e) => e.lineAfter)).toEqual(['팀 구성: 2인 이상 4인 이하'])
  })
})

describe('된다 / 안 된다', () => {
  it('말이 달라도 된다와 안 된다를 읽는다', () => {
    const ai = TOPICS.find((t) => stanceOf(t, '생성형 AI 도구를 자유롭게 사용할 수 있습니다.') !== null)!
    expect(stanceOf(ai, '생성형 AI 도구를 자유롭게 사용할 수 있습니다.')).toBe(true)
    expect(stanceOf(ai, '생성형 AI 사용을 금지합니다.')).toBe(false)
  })
  it('한쪽은 되고 한쪽은 안 되면 찾는다', () => {
    const t = '참가 규칙\n생성형 AI 도구를 자유롭게 사용할 수 있습니다.\n유의 사항\n생성형 AI로 만든 결과물은 심사에서 제외합니다.'
    expect(open(t).findings.some((f) => f.check === '규칙')).toBe(true)
  })
  it('문답은 질문과 답을 이어 한 문장으로 읽는다', () => {
    expect(declare('팀원을 바꿀 수 있나요?', '아니요, 어렵습니다.')).toMatch(/팀원/)
  })
})

describe('AI가 읽은 공고', () => {
  const t = '대회 일정\n결과 발표: 5월 14일\n유의 사항\n축하 전화는 5월 21일에 드립니다.\n기념품은 우산을 드립니다.\n시상\n받으신 분께는 텀블러가 갑니다.'
  const places = splitPlaces(t)
  const rows = reviewAsk(places).user.split('\n')
  const n = (re: RegExp) => 1 + rows.findIndex((r) => re.test(r))
  it('줄마다 번호를 붙여 보내고, 번호로만 답을 받는다', () => {
    expect(rows[0]).toMatch(/^1\. \[/)
    expect(spotted(places, { pairs: [{ a: n(/결과 발표/), b: n(/축하 전화/), what: '결과 발표 날짜' }] })).toHaveLength(1)
  })
  it('없는 번호와 같은 줄끼리 고른 것은 버린다', () => {
    expect(spotted(places, { pairs: [{ a: 1, b: 99, what: '없는 줄' }, { a: 2, b: 2, what: '같은 줄' }] })).toEqual([])
  })
  it('값이 하나씩 다르면 바로 고를 수 있는 값으로 보인다', () => {
    const r = read(places)
    const f = merge(r, spotted(places, { pairs: [{ a: n(/결과 발표/), b: n(/축하 전화/), what: '결과 발표 날짜' }] })).find((x) => x.source === 'ai')!
    expect(f.options.map((o) => o.label).sort()).toEqual([expect.stringContaining('5월 14일'), expect.stringContaining('5월 21일')])
  })
  it('장소처럼 값으로 바꿀 수 없는 두 줄은, 맞는 줄을 고르고 다른 줄을 고쳐 쓰면 맞춰진다', () => {
    const pairs = [{ a: n(/우산/), b: n(/텀블러/), what: '기념품' }]
    let d = { ...openDesk({ ...virtual, id: 'mine', text: t, posts: [] }), ai: { spots: spotted(places, { pairs }), answers: {}, lead: false } }
    const f = view(d).maybe[0]
    expect(f.options.every((o) => !o.value)).toBe(true)
    d = reduce(d, { type: 'decide', id: f.id, made: { d: { type: 'swap', keep: 0, text: '받으신 분께는 우산이 갑니다.' }, label: f.options[0].label } }) as typeof d
    expect(view(d).notice.body).toContain('받으신 분께는 우산이 갑니다.')
    const done = reduce(d, { type: 'apply', at: '오늘' })
    expect(done.places.map((p) => p.text).join('\n')).not.toContain('텀블러')
    expect(view(done).maybe).toEqual([])
  })
  it('규칙이 이미 찾은 두 줄이면 새로 내지 않고, 둘 다 찾았다고 적는다', () => {
    const q = splitPlaces('참가 신청 마감: 5월 20일 18:00\n안내\n참가 신청은 5월 21일 18:00에 마감합니다.')
    const rs = reviewAsk(q).user.split('\n')
    const all = merge(read(q), spotted(q, { pairs: [{ a: 1 + rs.findIndex((x) => /20일/.test(x)), b: 1 + rs.findIndex((x) => /21일/.test(x)), what: '신청 마감' }] })).filter((f) => f.kind === 'conflict')
    expect(all.map((f) => f.source)).toEqual(['both'])
  })
  it('시험을 통과한 모델이면 AI가 고른 것을 앞에, 규칙만 짚은 값은 확인 칸에 둔다', () => {
    const q = '참가 신청 마감: 5월 20일 18:00\n안내\n참가 신청은 5월 21일 18:00에 마감합니다.\n시상\n기념품은 우산을 드립니다.\n받으신 분께는 텀블러가 갑니다.\n5월 20일 금요일에 만나요.'
    const p2 = splitPlaces(q), rs = reviewAsk(p2).user.split('\n'), at = (re: RegExp) => 1 + rs.findIndex((x) => re.test(x))
    const spots = spotted(p2, { pairs: [{ a: at(/우산/), b: at(/텀블러/), what: '기념품' }] })
    const look = (lead: boolean) => view({ ...openDesk({ ...virtual, id: 'mine', text: q, posts: [] }), ai: { spots, answers: {}, lead } })
    expect(look(false).sure.map((f) => f.source)).not.toContain('ai')
    expect(look(false).maybe.map((f) => f.title)).toEqual(['기념품'])
    expect(look(true).sure.map((f) => f.title)).toContain('기념품')
    expect(look(true).maybe.every((f) => f.source === 'rule' && f.check === '값')).toBe(true)
    // 요일처럼 달력으로 확인되는 것은 AI가 고르지 않아도 앞에 남는다
    expect(look(true).sure.some((f) => f.check === '요일')).toBe(true)
  })
  it('맞춘 뒤에는 같은 어긋남을 AI의 옛 답으로 다시 내지 않는다', () => {
    let d = openDesk(hitl)
    const f = view(d).conflicts.find((x) => x.title === '2차 평가 방식')!
    expect(f.source).toBe('both')
    d = reduce(d, { type: 'decide', id: f.id, made: { d: { type: 'value', value: f.options[0].value! }, label: f.options[0].label } })
    d = reduce(d, { type: 'apply', at: '오늘' })
    expect(d.last!.fresh).toEqual([])
    expect(view(d).conflicts.some((x) => /2차 평가/.test(x.title))).toBe(false)
  })
  it('AI의 판정은 그 글이 그대로일 때만 쓴다', () => {
    const q = '참가 자격\n대학생이면 누구나 참가할 수 있습니다.\n제출물\n기획서는 PDF로 냅니다.'
    const d = { ...openDesk({ ...virtual, id: 'mine', text: q, posts: [] }), ai: { spots: [], answers: { Q24: { status: 'absent' as const, line: '' } }, lead: true } }
    expect(view(d).gaps.some((f) => f.bankId === 'Q24')).toBe(true)
    const place = d.places[d.places.length - 1]
    const next = reduce(d, { type: 'rewrite', place: place.id, text: `${place.text}\n참가 증명서는 대회가 끝난 뒤 7일 안에 마이페이지에서 내려받을 수 있습니다.` })
    expect(view(next).gaps.some((f) => f.bankId === 'Q24')).toBe(false)
  })
  it('답이 있다면서 줄을 가리키지 못하면 있다고 치지 않는다', () => {
    const got = answered(places, { answers: [{ q: 'Q01', line: 0, verdict: '있음' }, { q: 'Q22', line: n(/우산/), verdict: '있음' }] })
    expect(got.Q01.status).toBe('vague')
    expect(got.Q22).toEqual({ status: 'answered', line: '기념품은 우산을 드립니다.' })
  })
  it('AI가 목록 맨 앞의 어긋남을 습관처럼 고르면 글과 맞는지 보고 다시 묻는다', async () => {
    const v = view(openDesk({ ...virtual, posts: [] }))
    let n = 0
    const post = virtual.posts.find((p) => p.id === 'v7')!
    const link = await routeByAi(post, v, async (shown) => { n++; return { ask: '휴학생도 참가할 수 있나요?', pick: shown.length ? 'C1' : 'Q17' } as never })
    expect(n).toBe(2)
    expect(link.topic).not.toBe('어긋남')
  })
})

describe('공지와 답변', () => {
  it('정한 값과 바뀐 자리를 그대로 적는다', () => {
    const r = open('참가 신청 마감: 5월 20일 18:00\n안내\n참가 신청은 5월 21일 18:00에 마감합니다.')
    const f = r.findings[0], o = f.options[0]
    const edits = editsFor(r.places, r.facts, f, { type: 'value', value: o.value as Value })
    const n = draftNotice('가온시', [{ findingId: f.id, title: f.title, value: o.label, edits }], '2027년 5월 1일')
    expect(n.title).toBe('[안내] 참가 신청 마감 정정 안내')
    expect(n.body).toContain(o.label)
    expect(read(applyEdits(r.places, edits)).findings).toEqual([])
    expect(draftReply('가온시', { title: f.title, value: o.label })).toContain(o.label)
  })
  it('사람이 다듬은 초안에 옛 값, 없는 값, 다른 일정의 값이 있으면 나눠서 알린다', () => {
    const r = open('참가 신청 마감: 5월 20일 18:00\n결과 발표: 6월 1일\n안내\n참가 신청은 5월 21일 18:00에 마감합니다.')
    const f = r.findings[0], o = f.options.find((x) => x.label.startsWith('5월 20일'))!
    const edits = editsFor(r.places, r.facts, f, { type: 'value', value: o.value as Value })
    const n = draftNotice('가온시', [{ findingId: f.id, title: f.title, value: o.label, edits }], '2027년 5월 1일')
    const check = (t: string) => oddValues(t, { decided: `${o.label}\n${edits.map((e) => e.after).join('\n')}\n2027년 5월 1일`, before: edits.map((e) => e.before).join('\n'), whole: applyEdits(r.places, edits).map((p) => p.text).join('\n'), quoted: edits.map(changeLine) }, 2027)
    // 초안이 일부러 싣는 "바꾸기 전 → 바꾼 뒤" 줄의 옛 값은 알리지 않는다
    expect(check(n.body)).toEqual([])
    expect(check(`${n.body}\n마감은 5월 21일입니다.`)).toEqual([{ raw: '5월 21일', why: 'old' }])
    expect(check(`${n.body}\n마감은 5월 23일입니다.`)).toEqual([{ raw: '5월 23일', why: 'none' }])
    expect(check(`${n.body}\n마감은 6월 1일입니다.`)).toEqual([{ raw: '6월 1일', why: 'other' }])
  })
  it('무엇에 대한 값인지 모르면 비교하지 못했다고 알린다', () => {
    expect(unread(open('유의 사항\n문의는 30분 안에 답합니다.\n참가 신청 마감: 5월 20일 18:00')).length).toBeGreaterThan(0)
  })
})
