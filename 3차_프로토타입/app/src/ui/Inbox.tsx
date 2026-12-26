import { useMemo, useState } from 'react'
import type { Dispatch } from 'react'
import type { Action, Desk, Link, PostState, Seen, View } from '../state/desk.ts'
import { clock, linkByRule, nowOf } from '../state/desk.ts'
import { BANK } from '../engine/bank.ts'
import type { Topic } from '../engine/inbox.ts'
import { oddValues } from '../engine/notice.ts'
import { josa } from '../engine/josa.ts'
import { whereOf } from '../engine/segment.ts'
import { routeLive } from '../ai/live.ts'
import type { Post } from '../data/types.ts'
import { Copy } from './Copy.tsx'
import { Odds } from './Odds.tsx'
import { Button, Tag } from './parts.tsx'
import { cx } from './util.ts'

const GROUPS: { state: PostState; title: string; note: string }[] = [
  { state: 'ready', title: '답변할 수 있음', note: '정한 내용을 공고에 반영했습니다.' },
  { state: 'answered', title: '공고에 답이 있음', note: '어디에 적혀 있는지 함께 알려 줍니다.' },
  { state: 'check', title: '무엇을 묻는지 확인', note: '자동 분류와 AI가 다르게 읽었습니다.' },
  { state: 'decide', title: '먼저 정해야 함', note: '공고가 어긋났거나 답이 없습니다.' },
  { state: 'person', title: '직접 확인해야 함', note: '오류나 개인 요청입니다. 답을 만들지 않습니다.' },
  { state: 'none', title: '질문이 아님', note: '' },
]

