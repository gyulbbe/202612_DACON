import Anthropic from '@anthropic-ai/sdk'
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema'
import { BANK } from '../../src/engine/bank.ts'
import { askAnswers, askRedraft, askReview, askRoute, PROMPT_VERSION, type Pair, type Row } from '../../src/ai/tasks.ts'
import type { Ask } from '../../src/ai/client.ts'

/*
  브라우저와 AI 사이에 있는 작은 서버.
  - 지시문은 여기서만 만든다. 바깥에서 지시문을 보낼 수 없으므로 다른 용도로 쓰기 어렵다.
  - AI의 답은 정해 둔 목록 안에 있을 때만 돌려준다. 벗어나면 실패로 알리고, 앱은 코드로 처리한다.
  - 받은 글은 저장하거나 기록하지 않는다.
  - 모델은 MODEL 한 줄로 바꾼다. claude-로 시작하면 Claude API, 나머지는 Cloudflare Workers AI를 쓴다.
*/
export interface Env {
  AI?: { run(model: string, input: unknown): Promise<unknown> }
  /** Claude 모델을 쓸 때만. wrangler secret put ANTHROPIC_API_KEY 로 넣고 저장소에는 적지 않는다. */
  ANTHROPIC_API_KEY?: string
  /** 한 사람이 1분에 보낼 수 있는 수를 막는다 */
  LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> }
  MODEL: string
  /** 이 모델이 시험(scripts/exam.ts)에서 낸 어긋남의 90% 이상이 맞았으면 'yes'. 화면에서 앞에 보인다. */
  LEAD?: string
  /** 허락한 앱 주소. 쉼표로 여러 개 */
  ORIGINS: string
}
type Body =
  | { task: 'route'; title: string; body: string; conflicts: { title: string; values: string[] }[] }
  | { task: 'review'; rows: Row[] }
  | { task: 'answers'; rows: Row[]; ids: string[] }
  | { task: 'redraft'; rows: Row[]; pairs: Pair[] }

/** 한 번에 읽는 줄 수. 데이커 공고 25건 가운데 가장 긴 것이 301줄이었다. */
const MOST = 400
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const row = (v: unknown): Row => ({ where: str((v as Row)?.where, 60), text: str((v as Row)?.text, 400) })
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : [])

export function build(b: Body): Ask | null {
  if (b.task === 'route') {
    const q = { title: str(b.title, 120), body: str(b.body, 900) }
    if (!q.title && !q.body) return null
    return askRoute(q, BANK, list(b.conflicts, 20).map((c) => ({ title: str(c?.title, 60), values: list(c?.values, 4).map((x) => str(x, 80)) })))
  }
  // 너무 긴 공고를 조용히 자르면 뒷부분을 읽은 것처럼 보인다. 그래서 받지 않는다고 알린다.
  const rows = list((b as { rows?: unknown }).rows, MOST + 1).map(row)
  if (rows.length < 2 || rows.length > MOST) return null
  if (b.task === 'review') return askReview(rows)
  if (b.task === 'answers') {
    const items = BANK.filter((x) => list(b.ids, BANK.length).includes(x.id))
    return items.length ? askAnswers(rows, items) : null
  }
  if (b.task === 'redraft') {
    const pairs = list(b.pairs, 20).map((p): Pair => ({ a: Number(p?.a), b: Number(p?.b), what: str(p?.what, 40) })).filter((p) => p.a !== p.b && [p.a, p.b].every((n) => Number.isInteger(n) && n >= 1 && n <= rows.length))
    return pairs.length ? askRedraft(rows, pairs) : null
  }
  return null
}

