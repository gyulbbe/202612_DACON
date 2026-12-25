// 체험용 두 공고에 대한 AI 답을 미리 받아 저장한다: node scripts/record.ts --ai <누구> --name <모델 이름> [--lead] [--cache 파일] [--dump 폴더]
// 누구에게 묻는지는 who.ts를 본다. 화면에는 이 결과를 언제나 "저장된 AI 판정"이라고 밝힌다.
import { mkdirSync, writeFileSync } from 'node:fs'
import { BANK, askByRule } from '../src/engine/bank.ts'
import { answersAsk, answered, drafted, redraftAsk, reviewAsk, spotted, toRedraft, type NoticeRead } from '../src/ai/notice.ts'
import { routeByAi, type Shown } from '../src/ai/route.ts'
import { askRoute, PROMPT_VERSION, type Answers, type Redrafted, type Reviewed, type Routed } from '../src/ai/tasks.ts'
import { openDesk, view } from '../src/state/desk.ts'
import { hitl } from '../src/data/hitl.ts'
import { virtual } from '../src/data/virtual.ts'
import type { Recorded } from '../src/ai/recorded.ts'
import { asker, asText } from './who.ts'

const args = process.argv.slice(2)
const flag = (k: string) => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1] }
const who = flag('--ai'), name = flag('--name') ?? '', dump = flag('--dump')
const ai = who ? asker(who, flag('--cache')) : null
const out: Recorded = { model: name, at: new Date().toLocaleDateString('sv-SE'), prompt: PROMPT_VERSION, samples: {} }
if (dump) mkdirSync(dump, { recursive: true })

for (const s of [hitl, virtual]) {
  const { places } = openDesk({ ...s, posts: [] })
  const a = reviewAsk(places), b = answersAsk(places, askByRule(places).filter((v) => v.status !== 'na').map((v) => v.item))
  if (dump) { writeFileSync(`${dump}/${s.id}.review.txt`, asText(a)); writeFileSync(`${dump}/${s.id}.answers.txt`, asText(b)) }
  const read: NoticeRead | undefined = ai ? { spots: spotted(places, (await ai.ask(s.id, 'review', a)) as Reviewed), answers: answered(places, (await ai.ask(s.id, 'answers', b)) as Answers), lead: args.includes('--lead') } : undefined
  // 값만 바꿔서는 맞출 수 없는 두 줄은 고친 글을 따로 받는다
  const pairs = read ? toRedraft(places, read.spots) : []
  if (dump && pairs.length) writeFileSync(`${dump}/${s.id}.redraft.txt`, asText(redraftAsk(places, pairs)))
  if (ai && read && pairs.length && ai.has(s.id, 'redraft')) read.spots = drafted(places, read.spots, pairs, (await ai.ask(s.id, 'redraft', redraftAsk(places, pairs))) as Redrafted)
  const v = view({ ...openDesk({ ...s, posts: [] }), ai: read })
  const shown: Shown = v.conflicts.map((f) => ({ title: f.title, values: f.options.map((o) => o.label.slice(0, 80)) }))
  if (dump) writeFileSync(`${dump}/${s.id}.route.txt`, `${askRoute({ title: '', body: '' }, BANK, shown).system}\n\n────────\n\n${s.posts.map((p, i) => `문의 ${i + 1}\n${askRoute(p, BANK, shown).user}`).join('\n\n')}\n`)
  if (!ai || !read) continue
  const route: Recorded['samples'][string]['route'] = {}
  if (ai.has(s.id, 'route')) for (const [i, p] of s.posts.entries()) route[p.id] = await routeByAi(p, v, async (c) => (await ai.ask(s.id, 'route', askRoute(p, BANK, c), i)) as Routed)
  out.samples[s.id] = { read, route }
}
if (ai) writeFileSync(new URL('../src/data/recorded.json', import.meta.url), JSON.stringify(out, null, 1) + '\n')
