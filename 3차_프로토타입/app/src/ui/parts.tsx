import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { Mark } from './util.ts'
import { cx } from './util.ts'

type Variant = 'primary' | 'line' | 'quiet' | 'warn'
const LOOK: Record<Variant, string> = {
  primary: 'bg-pick-600 text-white hover:bg-pick-700 disabled:bg-line-200 disabled:text-ink-400',
  line: 'border border-line-300 bg-white text-ink-900 hover:border-ink-400 hover:bg-paper-50 disabled:text-ink-400 disabled:hover:bg-white',
  quiet: 'text-ink-700 hover:bg-paper-100 disabled:text-ink-400',
  warn: 'border border-find-600/40 bg-white text-find-700 hover:bg-find-50',
}
export function Button({ look = 'line', size = 'md', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: Variant; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      type="button"
      {...p}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-semibold whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed',
        size === 'sm' ? 'h-8 px-3 text-xs' : size === 'lg' ? 'h-12 px-5 text-base' : 'h-10 px-4 text-sm',
        LOOK[look], className,
      )}
    />
  )
}

/**
 * 상태 표식. 두 막대가 한 쌍이라 색을 못 보더라도 모양으로 구분된다.
 * 어긋난 두 막대 = 서로 다름, 아래가 빈 막대 = 답 없음, 아래가 반만 찬 막대 = 답이 모자람, 나란한 두 막대 = 맞춤
 */
export function Glyph({ kind, size = 20, className }: { kind: Mark; size?: number; className?: string }) {
  const tone = kind === 'done' ? 'text-pick-600' : kind === 'later' ? 'text-hold-600' : 'text-find-600'
  const shift = (x: number) => ({ transform: kind === 'conflict' ? `translateX(${x}px)` : 'none' })
  const hollow = kind === 'gap' || kind === 'vague' || kind === 'later'
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden className={cx('shrink-0', tone, className)}>
      <rect x="4" y="4" width="12" height="5" rx="1.5" fill="currentColor" className="transition-transform duration-300 ease-settle" style={shift(-3)} />
      {hollow
        ? <><rect x="4.7" y="11.7" width="10.6" height="3.6" rx="0.9" fill="none" stroke="currentColor" strokeWidth="1.4" />{kind !== 'gap' && <rect x="4" y="11" width={kind === 'vague' ? 6 : 3} height="5" rx="1.5" fill="currentColor" />}</>
        : <rect x="4" y="11" width="12" height="5" rx="1.5" fill="currentColor" className="transition-transform duration-300 ease-settle" style={shift(3)} />}
    </svg>
  )
}

export function Tag({ tone = 'plain', children }: { tone?: 'plain' | 'find' | 'pick' | 'hold'; children: ReactNode }) {
  return (
    <span className={cx('inline-flex h-6 items-center rounded-sm px-2 text-2xs font-semibold whitespace-nowrap',
      tone === 'find' && 'bg-find-50 text-find-700', tone === 'pick' && 'bg-pick-50 text-pick-700',
      tone === 'hold' && 'bg-hold-50 text-hold-700', tone === 'plain' && 'bg-paper-100 text-ink-700')}>
      {children}
    </span>
  )
}

/** 둘이나 셋 가운데 하나를 고르는 칸 */
export function Choose<T extends string>({ label, value, items, onChange }: { label: string; value: T; items: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-md border border-line-300 bg-white p-0.5" role="group" aria-label={label}>
      {items.map(([k, name]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
          className={cx('h-8 rounded-sm px-3 text-xs font-semibold whitespace-nowrap', value === k ? 'bg-ink-900 text-white' : 'text-ink-700 hover:bg-paper-100')}>{name}</button>
      ))}
    </div>
  )
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2 text-ink-900', className)}>
      <svg viewBox="0 0 28 28" width="26" height="26" aria-hidden>
        <rect x="3" y="5" width="16" height="8" rx="2" fill="var(--color-find-600)" />
        <rect x="9" y="15" width="16" height="8" rx="2" fill="var(--color-pick-600)" />
      </svg>
      <span className="text-[1.25rem] leading-none font-extrabold tracking-[-0.02em]">앞뒤</span>
    </span>
  )
}
