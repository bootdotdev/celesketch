// Positions are integer grid cells local to the parent world, [x, y, z].
// Y is the vertical axis (up). x runs left→right, z runs back→front.

import type { ThemeId } from './themes'

export const ROOT = null
export const FORMAT_VERSION = 1

export type Vec3 = [number, number, number]

export interface Component {
  slug?: string
  id: string
  parent: string | null
  type: string
  name: string
  position: Vec3
  replicaGroupId?: string
  color?: string
}

export type Endpoint = { componentId: string } | { parent: string | null; position: Vec3 }

export type Direction = 'forward' | 'backward' | 'both' | 'none'

export const TIERS = ['low', 'medium', 'high'] as const
export type TrafficTier = typeof TIERS[number]

export interface Traffic {
  frequency?: TrafficTier
  thickness?: TrafficTier
  speed?: TrafficTier
  encrypted?: boolean
}

export function trafficDetails(t?: Traffic): string[] {
  const details: string[] = []
  if (t?.encrypted !== undefined) details.push(t.encrypted ? 'encrypted' : 'unencrypted')
  if (t?.frequency) details.push(t.frequency + ' frequency')
  if (t?.speed) details.push({ low: 'slow', medium: 'medium speed', high: 'fast' }[t.speed])
  if (t?.thickness) details.push({ low: 'thin', medium: 'medium width', high: 'thick' }[t.thickness])
  return details
}

export interface Connection {
  slug?: string
  color?: string
  id: string
  name: string
  direction: Direction
  from: Endpoint
  to: Endpoint
  traffic?: Traffic
}

export interface Model {
  name: string
  theme?: ThemeId
  description?: string
  components: Record<string, Component>
  connections: Record<string, Connection>
}

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function slugIndex(m: Model) {
  const index = new Map<string, string>()
  for (const entity of [...Object.values(m.components), ...Object.values(m.connections)]) {
    if (entity.slug) index.set(entity.slug, entity.id)
    index.set(entity.id, entity.id)
  }
  return index
}

export interface ArchitectureDocument {
  formatVersion: number
  name: string
  theme?: ThemeId
  description?: string
  components: Component[]
  connections: Connection[]
}

export function emptyModel(name = ''): Model {
  return { name, components: {}, connections: {} }
}

export function isAttached(e: Endpoint): e is { componentId: string } {
  return (e as { componentId?: string }).componentId !== undefined
}

export function toDocument(m: Model): ArchitectureDocument {
  const doc: ArchitectureDocument = {
    formatVersion: FORMAT_VERSION,
    name: m.name,
    components: Object.values(m.components),
    connections: Object.values(m.connections),
  }
  if (m.theme) doc.theme = m.theme
  if (m.description) doc.description = m.description
  return doc
}

export function fromDocument(d: ArchitectureDocument): Model {
  const m: Model = { name: d.name, components: {}, connections: {} }
  if (d.theme) m.theme = d.theme
  if (d.description) m.description = d.description
  for (const c of d.components) m.components[c.id] = c
  for (const p of d.connections) m.connections[p.id] = p
  return m
}

export function attachedLinkCounts(connections: Model['connections']): Map<string, number> {
  const counts = new Map<string, number>()
  for (const { from, to } of Object.values(connections)) {
    if (isAttached(from)) counts.set(from.componentId, (counts.get(from.componentId) ?? 0) + 1)
    if (isAttached(to) && (!isAttached(from) || from.componentId !== to.componentId)) {
      counts.set(to.componentId, (counts.get(to.componentId) ?? 0) + 1)
    }
  }
  return counts
}

export function childrenOf(m: Model, parent: string | null): Component[] {
  return Object.values(m.components).filter((c) => c.parent === parent)
}

export function pathOf(m: Model, id: string): string[] {
  const out: string[] = []
  let cur: string | null = id
  let guard = 0
  while (cur !== ROOT) {
    const c: Component = m.components[cur]
    if (!c || guard++ > 10000) break
    out.unshift(cur)
    cur = c.parent
  }
  return out
}

export function isAncestor(m: Model, ancestor: string | null, id: string): boolean {
  if (ancestor === ROOT) return true
  return pathOf(m, id).slice(0, -1).includes(ancestor)
}

export function descendantsOf(m: Model, id: string): string[] {
  const byWorld = new Map<string | null, string[]>()
  for (const c of Object.values(m.components)) {
    const list = byWorld.get(c.parent) ?? []
    list.push(c.id)
    byWorld.set(c.parent, list)
  }
  const out: string[] = []
  const stack = [...(byWorld.get(id) ?? [])]
  while (stack.length) {
    const cur = stack.pop()!
    out.push(cur)
    stack.push(...(byWorld.get(cur) ?? []))
  }
  return out
}

export function worldName(m: Model, parent: string | null): string {
  return parent === ROOT ? (m.name || 'Untitled') : (m.components[parent]?.name ?? parent)
}

export function ancestryLabel(m: Model, id: string, maxParts = 3): string {
  const names = pathOf(m, id).map((x) => m.components[x]?.name ?? x)
  if (names.length > maxParts) return '… / ' + names.slice(-maxParts).join(' / ')
  return names.join(' / ')
}

export function endpointWorld(m: Model, e: Endpoint): string | null | undefined {
  if (isAttached(e)) return m.components[e.componentId]?.parent
  return e.parent
}

export function endpointLabel(m: Model, e: Endpoint): string {
  if (isAttached(e)) return ancestryLabel(m, e.componentId)
  const w = e.parent === ROOT ? '' : ancestryLabel(m, e.parent) + ' / '
  return `${w}loose end`
}

export function cellKey(v: Vec3): string {
  return `${v[0]},${v[1]},${v[2]}`
}

export function occupies(c: Pick<Component, 'position'>, p: Vec3): boolean {
  return c.position[0] === p[0] && c.position[1] === p[1] && c.position[2] === p[2]
}

export function componentAt(m: Model, parent: string | null, p: Vec3): Component | undefined {
  return Object.values(m.components).find((c) => c.parent === parent && occupies(c, p))
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a as object).filter((k) => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b as object).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  if (ka.length !== kb.length) return false
  for (const k of ka) if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false
  return true
}
