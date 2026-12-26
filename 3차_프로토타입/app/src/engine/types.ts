/** 공고에서 사실이 적히는 자리. 데이커 공고 탭과 제출 폼, 게시판 답변을 모두 같은 모양으로 다룬다. */
export type PlaceKind =
  | 'top' | 'overview' | 'evaluation' | 'ratio' | 'rules' | 'schedule'
  | 'prize' | 'data' | 'form' | 'notice' | 'answer' | 'etc'

export interface Place {
  id: string
  kind: PlaceKind
  name: string
  text: string
  /** 자유 형식 글에서 이 자리의 제목으로 쓰인 줄 그대로. 고친 글을 내보낼 때 다시 쓴다. */
  head?: string
  /** 원래 글에서 이 자리 위에 있던 줄(제목, 대회 이름과 문의처 같은 앞글). 비교에는 쓰지 않고, 고친 글을 내보낼 때만 되살린다. */
  above?: string
}

export interface Span {
  place: string
  start: number
  end: number
}

export interface Cell {
  start: number
  end: number
  text: string
  /** 표의 열 제목 */
  col?: string
}

export interface Line extends Span {
  /** 자리 안에서의 줄 번호(0부터) */
  n: number
  text: string
  /** 이 줄을 감싸는 제목들. 가까운 제목이 뒤에 온다. */
  path: string[]
  /** 상세 일정의 항목 이름처럼, 이 줄이 무엇에 대한 줄인지 직접 알려 주는 이름 */
  item?: string
  cells?: Cell[]
  heading?: boolean
}

export type Unit = '쪽' | 'MB' | '명' | '팀' | '%' | '분' | '회' | '점' | '년' | '세' | '일'

export interface When {
  t: 'when'
  y?: number
  m: number
  d: number
  hh?: number
  mm?: number
  /** 원문에 적힌 요일 */
  wd?: string
}
export interface Num {
  t: 'num'
  n: number
  /** 8~12팀처럼 범위로 적힌 경우의 위쪽 값 */
  hi?: number
  unit: Unit
  bound?: 'max' | 'min' | 'about'
}
export interface Money {
  t: 'money'
  won: number
}
export interface Format {
  t: 'format'
  name: string
}
/** 누가 몇 %로 평가하는가. "LLM AI 50% + 심사위원 50%" */
export interface Mix {
  t: 'mix'
  parts: { who: string; pct?: number }[]
}
/** 무엇을 내는가. 여러 제출물의 묶음 */
export interface Items {
  t: 'items'
  names: string[]
}
/** 시작과 끝을 함께 정해야 하는 기간 */
export interface Range {
  t: 'range'
  from: When
  to: When
}
/** 장소, 주최처럼 글자로 적힌 값 */
export interface Text {
  t: 'text'
  text: string
}
/** 규칙이 된다고 하는지 안 된다고 하는지 */
export interface Stance {
  t: 'stance'
  topic: string
  yes: boolean
  label: string
}
export type Value = When | Num | Money | Format | Mix | Items | Range | Text | Stance

export type Role = 'start' | 'end' | 'at'

/** 값이 원문에 적힌 자리 하나 */
export interface Mention {
  id: string
  span: Span
  raw: string
  value: Value
  role?: Role
  line: Line
  /** 표 안의 값이면 그 칸 */
  cell?: Cell
}

/** 무엇에 대한 값인지. 규칙 또는 AI가 붙인다. */
export interface Subject {
  /** 1차, 예선, 참가 신청 … */
  stage?: string
  /** 기획서, 발표자료 … */
  thing?: string
  /** 제출 마감, 평가 비율, 분량 … */
  attr: string
  /** 원문에서 이 값을 부르는 이름. 비슷한 자리끼리 맞대어 볼 때 쓴다. */
  name?: string
  /** 단계를 적지 않아 짐작한 것. 공고에 다른 단계의 이름이 하나뿐이면 그 단계로 맞춘다. */
  loose?: boolean
  /** 일부 참가자에게만 해당하는 값이면 그 갈래: 개인/단체, 학생부/일반부, 1차/2차 모집 … */
  who?: string[]
}

export interface Fact extends Mention {
  subject: Subject
  /** 라벨을 누가 붙였는지 */
  by: 'rule' | 'ai'
}

export type FindingKind = 'conflict' | 'gap' | 'vague'

/** 줄 하나를 통째로 바꿔 쓴 글 */
export interface Rewrite {
  span: Span
  text: string
}

export interface Option {
  /** 화면에 보이는 값 */
  label: string
  value?: Value
  facts: Fact[]
  /** 이 줄이 맞을 때 고칠 줄과, AI가 고쳐 쓴 초안. 맞지 않는 줄이 맨 앞이다. 사람이 눌러야 공고에 들어간다. */
  draft?: Rewrite[]
}

/** 빈틈을 메우는 문장 후보 */
export interface Choice {
  label: string
  sentence: string
}

export interface Finding {
  id: string
  kind: FindingKind
  /** 어떤 검사가 찾았는가 */
  check: '값' | '요일' | '순서' | '평가 방식' | '파일 형식' | '제출물' | '배점' | '금액' | '규칙' | '질문은행'
  /** 무엇에 대한 이야기인지: "발표자료 제출 마감" */
  title: string
  /** 참가자의 행동이 달라지는가 */
  weight: 'high' | 'low'
  why: string
  options: Option[]
  /** 근거가 되는 원문 위치 */
  spans: Span[]
  /** 빈틈이라면 어떤 질문에서 왔는지 */
  question?: string
  bankId?: string
  /** 지난 대회에서 이 질문이 몇 번 나왔는지 */
  asked?: { inquiries: number; contests: number }
  choices?: Choice[]
  source: 'rule' | 'ai' | 'both'
  /** AI가 고른 두 줄 가운데 몇 번째 것이 이 어긋남을 가리키는지 */
  spots?: number[]
}
