// 정답표가 있는 가상 공고로 규칙과 AI를 같은 시험지에 앉힌다.
//   node scripts/exam.ts <폴더> <묶음 글자, 예: JKL> [show] [--ai <누구>] [--lead] [--cache 파일] [--out 결과.json] [--dump 폴더]
//   --ai <누구>    who.ts에 적은 세 가지(ollama:<모델>, files:<폴더>, https://…)
//   --lead         시험을 통과한 모델로 보고, AI가 고른 것을 앞에 둘 때의 결과를 잰다
//   --dump <폴더>  AI에게 줄 물음을 글로 적어 둔다(files로 답을 받을 때 쓴다)
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { splitPlaces } from '../src/engine/segment.ts'
import { read, type Reading } from '../src/engine/read.ts'
import { applyEdits, editsFor } from '../src/engine/apply.ts'
import { askByRule, BANK, gapsOf } from '../src/engine/bank.ts'
import { routeOf, topicByRule } from '../src/engine/inbox.ts'
import { routeByAi } from '../src/ai/route.ts'
import { answersAsk, answered, inFront, merge, reviewAsk, spotted, type NoticeRead } from '../src/ai/notice.ts'
import { askRoute, type Answers, type Reviewed, type Routed } from '../src/ai/tasks.ts'
import type { Finding, Place } from '../src/engine/types.ts'
import { asker, asText } from './who.ts'

const args = process.argv.slice(2)
const flag = (k: string) => { const i = args.indexOf(k); return i < 0 ? undefined : args.splice(i, 2)[1] }
const who = flag('--ai'), out = flag('--out'), cache = flag('--cache'), dump = flag('--dump')
const lead = args.includes('--lead')
const [dir, groups, show] = args.filter((a) => a !== '--lead')
interface Gold {
  id: string; title: string; text: string
  conflicts: { id: string; kind: string; what: string; quotes: string[]; impact: string }[]
  traps: { quotes: string[]; why: string }[]
  answers: Record<string, { status: string; quote?: string }>
  inquiries: { title: string; body: string; route: string; target: string }[]
}
const golds = readdirSync(dir).filter((f) => new RegExp(`^[${groups}]\\d\\.json$`).test(f)).sort().map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Gold)

const ai = who ? asker(who, cache) : null

// ── 채점 ─────────────────────────────────────────────

type At = { place: string; start: number; end: number }
/** 인용이 원문의 어디인지. 띄어쓰기와 줄바꿈은 무시한다. */
function locate(places: Place[], quote: string): At[] {
  const found: At[] = [], q = quote.replace(/\s+/g, '')
  for (const p of places) {
    const pos: number[] = []
    let flat = ''
    for (let i = 0; i < p.text.length; i++) if (!/\s/.test(p.text[i])) { flat += p.text[i]; pos.push(i) }
    for (let at = flat.indexOf(q); at >= 0 && q; at = flat.indexOf(q, at + 1)) found.push({ place: p.id, start: pos[at], end: pos[at + q.length - 1] + 1 })
  }
  if (!found.length && quote.includes('\n')) return locate(places, quote.split('\n').sort((a, b) => b.length - a.length)[0])
  return found
}
const cross = (a: At, b: At) => a.place === b.place && a.start < b.end && b.start < a.end
/** 어긋남이 짚는 자리: 선택지마다 그 값이 적힌 줄 */
const touch = (f: Finding): At[][] => {
  const by = f.options.map((o) => o.facts.map((x) => ({ place: x.span.place, start: Math.min(x.line.start, x.span.start), end: Math.max(x.line.end, x.span.end) }))).filter((l) => l.length)
  return by.length > 1 ? by : f.spans.map((s) => [s])
}
function matches(f: Finding, qs: At[][]): boolean {
  const t = touch(f)
  if (f.check === '요일') return qs.some((q) => q.some((a) => t.flat().some((b) => cross(a, b))))
  for (let i = 0; i < t.length; i++) for (let j = 0; j < t.length; j++)
    if (i !== j && qs[0].some((a) => t[i].some((b) => cross(a, b))) && qs[1].some((a) => t[j].some((b) => cross(a, b)))) return true
  return false
}
/** 규칙이 찾은 것은 같은 자리를 짚어도 다른 이야기일 수 있어 검사 종류까지 맞아야 한다 */
const KIND: Record<string, RegExp> = { '날짜·시각': /값|요일|순서/, 요일: /요일|값/, '평가 방식': /평가 방식|배점|값|규칙/, 장소: /값|제출물|규칙/, '파일 형식': /파일 형식|값|규칙/, 제출물: /제출물|값|규칙/, 명칭: /값/ }
const pc = (a: number, b: number) => `${a}/${b}${b ? ` ${((a / b) * 100).toFixed(1)}%` : ''}`

