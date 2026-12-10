import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CATALOG, cellCenter, type ComponentType } from '../../shared/catalog'
import { useExplorer } from '../store'
import { send } from '../scene/interactions'
import { Icon } from '../Icon'

let recent: string[] = []

function score(term: string, query: string) {
  term = term.toLowerCase()
  if (term === query) return 100
  if (term.startsWith(query)) return 70
  if (term.includes(query)) return 50
  let index = 0
  for (const ch of term) if (ch === query[index]) index++
  return index === query.length ? 20 - Math.min(term.length - query.length, 19) : 0
}

export function InsertPalette() {
  const cell = useExplorer(s => s.insertCell)
  const target = useExplorer(s => s.changeTypeIds)
  return (cell || target) && <SearchComponents target={target} />
}

function SearchComponents({ target }: { target: string[] | null }) {
  const [query, setQuery] = useState('')
  // -1 = only the search field is focused; Tab/arrows move into the results
  const [active, setActive] = useState(-1)
  const list = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLElement>(null)
  const cell = useExplorer(s => s.insertCell)
  useLayoutEffect(() => {
    const el = menu.current
    const stage = el?.parentElement
    if (!el || !stage) return
    if (target) {
      const rect = document.querySelector(".stack .type")?.getBoundingClientRect()
      el.style.left = Math.min(innerWidth - el.offsetWidth - 8, (rect?.right ?? 234) + 8) + "px"
      el.style.top = Math.max(8, Math.min(innerHeight - el.offsetHeight - 8, rect?.top ?? 76)) + "px"
      return
    }
    if (!cell) return
    const place = () => {
      const point = useExplorer.getState().director?.project(cellCenter(cell))
      if (!point) return
      const [x, y] = point
      const right = x + 22
      el.style.left = Math.max(8, Math.min(stage.clientWidth - el.offsetWidth - 8,
        right + el.offsetWidth <= stage.clientWidth ? right : x - el.offsetWidth - 22)) + 'px'
      el.style.top = Math.max(8, Math.min(stage.clientHeight - el.offsetHeight - 8,
        stage.clientWidth < el.offsetWidth + 80 ? (y < stage.clientHeight / 2 ? y + 24 : y - el.offsetHeight - 24) : y - 22)) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [cell, target])
  const term = query.trim().toLowerCase()
  const recentOrder = (id: string) => recent.includes(id) ? recent.indexOf(id) : recent.length
  const results = CATALOG.map(type => ({ type, rank: Math.max(...[type.label, type.category, type.type, ...type.keywords].map(word => score(word, term))) }))
    .filter(item => item.rank > 0).sort((a, b) => !term ? recentOrder(a.type.type) - recentOrder(b.type.type) : b.rank - a.rank)
  useEffect(() => { if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: 'nearest' }) }, [active])
  const close = () => useExplorer.setState({ insertCell: null, changeTypeIds: null })
  const choose = async (t: ComponentType) => {
    const { world, insertCell } = useExplorer.getState()
    recent = [t.type, ...recent.filter(id => id !== t.type)].slice(0, 3)
    close()
    if (target) {
      await send({ type: 'updateComponents', target: { ids: target }, patch: { type: t.type } })
      return
    }
    if (!insertCell) return
    const result = await send({ type: 'createComponents', components: [{ type: t.type, name: t.label, position: insertCell, parent: world }] })
    if (result) {
      useExplorer.getState().select({ components: [result.createdIds[0]] })
      if (matchMedia("(pointer:fine)").matches) requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".stack .name input")?.focus())
    }
  }
  return <div className="insert-backdrop" onPointerDown={close}>
    <section ref={menu} style={{ position: cell ? 'absolute' : undefined }} className="palette panel" role="dialog" aria-label={target ? 'Change component type' : 'Add component'} onPointerDown={e => e.stopPropagation()}>
      <label className="search"><Icon name="search" /><input autoFocus={matchMedia("(pointer:fine)").matches} role="combobox" aria-label="Search components" aria-controls="component-options" aria-expanded aria-activedescendant={active >= 0 && results[active] ? 'option-' + results[active].type.type : undefined}
        placeholder="Search" value={query} onChange={e => { setQuery(e.target.value); setActive(-1) }}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Escape') close()
          if (e.key === 'Enter' && active >= 0 && results[active]) choose(results[active].type)
          const forward = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)
          const back = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)
          if ((forward || back) && results.length) {
            e.preventDefault()
            setActive(i => (forward ? Math.min(i + 1, results.length - 1) : Math.max(i - 1, -1)))
          }
        }} /></label>
      <div className="list" id="component-options" role="listbox" ref={list} onMouseLeave={() => setActive(-1)}>{results.map(({ type }, i) =>
        <button className="row" onMouseEnter={() => setActive(i)} tabIndex={-1} role="option" aria-selected={i === active} key={type.type} id={'option-' + type.type}
          onClick={() => choose(type)}>{type.label}<small className="meta">{target?.every(id => useExplorer.getState().model.components[id]?.type === type.type) ? <i className="dot" /> : type.category}</small></button>)}
      </div>
    </section>
  </div>
}

export function LevelStepper() {
  const layer = useExplorer(s => s.layer)
  const busy = useExplorer(s => Boolean(s.hoverCell || s.gridBoost || s.drag || s.layer))
  // Stay up while the pointer is on the stepper itself (leaving the grid to reach it clears
  // hoverCell), and linger briefly after activity so it never vanishes mid-reach.
  const [onIt, setOnIt] = useState(false)
  const [linger, setLinger] = useState(false)
  useEffect(() => {
    if (busy) { setLinger(true); return }
    const t = setTimeout(() => setLinger(false), 1500)
    return () => clearTimeout(t)
  }, [busy])
  const active = busy || onIt || linger
  return <div data-active={active} className="level" aria-label="Placement level"
    onPointerEnter={() => setOnIt(true)} onPointerLeave={() => setOnIt(false)}
    onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
    <button className="icon-btn" aria-label="Raise placement level" title="Raise level (])" onClick={() => useExplorer.setState({ layer: layer + 1 })}><Icon name="up" /></button>
    <span className="n" data-raised={!!layer} title="Placement level">{layer}</span>
    <button className="icon-btn" aria-label="Lower placement level" title="Lower level ([)" onClick={() => useExplorer.setState({ layer: layer - 1 })}><Icon name="down" /></button>
  </div>
}