export function Inbox({ desk, view, dispatch, go }: { desk: Desk; view: View; dispatch: Dispatch<Action>; go: (to: string, id?: string) => void }) {
  // 같은 것을 묻는 문의를 한 묶음으로 본다
  const groups = useMemo(() => GROUPS.map((g) => {
    const m = new Map<string, Seen[]>()
    for (const s of view.seen.filter((s) => s.state === g.state)) {
      const key = g.state === 'person' || g.state === 'none' ? s.post.id : s.entry?.findingId ?? s.finding?.id ?? s.link.topic
      m.set(key, [...(m.get(key) ?? []), s])
    }
    return { ...g, bundles: [...m.values()].sort((a, b) => b.length - a.length) }
  }), [view])
  const [sel, setSel] = useState<string>()
  const flat = groups.flatMap((g) => g.bundles)
  const cur = flat.find((b) => b.some((s) => s.post.id === sel)) ?? flat[0]
  return (
    <div className="mx-auto grid max-w-[1320px] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
      <section aria-labelledby="in-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 id="in-h" className="text-xl font-bold">문의 {view.seen.length}</h1>
          <p className="text-xs text-ink-500">{desk.sample.id === 'hitl' ? '실제 문의를 원문 대신 요약해 실었습니다.' : desk.sample.id === 'virtual' ? '모두 지어낸 문의입니다.' : '직접 넣은 문의입니다.'}</p>
        </div>
        <NewPost desk={desk} view={view} dispatch={dispatch} onAdded={setSel} />
        {groups.filter((g) => g.bundles.length).map((g) => (
          <div key={g.state} className="mt-5">
            <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
              <h2 className="font-bold">{g.title}</h2><span className="text-sm font-semibold text-ink-500 tabular-nums">{g.bundles.reduce((n, b) => n + b.length, 0)}</span>
              <p className="text-xs text-ink-500">{g.note}</p>
            </div>
            <ul className="divide-y divide-line-100 overflow-hidden rounded-lg border border-line-200 bg-white">
              {g.bundles.map((b) => {
                const done = b.every((s) => desk.replied[s.post.id])
                return (
                  <li key={b[0].post.id}>
                    <button type="button" aria-current={b === cur} onClick={() => setSel(b[0].post.id)} className={cx('flex w-full items-start justify-between gap-3 px-4 py-3 text-left hover:bg-paper-50', b === cur && 'bg-paper-100 hover:bg-paper-100')}>
                      <span className="min-w-0">
                        <span className="block font-semibold">{b[0].link.ask}</span>
                        <span className="block text-xs text-ink-500">{topicOf(b[0], view)}</span>
                      </span>
                      <span className="flex shrink-0 gap-1">{b.length > 1 && <Tag>같은 문의 {b.length}</Tag>}{done && <Tag tone="pick">답변함</Tag>}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </section>
      <section aria-label="문의 내용과 답변" className="lg:sticky lg:top-6 lg:self-start">{cur && <Detail key={[cur[0].post.id, cur[0].state, cur[0].link.findingId ?? cur[0].link.topic].join()} bundle={cur} desk={desk} view={view} dispatch={dispatch} go={go} />}</section>
    </div>
  )
}

/** 목록에서 문의 아래에 적는 말: 무엇에 대한 문의인지 */
const topicOf = (s: Seen, view: View) =>
  s.link.topic === '오류' ? '화면·업로드 오류' : s.link.topic === '개인' ? '개인 요청' : s.link.topic === '고유' && !s.link.findingId ? '이 대회에만 있는 질문'
    : s.entry?.title ?? s.finding?.title ?? view.verdicts.find((v) => v.item.id === s.link.topic)?.item.short

function Detail({ bundle, desk, view, dispatch, go }: { bundle: Seen[]; desk: Desk; view: View; dispatch: Dispatch<Action>; go: (to: string, id?: string) => void }) {
  const s = bundle[0]
  const [text, setText] = useState(s.reply)
  const canReply = s.state === 'ready' || s.state === 'answered'
  const whole = desk.places.map((p) => p.text).join('\n')
  const odd = canReply ? oddValues(text, {
    decided: s.entry ? [s.value ?? s.entry.value, s.entry.sentence, ...s.entry.edits.map((e) => e.after)].join('\n') : s.line?.text ?? '',
    before: desk.log.flatMap((e) => e.edits.map((x) => x.before)).join('\n'), whole,
  }, view.year) : []
  const done = bundle.every((b) => desk.replied[b.post.id])
  const place = s.line && desk.places.find((p) => p.id === s.line!.place)
  return (
    <div className="rounded-lg border border-line-200 bg-white">
      <ul className="divide-y divide-line-100">
        {bundle.map((b) => (
          <li key={b.post.id} className="px-5 py-4">
            <p className="font-semibold">{b.post.title}</p>
            <p className="mt-1 text-sm text-ink-700">{b.post.body}</p>
            <p className="mt-1.5 text-xs text-ink-500">{[b.post.at, b.post.views && `조회 ${b.post.views}`, b.link.by === 'ai' ? 'AI가 분류' : b.link.by === 'person' ? '직접 분류' : '자동 분류'].filter(Boolean).join(' · ')}</p>
            {b.post.answer && <p className="mt-2 rounded-md bg-paper-50 px-3 py-2 text-sm"><span className="block text-xs font-semibold text-ink-500">이미 나간 답변</span>{b.post.answer.text}</p>}
          </li>
        ))}
      </ul>
      <Sort bundle={bundle} desk={desk} view={view} dispatch={dispatch} />
      <div className="rounded-b-lg border-t border-line-200 bg-paper-50 px-5 py-4">
        {s.state === 'decide' && (
          <>
            <p className="font-semibold">{s.finding ? s.finding.kind === 'conflict' ? `${quoted(s.finding.title, '이/가')} 서로 다르게 적혀 있습니다.` : `"${s.finding.title}"의 답이 공고에 없습니다.` : '공고에 답이 없습니다.'}</p>
            <p className="mt-1 text-sm text-ink-700">{bundle.every((b) => b.post.answer) ? '답변은 이미 나갔습니다. 공고도 같은 내용으로 맞춰 주세요.' : `먼저 정하고 공고에 반영하면 ${bundle.length > 1 ? `문의 ${bundle.length}건의 답변이 한꺼번에` : '답변이'} 준비됩니다.`}</p>
            {s.finding && <Button look="primary" className="mt-3" onClick={() => go('decide', s.finding!.id)}>정하러 가기</Button>}
          </>
        )}
        {s.state === 'check' && (
          <>
            <p className="font-semibold">자동 분류와 AI가 이 문의를 다르게 읽었습니다.</p>
            <p className="mt-1 text-sm text-ink-700">엉뚱한 답이 나가지 않도록 초안을 만들지 않았습니다. 무엇을 묻는 글인지 골라 주세요.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[s.link, s.link.alt!].map((x, i) => (
                <Button key={i} onClick={() => bundle.forEach((b) => dispatch({ type: 'relink', id: b.post.id, link: { topic: x.topic, findingId: x.findingId, ask: b.link.ask, by: 'person' } }))}>
                  {nameOf(x, desk, view)}<span className="ml-1.5 text-xs font-normal text-ink-500">{(i === 0) === (s.link.by === 'ai') ? 'AI가 읽은 것' : '자동으로 분류한 것'}</span>
                </Button>
              ))}
            </div>
          </>
        )}
        {s.state === 'person' && <p className="text-sm text-ink-700">{s.link.topic === '오류' ? '화면이나 업로드 문제라 공고로는 풀 수 없습니다. 상황을 확인하고 직접 답해 주세요. 초안은 만들지 않습니다.' : '한 사람의 제출물이나 계정을 처리하는 요청입니다. 확인하고 직접 답해 주세요. 초안은 만들지 않습니다.'}</p>}
        {s.state === 'none' && <p className="text-sm text-ink-700">답이 필요한 질문이 아닌 것으로 봤습니다.</p>}
        {canReply && (
          <>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="reply" className="font-semibold">답변 초안{bundle.length > 1 && ` · ${bundle.length}건에 함께 사용`}</label>
              {place && s.line && <Tag>{whereOf(place, s.line)}</Tag>}
            </div>
            <textarea id="reply" rows={7} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => bundle.forEach((b) => dispatch({ type: 'reply', id: b.post.id, text }))} className="mt-2 field-sizing-content max-h-104 min-h-44 w-full rounded-md border border-line-300 bg-white p-3 text-sm leading-6 focus:border-pick-600" />
            <Odds list={odd} ok="답변의 날짜와 숫자가 공고와 같습니다." />
            <div className="mt-3 flex flex-wrap gap-2">
              <Copy text={text} label="답변 복사" size="md" look="primary" />
              <Button onClick={() => bundle.forEach((b) => dispatch({ type: 'replied', id: b.post.id, at: done ? null : clock(nowOf(desk)) }))}>{done ? '답변함 취소' : '답변함으로 표시'}</Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** 따옴표로 묶은 이름 뒤에 받침에 맞는 조사를 붙인다 */
const quoted = (name: string, pair: Parameters<typeof josa>[1]) => `"${name}"${josa(name, pair).slice(name.length)}`
const nameOf = (x: { topic: Topic; findingId?: string }, desk: Desk, view: View) => view.all.find((f) => f.id === x.findingId)?.title ?? desk.log.find((e) => e.findingId === x.findingId)?.title ?? BANK.find((b) => b.id === x.topic)?.short ?? (x.topic === '고유' ? '이 대회에만 있는 내용' : x.topic === '오류' ? '화면·업로드 오류' : x.topic === '개인' ? '개인 요청' : '질문이 아님')

/** 무엇을 묻는 글인지 사람이 바로잡는 칸 */
function Sort({ bundle, desk, view, dispatch }: { bundle: Seen[]; desk: Desk; view: View; dispatch: Dispatch<Action> }) {
  const l = bundle[0].link
  const gapOf = (id: string) => view.all.find((f) => f.bankId === id)?.id
  const set = (topic: Topic, findingId?: string) => bundle.forEach((b) => dispatch({ type: 'relink', id: b.post.id, link: { topic, findingId, ask: b.link.ask, by: 'person' } }))
  // 이미 공고에 반영한 것도 그대로 고를 수 있어야 답변이 이어진다
  // 두 번 고친 것은 하나만, 고쳤다가 다시 어긋난 것은 어긋난 쪽으로만 보인다
  const open = view.all.filter((f) => !f.bankId && !f.id.startsWith('p-')), done = new Map(desk.log.filter((e) => !/^[qp]-/.test(e.findingId)).map((e) => [e.findingId, `${e.title} (반영함)`]))
  const conflicts = [...open, ...[...done].filter(([id]) => !open.some((f) => f.id === id)).map(([id, title]) => ({ id, title }))]
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-100 px-5 py-3 text-sm">
      <label htmlFor="sort" className="font-semibold">문의 주제</label>
      <select id="sort" value={l.findingId && conflicts.some((f) => f.id === l.findingId) ? l.findingId : l.topic}
        onChange={(e) => { const x = e.target.value; const f = conflicts.find((f) => f.id === x); if (f) set('어긋남', f.id); else set(x as Topic, gapOf(x)) }}
        className="h-9 max-w-full min-w-0 rounded-md border border-line-300 bg-white px-2 text-sm">
        {conflicts.length > 0 && <optgroup label="서로 다르게 적힌 곳">{conflicts.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}</optgroup>}
        <optgroup label="자주 나오는 질문">{BANK.map((b) => <option key={b.id} value={b.id}>{b.short}</option>)}</optgroup>
        <optgroup label="그 밖">{(['고유', '오류', '개인', '아님'] as Topic[]).map((t) => <option key={t} value={t}>{nameOf({ topic: t }, desk, view)}</option>)}</optgroup>
      </select>
      {l.by !== 'person' && l.alt && bundle[0].state !== 'check' && <span className="flex flex-wrap items-center gap-2 text-xs text-ink-500">{l.by === 'ai' ? '자동 분류는' : 'AI는'} {quoted(nameOf(l.alt, desk, view), '으로/로')} 봤습니다.<Button size="sm" onClick={() => set(l.alt!.topic, l.alt!.findingId)}>이쪽으로 바꾸기</Button></span>}
    </div>
  )
}

function NewPost({ desk, view, dispatch, onAdded }: { desk: Desk; view: View; dispatch: Dispatch<Action>; onAdded: (id: string) => void }) {
  const [t, setT] = useState('')
  const [busy, setBusy] = useState(false)
  const add = async () => {
    const lines = t.trim().split('\n')
    const post: Post = { id: `n${Date.now()}`, title: lines[0].slice(0, 80), body: lines.slice(1).join('\n').trim() || lines[0], at: '방금' }
    setBusy(true)
    let link: Link
    try { link = (desk.sample.local ? null : await routeLive(post, view)) ?? linkByRule(post, view) } catch { link = linkByRule(post, view) }
    setBusy(false)
    dispatch({ type: 'post', post, link })
    onAdded(post.id); setT('')
  }
  return (
    <div className="mt-3 rounded-lg border border-line-200 bg-white p-3">
      <label htmlFor="new" className="text-sm font-semibold">새 문의 넣어 보기</label>
      <textarea id="new" rows={2} value={t} onChange={(e) => setT(e.target.value)} placeholder="예: 부록도 쪽수에 포함되나요?" className="mt-1.5 w-full rounded-md border border-line-300 p-2.5 text-sm focus:border-pick-600" />
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <p className="text-xs text-ink-500">{desk.posts.length ? '이미 있는 문의와 같은 내용이면 한 묶음이 됩니다.' : '문의를 넣으면 공고의 어느 부분을 묻는지 찾습니다.'}</p>
        <Button size="sm" disabled={!t.trim() || busy} onClick={add}>{busy ? '읽는 중' : '분류하기'}</Button>
      </div>
    </div>
  )
}
