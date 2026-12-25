// 시나리오 두 개를 처음부터 끝까지 눌러 보는 확인: node scripts/walk.mjs [주소] [그림을 남길 폴더]
// 배포한 주소에도 그대로 쓴다. 기대한 글이 화면에 없거나 콘솔 오류가 나면 실패로 끝난다.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
const [base = 'http://localhost:5183/', out] = process.argv.slice(2)
if (out) mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())
const errs = []

async function walk(name, w, h, run) {
  const phone = w < 700
  const p = await (await b.newContext({ viewport: { width: w, height: h }, hasTouch: phone, isMobile: phone })).newPage()
  p.setDefaultTimeout(6000)
  p.on('console', (m) => m.type() === 'error' && errs.push(`${name}: ${m.text()}`)); p.on('pageerror', (e) => errs.push(`${name}: ${e}`))
  let n = 0
  const act = {
    p,
    see: (t) => p.getByText(t).first().waitFor({ state: 'visible' }),
    tap: async (t) => { await p.getByRole('button', { name: t }).last().click(); await p.waitForTimeout(200) },
    row: async (t) => { await p.getByRole('button', { name: t }).first().click(); await p.waitForTimeout(200) },
    pick: async (t) => { await p.getByRole('radio', { name: t }).first().check(); await p.waitForTimeout(200) },
    shot: async (t) => { if (out) await p.screenshot({ path: `${out}/${name}-${String(++n).padStart(2, '0')}-${t}.png` }) },
  }
  try { await p.goto(base, { waitUntil: 'networkidle' }); await run(act); console.log('통과', name) }
  catch (e) { errs.push(`${name}: ${String(e).split('\n')[0]}`); console.log('실패', name) }
  await p.context().close()
}

/** 장면 1. 올리기 전: 여섯 곳을 정하고, 하나는 미뤘다가 마저 정한다 */
const before = async ({ see, tap, row, pick, shot }) => {
  await row(/가상 대회, 올리기 전/); await see('6곳이 서로 다르게 적혀 있습니다'); await shot('찾음')
  await pick(/3월 15일/); await tap(/^다음 항목/)
  await pick(/1~4명/); await tap(/^다음 항목/)
  await pick(/^PDF/); await tap(/^다음 항목/)
  await tap('나중에 정하기')
  await pick(/3월 26일\(금\)/); await tap(/^다음 항목/)
  await pick(/대표 한 사람/); await see(/AI가 쓴 초안입니다/); await shot('AI 초안'); await tap('이 문장으로 고치기')
  await shot('하나를 미룸')
  await row(/예선 평가 방식/); await pick(/심사위원 70%/); await see('꼭 정할 것을 다 봤습니다')
  await tap(/맞추러 가기/); await see('고칠 곳 6'); await see(/같은 값이 적힌 다른 2곳은 그대로 둡니다/); await shot('맞추기')
  await tap('공고에 반영하고 다시 확인'); await see('6건을 6곳에 맞췄습니다'); await see(/새로 어긋난 곳을 찾지 못했습니다/); await shot('반영한 뒤')
}
/** 장면 2. 올린 뒤: 답이 없는 문의에서 시작해 정하고, 공고와 공지와 답변을 함께 맞춘다 */
const after = async ({ see, tap, row, pick, shot }) => {
  await row(/가상 대회, 올린 뒤/); await row(/^문의함/); await see('문의 10')
  await row(/10쪽 분량 제한/); await see('"분량 범위"의 답이 공고에 없습니다.'); await shot('문의')
  await tap('정하러 가기'); await pick(/모두 포함/); await shot('정함')
  await row(/^예선 기획서 제출 마감/); await pick(/3월 15일/)
  await tap(/맞추러 가기/); await see('변경 공지 초안'); await shot('맞추기')
  await tap('공고에 반영하고 다시 확인'); await see('2건을 2곳에 맞췄습니다')
  await tap(/문의 3건 답변하기/); await see('답변 초안 · 2건에 함께 사용'); await see('답변의 날짜와 숫자가 공고와 같습니다.'); await shot('답변')
  await tap('답변함으로 표시'); await row(/^기록/); await see('바뀐 기록 2'); await shot('기록')
}
/** 직접 붙여 넣기: 지어낸 예시를 넣고 찾는다. AI 서버가 없어도 여기까지는 되어야 한다 */
const paste = async ({ see, tap, row, shot }) => {
  await row('내 공고 붙여넣기'); await tap('지어낸 예시 넣기'); await tap('찾아보기'); await see(/곳이 서로 다르게 적혀 있습니다/); await shot('붙여넣기')
}
for (const [size, w, h] of [['넓은 화면', 1440, 900], ['휴대폰', 390, 844]]) {
  await walk(`${size} 올리기 전`, w, h, before)
  await walk(`${size} 올린 뒤`, w, h, after)
  await walk(`${size} 붙여넣기`, w, h, paste)
}
await b.close()
if (errs.length) { console.log(errs.join('\n')); process.exit(1) }
console.log('모두 통과, 콘솔 오류 없음')
