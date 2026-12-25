import { useState } from 'react'
import { Button } from './parts.tsx'

/** 복사하기. 결과를 버튼 글자로 알려 준다. */
export function Copy({ text, label, size = 'sm', look = 'line', onDone }: { text: string; label: string; size?: 'sm' | 'md'; look?: 'line' | 'primary'; onDone?: () => void }) {
  const [s, setS] = useState<'idle' | 'ok' | 'no'>('idle')
  const run = async () => {
    try { await navigator.clipboard.writeText(text); setS('ok'); onDone?.() } catch {
      // 권한이 없으면 예전 방식으로 한 번 더 시도한다
      const t = document.createElement('textarea')
      t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'
      document.body.append(t); t.select()
      const ok = document.execCommand('copy'); t.remove()
      setS(ok ? 'ok' : 'no'); if (ok) onDone?.()
    }
    setTimeout(() => setS('idle'), 1600)
  }
  return <Button size={size} look={look} onClick={run}><span aria-live="polite">{s === 'ok' ? '복사했습니다' : s === 'no' ? '복사하지 못했습니다' : label}</span></Button>
}
