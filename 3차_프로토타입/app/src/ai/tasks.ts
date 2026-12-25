import type { BankItem } from '../engine/bank.ts'
import type { Ask } from './client.ts'

export const PROMPT_VERSION = '2026-12-25'

/** 번호를 붙여 AI에게 보이는 줄 */
export interface Row { where: string; text: string }
const numbered = (rows: Row[]) => rows.map((r, i) => `${i + 1}. [${r.where}] ${r.text}`).join('\n')

// ── 이 공고만 읽고 답할 수 있는가 ───────────────────────

const ANSWERS = `너는 대회 공고를 검수한다. 공고의 모든 줄에 번호를 붙였다. 질문마다 "기준"이 말하는 내용이 공고에 적혀 있는지 판정한다.
상식이나 다른 대회의 경험으로 빈 곳을 채우지 않는다.

- "있음": 기준이 말하는 내용이 어떤 줄에 적혀 있다.
- "부족": 비슷한 이야기는 있지만 기준이 말하는 내용은 적혀 있지 않다.
- "없음": 관계있는 줄이 없다. "추후 안내"만 있어도 "없음"이다.

line에는 근거가 되는(또는 가장 가까운) 줄의 번호를 적는다. 없으면 0. 질문 순서대로 하나도 빠뜨리지 않는다.`

/** 공고 전체와 질문을 한 번에 주고, 질문마다 답이 적힌 줄의 번호를 고르게 한다. */
export function askAnswers(rows: Row[], items: BankItem[]): Ask {
  return {
    task: 'answers', system: ANSWERS,
    user: `공고\n${numbered(rows)}\n\n질문\n${items.map((b) => `${b.id} ${b.question} / 기준: ${b.enough}`).join('\n')}`,
    schema: {
      type: 'object', required: ['answers'],
      properties: {
        answers: {
          type: 'array', minItems: items.length, maxItems: items.length, items: {
            type: 'object', required: ['q', 'line', 'verdict'],
            properties: { q: { type: 'string', enum: items.map((b) => b.id) }, line: { type: 'integer', minimum: 0, maximum: rows.length }, verdict: { type: 'string', enum: ['있음', '부족', '없음'] } },
          },
        },
      },
    }, max: 40 * items.length + 60,
    data: { rows, ids: items.map((b) => b.id) },
  }
}
export interface Answers { answers: { q: string; line: number; verdict: '있음' | '부족' | '없음' }[] }

// ── 이 문의는 무엇을 묻는가 ─────────────────────────────

const ROUTE = `너는 대회 운영진을 돕는다. 게시판 글 하나를 읽고, 글쓴이가 가장 알고 싶어 하는 것을 목록에서 하나만 고른다.

고르는 법
- 겉낱말이 아니라 "어떤 답을 받으면 이 사람이 만족하는가"로 고른다.
- "~할 수 있나요", "~해도 되나요"처럼 규칙을 묻는 글은 목록의 질문에서 고른다.
- "취소해 주세요", "바꿔 주세요", "발급해 주세요"처럼 운영진이 그 사람 것을 직접 처리해야 끝나는 글은 "개인"이다.
- 화면이 열리지 않거나 버튼이 눌리지 않거나 파일이 올라가지 않는다는 글은 "오류"다.
- 이 대회에만 있는 데이터, 문제, 모델, 시설, 일정에 대한 질문은 "고유"다.
- 의견, 감사, 홍보, 자료 공유, 팀원 모집처럼 답이 필요 없는 글은 "아님"이다.

ask에는 무엇을 묻는지 30자 안팎의 물음 한 문장으로 다시 쓴다. 사람 이름, 팀 이름, 닉네임은 쓰지 않는다.`

/** conflicts: 아직 정하지 않은 어긋남. 문의가 이것을 묻는 것이면 바로 그 결정에 잇는다. */
export function askRoute(q: { title: string; body: string }, bank: BankItem[], conflicts: { title: string; values: string[] }[] = []): Ask {
  const own = conflicts.map((c, i) => `C${i + 1} ${c.title}: ${c.values.join('인가요, ')}인가요?`)
  const list = [...own, ...bank.map((b) => `${b.id} ${b.short}: ${b.question}`)].join('\n')
  return {
    task: 'route', system: `${ROUTE}\n\n목록\n${list}\n고유 이 대회에만 있는 내용\n오류 화면·접속·업로드 고장\n개인 자기 제출물·계정·증명서를 처리해 달라는 요청\n아님 질문이 아닌 글`,
    user: `제목: ${q.title}\n내용: ${q.body.slice(0, 900)}`,
    schema: {
      type: 'object', required: ['ask', 'pick'],
      properties: { ask: { type: 'string', maxLength: 60 }, pick: { type: 'string', enum: [...conflicts.map((_, i) => `C${i + 1}`), ...bank.map((b) => b.id), '고유', '오류', '개인', '아님'] } },
    }, max: 90,
  }
}
export interface Routed { ask: string; pick: string }

// ── 공고를 통째로 읽고 어긋난 두 줄 고르기 ──────────────

