// 글 하나를 읽어 찾은 것을 보여 준다: one.ts <파일|example>
import { readFileSync } from 'node:fs'
import { splitPlaces } from '../src/engine/segment.ts'
import { read, unread } from '../src/engine/read.ts'
import { example } from '../src/data/example.ts'
const f = process.argv[2]
const r = read(splitPlaces(f === 'example' ? example : readFileSync(f, 'utf8')))
for (const x of r.findings) console.log(x.kind, x.check, x.title, '|', x.options.map((o) => `${o.label} ← ${o.facts.map((y) => y.line.text.trim().slice(0, 50)).join(' ; ')}`).join('  ↔  ') || x.why)
console.log('읽은 값', r.mentions.length, '비교하지 못함', unread(r).map((m) => `${m.raw} (${m.line.text.trim().slice(0, 40)})`).join(' / '))
