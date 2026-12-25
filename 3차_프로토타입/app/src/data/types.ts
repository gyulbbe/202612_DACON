import type { Inquiry } from '../engine/inbox.ts'

/** 게시판 글 하나. 실제 글은 원문 대신 요약해 싣는다. */
export interface Post extends Inquiry {
  views?: number
  /** 이미 게시판에 나간 운영진 답변. 답한 날은 "N일 전"으로만 보여 적지 않는다. */
  answer?: { text: string }
}
export interface Sample {
  id: 'hitl' | 'virtual' | 'draft' | 'mine'
  /** 저장된 AI 판정을 함께 쓰는 다른 체험 공고 */
  from?: string
  title: string
  host: string
  /** 화면 위에 늘 보이는 출처 표시 */
  badge: string
  link?: string
  /** 공고 글 전체. 데이커 공고 화면을 복사한 모양 그대로다. */
  text: string
  posts: Post[]
  /** 이미 참가자에게 보인 공고인지. 아직이면 문의함과 변경 공지를 보이지 않는다. */
  posted: boolean
  /** AI 서버로 보내지 않기로 한 글. 이 브라우저 안에서 코드로만 읽는다. */
  local?: boolean
  /** 지어낸 대회의 오늘(2027-03-10). 공지와 기록에 적는 날짜가 그 대회의 일정과 어긋나지 않게 한다. */
  today?: string
}
