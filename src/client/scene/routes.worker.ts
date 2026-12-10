import type { Model } from '../../shared/model'
import { routeWorld, type RoutedPipe } from '../../shared/routing'

export interface RouteRequest {
  id: number
  world: string | null
  model: Model
  slot?: string
}
export type RouteResponse = { id: number; routes: RoutedPipe[] } | { id: number; superseded: true }

const queue = new Map<string, RouteRequest>()
let scheduled = false

function drain() {
  scheduled = false
  const next = queue.entries().next()
  if (next.done) return
  const [key, req] = next.value
  queue.delete(key)
  try {
    postMessage({ id: req.id, routes: routeWorld(req.model, req.world) } satisfies RouteResponse)
  } catch (e) {
    console.error('routing failed', e)
    postMessage({ id: req.id, routes: [] } satisfies RouteResponse)
  }
  if (queue.size) schedule()
}

function schedule() {
  if (scheduled) return
  scheduled = true
  setTimeout(drain, 0)
}

self.onmessage = (ev: MessageEvent<RouteRequest>) => {
  const key = `${ev.data.slot ?? ''}|${ev.data.world ?? ''}`
  const prev = queue.get(key)
  if (prev) postMessage({ id: prev.id, superseded: true } satisfies RouteResponse)
  queue.set(key, ev.data)
  schedule()
}