interface Tally { gold: number; hit: number; high: number; highHit: number; said: number; right: number; trap: number; trapHit: number; kinds: Record<string, [number, number]>; checks: Record<string, [number, number]>; missed: string[]; extra: string[]; trapped: string[] }
const blank = (): Tally => ({ gold: 0, hit: 0, high: 0, highHit: 0, said: 0, right: 0, trap: 0, trapHit: 0, kinds: {}, checks: {}, missed: [], extra: [], trapped: [] })
function mark(t: Tally, g: Gold, places: Place[], found: Finding[]): Map<string, Finding[]> {
  const hitBy = new Map<string, Finding[]>()
  for (const c of g.conflicts) {
    const qs = c.quotes.map((q) => locate(places, q))
    const m = found.filter((f) => (f.source === 'ai' || (KIND[c.kind]?.test(f.check) ?? true)) && matches(f, qs))
    t.gold++; t.kinds[c.kind] ??= [0, 0]; t.kinds[c.kind][1]++
    if (c.impact === 'high') t.high++
    if (m.length) { hitBy.set(c.id, m); t.hit++; t.kinds[c.kind][0]++; if (c.impact === 'high') t.highHit++ }
    else t.missed.push(`${g.id} ${c.id} [${c.kind}·${c.impact}] ${c.what}\n      ${c.quotes.map((q) => q.replace(/\s*\n\s*/g, ' / ').slice(0, 100)).join('\n      ')}`)
  }
  const good = new Set([...hitBy.values()].flat())
  t.said += found.length; t.right += good.size
  for (const f of found) {
    const c = t.checks[f.source === 'ai' ? 'AI' : f.check] ??= [0, 0]
    c[1]++
    if (good.has(f)) { c[0]++; continue }
    t.extra.push(`${g.id} ${f.source === 'ai' ? 'AI' : '규칙'} (${f.check}) ${f.title}: ${f.options.map((o) => o.label.slice(0, 90)).join(' ↔ ')}`)
  }
  for (const x of g.traps) {
    t.trap++
    const qs = x.quotes.map((q) => locate(places, q))
    const m = found.find((f) => !good.has(f) && qs.length > 1 && matches(f, qs))
    if (m) { t.trapHit++; t.trapped.push(`${g.id} ${m.source === 'ai' ? 'AI' : '규칙'} ${m.title} | ${x.why}`) }
  }
  return hitBy
}

const rule = blank(), alone = blank(), both = blank()
const front = { sure: [0, 0], maybe: [0, 0] }
const fix = { n: 0, gone: 0, clean: 0, none: 0, left: [] as string[] }
const ans: { doc: string; q: string; gold: string; rule: string; ai?: string }[] = []
const inq: { doc: string; i: number; title: string; route: string; target: string; rule: [string, string]; ai?: [string, string]; ask?: string }[] = []
const real = (fs: Finding[]) => fs.filter((f) => f.kind === 'conflict' || f.check === '제출물')
const need = (places: Place[]) => askByRule(places).filter((v) => v.status !== 'na').map((v) => v.item)

if (dump) mkdirSync(dump, { recursive: true })

// 공고마다 두 번 묻는다. 동시에 묻는 수는 PAR로 정한다
const reads = new Map<string, NoticeRead>()
const t0 = Date.now()
const jobs = golds.map((g) => async () => {
  const places = splitPlaces(g.text), a = reviewAsk(places), b = answersAsk(places, need(places))
  if (dump) { writeFileSync(`${dump}/${g.id}.review.txt`, asText(a)); writeFileSync(`${dump}/${g.id}.answers.txt`, asText(b)) }
  if (ai) reads.set(g.id, { spots: spotted(places, (await ai.ask(g.id, 'review', a)) as Reviewed), answers: answered(places, (await ai.ask(g.id, 'answers', b)) as Answers), lead })
})
await Promise.all(Array.from({ length: Number(process.env.PAR ?? 2) }, async () => { while (jobs.length) await jobs.shift()!() }))
const readSec = (Date.now() - t0) / 1000

