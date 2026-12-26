import { describe, expect, it } from 'vitest'
import { draft, PLANTED, PLANTED_FOR_AI, virtual } from '../src/data/virtual.ts'
import { hitl } from '../src/data/hitl.ts'
import { example } from '../src/data/example.ts'
import type { Desk } from '../src/state/desk.ts'
import { isTurned, linkByRule, movesOf, notMoved, openDesk, reduce, view, wholeText } from '../src/state/desk.ts'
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
    // 평가 방식을 정하면 일정에 적힌 같은 평가의 이름과 설명도 함께 바뀐다
    const one = openDesk(hitl), f = view(one).sure.find((x) => x.title === '1차 평가 방식')!, o = f.options.find((x) => x.label === '심사위원 100%')!
    const all = wholeText(reduce(reduce(one, { type: 'decide', id: f.id, made: { d: { type: 'value', value: o.value! }, label: o.label } }), { type: 'apply', at: '3월 2일 10:00' }).places)
    expect(wholeText(one.places)).toMatch(/1차 기획서 평가 - LLM 평가/)
    expect(all).not.toMatch(/1차 기획서 평가 - LLM 평가|AI 평가를 통해/)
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
    // 정한 뒤에 직접 고쳤으면 옛 결정이 아니라 그곳의 지금 줄로 답한다
    const team = openDesk({ ...draft, id: 'mine', from: undefined, posted: true, posts: [], text: '새싹 대회\n[개요]\n팀 구성: 1~4명\n[규칙]\n- 팀은 최대 5명까지 꾸릴 수 있습니다.' }), f = view(team).sure[0]
    const asked = reduce(team, { type: 'post', post, link: { topic: '어긋남', findingId: f.id, ask: '', by: 'person' } }), set = reduce(reduce(asked, { type: 'decide', id: f.id, made: { d: { type: 'value', value: f.options[0].value! }, label: f.options[0].label } }), { type: 'apply', at: '오늘' })
    expect(view(set).seen[0].reply).toContain('1~4명이 맞습니다')
    const six = set.places.reduce((x, p) => reduce(x, { type: 'rewrite', place: p.id, text: p.text.replace('4명', '6명') }), set)
    expect(view(six).seen[0].reply).toContain('최대 6명')
    expect(linkByRule({ ...post, title: '발표자료 PDF는 몇 쪽까지인가요?', body: '' }, view(openDesk(virtual))).findingId).toBeUndefined()
    // 다른 단계의 마감이나 참가 신청을 묻는 문의를 4차 마감에 잇지 않는다
    const about = (title: string) => linkByRule({ ...post, title, body: '' }, view(openDesk(hitl))).findingId
    expect(about('4차 발표자료 제출 마감이 언제인가요?')).toBeDefined()
    expect(['3차 프로토타입 제출 마감이 언제인가요?', '1차 기획서 제출 마감이 언제인가요?', '참가 신청 마감이 언제인가요?'].map(about)).toEqual([undefined, undefined, undefined])
    // 서류 이름으로 접수 마감을 물으면 그 서류의 제출 마감이다. 참가 신청서를 언제까지 내는지는 아니다.
    const plan = (title: string) => linkByRule({ ...post, title, body: '' }, view(openDesk(virtual))).topic
    expect(['기획서 접수 마감이 언제예요?', '참가 신청하고 기획서는 언제까지 내요?', '참가 신청서는 언제까지 내요?', '기획서 내려면 참가 신청은 언제까지 해요?'].map(plan)).toEqual(['어긋남', '어긋남', '고유', '고유'])
    // 자료를 내는 곳을 물었는데 발표하는 곳으로, 결과가 나오는 날을 물었는데 날짜가 없는 줄로 답하지 않는다
    expect(['발표자료는 어디로 내나요?', '최종 결과는 언제 나오나요?', '결과는 어디에서 확인하나요?'].map(plan)).toEqual(['고유', '고유', 'Q23'])
    // 발표 장소를 정하기 전에도 뒤에도, 시상식 장소를 물은 문의에는 그 답을 쓰지 않는다
    const hall = openDesk({ ...draft, id: 'mine', from: undefined, posted: true, posts: [], text: '새싹 대회\n[장소]\n발표 평가는 새싹관 3층에서 합니다.\n발표 평가 장소: 새싹관 2층' })
    expect([hall, settle(hall)].map((x) => ['발표 평가 장소가 어디예요?', '시상식 장소가 어디예요?'].map((title) => linkByRule({ ...post, title, body: '' }, view(x)).topic))).toEqual([['어긋남', '고유'], ['Q22', '고유']])
    // 직접 고쳐 처음 값으로 돌아온 곳에 다시 정한 것도 정한 대로 답한다
    const due = openDesk({ ...draft, id: 'mine', from: undefined, posted: true, posts: [], text: '새싹 대회\n[일정]\n- 작품 제출 마감: 2027년 3월 12일(금) 18:00\n[제출]\n작품은 3월 15일(월) 18:00까지 누리집에 올려 주세요.' })
    const first = (x: Desk) => { const g = view(x).sure[0]; return reduce(reduce(x, { type: 'decide', id: g.id, made: { d: { type: 'value', value: g.options[0].value! }, label: g.options[0].label } }), { type: 'apply', at: '오늘' }) }
    const once = first(reduce(due, { type: 'post', post, link: { topic: '어긋남', findingId: view(due).sure[0].id, ask: '', by: 'person' } })), line = once.places.find((p) => p.text.includes('작품 제출 마감'))!
    expect(view(first(reduce(once, { type: 'rewrite', place: line.id, text: line.text.replace('3월 12일(금)', '3월 15일(월)') }))).seen[0].reply).toContain('3월 15일(월) 18:00이 맞습니다')
  })
  it('옮겨 적은 공고를 다시 붙여 넣으면 빠뜨린 곳만 알려 준다', () => {
    const d = settle(openDesk(draft)), moves = movesOf(d)
    expect(moves.length).toBeGreaterThanOrEqual(PLANTED.length)
    expect(notMoved(moves, wholeText(d.places))).toEqual([])
    expect(notMoved(moves, wholeText(d.base))).toHaveLength(moves.length)
    expect(notMoved(moves, wholeText(d.places).replace(moves[0].text, '')).map((m) => m.key)).toEqual([moves[0].key])
    // 내용이 없는 제목 줄도 전체 글에서 빠지지 않는다
    const bare = '홍보 콘텐츠 공모전\n1) 응모 자격\n2) 접수 안내\n접수는 5월 3일부터 5월 20일까지입니다.\n3) 제출 서류\n서류는 아래와 같습니다.\n4) 유의 사항\n5) 문의\n게시판에 남겨 주세요.\n6) 붙임', kept = (t: string) => t.split('\n').map((l) => l.trim()).filter(Boolean)
    expect(kept(wholeText(splitPlaces(bare)))).toEqual(kept(bare))
    // 한 줄을 두 건이 함께 고치면 합친 글을 한 번, 다른 두 줄이 같은 글이 되면 둘 다 옮긴다
    const mine = (text: string) => openDesk({ ...draft, id: 'mine', from: undefined, posts: [], text }), at = '3월 2일 10:00'
    const pick = (x: Desk, title: string, i: number) => { const f = view(x).all.find((y) => y.title === title)!; return reduce(x, { type: 'decide', id: f.id, made: { d: { type: 'value', value: f.options[i].value! }, label: f.options[i].label } }) }
    const both = pick(pick(mine('별빛 공모전 안내\n1. 신청\n신청 마감은 3월 19일 18:00이고 팀은 4명까지입니다.\n2. 안내\n신청은 3월 20일 18:00까지 받습니다.\n팀은 5명까지입니다.'), '참가 신청 마감', 1), '팀 인원', 1)
    expect(movesOf(reduce(both, { type: 'apply', at })).map((m) => [m.title, m.text])).toEqual([['참가 신청 마감, 팀 인원', '신청 마감은 3월 20일 18:00이고 팀은 5명까지입니다.']])
    const twins = pick(mine('별빛 공모전\n신청 마감: 3월 19일 18:00\n신청 마감: 3월 20일 18:00\n신청 마감: 3월 21일 18:00'), '참가 신청 마감', 1)
    expect(movesOf(reduce(twins, { type: 'apply', at })).map((m) => m.text)).toEqual(Array(2).fill('신청 마감: 3월 20일 18:00'))
    // 줄을 따로 쓰는 두 항목이 서로의 옛 값으로 바뀌어도 저마다 옮긴다. 옮겼다고 표시한 뒤에는 되돌리지 않는다.
    const cross = reduce(pick(pick(mine('새싹 공모전 2027\n[주요 일정]\n예선 제출 마감\n2027년 4월 9일\n본선 제출 마감\n2027년 4월 16일\n[제출 안내]\n예선 제출 마감은 4월 16일입니다.\n본선 제출 마감은 4월 23일입니다.'), '예선 제출 마감', 1), '본선 제출 마감', 1), { type: 'apply', at })
    expect(movesOf(cross).map((m) => m.text)).toEqual(['2027년 4월 16일', '2027년 4월 23일'])
    const carried = reduce(cross, { type: 'moved', keys: movesOf(cross).map((m) => m.key), on: true })
    expect(reduce(carried, { type: 'revert' })).toBe(carried)
    // "1)" 밑의 글은 그것을 묶은 제목의 이름으로 옮길 곳을 알려 준다
    const listed = reduce(pick(mine('제3회 청년 공모전 안내\n가. 공모 일정\n- 접수 기간: 5월 3일 ~ 5월 20일\n나. 제출 서류\n1) 응모 신청서 1부\n2) 개인정보 수집 동의서 1부\n다. 접수 방법\n5월 21일까지 전자우편으로 접수합니다.'), '참가 신청 마감', 0), { type: 'apply', at })
    expect(movesOf(listed).map((m) => m.edit.where)).toEqual(['다. 접수 방법'])
    // 정한 마감이 적힌 시작과 같아지면 바로 선 것이 아니다. 시작을 이어서 묻는다.
    const even = pick(mine('새싹 대회\n[일정]\n구분\t기간\n참가 신청\t2027년 4월 1일(목) 10:00 ~ 4월 23일(금) 18:00\n작품 제출\t2027년 5월 14일(금) 18:00 ~ 5월 3일(월) 10:00\n[안내]\n작품 제출 마감은 2027년 5월 14일(금) 18:00입니다.'), '제출 마감', 1)
    expect(view(even).sure.map((f) => f.title)).toEqual(['제출 마감', '작품 제출 기간'])
    // 배점이 어긋난 것은 기간이 아니라 값을 고르게 한다
    const score = mine('별빛 공모전\n평가 기준\n평가 항목\t배점\n창의성\t30점\n실현 가능성\t40점\n완성도\t30점\n안내\n창의성에는 가장 높은 배점인 40점을 두었습니다.'), f = view(score).sure[0]
    expect([f.title, isTurned(f)]).toEqual(['창의성 배점', false])
    // 괄호 안에 나란히 적은 파일 형식은 통째로 바꾼다
    const forms = mine('새싹 대회\n[제출]\n사업계획서 1부(HWP 또는 PDF)를 냅니다.\n[안내]\n사업계획서는 PDF 파일로만 제출합니다.')
    expect([0, 1].map((i) => movesOf(reduce(pick(forms, '기획서 파일 형식', i), { type: 'apply', at })).map((m) => m.text))).toEqual([['사업계획서는 HWP 또는 PDF 파일로만 제출합니다.'], ['사업계획서 1부(PDF)를 냅니다.']])
    // 같은 줄에 적힌 다른 제출물의 형식은 그대로 두고, "중 택1"은 다른 줄로 옮기지 않는다
    const pair = mine('새싹 대회\n[제출]\n사업계획서(HWP 또는 PDF 중 택1), 발표자료(PPT), 동의서(PDF)를 냅니다.\n[안내]\n사업계획서는 PDF 파일로만 제출합니다.')
    expect([0, 1].map((i) => movesOf(reduce(pick(pair, '기획서 파일 형식', i), { type: 'apply', at })).map((m) => m.text))).toEqual([['사업계획서는 HWP 또는 PDF 파일로만 제출합니다.'], ['사업계획서(PDF), 발표자료(PPT), 동의서(PDF)를 냅니다.']])
    // 형식마다 용량을 적었으면, 지우는 형식의 용량을 남기지 않는다
    const each = mine('새싹 대회\n[제출]\n사업계획서는 PDF(20MB 이하) 또는 HWP(10MB 이하)로 제출합니다.\n[안내]\n사업계획서는 PDF 파일로만 제출합니다.')
    expect([0, 1].map((i) => movesOf(reduce(pick(each, '기획서 파일 형식', i), { type: 'apply', at })).map((m) => m.text))).toEqual([['사업계획서는 PDF(20MB 이하) 또는 HWP(10MB 이하) 파일로만 제출합니다.'], ['사업계획서는 PDF(20MB 이하)로 제출합니다.']])
    // 두 형식에 함께 붙은 쪽수는 남기고, "제출 파일은"은 다른 제출물의 이름이 아니다
    const shared = ['발표자료 1부: PPT(PPTX) 또는 PDF (20장 이내)', '발표자료는 붙임 양식(PPT)에 적고, 제출 파일은 PDF 또는 PPT로 냅니다.', '발표자료는 PPT(PPTX)(50MB 이하) 또는 PDF(가로)로 냅니다.', '발표자료 1부(PPT(50MB 이하) 또는 PDF) (20쪽 이내)', '발표자료는 붙임 양식(PPT)에 작성하시고 제출 파일은 PDF 또는 DOCX로 냅니다.'].map((x) => mine(`새싹 대회\n[제출]\n${x}\n[안내]\n발표자료는 PPT 파일로만 제출합니다.`))
    expect(shared.map((x) => movesOf(reduce(pick(x, '발표자료 파일 형식', 1), { type: 'apply', at })).map((m) => m.text))).toEqual([['발표자료 1부: PPT (20장 이내)'], ['발표자료는 붙임 양식(PPT)에 적고, 제출 파일은 PPT로 냅니다.'], ['발표자료는 PPT(50MB 이하)로 냅니다.'], ['발표자료 1부(PPT(50MB 이하)) (20쪽 이내)'], ['발표자료는 붙임 양식(PPT)에 작성하시고 제출 파일은 PPT로 냅니다.']])
    // 옮길 자리에 이미 적힌 조건을 두 번 적지 않는다
    const twice = mine('새싹 대회\n[제출]\n기획서는 HWP(10MB 이하) 또는 PDF(10MB 이하)로 제출합니다.\n[안내]\n기획서는 PDF(10MB 이하)로만 제출합니다.')
    expect(movesOf(reduce(pick(twice, '기획서 파일 형식', 0), { type: 'apply', at })).map((m) => m.text)).toEqual(['기획서는 HWP(10MB 이하) 또는 PDF(10MB 이하)로만 제출합니다.'])
    // "첨부 파일은"은 다른 제출물이다
    expect(view(mine('새싹 대회\n[제출]\n기획서는 PDF로 냅니다. 첨부 파일은 PDF 또는 JPG로 냅니다.\n[안내]\n기획서는 PDF 파일로만 제출합니다.')).sure).toEqual([])
    expect(view(reduce(pick(score, f.title, 0), { type: 'apply', at })).sure).toEqual([])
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
    // 분량을 넣을 문장에는 한 문서에 하나뿐인 쪽수만 쓴다. 문서마다 다르거나 "넘지 않아야"처럼 적었으면 쪽수를 적지 않는다.
    const pages = (line: string) => BANK.find((b) => b.id === 'Q01')!.choices(contextOf(splitPlaces(`새싹 대회\n[제출]\n${line}`)))[0].sentence
    expect(pages('기획서는 PDF로 제출하며, 분량은 10쪽 이내입니다.')).toBe('기획서 분량은 표지·목차·부록·참고문헌을 모두 포함해 10쪽 이내입니다.')
    expect(pages('발표자료는 PDF로 제출하며, 분량은 15쪽 이내입니다.')).toMatch(/^발표자료 분량은 .*15쪽 이내입니다/)
    for (const line of ['요약서는 1쪽 이내, 기획서는 10쪽 이내로 냅니다.', '기획서는 20쪽을 넘지 않아야 합니다.', '1) 기획서 10쪽 이내\n2) 요약서 1쪽 이내\n파일은 PDF로 냅니다.']) expect(pages(line)).toBe('쪽수에는 표지·목차·부록·참고문헌이 모두 포함됩니다.')
    // 이미 답한 말이 물음을 가리키기만 하면 물음도 함께 넣는다
    const quoted = view(openDesk(hitl)).all.flatMap((x) => x.choices ?? []).map((c) => c.sentence).filter((s) => s.includes('문의주신'))
    expect(quoted.length).toBeGreaterThan(0)
    for (const s of quoted) expect(s).toMatch(/\? 문의주신/)
  })
})
