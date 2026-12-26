import { useEffect, useRef, useState } from 'react'
import type { Dispatch, ReactNode } from 'react'
import type { Action, Desk, Judged, Made, View } from '../state/desk.ts'
import { isTurned, saysSame } from '../state/desk.ts'
import type { Finding, Value, When } from '../engine/types.ts'
import { anchorFor, editsFor, formatsIn, parseLike } from '../engine/apply.ts'
import { BANK } from '../engine/bank.ts'
import { toLines, whereOf } from '../engine/segment.ts'
import { yearResolver } from '../engine/compare.ts'
import { sameValue, show, whenKey } from '../engine/values.ts'
import { Diff } from './Diff.tsx'
import { Button, Glyph, Tag } from './parts.tsx'
import { cx, flat, markOf } from './util.ts'

const FIRST = 5

/** 붙여 넣은 공고를 AI가 읽는 동안의 상태 */
export type Asking = 'on' | 'fail' | null

export function Decide({ desk, view, active, setActive, dispatch, onFix, asking, askAgain, blank, setBlank }: {
  asking: Asking; askAgain: () => void; blank: boolean; setBlank: (on: boolean) => void
  desk: Desk; view: View; active?: string; setActive: (id: string | undefined) => void; dispatch: Dispatch<Action>; onFix: () => void
}) {
  const [wide, setMore] = useState(false)
  // 문의가 이어진 질문은 늘 보이고, 나머지는 지난 대회에서 많이 물어본 순으로 몇 개만 먼저 보인다
  const linked = (id: string) => view.seen.filter((s) => s.link.findingId === id).length
  const must = view.gaps.filter((f) => linked(f.id) > 0 || f.check === '제출물' || desk.made[f.id])
  const rest = view.gaps.filter((f) => !must.includes(f))
  const room = Math.max(0, FIRST - must.length)
  // 원문에서 누른 항목이 접힌 쪽에 있으면 펼쳐서 보인다
  const more = wide || rest.slice(room).some((f) => f.id === active)
  const gaps = more ? [...must, ...rest] : [...must, ...rest.slice(0, room)]
  const order = [...view.sure, ...view.maybe, ...gaps, ...view.asked]
  // 다음 항목이나 원문의 표시를 눌러 열린 카드가 화면 밖에 있으면 보이는 곳으로 데려온다
  useEffect(() => {
    const row = active && document.querySelector<HTMLElement>('li > button[aria-expanded=true]')
    if (!row) return
    const { top } = row.getBoundingClientRect()
    if (top < 100 || top > window.innerHeight * 0.55) row.scrollIntoView({ block: 'start' })
  }, [active])
  const next = () => {
    const i = order.findIndex((f) => f.id === active)
    const after = [...order.slice(i + 1), ...order.slice(0, i)].find((f) => !desk.made[f.id] || view.half.includes(f.id))
    setActive(after?.id)
    // 누른 단추가 사라지므로 새로 열린 항목으로 초점을 옮긴다
    setTimeout(() => document.querySelector<HTMLElement>('li > button[aria-expanded=true]')?.focus({ preventScroll: true }))
  }
  const list = (fs: Finding[]) => (
    <ul className="divide-y divide-line-100 overflow-hidden rounded-lg border border-line-200 bg-white">
      {fs.map((f) => (
        <li key={f.id}>
          <Row f={f} names={view.ends[f.id]?.at.map((w, i) => `${i ? '시작' : '끝'} ${show(w, view.year)}`)} made={view.edits.find((e) => e.finding.id === f.id)?.made ?? desk.made[f.id]} half={view.half.includes(f.id)} open={active === f.id} posts={linked(f.id)} onClick={() => setActive(active === f.id ? undefined : f.id)} />
          {active === f.id && <Card key={f.id} f={f} desk={desk} view={view} dispatch={dispatch} onNext={next} last={!order.some((x) => x.id !== f.id && !desk.made[x.id])} onFix={onFix} />}
        </li>
      ))}
    </ul>
  )
  return (
    <div className="px-4 pt-5 pb-28 sm:px-6">
      <Summary view={view} desk={desk} asking={asking} askAgain={askAgain} />
      {view.unread.length > 0 && (
        <p className="-mt-3 mb-5 flex flex-wrap items-center gap-x-2 text-sm text-ink-500">
          날짜·숫자 {view.unread.length}곳은 자동으로 비교하지 못했습니다. 직접 확인해 주세요.
          <button type="button" aria-pressed={blank} onClick={() => setBlank(!blank)} className="font-semibold text-ink-900 underline underline-offset-4">{blank ? '표시 끄기' : '원문에 표시하기'}</button>
        </p>
      )}
      {view.sure.length > 0 && <Group title="서로 다르게 적힌 곳" n={view.sure.length} note="꼭 정해 주세요. 후보는 공고에 나온 순서입니다.">{list(view.sure)}</Group>}
      {view.maybe.length > 0 && <Group title="확인해 볼 것" n={view.maybe.length} note={`${desk.ai?.lead ? '자동 비교로만 찾은' : 'AI만 고른'} 것입니다. 실제로는 어긋나지 않을 수 있습니다.`}>{list(view.maybe)}</Group>}
      {view.gaps.length > 0 && (
        <Group title="공고에 답이 없는 질문" n={view.gaps.length} note="더 적어 두면 좋은 내용입니다. 지난 대회에서 많이 물어본 순서입니다.">
          {list(gaps)}
          {gaps.length < view.gaps.length && <Button look="quiet" size="sm" className="mt-2" onClick={() => setMore(true)}>{view.gaps.length - gaps.length}개 더 보기</Button>}
          {more && rest.length > room && <Button look="quiet" size="sm" className="mt-2" onClick={() => setMore(false)}>적게 보기</Button>}
        </Group>
      )}
      {view.asked.length > 0 && <Group title="문의로 새로 알게 된 질문" n={view.asked.length}>{list(view.asked)}</Group>}
      {view.doubts.length > 0 && <Doubts list={view.doubts} dispatch={dispatch} />}
      {view.dropped.length > 0 && (
        <details className="mt-6 text-xs text-ink-500">
          <summary className="py-1 font-semibold">정하지 않고 넘긴 것 {view.dropped.length}</summary>
          <ul className="mt-1 space-y-1">{view.dropped.map((f) => <li key={f.id} className="flex items-center justify-between gap-2"><span>{f.title}</span><Button size="sm" look="quiet" onClick={() => dispatch({ type: 'undo', id: f.id })}>되돌리기</Button></li>)}</ul>
        </details>
      )}
    </div>
  )
}

