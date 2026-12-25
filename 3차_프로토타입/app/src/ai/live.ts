import type { Link, View } from '../state/desk.ts'
import type { Post } from '../data/types.ts'
import { askByRule } from '../engine/bank.ts'
import type { Place } from '../engine/types.ts'
import { drafted, readByAi, redraftAsk, toRedraft, type NoticeRead, type Spotted } from './notice.ts'
import { routeByAi } from './route.ts'
import type { Redrafted, Routed } from './tasks.ts'

/** 실시간 AI 주소. 배포할 때 넣지 않으면 코드와 저장된 결과만 쓴다. */
export const AI_URL: string | undefined = import.meta.env.VITE_AI_URL || undefined

let lead = false
async function call(body: unknown, ms: number): Promise<unknown> {
  const r = await fetch(AI_URL!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw new Error(`ai ${r.status}`)
  const got = await r.json()
  lead = got.lead === true
  return got.answer
}

/** 붙여 넣은 공고를 AI에게 읽힌다. */
export async function readLive(places: Place[]): Promise<NoticeRead> {
  const items = askByRule(places).filter((v) => v.status !== 'na').map((v) => v.item)
  return { ...(await readByAi(places, items, { model: 'live', ask: (q) => call({ task: q.task, ...q.data }, 60_000) })), lead }
}

/** 어긋난 것을 찾은 뒤에, 값만 바꿔서는 맞출 수 없는 두 줄의 고친 글을 따로 묻는다. 물을 것이 없으면 null. */
export async function draftLive(places: Place[], spots: Spotted[]): Promise<Spotted[] | null> {
  const pairs = toRedraft(places, spots)
  if (!pairs.length) return null
  const q = redraftAsk(places, pairs)
  return drafted(places, spots, pairs, (await call({ task: q.task, ...q.data }, 60_000)) as Redrafted)
}

/** 새 문의 하나를 AI에게 읽힌다. 연결이 없으면 null을 돌려주고, 부르는 쪽이 코드로 처리한다. */
export async function routeLive(p: Post, v: View): Promise<Link | null> {
  if (!AI_URL) return null
  return routeByAi(p, v, async (conflicts) => (await call({ task: 'route', title: p.title, body: p.body, conflicts }, 12_000)) as Routed)
}
