import type { BankItem, Verdict } from './bank.ts'
import type { Finding, Line, Option, Place } from './types.ts'
import { BANK, linesToAsk } from './bank.ts'
import { likeness } from './compare.ts'
import { stageIn, thingsIn } from './label.ts'

export interface Inquiry {
  id: string
  title: string
  body: string
  at?: string
}
/** 공고에 답이 있다 / 먼저 정해야 한다 / 사람이 답해야 한다 / 질문이 아니다 */
export type Route = 'answered' | 'decide' | 'person' | 'none'
export type Topic = BankItem['id'] | '오류' | '개인' | '고유' | '아님' | '어긋남'
export interface Sorted {
  id: string
  /** 무엇을 묻는지 한 줄로. 다른 사람에게 보일 때는 원문 대신 이것을 쓴다. */
  ask: string
  topic: Topic
  route: Route
  /** 이미 공고에 있는 답 */
  line?: Line
  /** 이어진 정할 것 */
  findingId?: string
  by: 'rule' | 'ai'
}

/** 참가자가 쓰는 말. 공고의 말과 다르다. */
const ASKS: [string, RegExp][] = [
  ['Q01', /(?:표지|부록|목차|차례|참고\s*문헌|요약).{0,30}(?:포함|제외|쪽|페이지|분량|세나|셉니|세는|빼)|(?:분량|페이지|쪽수?|\d\s*장\s*(?:안|이내|이하|중)).{0,30}(?:표지|부록|목차|차례|포함|제한|몇)/],
  ['Q04', /(?:제출|접수)하고\s*나서|(?:낸|보낸)\s*(?:뒤|다음|후)에?[^.?\n]{0,20}(?:오타|고치|수정|바꾸)|(?:제출).{0,24}(?:후|뒤|이후|다음|완료).{0,24}(?:수정|교체|변경|바꿀|바꾸|재제출|다시)|재제출|재업로드|덮어\s*(?:쓰|써)|(?:파일|기획서|보고서|제안서|자료).{0,12}(?:교체|바꿔|바꿀|다시\s*(?:보내|내|올|제출))|다시\s*(?:제출|올려|올릴|낼|내도|보내도)/],
  ['Q07', /(?:투표|평가).{0,16}(?:몇\s*(?:번|회|표|개)|최소|횟수)|최소\s*투표/],
  ['Q08', /(?:상호\s*평가|투표|ELO|엘로).{0,40}(?:팀명|이름|순위|공개|노출|보이|보여|블라인드|익명)|(?:다른\s*(?:팀|참가자|사람)).{0,24}(?:이름|팀명|누군지).{0,10}(?:나오|보이|보여|알)/i],
  ['Q09', /(?:점수|순위|피드백|심사평|심사\s*의견|평가\s*(?:결과|내용)).{0,24}(?:공개|알\s*수|받을|확인|제공|볼\s*수)/],
  ['Q15', /(?:토큰|크레딧|API)\s*(?:사용\s*)?(?:비용|요금|값)|(?:API\s*)?(?:키|Key|크레딧|인증키).{0,30}(?:제출|전달|넣|포함|준비|비용|누가|발급|지원)|(?:비용|요금|결제|사용료|이용료).{0,20}(?:누가|지원|부담)|(?:쓰면|쓸\s*때|사용).{0,10}(?:비용|요금|사용료|이용료)/i],
  ['Q16', /(?:작년|지난\s*해|재작년|지난\s*(?:대회|학기))[^.?\n]{0,14}(?:만든|썼던|냈던|쓰던|개발|제출|논문|과제|작품)|(?:기존|이전|예전|다른\s*(?:대회|공모전)|과거|이미).{0,30}(?:작품|프로젝트|서비스|코드|만든|제출했|냈던|개발|사이트|과제).{0,30}(?:제출|내도|활용|가능|써도|개선|사용|참가|되나|될까)|(?:만들던|만들어\s*(?:둔|놓은|온)|하던).{0,24}(?:거|것|앱|서비스|프로젝트|작품|코드)|(?:과제|작품|프로젝트).{0,10}재활용/],
  ['Q17', /저작권|소유권|지식\s*재산|누구\s*(?:것|거|건|소유)|(?:아이디어|결과물|작품|제안)[^.?\n]{0,8}권리|(?:결과물|제출물|작품|만든\s*(?:거|것)).{0,14}(?:소속|귀속|권리)|권리.{0,8}누구/],
  ['Q18', /(?:유튜브|SNS|블로그|인스타\S*|학회|커뮤니티)에?[^.?\n]{0,12}(?:올려|올리|공개|게시|발표)|외부(?:에|에서)?\s*(?:발표|공개|공유)|(?:깃\s*허브|github|저장소|코드|결과물|포트폴리오|블로그).{0,24}(?:공개|올려도|게시|업로드해도)/i],
  ['Q14', /(?:생성형\s*AI|챗\s*GPT|ChatGPT|클로드|Claude|커서|Cursor|코딩\s*(?:도구|에이전트)|바이브\s*코딩|AI\s*(?:코딩\s*)?(?:도구|툴|비서|어시스턴트)|챗봇|코딩\s*비서|자동\s*완성).{0,40}(?:사용|써도|쓰|활용|가능|허용|개발|되나|돼|될까|도움|위반|짜도|짜면|시켜|시킬)|코드\s*(?:짤|쓸|작성할)\s*때\s*AI|AI로\s*(?:만든|그린|짠|쓴|생성)/i],
  ['Q12', /(?:가상|더미|예시|샘플|합성|목업|mock|임의|가짜)\s*(?:데이터|수치|자료|값|표본)|더미로|(?:임의로|가상으로|직접)\s*(?:만든|만들어|지어)[^.?\n]{0,10}(?:데이터|자료|내역|수치|값|표본|도\s*되)|지어\s*(?:낸|내)/i],
  ['Q26', /(?:제공|받은|대회|원본|반출|센터).{0,12}데이터.{0,40}(?:외부|넣어|포함|전송|보내|업로드|공유|반출)|(?:데이터|파일).{0,20}(?:zip|압축).{0,16}(?:포함|넣)/i],
  ['Q13', /(?:외부|공공|공개)\s*(?:[가-힣]{1,6}\s*)?(?:데이터|API|자료)|유료\s*(?:[가-힣]{1,6}\s*)?(?:API|모델|서비스)|(?:자료|조례|문서|기사|논문|데이터)[^.?\n]{0,14}(?:넣어도|써도|활용해도)|(?:OpenAI|GPT|Gemini).{0,12}API|크롤링|라이선스/i],
  ['Q10', /(?:심사|평가).{0,30}(?:환경|브라우저|실행|PC|어떻게\s*(?:확인|실행)|직접\s*(?:실행|체험|써))|(?:브라우저|운영\s*체제|OS).{0,20}(?:어떤|무엇|환경)/i],
  ['Q11', /(?:실제로?|꼭|반드시)[^.?\n]{0,14}(?:돌아가|작동|동작|결제|연동|구현|프로그램)|(?:프로토타입|시제품|MVP|데모|결과물|웹\s*서비스).{0,40}(?:어느\s*정도|수준|범위|까지|시뮬레이션|저장된|목업|앱|설치)|(?:완성|구현).{0,10}(?:못|안\s*(?:되|돼|하)|덜)|미완성|(?:어디까지|얼마나)\s*(?:만들|구현)/i],
  ['Q19', /회사\s*(?:에\s*)?다니|(?:휴학|졸업|수료|유예|직장인|재직|외국인|유학생|미성년|고등학생|군인|대학원생|전공).{0,40}(?:참가|참여|가능|되나|자격|지원|수상|받을|되는|될까)|참가\s*(?:자격|대상)/],
  ['Q20', /팀원.{0,24}(?:더\s*(?:넣|받|데려)|못\s*(?:오|온|하)|추가|변경|교체|바꾸|바꿀|초대|빼|빠지|나가|합류)|(?:멤버|팀원|인원)\s*(?:추가|교체|변경)|(?:한|두|\d)\s*명\s*더\s*(?:들어|넣|받|추가)|팀\s*(?:합치|병합)|팀\s*(?:구성|변경|인원).{0,20}(?:언제|기한|마감|까지|변경)/],
  ['Q21', /(?:개인|1인|혼자).{0,24}(?:팀명|팀\s*이름)|(?:팀명|이름|실명|소속).{0,24}(?:적|기재|작성|표기|써야|넣어|칸)|팀명\s*(?:칸|란)/],
  ['Q24', /(?:비교과|학점|장학|이력서)[^.?\n]{0,24}(?:서류|증명|확인|종이)|수료증|이수증|확인서|증빙.{0,12}(?:나오|받|발급)|참가\s*(?:증명|확인)서?|인증서|증명서|상장/],
  ['Q23', /(?:결과|합격|진출자?|명단|선정).{0,24}(?:언제|어디서|발표|확인|안내|공지)/],
  ['Q22', /(?:발표|시상식|본선|오프라인).{0,30}(?:장소|온라인|비대면|방식|몇\s*시|시간|참석|교통|어디(?:서|로|에))/],
  ['Q05', /(?:예선|1차|기획서|제출).{0,30}(?:본선|2차|다음\s*단계|통과|이후).{0,30}(?:수정|변경|바꿔|바꿀|고쳐|개선|추가)|기획(?:안|서|\s*내용)?.{0,8}(?:바꿔|바꿀|바꾸|고쳐|고칠|수정해)/],
  ['Q06', /(?:제출\s*(?:화면|창|폼|칸|란|탭|링크|방법)|링크\s*(?:항목|칸)|어디에?\s*(?:제출|내|올려)|칸이?\s*없)/],
  ['Q03', /(?:PDF|PPT|HWP|한글|워드|파일\s*형식|확장자|zip).{0,30}(?:제출|내야|가능|형식|변환)/i],
  ['Q02', /양식|서식|템플릿|글꼴|폰트|글자\s*크기|줄\s*간격/],
  ['Q25', /주제.{0,30}(?:포함|가능|되나|해당|범위|괜찮|맞)|(?:이런|다음).{0,14}주제/],
]
const BROKEN = /오류|에러|버그|(?:안|않)\s*(?:돼|되|됩|눌|열|떠|뜨|올라|보여|보이|들어가)|멈[춰추춥]|되지\s*않|실패|먹통|접속\s*(?:불|이\s*안)|50[0-9]\b|40[34]\b|로딩|멈춰|업로드가?\s*(?:안|되지)|안\s*(?:나와|나옵|나오|옵|와요)|채점\s*중(?:으로|이|에서|$)|인증\s*번호|비밀\s*번호/
const MINE = /(?:잘못|실수로)[^.?\n]{0,16}(?:적었|적어|입력|골랐|골라|선택|올렸|올려|제출했|냈)|환불[^.?\n]{0,12}(?:부탁|해\s*주|받고)|(?:제|저희|우리)\s*(?:팀|제출|계정|점수|작품|기획서|서비스)[^.?\n]{0,40}(?:확인|취소|해제|삭제|처리|복구|되돌|바꿔\s*주)|(?:최종\s*)?제출\s*(?:을|를)?\s*(?:취소|해제)|구제|예외|메일을?\s*(?:못|안)\s*받|(?:잘|제대로|정상)\S*\s*(?:들어갔|접수\s*(?:됐|되었|된)|제출\s*(?:됐|되었|된)|들어왔)|(?:변경|취소|삭제|수정)\s*(?:처리)?\s*(?:해|부탁)\s*(?:주세요|드|주시)/
/** 제목만으로 질문이 아님을 알 수 있는 글 */
const STORY = /인터뷰|소감|후기|회고|중계|르포|로그북|공유\s*(?:합니다|드립니다|$|\()/
const THANKS = /감사합니다|후기|홍보|팀원\s*(?:모집|구합니다|구해요)|공유(?:합니다|드립니다)|응원/

/** 질문은행의 질문이 묻는 것과 같은 일에 대한 어긋남. 공고가 두 가지로 말하고 있으면 "공고에 답이 있다"고 하지 않는다. */
const RELATED: Record<string, RegExp> = {
  Q01: /^r-분량포함/, Q02: /^r-양식/, Q03: /파일_형식|파일 형식/, Q04: /^r-다시내기/, Q06: /^f-|제출물/, Q07: /^r-투표의무|투표 수/, Q09: /^r-점수공개/, Q13: /^r-외부데이터/, Q14: /^r-AI도구/, Q16: /^r-기존작품/, Q17: /^r-저작권/,
  Q19: /^r-(?:신분|나이|지역|개인참가|겹쳐참가)/, Q22: /장소$|^r-진행방식/, Q23: /(?:결과|진출자) 발표/, Q26: /^r-데이터반출/,
}
/** 질문은행에 없는 규칙을 물을 때 쓰는 말 */
const ASK_RULE: [string, RegExp][] = [
  ['지역', /(?:사는데|살고|거주|주소지|타\s*지역|(?:옆|다른)\s*(?:도시|동네|지역|시)|지방)/], ['나이', /미성년|나이|연령|(?:중|고등)학생|\d{2}\s*(?:살|세)/], ['신분', /휴학|졸업|대학원|직장인?|재직|외국인|유학생|고등학생/],
  ['우편접수', /우편|택배|등기|방문\s*(?:접수|제출)/], ['참가비', /참가\s*비|입금|회비/], ['투표의무', /투표.{0,14}(?:안\s*하|못\s*하|꼭|필수|의무|빠지|해야)/], ['진행방식', /온라인|오프라인|현장|화상|어디(?:서|로)/],
  ['점수이월', /(?:최종|총|본선)\s*점수|점수.{0,8}(?:계산|합산|반영|이월)/], ['투표반영', /(?:최종|총)\s*점수|투표.{0,12}(?:반영|순위|점수)|순위.{0,10}(?:어떻게|계산)/], ['코드제출', /코드.{0,14}(?:내|제출|올려)/],
  ['겹쳐참가', /(?:두|여러|2)\s*(?:개|팀|군데)|중복|동시에/], ['개인참가', /혼자|1인|개인으로/], ['기존작품', /만들던|만들어\s*(?:둔|놓은)|예전에|기존|재활용/], ['다시내기', /다시\s*(?:보내|내|올|제출)|바꿔|고쳐|수정/],
]

const text = (q: Inquiry) => `${q.title}\n${q.body}`
export const isQuestion = (t: string) => /[?？]|나요|까요|습니까|ㄴ가요|은가요|인가요|문의|궁금|여쭤|알려\s*주|확인\s*(?:부탁|요청|바랍)|관련\s*(?:$|\n)|주십시오|싶습니다|싶어요|어디(?:죠|예요|에요|인지)|[죠지]요?\s*(?:[?？.]|$|\n)/.test(t)

const HAN = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열']
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** 어긋난 값들을 서로 가르는 말: "10/6"과 "10/8", "60%"와 "70%", "창의관"과 "산학협력관" */
function marks(f: Finding): (RegExp | null)[] {
  const day = (o: Option) => (o.value?.t === 'when' ? `${o.value.m}/${o.value.d}` : '')
  const words = (o: Option) => o.label.split(/[\s·,()+/~]+/).filter((w) => w.length > 1)
  return f.options.map((o) => {
    const v = o.value, rest = f.options.filter((x) => x !== o)
    if (!v || !rest.length) return null
    if (v.t === 'when') {
      if (rest.some((x) => day(x) !== day(o))) return new RegExp(`(?<!\\d)${v.m}\\s*(?:/|\\.|월)\\s*${v.d}(?!\\d)|(?<![\\d월/]\\s?)${v.d}일(?!\\s*(?:동안|간|이내|안))`)
      if (v.hh === undefined) return null
      const h = v.hh > 12 ? `(?:${v.hh}|${v.hh - 12})` : `${v.hh}`
      return new RegExp(`(?<!\\d)${h}(?:\\s*시${v.mm ? `\\s*(?:${v.mm}\\s*분|${v.mm === 30 ? '반' : ''})` : '(?!\\s*(?:\\d|반))'}|:${String(v.mm ?? 0).padStart(2, '0')})${v.hh === 12 ? '|정오|열두\\s*시' : v.hh >= 23 ? '|자정|밤\\s*12시' : ''}`)
    }
    if (v.t === 'num') return new RegExp(`(?<!\\d)${v.n}\\s*(?:${esc(v.unit)}|${v.unit === '년' ? '년차' : esc(v.unit)})${v.n <= 10 && Number.isInteger(v.n) ? `|(?<![가-힣])${HAN[v.n]}\\s*${esc(v.unit)}` : ''}`)
    if (v.t === 'format') return new RegExp(esc(v.name) + (/HWP/.test(v.name) ? '|한글\\s*파일' : /DOC/.test(v.name) ? '|워드' : ''), 'i')
    if (v.t === 'mix') { const ps = v.parts.map((p) => p.pct).filter((p) => p && !rest.some((x) => x.value?.t === 'mix' && x.value.parts.some((q) => q.pct === p))); return ps.length ? new RegExp(ps.map((p) => `(?<!\\d)${p}(?!\\d)`).join('|')) : null }
    const own = words(o).filter((w) => !rest.some((x) => x.label.includes(w)))
    return own.length ? new RegExp(own.filter((w) => !/^(?:또는|이내|이상|이하|추후|없음|있음|가능|불가)$/.test(w)).map(esc).join('|') || '(?!)', 'i') : null
  })
}
/** 글이 이 어긋남의 물음(마감, 인원, 형식 …)을 담고 있는 정도 */
function aspect(t: string, f: Finding): number {
  let s = 0
  const rule = f.id.startsWith('r-') ? f.id.slice(2).split('|')[0] : ''
  if (/마감|일정|기간|종료/.test(f.title) && /언제|마감|기한|날짜|일정|며칠|몇\s*일/.test(t)) s += 1
  if (/평가/.test(f.title) && /평가|비율|심사/.test(t)) s += 1.5
  if (/평가 (?:방식|비율)|평가하는/.test(f.title) && /점수.{0,10}(?:계산|합산|반영|섞)|몇\s*(?:%|퍼센트|대\s*몇)|비율/.test(t)) s += 1.5
  if (/인원/.test(f.title) && /(?:몇|\d|다섯|네|세)\s*(?:명|인)(?!증|정)|인원|팀원\s*수/.test(t)) s += 2.5
  if (rule && ASK_RULE.some(([k, re]) => k === rule && re.test(t))) s += 3
  if (/내는 곳$/.test(f.title) && /어디(?:로|에|서)|메일|우편|누리집|홈페이지|포털|방문|택배|접수처|보내(?:면|도|야)/.test(t)) s += 3
  if (/참가 신청 마감/.test(f.title) && /(?:신청|접수|지원|등록|마감)[^.?\n]{0,14}(?:언제|까지|마감|닫|며칠|몇\s*시|확인)/.test(t)) s += 2
  if (/(?:결과|진출자) 발표/.test(f.title) && /(?:합격|결과|수상자?|명단|진출)[^.?\n]{0,20}(?:언제|며칠|날짜|문자|연락|나오|나와|발표)/.test(t)) s += 2.5
  if (/영상 길이/.test(f.title) && /영상[^.?\n]{0,14}(?:길이|분|초)|\d+\s*분(?:\s*\d+\s*초)?\s*(?:짜리|이|인데|정도)/.test(t)) s += 3
  if (/선발 규모|수상 팀 수/.test(f.title) && /몇\s*(?:팀|명|등)/.test(t)) s += 2.5
  if (/발표 평가 날짜|시상식 날짜|행사|시작$/.test(f.title) && /(?:발표|시상식|설명회|본선|행사)[^.?\n]{0,14}(?:언제|날짜|일정|며칠|몇\s*시)/.test(t)) s += 2
  if (/제출 마감/.test(f.title) && /(?:올릴|낼|제출)[^.?\n]{0,16}(?:몇\s*시|언제)|(?:몇\s*시|언제)\s*까지/.test(t)) s += 2
  if (/장소$/.test(f.title) && /장소|어디(?:서|로|에)|오시는|찾아가|몇\s*층/.test(t)) s += 2.5
  if (/제출물 목록/.test(f.title) && /내야|내나|내면|제출|필수|포함|들어가/.test(t)) s += 1.5
  if (/참가비|상금/.test(f.title) && /얼마|금액|입금|상금/.test(t)) s += 2.5
  if (/형식|파일/.test(f.title) && /PDF|PPT|형식|파일/i.test(t)) s += 1.5
  if (f.options.some((o) => t.includes(o.label.replace(/\(.\)/, '')))) s += 2
  // 어긋난 두 값을 모두 말하는 글은 거의 틀림없이 그 어긋남을 묻는 글이다
  const said = marks(f).filter((re) => re?.test(t)).length
  return s + (said > 1 ? 4 : said && s ? 1 : 0)
}
/** AI가 고른 어긋남이 글과 실제로 이어지는가 */
export const touches = (t: string, f: Finding) => aspect(t, f) >= 1

/** 분량이나 크기를 묻는 말. "발표자료 PDF는 몇 쪽까지인가요?"의 PDF는 형식을 물은 것이 아니다. */
const SIZE = /몇\s*(?:쪽|페이지|장(?!소)|슬라이드|MB|메가)|분량|쪽\s*수|장\s*수|페이지\s*수|용량|크기|글자\s*수/i
/** 서류 이름에 바로 이어 마감을 묻는 말: "기획서 접수 마감이 언제예요?" */
const DUE_OF = /(?:기획|제안|계획|보고|설계|명세)(?:서|안)(?:(?!신청)[^.?\n]){0,12}(?:언제|며칠|마감|기한)/
/** 어긋남에 대한 문의인지: 같은 제출물·단계와 마감 같은 낱말이 함께 나오는가 */
export function matchConflict(t: string, findings: Finding[]): Finding | undefined {
  const things = thingsIn(t), st = stageIn(t)
  let best: { f: Finding; s: number } | undefined
  for (const f of findings) {
    if (f.kind !== 'conflict' || (/형식/.test(f.title) && SIZE.test(t) && !/형식|확장자/.test(t))) continue
    const fs = stageIn(f.title)
    // 다른 단계의 일이나, 참가 신청을 물었는데 제출 마감이면 잇지 않는다
    if (fs && st && /^\d차$/.test(fs) && /^\d차$/.test(st) && fs !== st && !t.includes(fs)) continue
    const head = t.split('\n')[0], own = DUE_OF.test(head) && thingsIn(f.title).some((x) => things.includes(x))
    if (/제출 마감$/.test(f.title) && /(?:참가|참여)?\s*(?:신청|접수|등록)/.test(head) && !own && !/제출|내[야나]|올[려리]|자료|작품|파일/.test(head)) continue
    const s = aspect(t, f) + (thingsIn(f.title).some((x) => things.includes(x)) ? 2 : 0) + (fs && fs === st ? 1 : 0) + likeness(f.title, t.slice(0, 80))
    if (s >= 2.5 && (!best || s > best.s)) best = { f, s }
  }
  return best?.f
}

export function topicByRule(q: Inquiry): Topic {
  const t = text(q)
  if ((!isQuestion(t) && THANKS.test(t)) || (STORY.test(q.title) && !isQuestion(q.title))) return '아님'
  if (MINE.test(t)) return '개인'
  if (BROKEN.test(t) && !/되나요\??|될까요|가능\s*여부|가능할까요|수\s*있나요|인가요/.test(q.title) && !(ASKS.some(([, re]) => re.test(q.title)) && !BROKEN.test(q.title))) return '오류'
  for (const src of [q.title, t]) for (const [id, re] of ASKS) if (re.test(src)) return id
  return isQuestion(t) ? '고유' : '아님'
}

const squash = (t: string) => t.replace(/\s+/g, ' ').trim()
export function shortAsk(q: Inquiry): string {
  const s = squash(q.title).replace(/^\[[^\]]*\]\s*/, '')
  return s.length > 40 ? s.slice(0, 39) + '…' : s
}

