import type { Desk } from './desk.ts'
import { openDesk, view } from './desk.ts'
import { recorded } from '../ai/recorded.ts'
import { hitl } from '../data/hitl.ts'
import { draft, virtual } from '../data/virtual.ts'

// 새로고침해도 하던 일이 남게 한다. 탭을 닫으면 사라지고, 붙여 넣은 글은 'AI에게도 읽히기'를 켠 경우에만 AI 서버로 나간다.
const KEY = 'apdwi'
const VERSION = 10
export const SAMPLES = [hitl, draft, virtual]
const stamp = `${VERSION}:${recorded.at}`

export function load(id?: string): Desk | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { stamp: string; desk: Desk } | null
    return s && s.stamp === stamp && (!id || s.desk.sample.id === id) ? s.desk : null
  } catch { return null }
}
export function save(desk: Desk) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ stamp, desk })) } catch { /* 저장할 수 없는 브라우저에서는 그냥 쓴다 */ }
}

// 붙여 넣은 공고로 하던 일은 탭을 닫으면 사라진다. 마지막으로 파일에 저장한 뒤에 정한 것이 있는지 본다.
let filed: Desk | null = null
export const markFiled = (desk: Desk) => { filed = desk }
export const unfiled = (desk: Desk) => desk.sample.id === 'mine' && desk !== filed && (desk.log.length > 0 || Object.keys(desk.made).length > 0)

/** 며칠에 걸쳐 하거나 다른 사람에게 넘길 때 쓰는 작업 파일 */
export const pack = (desk: Desk) => JSON.stringify({ app: 'apdwi', version: VERSION, desk: { ...desk, prev: undefined } })
export function unpack(text: string): Desk | null {
  try {
    const s = JSON.parse(text) as { app: string; version: number; desk: Desk }
    if (s.app !== 'apdwi' || s.version !== VERSION) return null
    // 파일에 적힌 제목과 링크를 그대로 믿지 않는다. 체험 공고는 앱에 있는 것으로 바꾸고, 붙여 넣은 공고는 링크를 뺀다.
    const known = SAMPLES.find((x) => x.id === s.desk.sample.id)
    const desk: Desk = { ...s.desk, sample: known ? openDesk(known).sample : { ...s.desk.sample, id: 'mine', link: undefined } }
    view(desk) // 모양이 다른 파일이면 여기서 멈춘다
    return desk
  } catch { return null }
}
