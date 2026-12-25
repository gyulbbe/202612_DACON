import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Desk, View } from '../state/desk.ts'
import type { Line, Place, Span } from '../engine/types.ts'
import { BANK } from '../engine/bank.ts'
import { toLines } from '../engine/segment.ts'
import { Button } from './parts.tsx'
import { cx } from './util.ts'

interface Mark { start: number; end: number; id: string; tone: 'find' | 'maybe' | 'gap' | 'pick' | 'keep' | 'blank'; after?: string; add?: string }

/** 표의 한 줄 전체가 근거일 때는 그 가운데 관련 있는 칸 하나만 짚는다. */
function cellOf(d: Desk, s: Span, bankId?: string): { start: number; end: number } {
  const p = d.places.find((x) => x.id === s.place)!
  const t = p.text.slice(s.start, s.end)
  if (!t.includes('\t')) return s
  const cue = BANK.find((b) => b.id === bankId)?.cue
  const cells = t.split('\t')
  const k = Math.max(0, cue ? cells.findIndex((c) => cue.test(c)) : 0)
  const start = s.start + cells.slice(0, k).reduce((n, c) => n + c.length + 1, 0)
  return { start, end: start + cells[k].length }
}

/** 공고에 칠할 표시를 만든다. 빨강은 아직 어긋난 곳, 파랑은 사람이 정한 곳. */
function marksOf(d: Desk, v: View, blank: boolean): Map<string, Mark[]> {
  const out = new Map<string, Mark[]>()
  const put = (place: string, m: Mark) => out.set(place, [...(out.get(place) ?? []), m])
  for (const f of [...v.conflicts, ...v.gaps]) {
    const mine = v.edits.find((e) => e.finding.id === f.id)
    const made = d.made[f.id]
    if (f.kind === 'conflict') {
      for (const s of f.spans) {
        const e = mine?.edits.find((e) => e.place === s.place && e.start < s.end && s.start < Math.max(e.end, e.start + 1))
        if (e && !d.skip[e.id]) continue
        put(s.place, { start: s.start, end: s.end, id: f.id, tone: made && made.d.type === 'value' ? 'keep' : f.source === 'ai' ? 'maybe' : 'find' })
      }
    } else if (!mine) {
      const s = f.spans[0]
      if (s && (f.kind === 'vague' || f.check === '제출물')) put(s.place, { ...cellOf(d, s, f.bankId), id: f.id, tone: 'gap' })
    }
    for (const e of mine?.edits ?? []) {
      if (d.skip[e.id]) continue
      if (e.start === e.end) put(e.place, { start: e.start - 1, end: e.end, id: f.id, tone: 'pick', add: e.after.trim() })
      else put(e.place, { start: e.start, end: e.end, id: f.id, tone: 'pick', after: e.after })
    }
  }
  if (blank) for (const m of v.unread) put(m.span.place, { start: m.span.start, end: m.span.end, id: 'blank', tone: 'blank' })
  return out
}

const LOOK: Record<Mark['tone'], string> = {
  find: 'bg-find-50 text-find-700 decoration-find-600 underline decoration-wavy decoration-1 underline-offset-4 hover:bg-find-100',
  maybe: 'decoration-find-600 underline decoration-dotted decoration-2 underline-offset-4 hover:bg-find-50',
  gap: 'decoration-ink-400 underline decoration-dotted decoration-2 underline-offset-4 hover:bg-paper-100',
  pick: 'hover:bg-pick-100',
  keep: 'bg-pick-50 text-pick-700 hover:bg-pick-100',
  blank: 'text-ink-900 outline outline-1 outline-dashed outline-ink-500',
}

