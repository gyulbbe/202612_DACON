import { isQuestion, touches } from '../engine/inbox.ts'
import type { Link, View } from '../state/desk.ts'
import { linkByRule, linkTo, withAlt } from '../state/desk.ts'
import type { Post } from '../data/types.ts'
import type { Routed } from './tasks.ts'

export type Shown = { title: string; values: string[] }[]
/**
 * 문의 하나를 AI에게 읽히고, 고른 답을 코드로 한 번 더 본다.
 * 작은 모델은 목록 맨 앞의 어긋남을 습관처럼 고르기도 해서, 글과 이어지지 않으면 어긋남을 빼고 다시 묻는다.
 */
export async function routeByAi(p: Post, v: Pick<View, 'verdicts' | 'all' | 'conflicts'>, ask: (shown: Shown) => Promise<Routed>): Promise<Link> {
  const rule = linkByRule(p, v)
  let r = await ask(v.conflicts.map((f) => ({ title: f.title, values: f.options.map((o) => o.label.slice(0, 80)) })))
  const c = /^C(\d+)$/.exec(r.pick), f = c && v.conflicts[Number(c[1]) - 1]
  if (f && touches(`${p.title}\n${p.body}`, f)) return withAlt({ topic: '어긋남', findingId: f.id, ask: r.ask, by: 'ai' }, rule)
  if (c) r = await ask([])
  const ai = linkTo(r.pick, r.ask, v.all, p)
  // AI가 "이 대회에만 있는 질문"이나 "질문이 아님"이라고 했는데 규칙은 갈 곳을 찾았으면 규칙을 앞세우고 AI의 답은 함께 보여 준다
  if ((r.pick === '고유' && !ai.findingId && rule.topic !== '고유' && !/오류|개인|아님/.test(rule.topic)) || (r.pick === '아님' && isQuestion(p.title))) return { ...withAlt({ ...rule, ask: r.ask }, ai), by: 'rule' }
  return withAlt(ai, rule)
}
