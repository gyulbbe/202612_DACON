import { useEffect, useRef, useState } from 'react'
import type { Dispatch } from 'react'
import type { Action, Desk, View } from '../state/desk.ts'
import { clock, isCarried, movesOf, nowOf, today, wholeText } from '../state/desk.ts'
import { changeLine, oddValues } from '../engine/notice.ts'
import { applyEdits } from '../engine/apply.ts'
import type { Edit, Rest } from '../engine/apply.ts'
import { Copy } from './Copy.tsx'
import { Diff } from './Diff.tsx'
import { Moves } from './Moves.tsx'
import { Odds } from './Odds.tsx'
import { Button, Glyph } from './parts.tsx'
import { cx } from './util.ts'

type Go = (to: string, id?: string) => void

export function Fix({ desk, view, dispatch, go }: { desk: Desk; view: View; dispatch: Dispatch<Action>; go: Go }) {
  const on = view.changes.reduce((n, c) => n + c.edits.length, 0)
  const waiting = view.seen.filter((s) => s.finding && view.changes.some((c) => c.findingId === s.finding!.id)).length
  // 반영하거나 되돌리면 화면이 통째로 바뀐다. 결과의 맨 위부터 보이게 하고, 화면 낭독기도 제목부터 읽게 한다.
  const was = useRef(desk.log.length)
  useEffect(() => {
    if (was.current === desk.log.length) return
    was.current = desk.log.length
    const h = document.querySelector<HTMLElement>('main h1')
    h?.closest('.overflow-y-auto, .lg\\:overflow-y-auto')?.scrollTo(0, 0)
    window.scrollTo(0, 0)
    h?.focus({ preventScroll: true })
  }, [desk.log.length])
  // 고르기만 하고 아직 고쳐 적지 않은 것은 반영한 결과를 가리지 않는다. 결과 화면의 "남은 어긋남"으로 이어진다.
  if (!view.edits.some((e) => e.edits.length) && (desk.log.length || !view.edits.length)) return desk.log.length ? <Done desk={desk} view={view} dispatch={dispatch} go={go} /> : <Empty go={go} />
  return (
    <div className="mx-auto grid max-w-[1320px] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)]">
      <section aria-labelledby="fix-h">
        <h1 id="fix-h" tabIndex={-1} className="text-xl font-bold outline-none">고칠 곳 {on}</h1>
        <p className="mt-1 text-sm text-ink-500">정한 내용과 다르게 적힌 곳을 모두 모았습니다. 빼거나 문구를 다듬을 수 있습니다.</p>
        <div className="mt-4 space-y-4">
          {view.edits.map(({ finding, made, edits, rest }) => (
            <article key={finding.id} className="rounded-lg border border-line-200 bg-white">
              <header className="flex items-start gap-3 border-b border-line-100 px-4 py-3">
                <Glyph kind="done" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{finding.title}</h2>
                  <p className="text-sm font-semibold text-pick-700 tabular-nums">{made.label}</p>
                </div>
                <Button look="quiet" size="sm" onClick={() => go('decide', finding.id)}>다시 정하기</Button>
              </header>
              {edits.length === 0 && <p className="px-4 py-3 text-sm text-ink-500">{made.d.type === 'sentence' ? '넣을 문장이 비어 있습니다.' : made.d.type === 'swap' ? '다른 줄이 아직 그대로입니다. 다시 정하기에서 고쳐 적어 주세요.' : '이미 모든 곳에 이 값으로 적혀 있습니다.'}</p>}
              <ul className="divide-y divide-line-100">
                {edits.map((e) => <EditRow key={e.id} e={e} off={Boolean(desk.skip[e.id])} touched={desk.lines[e.id] !== undefined} dispatch={dispatch} />)}
              </ul>
              {rest.length > 0 && (
                <details className="border-t border-line-100 px-4 py-2.5 text-sm">
                  <summary className="text-ink-700">같은 값이 적힌 다른 {rest.length}곳은 그대로 둡니다{aboutOf(rest) && <span className="text-ink-500"> · {aboutOf(rest)}</span>}</summary>
                  <p className="mt-1.5 text-xs text-ink-500">다른 내용으로 보고 고치지 않았습니다. 같은 내용이면 표시해 함께 고치세요.</p>
                  <ul className="-mx-4 divide-y divide-line-100">{rest.map((e) => <EditRow key={e.id} e={e} off touched={false} dispatch={dispatch} />)}</ul>
                </details>
              )}
            </article>
          ))}
        </div>
      </section>
      <section aria-label="반영하기" className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        {desk.posted && <NoticeBox key={view.notice.body} desk={desk} view={view} dispatch={dispatch} />}
        <div className="rounded-lg border border-line-200 bg-white p-4">
          {!desk.posted && <p className="mb-3 text-sm text-ink-700">아직 올리지 않은 공고라서 변경 공지는 만들지 않습니다.</p>}
          <Button look="primary" size="lg" className="w-full" disabled={!on} onClick={() => dispatch({ type: 'apply', at: clock(nowOf(desk)) })}>공고에 반영하고 다시 확인</Button>
          <p className="mt-2 text-xs text-ink-500">
            고친 공고를 처음부터 다시 읽어 새로 어긋난 곳이 없는지 확인합니다.{waiting > 0 && ` 이 내용을 물어본 문의 ${waiting}건의 답변도 함께 준비됩니다.`}
          </p>
        </div>
      </section>
    </div>
  )
}

