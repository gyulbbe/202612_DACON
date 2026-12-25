import { useMemo, useRef, useState } from 'react'
import { hitl } from '../data/hitl.ts'
import { draft, virtual } from '../data/virtual.ts'
import { example } from '../data/example.ts'
import type { Sample } from '../data/types.ts'
import type { Desk } from '../state/desk.ts'
import { openDesk, view } from '../state/desk.ts'
import { unpack } from '../state/keep.ts'
import { AI_URL } from '../ai/live.ts'
import { Button, Choose, Glyph, Tag, Wordmark } from './parts.tsx'
import { cx } from './util.ts'

type Open = (s: Sample, id?: string) => void

export function Start({ open, resume, guide }: { open: Open; resume: (d: Desk) => void; guide: () => void }) {
  const [paste, setPaste] = useState(false)
  return (
    <div className="min-h-dvh bg-white">
      <header className="mx-auto flex max-w-[1120px] items-center justify-between px-5 py-5 sm:px-8">
        <Wordmark />
        <Button look="quiet" onClick={guide}>체험 안내</Button>
      </header>
      <main className="mx-auto max-w-[1120px] px-5 pb-20 sm:px-8">
        <div className="grid items-center gap-10 pt-4 pb-12 lg:grid-cols-[1.05fr_0.95fr] lg:pt-8">
          <div>
            <h1 className="text-[1.75rem] leading-[1.35] font-extrabold tracking-[-0.02em] sm:text-[2.25rem]">대회 공고에서 서로 다르게<br className="hidden sm:block" /> 적힌 곳과 빠진 답을 찾습니다</h1>
            <p className="mt-4 max-w-[34rem] text-base text-ink-700">무엇이 맞는지는 운영자가 정합니다. 한 번 정하면 공고 곳곳과 변경 공지, 문의 답변을 같은 내용으로 맞춥니다.</p>
            <div className="mt-7 flex flex-wrap items-center gap-2">
              <Button look="primary" size="lg" aria-expanded={paste} onClick={() => setPaste(!paste)}>내 공고 붙여넣기</Button>
              <Resume resume={resume} />
            </div>
            <h2 className="mt-9 text-sm font-semibold text-ink-500">예시 공고로 먼저 보기</h2>
            <ul className="mt-2 divide-y divide-line-100 border-y border-line-200">
              <Try title="이 대회 공고" note="지금 열려 있는 실제 공고에서 옮긴 것" onClick={() => open(hitl)} />
              <Try title="가상 대회, 올리기 전" note="지어낸 공고를 올리기 전에 점검하기" onClick={() => open(draft)} />
              <Try title="가상 대회, 올린 뒤" note={`지어낸 문의 ${virtual.posts.length}건에 답하고 공고 정정하기`} onClick={() => open(virtual)} />
            </ul>
          </div>
          <Specimen onOpen={() => open(hitl)} />
        </div>
        {paste && <PasteBox open={open} />}
        <Found open={open} />
        <section className="mt-12 grid gap-x-10 gap-y-6 border-t border-line-200 pt-8 md:grid-cols-3" aria-label="하는 일">
          {[
            ['찾기', '날짜·숫자·형식을 모두 읽어 맞대어 보고, 지난 대회 게시판에서 자주 나온 질문의 답이 공고에 있는지 살핍니다.'],
            ['정하기', '어긋난 값은 어디에 적혀 있는지와 함께 나란히 보여 줍니다. 고르는 일은 언제나 사람이 합니다.'],
            ['맞추기', '정한 내용으로 공고, 공지, 답변을 함께 고치고, 고친 공고를 다시 읽어 확인합니다.'],
          ].map(([t, d]) => <div key={t}><h2 className="font-bold">{t}</h2><p className="mt-1 text-sm text-ink-700">{d}</p></div>)}
        </section>
      </main>
    </div>
  )
}

function Try({ title, note, onClick }: { title: string; note: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="group flex w-full items-center gap-3 py-3 text-left">
        <span className="min-w-0 flex-1"><span className="block font-semibold group-hover:underline group-hover:underline-offset-4">{title}</span><span className="block text-xs text-ink-500">{note}</span></span>
        <span className="text-xs font-semibold text-ink-700">열기</span>
      </button>
    </li>
  )
}