function Summary({ view, desk, asking, askAgain }: { view: View; desk: Desk; asking: Asking; askAgain: () => void }) {
  const n = view.sure.length, g = view.maybe.length + view.gaps.length + view.asked.length
  return (
    <div className="mb-5" aria-live="polite">
      <h1 className="text-xl font-bold tracking-[-0.01em]">
        {n + g === 0 ? '더 정할 것을 찾지 못했습니다' : !n ? '서로 다르게 적힌 곳을 찾지 못했습니다' : view.left.must ? `${n}곳이 서로 다르게 적혀 있습니다` : `서로 다르게 적힌 ${n}곳을 모두 살펴봤습니다`}
      </h1>
      <p className="mt-1 text-sm text-ink-500">
        날짜·숫자·형식 {view.counts.values}개를 서로 맞대어 보고, 지난 대회에서 자주 나온 질문 {view.verdicts.filter((v) => v.status !== 'na').length}개의 답이 있는지 찾아봤습니다.
        {desk.log.length > 0 && ` 지금까지 ${desk.log.length}건을 맞췄습니다.`}
      </p>
      {desk.sample.id === 'mine' && view.counts.values < 4 && (
        <p className="mt-3 rounded-md border border-line-300 bg-white px-3 py-2 text-sm">날짜나 숫자가 거의 없는 글입니다. 일정과 규칙까지 공고 전체를 붙여 넣었는지 확인해 주세요. <a href="#/" className="font-semibold underline underline-offset-4">다시 붙여넣기</a></p>
      )}
      {asking === 'on' && (
        <div className="mt-3 rounded-md border border-line-200 bg-white px-3 py-2.5 text-sm" role="status">
          <span className="font-semibold">AI가 공고를 읽고 있습니다.</span> 자동 비교로 찾은 것부터 먼저 정해도 됩니다. 더 찾으면 아래에 보탭니다.
          <span className="mt-2 block h-1 overflow-hidden rounded-full bg-line-100"><span className="block h-full w-1/3 animate-[sweep_1.4s_ease-in-out_infinite] rounded-full bg-ink-400" /></span>
        </div>
      )}
      {asking === 'fail' && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line-300 bg-white px-3 py-2 text-sm" role="status">
          <span className="flex-1">AI가 답하지 않았습니다. 지금은 자동 비교로 찾은 것만 보입니다.</span><Button size="sm" onClick={askAgain}>AI에게 다시 묻기</Button>
        </p>
      )}
    </div>
  )
}

function Group({ title, n, note, children }: { title: string; n: number; note?: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
        <h2 className="text-base font-bold">{title}</h2><span className="text-sm font-semibold text-ink-500 tabular-nums">{n}</span>
        {note && <p className="text-xs text-ink-500">{note}</p>}
      </div>
      {children}
    </section>
  )
}

