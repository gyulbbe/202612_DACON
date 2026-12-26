import { describe, expect, it } from 'vitest'
import { oddRewrite } from '../src/engine/apply.ts'
import { drafted, reviewAsk, spotted, toRedraft } from '../src/ai/notice.ts'
import { splitPlaces } from '../src/engine/segment.ts'
import { openDesk, reduce, view } from '../src/state/desk.ts'
import type { Desk } from '../src/state/desk.ts'
import { draft, virtual } from '../src/data/virtual.ts'
import type { Redrafted } from '../src/ai/tasks.ts'

const text = '유의 사항\n장소: 가온시청 별관\n발표장에는 팀마다 대표 한 사람만 들어올 수 있습니다.\n시상\n시상은 가온시청 본관에서 하며, 2시까지 와 주세요.\n본선 발표에는 팀원 모두가 참석해야 합니다.\n일정\n본선에는 팀원 모두 신분증을 가져옵니다.'
const places = splitPlaces(text), rows = reviewAsk(places).user.split('\n')
const n = (re: RegExp) => 1 + rows.findIndex((r) => re.test(r))
const one = n(/대표 한 사람/), all = n(/모두가 참석/), id = n(/신분증/)
const spots = spotted(places, { pairs: [{ a: one, b: all, what: '본선 참석 인원' }] })
const fixes = (over: Partial<Redrafted['fixes'][number]> = {}): Redrafted => ({ fixes: [{ pair: 1, keep: 'a', lines: [{ n: id, text: '본선에는 대표가 신분증을 가져옵니다.' }, { n: all, text: '본선 발표에는 팀마다 대표 한 사람이 참석합니다.' }], ...over }] })
const with_ = (got: Redrafted): Desk => ({ ...openDesk({ ...virtual, id: 'mine', text, posts: [] }), ai: { spots: drafted(places, spots, toRedraft(places, spots), got), answers: {}, lead: true } })
const pick = (d: Desk, keep: 0 | 1, text: string, more?: string[]) => { const f = view(d).sure.find((x) => x.source === 'ai')!; return reduce(d, { type: 'decide', id: f.id, made: { d: { type: 'swap', keep, text, more }, label: f.options[keep].label } }) }