const aboutOf = (rest: Rest[]) => [...new Set(rest.map((e) => e.about).filter(Boolean))].join(', ')

function EditRow({ e, off, touched, dispatch }: { e: Edit; off: boolean; touched: boolean; dispatch: Dispatch<Action> }) {
  const [open, setOpen] = useState(false)
  const [t, setT] = useState(e.lineAfter)
  return (
    <li className="flex gap-3 px-4 py-3">
      <input type="checkbox" checked={!off} aria-label={`${e.where} 고치기`} onChange={() => dispatch({ type: 'skip', edit: e.id, on: !off })} className="mt-1 size-4 shrink-0 accent-pick-600" />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-ink-500">{e.where}{e.by === 'ai' && !touched && !off && ' · AI가 쓴 초안'}</p>
        {off ? <p className="mt-0.5 text-sm text-ink-500">고치지 않습니다: {e.lineBefore.replace(/\t/g, ' | ')}</p> : <Diff e={e} />}
        {!off && e.note && <p className="mt-1 text-xs font-semibold text-find-700">{e.note}</p>}
        {open && (
          <div className="mt-2">
            <textarea aria-label="고친 문구" value={t} rows={Math.min(6, t.split('\n').length + 1)} onChange={(x) => setT(x.target.value)} className="w-full rounded-md border border-line-300 p-2.5 text-sm leading-6 focus:border-pick-600" />
            <div className="mt-1.5 flex justify-end gap-2">
              <Button size="sm" look="quiet" onClick={() => setOpen(false)}>그만두기</Button>
              <Button size="sm" disabled={!t.trim()} onClick={() => { dispatch({ type: 'line', edit: e.id, text: t }); setOpen(false) }}>이 문구로 바꾸기</Button>
            </div>
          </div>
        )}
      </div>
      {!open && !off && (
        <span className="flex shrink-0 flex-col items-end">
          {e.start !== e.end || touched ? <Button size="sm" look="quiet" onClick={() => { setT(e.lineAfter); setOpen(true) }}>문구 다듬기</Button> : null}
          {touched && <Button size="sm" look="quiet" onClick={() => dispatch({ type: 'line', edit: e.id, text: null })}>처음 제안으로</Button>}
        </span>
      )}
    </li>
  )
}

function NoticeBox({ desk, view, dispatch }: { desk: Desk; view: View; dispatch: Dispatch<Action> }) {
  const [title, setTitle] = useState(view.notice.title), [body, setBody] = useState(view.notice.body)
  const edits = view.changes.flatMap((c) => c.edits)
  const odd = oddValues(`${title}\n${body}`, {
    decided: [...view.changes.flatMap((c) => [c.value ?? '', c.sentence ?? '', ...c.edits.map((e) => e.after)]), today(nowOf(desk))].join('\n'),
    before: edits.map((e) => e.before).join('\n'),
    whole: applyEdits(desk.places, edits).map((p) => p.text).join('\n'),
    quoted: edits.map(changeLine),
  }, view.year)
  const save = () => { if (title !== view.notice.title || body !== view.notice.body) dispatch({ type: 'notice', notice: { title, body } }) }
  return (
    <div className="rounded-lg border border-line-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="notice-h" className="font-bold">변경 공지 초안</h2>
        <div className="flex gap-1">
          {desk.notice && <Button size="sm" look="quiet" onClick={() => dispatch({ type: 'notice' })}>처음 초안으로</Button>}
          <Copy text={`${title}\n\n${body}`} label="복사" />
        </div>
      </div>
      <input aria-label="공지 제목" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={save} className="mt-3 h-10 w-full rounded-md border border-line-300 px-3 text-sm font-semibold focus:border-pick-600" />
      <textarea aria-label="공지 본문" value={body} rows={9} onChange={(e) => setBody(e.target.value)} onBlur={save} className="mt-2 field-sizing-content max-h-120 min-h-56 w-full rounded-md border border-line-300 p-3 text-sm leading-6 focus:border-pick-600" />
      <Odds list={odd} ok="공지의 날짜와 숫자가 모두 이번에 정한 값과 같습니다." />
    </div>
  )
}

