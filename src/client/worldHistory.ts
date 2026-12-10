import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { isAncestor, ROOT } from '../shared/model'
import { useExplorer } from './store'

/** What a history entry remembers: the level shown, and how many entries below it are also ours. */
interface Entry { world: string | null; depth: number }

function entryOf(state: unknown): Entry | null {
  const e = (state as { level?: Entry } | null)?.level
  return e && typeof e.depth === 'number' && (e.world === null || typeof e.world === 'string') ? e : null
}

/**
 * Keeps the level being viewed in browser history, so Back (button, mouse button, or swipe)
 * goes up a level instead of leaving the project.
 */
export function useWorldHistory(enabled = true) {
  const location = useLocation()
  const navigate = useNavigate()
  const entry = useRef<Entry | null>(null)
  const ours = useRef(0) // history changes we started and have not seen land yet
  const lead = useRef<'history' | 'scene'>('scene')
  const tried = useRef<string | null | undefined>(undefined)
  const reconcile = useRef<() => void>(() => {})

  reconcile.current = () => {
    const s = useExplorer.getState()
    if (!enabled || !s.director || s.transitioning || ours.current) return
    const here = entry.current
    const write = (next: Entry, replace: boolean) => {
      ours.current++
      navigate({ pathname: window.location.pathname, search: window.location.search, hash: window.location.hash },
        { replace, state: { ...(window.history.state?.usr as object | null), level: next } })
    }
    if (!here) return write({ world: s.world, depth: 0 }, true)
    // While the camera follows an agent, levels change on their own: leave history alone.
    if (s.following && lead.current === 'scene') return
    const wanted = here.world === ROOT ? ROOT : s.resolveId(here.world)
    // A level that no longer exists falls back to the top.
    const target = wanted !== ROOT && !s.model.components[wanted] ? ROOT : wanted
    if (target === s.world) {
      tried.current = undefined
      lead.current = 'scene'
      return
    }
    if (lead.current === 'history' && tried.current !== here.world) {
      tried.current = here.world
      void s.director.goToWorld(target)
      return
    }
    lead.current = 'scene'
    if (isAncestor(s.model, target, s.world ?? '')) write({ world: s.world, depth: here.depth + 1 }, false)
    else if (here.depth > 0) {
      ours.current++
      navigate(-1)
    } else write({ world: s.world, depth: 0 }, true)
  }

  useEffect(() => {
    entry.current = entryOf(location.state)
    if (ours.current) ours.current--
    else if (entry.current) {
      lead.current = 'history'
      tried.current = undefined
    }
    reconcile.current()
  }, [location.key, location.state])

  useEffect(() => {
    if (!enabled) return
    reconcile.current()
    return useExplorer.subscribe((s, prev) => {
      if (s.world !== prev.world || s.transitioning !== prev.transitioning || s.director !== prev.director || s.following !== prev.following) reconcile.current()
    })
  }, [enabled])
}
