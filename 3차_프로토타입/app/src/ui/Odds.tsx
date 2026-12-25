import type { Odd } from '../engine/notice.ts'

const SAY: Record<Odd['why'], string> = {
  old: '바꾸기 전 값이 남아 있습니다',
  none: '고친 공고에 없는 값입니다',
  other: '공고에는 있지만 이번에 정한 값은 아닙니다. 맞는지 확인해 주세요',
}
/** 내보낼 글의 날짜·숫자를 확인한 결과 한 줄 */
export function Odds({ list, ok }: { list: Odd[]; ok: string }) {
  return (
    <div role="status" className="mt-1.5 space-y-0.5 text-xs">
      {!list.length && <p className="text-ink-500">{ok}</p>}
      {(['old', 'none', 'other'] as const).map((why) => {
        const raws = list.filter((x) => x.why === why).map((x) => x.raw)
        return raws.length > 0 && <p key={why} className={why === 'other' ? 'text-ink-700' : 'font-semibold text-find-700'}>{SAY[why]}: {raws.join(', ')}</p>
      })}
    </div>
  )
}
