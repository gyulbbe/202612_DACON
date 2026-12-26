import type { Fact, Finding, Format, Line, Money, Num, Option, Place, Text, Value } from './types.ts'
import { EXCEPT, isTotal, OTHER_APPLY, otherGroup, PAST, samePlan, stageIn, thingsIn, thingsOf, TOTAL } from './label.ts'
import { likeness } from './compare.ts'
import { sentencesOf, toLines } from './segment.ts'
import { findFormats, findMoney, KO, koNum, show } from './values.ts'

/** 글자로 적힌 값을 견줄 때 쓰는 꼴: 띄어쓰기, 괄호, 층 표기 차이는 무시한다. */
export const plain = (t: string) => t.replace(/(\d+)\s*F\b/gi, '$1층').replace(/[「」『』"'“”‘’()[\]·,.\s]/g, '').toLowerCase()
const words = (t: string) => t.replace(/(\d+)\s*F\b/gi, '$1층').replace(/[「」『』"'“”‘’()[\],]/g, ' ').split(/\s+/).filter(Boolean)
/** 한쪽이 다른 쪽을 줄여 쓴 것이면 같은 것으로 본다. */
export function sameText(a: string, b: string): boolean {
  const x = plain(a), y = plain(b)
  if (!x || !y || x.includes(y) || y.includes(x)) return true
  const p = words(a), q = words(b)
  const lack = (s: string[], t: string) => s.filter((w) => !t.includes(plain(w)))
  return !lack(p, y).length || !lack(q, x).length
}

const fact = (n: number, line: Line, start: number, end: number, value: Value, attr: string, stage?: string): Fact => ({
  id: `n${n}`, span: { place: line.place, start, end }, raw: line.text.slice(start - line.start, end - line.start), value, line, subject: { stage, attr }, by: 'rule',
})

/** 같은 이름으로 묶인 글자 값이 서로 다르면 어긋남이다. */
function clash(id: string, title: string, facts: Fact[], weight: 'high' | 'low'): Finding | null {
  const opts: Option[] = []
  for (const f of facts) {
    const t = (f.value as Text).text
    const o = opts.find((o) => sameText((o.value as Text).text, t))
    if (!o) opts.push({ label: t, value: f.value, facts: [f] })
    else { o.facts.push(f); if (t.length > o.label.length) { o.label = t; o.value = f.value } }
  }
  if (opts.length < 2) return null
  return {
    id, kind: 'conflict', check: '값', title, weight, why: `같은 내용이 ${facts.length}곳에 적혀 있고 값이 ${opts.length}가지입니다.`,
    options: opts.sort((a, b) => b.facts.length - a.facts.length), spans: opts.flatMap((o) => o.facts.map((f) => f.span)), source: 'rule',
  }
}

// ── 주최, 제출처처럼 이름표가 붙은 값 ─────────────────────

const LABEL = /^\s*(?:[-•·○●▪*※□■◦]\s*)?(?:[가-하]\.\s*|\d{1,2}[.)]\s*)?(?:(?:공모전|대회|행사|해커톤)\s*)?(주\s*최|주\s*관|주최\s*[/·,]\s*주관|제출처|접수처|접수\s*방법|이메일|전자우편)(?:\s*(?:기관|사|처))?\s*[:：]\s*(.{2,60})$/
export function findLabeled(places: Place[]): Finding[] {
  const by = new Map<string, Fact[]>()
  const seals: Fact[] = []
  let n = 0
  for (const p of places) for (const l of toLines(p)) {
    const inline = /(주최|주관)[은는]\s+((?:사단법인|재단법인|\(사\)|\(재\))?\s*[가-힣A-Za-z]{3,20})[이가]\s*(?:맡|합|한)/.exec(l.text) ?? /(주최|주관)\s*기관(?:인|은|는|은|:)?\s+((?:사단법인|재단법인|\(사\)|\(재\))?\s*[가-힣A-Za-z]+(?:진흥원|재단|협회|센터|포럼|문화원|위원회|공사|대학교|연구원|학회|연합회|협의회|시청|구청|군청))/.exec(l.text)
    // "본 공모전을 주최하는 ○○재단은"
    const does = inline ? null : /(주최|주관)(?:하는|한)\s+((?:사단법인\s|재단법인\s|주식회사\s|\(사\)|\(재\)|㈜)?[가-힣A-Za-z]+(?:\s[가-힣A-Za-z]+)?)(?:은|는|이|가|에서)\s/.exec(l.text)
    if (does && !/^(?:기관|곳|측|쪽|대회|행사|공모전|이번|본|각종|다른)/.test(does[2])) {
      const at = l.start + does.index + does[0].indexOf(does[2])
      by.set(does[1], [...(by.get(does[1]) ?? []), fact(n++, l, at, at + does[2].length, { t: 'text', text: does[2].trim() }, does[1])])
      continue
    }
    // "상장은 ○○원장 명의로": 주최 기관과 이름이 비슷하지만 다를 때만 견준다
    const seal = inline ? null : /(?:상장|표창|수료증|상)[은과을는]?\s*[^.\n]{0,10}?((?:[가-힣A-Za-z]+\s)?[가-힣A-Za-z]{3,20}?)(?:장|총장|회장|이사장|원장)\s*(?:명의|이름)/.exec(l.text)
    if (seal) { const at = l.start + seal.index + seal[0].indexOf(seal[1]); seals.push(fact(n++, l, at, at + seal[1].length, { t: 'text', text: seal[1].trim() }, '주최')); continue }
    if (inline) {
      const at = l.start + inline.index + inline[0].length - inline[2].length
      by.set(inline[1], [...(by.get(inline[1]) ?? []), fact(n++, l, at, at + inline[2].length, { t: 'text', text: inline[2].trim() }, inline[1])])
      continue
    }
    const m = LABEL.exec(l.text)
    if (!m) continue
    const names = m[1].replace(/\s/g, '').split(/[/·,]/), start = l.end - m[2].length
    // "주최/주관: 가나시 / 다라재단"은 앞이 주최, 뒤가 주관이다
    const parts = names.length === 2 ? m[2].split(/\s+\/\s+/) : []
    names.forEach((k, i) => {
      const v = parts.length === 2 ? parts[i] : m[2], at = parts.length === 2 ? start + m[2].indexOf(v, i ? parts[0].length : 0) : start
      by.set(k, [...(by.get(k) ?? []), fact(n++, l, at, at + v.length, { t: 'text', text: v.trim() }, k)])
    })
  }
  for (const s of seals) {
    const t = (s.value as Text).text, orgs = ['주최', '주관'].flatMap((k) => (by.get(k) ?? []).map((f) => ({ k, f, like: likeness((f.value as Text).text, t) })))
    // 어느 기관과도 이름이 같지 않고, 한 곳과 많이 닮았으면 잘못 적은 것일 수 있다
    const top = orgs.sort((a, b) => b.like - a.like)[0]
    if (top && top.like >= 0.35 && !orgs.some((o) => sameText((o.f.value as Text).text, t))) by.set(top.k, [...by.get(top.k)!, s])
  }
  return [...by].flatMap(([k, fs]) => clash(`t-${k}`, k, fs, /처|방법|메일|우편/.test(k) ? 'high' : 'low') ?? [])
}

// ── 장소 ──────────────────────────────────────────────

const SPOT = /(?:관|홀|(?:회의|강의|세미나|실습|교육|전시|열람|상담|다목적|시청각|연습|작업|휴게)실|(?:큰|작은|회의)방|교육장|행사장|회의장|전시장|공연장|극장|창작소|센터|타워|캠퍼스|강당|빌딩|호텔|스퀘어|플라자|허브|라운지|스튜디오|시청|구청|군청|도청|본사|사옥|연구원|\d층|\dF|\d호)$/
const EVENTS: [RegExp, string][] = [
  [/시상식|시상/, '시상식'], [/오리엔테이션|설명회/, '오리엔테이션'], [/데모\s*데이/, '데모데이'], [/(?<!결과\s?|수상자\s?|팀\s?|명단\s?)발표(?!\s*(?:자료|일정|일\b|문|순서|용))|대면\s*심사|PT\s*심사/, '발표 평가'], [/해커톤/, '해커톤'], [/교육|강의|특강|멘토링/, '교육'],
]
const BREAK = /(?:은|는|을|를|에|에서|및|와|과|로|으로|이며|하고|[:：,~])$|^(?:장소|발표|심사|평가|대회|오프라인|온라인|본선|예선|결선|시상식|현장|개최|진행|당일|시간|일시|오전|오후|또는|혹은|최종|행사)$|\d[:시]|\d\s*[월일./]\s*\d?|^\(/
/** 줄에서 장소를 가리키는 말을 잘라 온다. */
export function spotIn(t: string): { start: number; end: number; text: string } | null {
  const labeled = /(?:장\s*소|어디서?|위\s*치)\s*[:：]\s*([^\n(※]{2,40})/.exec(t)
  if (labeled && !/추후|미정|별도|개별|공지/.test(labeled[1])) {
    const text = labeled[1].split(/\s{2,}|\s[-/]\s|,\s*(?=\d{1,2}[월./])|\.\s/)[0].trimEnd()
    const start = labeled.index + labeled[0].length - labeled[1].length
    return { start, end: start + text.length, text }
  }
  const toks = [...t.matchAll(/[^\s,]+,?/g)].map((m) => ({ s: m.index, raw: m[0], w: m[0].replace(/(?:에서|에|으로|로|이며|입니다|은|는|이|가)?[.,)\]’']*$/, '') }))
  for (let i = toks.length - 1; i >= 0; i--) {
    const clean = toks[i].w.replace(/^[‘'"“(]+/, '')
    if (!SPOT.test(clean) || clean.length < 2 || /기관$|유관|주관$|소관|심사위원회|지원센터$|콜센터/.test(clean)) continue
    let j = i
    while (j > 0 && i - j < 5 && !BREAK.test(toks[j - 1].raw.replace(/[)\]]$/, ''))) j--
    const start = toks[j].s + (/^[‘'"“(]+/.exec(toks[j].raw)?.[0].length ?? 0), end = toks[i].s + toks[i].w.length
    const text = t.slice(start, end)
    if (text.length >= 3) return { start, end, text }
  }
  return null
}
const WHERE = /장소|어디|오시는\s*길|찾아가|위치/
export function findSpots(places: Place[]): Finding[] {
  const by = new Map<string, Fact[]>()
  let n = 0
  for (const p of places) {
    if (p.kind === 'data' || p.kind === 'prize') continue
    for (const l of toLines(p)) {
      const under = WHERE.test(l.path[l.path.length - 1] ?? '')
      if (l.heading && !l.item && !under) continue
      const has = /장\s*소|어디서?\s*[:：]|에서\s*(?:개최|진행|열|엽|실시|합니다|하며|발표|시상|치)|오프라인|현장|대면/.test(l.text) || (l.item && EVENTS.some(([re]) => re.test(l.item!))) || /\d{1,2}[:시]/.test(l.text) || /(?:으?로)\s*(?:오시|오세|와\s*주|모이|모여|찾아)/.test(l.text) || WHERE.test(l.path[l.path.length - 1] ?? '')
      if (!has) continue
      const s = spotIn(l.text)
      if (!s) continue
      const around = [l.text.slice(0, s.start), l.item ?? '', ...[...l.path].reverse()]
      const ev = around.map((t) => EVENTS.find(([re]) => re.test(t))?.[1]).find(Boolean)
      const st = around.map(stageIn).find(Boolean)
      const key = ev ?? (st === '본선' || st === '결선' ? '본선' : /(?:장\s*소|어디서?)\s*[:：]/.test(l.text) || WHERE.test(l.path[l.path.length - 1] ?? '') ? '대회' : undefined)
      if (!key) continue
      by.set(key, [...(by.get(key) ?? []), fact(n++, l, l.start + s.start, l.start + s.end, { t: 'text', text: s.text }, '장소', st)])
    }
  }
  const out = [...by].flatMap(([k, fs]) => clash(`p-${k}`, `${k} 장소`, fs, 'high') ?? [])
  // 행사 이름이 달라도 같은 방 이름에 건물만 다르면 한쪽이 틀린 것이다: "○○대 창의관 1층 다목적홀" ↔ "○○대 산학협력관 1층 다목적홀"
  const all = [...by.values()].flat(), BUILDING = /(?:관|동|센터|타워|빌딩|캠퍼스)$/
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) {
    const x = words((a.value as Text).text), y = words((b.value as Text).text)
    if (x.length < 3 || x.length !== y.length || x[x.length - 1] !== y[y.length - 1] || !/(?:홀|실|강당|방|극장)$/.test(x[x.length - 1])) continue
    const odd = x.flatMap((w, k) => (w !== y[k] ? [k] : []))
    if (odd.length !== 1 || !BUILDING.test(x[odd[0]]) || !BUILDING.test(y[odd[0]]) || out.some((o) => [a, b].every((f) => o.spans.some((s) => s.place === f.span.place && s.start === f.span.start)))) continue
    const f = clash('p-room', `${x[x.length - 1]}이 있는 건물`, [a, b], 'high')
    if (f) return [...out, f]
  }
  return out
}

// ── 평가 지표 ─────────────────────────────────────────

const METRICS: [RegExp, string][] = [
  [/(?:Macro|Micro|Weighted)[\s-]*F1/i, ''], [/(?:매크로)?[\s-]*F1(?:[\s-]*Score)?/i, 'F1'], [/정확도|\bAccuracy\b/i, 'Accuracy'], [/\b(?:ROC[\s-]*)?AU(?:RO)?C\b/i, 'AUC'], [/\bN?RMSE\b/i, 'RMSE'], [/\bN?MAE\b/i, 'MAE'], [/\b[SW]MAPE\b/i, ''], [/\bMAPE\b/i, 'MAPE'], [/\bMSE\b/i, 'MSE'], [/\bQWK\b/i, 'QWK'], [/\bnDCG\b/i, 'nDCG'], [/\bR2\b|R²/i, 'R2'],
  [/\bmAP\b/, 'mAP'], [/\bm?IoU\b/i, 'IoU'], [/\bLog\s*Loss\b/i, 'LogLoss'], [/\bBLEU\b/i, 'BLEU'], [/\bROUGE(?:-\w)?\b/i, 'ROUGE'], [/\b(?:WER|CER)\b/, 'WER'], [/\bDice\b/i, 'Dice'],
]
/** 리더보드 순위를 매기는 지표가 자리마다 다른가 */
export function findMetric(places: Place[]): Finding[] {
  const facts: Fact[] = []
  let named = false
  for (const p of places) {
    if (p.kind === 'data' || p.kind === 'prize' || p.kind === 'top') continue
    for (const l of toLines(p)) {
      const cue = `${l.text} ${l.path[l.path.length - 1] ?? ''}`
      if (l.cells || !/산식|지표|리더보드|metric|채점|계산|오차|앞서|앞섭|순위/i.test(cue) || /예시|참고(?!\s*(?:해|하|바랍|부탁))|베이스라인/.test(l.text)) continue
      const hit = METRICS.flatMap(([re, name]) => { const m = re.exec(l.text); return m ? [{ name: name || m[0].replace(/[\s-]+/g, ' ').trim().toUpperCase(), at: m.index + /^[\s-]*/.exec(m[0])![0].length, end: m.index + m[0].length }] : [] })
      // "Macro F1"은 "F1"로도 읽히므로 긴 이름만 남긴다
      const best = hit.filter((h) => !hit.some((o) => o !== h && o.at <= h.at && h.end <= o.end && o.end - o.at > h.end - h.at))
      if (best.length !== 1) continue
      if (/산식|지표|metric|채점|계산|(?:점수|순위)[은는를을]?[^.]{0,30}(?:기준|산정|매기|매깁)/i.test(cue)) named = true
      facts.push(fact(facts.length, l, l.start + best[0].at, l.start + best[0].end, { t: 'text', text: best[0].name }, '평가 지표'))
    }
  }
  const f = named ? clash('t-metric', '평가 지표', facts, 'high') : null
  return f ? [f] : []
}

// ── 내는 곳 ───────────────────────────────────────────

const WAYS: [RegExp, string][] = [
  [/전자\s*우편|이메일|e-?mail|(?<!문자)메일|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/i, '전자우편'],
  [/누리집|홈페이지|웹\s*사이트|(?:대회|공모전|접수|신청|제출)\s*(?:페이지|화면|시스템|탭|사이트|메뉴)|포털|플랫폼|온라인(?:으로)?\s*(?:접수|제출|신청|시스템)|['‘"“[]\s*제출\s*['’"”\]]|제출\s*버튼|구글\s*폼|설문|온라인\s*접수|(?:접수|신청)\s*폼|업로드|탭에/, '누리집'],
  [/(?<!전자\s?)우편(?!\s*번호)|등기|택배|우체국/, '우편'],
  [/방문\s*(?:접수|제출)|직접\s*(?:방문|들고|가져)|현장\s*(?:접수|제출)/, '방문'],
]
const SENDS = /접수|제출|송부|보내|올려|올리|올립|업로드|회신|신청/
/** 바꾸거나 물려 달라는 연락, 주최 쪽이 보내는 연락, 다른 것을 신청하는 길은 내는 곳이 아니다 */
const NOT_SENDING = /(?:변경|교체|취소|철회|탈퇴)[은는을를이가]?\s|요청|예약|견학|(?:팀|분|자|명)(?:에|에게|께)\s*[^.]{0,20}(?:보냅니다|보내\s*(?:드|줍)|전송)|(?:접속\s*주소|초대\s*링크)/
/** 신청서와 제출물을 어디로 내라고 하는가. 두 문장이 말하는 길이 하나도 겹치지 않으면 어긋남이다. */
export function findWays(places: Place[]): Finding[] {
  const by = new Map<string, { f: Fact; ways: string[]; stage?: string }[]>()
  let n = 0
  for (const p of places) {
    if (p.kind === 'data' || p.kind === 'prize' || p.kind === 'form' || p.kind === 'ratio' || p.kind === 'top') continue
    for (const l of toLines(p)) {
      if ((l.heading && !l.item) || l.cells?.length === 1 || /[?？]\s*$/.test(l.text)) continue
      for (const s of sentencesOf(l)) {
        // 내려받는 곳, 알림이 오는 곳, 문의하는 곳은 내는 곳이 아니다
        const t = s.text.replace(/\S*(?:누리집|홈페이지|페이지|포털)\S*\s*(?:에서\s*)?(?:양식|서식)?[^,.]{0,14}(?:내려받|다운)\S*/g, '').replace(/\([^)]*(?:불가|받지\s*않|제외|안\s*됨)[^)]*\)/g, '')
        const lead = l.cells && l.item ? l.item : ''
        if (!(SENDS.test(`${lead} ${t}`) || (/등록/.test(t) && thingsIn(t).length)) || NOT_SENDING.test(`${lead} ${t}`) || OTHER_APPLY.test(`${lead} ${t}`) || /문의|질문|안내|결과(?!물)|알려|알림|통보|공지|발표(?!\s*자료)|답변|확인\s*메일|인증|회원\s*가입|동의|발송|드립|드려|드리|두겠|올려\s*두/.test(t) || EXCEPT.test(t)) continue
        const no = /(?:받지\s*않|불가|안\s*(?:됩|돼|받)|수\s*없)/.test(t)
        const ways = WAYS.filter(([re]) => re.test(no ? t.split(/,\s|(?:며|고|지만),?\s/)[0] : t)).map(([, w]) => w)
        if (!ways.length || (no && !/,\s|(?:며|고|지만),?\s/.test(t))) continue
        const things = thingsIn(t)
        const key = things[0] && !/신청서/.test(t) ? (/제안서|계획서/.test(things[0]) ? '기획서' : things[0]) : /신청|참가\s*접수/.test(`${/(?:접수|신청|응모)\s*(?:방법|처|경로)/.test(lead) ? '신청' : ''} ${t}`) && !/제출물|결과물|작품/.test(t) ? '참가 신청' : '제출물'
        const stage = stageIn(l.item ?? '') ?? l.path.map(stageIn).find(Boolean)
        by.set(key, [...(by.get(key) ?? []), { f: fact(n++, l, s.start, s.end, { t: 'text', text: ways.join('·') }, '내는 곳', stageIn(l.item ?? '')), ways, stage }])
      }
    }
  }
  // "결과물은 제출 메뉴에서"와 "서비스 링크와 설명서를 이메일로"처럼 부르는 말이 달라도 같은 단계에 내는 것이면 견준다
  const rows = [...by].filter(([k]) => k !== '참가 신청').flatMap(([k, xs]) => xs.map((x) => ({ k, x })))
  for (const st of new Set(rows.map((r) => r.x.stage))) {
    const mine = rows.filter((r) => r.x.stage === st)
    if (st && /^[1-4]차$/.test(st) && new Set(mine.map((r) => r.k)).size > 1 && mine.some((r) => r.k === '산출물' || r.k === '제출물')) by.set(`${st} 제출물`, mine.map((r) => r.x))
  }
  const out: Finding[] = []
  for (const [k, xs] of by) {
    const a = xs.find((x) => xs.some((y) => !x.ways.some((w) => y.ways.includes(w)) && y.f.line !== x.f.line))
    if (!a) continue
    const left = xs.filter((x) => x.ways.some((w) => a.ways.includes(w))), right = xs.filter((x) => !left.includes(x))
    if (out.some((o) => xs.every((x) => o.spans.some((s) => s.place === x.f.span.place && s.start === x.f.span.start)))) continue
    out.push({
      id: `t-way-${k}`, kind: 'conflict', check: '규칙', title: `${k} 내는 곳`, weight: 'high', why: '내는 곳이 적힌 데마다 다릅니다. 한쪽을 따른 참가자의 제출이 빠질 수 있습니다.',
      options: [left, right].map((g) => ({ label: [...new Set(g.flatMap((x) => x.ways))].join('·'), value: { t: 'stance' as const, topic: '내는곳', yes: g === left, label: [...new Set(g.flatMap((x) => x.ways))].join('·') }, facts: g.map((x) => ({ ...x.f, value: { t: 'stance' as const, topic: '내는곳', yes: g === left, label: x.ways.join('·') } })) })),
      spans: xs.map((x) => x.f.span), source: 'rule',
    })
  }
  return out
}

// ── 여러 형식 가운데 하나 ─────────────────────────────

const FILES = ['PDF', 'PPT', 'HWP', 'DOC', 'MP4', 'MOV', 'AVI', 'JPG', 'PNG']
/** 나란히 적은 형식 사이에 올 수 있는 말. "(권장)"이나 "(10MB 이하)" 같은 괄호는 건너뛴다. 문장이나 표의 칸, 다른 제출물 이름을 넘으면 따로 적은 형식이다. */
const BESIDE = /^(?:[(（][^()（）]*[)）]|[ ()（）,./·ㆍ*]|(?:또는|혹은|이나|나) *(?:이미지|그림|사진)|또는|혹은|이나|나|및|와|과|으?로|파일|형식|문서|아래아|MS|한글|워드|파워포인트|(?:각 ?)?\d+ ?[부개]|[가-힣]{1,4}[용본](?= ))*$/i
/** 형식 바로 뒤의 괄호 가운데 달리 부른 이름("(PPTX)")과 "(권장)", 그리고 그 형식만의 조건("(20MB 이하)", "(붙임 양식)"). "PDF(또는 HWP)"의 괄호는 조건이 아니다. */
const FAVOR = String.raw`(?: ?파일)? ?[(（]\s*(?:권장|추천|선호|우선|가능)\s*[)）]`, ALSO = String.raw`(?: ?파일)? ?[(（](?:[A-Za-z.,*/·ㆍ ]|한글|아래아|워드|파워포인트|파일)+[)）]`
export const TERM = String.raw`(?:${FAVOR}|${ALSO})*((?!${FAVOR}|${ALSO})(?: ?파일)? ?[(（](?![^()（）]*(?:${FILES.join('|')}))[^()（）]+[)）])`
const termOf = (s: string) => new RegExp(`^${TERM}`, 'i').exec(s), spaced = (x: string) => /\s[(（]/.test(x)
/** 용량, 쪽수, 시간, 화질. "1080p"는 쪽수가 아니다. */
const UNITS = [/\d\s*(?:KB|[MG]B?(?![a-z])|[KMG]byte|메가|기가)/i, /\d\s*(?:쪽|장|페이지|슬라이드|매|면)|(?<!\d)\d\d?\s*p(?![a-z])/i, /\d\s*(?:분|초)/, /(?<!\d)(?:\d{3,4}\s*p|\d\s*K)(?![a-z])/i]
const sized = (x: string) => UNITS.some((u) => u.test(x)), alike = (x: string, y: string) => UNITS.some((u) => u.test(x) && u.test(y))
/** 여러 형식을 적은 글을 "PDF(10MB 이하)로만"의 PDF 자리에 옮길 때 같은 조건이나 "파일"을 두 번 적지 않는다. 옮길 글과, 그 자리 뒤에서 함께 바꿀 길이. */
export function fitTerm(text: string, name: string, next: string): [text: string, eat: number] {
  const bare = (x: string) => x.replace(/^[^(（]*/, ''), there = termOf(next), same = (x: string) => bare(x) === bare(there![1]) || alike(x, there![1])
  const tail = /(?: ?파일)? ?[(（][^()（）]*[)）]$/.exec(text)?.[0] ?? '', head = text.slice(0, text.length - tail.length)
  // 마지막 형식의 자리면 거기 적힌 조건을 그대로 둔다. 용량이 서로 다르면 용량 항목에서 따로 정한다.
  if (there && tail && same(tail) && new RegExp(`${name}X?[)）]?$`, 'i').test(head)) return [head, 0]
  const own = new RegExp(`${name}X?[)）]?${TERM}`, 'is').exec(text)?.[1]
  if (there && own && same(own)) return [text, there[0].length]
  return [text, /파일 ?[(（][^()（）]+[)）]$/.test(text) ? /^ ?파일/.exec(next)?.[0].length ?? 0 : 0]
}
/** "제출 파일은", "작성하고 파일은", "제출 형식:"처럼 다른 제출물의 이름이 아닌 말. "첨부 파일은"과 "로고 파일은"은 다른 제출물이다. */
const SELF = /(?:^|[^가-힣\s]|(?:(?<![로원참광공])고|[며되에로후뒤])\s)\s*(?:(?:제출|접수|최종|작성|업로드)\s*){0,2}(?:파일|형식|포맷|확장자|문서|제출|(?<=(?:제출|접수|최종)\s*)(?:양식|서식))\s*(?:(?:형식|종류|확장자)\s*)?(?:[은는]|[(（[<:：-])\s*$/
/** 하나만 고르라는 끝말. 하나로 정하면 함께 지우고, 다른 줄로 옮기지는 않는다. */
const PICK_ONE = /^(?:\s*(?:파일\s*)?중(?:에서)?\s*(?:(?:하나|(?:한|1)\s*(?:가지|개|종)|택\s*(?:1|일|하나))(?:의(?=\s*(?:파일|형식))|[를을]?\s*(?:선택|택)?(?:하여|해서?)|[를을]\s*골라서?)?|선택(?:하여|해서?))|\s*[(（]\s*택\s*(?:1|일)\s*[)）]|\s*,\s*택\s*(?:1|일)(?=\s*[)）]))/
/** 한쪽은 "PDF로만", 다른 쪽은 "한글 또는 워드"라고 하는가. 두 줄이 받는 형식이 하나도 겹치지 않으면 어긋남이다. */
export function findFileSets(places: Place[], facts: Fact[]): Finding[] {
  const single = facts.filter((f) => f.subject.attr === '파일 형식' && f.value.t === 'format')
  const out: Finding[] = []
  for (const p of places) {
    if (p.kind === 'data' || p.kind === 'prize') continue
    for (const l of toLines(p)) {
      if (!/또는|혹은|이나|중\s*(?:하나|택)/.test(l.text) || /변환|불가|금지|제외|원본|깨져/.test(l.text)) continue
      const fs = findFormats(l.text).filter((f) => FILES.includes((f.value as Format).name)).sort((x, y) => x.start - y.start)
      const nameOf = (f: (typeof fs)[number]) => (f.value as Format).name, all = fs.map(nameOf), runs: (typeof fs)[] = [], endOf = (r: typeof fs) => r[r.length - 1].end
      if (new Set(all).size < 2) continue
      for (const f of fs) { const r = runs[runs.length - 1], gap = r && l.text.slice(endOf(r), f.start); if (r && BESIDE.test(gap) && !thingsIn(gap.replace(/\d\s*슬라이드/g, '')).length) r.push(f); else runs.push([f]) }
      for (const [i, run] of runs.entries()) {
        // 한 줄에 "사업계획서(HWP 또는 PDF), 동의서(PDF)"처럼 여럿이면 바로 앞에 적힌 제출물의 형식이다
        const names = [...new Set(run.map(nameOf))], near = runs.length > 1 ? thingsIn(l.text.slice(i ? endOf(runs[i - 1]) : 0, run[0].start)) : [], things = near.length ? near : thingsIn(`${l.item ?? ''} ${l.text}`)
        // 바로 앞에 다른 이름이 적혀 있으면("재학증명서 1부(PDF 또는 JPG)") 그것의 형식이다
        const lead = i ? l.text.slice(endOf(runs[i - 1]), run[0].start) : '', other = !near.length && /[가-힣](?:\s*\d+\s*[가-힣])?\s*[(（[<:：-]\s*$|[가-힣][은는]\s*$/.test(lead) && !SELF.test(lead)
        if (!things.length || other || (names.length < 2 && (!near.length || single.some((x) => x.span.place === l.place && x.span.start === l.start + run[0].start)))) continue
        // 한쪽은 "MP4만 받습니다", 다른 쪽은 "MP4 또는 MOV"
        const only = (x: Fact) => { const own = sentencesOf(x.line).find((s) => s.start <= x.span.start && x.span.end <= s.end)?.text ?? x.line.text; return /(?:파일)?(?:만|으?로만)\s*(?:받|인정|제출|내|올)/.test(own.slice(own.indexOf(x.raw))) }
        const of = (x: Fact) => things.find((u) => thingsOf(x.subject).some((t) => samePlan(t, u)))
        const s = single.find((x) => !(x.span.place === l.place && x.line.n === l.n) && (!all.includes((x.value as Format).name) || only(x)) && of(x)), thing = s && of(s)
        if (!s || (names.length < 2 && names[0] === (s.value as Format).name) || out.some((o) => o.title === `${thing} 파일 형식`)) continue
        // "1부(HWP 또는 PDF)"의 괄호는 값이 아니고, "한글(HWP)"의 괄호는 값과 함께 바뀐다
        const from = run[0].start - (/(?:(?:아래아|MS) ?)?(?:(?:한글|워드|파워포인트)\s*\()?$/i.exec(l.text.slice(0, run[0].start))?.[0].length ?? 0), inner = l.text.slice(from, endOf(run))
        const shut = endOf(run) + (inner.split(/[(（]/).length > inner.split(/[)）]/).length ? /^\s*(?:파일|형식)?\s*[)）]/.exec(l.text.slice(endOf(run)))?.[0].length ?? 0 : 0), rest = l.text.slice(shut), last = nameOf(run[run.length - 1]) === (s.value as Format).name
        // 앞 형식에도 같은 단위의 조건이나 같은 모양의 괄호가 있으면 끝 괄호는 마지막 형식만의 것이라, 지우는 형식의 것이 남지 않게 함께 바꾼다. 아니면 "PPT(PPTX) 또는 PDF (20장 이내)"처럼 함께 붙은 제한이라 남긴다.
        const tail = termOf(rest), favor = new RegExp(`^${FAVOR}`).exec(rest)?.[0].length ?? 0, skip = tail?.[0].length ?? favor, theirs = run.filter((f) => nameOf(f) !== nameOf(run[run.length - 1])).flatMap((f) => termOf(l.text.slice(f.end).replace(/^[)）]/, ''))?.[1] ?? [])
        const mine = !!tail && theirs.some((x) => alike(x, tail[1]) || (spaced(x) === spaced(tail[1]) && (sized(x) || !sized(tail[1])))), own = (last ? PICK_ONE.test(rest.slice(skip)) : mine) ? skip : last ? 0 : favor
        const end = shut + own, pick = PICK_ONE.exec(l.text.slice(end))?.[0].length ?? 0
        // "HWP, PDF 중 하나"를 다른 줄에 옮길 때는 "HWP 또는 PDF"라고 적는다
        const upto = last && mine && !own ? end + skip : end, raw = l.text.slice(from, upto), k = pick && !/또는|혹은|이나/.test(raw) ? run.findLastIndex((f, j) => j > 0 && nameOf(f) !== nameOf(run[j - 1])) : 0
        const text = k > 0 ? l.text.slice(from, run[k - 1].end) + l.text.slice(run[k - 1].end, upto).replace(/^((?:[)）]|\s*[(（][^()（）]*[)）]|\s*파일(?![가-힣]))*)\s*(?:[,/·ㆍ]|와|과|및|나)?\s*/, '$1 또는 ') : raw
        const set = fact(out.length, l, l.start + from, l.start + end + pick, names.length < 2 ? run[0].value : { t: 'text', text }, '파일 형식')
        out.push({
          id: `t-files-${thing}`, kind: 'conflict', check: '값', title: `${thing} 파일 형식`, weight: 'high', why: names.includes((s.value as Format).name) ? `한쪽은 ${(s.value as Format).name}만 받는다고 하고, 다른 쪽은 ${text}라고 합니다.` : '받는 파일 형식이 적힌 데마다 다르고, 겹치는 형식이 없습니다.',
          options: [{ label: (s.value as Format).name, value: s.value, facts: [s] }, { label: names.length < 2 ? names[0] : text, value: set.value, facts: [set] }], spans: [s.span, set.span], source: 'rule',
        })
      }
    }
  }
  return out
}

// ── 발표와 질의응답을 더한 시간 ────────────────────────

/** "질의응답까지 합쳐 20분"과 "발표 20분, 이어서 질의 10분"처럼 전체 시간과 나눠 적은 시간이 맞지 않는가 */
export function findTalk(facts: Fact[]): Finding[] {
  const min = (f: Fact) => (f.value as Num).n, of = (attr: string) => facts.filter((f) => f.subject.attr === attr && f.value.t === 'num' && (f.value as Num).hi === undefined)
  const row = (a: Fact, b: Fact) => a.span.place === b.span.place && a.line.n === b.line.n
  for (const whole of of('발표·질의 전체 시간')) for (const talk of of('발표 시간')) {
    const ask = of('질의응답 시간').find((x) => row(x, talk))
    if (!ask || min(talk) + min(ask) === min(whole)) continue
    const v: Num = { t: 'num', n: min(talk) + min(ask), unit: '분' }
    return [{
      id: 't-talk', kind: 'conflict', check: '값', title: '발표와 질의응답을 더한 시간', weight: 'high', why: `한쪽은 모두 더해 ${min(whole)}분, 다른 쪽은 발표 ${min(talk)}분과 질의응답 ${min(ask)}분으로 ${v.n}분입니다.`,
      options: [{ label: `모두 ${min(whole)}분`, value: whole.value, facts: [whole] }, { label: `모두 ${v.n}분`, value: v, facts: [] }], spans: [whole.span, talk.span, ask.span], source: 'rule',
    }]
  }
  return []
}

// ── 상금 ──────────────────────────────────────────────

const RANK = /(?:종합\s*)?(가장\s*높은\s*점수|대상(?!으로\s*(?:하|한|합))|최우수상?|우수상?|장려상?|금상|은상|동상|특별상|인기상|입선|가작|[1-9]\s*(?:등|위))/
interface Award { rank: string; count: number; won: number; line: Line; start: number; end: number; /** "각 200만 원"인데 몇 팀인지 안 적혀 있다 */ open: boolean }
/** "최우수상(2팀) 각 100만 원"처럼 상 이름과 수, 금액이 함께 적힌 것을 모두 읽는다. */
/** 표의 첫 칸에 적힌, 흔한 이름이 아닌 상. "시민공감상"처럼 대회가 지은 이름도 합계를 낼 때는 세어야 한다. */
const NAMED = /^\s*(?!.*(?:대상|이상|보상|영상|예상)\s*$)[가-힣A-Za-z0-9 ·]{1,14}상\s*$/
export function awardsIn(l: Line): Award[] {
  const out: Award[] = []
  for (const m of findMoney(l.text)) {
    const from = out.length ? out[out.length - 1].end - l.start : 0
    const pre = l.text.slice(from, m.start)
    const own = !out.length && l.cells && NAMED.test(l.cells[0].text) ? /^\s*(\S(?:[^\t]*\S)?)/.exec(pre) : null
    const r = [...pre.matchAll(new RegExp(RANK, 'g'))].pop() ?? own
    if (!r || /총|이상|이하|상당/.test(pre.slice(r.index))) continue
    const tail = pre.slice(r.index + r[0].length) + l.text.slice(m.end, m.end + 12).split(/[,/·]/)[0]
    const c = new RegExp(String.raw`(\d{1,2}|(?<![가-힣])(?:${KO}))\s*(?:개\s*)?(?:팀|명|편|점|인|작품)`).exec(tail)
    // 표에서는 팀 수를 단위 없이 숫자로만 적기도 한다
    const n = c ? Number(c[1]) || koNum(c[1]) : Number(l.cells?.slice(1).find((x) => /^\s*\d{1,2}\s*$/.test(x.text))?.text)
    out.push({ rank: r[1].replace(/\s/g, '').replace(/^(?:가장높은점수|1등|1위)$/, '대상'), count: n || 1, won: (m.value as Money).won, line: l, start: l.start + m.start, end: l.start + m.end, open: !n && /각|팀당|인당|편당/.test(tail) })
  }
  return out
}
/** 상금표의 "합계" 줄 */
const isSum = (l: Line) => Boolean(l.cells && /^\s*(?:합\s*계|총\s*계|계)\s*$/.test(l.cells[0].text))
export function findPrize(places: Place[]): Finding[] {
  const out: Finding[] = []
  const lists: { place: Place; awards: Award[] }[] = []
  let total: Fact | undefined, sumRow: Fact | undefined
  let n = 0
  for (const p of places) {
    const awards: Award[] = [], told: Award[] = []
    for (const l of toLines(p)) {
      const prose = !l.cells && /[가-힣][다요음함됨임](?:[.!)]|$)/.test(l.text.trim())
      ;(prose ? told : awards).push(...awardsIn(l))
      if (isSum(l)) for (const m of findMoney(l.text)) sumRow ??= fact(n++, l, l.start + m.start, l.start + m.end, m.value, '상금 합계')
      for (const m of findMoney(l.text)) if (!total && !PAST.test(l.text) && (TOTAL.test(l.text.slice(0, m.start)) || isTotal(l.text, m.start, m.end))) total = fact(n++, l, l.start + m.start, l.start + m.end, m.value, '총 상금')
    }
    if (awards.length) lists.push({ place: p, awards })
    if (told.length) lists.push({ place: p, awards: told })
  }
  // 같은 상의 금액이 두 자리에서 다른가. 트랙마다 상이 따로 있으면 같은 이름이 한 자리에 여러 번 나오므로 견주지 않는다.
  for (let i = 0; i < lists.length; i++) for (let j = i + 1; j < lists.length; j++) {
    const a = lists[i].awards, b = lists[j].awards
    const once = (l: Award[], r: string) => l.filter((x) => x.rank === r).length === 1
    for (const x of a) {
      const y = b.find((y) => y.rank === x.rank)
      if (y && otherGroup(x.line.text, y.line.text)) continue
      if (!y || !once(a, x.rank) || !once(b, x.rank) || x.won === y.won || x.won * x.count === y.won || y.won * y.count === x.won) continue
      const fs = [x, y].map((w) => fact(n++, w.line, w.start, w.end, { t: 'money', won: w.won }, `${x.rank} 상금`))
      out.push({
        id: `$-${x.rank}`, kind: 'conflict', check: '값', title: `${x.rank} 상금`, weight: 'high', why: '같은 상의 금액이 두 곳에서 다릅니다.',
        options: fs.map((f) => ({ label: show(f.value), value: f.value, facts: [f] })), spans: fs.map((f) => f.span), source: 'rule',
      })
    }
  }
  // 상금이 있다는 상을 다른 줄에서는 상장만 준다고 하는가
  for (const p of places) for (const l of toLines(p)) for (const s of sentencesOf(l)) {
    const none = new RegExp(`${RANK.source}[^.\\n]{0,30}(?:상장만|상금[은이을]?\\s*[^.\\n]{0,8}(?:없|(?:지급|수여|주|드리)하?지\\s*(?:않|아니)))`).exec(s.text)
    if (!none) continue
    const rank = none[1].replace(/\s/g, ''), paid = lists.flatMap((x) => x.awards).filter((a) => a.rank === rank && a.line !== l && !(a.line.place === l.place && a.line.n === l.n))[0]
    if (!paid) continue
    const won = show({ t: 'money', won: paid.won }), side = (yes: boolean, f: Fact): Option => ({ label: yes ? `상금 ${won}` : '상금 없음', value: { t: 'stance', topic: '상금', yes, label: yes ? `상금 ${won}` : '상금 없음' }, facts: [{ ...f, value: { t: 'stance', topic: '상금', yes, label: '' } }] })
    const at = sentencesOf(paid.line).filter((x) => x.start <= paid.start && paid.end <= x.end)[0] ?? paid.line
    const options = [side(true, fact(n++, paid.line, at.start, at.end, { t: 'money', won: paid.won }, `${rank} 상금`)), side(false, fact(n++, l, s.start, s.end, { t: 'text', text: s.text }, `${rank} 상금`))]
    out.push({ id: `$-none-${rank}`, kind: 'conflict', check: '규칙', title: `${rank} 상금`, weight: 'high', why: '한쪽은 상금을 준다고 하고, 다른 쪽은 주지 않는다고 합니다.', options, spans: options.flatMap((o) => o.facts.map((f) => f.span)), source: 'rule' })
  }
  if (total && sumRow && (total.value as Money).won !== (sumRow.value as Money).won) {
    out.push({
      id: '$-total', kind: 'conflict', check: '금액', title: '총상금', weight: 'high', why: '총상금과 상금표의 합계가 다릅니다.',
      options: [total, sumRow].map((f) => ({ label: show(f.value), value: f.value, facts: [f] })), spans: [total.span, sumRow.span], source: 'rule',
    })
    return out
  }
  // 상을 모두 더한 값이 총상금과 맞는가. 한 자리에 모든 상이 금액과 함께 적혀 있을 때만 본다.
  const full = lists.find((l) => l.awards.length >= 2 && new Set(l.awards.map((a) => a.rank)).size === l.awards.length)
  if (total && full) {
    const each = full.awards.reduce((s, a) => s + a.won * a.count, 0), flat = full.awards.reduce((s, a) => s + a.won, 0)
    const won = (total.value as Money).won
    // 상 하나라도 금액이나 팀 수를 읽지 못했으면 합계를 말하지 않는다. 합계 줄은 상이 아니다.
    const unread = full.awards.some((a) => a.open) || toLines(full.place).some((l) => !l.heading && !isSum(l) && (l.cells || (RANK.test(l.text) && /\d/.test(l.text))) && !awardsIn(l).length)
    // 부문마다 따로 주는 상이면 부문 수만큼 곱해야 맞는다
    const rows = full.awards.map((a) => a.line.text).join(' '), tracks = /(?:부문|트랙|분야)\s*(?:별|마다)|각\s*(?:부문|트랙|분야)/.test(`${rows} ${full.place.text}`)
    const times = tracks && [2, 3, 4, 5, 6].some((k) => won === each * k || won === flat * k)
    if (won !== each && won !== flat && !unread && !times) {
      const v: Money = { t: 'money', won: each }
      out.push({
        id: '$-sum', kind: 'conflict', check: '금액', title: '총상금', weight: 'high', why: `상마다 적힌 금액을 더하면 ${show(v)}인데 총상금은 ${show(total.value)}으로 적혀 있습니다.`,
        options: [{ label: show(total.value), value: total.value, facts: [total] }, { label: show(v), value: v, facts: [] }],
        spans: [total.span, ...full.awards.map((a) => ({ place: a.line.place, start: a.start, end: a.end }))], source: 'rule',
      })
    }
  }
  return out
}
