import { describe, expect, it } from 'vitest'
import { draft, PLANTED, PLANTED_FOR_AI, virtual } from '../src/data/virtual.ts'
import { hitl } from '../src/data/hitl.ts'
import { example } from '../src/data/example.ts'
import type { Desk } from '../src/state/desk.ts'
import { movesOf, notMoved, openDesk, reduce, view, wholeText } from '../src/state/desk.ts'
import { markFiled, pack, unfiled, unpack } from '../src/state/keep.ts'
import { BANK, askByRule, contextOf } from '../src/engine/bank.ts'
import { splitPlaces } from '../src/engine/segment.ts'
import { read } from '../src/engine/read.ts'
import { applyEdits, editsFor } from '../src/engine/apply.ts'

describe('체험용 공고', () => {
  it('가상 대회에 일부러 넣은 어긋남을 모두 찾고, 다른 것은 어긋남이라 하지 않는다', () => {
    const v = view(openDesk(virtual)), byAi = v.sure.filter((f) => f.source === 'ai')
    expect(v.sure.filter((f) => f.source !== 'ai').map((f) => f.title).sort()).toEqual([...PLANTED].sort())
    // 값이 없는 어긋남은 AI만 찾는다. 코드가 찾게 되면 이 예시를 바꿔야 한다.
    expect(byAi.map((f) => f.options.map((o) => o.label).sort())).toEqual([[...PLANTED_FOR_AI].sort()])
    expect(view({ ...openDesk(virtual), ai: undefined }).conflicts.map((f) => f.title).sort()).toEqual([...PLANTED].sort())
  })
  it('이 대회 공고에서 발표자료 마감과 평가 방식의 어긋남을 찾는다', () => {
    const v = view(openDesk(hitl))
    const titles = v.sure.map((f) => f.title)
    expect(titles).toContain('4차 발표자료 제출 마감')
    expect(titles).toContain('1차 평가 방식')
    expect(v.gaps.some((f) => f.check === '제출물' && /설명자료/.test(f.title))).toBe(true)
  })
  it('표도 이름표도 없이 풀어 쓴 예시 글에서도 세 곳을 찾는다', () => {
    expect(read(splitPlaces(example)).findings.map((f) => f.title).sort()).toEqual(['발표 평가 날짜', '참가 신청 마감', '팀 인원'])
  })
  it('어긋난 곳을 모두 정하고 반영하면 남는 어긋남이 없고, 되돌리면 처음 글로 돌아간다', () => {
    const done = settle(openDesk(virtual))
    expect(view(done).sure).toEqual([])
    expect(done.log).toHaveLength(PLANTED.length + 1)
    expect(reduce(done, { type: 'revert' }).places.map((p) => p.text)).toEqual(openDesk(virtual).places.map((p) => p.text))
  })
  it('후보 값은 공고에 나온 순서로 보인다', () => {
    const v = view(openDesk(hitl))
    expect(v.sure.find((f) => f.title === '4차 발표자료 제출 마감')!.options.map((o) => o.label)).toEqual(['1월 23일(토) 10:00', '1월 27일(수) 10:00'])
  })
})

/** 어긋난 곳마다 첫 번째 후보를 고르고 반영한다 */
function settle(d: Desk): Desk {
  for (const f of view(d).sure) {
    const o = f.options[0]
    d = reduce(d, { type: 'decide', id: f.id, made: { d: o.value ? { type: 'value', value: o.value } : { type: 'swap', keep: 0, text: o.label }, label: o.label } })
  }
  return reduce(d, { type: 'apply', at: '3월 2일 10:00' })
}