const later: (() => Promise<void>)[] = []
const routes: Record<string, string[]> = {}
for (const g of golds) {
  const places = splitPlaces(g.text), got = reads.get(g.id), r = read(places)
  const add = (x: Reading) => { if (got) x.findings = merge(x, got.spots); return x }
  mark(rule, g, places, real(r.findings))
  if (got) mark(alone, g, places, merge({ ...r, findings: [] }, got.spots))
  const all = add(read(places)), hitBy = mark(both, g, places, real(all.findings))
  const hits = new Set([...hitBy.values()].flat())
  for (const f of real(all.findings)) { const c = front[inFront(f, got) ? 'sure' : 'maybe']; c[1]++; if (hits.has(f)) c[0]++ }

  // 고치기: 값을 고를 수 있는 선택지를 하나씩 골라 반영하고 처음부터 다시 읽는다
  const base = new Set(all.findings.map((f) => f.check + f.title))
  for (const f of all.findings) for (const o of f.options) {
    if (!o.value) continue
    fix.n++
    const edits = editsFor(places, all.facts, f, { type: 'value', value: o.value })
    if (!edits.length) { fix.none++; fix.left.push(`${g.id} 수정안 없음 ${f.title} → ${o.label}`); continue }
    const next = add(read(applyEdits(places, edits))).findings
    const same = next.some((x) => x.id === f.id || (x.check === f.check && x.title === f.title && x.source === f.source)), fresh = next.filter((x) => !base.has(x.check + x.title))
    if (!same) fix.gone++
    if (!same && !fresh.length) fix.clean++
    else fix.left.push(`${g.id} ${same ? '고쳐도 남음' : '새로 생김'} ${f.title} → ${o.label}: ${edits.map((e) => `${e.before}→${e.after}`).join(', ')} ${fresh.map((x) => x.title).join()}`)
  }

  // 공고에 답이 있는지
  const verdicts = askByRule(places)
  for (const v of verdicts) ans.push({ doc: g.id, q: v.item.id, gold: g.answers[v.item.id]?.status, rule: v.status, ai: got && v.status !== 'na' ? got.answers[v.item.id]?.status ?? 'absent' : undefined })

  // 문의가 무엇을 묻는지
  const list = [...all.findings, ...gapsOf(places, verdicts)], conflicts = all.findings.filter((f) => f.kind === 'conflict')
  const nameOf = (topic: string, id?: string) => [...hitBy].find(([, fs]) => fs.some((f) => f.id === id))?.[0] ?? topic
  g.inquiries.forEach((q, i) => {
    const p = { id: `${i}`, title: q.title, body: q.body }
    const a = routeOf(topicByRule(p), verdicts, list, p)
    const row: (typeof inq)[number] = { doc: g.id, i, title: q.title, route: q.route, target: q.target, rule: [a.route, nameOf(a.topic, a.findingId)] }
    inq.push(row)
    const shown = conflicts.map((f) => ({ title: f.title, values: f.options.map((o) => o.label.slice(0, 80)) }))
    if (dump) { const x = askRoute(p, BANK, shown); if (!i) routes[g.id] = [x.system]; routes[g.id].push(`문의 ${i + 1}\n${x.user}`) }
    if (ai?.has(g.id, 'route')) later.push(async () => {
      const l = await routeByAi(p, { verdicts: verdicts.map((v) => ({ ...v, split: false })), all: list, conflicts }, async (s) => {
        const x = askRoute(p, BANK, s.map((c) => ({ ...c, values: c.values.map((v) => v.slice(0, 80)) })))
        const said = (await ai.ask(g.id, 'route', { ...x, data: { title: p.title, body: p.body, conflicts: s } }, i)) as Routed
        return s.length ? said : { ...said, pick: /^C\d/.test(said.pick) ? '고유' : said.pick }
      })
      row.ask = l.ask
      const v = verdicts.find((x) => x.item.id === l.topic)
      row.ai = [l.topic === '오류' || l.topic === '개인' ? 'person' : l.topic === '아님' ? 'none' : v?.status === 'answered' && !list.some((f) => f.id === l.findingId && f.kind === 'conflict') ? 'answered' : 'decide', nameOf(l.topic, l.findingId)]
    })
  })
}
if (dump) for (const [id, ls] of Object.entries(routes)) writeFileSync(`${dump}/${id}.route.txt`, `${ls[0]}\n\n────────\n\n${ls.slice(1).join('\n\n')}\n`)
await Promise.all(Array.from({ length: Number(process.env.PAR ?? 2) }, async () => { while (later.length) await later.shift()!() }))

// ── 결과 ─────────────────────────────────────────────

