// 글을 붙여 넣고 카드 하나를 펼친 화면을 찍는다: paste.mjs <주소> <글 파일(.json은 text)> <카드 제목> <그림 파일> [폭] [높이]
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const [url, file, title, out, w = '1440', h = '1000'] = process.argv.slice(2)
const raw = readFileSync(file, 'utf8'), text = file.endsWith('.json') ? JSON.parse(raw).text : raw
const b = await chromium.launch({ channel: 'chrome' })
const p = await b.newPage({ viewport: { width: +w, height: +h } })
p.setDefaultTimeout(5000)
p.on('console', (m) => m.type() === 'error' && console.log('콘솔 오류', m.text()))
p.on('pageerror', (e) => console.log('페이지 오류', e.message))
await p.goto(url)
await p.getByRole('button', { name: '내 공고 붙여넣기' }).click()
await p.locator('#mine').fill(text)
await p.getByRole('button', { name: '찾아보기' }).click()
await p.waitForTimeout(300)
console.log((await p.locator('main').innerText()).split('\n').filter(Boolean).slice(0, 400).join(' | ').slice(-1800))
if (title) await p.getByRole('button', { name: new RegExp(title) }).first().click().catch((e) => console.log('못 누름', e.message.split('\n')[0]))
await p.waitForTimeout(400)
await p.screenshot({ path: out })
await b.close()
