import { describe, expect, it } from 'vitest'
import { splitPlaces } from '../src/engine/segment.ts'
import { read } from '../src/engine/read.ts'
import { applyEdits, editsFor, parseLike, rewrite } from '../src/engine/apply.ts'
import type { Finding, Place } from '../src/engine/types.ts'

const PAGE = `대회 기간
12/2 10:00 ~ 1/29 18:00
참가 신청 기간
12/2 10:00 ~ 1/4 10:00
대회 개요
[대회 방식]
단계\t주요 과제\t필수 제출물\t평가 방식\t선발 규모
1차 기획\t문제 정의\t기획서 PDF\tLLM AI 50% + 심사위원 50%\t30명
4차 최종 발표\t오프라인 발표\t발표자료 PDF\t심사위원 평가\t수상자 선정
단계별 평가 비율
1차 기획서 평가
100%
100%
심사위원
100%
규칙/가이드라인
[단계별 제출물]
1. 1차 서비스 기획서
제출 기한: 2027년 1월 4일 10:00
4. 최종 발표자료
제출 기한: 2027년 1월 23일 10:00
상세 일정
2026.12.02 ~ 2027.01.29
진행중
제출
#2
1차 기획서 제출
12/2 10:00 ~ 1/4 10:00
예정
제출
#9
발표 자료 제출
1/25 10:00 ~ 1/27 10:00
`
const open = (text = PAGE) => read(splitPlaces(text))
const pickValue = (r: ReturnType<typeof read>, f: Finding, starts: string) => {
  const o = f.options.find((o) => o.label.startsWith(starts))!
  return editsFor(r.places, r.facts, f, { type: 'value', value: o.value! })
}

describe('찾기 → 정하기 → 맞추기 → 다시 확인', () => {
  it('서로 다른 마감과 평가 방식을 찾는다', () => {
    const r = open()
    expect(r.findings.map((f) => f.title)).toEqual(['4차 발표자료 제출 마감', '1차 평가 방식'])
    expect(r.findings[0].options.map((o) => o.label).sort()).toEqual(['1월 23일(토) 10:00', '1월 27일(수) 10:00'])
    expect(r.findings.every((f) => f.weight === 'high')).toBe(true)
  })
  it('정한 값으로 고치면 다시 읽었을 때 그 어긋남이 사라진다', () => {
    const r = open()
    const edits = pickValue(r, r.findings[0], '1월 27일')
    expect(edits.map((e) => e.lineAfter)).toEqual(['제출 기한: 2027년 1월 27일 10:00'])
    expect(read(applyEdits(r.places, edits)).findings.map((f) => f.title)).toEqual(['1차 평가 방식'])
  })
  it('반대쪽 값을 고르면 표기 방식은 지키고, 앞뒤가 바뀐 기간을 새로 알린다', () => {
    const r = open()
    const edits = pickValue(r, r.findings[0], '1월 23일')
    expect(edits.map((e) => e.lineAfter)).toEqual(['1/25 10:00 ~ 1/23 10:00'])
    const again = read(applyEdits(r.places, edits)), f = again.findings.find((x) => x.title === '발표 자료 제출 기간')!, on = (d: number) => ({ t: 'when' as const, m: 1, d, hh: 10, mm: 0 })
    // 끝은 그대로 두고 시작을 새로 적으면 기간이 바로 선다
    const fixed = editsFor(again.places, again.facts, f, { type: 'value', value: { t: 'range', from: on(21), to: on(23) } })
    expect(fixed.map((e) => e.lineAfter)).toEqual(['1/21 10:00 ~ 1/23 10:00'])
    expect(read(applyEdits(again.places, fixed)).findings.map((x) => x.title)).not.toContain(f.title)
    // 시각이 없던 줄이라도 시각까지 적으면 공지와 같게 줄에도 넣는다
    const bare = read(splitPlaces('상세 일정\n발표 자료 제출\n2027. 1. 25.(월) ~ 1. 23.(토)')), b = bare.findings.find((x) => x.check === '순서')!
    expect(editsFor(bare.places, bare.facts, b, { type: 'value', value: { t: 'range', from: { t: 'when', m: 1, d: 21, hh: 9, mm: 0 }, to: { t: 'when', m: 1, d: 23 } } }).map((e) => e.lineAfter)).toEqual(['2027. 1. 21.(목) 09:00 ~ 1. 23.(토)'])
  })
  it('평가 비율 칸은 칸 모양 그대로 다시 쓴다', () => {
    const r = open()
    const edits = pickValue(r, r.findings[1], 'LLM AI 50%')
    expect(edits).toHaveLength(1)
    expect(edits[0].after).toBe('100%\nLLM AI\n50%\n심사위원\n50%')
    expect(read(applyEdits(r.places, edits)).findings.map((f) => f.title)).toEqual(['4차 발표자료 제출 마감'])
  })
  it('사람이 문구를 직접 다듬어도 그 줄만 바뀐다', () => {
    const r = open()
    const [e] = pickValue(r, r.findings[0], '1월 27일')
    const next = applyEdits(r.places, [rewrite(r.places, e, '제출 기한: 1월 27일(수) 오전 10시까지')])
    expect(next.find((p) => p.kind === 'rules')!.text).toContain('제출 기한: 1월 27일(수) 오전 10시까지\n'.trim())
    expect(next.find((p) => p.kind === 'rules')!.text).not.toContain('1월 23일')
  })
  it('직접 입력한 값을 같은 종류로 읽는다', () => {
    const like = open().findings[0].options[0].value!
    expect(parseLike('1월 28일 오후 6시', like)).toMatchObject({ m: 1, d: 28, hh: 18 })
    expect(parseLike('미정', like)).toBeNull()
    // 파일 형식은 하나만 읽고, 적은 확장자를 그대로 둔다
    const file = (t: string) => { const v = parseLike(t, { t: 'format', name: 'PDF' }); return v?.t === 'format' ? v.name : null }
    expect(['한글', '워드(DOCX)', 'HWPX', 'PDF와 한글', 'HWP 또는 HWPX', '메일'].map(file)).toEqual(['HWP', 'DOCX', 'HWPX', null, null, null])
  })
})

