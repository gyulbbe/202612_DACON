// 값만 바꿔서는 맞출 수 없는 두 줄을 AI가 고쳐 쓴 글을 살펴본다.
//   node scripts/redraft.ts <폴더> <묶음 글자, 예: JKL> --ai <누구> [--dump 폴더] [--out 결과.json] [show]
//   어긋난 두 줄은 같은 곳에 있는 review 답을 쓴다. 고쳐 쓴 글이 말이 되는지는 사람이나 다른 AI가 show로 읽고 판정한다.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { splitPlaces } from '../src/engine/segment.ts'
import { read } from '../src/engine/read.ts'
import { applyEdits, editsFor } from '../src/engine/apply.ts'
import { drafted, merge, redraftAsk, reviewAsk, spotted, toRedraft } from '../src/ai/notice.ts'
import type { Redrafted, Reviewed } from '../src/ai/tasks.ts'
import { asker, asText } from './who.ts'

const args = process.argv.slice(2)
const flag = (k: string) => { const i = args.indexOf(k); return i < 0 ? undefined : args.splice(i, 2)[1] }
const ai = asker(flag('--ai')!), dump = flag('--dump'), out = flag('--out')
const [dir, groups, show] = args
if (dump) mkdirSync(dump, { recursive: true })
const rows: Record<string, unknown>[] = [], n = { pairs: 0, asked: 0, drafts: 0, lines: 0, noted: 0, fresh: 0 }

for (const file of readdirSync(dir).filter((f) => new RegExp(`^[${groups}]\\d\\.json$`).test(f)).sort()) {
  const g = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')) as { id: string; text: string }
  const places = splitPlaces(g.text), found = spotted(places, (await ai.ask(g.id, 'review', reviewAsk(places))) as Reviewed), pairs = toRedraft(places, found)
  if (!pairs.length) continue
  n.pairs += pairs.length
  const q = redraftAsk(places, pairs)
  if (dump) writeFileSync(`${dump}/${g.id}.redraft.txt`, asText(q))
  if (!ai.has(g.id, 'redraft')) continue
  const r = read(places), before = new Set(r.findings.map((f) => f.check + f.title))
  const spots = drafted(places, found, pairs, (await ai.ask(g.id, 'redraft', q)) as Redrafted)
  for (const f of merge(r, spots).filter((x) => x.source === 'ai' && x.options.every((o) => !o.value))) for (const keep of [0, 1] as const) {
    n.asked++
    const draft = f.options[keep].draft
    const row: Record<string, unknown> = { id: g.id, title: f.title, right: f.options[keep].label, wrong: f.options[1 - keep].label, fixed: null }
    rows.push(row)
    if (!draft) continue
    const edits = editsFor(places, r.facts, f, { type: 'swap', keep, text: draft[0].text, more: draft.slice(1).map((x) => x.text) })
    const fresh = read(applyEdits(places, edits)).findings.filter((x) => x.kind === 'conflict' && !before.has(x.check + x.title)).map((x) => `${x.title}: ${x.options.map((o) => o.label).join(' ↔ ')}`)
    n.drafts++; n.lines += edits.length; n.noted += Number(edits.some((e) => e.note)); n.fresh += Number(fresh.length > 0)
    Object.assign(row, { fixed: edits.map((e) => ({ where: e.where, before: e.lineBefore.replace(/\t/g, ' | '), after: e.lineAfter.replace(/\t/g, ' | '), note: e.note })), fresh })
  }
}
if (out) writeFileSync(out, JSON.stringify(rows, null, 1))
if (show) for (const [i, r] of rows.entries()) {
  console.log(`\n${i + 1}. ${r.id} ${r.title}\n   맞는 줄: ${r.right}\n   다른 줄: ${r.wrong}`)
  for (const e of (r.fixed as { where: string; before: string; after: string; note?: string }[] | null) ?? []) console.log(`   → [${e.where}] ${e.after}${e.before === r.wrong ? '' : `   (원래: ${e.before})`}${e.note ? `\n     ! ${e.note}` : ''}`)
  if (!r.fixed) console.log('   → 초안 없음')
  if ((r.fresh as string[] | undefined)?.length) console.log(`     ! 새로 어긋남 ${(r.fresh as string[]).join(' / ')}`)
}
console.log(`\n두 줄 ${n.pairs}쌍, 물은 경우 ${n.asked}번, 초안 ${n.drafts}개(고친 줄 ${n.lines}), 코드가 알린 것 ${n.noted}, 코드가 새로 찾은 어긋남 ${n.fresh}`)
