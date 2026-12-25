import type { Decision, Edit, Rest } from '../engine/apply.ts'
import { applyEdits, editsFor, restOf, rewrite } from '../engine/apply.ts'
import type { Status, Verdict } from '../engine/bank.ts'
import { askByRule, contextOf, gapsOf } from '../engine/bank.ts'
import { guessYear } from '../engine/compare.ts'
import type { Topic } from '../engine/inbox.ts'
import { matchConflict, routeOf, shortAsk, topicByRule } from '../engine/inbox.ts'
import type { Change } from '../engine/notice.ts'
import { draftNotice, draftReply } from '../engine/notice.ts'
import { read, unread } from '../engine/read.ts'
import { splitPlaces, toLines, whereOf } from '../engine/segment.ts'
import type { Finding, Line, Mention, Place, Value } from '../engine/types.ts'
import { sameValue, show } from '../engine/values.ts'
import { readMix } from '../engine/evaluation.ts'
import { recorded } from '../ai/recorded.ts'
import { inFront, merge, type NoticeRead } from '../ai/notice.ts'
import type { Post, Sample } from '../data/types.ts'

export interface Made { d: Decision; label: string }
export interface Link {
  topic: Topic
  findingId?: string
  ask: string
  by: 'rule' | 'ai' | 'person'
  /** 규칙과 AI의 답이 갈렸을 때 다른 쪽의 답 */
  alt?: { topic: Topic; findingId?: string }
}
/** posted: 공고를 올린 뒤에 고친 것인지. 올리기 전에 고친 것은 참가자가 본 적이 없으므로 답변에서 사과하지 않는다. */
export interface Entry extends Change { at: string; by: string; posted: boolean }
export interface Desk {
  sample: Omit<Sample, 'text' | 'posts' | 'posted'>
  posted: boolean
  base: Place[]
  places: Place[]
  /** 아직 공고에 반영하지 않은 결정 */
  made: Record<string, Made>
  /** 반영에서 뺀 수정안(true)과, 그대로 두려던 곳 가운데 함께 고치기로 한 곳(false). 사람이 다듬은 줄 */
  skip: Record<string, boolean>
  lines: Record<string, string>
  /** 사람이 "이 문장이 답"이라고 확인한 질문. 답이 모자란다고 하면 null */
  settled: Record<string, string | null>
  /** AI가 이 공고를 읽고 낸 것. 아직 읽히지 않았으면 비어 있다. */
  ai?: NoticeRead
  posts: Post[]
  links: Record<string, Link>
  replied: Record<string, string>
  replies: Record<string, string>
  notice?: { title: string; body: string }
  log: Entry[]
  /** 고친 문장을 실제 대회 페이지에 옮겼다고 표시한 것 */
  moved: Record<string, boolean>
  /** 반영하기 바로 전 상태. 되돌릴 때 쓴다. */
  prev?: Desk
  /** 마지막 반영의 결과 */
  last?: { edits: number; ids: string[]; titles: string[]; fresh: string[]; values: number; notice: { title: string; body: string }; at: string }
}

export type Action =
  | { type: 'decide'; id: string; made: Made }
  | { type: 'undo'; id: string }
  | { type: 'settle'; bankId: string; line: string | null }
  | { type: 'skip'; edit: string; on: boolean }
  | { type: 'line'; edit: string; text: string | null }
  | { type: 'notice'; notice?: { title: string; body: string } }
  | { type: 'apply'; at: string }
  | { type: 'revert' }
  | { type: 'relink'; id: string; link: Link }
  | { type: 'rewrite'; place: string; text: string }
  | { type: 'post'; post: Post; link: Link }
  | { type: 'reply'; id: string; text: string }
  | { type: 'replied'; id: string; at: string | null }
  | { type: 'moved'; keys: string[]; on: boolean }
  | { type: 'posted'; on: boolean }
  | { type: 'load'; desk: Desk }
  | { type: 'open'; sample: Sample }
  | { type: 'read'; ai: NoticeRead }
  | { type: 'draft'; spots: NoticeRead['spots'] }

