import { useEffect, useId, useRef, useState } from 'react'
import { THEMES, type ThemeId } from '../../shared/themes'
import { Icon } from '../Icon'

function Swatch({ theme }: { theme: ThemeId }) {
  const { colors } = THEMES[theme]
  return <span className="theme-swatch" aria-hidden="true">
    {(['theme-1', 'theme-2', 'theme-3'] as const).map(slot => <i key={slot} style={{ background: colors[slot] }} />)}
  </span>
}

/** Arrow keys move between the options through the menu's own row navigation (main.tsx). */
export function ThemePicker({ value, onChange }: { value: ThemeId; onChange: (theme: ThemeId) => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const labelId = useId()
  const ids = Object.keys(THEMES) as ThemeId[]

  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus()
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open])

  const choose = (theme: ThemeId) => {
    setOpen(false)
    trigger.current?.focus()
    if (theme !== value) onChange(theme)
  }

  // Clicks stay inside: the menu closes itself on any click that reaches it.
  return <div className="row theme-picker" ref={root} onClick={e => e.stopPropagation()}>
    <span id={labelId}>Theme</span>
    <div className="theme-control">
      <button ref={trigger} type="button" className="theme-trigger" aria-haspopup="true" aria-expanded={open}
        aria-label={`Theme: ${THEMES[value].name}`} onClick={() => setOpen(o => !o)}>
        <Swatch theme={value} />
        {/* Sized by the longest name, so the trigger keeps its width when the theme changes. */}
        <span className="swap"><span>{THEMES[value].name}</span>{ids.map(id => <span key={id} aria-hidden="true">{THEMES[id].name}</span>)}</span>
        <Icon name="down" />
      </button>
      {open && <div className="theme-list panel" role="group" aria-labelledby={labelId}>
        {ids.map(id =>
          <button key={id} type="button" className="row" role="menuitemradio" aria-checked={id === value} onClick={() => choose(id)}>
            <Swatch theme={id} />{THEMES[id].name}{id === value && <span className="end"><Icon name="check" /></span>}
          </button>)}
      </div>}
    </div>
  </div>
}