function Row({ f, names = f.options.map((o) => o.label), made, half, open, posts, onClick }: { f: Finding; names?: string[]; made?: Made; half: boolean; open: boolean; posts: number; onClick: () => void }) {
  const later = made?.d.type === 'later'
  const said = made && !later ? made.label : f.kind === 'conflict' ? names.join(' ↔ ') : f.question
  return (
    <button type="button" aria-expanded={open} onClick={onClick} className={cx('flex w-full scroll-mt-4 items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-paper-50', open && 'bg-paper-50')}>
      <Glyph kind={markOf(f, half ? undefined : made)} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold">{f.title}</span>
          {posts > 0 && <Tag>문의 {posts}</Tag>}
          {f.kind === 'conflict' && f.weight === 'low' && <Tag>영향 작음</Tag>}
          {f.kind === 'conflict' && f.source === 'ai' && <Tag>AI가 찾음</Tag>}
          {later && <Tag tone="hold">나중에</Tag>}
          {half && <Tag>{f.options.some((o) => o.draft) ? '초안 확인 전' : '고쳐 적기 전'}</Tag>}
        </span>
        <span className={cx('mt-0.5 block text-sm tabular-nums', !open && 'truncate', made && !later ? 'font-semibold text-pick-700' : 'text-ink-500')}>{said}</span>
      </span>
    </button>
  )
}

function Card({ f, desk, view, dispatch, onNext, last, onFix }: { f: Finding; desk: Desk; view: View; dispatch: Dispatch<Action>; onNext: () => void; last: boolean; onFix: () => void }) {
  const made = desk.made[f.id]
  const box = useRef<HTMLDivElement>(null)
  const answered = view.seen.filter((s) => (s.link.findingId === f.id || f.id === `p-${s.post.id}`) && s.post.answer).map((s) => s.post)
  const mine = view.edits.find((e) => e.finding.id === f.id)
  const settled = made && made.d.type !== 'later' && !view.half.includes(f.id)
  // 초안을 읽는 동안에는 되돌리기를 초안 옆에 둔다
  const offered = view.half.includes(f.id) && f.options.some((o) => o.draft)
  // 꼭 정할 것을 다 정했으면 아래 막대의 "맞추러 가기"가 파란 단추가 된다. 파란 단추는 한 번에 하나만 둔다.
  const ready = view.left.must === 0

  // 숫자 키로 고르기: 글을 쓰는 중이 아닐 때만
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('textarea, input:not([type=radio])') || e.ctrlKey || e.metaKey || e.altKey) return
      const n = Number(e.key)
      const pick = n >= 1 && n <= 9 ? box.current?.querySelectorAll<HTMLInputElement>('input[type=radio]')[n - 1] : undefined
      pick?.focus({ preventScroll: true }); pick?.click()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  return (
    <div ref={box} className="border-t border-line-100 bg-paper-50 px-4 pt-3 pb-4 sm:pl-12">
      <p className="text-sm text-ink-700">{f.why}</p>
      {f.asked && <p className="mt-1 text-xs text-ink-500">지난 대회 {f.asked.contests}곳에서 {f.asked.inquiries}번 나온 질문입니다.</p>}
      {answered.map((p) => (
        <div key={p.id} className="mt-3 rounded-md border border-line-200 bg-white px-3 py-2 text-sm">
          <p className="text-xs font-semibold text-ink-500">{p.at} 문의에 이미 나간 답변</p>
          <p className="mt-0.5">{p.answer!.text}</p>
        </div>
      ))}
      {f.kind === 'conflict' && f.source === 'ai' && !f.options.some((o) => o.value) ? <Lines f={f} desk={desk} dispatch={dispatch} /> : f.kind === 'conflict' && !f.options.some((o) => o.value) ? <ByHand f={f} /> : isTurned(f) ? <Ends f={f} desk={desk} view={view} dispatch={dispatch} /> : f.kind === 'conflict' ? <Values f={f} desk={desk} view={view} dispatch={dispatch} answer={answered[0]?.answer?.text} /> : <Sentences f={f} desk={desk} view={view} dispatch={dispatch} />}
      {mine && mine.edits.length === 0 && made?.d.type === 'value' && f.check === '금액' && <p className="mt-3 text-sm text-ink-700">총상금은 그대로 둡니다. 상마다 적힌 금액 가운데 틀린 줄을 원문의 <b>직접 고치기</b>로 고쳐 주세요.</p>}
      {mine && mine.edits.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-semibold text-ink-500">이렇게 정하면 바뀌는 곳 {mine.edits.length}</p>
          <ul className="space-y-1.5">{mine.edits.map((e) => <li key={e.id} className="rounded-md bg-white px-3 py-2 text-sm"><p className="text-xs text-ink-500">{e.where}{e.by === 'ai' && ' · AI가 쓴 초안대로'}</p><Diff e={e} />{e.note && <p className="mt-1 text-xs font-semibold text-find-700">{e.note}</p>}</li>)}</ul>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {settled && !last && <Button look={ready ? 'line' : 'primary'} onClick={onNext}>다음 항목</Button>}
        {settled && last && !ready && <Button look="primary" onClick={onFix}>맞추러 가기</Button>}
        {offered ? null : made ? <Button onClick={() => dispatch({ type: 'undo', id: f.id })}>되돌리기</Button> : (
          <>
            <Button onClick={() => { dispatch({ type: 'decide', id: f.id, made: { d: { type: 'later' }, label: '나중에' } }); onNext() }}>나중에 정하기</Button>
            <Button look="quiet" onClick={() => { dispatch({ type: 'decide', id: f.id, made: { d: { type: 'different' }, label: '넘김' } }); onNext() }}>{f.kind === 'conflict' ? '어긋난 것이 아닙니다' : '이 대회에는 필요 없습니다'}</Button>
          </>
        )}
      </div>
    </div>
  )
}

