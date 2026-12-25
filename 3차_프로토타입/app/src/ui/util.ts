import type { Finding } from '../engine/types.ts'
import type { Made } from '../state/desk.ts'

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')

/** 표의 칸 사이를 화면에 보이는 금으로 바꾼다 */
export const flat = (t: string) => t.replace(/\t/g, ' | ').replace(/\n/g, ' ')

export type Mark = 'conflict' | 'gap' | 'vague' | 'done' | 'later'
export const markOf = (f: Finding, made?: Made): Mark => (made?.d.type === 'later' ? 'later' : made ? 'done' : f.kind)
