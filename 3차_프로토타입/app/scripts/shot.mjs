// 화면 캡처: node scripts/shot.mjs <url> <out.png> [w] [h] [full]
import { chromium } from 'playwright'
const [url, out, w = '1440', h = '900', full] = process.argv.slice(2)
const b = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 })
const errs = []
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
p.on('pageerror', (e) => errs.push(String(e)))
await p.goto(url, { waitUntil: 'networkidle' })
await p.evaluate(() => document.fonts.ready)
await p.screenshot({ path: out, fullPage: full === 'full' })
console.log(errs.length ? errs.join('\n') : 'no console errors')
await b.close()