// ── 처음 열기 ─────────────────────────────────────────

export function openDesk(s: Sample): Desk {
  const { text, posts, posted, ...sample } = s, saved = recorded.samples[s.from ?? s.id]
  const places = splitPlaces(text)
  const desk: Desk = { sample, posted, base: places, places, made: {}, skip: {}, lines: {}, settled: {}, ai: saved?.read, posts, links: {}, replied: {}, replies: {}, log: [], moved: {} }
  const v = view({ ...desk, posts: [] })
  for (const p of posts) desk.links[p.id] = saved?.route[p.id] ?? linkByRule(p, v)
  return desk
}

export function linkByRule(p: Post, v: Pick<View, 'verdicts' | 'all'>): Link {
  const topic = topicByRule(p)
  const r = routeOf(topic, v.verdicts, v.all, p)
  return { topic: r.topic, findingId: r.findingId, ask: shortAsk(p), by: 'rule' }
}
const keyOf = (l: { topic: Topic; findingId?: string }) => l.findingId ?? l.topic
export const withAlt = (ai: Link, rule: Link): Link => (keyOf(ai) === keyOf(rule) ? ai : { ...ai, alt: { topic: rule.topic, findingId: rule.findingId } })
export const linkTo = (topic: string, ask: string, findings: Finding[], p: Post): Link => ({
  topic: topic as Topic, ask, by: 'ai',
  findingId: findings.find((f) => f.bankId === topic)?.id ?? (topic === '고유' ? matchConflict(`${p.title}\n${p.body}`, findings)?.id : undefined),
})

// ── 화면이 읽는 값 ────────────────────────────────────

export interface Judged extends Verdict {
  /** 다른 쪽(규칙이나 AI)의 판정 */
  other?: { by: 'rule' | 'ai'; status: Status; line: string }
  /** 규칙과 AI의 판정이 갈렸는가 */
  split: boolean
}
/** check: 시험을 통과하지 못한 AI와 규칙이 다르게 읽어, 답변 초안을 내기 전에 사람이 무엇을 묻는지 확인해야 하는 문의 */
export type PostState = 'ready' | 'answered' | 'check' | 'decide' | 'person' | 'none'
export interface Seen { post: Post; link: Link; state: PostState; line?: Line; entry?: Entry; finding?: Finding; reply: string }
export interface View {
  counts: { values: number; places: number; lines: number }
  verdicts: Judged[]
  /** 모든 정할 것 */
  all: Finding[]
  /** 서로 다르게 적힌 곳 모두 = sure + maybe */
  conflicts: Finding[]
  /** 앞에 보일 것 */
  sure: Finding[]
  /** 규칙과 AI 가운데 덜 믿는 쪽만 찾은 것. 틀릴 수 있어 따로 보인다. */
  maybe: Finding[]
  gaps: Finding[]
  asked: Finding[]
  /** 답이 있다고 봤지만 규칙과 AI의 판정이 갈린 질문 */
  doubts: Judged[]
  dropped: Finding[]
  /** 무엇에 대한 값인지 몰라 견주지 못한 자리 */
  unread: Mention[]
  /** 고르기는 했지만 고쳐 적을 문장이 아직 그대로이거나 비어 있는 것. 다 정한 것으로 치지 않는다. */
  half: string[]
  /** 아직 정하지 않은 것: 어긋난 곳과, 그 밖에 더 적으면 좋은 것 */
  left: { must: number; more: number }
  decided: number
  /** rest: 바꾸기 전 값이 적혀 있지만 다른 사실로 보아 그대로 두는 곳 */
  edits: { finding: Finding; made: Made; edits: Edit[]; rest: Rest[] }[]
  changes: Change[]
  notice: { title: string; body: string }
  seen: Seen[]
  year: number
}

