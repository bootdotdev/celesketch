import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { pathOf, ROOT } from '../../shared/model'
import { useExplorer } from '../store'

export function Breadcrumbs({ root }: { root?: ReactNode }) {
  const model = useExplorer((s) => s.model)
  const world = useExplorer((s) => s.world)
  const director = useExplorer((s) => s.director)
  const chain = world === ROOT ? [] : pathOf(model, world)
  return (
    <nav className="crumbs" data-nested={!!chain.length}>
      {world === ROOT && root}
      {world !== ROOT && <button className="back-one" aria-label="Back out" title="Back out (U)" onClick={() => director?.exit()}><Icon name="left" /></button>}
      {world !== ROOT && <button className="crumb" onClick={() => director?.goToWorld(ROOT)}>
        {model.name || 'Untitled'}
      </button>}
      {chain.map((id, i) => (
        <span key={id} className="crumb-wrap">
          <span className="crumb-sep"><Icon name="right" /></span>
          <button className={i === chain.length - 1 ? "crumb here" : "crumb"} disabled={i === chain.length - 1} onClick={() => director?.goToWorld(id)}>
            {model.components[id]?.name ?? id}
          </button>
        </span>
      ))}
    </nav>
  )
}

export function FadeOverlay() {
  const fade = useExplorer((s) => s.fade)
  return <div className="fade" style={{ opacity: fade }} />
}

export function Toasts() {
  const toasts = useExplorer((s) => s.toasts)
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} style={{animationDelay: '0ms, ' + (t.duration - 200) + 'ms'}} className={`toast ${t.kind}`}>
          {t.kind === 'agent' && <span className="dot" />}
          <span className="t">{t.text}</span>
          {t.undo && <button className="verb" onClick={() => {
            useExplorer.setState(s => ({ toasts: s.toasts.filter(item => item.id !== t.id) }))
            t.undo?.()
          }}>Undo</button>}
        </div>
      ))}
    </div>
  )
}


const LOG_ROWS = 4
const LOG_TICK_MS = 260
const LOG_FAST_MS = 130
const LOG_BACKLOG = 10
const LOG_IDLE_MS = 7000
const LOG_LEAVE_MS = 360

interface LogRow { id: number; text: string; count: number; at: number; leaving?: boolean }

export function AgentLog() {
  const feed = useExplorer((s) => s.agentFeed)
  const [rows, setRows] = useState<LogRow[]>([])
  const queue = useRef<{ text: string; count: number }[]>([])
  const seen = useRef(feed.at(-1)?.seq ?? 0)
  const nextId = useRef(0)
  useEffect(() => {
    for (const item of feed) {
      if (item.seq <= seen.current) continue
      const last = queue.current.at(-1)
      if (last?.text === item.text) last.count++
      else queue.current.push({ text: item.text, count: 1 })
    }
    seen.current = feed.at(-1)?.seq ?? seen.current
  }, [feed])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      const now = Date.now()
      if (queue.current.length > LOG_BACKLOG) queue.current = queue.current.slice(-LOG_ROWS)
      const item = queue.current.shift()
      setRows((prev) => {
        let next = prev.filter((r) => !(r.leaving && now - r.at > LOG_LEAVE_MS))
        if (item) {
          const live = next.filter((r) => !r.leaving)
          if (live[0]?.text === item.text) next = next.map((r) => (r === live[0] ? { ...r, count: r.count + item.count, at: now } : r))
          else next = [{ id: ++nextId.current, text: item.text, count: item.count, at: now }, ...next]
        }
        let kept = 0
        const out = next.map((r) => {
          if (r.leaving) return r
          kept++
          return kept > LOG_ROWS || now - r.at > LOG_IDLE_MS ? { ...r, leaving: true, at: now } : r
        })
        const changed = out.length !== prev.length || out.some((r, i) => r !== prev[i])
        return changed ? out : prev
      })
      timer = setTimeout(tick, queue.current.length > 1 ? LOG_FAST_MS : LOG_TICK_MS)
    }
    timer = setTimeout(tick, LOG_TICK_MS)
    return () => clearTimeout(timer)
  }, [])
  let slot = 0
  return (
    <ol className="agent-log" aria-live="polite">
      {rows.map((r) => {
        const index = r.leaving ? LOG_ROWS : slot++
        return (
          <li key={r.id} className={r.leaving ? 'leaving' : undefined} style={{ '--i': index } as React.CSSProperties}>
            <span className="dot" />
            <span className="t">{r.text}</span>
            {r.count > 1 && <span key={r.count} className="n">×{r.count}</span>}
          </li>
        )
      })}
    </ol>
  )
}
