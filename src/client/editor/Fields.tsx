import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'

export function TextField({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  const cancelled = useRef(false)
  useEffect(() => setDraft(value), [value])
  return <label className="row name"><input aria-label="Name" aria-keyshortcuts="R F2" value={draft}
    onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)}
    onBlur={() => {
      if (!cancelled.current && draft.trim() && draft.trim() !== value) onCommit(draft.trim())
      else setDraft(value)
      cancelled.current = false
    }}
    onKeyDown={e => {
      e.stopPropagation()
      if (e.key === 'Escape') cancelled.current = true
      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
    }} /></label>
}

export type Option = { label: string; checked: boolean; body: ReactNode; choose: () => void; className?: string; style?: CSSProperties }
export function Options({ label, className, options }: { label: string; className: string; options: Option[] }) {
  const [focus, setFocus] = useState<number | null>(null)
  const current = focus ?? Math.max(0, options.findIndex(o => o.checked))
  return <div className={className} role="radiogroup" aria-label={label}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocus(null) }}>
    {options.map((o, i) => <button key={o.label} className={o.className} role="radio" aria-checked={o.checked}
      aria-label={o.label} title={o.label} style={o.style} tabIndex={i === current ? 0 : -1}
      onClick={o.choose} onFocus={() => setFocus(i)} onKeyDown={e => {
        if (e.key === 'Escape') { e.stopPropagation(); document.querySelector('canvas')?.focus(); return }
        const delta = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[e.key]
        if (!delta) return
        e.stopPropagation()
        e.preventDefault()
        const next = (i + delta + options.length) % options.length
        ;(e.currentTarget.parentElement!.children[next] as HTMLButtonElement).focus()
      }}>{o.body}</button>)}
  </div>
}