/** 후보 값은 공고에 나온 순서로 보인다. 순서에 뜻이 있는 검사(끝과 시작, 기간의 길이, 요일)는 그대로 둔다. */
function inOrder(f: Finding, places: Place[]): Finding {
  if (f.kind !== 'conflict' || f.check === '순서' || f.check === '요일' || f.id.startsWith('d-') || !f.options.every((o) => o.facts.length)) return f
  const at = (o: Finding['options'][number]) => Math.min(...o.facts.map((x) => places.findIndex((p) => p.id === x.span.place) * 1e6 + x.span.start))
  return { ...f, options: [...f.options].sort((a, b) => at(a) - at(b)) }
}
const has = (s: Status) => s === 'answered'
const first = new WeakMap<Place[], Map<string, Status>>()
/** AI가 읽은 글에서 규칙은 뭐라고 했는지. 글이 바뀌어 규칙의 판정이 달라졌으면 AI의 판정은 낡은 것이다. */
function wasBefore(base: Place[]) {
  if (!first.has(base)) first.set(base, new Map(askByRule(base).map((v) => [v.item.id, v.status])))
  return first.get(base)!
}
const isOut = (m?: Made) => m?.d.type === 'different'

export function view(d: Desk): View {
  const r = read(d.places), posts = d.posted ? d.posts : []
  r.findings = merge(r, d.ai?.spots ?? []).map((f) => inOrder(f, d.places))
  const text = d.places.map((p) => p.text).join('\n')
  const ai = d.ai?.answers ?? {}, lead = Boolean(d.ai?.lead), was = wasBefore(d.base)
  const verdicts: Judged[] = askByRule(d.places).map((v) => {
    const s = d.settled[v.item.id]
    if (s === null) return { ...v, status: v.status === 'absent' ? 'absent' : 'vague', split: false }
    if (s && text.includes(s)) return { ...v, status: 'answered' as const, line: lineWith(d.places, s) ?? v.line, split: false }
    const a = ai[v.item.id]
    // 저장된 판정은 그 근거 문장이 아직 공고에 그대로 있을 때만 쓴다
    if (!a || v.status === 'na' || was.get(v.item.id) !== v.status || d.log.some((e) => e.findingId === `q-${v.item.id}`) || (a.line && !text.includes(a.line))) return { ...v, split: false }
    const split = has(a.status) !== has(v.status)
    if (!lead) return { ...v, other: { by: 'ai', ...a }, split }
    return { ...v, status: a.status, line: a.line ? lineWith(d.places, a.line) : undefined, other: { by: 'rule', status: v.status, line: v.line?.text ?? '' }, split }
  })
  const linked = (id: string) => posts.filter((p) => d.links[p.id]?.findingId === id)
  const c = contextOf(d.places)
  const gapList = gapsOf(d.places, verdicts).map((f): Finding => {
    const told = linked(f.id).find((p) => p.answer)
    return told ? { ...f, choices: [{ label: '이미 답한 대로', sentence: told.answer!.text }, ...(f.choices ?? [])] } : f
  })
  // 어느 질문에도 맞지 않는 문의는 그 자체로 새 정할 것이 된다
  const asked = posts.filter((p) => d.links[p.id]?.topic === '고유' && !d.links[p.id].findingId && !d.log.some((e) => e.findingId === `p-${p.id}`)).map((p): Finding => ({
    id: `p-${p.id}`, kind: 'gap', check: '질문은행', title: d.links[p.id].ask.replace(/[?？]$/, ''), weight: 'low', question: d.links[p.id].ask,
    why: p.answer ? '게시판에서는 답했지만 공고에는 아직 없습니다.' : '문의로 들어왔는데 공고에 답이 없습니다.', options: [], spans: [],
    choices: p.answer ? [{ label: '이미 답한 대로', sentence: p.answer.text }] : [], source: d.links[p.id].by === 'ai' ? 'ai' : 'rule',
  }))
  const byPosts = (a: Finding, b: Finding) => linked(b.id).length - linked(a.id).length
  // 놓치면 되돌릴 수 없는 마감이 맨 앞, 그다음은 문의가 많은 순서
  const due = (f: Finding) => Number(/마감/.test(f.title))
  const conflicts = r.findings.filter((f) => f.kind === 'conflict').sort((a, b) => Number(b.weight === 'high') - Number(a.weight === 'high') || due(b) - due(a) || byPosts(a, b))
  const gaps = [...r.findings.filter((f) => f.kind !== 'conflict'), ...gapList].sort((a, b) => Number(linked(b.id).length > 0) - Number(linked(a.id).length > 0) || Number(b.check === '제출물') - Number(a.check === '제출물'))
  const all = [...conflicts, ...gaps, ...asked]
  const keep = (f: Finding) => !isOut(d.made[f.id])
  const edits = all.filter((f) => d.made[f.id] && ['value', 'sentence', 'swap'].includes(d.made[f.id].d.type)).map((finding) => {
    const made = d.made[finding.id], own = editsFor(d.places, r.facts, finding, made.d)
    const others = restOf(d.places, r.mentions, r.facts, r.findings, finding, made.d, own), isIn = (e: Edit) => d.skip[e.id] === false
    return { finding, made, edits: [...own, ...others.filter(isIn)].map((e) => (d.lines[e.id] === undefined ? e : rewrite(d.places, e, d.lines[e.id]))), rest: others.filter((e) => !isIn(e)) }
  })
  const changes = edits.map(({ finding, made, edits }): Change => ({
    findingId: finding.id, title: finding.title, value: made.d.type === 'value' || made.d.type === 'swap' ? made.label : undefined,
    sentence: made.d.type === 'sentence' ? made.d.text : undefined, edits: edits.filter((e) => !d.skip[e.id]),
  }))
  const seen = posts.map((post): Seen => {
    const link = d.links[post.id]
    const entry = d.log.find((e) => e.findingId === link.findingId || e.findingId === `p-${post.id}`)
    const finding = all.find((f) => f.id === link.findingId || f.id === `p-${post.id}`)
    const v = verdicts.find((x) => x.item.id === link.topic)
    let state: PostState = 'decide', line: Line | undefined, reply = ''
    if (link.topic === '오류' || link.topic === '개인') state = 'person'
    else if (link.topic === '아님') state = 'none'
    else if (entry && !entry.posted) {
      state = 'answered'
      const e = entry.edits[0], p = d.places.find((x) => x.id === e?.place), said = e ? lastLine(e.lineAfter) : ''
      line = lineWith(d.places, said)
      reply = draftReply(d.sample.host, { title: entry.title, quote: said.replace(/\t/g, ' | '), where: p && line ? whereOf(p, line) : e?.where })
    } else if (entry) {
      state = 'ready'
      reply = draftReply(d.sample.host, { title: entry.title, value: entry.value, sentence: entry.sentence, where: entry.edits[0]?.where, fixed: entry.edits.map((e) => e.where) })
    } else if (!finding && v?.status === 'answered' && v.line) {
      state = 'answered'; line = v.line
      const p = d.places.find((x) => x.id === v.line!.place)!
      reply = draftReply(d.sample.host, { title: v.item.short, quote: v.line.text.replace(/\t/g, ' | '), where: whereOf(p, v.line) })
    }
    if (link.alt && !lead && link.by !== 'person' && (state === 'ready' || state === 'answered')) state = 'check'
    return { post, link, state, line, entry, finding, reply: d.replies[post.id] ?? reply }
  })
  const half = edits.filter((e) => !e.edits.length && (e.made.d.type === 'swap' || e.made.d.type === 'sentence')).map((e) => e.finding.id)
  const isOpen = (f: Finding) => keep(f) && (!d.made[f.id] || half.includes(f.id)), sure = conflicts.filter((f) => keep(f) && inFront(f, d.ai))
  return {
    counts: { values: r.mentions.length, places: d.places.length, lines: d.places.reduce((n, p) => n + p.text.split('\n').length, 0) },
    verdicts, all, conflicts: conflicts.filter(keep), sure, maybe: conflicts.filter((f) => keep(f) && !inFront(f, d.ai)), gaps: gaps.filter(keep), asked: asked.filter(keep),
    doubts: verdicts.filter((v) => v.split && has(v.status)), dropped: all.filter((f) => !keep(f)), unread: unread(r),
    half, left: { must: sure.filter(isOpen).length, more: all.filter((f) => isOpen(f) && !sure.includes(f)).length }, decided: edits.length, edits, changes,
    notice: d.notice ?? draftNotice(d.sample.host, changes.filter((x) => x.edits.length), today(nowOf(d))),
    seen, year: guessYear(c.text),
  }
}
function lineWith(places: Place[], text: string): Line | undefined {
  for (const p of places) {
    if (!text || !p.text.includes(text)) continue
    const ls = toLines(p)
    return ls.find((l) => l.text === text) ?? ls.find((l) => l.text.includes(text))
  }
}
/** 반영한 것 하나하나를 가리키는 이름 */
export const moveKey = (entry: number, edit: Edit) => `${entry}/${edit.id}`
const squash = (t: string) => t.replace(/\s+/g, '')
const countIn = (t: string, part: string) => t.split(part).length - 1
/** times: 고친 공고에 이 문장이 몇 번 나오는지. "2/22 ~ 3/12"처럼 다른 일정에도 같은 글이 있을 수 있다. */
export interface Move { key: string; title: string; edit: Edit; text: string; times: number }
/** 실제 대회 페이지에 옮겨 적을 것. 뒤에 다시 고쳐서 이제는 공고에 없는 문장은 뺀다. */
export function movesOf(d: Desk): Move[] {
  const now = squash(d.places.map((p) => p.text).join('\n'))
  return d.log.flatMap((e, i) => e.edits.map((edit) => ({ key: moveKey(i, edit), title: e.title, edit, text: edit.start === edit.end ? edit.after.trim() : edit.lineAfter.trim() })))
    .map((m) => ({ ...m, times: countIn(now, squash(m.text)) })).filter((m) => m.times > 0)
}
/** 옮긴 뒤 다시 붙여 넣은 글에 아직 없는 것 */
export const notMoved = (moves: Move[], pasted: string) => { const t = squash(pasted); return moves.filter((m) => countIn(t, squash(m.text)) < m.times) }
/** 고친 공고 전문. 자유 형식 글은 원래 제목 줄을 그대로 되살린다. */
export const wholeText = (places: Place[]) => places.map((p) => [p.head ?? p.name, p.text].filter(Boolean).join('\n')).join('\n\n')
/** 지어낸 대회는 지어낸 달력 위에서 움직인다. 날짜는 그 대회의 오늘을, 시각은 지금을 쓴다. */
export function nowOf(d: Pick<Desk, 'sample'>, now = new Date()): Date {
  const [y, m, day] = d.sample.today?.split('-').map(Number) ?? []
  return day ? new Date(y, m - 1, day, now.getHours(), now.getMinutes()) : now
}
export const today = (d = new Date()) => `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`
export const clock = (d = new Date()) => `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/** 게시판에 이미 나간 답변이 어느 값을 가리키는지 */
export function saysSame(answer: string, value: Value | undefined, year: number): boolean {
  if (!value) return false
  if (value.t === 'mix') { const m = readMix(answer)?.mix; return Boolean(m && m.parts.length === value.parts.length && sameValue(m, value, year)) }
  return answer.includes(show(value, year))
}

// ── 바꾸기 ────────────────────────────────────────────

/** 이 항목의 수정안에 딸린 것들의 이름 */
const mineIn = (o: Record<string, unknown>, id: string) => Object.keys(o).filter((k) => k.startsWith(`${id}:`))
const without = <T,>(o: Record<string, T>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)))

export function reduce(d: Desk, a: Action): Desk {
  switch (a.type) {
    case 'open': return openDesk(a.sample)
    case 'load': return a.desk
    case 'posted': return { ...d, posted: a.on, notice: undefined }
    case 'moved': return { ...d, moved: a.on ? { ...d.moved, ...Object.fromEntries(a.keys.map((k) => [k, true])) } : without(d.moved, a.keys) }
    case 'read': return { ...d, ai: a.ai }
    // 고쳐 쓴 글은 공고를 읽은 결과보다 늦게 온다. 그사이 반영해 없어진 것을 되살리지 않도록 남아 있는 것에만 붙인다.
    case 'draft': return d.ai ? { ...d, ai: { ...d.ai, spots: d.ai.spots.map((s) => ({ ...s, fix: s.fix ?? a.spots.find((x) => x.a.text === s.a.text && x.b.text === s.b.text)?.fix })) } } : d
    case 'decide': return { ...d, made: { ...d.made, [a.id]: a.made }, skip: without(d.skip, mineIn(d.skip, a.id)), notice: undefined, last: undefined }
    case 'undo': return { ...d, made: without(d.made, [a.id]), notice: undefined, skip: without(d.skip, mineIn(d.skip, a.id)), lines: without(d.lines, mineIn(d.lines, a.id)) }
    case 'settle': return { ...d, settled: { ...d.settled, [a.bankId]: a.line } }
    case 'skip': return { ...d, skip: { ...d.skip, [a.edit]: a.on }, notice: undefined }
    case 'line': return { ...d, lines: a.text === null ? without(d.lines, [a.edit]) : { ...d.lines, [a.edit]: a.text }, notice: undefined }
    case 'notice': return { ...d, notice: a.notice }
    case 'rewrite': return { ...d, places: d.places.map((p) => (p.id === a.place ? { ...p, text: a.text.trim() || p.text } : p)), last: undefined }
    case 'reply': return { ...d, replies: { ...d.replies, [a.id]: a.text } }
    case 'replied': return { ...d, replied: a.at ? { ...d.replied, [a.id]: a.at } : without(d.replied, [a.id]) }
    case 'post': return { ...d, posts: [...d.posts, a.post], links: { ...d.links, [a.post.id]: a.link } }
    case 'relink': return { ...d, links: { ...d.links, [a.id]: a.link }, replies: without(d.replies, [a.id]) }
    case 'revert': return d.prev ? { ...d.prev, posts: d.posts, links: { ...d.links, ...d.prev.links } } : d
    case 'apply': {
      const v = view(d)
      const done = v.changes.filter((c) => c.edits.length)
      if (!done.length) return d
      const before = new Set(v.all.map((f) => f.id))
      const places = applyEdits(d.places, done.flatMap((c) => c.edits))
      const ids = done.map((c) => c.findingId)
      const settled = { ...d.settled }
      for (const c of done) if (c.sentence && c.findingId.startsWith('q-')) settled[c.findingId.slice(2)] = lastLine(c.edits[0].after)
      // 방금 맞춘 어긋남을 가리키던 AI의 답은 다 쓴 것이다
      const used = new Set(v.all.filter((f) => ids.includes(f.id)).flatMap((f) => f.spots ?? []))
      const next: Desk = {
        ...d, ai: d.ai && { ...d.ai, spots: d.ai.spots.filter((_, i) => !used.has(i)) }, places, settled, made: without(d.made, ids), skip: {}, lines: {}, notice: undefined, prev: { ...d, prev: undefined },
        log: [...d.log, ...done.map((c): Entry => ({ ...c, at: a.at, by: '운영자', posted: d.posted }))],
      }
      const after = view(next)
      return { ...next, last: { edits: done.reduce((n, c) => n + c.edits.length, 0), ids, values: after.counts.values, titles: done.map((c) => c.title), fresh: after.conflicts.filter((f) => !before.has(f.id) || ids.includes(f.id)).map((f) => f.id), notice: v.notice, at: a.at } }
    }
  }
}
const lastLine = (t: string) => t.trim().split('\n').pop()!
