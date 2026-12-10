import { useEffect, useState } from 'react'
import type { Model } from '../../shared/model'
import { routeWorld, type RoutedPipe } from '../../shared/routing'
import type { RouteRequest, RouteResponse } from './routes.worker'

let worker: Worker | null | undefined
let nextId = 0
const waiting = new Map<number, (r: RoutedPipe[] | null) => void>()
const cache = new WeakMap<Model, Map<string | null, Promise<RoutedPipe[] | null>>>()

function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  try {
    worker = new Worker(new URL('./routes.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (ev: MessageEvent<RouteResponse>) => {
      const done = waiting.get(ev.data.id)
      waiting.delete(ev.data.id)
      done?.('routes' in ev.data ? ev.data.routes : null)
    }
    const fail = (e: Event) => {
      console.error('routing worker failed; routing on the main thread', e)
      worker?.terminate()
      worker = null
      for (const done of waiting.values()) done(null)
      waiting.clear()
    }
    worker.onerror = fail
    worker.onmessageerror = fail
  } catch {
    worker = null // no module workers: route on the main thread
  }
  return worker
}

export function requestRoutes(model: Model, world: string | null): Promise<RoutedPipe[] | null> {
  let byWorld = cache.get(model)
  if (!byWorld) cache.set(model, (byWorld = new Map()))
  const hit = byWorld.get(world)
  if (hit) return hit
  const w = getWorker()
  const p: Promise<RoutedPipe[] | null> = w
    ? new Promise<RoutedPipe[] | null>((resolve) => {
        const id = ++nextId
        waiting.set(id, resolve)
        w.postMessage({ id, world, model } satisfies RouteRequest)
      }).then(routes => routes ?? (worker === null ? routeWorld(model, world) : null))
    : Promise.resolve(routeWorld(model, world))
  byWorld.set(world, p)
  p.then((r) => {
    if (!r) byWorld!.delete(world) // superseded: don't cache the miss
  })
  return p
}

export async function routesFor(model: Model, world: string | null): Promise<RoutedPipe[]> {
  return (await requestRoutes(model, world)) ?? routeWorld(model, world)
}

const EMPTY: RoutedPipe[] = []

/**
 * While a reroute is in flight it keeps returning the previous ones for the same
 * world, so pipes never blink out during edits.
 */
export function useRoutes(model: Model, world: string | null): RoutedPipe[] {
  const [state, setState] = useState<{ world: string | null; routes: RoutedPipe[] }>({ world, routes: EMPTY })
  useEffect(() => {
    let live = true
    requestRoutes(model, world).then((routes) => {
      // null means superseded, or the worker died (then route here instead)
      if (!routes && worker === null) routes = routeWorld(model, world)
      if (live && routes) setState({ world, routes })
    })
    return () => {
      live = false
    }
  }, [model, world])
  if (state.world !== world) return EMPTY
  // Stale routes can name connections deleted since; skip those.
  return state.routes.every((r) => model.connections[r.id]) ? state.routes : state.routes.filter((r) => model.connections[r.id])
}

const previewCache = new WeakMap<Model, Map<string, Promise<RoutedPipe[] | null>>>()

function requestPreview(baseModel: Model, previewModel: Model, world: string | null, cacheKey: string): Promise<RoutedPipe[] | null> {
  let byKey = previewCache.get(baseModel)
  if (!byKey) previewCache.set(baseModel, (byKey = new Map()))
  const fullKey = `${world ?? ''}|${cacheKey}`
  const hit = byKey.get(fullKey)
  if (hit) return hit
  const w = getWorker()
  const p: Promise<RoutedPipe[] | null> = w
    ? new Promise((resolve) => {
        const id = ++nextId
        waiting.set(id, resolve)
        w.postMessage({ id, world, model: previewModel, slot: 'preview' } satisfies RouteRequest)
      })
    : Promise.resolve(routeWorld(previewModel, world))
  byKey.set(fullKey, p)
  p.then((r) => {
    if (!r) byKey!.delete(fullKey)
  })
  return p
}

export function usePreviewRoutes(
  baseModel: Model,
  previewModel: Model | null,
  world: string | null,
  cacheKey: string | null,
  ids: ReadonlySet<string>,
): RoutedPipe[] {
  const [state, setState] = useState<{ world: string | null; routes: RoutedPipe[] }>({ world, routes: EMPTY })
  useEffect(() => {
    if (!previewModel || !cacheKey) return
    let live = true
    requestPreview(baseModel, previewModel, world, cacheKey).then((routes) => {
      if (!routes && worker === null) routes = routeWorld(previewModel, world)
      if (live && routes) setState({ world, routes: routes.filter((r) => ids.has(r.id)) })
    })
    return () => {
      live = false
    }
  // previewModel and ids are derived directly from baseModel, world, and cacheKey.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseModel, world, cacheKey])
  if (!previewModel || !cacheKey || state.world !== world) return EMPTY
  return state.routes.every((r) => ids.has(r.id)) ? state.routes : state.routes.filter((r) => ids.has(r.id))
}
