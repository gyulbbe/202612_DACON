import type { Edit } from '../engine/apply.ts'
import { spotOf } from '../engine/apply.ts'
import { cells } from '../engine/notice.ts'
import { flat } from './util.ts'

/** 줄 하나의 고치기 전과 뒤. 바뀐 글자만 칠한다. */
export function Diff({ e }: { e: Edit }) {
  if (!e.before.trim()) return <p className="mt-0.5 leading-6 font-medium text-pick-700"><span className="mr-1 text-xs text-ink-500">새로 적음</span>{e.after.trim()}</p>
  if (/\n/.test(e.before + e.after)) return (
    <p className="mt-0.5 leading-6 tabular-nums">
      <del className="text-ink-400 decoration-find-600">{cells(e.before)}</del>{' '}
      <ins className="rounded-[3px] bg-pick-50 px-1 font-semibold text-pick-700 no-underline">{cells(e.after)}</ins>
    </p>
  )
  const base = e.lineBefore
  const s = spotOf(e)
  const lead = s >= 0 ? base.slice(0, s) : '', tail = s >= 0 ? base.slice(s + e.before.length) : ''
  // 앞뒤로 같은 낱말은 빼고 정말 달라진 낱말만 보여 준다
  let a = 0
  while (a < e.before.length && a < e.after.length && e.before[a] === e.after[a]) a++
  while (a > 0 && !/\s/.test(e.before[a - 1])) a--
  let z = 0
  while (z < e.before.length - a && z < e.after.length - a && e.before[e.before.length - 1 - z] === e.after[e.after.length - 1 - z]) z++
  while (z > 0 && !/\s/.test(e.before[e.before.length - z])) z--
  const cutB = e.before.slice(a, e.before.length - z), cutA = e.after.slice(a, e.after.length - z)
  return (
    <p className="mt-0.5 leading-6 tabular-nums">
      {flat(lead + e.before.slice(0, a))}
      {cutB && <del className="text-ink-400 decoration-find-600">{flat(cutB)}</del>}
      {cutB && cutA && ' '}
      {cutA && <ins className="rounded-[3px] bg-pick-50 px-1 font-semibold text-pick-700 no-underline">{flat(cutA)}</ins>}
      {flat(e.before.slice(e.before.length - z) + tail)}
    </p>
  )
}
