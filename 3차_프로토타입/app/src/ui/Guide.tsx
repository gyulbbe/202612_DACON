import type { ReactNode } from 'react'
import type { Sample } from '../data/types.ts'
import { hitl } from '../data/hitl.ts'
import { draft, virtual } from '../data/virtual.ts'
import { recorded } from '../ai/recorded.ts'
import { AI_URL } from '../ai/live.ts'
import measured from '../data/eval.json' with { type: 'json' }
import { Button, Wordmark } from './parts.tsx'

/** 심사와 체험을 위한 안내. 무엇이 실제로 움직이고 무엇이 저장된 결과인지 숨기지 않고 적는다. */
export function Guide({ back, open }: { back: () => void; open: (s: Sample, id?: string) => void }) {
  return (
    <div className="min-h-dvh bg-white">
      <header className="mx-auto flex max-w-[860px] items-center justify-between px-5 py-5 sm:px-8"><a href="#/" aria-label="앞뒤 처음으로"><Wordmark /></a><Button onClick={back}>돌아가기</Button></header>
      <main className="mx-auto max-w-[860px] px-5 pb-24 sm:px-8">
        <h1 className="pt-4 text-2xl font-extrabold tracking-[-0.02em]">체험 안내</h1>
        <p className="mt-2 text-ink-700">로그인, 결제, API 키가 필요 없습니다. 하던 일은 이 브라우저 탭에만 남고, 탭을 닫으면 사라집니다. 남겨 두려면 <b>기록</b>에서 작업 파일로 저장하세요.</p>

        <Part title="체험 순서">
          <ol className="divide-y divide-line-100 border-y border-line-200">
            <Step n={1} title="서로 다르게 적힌 마감을 봅니다" act={<Button onClick={() => open(hitl)}>이 대회 공고 열기</Button>}>
              발표자료 마감이 규칙에는 1월 23일, 일정표에는 1월 27일입니다. 두 곳을 나란히 보고 맞는 쪽을 고릅니다.
            </Step>
            <Step n={2} title="한 번 정하고 여러 곳을 고칩니다">
              아래쪽 <b>맞추러 가기</b>를 누르면 고칠 곳과 변경 공지 초안이 함께 나옵니다. <b>공고에 반영하고 다시 확인</b>을 누르면 고친 공고를 처음부터 다시 읽습니다.
            </Step>
            <Step n={3} title="문의가 그 결정으로 이어지는지 봅니다" act={<Button onClick={() => open(virtual)}>가상 대회, 올린 뒤</Button>}>
              <b>문의함</b>에 지어낸 문의 {virtual.posts.length}건이 있습니다. 같은 것을 묻는 문의는 한 묶음이 되고, 먼저 정해야 답할 수 있는 문의는 정할 것으로 이어집니다.
            </Step>
            <Step n={4} title="올리기 전에 점검해 봅니다" act={<Button onClick={() => open(draft)}>가상 대회, 올리기 전</Button>}>
              같은 공고를 아직 올리지 않은 상태로 엽니다. 문의와 변경 공지가 없고, 고친 뒤에는 <b>대회 페이지에 옮기기</b>에서 바뀐 문장만 하나씩 복사합니다.
            </Step>
            <Step n={5} title="다른 글로도 해 봅니다" act={<Button onClick={() => { location.hash = '/' }}>처음 화면으로</Button>}>
              <b>내 공고 붙여넣기</b>에서 <b>지어낸 예시 넣기</b>를 누르거나, 갖고 계신 공고를 붙여 넣으면 바로 읽습니다.
            </Step>
          </ol>
        </Part>

        <Part title="누가 무엇을 하나요">
          <p className="mb-3 text-sm text-ink-700">여기서 "코드"는 정해진 규칙대로 비교하는 프로그램입니다. 화면에는 "자동 비교"라고 적습니다.</p>
          <Table head={['하는 일', '맡는 쪽', '이유']} rows={[
            ['서로 다르게 적힌 두 줄 찾기', '코드와 AI가 따로', '코드는 날짜·숫자·형식을 모두 뽑아 맞대어 봅니다. AI는 공고를 통째로 읽고 어긋난 두 줄의 번호를 고릅니다.'],
            ['요일과 배점 합, 고친 뒤 다시 확인', '코드', '계산으로 끝나는 일이고, 같은 글에는 언제나 같은 답을 내야 합니다.'],
            ['공고에 답이 있는지', '코드와 AI가 따로', 'AI는 답이 적힌 줄의 번호를 고릅니다. 둘이 갈리면 사람이 볼 수 있게 양쪽 근거를 보여 줍니다.'],
            ['문의가 무엇을 묻는지', 'AI, 막히면 코드', '정해 둔 목록에서만 고릅니다.'],
            ['무엇이 맞는지', '사람', '값을 고르고 문장을 확인하는 일은 자동으로 하지 않습니다.'],
            ['적힌 곳을 모두 고치기', '코드', '정한 값을 같은 사실이 적힌 곳에 한꺼번에 넣습니다. 값이 같아도 다른 사실이면 그대로 두고 알려 줍니다.'],
            ['값만 바꿔서는 맞지 않는 문장', 'AI가 초안, 사람이 확인', '장소나 참석 인원처럼 말이 부딪힌 줄은 AI가 고친 문장을 제안합니다. 읽고 눌러야 들어갑니다.'],
            ['공지와 답변에 들어갈 말', '코드', '사람이 정한 값과 공고에 적힌 문장을 그대로 넣습니다.'],
          ]} />
        </Part>

        <Part title="무엇이 실제로 움직이나요">
          <Table head={['기능', '상태', '설명']} rows={[
            ['찾기, 정하기, 맞추기, 다시 읽기, 공지·답변 초안', '지금 계산', '붙여 넣은 글도 이 브라우저 안에서 바로 읽습니다.'],
            ['예시 공고의 AI 판정', '저장된 결과', `${recorded.model}에게 미리 물어 저장했습니다(${recorded.at}, 지시문 ${recorded.prompt}). 화면에서 고르거나 고친 내용에 따라 그때그때 다시 묻지는 않습니다.`],
            ['붙여 넣은 공고와 새 문의의 AI 판정', AI_URL ? '지금 AI에게 물음' : '꺼져 있음', AI_URL ? 'AI가 답하지 않으면 자동 비교로 처리하고 화면에 알립니다.' : '지금은 자동 비교로만 처리합니다. 결과에 "자동 분류"라고 적힙니다.'],
            ['공고·공지·답변 올리기', '하지 않음', '복사해서 직접 올립니다. 대회 시스템과 이어져 있지 않습니다. 옮긴 뒤 올린 공고를 다시 붙여 넣으면 빠뜨린 곳을 알려 줍니다.'],
          ]} />
        </Part>

        <Part title="얼마나 맞나요" note={`${measured.at} 측정`}>
          <p className="mb-3 text-sm text-ink-700">{measured.note}</p>
          <Table head={measured.head} rows={measured.rows} num />
          <p className="mt-3 text-sm text-ink-700">{measured.real}</p>
          <p className="mt-2 text-sm text-ink-700">{measured.draft}</p>
          <p className="mt-2 text-sm text-ink-700">{measured.limit}</p>
        </Part>

        <Part title="자료 출처">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-700">
            <li>이 대회 공고: 데이커 "월간 해커톤: HUMAN IN THE LOOP" 대회 페이지에서 사실이 적힌 줄만 옮겼습니다(2026-12-24 조회). 문의는 원문 대신 요약해 게시일과 함께 적었고, 운영진 답변은 일부를 그대로 옮겼습니다.</li>
            <li>자주 나온 질문 26개: 데이커에 공개된 대회 25개의 공고와 게시판을 AI로 분류해 만든 집계입니다. 글쓴이와 글은 싣지 않았습니다.</li>
            <li>가상 대회와 붙여넣기 예시: 모두 지어냈습니다. 실제 기관이나 대회와 관계없습니다.</li>
          </ul>
        </Part>
      </main>
    </div>
  )
}