/** 고르는 칸 오른쪽에 보이는 숫자 키 */
const Key = ({ n }: { n: number }) => <kbd aria-hidden title="숫자 키로 고르기" className="ml-auto hidden size-6 shrink-0 items-center justify-center rounded-sm border border-line-200 bg-paper-50 font-sans text-2xs font-semibold text-ink-500 lg:inline-flex">{n}</kbd>

/** 어느 줄이 틀렸는지 계산으로는 알 수 없는 경우: 원문에서 직접 고친다 */
function ByHand({ f }: { f: Finding }) {
  return <p className="mt-3 rounded-md border border-line-200 bg-white px-3.5 py-3 text-sm">{f.options.map((o) => o.label).join(' 또는 ')} 가운데 무엇이 맞는지, 어느 항목을 고쳐야 하는지는 원문을 보고 정해야 합니다. 원문의 <b>직접 고치기</b>로 고치면 바로 다시 읽습니다.</p>
}

/** 값만 바꿔서는 맞출 수 없는 두 줄: 맞는 줄을 고르면 AI가 쓴 초안을 보이고, 사람이 눌러야 정해진다. 초안이 없으면 직접 고쳐 적는다. */
function Lines({ f, desk, dispatch }: { f: Finding; desk: Desk; dispatch: Dispatch<Action> }) {
  const made = desk.made[f.id], cur = made?.d.type === 'swap' ? made.d : undefined
  const [hand, setHand] = useState(false)
  const raw = (i: number) => desk.places.find((p) => p.id === f.spans[i].place)!.text.slice(f.spans[i].start, f.spans[i].end)
  const where = (i: number) => { const p = desk.places.find((p) => p.id === f.spans[i].place)!; return whereOf(p, toLines(p).find((l) => l.start === f.spans[i].start)!) }
  const set = (keep: 0 | 1, text: string, more?: string[]) => dispatch({ type: 'decide', id: f.id, made: { d: { type: 'swap', keep, text, more }, label: f.options[keep].label } })
  const draft = cur && f.options[cur.keep].draft, still = cur && cur.text.trim() === raw(1 - cur.keep).trim()
  const take = () => set(cur!.keep, draft![0].text, draft!.slice(1).map((x) => x.text))
  return (
    <fieldset className="mt-3 min-w-0">
      <legend className="mb-2 text-sm font-semibold">어느 줄이 맞나요?</legend>
      <div className="space-y-2">
        {([0, 1] as const).map((i) => (
          <label key={i} className={cx('flex cursor-pointer gap-3 rounded-md border bg-white px-3.5 py-3 transition-colors', cur?.keep === i ? 'border-pick-600 ring-1 ring-pick-600' : 'border-line-200 hover:border-ink-400')}>
            <input type="radio" name={f.id} checked={cur?.keep === i} onChange={() => { setHand(false); set(i, raw(1 - i)) }} className="mt-1 size-4 shrink-0 accent-pick-600" />
            <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-ink-500">{where(i)}</span><span className="block">{f.options[i].label}</span></span>
            <Key n={i + 1} />
          </label>
        ))}
      </div>
      {cur && draft && still && !hand && (
        <div className="mt-4">
          <p className="text-sm font-semibold">다른 줄은 이렇게 고치면 됩니다 <span className="ml-1 text-xs font-normal text-ink-500">AI가 쓴 초안입니다. 읽어 보고 눌러 주세요.</span></p>
          <ul className="mt-1.5 space-y-1.5">
            {editsFor(desk.places, [], f, { type: 'swap', keep: cur.keep, text: draft[0].text, more: draft.slice(1).map((x) => x.text) }).map((e) => (
              <li key={e.id} className="rounded-md border border-line-200 bg-white px-3.5 py-2.5 text-sm">
                <p className="text-xs text-ink-500">{e.where}</p><Diff e={e} />
                {e.note && <p className="mt-1 text-xs font-semibold text-find-700">{e.note}</p>}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button look="primary" onClick={take}>이 문장으로 고치기</Button>
            <Button onClick={() => { setHand(true); take() }}>다듬어서 쓰기</Button>
            <Button look="quiet" onClick={() => dispatch({ type: 'undo', id: f.id })}>되돌리기</Button>
          </div>
        </div>
      )}
      {cur && (hand || !draft) && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={`line-${f.id}`} className="text-xs font-semibold text-ink-500">다른 줄을 맞게 고쳐 적기 · {where(1 - cur.keep)}</label>
            {!draft && cur.text.trim() !== raw(cur.keep).trim() && !raw(cur.keep).includes('\t') && <Button size="sm" onClick={() => set(cur.keep, raw(cur.keep))}>맞는 줄과 똑같이 쓰기</Button>}
          </div>
          <textarea id={`line-${f.id}`} rows={3} value={flat(cur.text)} onChange={(e) => set(cur.keep, e.target.value.replace(/ \| /g, '\t'), cur.more)} className="mt-1 w-full rounded-md border border-line-300 bg-white p-3 text-sm leading-6 focus:border-pick-600" />
          {still && <p className="mt-1 text-xs text-ink-500">아직 그대로입니다. 틀린 부분을 고쳐 적어 주세요.</p>}
        </div>
      )}
    </fieldset>
  )
}

/** 시작이 끝보다 늦은 기간: 맞는 쪽을 고르고 다른 쪽은 새로 적는다. 고른 값을 다른 쪽에도 넣으면 시작과 끝이 같은 기간이 된다. */
function Ends({ f, desk, view, dispatch }: { f: Finding; desk: Desk; view: View; dispatch: Dispatch<Action> }) {
  // 후보는 끝, 시작의 차례다. 다른 항목에서 이미 고치는 쪽은 고쳐질 값을 보이고, 그쪽은 다시 묻지 않는다.
  const yr = yearResolver(desk.places, []), dated = (v: Value) => ({ ...(v as When), y: yr(v) }), [end0, start0] = f.options.map((o) => dated(o.value!)), { at: [end, start], set: [set0, set1] } = view.ends[f.id]
  const only = set0 === set1 ? undefined : set0 ? '끝' : '시작'
  // 시작과 끝의 해가 다르면 해까지 보인다. 그러지 않으면 1월 11일이 왜 1월 22일보다 늦다는지 알 수 없다.
  const split = end.y !== start.y, full = (w: When) => `${split && w.y ? `${w.y}년 ` : ''}${show(w, view.year)}`
  const at = (w: When) => whenKey(w, view.year), say = (v: Value) => (v.t === 'range' ? `${full(v.from)} ~ ${full(v.to)}` : v.t === 'when' ? full(v) : show(v, view.year))
  const made = desk.made[f.id], cur = made?.d.type === 'value' && made.d.value.t === 'range' ? made.d.value : undefined
  const [picked, setPicked] = useState(cur && (at(cur.to) === at(end0) ? '끝' : '시작')), keep = only ?? picked, byEnd = keep === '끝'
  const [typed, setTyped] = useState(cur ? say(byEnd ? cur.from : cur.to) : '')
  // 시각을 빼고 적으면 고치기 전 시각을 그대로 둔다
  const old = byEnd ? start : end, read = typed ? (parseLike(typed, end) as When | null) : null, other = read && dated(read.hh === undefined ? { ...read, hh: old.hh, mm: old.mm } : read)
  // 해 없이 적은 날짜는 두는 쪽과 바로 서는 해로 읽는다
  if (split && read && other && read.y === undefined) { const fits = (y?: number) => (byEnd ? at({ ...other, y }) < at(end) : at({ ...other, y }) > at(start)); other.y = [other.y, end.y, start.y].find(fits) ?? other.y }
  const range = other && { t: 'range' as const, from: byEnd ? other : start, to: byEnd ? end : other }, own = range && at(range.from) < at(range.to) ? range : null
  // 그대로 두는 쪽은 공고에 적힌 값으로 적어 둔다. 고쳐질 값으로 적으면 같은 글자를 두 항목이 고치게 된다.
  const set = () => own && dispatch({ type: 'decide', id: f.id, made: { d: { type: 'value', value: byEnd ? { ...own, to: end0 } : { ...own, from: start0 } }, label: say(own) } })
  const same = cur && own && at(byEnd ? cur.from : cur.to) === at(byEnd ? own.from : own.to)
  return (
    <fieldset className="mt-3 min-w-0">
      <legend className="mb-2 text-sm font-semibold">어느 쪽이 맞나요?</legend>
      <div className="space-y-2">
        {[end, start].map((v, i) => { const name = i ? '시작' : '끝'; return (only ?? name) === name && (
          <label key={name} className={cx('flex cursor-pointer gap-3 rounded-md border bg-white px-3.5 py-3 transition-colors', keep === name ? 'border-pick-600 ring-1 ring-pick-600' : 'border-line-200 hover:border-ink-400')}>
            <input type="radio" name={f.id} checked={keep === name} onChange={() => { setPicked(name); setTyped(''); if (made) dispatch({ type: 'undo', id: f.id }) }} className="mt-1.5 size-4 shrink-0 accent-pick-600" />
            <span className="min-w-0 flex-1"><span className="block text-lg leading-7 font-bold tabular-nums">{name} {say(v)}</span><span className="block text-xs text-ink-500">{only ? '앞에서 정한 값입니다. ' : '이 값은 두고 '}{i ? '끝을' : '시작을'} 고칩니다.</span></span>
            <Key n={i + 1} />
          </label>
        ) })}
        {keep && (
          <div className={cx('rounded-md border bg-white px-3.5 py-3', same ? 'border-pick-600 ring-1 ring-pick-600' : 'border-line-200')}>
            <label className="text-sm font-semibold" htmlFor={`own-${f.id}`}>{byEnd ? '시작을' : '끝을'} 언제로 고칠까요?</label>
            <div className="mt-1.5 flex gap-2">
              <input id={`own-${f.id}`} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`예: ${hint(end, view.year)}`}
                onKeyDown={(e) => { if (e.key === 'Enter') set() }} aria-invalid={Boolean(typed && !own)} aria-describedby={`own-${f.id}-msg`} className="h-10 min-w-0 flex-1 rounded-md border border-line-300 px-3 text-sm focus:border-pick-600" />
              <Button disabled={!own} onClick={set}>이 값으로 정하기</Button>
            </div>
            <p id={`own-${f.id}-msg`} className={cx('mt-1 text-xs', typed && !own ? 'text-find-700' : 'text-ink-500')}>
              {!typed ? '' : !range ? `날짜로 읽을 수 없습니다. ${hint(end, view.year)}처럼 적어 주세요.` : !own ? (byEnd ? `시작은 ${say(end)}보다 앞이어야 합니다.` : `끝은 ${say(start)}보다 뒤여야 합니다.`) : same ? `${say(own)}(으)로 정했습니다.` : `${say(own)}(으)로 읽었습니다.`}
            </p>
          </div>
        )}
      </div>
    </fieldset>
  )
}

/** 어긋난 값 가운데 고르기 */
function Values({ f, desk, view, dispatch, answer }: { f: Finding; desk: Desk; view: View; dispatch: Dispatch<Action>; answer?: string }) {
  const made = desk.made[f.id]
  const cur = made?.d.type === 'value' ? made.d.value : undefined
  const like = f.options.find((o) => o.value)?.value
  const [typed, setTyped] = useState('')
  // "PDF 또는 HWP"의 뒤쪽을 말없이 버리지 않는다
  const two = like?.t === 'format' && formatsIn(typed).length > 1
  // 시각을 빼고 적으면 후보에 적힌 시각을 그대로 쓴다. 후보의 시각이 서로 다르면 시각까지 적게 한다.
  const read = like && typed ? parseLike(typed, like) : null, times = f.options.flatMap(({ value: v }) => (v?.t === 'when' && v.hh !== undefined ? [v] : []))
  const late = read?.t === 'when' && read.hh === undefined && times.some((t) => t.hh !== times[0].hh || (t.mm ?? 0) !== (times[0].mm ?? 0))
  const own = late ? null : read?.t === 'when' && read.hh === undefined && times.length ? { ...read, hh: times[0].hh, mm: times[0].mm } : read
  const isOwn = cur && !f.options.some((o) => o.value && same(o.value, cur, view.year))
  const pick = (value: Value, label: string) => dispatch({ type: 'decide', id: f.id, made: { d: { type: 'value', value }, label } })
  return (
    <fieldset className="mt-3 min-w-0">
      <legend className="sr-only">{f.title}: 맞는 값 고르기</legend>
      <div className="space-y-2">
        {f.options.filter((o) => o.value).map((o, i) => {
          const on = Boolean(cur && same(o.value!, cur, view.year)) && !isOwn
          const spots = o.facts.filter((x, k) => o.facts.findIndex((y) => y.span.place === x.span.place && y.line.n === x.line.n) === k)
          return (
            <label key={o.label + i} className={cx('flex cursor-pointer gap-3 rounded-md border bg-white px-3.5 py-3 transition-colors', on ? 'border-pick-600 ring-1 ring-pick-600' : 'border-line-200 hover:border-ink-400')}>
              <input type="radio" name={f.id} checked={on} onChange={() => pick(o.value!, o.label)} className="mt-1.5 size-4 shrink-0 accent-pick-600" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-lg leading-7 font-bold tabular-nums">{o.label}</span>
                  {answer && saysSame(answer, o.value, view.year) && <Tag>이미 나간 답변과 같음</Tag>}
                </span>
                {spots.length === 0 && <span className="mt-0.5 block text-xs text-ink-500">요일이 맞다면 이 날짜입니다.</span>}
                {spots.map((x) => {
                  const p = desk.places.find((p) => p.id === x.span.place)!
                  return (
                    <span key={x.id} className="mt-0.5 block text-xs text-ink-500">
                      <span className="font-semibold text-ink-700">{whereOf(p, x.line)}</span>
                      <span className="block truncate">{flat(x.line.text)}</span>
                    </span>
                  )
                })}
              </span>
              <Key n={i + 1} />
            </label>
          )
        })}
        {like && like.t !== 'items' && like.t !== 'stance' && (
          <div className={cx('rounded-md border bg-white px-3.5 py-3', isOwn ? 'border-pick-600 ring-1 ring-pick-600' : 'border-line-200')}>
            <label className="text-sm font-semibold" htmlFor={`own-${f.id}`}>둘 다 아니면 직접 입력</label>
            <div className="mt-1.5 flex gap-2">
              <input id={`own-${f.id}`} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`예: ${hint(like, view.year)}`}
                onKeyDown={(e) => { if (e.key === 'Enter' && own) pick(own, show(own, view.year)) }}
                aria-invalid={Boolean(typed && !own)} aria-describedby={`own-${f.id}-msg`}
                className="h-10 min-w-0 flex-1 rounded-md border border-line-300 px-3 text-sm focus:border-pick-600" />
              <Button disabled={!own} onClick={() => own && pick(own, show(own, view.year))}>이 값으로 정하기</Button>
            </div>
            <p id={`own-${f.id}-msg`} className={cx('mt-1 text-xs', typed && !own ? 'text-find-700' : 'text-ink-500')}>
              {two ? '형식은 하나만 정할 수 있습니다. 둘 다 받으면 원문의 "직접 고치기"로 적어 주세요.' : late ? `시각도 서로 다릅니다. ${hint(like!, view.year)}처럼 시각까지 적어 주세요.` : typed && !own ? `${kindName(like)}로 읽을 수 없습니다. ${hint(like, view.year)}처럼 적어 주세요.` : own ? `${show(own, view.year)}(으)로 읽었습니다.` : isOwn ? `${made!.label}(으)로 정했습니다.` : ''}
            </p>
          </div>
        )}
      </div>
    </fieldset>
  )
}
const same = (a: Value, b: Value, y: number) => a === b || (sameValue(a, b, y) && show(a, y) === show(b, y))
/** 적는 모양만 보여 주는 예. 후보 값과 헷갈리지 않게 어느 공고에도 없는 값으로 둔다. */
const hint = (v: Value, y: number) => (v.t === 'text' ? '바르게 적은 이름' : v.t === 'when' ? '7월 7일 13:00' : v.t === 'range' ? '7월 1일 13:00 ~ 7월 7일 13:00' : v.t === 'mix' ? '심사위원 80% + 투표 20%' : v.t === 'format' ? 'ZIP' : v.t === 'num' ? show({ ...v, n: 9, hi: undefined }, y) : v.t === 'money' ? '90만 원' : show(v, y))
const kindName = (v: Value) => (v.t === 'when' || v.t === 'range' ? '날짜' : v.t === 'mix' ? '평가 방식' : v.t === 'format' ? '파일 형식' : v.t === 'text' ? '글' : v.t === 'money' ? '금액' : '숫자')