/** 문의가 어디로 가야 하는지 정한다. 공고에 답이 있는지는 빈틈 판정을 그대로 쓴다. */
export function routeOf(topic: Topic, verdicts: Verdict[], findings: Finding[], q: Inquiry): Pick<Sorted, 'topic' | 'route' | 'line' | 'findingId'> {
  if (topic === '오류' || topic === '개인') return { topic, route: 'person' }
  if (topic === '아님') return { topic, route: 'none' }
  const near = RELATED[topic] && findings.find((f) => f.kind === 'conflict' && (RELATED[topic].test(f.id) || RELATED[topic].test(f.title)))
  const c0 = near || matchConflict(text(q), findings)
  // 팀원을 바꾸거나 더하는 물음은 인원이 몇 명인지 묻는 것이 아니다
  const c = topic === 'Q20' && c0 && /인원/.test(c0.title) && !/최대|인원\s*(?:제한|수)|몇\s*명/.test(text(q)) ? undefined : c0
  if (c) return { topic: '어긋남', route: 'decide', findingId: c.id }
  if (topic === '고유') return { topic, route: 'decide' }
  const v = verdicts.find((x) => x.item.id === topic)
  if (v?.status === 'answered') return { topic, route: 'answered', line: v.line }
  return { topic, route: 'decide', findingId: findings.find((f) => f.bankId === topic)?.id }
}

export function sortByRule(qs: Inquiry[], verdicts: Verdict[], findings: Finding[]): Sorted[] {
  return qs.map((q) => ({ id: q.id, ask: shortAsk(q), ...routeOf(topicByRule(q), verdicts, findings, q), by: 'rule' as const }))
}

/** 문의와 낱말이 많이 겹치는 공고 문장. AI에게 보여 줄 후보를 줄인다. */
export function nearLines(places: Place[], t: string, n = 12): Line[] {
  const words = [...new Set(t.replace(/[^가-힣A-Za-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 1).map((w) => w.replace(/(?:은|는|이|가|을|를|에|의|도|로|으로|에서|인가요|나요|까요|하나요|되나요)$/, '')).filter((w) => w.length > 1))]
  return linesToAsk(places)
    .map((l) => ({ l, s: words.filter((w) => l.text.includes(w)).reduce((s, w) => s + Math.min(w.length, 4), 0) / Math.sqrt(30 + l.text.length) }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.l)
}

export const bankOf = (id: string) => BANK.find((b) => b.id === id)