/** 저장해 둔 작업 파일을 열어 이어서 한다 */
function Resume({ resume }: { resume: (d: Desk) => void }) {
  const box = useRef<HTMLInputElement>(null)
  const [bad, setBad] = useState(false)
  const read = async (f?: File) => {
    const d = f && unpack(await f.text())
    if (d) resume(d); else setBad(Boolean(f))
    if (box.current) box.current.value = ''
  }
  return (
    <>
      <Button size="lg" look="quiet" onClick={() => box.current?.click()}>저장한 작업 열기</Button>
      <input ref={box} type="file" accept=".json,application/json" aria-label="저장한 작업 파일" className="sr-only" tabIndex={-1} onChange={(e) => read(e.target.files?.[0])} />
      {bad && <p role="alert" className="basis-full text-sm font-semibold text-find-700">앞뒤에서 저장한 작업 파일이 아니거나, 예전 판에서 저장한 파일입니다.</p>}
    </>
  )
}

function PasteBox({ open }: { open: Open }) {
  const [text, setText] = useState('')
  const [ai, setAi] = useState(Boolean(AI_URL))
  const [when, setWhen] = useState<'before' | 'after'>('before')
  const n = text.trim().length, made = text === example
  const start = () => {
    const head = text.trim().split('\n')[0].trim()
    open({ id: 'mine', title: head.length > 3 && head.length <= 40 ? head : '붙여 넣은 공고', host: '운영팀', badge: made ? '지어낸 예시 글' : '직접 붙여 넣은 글', text, posts: [], posted: when === 'after', local: !ai })
  }
  return (
    <section className="mb-10 rounded-lg border border-line-200 bg-paper-50 p-5">
      <label htmlFor="mine" className="font-bold">공고 붙여넣기</label>
      <p className="mt-1 text-sm text-ink-500">대회 페이지에서 전체 선택해 복사한 글이나 공문을 그대로 붙여 넣으세요. {!ai && '글은 이 브라우저 안에서만 읽고, 탭을 닫으면 사라집니다.'}</p>
      <textarea id="mine" autoFocus rows={9} value={text} onChange={(e) => setText(e.target.value)} className="mt-3 w-full rounded-md border border-line-300 bg-white p-3 text-sm leading-6 focus:border-pick-600" placeholder={'1. 대회 개요\n…\n2. 일정\n…\n3. 제출 방법\n…'} />
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <Choose label="공고 상태" value={when} items={[['before', '올리기 전'], ['after', '올린 뒤']]} onChange={setWhen} />
        <span className="text-ink-700">{when === 'before' ? '올리기 전에 어긋난 곳과 빠진 답을 고칩니다.' : '정정하면서 변경 공지와 문의 답변까지 만듭니다.'}</span>
      </div>
      {AI_URL && (
        <label className="mt-3 flex items-start gap-2.5 text-sm">
          <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} className="mt-1 size-4 accent-pick-600" />
          <span><b className="font-semibold">AI에게도 읽히기</b><span className="block text-xs text-ink-500">글이 AI 서버로 전송됩니다. 앞뒤는 글을 저장하지 않지만 AI 회사의 보관 규칙은 따로 있습니다. 밖으로 내면 안 되는 공고라면 꺼 주세요. 이름과 연락처는 지우고 넣어 주세요.</span></span>
        </label>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-500" aria-live="polite">{n === 0 ? '일정, 규칙, 평가 기준을 함께 넣을수록 잘 찾습니다.' : n < 60 ? '조금 더 넣어 주세요. 60자부터 읽습니다.' : made ? '모두 지어낸 글입니다. 실제 기관이나 대회와 관계없습니다.' : `${n.toLocaleString('ko-KR')}자`}</p>
        <span className="flex gap-2">
          <Button onClick={() => setText(example)}>지어낸 예시 넣기</Button>
          <Button look="primary" disabled={n < 60} onClick={start}>찾아보기</Button>
        </span>
      </div>
    </section>
  )
}

/** 첫 화면에서 바로 읽은 결과를 보여 준다. 적어 둔 숫자가 아니라 지금 계산한 값이다. */
function Found({ open }: { open: Open }) {
  const [on, setOn] = useState<'hitl' | 'virtual'>('hitl')
  const s = on === 'hitl' ? hitl : virtual
  const v = useMemo(() => view(openDesk(s)), [s])
  const form = v.gaps.filter((f) => f.check === '제출물'), ask = v.gaps.filter((f) => f.check !== '제출물')
  return (
    <section aria-labelledby="found-h">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="found-h" className="text-lg font-bold">{on === 'hitl' ? '이 대회 공고에서 찾은 것' : '가상 대회 공고에서 찾은 것'}</h2>
          <p className="mt-0.5 text-sm text-ink-500">{s.badge}. 날짜·숫자·형식 {v.counts.values}개를 지금 이 브라우저에서 맞대어 본 결과에 저장된 AI 판정을 더했습니다.</p>
        </div>
        <Choose label="공고 고르기" value={on} items={[['hitl', '이 대회'], ['virtual', '가상 대회']]} onChange={setOn} />
      </div>
      <ul className="mt-4 divide-y divide-line-100 rounded-lg border border-line-200">
        {[...v.sure, ...form].map((f) => (
          <li key={f.id}>
            <button type="button" onClick={() => open(s, f.id)} className="grid w-full grid-cols-[auto_1fr] items-center gap-x-3 px-4 py-3 text-left hover:bg-paper-50 md:grid-cols-[auto_minmax(0,0.8fr)_minmax(0,1.2fr)_auto]">
              <Glyph kind={f.kind} />
              <span className="font-semibold">{f.title}</span>
              <span className="col-start-2 text-sm text-ink-700 tabular-nums md:col-start-auto">{f.kind === 'conflict' ? f.options.map((o) => o.label).join(' ↔ ') : f.why}</span>
              <span className="hidden text-xs font-semibold text-ink-700 md:block">정하기</span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => open(s, ask[0]?.id)} className="grid w-full grid-cols-[auto_1fr] items-center gap-x-3 px-4 py-3 text-left hover:bg-paper-50 md:grid-cols-[auto_minmax(0,0.8fr)_minmax(0,1.2fr)_auto]">
            <Glyph kind="gap" />
            <span className="font-semibold">공고에 답이 없는 질문 {ask.length}</span>
            <span className="col-start-2 text-sm text-ink-700 md:col-start-auto">{ask.slice(0, 4).map((f) => f.title).join(', ')} 등</span>
            <span className="hidden text-xs font-semibold text-ink-700 md:block">정하기</span>
          </button>
        </li>
      </ul>
    </section>
  )
}

/** 이 대회 공고에서 실제로 찾은 한 곳. 말로 설명하는 대신 그대로 보여 준다. */
function Specimen({ onOpen }: { onOpen: () => void }) {
  const wavy = 'text-find-700 underline decoration-find-600 decoration-wavy decoration-1 underline-offset-4'
  const box = 'rounded-md bg-white px-4 py-3 lg:shadow-[0_1px_0_var(--color-line-200)]'
  return (
    <figure className="rounded-lg border border-line-200 bg-paper-50 p-5">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold">발표자료 제출 마감이 두 가지입니다</span><Tag>실제 공고 · 2026-12-24 조회</Tag>
      </figcaption>
      <dl className="mt-4 space-y-2.5">
        <div className={cx(box, 'lg:-translate-x-3')}>
          <dt className="text-xs text-ink-500">규칙/가이드라인 › 4. 최종 발표자료</dt>
          <dd className="mt-0.5 text-lg font-bold tabular-nums">2027년 <span className={wavy}>1월 23일</span> 10:00</dd>
        </div>
        <div className={cx(box, 'lg:translate-x-3')}>
          <dt className="text-xs text-ink-500">상세 일정 › 발표 자료 제출</dt>
          <dd className="mt-0.5 text-lg font-bold tabular-nums">1/25 10:00 ~ <span className={wavy}>1/27</span> 10:00</dd>
        </div>
      </dl>
      <p className="mt-4 text-sm text-ink-700">규칙만 읽은 사람과 일정표만 읽은 사람이 서로 다른 날을 마감으로 압니다. 글자는 모두 맞기 때문에 맞춤법 검사로는 찾을 수 없습니다.</p>
      <Button className="mt-4" onClick={onOpen}>이 공고 열어 보기</Button>
    </figure>
  )
}