function Part({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <div className="mb-3 flex items-baseline gap-2"><h2 className="text-lg font-bold">{title}</h2>{note && <span className="text-sm text-ink-500">{note}</span>}</div>
      {children}
    </section>
  )
}

function Step({ n, title, act, children }: { n: number; title: string; act?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-3 py-4 sm:flex-nowrap">
      <span className="w-5 shrink-0 text-base font-bold text-ink-400 tabular-nums" aria-hidden>{n}</span>
      <div className="min-w-0 flex-1 basis-[70%] sm:basis-0"><p className="font-semibold">{title}</p><p className="mt-0.5 text-sm text-ink-700">{children}</p></div>
      {act && <div className="pl-9 sm:pl-0">{act}</div>}
    </li>
  )
}

function Table({ head, rows, num }: { head: string[]; rows: string[][]; num?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line-200">
      <table className="w-full min-w-[600px] border-collapse text-sm">
        <thead><tr className="bg-paper-50 text-left">{head.map((h) => <th key={h} scope="col" className="px-4 py-2.5 font-semibold text-ink-700">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]} className="border-t border-line-100 align-top">
              {r.map((c, i) => i === 0 ? <th key={i} scope="row" className="w-[36%] px-4 py-3 text-left font-semibold">{c}</th> : <td key={i} className={num ? 'px-4 py-3 tabular-nums' : i === 1 ? 'px-4 py-3 whitespace-nowrap' : 'px-4 py-3 text-ink-700'}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