export function Paper({ desk, view, active, blank, shown, onPick, onRewrite }: {
  /** 휴대폰에서 원문을 펼쳤는지. 펼치는 순간 보던 자리로 간다. */
  shown: boolean
  desk: Desk; view: View; active?: string; blank: boolean; onPick: (id: string) => void; onRewrite: (place: string, text: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const marks = useMemo(() => marksOf(desk, view, blank), [desk, view, blank])
  const [editing, setEditing] = useState<string | null>(null)

  const at = blank ? 'blank' : active
  useEffect(() => {
    if (!at) return
    const el = box.current?.querySelector<HTMLElement>(`[data-f="${CSS.escape(at)}"]`)
    const pane = box.current
    if (!el || !pane) return
    const a = el.getBoundingClientRect(), b = pane.getBoundingClientRect()
    pane.scrollTo({ top: pane.scrollTop + a.top - b.top - pane.clientHeight * 0.35, behavior: shown ? 'auto' : 'smooth' })
  }, [at, shown])

  return (
    <div ref={box} className="h-full overflow-y-auto bg-white" tabIndex={0} role="region" aria-label="공고 원문">
      <div className="mx-auto max-w-[760px] px-5 pt-5 pb-24 sm:px-9">
        {desk.places.map((p) => (
          <section key={p.id} className="border-b border-line-100 py-6 first:pt-1 last:border-0">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold">{p.name}</h2>
              {editing !== p.id && <Button look="quiet" size="sm" onClick={() => setEditing(p.id)}>직접 고치기</Button>}
            </div>
            {editing === p.id
              ? <EditPlace place={p} onDone={(t) => { setEditing(null); if (t !== null && t !== p.text) onRewrite(p.id, t) }} />
              : <Body place={p} marks={marks.get(p.id) ?? []} active={active} onPick={onPick} />}
          </section>
        ))}
      </div>
    </div>
  )
}

function EditPlace({ place, onDone }: { place: Place; onDone: (t: string | null) => void }) {
  const [t, setT] = useState(place.text)
  return (
    <div>
      <label className="sr-only" htmlFor={`edit-${place.id}`}>{place.name} 원문</label>
      <textarea id={`edit-${place.id}`} autoFocus value={t} onChange={(e) => setT(e.target.value)} rows={Math.min(22, t.split('\n').length + 1)}
        className="w-full rounded-md border border-line-300 bg-white p-3 font-sans text-sm leading-6 focus:border-pick-600" />
      <div className="mt-2 flex justify-end gap-2">
        <Button size="sm" onClick={() => onDone(null)}>그만두기</Button>
        <Button size="sm" look="primary" onClick={() => onDone(t)}>고치고 다시 읽기</Button>
      </div>
    </div>
  )
}

function Body({ place, marks, active, onPick }: { place: Place; marks: Mark[]; active?: string; onPick: (id: string) => void }) {
  const lines = toLines(place)
  const out: ReactNode[] = []
  const paint = (from: number, to: number, text: string) => segments(place, from, to, text, marks, active, onPick)
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (l.cells) {
      const rows: Line[] = []
      while (lines[i]?.cells) rows.push(lines[i++])
      i--
      const end = rows[rows.length - 1].end
      out.push(
        <div key={l.n} className="my-3 overflow-x-auto rounded-md border border-line-200">
          <table className="w-full min-w-[520px] border-collapse text-xs">
            <tbody>
              {rows.map((r) => (
                <tr key={r.n} className={cx('border-b border-line-100 last:border-0', r.heading && 'bg-paper-50 text-left font-semibold text-ink-700')}>
                  {r.cells!.map((c, k) => {
                    const T = r.heading ? 'th' : 'td'
                    return <T key={k} scope={r.heading ? 'col' : undefined} className={cx('px-3 py-2 align-top', k === 0 && !r.heading && 'font-semibold whitespace-nowrap')}>{paint(c.start, c.end, c.text)}</T>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
        ...added(marks.filter((m) => m.add && m.end === end), active, onPick, `t${l.n}`),
      )
      continue
    }
    const t = l.text.trim()
    if (!t || /^#\d+$/.test(t) || (place.kind === 'schedule' && /^(완료|진행중|진행 중|예정|기타|제출|평가|최종|발표)$/.test(t))) continue
    out.push(
      <p key={l.n} className={cx(l.heading ? 'mt-4 mb-1 font-semibold first:mt-0' : 'my-1 text-ink-700')}>{paint(l.start, l.end, l.text)}</p>,
      ...added(marks.filter((m) => m.add && m.end === l.end), active, onPick, `l${l.n}`),
    )
  }
  return <div className="text-sm leading-7 tabular-nums">{out}</div>
}

function added(ms: Mark[], active: string | undefined, onPick: (id: string) => void, key: string) {
  return ms.map((m) => (
    <button key={`${key}-${m.id}`} type="button" data-f={m.id} onClick={() => onPick(m.id)}
      className={cx('my-1.5 block w-full rounded-sm bg-pick-50 px-3 py-1.5 text-left text-sm leading-6 font-medium text-pick-700', active === m.id && 'ring-2 ring-pick-600')}>
      {m.add}
    </button>
  ))
}

function segments(place: Place, from: number, to: number, text: string, marks: Mark[], active: string | undefined, onPick: (id: string) => void): ReactNode {
  const here = marks.filter((m) => !m.add && m.start < to && from < m.end)
    .sort((a, b) => Number(b.id === active) - Number(a.id === active) || Number(b.tone === 'pick') - Number(a.tone === 'pick') || (a.end - a.start) - (b.end - b.start))
  const taken: Mark[] = []
  for (const m of here) if (!taken.some((t) => m.start < t.end && t.start < m.end)) taken.push(m)
  if (!taken.length) return text
  taken.sort((a, b) => a.start - b.start)
  const out: ReactNode[] = []
  let at = from
  for (const m of taken) {
    const s = Math.max(m.start, from), e = Math.min(m.end, to)
    if (s > at) out.push(place.text.slice(at, s))
    const first = m.start >= from
    if (m.tone === 'blank') { out.push(<span key={m.start} data-f="blank" className={cx('rounded-[3px] px-0.5', LOOK.blank)}>{place.text.slice(s, e)}</span>); at = e; continue }
    out.push(
      <button key={m.start} type="button" data-f={m.id} onClick={() => onPick(m.id)}
        className={cx('inline cursor-pointer rounded-[3px] px-0.5 text-left transition-colors', LOOK[m.tone], active === m.id && (m.tone === 'pick' || m.tone === 'keep' ? 'ring-2 ring-pick-600' : m.tone === 'gap' ? 'ring-2 ring-ink-400' : 'ring-2 ring-find-600'))}>
        {m.after === undefined ? place.text.slice(s, e) : <><del className="text-ink-400 decoration-find-600 decoration-1">{place.text.slice(s, e)}</del>{first && <ins className="ml-1 rounded-[3px] bg-pick-50 px-1 font-semibold whitespace-pre-wrap text-pick-700 no-underline">{m.after.replace(/\n/g, ' ')}</ins>}</>}
      </button>,
    )
    at = e
  }
  if (at < to) out.push(place.text.slice(at, to))
  return out
}