function Empty({ go }: { go: Go }) {
  return (
    <div className="mx-auto max-w-[640px] px-6 py-24 text-center">
      <h1 className="text-xl font-bold">아직 정한 것이 없습니다</h1>
      <p className="mt-2 text-sm text-ink-500">값을 정하면 고칠 곳이 여기에 모입니다.</p>
      <Button look="primary" className="mt-6" onClick={() => go('decide')}>정하러 가기</Button>
    </div>
  )
}

/** 공고에 반영한 뒤: 무엇이 바뀌었는지, 이제 무엇을 하면 되는지 */
function Done({ desk, view, dispatch, go }: { desk: Desk; view: View; dispatch: Dispatch<Action>; go: Go }) {
  const { last } = desk
  const ready = view.seen.filter((s) => s.state === 'ready' && !desk.replied[s.post.id]).length
  const fresh = last?.fresh ?? []
  const later = view.sure.filter((f) => desk.made[f.id]?.d.type === 'later').length
  const open = view.sure.filter((f) => (!desk.made[f.id] || view.half.includes(f.id)) && !fresh.includes(f.id)), left = open.length
  const said = desk.posted && last?.notice.body ? last.notice : undefined
  return (
    <div className={cx('mx-auto grid gap-6 px-4 py-6 sm:px-6', said ? 'max-w-[1320px] lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)]' : 'max-w-[860px]')}>
      <section aria-labelledby="done-h" className="space-y-4">
        <div className="rounded-lg border border-line-200 bg-white p-5" role="status">
          <div className="flex items-start gap-3">
            <Glyph kind={fresh.length ? 'conflict' : 'done'} size={28} />
            <div>
              <h1 id="done-h" tabIndex={-1} className="text-xl font-bold outline-none">{last ? `${last.titles.length}건을 ${last.edits}곳에 맞췄습니다` : `지금까지 ${desk.log.length}건을 맞췄습니다`}</h1>
              <p className="mt-1 text-sm text-ink-700">
                {last && `고친 공고의 날짜·숫자·형식 ${last.values}개를 처음부터 다시 읽었습니다. ${fresh.length ? `고친 값 때문에 새로 어긋난 곳이 ${fresh.length}개 있습니다.` : '고친 내용에서 새로 어긋난 곳을 찾지 못했습니다.'}`}
              </p>
            </div>
          </div>
          {fresh.length > 0 && (
            <ul className="mt-4 divide-y divide-line-100 rounded-md border border-line-200">
              {fresh.map((id) => { const f = view.all.find((x) => x.id === id); return f && <li key={id} className="flex items-center justify-between gap-3 px-4 py-3"><span><span className="font-semibold">{f.title}</span><span className="block text-xs text-ink-500">{f.why}</span></span><Button size="sm" onClick={() => go('decide', id)}>정하기</Button></li> })}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            {ready > 0 && <Button look="primary" onClick={() => go('inbox')}>문의 {ready}건 답변하기</Button>}
            {left + later > 0 && <Button onClick={() => go('decide', open[0]?.id)}>{left > 0 ? `남은 어긋남 ${left}개 정하기` : `미뤄 둔 어긋남 ${later}개 정하기`}</Button>}
            {left + later === 0 && view.left.more > 0 && <Button onClick={() => go('decide')}>더 적으면 좋은 것 보기</Button>}
            {last && desk.prev && (isCarried(desk) ? <p className="self-center text-xs text-ink-500">대회 페이지에 옮겼다고 표시한 곳이 있어 되돌리지 않습니다. 바꾸려면 원문을 직접 고쳐 주세요.</p> : <Button look="quiet" onClick={() => dispatch({ type: 'revert' })}>반영 되돌리기</Button>)}
          </div>
        </div>
        <Moves moves={movesOf(desk)} moved={desk.moved} whole={wholeText(desk.places)} dispatch={dispatch} />
        {!desk.posted && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-200 bg-white p-5">
            <p className="min-w-0 flex-1 basis-56 text-sm text-ink-700">공고를 올린 뒤에 들어오는 문의와 정정은 "올린 뒤"에서 이어서 다룹니다.</p>
            <Button onClick={() => { dispatch({ type: 'posted', on: true }); go('inbox') }}>공고를 올렸습니다</Button>
          </div>
        )}
      </section>
      {said && (
        <section aria-labelledby="said-h" className="rounded-lg border border-line-200 bg-white p-5 lg:sticky lg:top-6 lg:self-start">
          <div className="flex items-center justify-between gap-2">
            <h2 id="said-h" className="font-bold">변경 공지</h2>
            <Copy text={`${said.title}\n\n${said.body}`} label="공지 복사" />
          </div>
          <div className="mt-3 max-h-[60vh] overflow-y-auto rounded-md bg-paper-50 px-4 py-3 text-sm leading-6" tabIndex={0} role="region" aria-label="변경 공지">
            <p className="font-semibold">{said.title}</p>
            <p className="mt-2 whitespace-pre-wrap">{said.body}</p>
          </div>
        </section>
      )}
    </div>
  )
}