const line = (n: string, t: Tally) => `  ${n} 찾음 ${pc(t.hit, t.gold)} (중요 ${pc(t.highHit, t.high)}) | 낸 것 ${t.said} 가운데 맞은 것 ${pc(t.right, t.said)} | 함정에 걸림 ${pc(t.trapHit, t.trap)}`
const kinds = (t: Tally) => Object.entries(t.kinds).sort((a, b) => b[1][1] - a[1][1]).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(', ')
console.log(`공고 ${golds.length}건${who ? ` · AI ${who}` : ''}`)
console.log(`[어긋남]\n${line('규칙만', rule)}\n    ${kinds(rule)}`)
if (reads.size) console.log(`${line('AI만  ', alone)}\n    ${kinds(alone)}\n${line('함께  ', both)}\n    화면에서는: 서로 다르게 적힌 곳 ${front.sure[1]}건 중 맞음 ${front.sure[0]} | 확인해 볼 것 ${front.maybe[1]}건 중 맞음 ${front.maybe[0]}`)
console.log(`[고친 뒤 다시 읽기] 고른 경우 ${fix.n} | 어긋남이 사라짐 ${pc(fix.gone, fix.n)} | 새 어긋남도 없음 ${pc(fix.clean, fix.n)} | 수정안 없음 ${fix.none}`)
const has = (s?: string) => s === 'answered'
const fit = ans.filter((a) => a.gold !== 'na' && a.rule !== 'na')
const bin = (k: 'rule' | 'ai', l = fit) => { const lack = l.filter((a) => !has(a.gold)), say = l.filter((a) => !has(a[k])), tp = say.filter((a) => !has(a.gold)).length; return `맞음 ${pc(l.filter((a) => has(a[k]) === has(a.gold)).length, l.length)} (답 부족이라 한 것 가운데 맞음 ${pc(tp, say.length)}, 부족한 것 가운데 찾음 ${pc(tp, lack.length)})` }
console.log(`[공고에 답이 있는지] 해당 없음 판정 ${pc(ans.filter((a) => (a.gold === 'na') === (a.rule === 'na')).length, ans.length)}\n  규칙 ${bin('rule')}`)
if (reads.size) {
  const same = fit.filter((a) => has(a.ai) === has(a.rule)), apart = fit.filter((a) => has(a.ai) !== has(a.rule))
  console.log(`  AI   ${bin('ai')}\n  둘이 같음 ${same.length}개 중 맞음 ${pc(same.filter((a) => has(a.rule) === has(a.gold)).length, same.length)} | 갈림 ${apart.length}개 중 AI가 맞음 ${apart.filter((a) => has(a.ai) === has(a.gold)).length}`)
}
const right = (q: (typeof inq)[number], k: 'rule' | 'ai') => q[k]![1] === q.target || ((q.target === '오류' || q.target === '개인') && q[k]![0] === 'person')
const inbox = (k: 'rule' | 'ai', l = inq) => `갈래 ${pc(l.filter((q) => q[k]![0] === q.route).length, l.length)} | 무엇을 묻는지 ${pc(l.filter((q) => right(q, k)).length, l.length)}`
console.log(`[문의] 규칙 ${inbox('rule')}`)
const told = inq.filter((q) => q.ai)
if (told.length) {
  const same = told.filter((q) => q.ai![1] === q.rule[1]), apart = told.filter((q) => q.ai![1] !== q.rule[1])
  console.log(`  AI   ${inbox('ai', told)}\n  둘이 같음 ${same.length}건 중 맞음 ${same.filter((q) => right(q, 'ai')).length} | 갈림 ${apart.length}건 중 AI가 맞음 ${apart.filter((q) => right(q, 'ai')).length}, 규칙이 맞음 ${apart.filter((q) => right(q, 'rule')).length}`)
}
if (who && !who.startsWith('files:')) console.log(`(공고 읽기 ${readSec.toFixed(0)}초)`)
if (show) {
  const of = (n: string, t: Tally) => `\n── ${n}\n[놓침]\n${t.missed.join('\n')}\n[정답표에 없는 것]\n${t.extra.join('\n')}\n[함정]\n${t.trapped.join('\n')}`
  console.log(of('규칙만', rule)); if (reads.size) console.log(of('AI만', alone) + of('함께', both))
  console.log(`\n[고친 뒤]\n${fix.left.join('\n')}`)
  console.log(`\n[답 판정이 다른 것]\n${ans.filter((a) => (a.gold === 'na') !== (a.rule === 'na') || (a.gold !== 'na' && (has(a.gold) !== has(a.rule) || (a.ai && has(a.ai) !== has(a.gold))))).map((a) => `${a.doc} ${a.q} ${BANK.find((b) => b.id === a.q)!.short} 정답 ${a.gold} | 규칙 ${a.rule}${a.ai ? ` | AI ${a.ai}` : ''}`).join('\n')}`)
  console.log(`\n[문의가 다른 것]\n${inq.filter((q) => !right(q, 'rule') || (q.ai && !right(q, 'ai'))).map((q) => `${q.doc}#${q.i} ${q.title.slice(0, 40)} | 정답 ${q.route}·${q.target} | 규칙 ${q.rule.join('·')}${q.ai ? ` | AI ${q.ai.join('·')} "${q.ask}"` : ''}`).join('\n')}`)
}
if (out) writeFileSync(out, JSON.stringify({ who: who ?? null, notices: golds.map((g) => g.id), rule, ai: reads.size ? alone : null, both: reads.size ? both : null, front, fix, answers: ans, inquiries: inq }, null, 1))
