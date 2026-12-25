// 물음 하나를 누구에게 보낼지 정한다. exam.ts와 record.ts가 함께 쓴다.
//   ollama:<모델>   내 컴퓨터의 Ollama
//   files:<폴더>    미리 받아 둔 답(<이름>.review.json, <이름>.answers.json, <이름>.route.json)
//   https://…       배포한 AI 서버(worker). ORIGIN 환경 변수에 허락한 앱 주소를 넣는다
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { ollama, type Ask } from '../src/ai/client.ts'

export type Kind = 'review' | 'answers' | 'route' | 'redraft'
/** 모양이 깨진 답은 아무것도 찾지 못한 것으로 친다 */
const EMPTY = { review: { pairs: [] }, answers: { answers: [] }, route: { ask: '', pick: '아님' }, redraft: { fixes: [] } }

export function asker(who: string, cache?: string) {
  const old: Record<string, unknown> = cache && existsSync(cache) ? JSON.parse(readFileSync(cache, 'utf8')) : {}
  const local = who.startsWith('ollama:') ? ollama(who.slice(7)) : null
  const files = who.startsWith('files:') ? who.slice(6) : null
  async function send(kind: Kind, q: Ask): Promise<unknown> {
    if (local) return local.ask(q).catch((e) => { if (e instanceof SyntaxError) return EMPTY[kind]; throw e })
    const r = await fetch(who, { method: 'POST', headers: { 'content-type': 'application/json', origin: process.env.ORIGIN ?? 'http://localhost:5173' }, body: JSON.stringify({ task: q.task, ...q.data }) })
    if (!r.ok) throw new Error(`${kind} ${r.status} ${await r.text()}`)
    return (await r.json()).answer
  }
  return {
    /** 이 묶음의 답을 받을 수 있는지. 파일로 받는 답은 아직 없을 수 있다. */
    has: (id: string, kind: Kind) => !files || existsSync(`${files}/${id}.${kind}.json`),
    async ask(id: string, kind: Kind, q: Ask, n?: number): Promise<unknown> {
      if (files) { const x = JSON.parse(readFileSync(`${files}/${id}.${kind}.json`, 'utf8')); return n === undefined ? x : x[n] }
      const key = `${kind}:${id}:${n ?? ''}:${q.user.length}:${q.system.length}`
      if (old[key] === undefined) { old[key] = await send(kind, q); if (cache) writeFileSync(cache, JSON.stringify(old)) }
      return old[key]
    },
  }
}
/** 사람이나 다른 AI에게 그대로 보여 줄 물음 */
export const asText = (q: Ask) => `${q.system}\n\n────────\n\n${q.user}\n`