/** 모델이 앞뒤에 다른 말을 붙여도 JSON만 꺼낸다 */
export function pull(raw: unknown): Record<string, unknown> | null {
  const r = raw as { response?: unknown; choices?: { message?: { content?: string } }[] }
  const v = r?.response ?? r?.choices?.[0]?.message?.content
  if (v && typeof v === 'object') return v as Record<string, unknown>
  const m = /\{[\s\S]*\}/.exec(String(v ?? ''))
  try { return m ? JSON.parse(m[0]) : null } catch { return null }
}
/** 답이 정해 둔 모양과 목록을 지켰는지 본다 */
export function valid(a: Record<string, unknown> | null, q: Ask): boolean {
  return fits(a, q.schema as Shape)
}
interface Shape { required: string[]; properties: Record<string, { type: string; enum?: string[]; minimum?: number; maximum?: number; maxItems?: number; maxLength?: number; items?: Shape }> }
function fits(a: Record<string, unknown> | null, s: Shape): boolean {
  return Boolean(a) && s.required.every((k) => {
    const p = s.properties[k], v = a![k]
    if (p.type === 'array') return Array.isArray(v) && v.length <= (p.maxItems ?? 50) && v.every((x) => fits(x as Record<string, unknown>, p.items!))
    if (p.enum) return p.enum.includes(String(v))
    if (p.type === 'integer') return Number.isInteger(v) && Number(v) >= (p.minimum ?? 0) && Number(v) <= (p.maximum ?? 1e6)
    return typeof v === 'string' && v.length <= (p.maxLength ?? 1000)
  })
}

/** 답이 될 JSON 글을 받아 온다 */
export type Run = (env: Env, q: Ask) => Promise<unknown>
const byCloudflare: Run = (env, q) => env.AI!.run(env.MODEL, {
  messages: [{ role: 'system', content: `${q.system}\n\n답은 ${(q.schema as Shape).required.join(', ')}만 있는 JSON 객체 하나로만 적는다. 다른 말은 쓰지 않는다.` }, { role: 'user', content: q.user }],
  temperature: 0, max_tokens: Math.max(400, q.max ?? 0),
})
const byClaude: Run = async (env, q) => {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 50_000 })
  const r = await client.messages.create({
    model: env.MODEL, max_tokens: 16_000, system: q.system, messages: [{ role: 'user', content: q.user }],
    output_config: { effort: 'medium', format: jsonSchemaOutputFormat(q.schema as { type: 'object' }) },
  })
  // 거절했거나 중간에 끊긴 답은 쓰지 않는다
  if (r.stop_reason !== 'end_turn') throw new Error(`stop ${r.stop_reason}`)
  return { response: r.content.map((b) => (b.type === 'text' ? b.text : '')).join('') }
}

export default {
  async fetch(req: Request, env: Env, _ctx?: unknown, run: Run = env.MODEL.startsWith('claude-') ? byClaude : byCloudflare): Promise<Response> {
    const from = req.headers.get('origin') ?? ''
    const ok = env.ORIGINS.split(',').map((x) => x.trim()).includes(from)
    const head = { 'access-control-allow-origin': ok ? from : 'null', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' }
    const say = (status: number, body: unknown) => Response.json(body, { status, headers: head })
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: head })
    if (req.method !== 'POST' || !ok) return say(403, { error: '허락하지 않은 주소입니다.' })
    if (env.LIMIT && !(await env.LIMIT.limit({ key: req.headers.get('cf-connecting-ip') ?? 'x' })).success) return say(429, { error: '잠시 뒤에 다시 보내 주세요.' })
    const text = await req.text()
    if (text.length > 120_000) return say(413, { error: '글이 너무 깁니다.' })
    let q: Ask | null = null
    try { q = build(JSON.parse(text)) } catch { /* 아래에서 400으로 알린다 */ }
    if (!q) return say(400, { error: '읽을 수 없는 요청입니다.' })
    try {
      const out = pull(await run(env, q))
      return valid(out, q) ? say(200, { answer: out, model: env.MODEL, prompt: PROMPT_VERSION, lead: env.LEAD === 'yes' }) : say(502, { error: 'AI의 답이 정해 둔 목록에 없습니다.' })
    } catch { return say(503, { error: 'AI를 쓸 수 없습니다.' }) }
  },
}
