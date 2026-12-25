import type { Link } from '../state/desk.ts'
import type { NoticeRead } from './notice.ts'
import data from '../data/recorded.json' with { type: 'json' }

/** 미리 받아 저장해 둔 AI 판정. 화면에는 늘 "저장된 결과"라고 밝힌다. */
export interface Recorded {
  model: string
  at: string
  prompt: string
  samples: Record<string, { read: NoticeRead; route: Record<string, Link> }>
}
export const recorded = data as unknown as Recorded
