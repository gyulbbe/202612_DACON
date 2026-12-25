import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import type { Sample } from './data/types.ts'
import type { Desk } from './state/desk.ts'
import { openDesk, reduce, view as look } from './state/desk.ts'
import { recorded } from './ai/recorded.ts'
import { AI_URL, draftLive, readLive } from './ai/live.ts'
import { load, markFiled, SAMPLES, save, unfiled } from './state/keep.ts'
import { Decide, type Asking } from './ui/Decide.tsx'
import { Fix } from './ui/Fix.tsx'
import { Guide } from './ui/Guide.tsx'
import { Inbox } from './ui/Inbox.tsx'
import { Log } from './ui/Log.tsx'
import { Paper } from './ui/Paper.tsx'
import { Start } from './ui/Start.tsx'
import { Button, Choose, Tag, Wordmark } from './ui/parts.tsx'
import { cx } from './ui/util.ts'

type Tab = 'decide' | 'fix' | 'inbox' | 'log'
const TABS: Tab[] = ['decide', 'fix', 'inbox', 'log']
const parse = () => {
  const [a, b, c] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent)
  return { page: a || 'start', tab: (TABS.includes(b as Tab) ? b : 'decide') as Tab, id: c || undefined }
}

export default function App() {
  const [at, setAt] = useState(parse)
  const [desk, dispatch] = useReducer(reduce, undefined, () => load() ?? openDesk(SAMPLES.find((s) => s.id === parse().page) ?? SAMPLES[0]))
  const v = useMemo(() => look(desk), [desk])
  useEffect(() => save(desk), [desk])
  // 파일로 저장하지 않은 일이 있으면 탭을 닫기 전에 묻는다
  useEffect(() => {
    const on = (e: BeforeUnloadEvent) => { if (unfiled(desk)) e.preventDefault() }
    window.addEventListener('beforeunload', on)
    return () => window.removeEventListener('beforeunload', on)
  }, [desk])
  useEffect(() => {
    const on = () => setAt(parse())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  // 붙여 넣은 공고는 코드로 먼저 보여 주고, AI가 읽는 대로 더한다
  const { base } = desk, local = Boolean(desk.sample.local)
  const wants = Boolean(AI_URL) && desk.sample.id === 'mine' && !local && !desk.ai
  const [turn, setTurn] = useState(0)
  const [failed, setFailed] = useState(-1)
  useEffect(() => {
    if (!wants) return
    let on = true
    readLive(base).then((ai) => {
      if (!on) return
      dispatch({ type: 'read', ai })
      // 고친 글의 초안은 없어도 일을 이어 갈 수 있으므로, 실패해도 따로 알리지 않는다. 그때는 직접 고쳐 적는다.
      draftLive(base, ai.spots).then((spots) => { if (spots) dispatch({ type: 'draft', spots }) }).catch(() => {})
    }).catch(() => { if (on) setFailed(turn) })
    return () => { on = false }
  }, [base, wants, turn])
  const asking: Asking = !wants ? null : failed === turn ? 'fail' : 'on'
  const to = (h: string) => { location.hash = h }
  // 하던 일이 있으면 이어서, 없으면 처음부터 연다
  const open = (s: Sample, id?: string) => {
    if (desk.sample.id !== s.id || s.id === 'mine' || !desk.log.length) dispatch({ type: 'open', sample: s })
    to(`/${s.id}/decide${id ? `/${encodeURIComponent(id)}` : ''}`); window.scrollTo(0, 0)
  }
  const resume = (d: Desk) => { markFiled(d); dispatch({ type: 'load', desk: d }); to(`/${d.sample.id}/${d.log.length ? 'fix' : 'decide'}`); window.scrollTo(0, 0) }
  const restart = () => { const s = SAMPLES.find((x) => x.id === desk.sample.id); if (s) dispatch({ type: 'open', sample: s }); go('decide') }
  const go = useCallback((tab: string, id?: string) => { location.hash = `/${desk.sample.id}/${tab}${id ? `/${encodeURIComponent(id)}` : ''}`; window.scrollTo(0, 0) }, [desk.sample.id])

  // 주소로 바로 들어온 경우 그 대회를 연다. 붙여 넣은 글은 주소로 되살릴 수 없으므로 처음으로 보낸다.
  useEffect(() => {
    if (at.page === desk.sample.id || at.page === 'start' || at.page === 'guide') return
    const s = SAMPLES.find((x) => x.id === at.page)
    if (s) dispatch({ type: 'open', sample: s })
    else location.hash = '/'
  }, [at.page, desk.sample.id])
  useEffect(() => { document.title = at.page === 'start' ? '앞뒤 · 대회 공고 맞추기' : at.page === 'guide' ? '체험 안내 · 앞뒤' : `${desk.sample.title} · 앞뒤` }, [at.page, desk.sample.title])

  if (at.page === 'start') return <Start open={open} resume={resume} guide={() => to('/guide')} />
  if (at.page === 'guide') return <Guide back={() => history.length > 1 ? history.back() : to('/')} open={open} />

  const waiting = v.seen.filter((s) => (s.state === 'ready' || s.state === 'answered' || s.state === 'check') && !desk.replied[s.post.id]).length
  const fixes = v.changes.reduce((n, c) => n + c.edits.length, 0)
  const nav: { tab: Tab; label: string; n?: number }[] = [
    { tab: 'decide', label: '정하기', n: v.left.must }, { tab: 'fix', label: '맞추기', n: fixes }, ...(desk.posted ? [{ tab: 'inbox' as const, label: '문의함', n: waiting }] : []), { tab: 'log', label: '기록' },
  ]
  // 올리기 전에는 문의가 없으므로 문의함도 없다
  const tab = at.tab === 'inbox' && !desk.posted ? 'decide' : at.tab
  const free = desk.sample.id === 'mine' || desk.sample.id === 'draft'
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="z-20 border-b border-line-200 bg-white">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 sm:px-6">
          <a href="#/" aria-label="앞뒤 처음으로"><Wordmark /></a>
          <div className="order-3 min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-0">
            <p className="flex items-center gap-2"><span className="truncate font-bold">{desk.sample.title}</span>{!free && <Tag>올린 공고</Tag>}</p>
            <p className="truncate text-xs text-ink-500">{desk.sample.badge}{desk.sample.link && <> · <a className="underline underline-offset-2 hover:text-ink-900" href={desk.sample.link} target="_blank" rel="noreferrer">원문 보기</a></>}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {free && <Choose label="공고 상태" value={desk.posted ? 'after' : 'before'} items={[['before', '올리기 전'], ['after', '올린 뒤']]} onChange={(x) => dispatch({ type: 'posted', on: x === 'after' })} />}
            <a href="#/guide" className="hidden text-xs text-ink-500 underline-offset-2 hover:underline md:inline">{desk.sample.id !== 'mine' && recorded.samples[desk.sample.from ?? desk.sample.id] ? '저장된 AI 판정 사용' : AI_URL && !local ? 'AI 연결됨' : 'AI 없이 사용 중'}</a>
            {(desk.log.length > 0 || Object.keys(desk.made).length > 0) && desk.sample.id !== 'mine' && <Button look="quiet" size="sm" onClick={restart}>처음부터</Button>}
            <Button look="quiet" size="sm" onClick={() => to('/guide')}>체험 안내</Button>
          </div>
        </div>
        <nav aria-label="작업" className="flex gap-1 overflow-x-auto px-3 sm:px-5">
          {nav.map((x) => (
            <button key={x.tab} type="button" aria-current={tab === x.tab ? 'page' : undefined} onClick={() => go(x.tab)}
              className={cx('flex h-11 items-center gap-1.5 border-b-2 px-3 text-sm font-semibold whitespace-nowrap', tab === x.tab ? 'border-ink-900 text-ink-900' : 'border-transparent text-ink-500 hover:text-ink-900')}>
              {x.label}{Boolean(x.n) && <span className={cx('min-w-5 rounded-full px-1.5 text-center text-2xs leading-5 tabular-nums', x.tab === 'fix' ? 'bg-pick-600 text-white' : 'bg-paper-100 text-ink-700')}>{x.n}</span>}
            </button>
          ))}
        </nav>
      </header>
      <main className="min-h-0 flex-1 lg:overflow-hidden">
        {tab === 'decide' && <Desk2 desk={desk} v={v} dispatch={dispatch} id={at.id} go={go} fixes={fixes} asking={asking} askAgain={() => setTurn(turn + 1)} />}
        {tab === 'fix' && <div className="h-full lg:overflow-y-auto"><Fix desk={desk} view={v} dispatch={dispatch} go={go} /></div>}
        {tab === 'inbox' && <div className="h-full lg:overflow-y-auto"><Inbox desk={desk} view={v} dispatch={dispatch} go={go} /></div>}
        {tab === 'log' && <div className="h-full lg:overflow-y-auto"><Log desk={desk} view={v} go={go} /></div>}
      </main>
    </div>
  )
}

function Desk2({ desk, v, dispatch, id, go, fixes, asking, askAgain }: { asking: Asking; askAgain: () => void; desk: ReturnType<typeof openDesk>; v: ReturnType<typeof look>; dispatch: Parameters<typeof Decide>[0]['dispatch']; id?: string; go: (t: string, id?: string) => void; fixes: number }) {
  const [paper, setPaper] = useState(false)
  const [blank, setBlank] = useState(false)
  // 처음 펼칠 항목은 들어올 때 한 번만 정한다. 정할 때마다 다시 고르면 고른 카드가 바로 닫혀 버린다.
  const [first] = useState(() => v.sure.find((f) => !desk.made[f.id])?.id)
  const active = id === '-' ? undefined : id ?? first
  const setActive = (x?: string) => go('decide', x ?? '-')
  return (
    <div className="grid h-full grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(440px,0.92fr)]">
      <div className={cx('min-h-0 border-line-200 lg:block lg:border-r', paper ? 'fixed inset-0 z-30 flex flex-col bg-white lg:static lg:z-auto' : 'hidden')}>
        <div className="min-h-0 flex-1 lg:h-full"><Paper desk={desk} view={v} active={active} blank={blank} shown={paper} onPick={(x) => { setPaper(false); setActive(x) }} onRewrite={(place, text) => dispatch({ type: 'rewrite', place, text })} /></div>
        {paper && <div className="flex justify-end border-t border-line-200 px-4 py-3 lg:hidden"><Button look="primary" onClick={() => setPaper(false)}>목록으로</Button></div>}
      </div>
      <div className="relative flex min-h-0 min-w-0 flex-col">
        <div className="min-h-0 flex-1 lg:overflow-y-auto"><Decide desk={desk} view={v} active={active} setActive={setActive} dispatch={dispatch} onFix={() => go('fix')} asking={asking} askAgain={askAgain} blank={blank} setBlank={(on) => { setBlank(on); setPaper(on) }} /></div>
        <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-line-200 bg-white px-4 py-3 sm:px-6">
          <p className="min-w-0 text-sm text-ink-700" aria-live="polite">
            {v.left.must ? <>꼭 정할 것 <b className="tabular-nums">{v.left.must}</b></> : v.sure.length ? '꼭 정할 것을 다 봤습니다' : '꼭 정할 것이 없습니다'}
            {v.left.more > 0 && <span className="hidden text-ink-500 sm:inline"> · 더 적으면 좋은 것 <span className="tabular-nums">{v.left.more}</span></span>}
          </p>
          <div className="flex gap-2">
            <Button className="lg:hidden" onClick={() => setPaper(true)}>공고 원문</Button>
            <Button look={v.left.must ? 'line' : 'primary'} disabled={!fixes} onClick={() => go('fix')}>맞추러 가기{fixes > 0 && ` (${fixes}곳)`}</Button>
          </div>
        </div>
      </div>
    </div>
  )
}