describe('AI가 고쳐 쓴 초안', () => {
  it('값만 바꿔서 맞출 수 있는 것은 묻지 않고, 두 줄 모두를 고쳐야 하는 것만 묻는다', () => {
    expect(toRedraft(places, spots)).toEqual([{ at: 0, a: one, b: all, what: '본선 참석 인원' }])
    const v = splitPlaces(virtual.text), saved = openDesk(virtual).ai!.spots
    expect(toRedraft(v, saved).map((p) => p.what)).toEqual(['본선 발표 참석 인원'])
  })
  it('맞는 줄을 고르기만 해서는 정해지지 않고, 초안을 받아들여야 정해진다', () => {
    const d = with_(fixes()), f = view(d).sure.find((x) => x.source === 'ai')!, made = f.options[0].draft!
    // 맞지 않는 줄이 맨 앞에 오고, 함께 고칠 줄이 뒤따른다
    expect(made.map((x) => x.text)).toEqual(['본선 발표에는 팀마다 대표 한 사람이 참석합니다.', '본선에는 대표가 신분증을 가져옵니다.'])
    expect(f.options[1].draft).toBeUndefined()
    expect(view(pick(d, 0, f.options[1].label)).half).toEqual([f.id])
    const took = view(pick(d, 0, made[0].text, [made[1].text]))
    expect([took.half, took.left.must]).toEqual([[], view(d).left.must - 1])
    expect(took.edits[0].edits.map((e) => [e.lineAfter, e.by])).toEqual(made.map((x) => [x.text, 'ai']))
    // 사람이 다듬은 글은 AI의 초안이라고 적지 않는다
    expect(view(pick(d, 0, '본선 발표에는 대표만 참석합니다.')).edits[0].edits.map((e) => e.by)).toEqual([undefined])
  })
  it('맞지 않는 줄을 고치지 않았거나, 맞는 줄을 고쳤거나, 없는 줄을 고친 답은 쓰지 않는다', () => {
    const left = (got: Redrafted) => view(with_(got)).sure.find((x) => x.source === 'ai')!.options[0].draft?.length
    expect(left(fixes({ lines: [{ n: id, text: '본선에는 대표가 신분증을 가져옵니다.' }] }))).toBeUndefined()
    expect(left(fixes({ pair: 7 }))).toBeUndefined()
    expect(left(fixes({ lines: [{ n: all, text: '본선 발표에는 팀원 모두가 참석해야 합니다.' }] }))).toBeUndefined()
    expect(left(fixes({ lines: [{ n: all, text: '대표 한 사람이 참석합니다.' }, { n: one, text: '바꿈' }, { n: 99, text: '없는 줄' }] }))).toBe(1)
  })
  it('표의 한 줄은 칸 수가 그대로일 때만 쓴다', () => {
    const t = splitPlaces('안내\n본선은 대표만 참석합니다.\n대회 방식\n단계\t방법\t인원\n본선\t발표\t팀원 모두'), rs = reviewAsk(t).user.split('\n')
    const at = (re: RegExp) => 1 + rs.findIndex((r) => re.test(r)), s = spotted(t, { pairs: [{ a: at(/대표만/), b: at(/팀원 모두/), what: '참석 인원' }] })
    const fix = (text: string) => drafted(t, s, toRedraft(t, s), { fixes: [{ pair: 1, keep: 'a', lines: [{ n: at(/팀원 모두/), text }] }] })[0].fix?.a?.[0].to
    expect(fix('본선 | 발표 | 대표 1명')).toBe('본선\t발표\t대표 1명')
    expect(fix('본선 발표에는 대표 1명이 참석합니다.')).toBeUndefined()
  })
  it('두 줄에 없던 값이 들어가거나 원래 값이 빠지면 알린다', () => {
    const old = '시상은 본관에서 하며, 5월 3일 14:00까지 와 주세요.', right = '장소: 별관'
    expect(oddRewrite(old, right, '시상은 별관에서 하며, 5월 3일 14:00까지 와 주세요.')).toBeUndefined()
    expect(oddRewrite(old, right, '시상은 별관에서 하며, 5월 4일 14:00까지 와 주세요.')).toContain('5월 4일 14:00이 들어 있습니다')
    expect(oddRewrite(old, right, '시상은 별관에서 합니다.')).toContain('5월 3일 14:00이 빠졌습니다')
    expect(oddRewrite('심사 60%와 투표 40%로 정합니다.', '심사 70%', '심사 70%와 투표 30%로 정합니다.')).toBeUndefined()
    expect(oddRewrite('심사 60%와 투표 40%로 정합니다.', '심사 70%', '심사 70%와 투표 20%로 정합니다.')).toContain('20%가 들어 있습니다')
    // 맞는 줄의 값으로 바뀐 것은 알리지 않는다
    expect(oddRewrite('결과는 5월 3일에 알립니다.', '결과 발표: 5월 9일', '결과는 5월 9일에 알립니다.')).toBeUndefined()
  })
  it('공고를 읽은 결과보다 늦게 온 초안은 아직 남아 있는 것에만 붙는다', () => {
    const d: Desk = { ...with_({ fixes: [] }) }, late = drafted(places, spots, toRedraft(places, spots), fixes())
    expect(reduce(d, { type: 'draft', spots: late }).ai!.spots[0].fix?.a).toHaveLength(2)
    const done = reduce(pick(d, 0, '본선 발표에는 대표만 참석합니다.'), { type: 'apply', at: '오늘' })
    expect(reduce(done, { type: 'draft', spots: late }).ai!.spots).toEqual([])
  })
})