describe('그 밖의 검사', () => {
  const titles = (t: string) => open(t).findings.map((f) => `${f.check}:${f.title}`)
  it('달력과 다른 요일을 찾고, 요일만 또는 날짜만 고칠 수 있다', () => {
    const r = open('규칙\n본선 발표 평가는 2027년 3월 26일(목) 14:00에 시작합니다.')
    expect(r.findings.map((f) => f.check)).toEqual(['요일'])
    expect(r.findings[0].options.map((o) => o.label)).toEqual(['3월 26일(금) 14:00', '3월 25일(목) 14:00'])
    for (const o of r.findings[0].options) {
      const next = applyEdits(r.places, editsFor(r.places, r.facts, r.findings[0], { type: 'value', value: o.value! }))
      expect(read(next).findings).toEqual([])
    }
  })
  it('배점 합계를 더해 본다', () => {
    expect(titles('평가 기준\n항목\t배점\n완성도\t40\n창의성\t30\n활용성\t20\n합계\t100')).toEqual(['배점:배점 합계'])
    expect(titles('평가 기준\n항목\t배점\n완성도\t40\n창의성\t30\n활용성\t30\n합계\t100')).toEqual([])
  })
  it('제출 화면에 칸이 없는 제출물을 찾는다', () => {
    const t = '대회 개요\n단계\t필수 제출물\n3차 구현\t프로토타입 URL 및 설명자료\n제출 폼\n3차 프로토타입\n프로젝트 제목 *\nGitHub *\n데모 URL *'
    expect(titles(t)).toEqual(['제출물:3차 설명자료 제출 칸', '제출물:3차 GitHub 칸'])
  })
  it('빠진 내용은 관련 문장 바로 아래에 넣는다', () => {
    const r = open()
    const gap: Finding = { ...r.findings[0], id: 'q', kind: 'gap', options: [], spans: [] }
    const [e] = editsFor(r.places, r.facts, gap, { type: 'sentence', text: '제출 뒤에는 바꿀 수 없습니다.' })
    expect(e.where).toBe('규칙/가이드라인 맨 아래')
    const rules = applyEdits(r.places, [e]).find((p: Place) => p.kind === 'rules')!
    expect(rules.text.endsWith('10:00\n제출 뒤에는 바꿀 수 없습니다.')).toBe(true)
  })
})
