import { type Edit, putIn } from './apply.ts'
import type { Change } from './notice.ts'
import { toLines } from './segment.ts'
import type { Line, Place, Value } from './types.ts'
import { findValues, show } from './values.ts'

// 공고를 여러 번 고치는 동안 어디가 어떻게 달라졌는지 위치로 따라간다.
// 글이 같은 다른 줄과 섞이지 않고, 같은 곳을 여러 번 고쳐도 처음 글과 지금 글 한 쌍만 남는다.

/** 기록에 남은 변경. turn은 함께 반영한 것 가운데 첫 변경의 차례라, 같은 수면 한 번에 반영한 것이다. */
export interface Logged extends Change { posted: boolean; turn: number }
/** 기록의 i번째 변경에 든 k번째 수정 */
export interface By { c: Logged; i: number; k: number; e: Edit }
type Turn = Pick<By, 'c' | 'i'>[]
/** 지금 글의 s~e가 처음에는 was였다. 줄을 통째로 지운 자리는 s와 e가 같다. by는 그 자리를 고친 수정들이다. */
export interface Net { s: number; e: number; was: string; by: By[] }
/** 지금 글과, 처음 글에서 달라진 곳들. 앞에서부터 놓이고 서로 겹치지 않는다. */
export interface Track { place: Place; nets: Net[] }

export const inTurn = (a: By, b: By) => a.i - b.i || a.k - b.k
/** 한 번에 반영한 것끼리 묶는다 */
export const turnsOf = (log: Logged[]): Turn[] => [...new Set(log.map((c) => c.turn))].map((t) => log.flatMap((c, i) => (c.turn === t ? [{ c, i }] : [])))
/** s~e를 처음 글로 되돌린 글 */
function back(text: string, nets: Net[], s: number, e: number): string {
  let at = s, out = ''
  for (const n of nets) { out += text.slice(at, n.s) + n.was; at = n.e }
  return out + text.slice(at, e)
}

/** 한 번에 반영한 것들을 얹는다. 앞서 고친 곳을 또 고치면 하나로 합치고, 처음 글로 돌아온 곳은 keep이 아니면 뺀다. 원문을 직접 고친 것(i가 -1)은 위치만 옮긴다. */
export function lay({ place, nets }: Track, turn: Turn, keep = false): Track {
  const all = turn.flatMap(({ c, i }) => c.edits.map((e, k): By => ({ c, i, k, e }))).filter((b) => b.e.place === place.id)
  let { text } = place
  for (const x of putIn(all.map((b) => b.e), place.id)) {
    // 두 항목이 같은 글자를 고치면 하나만 들어간다. 이름은 둘 다 남긴다.
    const by = all.filter((b) => b.i >= 0 && (b.e === x || (b.e.start < x.end && x.start < b.e.end)))
    const hit = nets.filter((n) => n.s < x.end && x.start < n.e), rest = nets.filter((n) => !hit.includes(n)), more = x.after.length - (x.end - x.start)
    const s = Math.min(x.start, ...hit.map((n) => n.s)), e = Math.max(x.end, ...hit.map((n) => n.e)), was = back(text, hit, s, e), now = text.slice(s, x.start) + x.after + text.slice(x.end, e), of = [...hit.flatMap((n) => n.by), ...by]
    const ahead = (n: Net) => n.s < x.end || n.e <= x.start
    nets = [...rest.filter(ahead), ...((was === now && !keep) || !of.length ? [] : [{ s, e: s + now.length, was, by: of }]), ...rest.filter((n) => !ahead(n)).map((n) => ({ ...n, s: n.s + more, e: n.e + more }))]
    text = text.slice(0, x.start) + x.after + text.slice(x.end)
  }
  return all.length ? { place: { ...place, text }, nets } : { place, nets }
}

