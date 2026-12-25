/** 낱말 뒤에 알맞은 조사를 붙인다. josa('설명자료', '을/를') → '설명자료를' */
export function josa(word: string, pair: '을/를' | '은/는' | '이/가' | '과/와' | '으로/로' | '이라고/라고'): string {
  const [a, b] = pair.split('/')
  const w = word.replace(/["'”’)\]\s]+$/, '')
  const c = w.charCodeAt(w.length - 1)
  let tail = 0 // 0: 받침 없음, 1: 받침 있음, 2: ㄹ 받침
  if (c >= 0xac00 && c <= 0xd7a3) { const k = (c - 0xac00) % 28; tail = k === 0 ? 0 : k === 8 ? 2 : 1 }
  else if (/github|youtube$/i.test(w)) tail = 0
  else if (/[0-9]$/.test(w)) tail = '0136'.includes(w[w.length - 1]) ? 1 : '78'.includes(w[w.length - 1]) ? 2 : 0
  else if (/[lr]$/i.test(w)) tail = 2
  else if (/[mn]$/i.test(w)) tail = 1
  else if (/%$/.test(w)) tail = 0
  const closed = pair === '으로/로' ? tail === 1 : tail > 0
  return word + (closed ? a : b)
}
