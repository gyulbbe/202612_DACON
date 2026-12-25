import { useState } from 'react'
import type { Dispatch } from 'react'
import type { Action, Desk, Move } from '../state/desk.ts'
import { notMoved } from '../state/desk.ts'
import { cells } from '../engine/notice.ts'
import { Copy } from './Copy.tsx'
import { Diff } from './Diff.tsx'
import { Button } from './parts.tsx'
import { cx } from './util.ts'

/** 대회 페이지의 그 칸에 붙여 넣을 글. 표라면 바뀐 칸만, 비율 칸이라면 이름과 비율을 이은 말이다. */
function pasteOf({ edit, text }: Move): string {
  if (/\n/.test(text)) return cells(text)
  if (!text.includes('\t')) return text
  const at = Math.max(0, edit.lineBefore.indexOf(edit.before))
  return text.split('\t')[edit.lineBefore.slice(0, at).split('\t').length - 1] ?? text
}

/**
 * 대회 시스템과 이어져 있지 않으므로 고친 문장은 사람이 옮긴다.
 * 빠뜨리지 않게 하나씩 복사하고 표시하며, 올린 공고를 다시 붙여 넣으면 아직 옮기지 않은 곳을 알려 준다.
 */
export function Moves({ moves, moved, whole, dispatch }: { moves: Move[]; moved: Desk['moved']; whole: string; dispatch: Dispatch<Action> }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [missed, setMissed] = useState<Move[] | null>(null)
  const done = moves.filter((m) => moved[m.key]).length
  const check = () => {
    const miss = notMoved(moves, text)
    setMissed(miss)
    dispatch({ type: 'moved', keys: moves.map((m) => m.key), on: false })
    dispatch({ type: 'moved', keys: moves.filter((m) => !miss.includes(m)).map((m) => m.key), on: true })
  }
  if (!moves.length) return null
  return (
    <div className="rounded-lg border border-line-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">대회 페이지에 옮기기 <span className="ml-1 text-sm font-semibold text-ink-500 tabular-nums">{done}/{moves.length}</span></h2>
        <Copy text={whole} label="고친 공고 전체 복사" />
      </div>
      <p className="mt-1 text-xs text-ink-500">바뀐 문장만 하나씩 복사해 그 칸에 붙여 넣고 표시해 주세요.</p>
      <ul className="mt-3 divide-y divide-line-100 rounded-md border border-line-200">
        {moves.map((m) => (
          <li key={m.key} className="flex items-start gap-3 px-3 py-2.5">
            <input type="checkbox" id={m.key} checked={Boolean(moved[m.key])} onChange={(e) => dispatch({ type: 'moved', keys: [m.key], on: e.target.checked })} className="mt-1 size-4 shrink-0 accent-pick-600" />
            <label htmlFor={m.key} className="min-w-0 flex-1 cursor-pointer text-sm">
              <span className="block text-xs text-ink-500"><b className="font-semibold text-ink-700">{m.title}</b> · {m.edit.where}</span>
              <Diff e={m.edit} />
              {missed?.includes(m) && <span className="mt-0.5 block text-xs font-semibold text-find-700">붙여 넣은 공고에서 이 문장을 찾지 못했습니다.</span>}
            </label>
            <Copy text={pasteOf(m)} label="복사" />
          </li>
        ))}
      </ul>
      {!open && <Button className="mt-3" onClick={() => setOpen(true)}>올린 공고로 다시 확인</Button>}
      {open && (
        <div className="mt-3">
          <label htmlFor="again" className="text-sm font-semibold">올린 공고를 다시 복사해 붙여 넣으세요</label>
          <textarea id="again" rows={4} value={text} onChange={(e) => { setText(e.target.value); setMissed(null) }} className="mt-1.5 w-full rounded-md border border-line-300 p-2.5 text-sm leading-6 focus:border-pick-600" />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <p role="status" className={cx('min-w-0 flex-1 text-sm', missed?.length ? 'font-semibold text-find-700' : 'text-ink-700')}>
              {missed && (missed.length ? `아직 옮기지 않은 곳이 ${missed.length}곳 있습니다.` : `바뀐 ${moves.length}곳이 모두 옮겨졌습니다.`)}
            </p>
            <Button disabled={text.trim().length < 20} onClick={check}>확인하기</Button>
          </div>
        </div>
      )}
    </div>
  )
}