describe('고친 다음', () => {
  const decide = (d: Desk, title: string, label: RegExp) => { const f = view(d).all.find((x) => x.title === title)!, o = f.options.find((x) => label.test(x.label))!; return reduce(d, { type: 'decide', id: f.id, made: { d: { type: 'value', value: o.value! }, label: o.label } }) }
  it('바꾸기 전 값과 같은 값이라도 다른 사실이면 그대로 두고 알려 준다', () => {
    const d = decide(openDesk(draft), '예선 기획서 제출 마감', /3월 15일/), { edits, rest } = view(d).edits[0]
    expect(edits.map((e) => e.lineAfter)).toEqual(['제출 기한: 2027년 3월 15일 18:00'])
    expect(rest.map((e) => [e.about, e.before])).toEqual([['참가 신청 마감', '3/12 18:00'], ['참가 신청 마감', '3/12 18:00']])
    // 사람이 표시하면 함께 고치고, 다시 끄면 그대로 둔다
    const both = reduce(d, { type: 'skip', edit: rest[0].id, on: false })
    expect([view(both).edits[0].edits.length, view(both).edits[0].rest.length]).toEqual([2, 1])
    expect(view(reduce(both, { type: 'skip', edit: rest[0].id, on: true })).edits[0].rest).toHaveLength(2)
    // 다시 정하면 표시한 것은 지워진다
    expect(view(decide(both, '예선 기획서 제출 마감', /3월 15일/)).edits[0].rest).toHaveLength(2)
  })
  it('요일이 맞다고 보고 날짜를 옮기면 같은 일정에 적힌 날짜도 함께 옮긴다', () => {
    const d = decide(openDesk(draft), '3월 26일의 요일', /3월 25일/)
    expect(view(d).edits[0].edits.map((e) => e.lineAfter)).toEqual([expect.stringContaining('본선은 3월 25일(목) 오후 1시에'), '3/25 13:00 ~ 3/25 18:00'])
    const done = reduce(d, { type: 'apply', at: '오늘' })
    expect(done.places.map((p) => p.text).join('\n')).toContain('3/25 13:00 ~ 3/25 18:00')
    expect(done.places.map((p) => p.text).join('\n')).not.toMatch(/3\/26|3월 26일/)
    // 하루에 끝나는 결과 발표는 시작만 옮기지 않는다
    const day = decide(openDesk({ ...draft, id: 'mine', from: undefined, posts: [], text: '새싹 대회\n[일정]\n최종 결과 발표\n4/30 14:00 ~ 4/30 18:00\n[안내]\n최종 결과는 5월 3일 14:00에 발표합니다.' }), '최종 결과 발표', /5월 3일/)
    expect(view(day).edits[0].edits.map((e) => e.lineAfter)).toEqual(['5/3 14:00 ~ 5/3 18:00'])
    // 바꾼 말의 받침이 달라지면 뒤의 조사도 맞춘다
    const night = decide(openDesk({ ...draft, id: 'mine', from: undefined, posts: [], text: '새싹 대회\n[일정]\n- 작품 접수: 5월 3일 09:00 ~ 5월 20일 24:00\n[제출]\n제출 마감인 5월 20일 오후 6시가 지나면 제출할 수 없습니다.' }), '제출 마감', /24:00/)
    expect(view(night).edits[0].edits.map((e) => e.lineAfter).at(-1)).toBe('제출 마감인 5월 20일 자정이 지나면 제출할 수 없습니다.')
  })
  it('어긋난 값을 고친 뒤의 답변에는 어디를 고쳤는지 적는다', () => {
    const d = reduce(decide(openDesk(virtual), '예선 기획서 제출 마감', /3월 15일/), { type: 'apply', at: '오늘' })
    expect(view(d).seen.find((s) => s.post.id === 'v1')!.reply).toContain('공고의 "규칙/가이드라인 › 1. 예선 기획서"에 다르게 적혀 있던 내용을 고쳤습니다.')
  })
})