/** 빠진 답을 문장으로 정하기 */
function Sentences({ f, desk, view, dispatch }: { f: Finding; desk: Desk; view: View; dispatch: Dispatch<Action> }) {
  const made = desk.made[f.id]
  const cur = made?.d.type === 'sentence' ? made.d.text : undefined
  const [own, setOwn] = useState(false)
  const v: Judged | undefined = view.verdicts.find((x) => x.item.id === f.bankId)
  const choices = f.choices ?? []
  const picked = choices.findIndex((c) => c.sentence === cur)
  const write = (text: string, label = '정함') => dispatch({ type: 'decide', id: f.id, made: { d: { type: 'sentence', text }, label: text || label } })
  const spot = anchorFor(desk.places, f)
  const line = v?.line
  return (
    <div className="mt-3">
      {f.kind === 'vague' && line && (
        <blockquote className="mb-3 rounded-md border border-line-200 bg-white px-3 py-2 text-sm">
          <span className="text-xs font-semibold text-ink-500">지금 적힌 문장</span><br />{flat(line.text)}
        </blockquote>
      )}
      {v?.split && v.other?.line && (
        <div className="mb-3 rounded-md border border-line-200 bg-white px-3 py-2 text-sm">
          <p className="text-xs font-semibold text-ink-500">{v.other.by === 'ai' ? 'AI가' : '자동 비교가'} 답으로 본 문장</p>
          <p className="mt-0.5">{flat(v.other.line)}</p>
          <Button size="sm" className="mt-2" onClick={() => dispatch({ type: 'settle', bankId: v.item.id, line: v.other!.line })}>이 문장이 답이 맞습니다</Button>
        </div>
      )}
      <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-semibold">{f.question}</legend>
        <div className="space-y-2">
          {choices.map((c, i) => {
            const on = picked === i && !own
            return (
              <label key={c.label + i} className={cx('flex cursor-pointer gap-3 rounded-md border bg-white px-3.5 py-3', on ? 'border-pick-600 ring-1 ring-pick-600' : 'border-line-200 hover:border-ink-400')}>
                <input type="radio" name={f.id} checked={on} onChange={() => { setOwn(false); write(c.sentence) }} className="mt-1 size-4 shrink-0 accent-pick-600" />
                <span className="min-w-0 flex-1"><span className="font-bold">{c.label}</span><span className="mt-0.5 block text-sm text-ink-700">{c.sentence}</span></span>
                <Key n={i + 1} />
              </label>
            )
          })}
          <label className={cx('flex cursor-pointer gap-3 rounded-md border bg-white px-3.5 py-3', (own || (cur !== undefined && picked < 0)) ? 'border-pick-600 ring-1 ring-pick-600' : 'border-line-200 hover:border-ink-400')}>
            <input type="radio" name={f.id} checked={own || (cur !== undefined && picked < 0)} onChange={() => { setOwn(true); if (cur === undefined) write('') }} className="mt-1 size-4 shrink-0 accent-pick-600" />
            <span className="font-bold">직접 입력</span><Key n={choices.length + 1} />
          </label>
        </div>
      </fieldset>
      {(cur !== undefined || own) && (
        <div className="mt-3">
          <label htmlFor={`say-${f.id}`} className="text-xs font-semibold text-ink-500">공고에 넣을 문장 · {spot.near ? whereOf(spot.place, spot.line) : `${spot.place.name} 맨 아래`}</label>
          <textarea id={`say-${f.id}`} rows={3} value={cur ?? ''} onChange={(e) => write(e.target.value)} placeholder="참가자가 읽고 바로 행동할 수 있게 적어 주세요."
            className="mt-1 w-full rounded-md border border-line-300 bg-white p-3 text-sm leading-6 focus:border-pick-600" />
        </div>
      )}
    </div>
  )
}

