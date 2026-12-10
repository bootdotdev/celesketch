import { boundsOf, boxCenter, cellCenter } from './catalog'
import { ancestryLabel, childrenOf, endpointLabel, isAttached, pathOf, ROOT, type Connection, type Endpoint, type Model, type Vec3 } from './model'

export type ProjectedEnd =
  | { kind: 'component'; id: string; exact: boolean }
  | { kind: 'loose'; position: Vec3 }
  | { kind: 'boundary' }
  | { kind: 'external'; dir: Vec3; remoteLabel: string }

export interface ProjectedConnection {
  conn: Connection
  from: ProjectedEnd
  to: ProjectedEnd
}

export function innerSide(p: Pick<ProjectedConnection, 'from' | 'to'> | null): 'from' | 'to' | null {
  if (!p) return null
  if (p.from.kind === 'external') return 'to'
  if (p.to.kind === 'external') return 'from'
  if (p.from.kind === 'boundary') return 'to'
  if (p.to.kind === 'boundary') return 'from'
  return null
}

function worldPath(m: Model, world: string | null): string[] {
  return world === ROOT ? [] : pathOf(m, world)
}

function endpointPath(m: Model, e: Endpoint): { path: string[]; loose?: Vec3 } {
  if (isAttached(e)) return { path: pathOf(m, e.componentId) }
  return { path: worldPath(m, e.parent), loose: e.position }
}

function startsWith(a: string[], prefix: string[]): boolean {
  if (a.length < prefix.length) return false
  for (let i = 0; i < prefix.length; i++) if (a[i] !== prefix[i]) return false
  return true
}

function centerIn(m: Model, id: string): Vec3 {
  const c = m.components[id]
  return boxCenter(boundsOf(c)) as Vec3
}

function worldCentroid(m: Model, world: string | null): Vec3 {
  const kids = childrenOf(m, world)
  if (!kids.length) return [0, 0, 0]
  const s = [0, 0, 0]
  for (const k of kids) {
    const c = centerIn(m, k.id)
    s[0] += c[0]
    s[1] += c[1]
    s[2] += c[2]
  }
  return [s[0] / kids.length, s[1] / kids.length, s[2] / kids.length]
}

function norm3(v: Vec3, fallback: Vec3 = [1, 0, 0]): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2])
  return l < 1e-6 ? fallback : [v[0] / l, v[1] / l, v[2] / l]
}

function externalDirection(m: Model, world: string | null, remote: Endpoint): Vec3 {
  const wp = worldPath(m, world)
  const { path: rp, loose } = endpointPath(m, remote)
  let i = 0
  while (i < wp.length && i < rp.length && wp[i] === rp[i]) i++
  const commonWorld = i === 0 ? ROOT : wp[i - 1]
  const localBranch = wp[i]
  const remoteBranch = rp[i]
  if (localBranch === undefined) return [1, 0, 0]
  const a = centerIn(m, localBranch)
  let b: Vec3
  if (remoteBranch !== undefined) b = centerIn(m, remoteBranch)
  else if (loose && rp.length === i) b = cellCenter(loose)
  else {
    // The remote is an ancestor container (its boundary): point outward from its interior.
    const c = worldCentroid(m, commonWorld)
    return norm3([a[0] - c[0], a[1] - c[1], a[2] - c[2]], [-1, 0, 0])
  }
  return norm3([b[0] - a[0], b[1] - a[1], b[2] - a[2]])
}

export function projectEnd(m: Model, world: string | null, e: Endpoint, other: Endpoint): ProjectedEnd {
  if (isAttached(e) && e.componentId === world) return { kind: 'boundary' }
  const wp = worldPath(m, world)
  const { path, loose } = endpointPath(m, e)
  if (startsWith(path, wp)) {
    if (loose && path.length === wp.length) return { kind: 'loose', position: loose }
    if (path.length > wp.length) {
      const child = path[wp.length]
      return { kind: 'component', id: child, exact: isAttached(e) && path.length === wp.length + 1 }
    }
  }
  return { kind: 'external', dir: externalDirection(m, world, e), remoteLabel: endpointLabel(m, e) }
  void other
}

export function projectConnection(m: Model, world: string | null, conn: Connection): ProjectedConnection | null {
  const from = projectEnd(m, world, conn.from, conn.to)
  const to = projectEnd(m, world, conn.to, conn.from)
  const local = (p: ProjectedEnd) => p.kind === 'component' || p.kind === 'loose'
  if (!local(from) && !local(to)) {
    // A boundary connection is visible from inside: aether → boundary socket.
    const oneBoundary = (from.kind === 'boundary' && to.kind === 'external') || (to.kind === 'boundary' && from.kind === 'external')
    if (!oneBoundary) return null
  }
  if (from.kind === 'component' && to.kind === 'component' && from.id === to.id) return null
  if (from.kind === 'boundary' && to.kind === 'boundary') return null
  return { conn, from, to }
}

export function projectWorld(m: Model, world: string | null): ProjectedConnection[] {
  const out: ProjectedConnection[] = []
  for (const c of Object.values(m.connections)) {
    const p = projectConnection(m, world, c)
    if (p) out.push(p)
  }
  return out
}