describe('올리기 전과 올린 뒤', () => {
  it('맞는 줄을 고르기만 하고 다른 줄을 고쳐 적지 않으면 다 정한 것으로 치지 않는다', () => {
    const f = view(openDesk(draft)).sure.find((x) => x.source === 'ai')!
    const pick = (text: string) => view(reduce(openDesk(draft), { type: 'decide', id: f.id, made: { d: { type: 'swap', keep: 1, text }, label: f.options[1].label } }))
    const all = view(openDesk(draft)).left.must
    expect([pick(f.options[0].label).left.must, pick(f.options[0].label).half]).toEqual([all, [f.id]])
    expect([pick('본선 발표에는 팀마다 대표 한 사람이 참석합니다.').left.must, pick('본선 발표에는 팀마다 대표 한 사람이 참석합니다.').half]).toEqual([all - 1, []])
  })
  it('올리기 전에는 문의가 없고, 올린 뒤에 들어온 문의에는 이미 고친 문장으로 답한다', () => {
    const d = settle(openDesk(draft))
    expect(view(d).seen).toEqual([])
    const post = virtual.posts.find((p) => p.id === 'v1')!, link = { topic: '어긋남' as const, findingId: d.log[0].findingId, ask: '', by: 'person' as const }
    const seen = view(reduce(reduce(d, { type: 'posted', on: true }), { type: 'post', post, link })).seen[0]
    expect(seen.state).toBe('answered')
    // 참가자가 본 적 없는 실수를 사과하지 않는다
    expect(seen.reply).not.toContain('죄송')
    expect(view(reduce(settle(openDesk(virtual)), { type: 'relink', id: 'v1', link })).seen[0].reply).toContain('죄송')
  })
  it('옮겨 적은 공고를 다시 붙여 넣으면 빠뜨린 곳만 알려 준다', () => {
    const d = settle(openDesk(draft)), moves = movesOf(d)
    expect(moves.length).toBeGreaterThanOrEqual(PLANTED.length)
    expect(notMoved(moves, wholeText(d.places))).toEqual([])
    expect(notMoved(moves, wholeText(d.base))).toHaveLength(moves.length)
    expect(notMoved(moves, wholeText(d.places).replace(moves[0].text, '')).map((m) => m.key)).toEqual([moves[0].key])
  })
  it('작업 파일은 저장한 그대로 열리고, 다른 파일은 열지 않는다', () => {
    const d = settle(openDesk(draft)), back = unpack(pack(d))!
    expect(back.log).toHaveLength(d.log.length)
    expect(back.places).toEqual(d.places)
    expect(unpack('{"app":"다른 앱"}')).toBeNull()
    expect(unpack('글자만 있는 파일')).toBeNull()
    expect(unpack(pack(d).replace('"places"', '"자리"'))).toBeNull()
    // 붙여 넣은 공고의 파일에 링크를 몰래 넣어도 쓰지 않는다
    expect(unpack(pack({ ...d, sample: { ...d.sample, id: 'mine', link: 'https://other.example' } }))!.sample.link).toBeUndefined()
  })
  it('붙여 넣은 공고에서 정한 것이 파일에 저장되지 않았으면 닫기 전에 묻는다', () => {
    const d = settle(openDesk(draft)), mine: Desk = { ...d, sample: { ...d.sample, id: 'mine' } }
    expect(unfiled(d)).toBe(false) // 예시 공고는 언제든 다시 열 수 있어 묻지 않는다
    expect(unfiled(openDesk({ ...draft, id: 'mine' }))).toBe(false)
    expect(unfiled(mine)).toBe(true)
    markFiled(mine)
    expect(unfiled(mine)).toBe(false)
    expect(unfiled({ ...mine })).toBe(true) // 저장한 뒤에 또 바꾸었다
  })
})

describe('질문은행', () => {
  it('질문은 26개이고 번호가 겹치지 않는다', () => {
    expect(BANK).toHaveLength(26)
    expect(new Set(BANK.map((b) => b.id)).size).toBe(26)
  })
  // 고른 문장을 공고에 넣었는데도 "답이 없다"고 하면 같은 일을 끝없이 시키게 된다
  it.each(BANK.map((b) => [b.id, b] as const))('%s: 골라 넣은 문장은 다시 읽었을 때 답으로 읽힌다', (_, b) => {
    const places = splitPlaces(virtual.text)
    for (const c of b.choices(contextOf(places))) {
      const next = places.map((p) => (p.kind === 'rules' ? { ...p, text: `${p.text}\n${c.sentence}` } : p))
      const v = askByRule(next).find((x) => x.item.id === b.id)!
      if (v.status !== 'na') expect([c.sentence, v.status]).toEqual([c.sentence, 'answered'])
    }
  })
  it('빠진 답을 문장으로 정하면 그 질문이 목록에서 사라진다', () => {
    const r = read(splitPlaces(virtual.text)), v = view(openDesk(virtual))
    const f = v.gaps.find((x) => x.bankId === 'Q01')!
    const next = applyEdits(r.places, editsFor(r.places, r.facts, f, { type: 'sentence', text: f.choices![0].sentence }))
    expect(askByRule(next).find((x) => x.item.id === 'Q01')!.status).toBe('answered')
  })
})