/** 사람이 한 번에 옮겨 적는 덩어리. 표는 칸, 나머지는 줄이다. 함께 더한 줄들과 비율 칸은 나누지 않는다. */
export interface Piece extends Net {
  now: string
  /** 표의 몇 번째 칸인지 */
  cell: number
  /** 이 덩어리가 든 줄 전체. at은 앞선 글에서 덩어리가 시작하는 위치다. */
  row: { was: string; now: string; at: number }
}
export function pieces({ place, nets }: Track): Piece[] {
  const { text } = place, lines = nets.length ? toLines(place) : [], rows: { on: Line[]; nets: Net[] }[] = [], out: Piece[] = []
  for (const n of nets) {
    // 줄을 통째로 지운 자리는 어느 줄에도 들지 않는다
    const on = lines.filter((l) => (n.s < n.e ? l.start < n.e && n.s < l.end : !n.was.includes('\n') && l.start <= n.s && n.s <= l.end)), last = rows.at(-1)
    if (last?.on.some((l) => on.includes(l))) { last.nets.push(n); last.on.push(...on.filter((l) => !last.on.includes(l))) } else rows.push({ on, nets: [n] })
  }
  for (const { on, nets } of rows) {
    const s = Math.min(nets[0].s, ...on.map((l) => l.start)), e = Math.max(nets.at(-1)!.e, ...on.map((l) => l.end)), was = back(text, nets, s, e), now = text.slice(s, e)
    const a = was.split('\t'), b = now.split('\t'), table = b.length > 1 && a.length === b.length && !/\n/.test(was + now)
    let from = s, at = 0
    for (const [cell, c] of (table ? b : [now]).entries()) {
      const old = table ? a[cell] : was, to = from + c.length, by = nets.filter((n) => n.s <= to && from <= n.e).flatMap((n) => n.by).sort(inTurn)
      if (old.trim() !== c.trim()) out.push({ s: from, e: to, was: old, now: c, by, cell, row: { was, now, at } })
      from = to + 1; at += old.length + 1
    }
  }
  return out
}

/** 글에 그 말이 그대로 있는지. "15명"에 "5명"이 있다고 보지 않는다. */
export const holds = (t: string, x: string) => t.split(x).some((a, i, all) => i > 0 && !(/^\d/.test(x) && /\d$/.test(all[i - 1])) && !(/\d$/.test(x) && /^\d/.test(a)))
/** 고친 곳이 든 기간을 지금 글대로 읽은 말. 시작만 정하고 끝은 나중에 따로 고쳤을 수 있다. */
export function periodAt({ place }: Track, n: Net, yr: (v: Value) => number): string | undefined {
  const l = toLines(place).find((l) => l.start <= n.s && n.e <= l.end), vs = l ? findValues(l.text) : []
  const i = vs.findIndex((x, i) => x.role === 'start' && vs[i + 1]?.role === 'end' && l!.start + x.start < n.e && n.s < l!.start + vs[i + 1].end), from = vs[i]?.value, to = vs[i + 1]?.value
  return i >= 0 && from.t === 'when' && to.t === 'when' ? show({ t: 'range', from: { ...from, y: yr(from) }, to: { ...to, y: yr(to) } }) : undefined
}
/**
 * 정한 뒤로 고친 곳이 어떻게 되었는지. same: 정한 값이 고친 곳마다 그대로 있다. line: 그곳의 지금 줄. value: 기간이면 지금 적힌 기간.
 * 다른 줄에 같은 글자가 있는 것은 치지 않는다. 지운 곳은 빼고 보고, 모두 지웠으면 공고 어딘가에 그 값이 남아 있는지만 본다.
 */
export function since(tracks: Track[], c: Change, yr: (v: Value) => number): { same: boolean; line?: Line; value?: string } {
  const at = c.edits.map((e) => tracks.flatMap((t) => t.nets.filter((n) => n.by.some((b) => b.e === e)).map((n) => ({ t, n, now: t.place.text.slice(n.s, n.e).trim(), after: e.after.trim() }))).at(0))
  const spots = at.filter((x) => x !== undefined), left = spots.filter((x) => x.now || !x.after), off = left.find((x) => x.after && !holds(x.now, x.after))
  const same = spots.length > 0 && spots.length === at.length && !off && (left.length > 0 || tracks.some((t) => holds(t.place.text, spots[0].after)))
  const x = off ?? left.find((x) => x.after)
  return { same, line: x && toLines(x.t.place).findLast((l) => l.start <= x.n.e && x.n.s <= l.end), value: x && c.findingId.startsWith('b-') ? periodAt(x.t, x.n, yr) : undefined }
}