const REVIEW = `너는 대회 공고를 검수한다. 공고의 모든 줄에 번호를 붙였다. 같은 사실을 서로 다르게 적은 두 줄을 모두 찾는다.

어긋난 것: 참가자가 어느 줄을 믿느냐에 따라 할 일이나 알게 되는 내용이 달라진다.
- 날짜나 시각, 기간의 길이, 인원, 뽑는 수, 금액, 비율, 개수가 다르다
- 장소나 내는 곳, 파일 형식, 기관이나 상의 이름이 다르다
- 한 줄은 꼭 내라고 하고 한 줄은 안 내도 된다고 한다. 한 줄은 된다고 하고 한 줄은 안 된다고 한다

어긋난 것이 아니다
- 단계나 대상이 다르다: 예선과 본선, 개인과 단체, 학생부와 일반부
- 하는 일이 다르다: 신청 마감과 제출 마감, 결과 발표와 시상식
- 한 줄이 덜 자세할 뿐이다: "5월 3일"과 "5월 3일 18:00"
- 지난 대회 이야기이거나 정해 둔 예외이다

날짜와 요일이 달력과 맞는지, 배점의 합이 맞는지는 따로 계산하니 보지 않는다.
찾은 것마다 두 줄의 번호 a, b와 무엇이 다른지(what, 15자 안팎)를 적는다. 같은 어긋남은 한 번만 적는다. 없으면 빈 목록을 낸다.`

/** 줄마다 번호를 붙인 공고 전체를 주고, 서로 어긋난 두 줄의 번호를 고르게 한다. */
export function askReview(rows: Row[]): Ask {
  const n = { type: 'integer', minimum: 1, maximum: rows.length }
  return {
    task: 'review', system: REVIEW,
    user: numbered(rows),
    schema: { type: 'object', required: ['pairs'], properties: { pairs: { type: 'array', maxItems: 20, items: { type: 'object', required: ['a', 'b', 'what'], properties: { a: n, b: n, what: { type: 'string', maxLength: 40 } } } } } }, max: 900,
    data: { rows },
  }
}
export interface Reviewed { pairs: { a: number; b: number; what: string }[] }

// ── 말이 부딪힌 두 줄 고쳐 쓰기 ─────────────────────────

const REDRAFT = `너는 대회 공고를 고치는 편집자다. 공고의 모든 줄에 번호를 붙였다. "맞출 것"마다 서로 어긋난 두 줄 a와 b가 있다.
어느 줄이 맞는지는 사람이 정한다. 그래서 a가 맞을 때(keep "a")와 b가 맞을 때(keep "b")를 따로 생각해, 공고가 한 가지로만 읽히도록 고칠 줄과 고친 글을 적는다. 맞출 것마다 두 경우를 모두 낸다.

고치는 법
- 맞는 줄은 고치지 않는다. 맞지 않는 줄은 반드시 고친다.
- 뜻이 달라져야 하는 말만 바꾼다. 그 줄에 함께 적힌 다른 내용과 말투, 기호, " | "로 나뉜 칸의 수는 그대로 둔다.
- 맞는 줄과 고치는 줄에 없는 날짜, 숫자, 조건, 이유를 지어내지 않는다.
- 같은 사실을 틀리게 말하는 줄이 더 있으면 그 줄도 함께 고친다. 관계없는 줄은 건드리지 않는다.
- 고치는 줄마다 번호(n)와 고친 뒤의 줄 전체(text)를 적는다. 줄 앞의 번호와 [자리 이름]은 쓰지 않는다.`

export interface Pair { a: number; b: number; what: string }
/** 값만 바꿔서는 맞출 수 없는 두 줄마다, 어느 쪽이 맞는지에 따라 고친 글을 쓰게 한다. 고르는 것은 사람이다. */
export function askRedraft(rows: Row[], pairs: Pair[]): Ask {
  return {
    task: 'redraft', system: REDRAFT,
    user: `공고\n${numbered(rows)}\n\n맞출 것\n${pairs.map((p, i) => `${i + 1}. ${p.what}\n   a = ${p.a}번 줄: ${rows[p.a - 1].text}\n   b = ${p.b}번 줄: ${rows[p.b - 1].text}`).join('\n')}`,
    schema: {
      type: 'object', required: ['fixes'],
      properties: {
        fixes: {
          type: 'array', maxItems: pairs.length * 2, items: {
            type: 'object', required: ['pair', 'keep', 'lines'],
            properties: {
              pair: { type: 'integer', minimum: 1, maximum: pairs.length }, keep: { type: 'string', enum: ['a', 'b'] },
              lines: { type: 'array', maxItems: 6, items: { type: 'object', required: ['n', 'text'], properties: { n: { type: 'integer', minimum: 1, maximum: rows.length }, text: { type: 'string', maxLength: 600 } } } },
            },
          },
        },
      },
    }, max: 400 * pairs.length + 100,
    data: { rows, pairs },
  }
}
export interface Redrafted { fixes: { pair: number; keep: 'a' | 'b'; lines: { n: number; text: string }[] }[] }
