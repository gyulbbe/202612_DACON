import type { Desk, View } from '../state/desk.ts'
import { markFiled, pack } from '../state/keep.ts'
import { Copy } from './Copy.tsx'
import { Diff } from './Diff.tsx'
import { Button, Glyph } from './parts.tsx'

function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function Log({ desk, view, go }: { desk: Desk; view: View; go: (to: string, id?: string) => void }) {
  const busy = desk.log.length > 0 || Object.keys(desk.made).length > 0
  const text = desk.log.map((e) => `- ${e.at} ${e.title}: ${e.value ?? e.sentence}\n${e.edits.map((x) => `  - ${x.where}: ${x.before.trim() || '(없음)'} → ${x.after.trim()}`.replace(/\n/g, ' ')).join('\n')}`).join('\n')
  return (
    <div className="mx-auto max-w-[860px] px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">바뀐 기록 {desk.log.length}</h1>
        {desk.log.length > 0 && <Copy text={`# ${desk.sample.title} 공고 변경 기록\n\n${text}`} label="기록 복사" />}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-200 bg-white px-5 py-4">
        <p className="min-w-0 flex-1 basis-64 text-sm text-ink-700">며칠에 걸쳐 하거나 다른 사람에게 넘길 때는 작업 파일로 저장하세요. 처음 화면의 <b>저장한 작업 열기</b>에서 이어서 할 수 있습니다.</p>
        <Button disabled={!busy} onClick={() => { download(`앞뒤_작업_${desk.sample.title.replace(/[^가-힣A-Za-z0-9]+/g, '_').slice(0, 30)}.json`, pack(desk)); markFiled(desk) }}>작업 파일 저장</Button>
      </div>
      {!desk.log.length && (
        <div className="px-6 py-16 text-center">
          <p className="text-sm text-ink-500">공고에 반영하면 언제 무엇을 어떻게 바꿨는지 여기에 남습니다.</p>
          <Button look="primary" className="mt-5" onClick={() => go('decide')}>정하러 가기</Button>
        </div>
      )}
      <ol className="mt-4 space-y-3">
        {[...desk.log].reverse().map((e, i) => {
          const asked = view.seen.filter((s) => s.entry === e)
          return (
            <li key={`${i}:${e.findingId}`} className="rounded-lg border border-line-200 bg-white px-5 py-4">
              <div className="flex items-start gap-3">
                <Glyph kind="done" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{e.title}</p>
                  <p className="text-sm font-semibold text-pick-700">{e.value ?? e.sentence}</p>
                  <ul className="mt-2 space-y-1.5 text-sm">{e.edits.map((x, k) => <li key={`${k}:${x.id}`}><span className="text-xs text-ink-500">{x.where}{x.by === 'ai' && ' · AI가 쓴 초안을 확인해 넣음'}</span><Diff e={x} /></li>)}</ul>
                  <p className="mt-2 text-xs text-ink-500">{e.at} · {e.posted ? '올린 뒤 고침' : '올리기 전에 고침'}{asked.length > 0 && ` · 관련 문의 ${asked.length}건 중 ${asked.filter((s) => desk.replied[s.post.id]).length}건 답변`}</p>
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