function Doubts({ list, dispatch }: { list: Judged[]; dispatch: Dispatch<Action> }) {
  return (
    <details className="mt-6 rounded-lg border border-line-200 bg-white px-4 py-3">
      <summary className="text-sm font-semibold">답이 있다고 봤지만 한 번 더 볼 것 {list.length}</summary>
      <p className="mt-1 text-xs text-ink-500">AI와 자동 비교의 판정이 갈린 질문입니다. 문장을 보고 답이 되는지 정해 주세요.</p>
      <ul className="mt-2 divide-y divide-line-100">
        {list.map((v) => {
          const near = v.other?.line, [yes, no] = v.other?.by === 'rule' ? ['AI가', '자동 비교는'] : ['자동 비교가', 'AI는']
          return (
            <li key={v.item.id} className="py-3 text-sm">
              <p className="font-semibold">{BANK.find((b) => b.id === v.item.id)!.question}</p>
              <p className="mt-1.5"><span className="block text-xs font-semibold text-ink-500">{yes} 답으로 본 문장</span>{flat(v.line?.text ?? '')}</p>
              <p className="mt-1.5"><span className="block text-xs font-semibold text-ink-500">{no} 답이 모자란다고 봤습니다</span>{near && near !== v.line?.text ? `가장 가까운 문장: ${flat(near)}` : near ? '같은 문장을 봤지만 이것만으로는 모자란다는 판정입니다.' : '관련 문장을 찾지 못했습니다.'}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {v.line && <Button size="sm" onClick={() => dispatch({ type: 'settle', bankId: v.item.id, line: v.line!.text })}>이 문장이면 충분합니다</Button>}
                <Button size="sm" onClick={() => dispatch({ type: 'settle', bankId: v.item.id, line: null })}>답이 모자랍니다</Button>
              </div>
            </li>
          )
        })}
      </ul>
    </details>
  )
}
