import { describe, expect, it } from 'vitest'
import { findDates, findValues, renderLike, sameValue, show } from '../src/engine/values.ts'
import type { When } from '../src/engine/types.ts'

const d = (t: string) => findDates(t).map((f) => [f.raw, f.role ?? '-', (f.value as When)])

describe('날짜 찾기', () => {
  it('공고에 실제로 쓰이는 표기를 모두 읽는다', () => {
    expect(d('제출 기한: 2027년 1월 23일 10:00')).toEqual([['2027년 1월 23일 10:00', '-', { t: 'when', y: 2027, m: 1, d: 23, hh: 10, mm: 0 }]])
    expect(d('1/25 10:00 ~ 1/27 10:00').map((x) => [x[0], x[1]])).toEqual([['1/25 10:00', 'start'], ['1/27 10:00', 'end']])
    expect(d('제출 기한 : ~ 9. 14.(월) 오전 11:00까지')).toEqual([['9. 14.(월) 오전 11:00', 'end', { t: 'when', m: 9, d: 14, wd: '월', hh: 11, mm: 0 }]])
    expect(d('접수 시한(9월3일 17:00)을 꼭 지켜')).toEqual([['9월3일 17:00', '-', { t: 'when', m: 9, d: 3, hh: 17, mm: 0 }]])
    expect(d('2026.06.22(월) ~ 08.14(금)').map((x) => [x[0], x[1], (x[2] as When).y, (x[2] as When).m])).toEqual([
      ['2026.06.22(월)', 'start', 2026, 6], ['08.14(금)', 'end', 2026, 8]])
    expect(d('2026.11.26 ~ 27(목·금)').map((x) => [x[0], x[1], (x[2] as When).m, (x[2] as When).d])).toEqual([
      ['2026.11.26', 'start', 11, 26], ['27(목·금)', 'end', 11, 27]])
    expect(d('2027년 4월 9일 오후 3시')[0][2]).toMatchObject({ hh: 15, mm: 0 })
    expect(d('제출기한 : ~09월 21일 오전 11시')[0]).toEqual(['09월 21일 오전 11시', 'end', { t: 'when', m: 9, d: 21, hh: 11, mm: 0 }])
  })
  it('날짜가 아닌 숫자는 집지 않는다', () => {
    expect(d('CC BY 4.0 라이선스')).toEqual([])
    expect(d('Python 3.10 이상')).toEqual([])
    expect(d('운영시간 24/7 지원')).toEqual([])
    expect(d('평가 비율 3.5점')).toEqual([])
    expect(d('Ubuntu 20.04 LTS')).toEqual([])
  })
})

describe('숫자·금액·형식', () => {
  const v = (t: string) => findValues(t).map((f) => show(f.value))
  it('단위와 이내·이상을 함께 읽는다', () => {
    expect(v('PDF 1부 (*20페이지 이내, 20mb 이하)')).toEqual(['PDF', '20쪽 이내', '20MB 이내'])
    expect(v('혼자 또는 팀(최대 5명)으로 신청')).toEqual(['5명 이내'])
    expect(v('예선에서 8~12팀을 뽑음')).toEqual(['8~12팀'])
    expect(v('LLM AI 50% + 심사위원 50%')).toEqual(['50%', '50%'])
    expect(v('총 상금 : 100만원')).toEqual(['100만 원'])
    expect(v('총 상금: 1,000,000원')).toEqual(['100만 원'])
    expect(v('최소 참여 횟수가 6회에 미치지')).toEqual(['6회 이상'])
  })
  it('시각의 분은 발표 시간으로 읽지 않는다', () => {
    expect(v('10시 30분까지')).toEqual([])
    expect(v('PT 발표 : 12분, 질의 응답 : 8분')).toEqual(['12분', '8분'])
  })
})

describe('같은 값인가', () => {
  const w = (t: string) => findDates(t)[0].value
  it('덜 자세한 표기와 1분 차이는 모순이 아니다', () => {
    expect(sameValue(w('1월 27일'), w('1/27 10:00'), 2027)).toBe(true)
    expect(sameValue(w('9/28 09:59'), w('9월 28일 10:00'), 2026)).toBe(true)
    expect(sameValue(w('1/27 24:00'), w('1/28 00:00'), 2027)).toBe(true)
  })
  it('날짜나 시각이 다르면 다르다', () => {
    expect(sameValue(w('1/23 10:00'), w('1/27 10:00'), 2027)).toBe(false)
    expect(sameValue(w('10/2 16:00'), w('10/2 18:00'), 2026)).toBe(false)
  })
})

describe('적힌 모양 그대로 값만 바꾸기', () => {
  const to: When = { t: 'when', m: 1, d: 27, hh: 10, mm: 0 }
  it('표기 방식은 유지한다', () => {
    expect(renderLike('2027년 1월 23일 10:00', to, 2027)).toBe('2027년 1월 27일 10:00')
    expect(renderLike('1/23 10:00', to, 2027)).toBe('1/27 10:00')
    expect(renderLike('1월 23일(토) 오전 10시', to, 2027)).toBe('1월 27일(수) 오전 10시')
    expect(renderLike('2027.01.23', to, 2027)).toBe('2027.01.27')
    expect(renderLike('12/30 09:00', to, 2027)).toBe('1/27 10:00')
    expect(renderLike('1월 23일 오후 4시', { ...to, hh: 18 }, 2027)).toBe('1월 27일 오후 6시')
    expect(renderLike('1월 27일(수) 정오', { ...to, hh: 18 }, 2027)).toBe('1월 27일(수) 오후 6시')
    // 밤 12시를 "오후 12시"로 적으면 낮이 된다
    expect(renderLike('1월 27일(수) 오후 6시', { ...to, hh: 24 }, 2027)).toBe('1월 27일(수) 자정')
    expect(renderLike('1월 27일(수) 자정', { ...to, hh: 0 }, 2027)).toBe('1월 27일(수) 오전 0시')
  })
  it('숫자와 금액도 모양을 지킨다', () => {
    expect(renderLike('10페이지', { t: 'num', n: 12, unit: '쪽' }, 2027)).toBe('12페이지')
    expect(renderLike('1,000,000원', { t: 'money', won: 1_500_000 }, 2027)).toBe('1,500,000원')
    expect(renderLike('100만원', { t: 'money', won: 1_500_000 }, 2027)).toBe('150만원')
  })
})
