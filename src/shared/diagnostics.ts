import { PerspectiveCamera, Vector3 } from 'three'
import { boundsOf, boxCenter, componentBadge, labelAnchorOf, typeInfo } from './catalog'
import { defaultCamera, type CameraPose } from './camera'
import { trafficDetails, attachedLinkCounts, childrenOf, endpointLabel, isAttached, ROOT, worldName, type Component, type Model, type Vec3 } from './model'
import type { ProjectedEnd } from './projection'
import { remoteLabelPoint, routeWorld, type RoutedPipe } from './routing'
import { DomainError, validateModel, type Issue } from './validate'

export interface Observation {
  code: string
  severity: 'warning' | 'minor' | 'info'
  message: string
  ids: string[]
}

export interface LayoutReport {
  world: string | null
  worldName: string
  camera: CameraPose
  viewport: { width: number; height: number }
  inFrame: string[]
  errors: Issue[]
  observations: Observation[]
  summary: string
}

type P2 = [number, number]
interface Rect {
  x1: number
  y1: number
  x2: number
  y2: number
}

const OCCLUSION_MIN = 0.4
const LABEL_LABEL_MIN = 0.2
const LABEL_COINCIDE = 0.6
const LABEL_COMPONENT_MIN = 0.35
const LANE_WORLD_DIST = 0.3
const LANE_WORLD_LEN = 2
const LANE_SCREEN_DIST = 4
const LANE_SCREEN_LEN = 40
const MAX_CONNECTION_LABELS = 24

const area = (r: Rect) => Math.max(0, r.x2 - r.x1) * Math.max(0, r.y2 - r.y1)
const intersect = (a: Rect, b: Rect): Rect => ({ x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2) })
const centered = (c: P2, w: number, h: number): Rect => ({ x1: c[0] - w / 2, y1: c[1] - h / 2, x2: c[0] + w / 2, y2: c[1] + h / 2 })

function convexHull(pts: P2[]): P2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: P2[] = []
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop()
    lower.push(q)
  }
  const upper: P2[] = []
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop()
    upper.push(q)
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1))
}

function inHull(h: P2[], x: number, y: number): boolean {
  if (h.length < 3) return false
  for (let i = 0; i < h.length; i++) {
    const a = h[i]
    const b = h[(i + 1) % h.length]
    if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false
  }
  return true
}

function hullArea(h: P2[]): number {
  let s = 0
  for (let i = 0; i < h.length; i++) {
    const a = h[i]
    const b = h[(i + 1) % h.length]
    s += a[0] * b[1] - b[0] * a[1]
  }
  return Math.abs(s) / 2
}

function coverage(rect: Rect, inside: (x: number, y: number) => boolean, covered: (x: number, y: number) => boolean, n = 16): number {
  let total = 0
  let hit = 0
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = rect.x1 + ((i + 0.5) / n) * (rect.x2 - rect.x1)
      const y = rect.y1 + ((j + 0.5) / n) * (rect.y2 - rect.y1)
      if (!inside(x, y)) continue
      total++
      if (covered(x, y)) hit++
    }
  return total ? hit / total : 0
}

function segDist(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

function parallelOverlap(a: Vec3[], b: Vec3[], maxDist: number): number {
  let total = 0
  for (let i = 0; i + 1 < a.length; i++) {
    const a0 = new Vector3(...a[i])
    const a1 = new Vector3(...a[i + 1])
    const la = a0.distanceTo(a1)
    if (la < 1e-6) continue
    const da = a1.clone().sub(a0).divideScalar(la)
    for (let j = 0; j + 1 < b.length; j++) {
      const b0 = new Vector3(...b[j])
      const b1 = new Vector3(...b[j + 1])
      const lb = b0.distanceTo(b1)
      if (lb < 1e-6) continue
      const db = b1.clone().sub(b0).divideScalar(lb)
      if (Math.abs(da.dot(db)) < 0.985) continue
      const off0 = b0.clone().sub(a0)
      const perp0 = off0.clone().sub(da.clone().multiplyScalar(off0.dot(da))).length()
      const off1 = b1.clone().sub(a0)
      const perp1 = off1.clone().sub(da.clone().multiplyScalar(off1.dot(da))).length()
      if (Math.max(perp0, perp1) > maxDist) continue
      const t0 = off0.dot(da)
      const t1 = off1.dot(da)
      const lo = Math.max(0, Math.min(t0, t1))
      const hi = Math.min(la, Math.max(t0, t1))
      if (hi > lo) total += hi - lo
    }
  }
  return total
}

function screenRun(a: P2[], b: P2[], maxDist: number, step = 2): number {
  let best = 0
  let run = 0
  for (let i = 0; i + 1 < a.length; i++) {
    const p = a[i]
    const q = a[i + 1]
    const len = Math.hypot(q[0] - p[0], q[1] - p[1])
    const n = Math.max(1, Math.ceil(len / step))
    for (let k = 0; k < n; k++) {
      const t = k / n
      const s: P2 = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
      let d = Infinity
      for (let j = 0; j + 1 < b.length && d > maxDist; j++) d = Math.min(d, segDist(s, b[j], b[j + 1]))
      if (d <= maxDist) {
        run += len / n
        best = Math.max(best, run)
      } else run = 0
    }
  }
  return best
}

const q = (s: string) => `"${s}"`
const fmt = (x: Vec3) => `[${x.map((n) => +n.toFixed(2)).join(', ')}]`

export function layoutReport(model: Model, world: string | null, opts: { width?: number; height?: number } = {}): LayoutReport {
  if (world !== ROOT && !model.components[world]) throw new DomainError('not_found', `Container "${world}" does not exist (use null or a component id)`)
  const width = opts.width ?? 1600
  const height = opts.height ?? 900
  const k = width <= 640 ? 0.84 : 1 // the client shrinks labels on phones (styles.css)
  const pose = defaultCamera(model, world, width / height)
  // Same near/far scaling as the viewer (DepthScaler in Explorer.tsx).
  const camDist = Math.hypot(pose.position[0] - pose.target[0], pose.position[1] - pose.target[1], pose.position[2] - pose.target[2])
  const cam = new PerspectiveCamera(pose.fov, width / height, Math.max(0.05, camDist / 2000), Math.max(600, camDist * 5))
  cam.position.set(...pose.position)
  cam.lookAt(new Vector3(...pose.target))
  cam.updateMatrixWorld(true)
  cam.updateProjectionMatrix()
  const camPos = new Vector3(...pose.position)

  const v = new Vector3()
  const toScreen = (p: Vec3): P2 | null => {
    v.set(p[0], p[1], p[2]).project(cam)
    if (v.z > 1 || v.z < -1) return null
    return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height]
  }

  const errors = validateModel(model).filter((i) => i.severity === 'error')
  const obs: Observation[] = []
  const add = (code: string, severity: Observation['severity'], message: string, ids: string[]) => obs.push({ code, severity, message, ids })

  const kids = childrenOf(model, world)
  const screen: Rect = { x1: 0, y1: 0, x2: width, y2: height }

  interface Proj {
    c: Component
    hull: P2[]
    rect: Rect
    depth: number
    area: number
    behind: boolean
  }
  const projs: Proj[] = []
  const inFrame: string[] = []
  for (const c of kids) {
    const b = boundsOf(c)
    const corners: Vec3[] = []
    for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) corners.push([x, y, z])
    const pts = corners.map(toScreen)
    const behind = pts.some((p) => !p)
    const ok = pts.filter((p): p is P2 => !!p)
    const hull = convexHull(ok)
    const rect: Rect = ok.length
      ? { x1: Math.min(...ok.map((p) => p[0])), y1: Math.min(...ok.map((p) => p[1])), x2: Math.max(...ok.map((p) => p[0])), y2: Math.max(...ok.map((p) => p[1])) }
      : { x1: 0, y1: 0, x2: 0, y2: 0 }
    const depth = camPos.distanceTo(new Vector3(...boxCenter(b)))
    projs.push({ c, hull, rect, depth, area: hullArea(hull), behind })
    const vis = area(intersect(rect, screen))
    const full = area(rect)
    const tiny = !behind && Math.max(rect.x2 - rect.x1, rect.y2 - rect.y1) < 14
    if (tiny) add('too-small', 'warning', `${q(c.name)} is only ${Math.round(Math.max(rect.x2 - rect.x1, rect.y2 - rect.y1))}px across in the default view: the world is spread too far apart to read. Move components closer together.`, [c.id])
    if (!behind && full > 0 && vis >= full - 0.5) inFrame.push(c.id)
    else if (vis > 0) {
      inFrame.push(c.id)
      add('partly-off-screen', 'warning', `${q(c.name)} is partly outside the default view`, [c.id])
    } else add('off-screen', 'warning', `${q(c.name)} is outside the default view`, [c.id])
  }

  for (const far of projs) {
    if (far.area < 1) continue
    const nearer = projs.filter((n) => n !== far && n.depth < far.depth && n.area > 0 && area(intersect(n.rect, far.rect)) > 0)
    if (!nearer.length) continue
    const frac = coverage(far.rect, (x, y) => inHull(far.hull, x, y), (x, y) => nearer.some((n) => inHull(n.hull, x, y)))
    if (frac > OCCLUSION_MIN) {
      const blockers = nearer.filter((n) => coverage(far.rect, (x, y) => inHull(far.hull, x, y), (x, y) => inHull(n.hull, x, y), 8) > 0.05)
      add('occluded', 'warning', `${q(far.c.name)} ${fmt(far.c.position)} is ${Math.round(frac * 100)}% hidden behind ${blockers.map((b) => `${q(b.c.name)} ${fmt(b.c.position)}`).join(', ')} from the default view`, [far.c.id, ...blockers.map((b) => b.c.id)])
    }
  }

  interface Label {
    kind: 'component' | 'connection' | 'remote'
    id: string
    text: string
    rect: Rect
    center: P2
    world: Vec3
  }
  const labels: Label[] = []
  const links = attachedLinkCounts(model.connections)
  for (const p of projs) {
    const at = labelAnchorOf(p.c) as Vec3
    const s = toScreen(at)
    if (!s) continue
    const kidCount = childrenOf(model, p.c.id).length
    const linkCount = links.get(p.c.id) ?? 0
    const badges = componentBadge(kidCount, linkCount)
    const w = (Math.max(7.5 * p.c.name.length, 6.4 * typeInfo(p.c.type).label.length, badges ? 5.5 * badges.length + 10 : 0) + 18) * k
    const h = (34 + (badges ? 16 : 0)) * k
    labels.push({ kind: 'component', id: p.c.id, text: p.c.name, rect: { x1: s[0] - w / 2, y1: s[1] + 2, x2: s[0] + w / 2, y2: s[1] + 2 + h }, center: s, world: at })
  }
  const pipes = routeWorld(model, world)
  // Fan-out to replicas shows one label per group at rest (the client does the same).
  const fanOwner = new Map<string, string>()
  {
    const groups = new Map<string, string[]>()
    for (const pipe of pipes) {
      const conn = model.connections[pipe.id]
      if (!conn || conn.direction === 'none') continue
      const [src, dst] = conn.direction === 'backward' ? [conn.to, conn.from] : [conn.from, conn.to]
      const endKey = (e: typeof src) => (isAttached(e) ? e.componentId : `${e.parent}:${e.position.join(',')}`)
      const groupOf = (e: typeof src) => (isAttached(e) ? model.components[e.componentId]?.replicaGroupId : undefined)
      const out = groupOf(dst)
      const inn = groupOf(src)
      const key = out ? `out|${endKey(src)}|${out}` : inn ? `in|${endKey(dst)}|${inn}` : undefined
      if (!key) continue
      groups.set(key, [...(groups.get(key) ?? []), pipe.id])
    }
    for (const ids of groups.values()) if (ids.length > 1) for (const id of ids) fanOwner.set(id, ids[Math.floor(ids.length / 2)])
  }
  const connLabels: Label[] = []
  if (pipes.length <= MAX_CONNECTION_LABELS) {
    for (const pipe of pipes) {
      if ((fanOwner.get(pipe.id) ?? pipe.id) !== pipe.id) continue
      const text = model.connections[pipe.id]?.name
      if (!text) continue
      const s = toScreen(pipe.labelAnchor)
      if (!s) continue
      const t = model.connections[pipe.id]?.traffic
      const details = trafficDetails(t).filter(bit => bit.toLowerCase() !== text.toLowerCase())
      const extra = details.reduce((width, bit) => width + 6 + 5.6 * bit.length, 0)
      connLabels.push({ kind: 'connection', id: pipe.id, text, rect: centered(s, (6.5 * text.length + 18 + extra) * k, 16 * k), center: s, world: pipe.labelAnchor })
    }
  }
  for (const pipe of pipes) {
    const ends: [boolean, ProjectedEnd, Vec3 | undefined][] = [
      [pipe.fadeFrom, pipe.ends.from, remoteLabelPoint(pipe, 'from')],
      [pipe.fadeTo, pipe.ends.to, remoteLabelPoint(pipe, 'to')],
    ]
    for (const [fade, end, at] of ends) {
      if (!fade || end.kind !== 'external' || !at) continue
      const s = toScreen(at)
      if (!s) continue
      const text = '↗ ' + end.remoteLabel
      if (labels.some((l) => l.kind === 'remote' && l.text === text)) continue // the client shows one per remote endpoint at rest
      labels.push({ kind: 'remote', id: `remote:${pipe.id}`, text, rect: centered(s, (6 * text.length + 8) * k, 14 * k), center: s, world: at })
    }
  }
  labels.push(...connLabels)
  // Mirror the client's screen-space declutter.
  {
    const placed: Rect[] = labels.filter((l) => l.kind === 'component').map((l) => l.rect)
    const overlapsPlaced = (r: Rect) => placed.some((p) => r.x1 < p.x2 - 2 && r.x2 > p.x1 + 2 && r.y1 < p.y2 - 1 && r.y2 > p.y1 + 1)
    const keep: Label[] = labels.filter((l) => l.kind === 'component')
    const hidden: { id: string; text: string; by: string[] }[] = []
    const placedLabels: Label[] = [...keep]
    for (const l of labels) {
      if (l.kind === 'component') continue
      const blockers = placedLabels.filter((p) => l.rect.x1 < p.rect.x2 - 2 && l.rect.x2 > p.rect.x1 + 2 && l.rect.y1 < p.rect.y2 - 1 && l.rect.y2 > p.rect.y1 + 1)
      if (blockers.length || overlapsPlaced(l.rect)) {
        hidden.push({ id: l.id, text: l.text, by: blockers.map((b) => b.id) })
        continue
      }
      placed.push(l.rect)
      placedLabels.push(l)
      keep.push(l)
    }
    labels.length = 0
    labels.push(...keep)
    const connTotal = connLabels.length + labels.filter((l) => l.kind === 'remote').length
    const serious = kids.length > 0 && connTotal >= 3 && hidden.length / Math.max(1, connTotal) > 0.6
    if (hidden.length)
      add(
        'labels-hidden',
        serious ? 'warning' : 'info',
        `${hidden.length} connection label${hidden.length === 1 ? ' is' : 's are'} hidden at rest to avoid overlaps (shown on hover): ${hidden
          .slice(0, 6)
          .map((h) => `${q(h.text)}${h.by.length ? ` (displaced by ${h.by.slice(0, 2).join(', ')})` : ''}`)
          .join('; ')}`,
        [...new Set(hidden.flatMap((h) => [h.id, ...h.by]))],
      )
  }
  const nearestComponent = (pt: Vec3): Component | undefined => {
    let best: Component | undefined
    let bd = Infinity
    for (const p of projs) {
      const c = boxCenter(boundsOf(p.c))
      const d = Math.hypot(c[0] - pt[0], c[2] - pt[2])
      if (d < bd) {
        bd = d
        best = p.c
      }
    }
    return best
  }
  for (const l of labels) {
    if (l.kind === 'remote') continue // sits at the world's edge by design
    const r = l.rect
    if (r.x1 < 0 || r.y1 < 0 || r.x2 > width || r.y2 > height) add('label-off-screen', 'warning', `The ${q(l.text)} label is cut off at the edge of the default view`, [l.id])
  }
  for (let i = 0; i < labels.length; i++)
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i]
      const b = labels[j]
      const ov = area(intersect(a.rect, b.rect)) / Math.min(area(a.rect), area(b.rect))
      if (ov <= LABEL_LABEL_MIN) continue
      const near = nearestComponent([(a.world[0] + b.world[0]) / 2, 0, (a.world[2] + b.world[2]) / 2])
      const where = near && a.id !== near.id && b.id !== near.id ? ` near ${q(near.name)}` : ''
      const verb = ov >= LABEL_COINCIDE ? 'coincide' : 'overlap'
      const show = (l: Label) => (labels.filter((o) => o.text === l.text).length > 1 ? `${q(l.text)} (${l.id})` : q(l.text))
      add('label-overlap', 'warning', `The ${show(a)} and ${show(b)} labels ${verb}${where}`, [a.id, b.id])
    }
  for (const l of labels) {
    const la = area(l.rect)
    for (const p of projs) {
      if (p.c.id === l.id || p.area < 1) continue
      const ir = intersect(l.rect, p.rect)
      if (area(ir) <= 0) continue
      const covered = coverage(ir, () => true, (x, y) => inHull(p.hull, x, y), 10) * area(ir)
      if (covered / Math.min(la, p.area) > LABEL_COMPONENT_MIN) add('label-covers-component', 'warning', `The ${q(l.text)} label overlaps ${q(p.c.name)}`, [l.id, p.c.id])
    }
  }

  const screenPaths = new Map<string, P2[]>()
  const screenBox = new Map<string, Rect>()
  for (const pipe of pipes) {
    const pts = pipe.points.map(toScreen).filter((p): p is P2 => !!p)
    screenPaths.set(pipe.id, pts)
    screenBox.set(pipe.id, pts.length ? { x1: Math.min(...pts.map((p) => p[0])), y1: Math.min(...pts.map((p) => p[1])), x2: Math.max(...pts.map((p) => p[0])), y2: Math.max(...pts.map((p) => p[1])) } : { x1: 0, y1: 0, x2: 0, y2: 0 })
  }
  const pipeName = (p: RoutedPipe) => {
    const c = model.connections[p.id]
    return c?.name ? `${q(c.name)} (${p.id})` : p.id
  }
  for (let i = 0; i < pipes.length; i++)
    for (let j = i + 1; j < pipes.length; j++) {
      const a = pipes[i]
      const b = pipes[j]
      const wl = parallelOverlap(a.points, b.points, LANE_WORLD_DIST)
      let sl = 0
      const ba = screenBox.get(a.id)!
      const bb = screenBox.get(b.id)!
      const grown: Rect = { x1: ba.x1 - LANE_SCREEN_DIST, y1: ba.y1 - LANE_SCREEN_DIST, x2: ba.x2 + LANE_SCREEN_DIST, y2: ba.y2 + LANE_SCREEN_DIST }
      if (wl <= LANE_WORLD_LEN && grown.x2 >= bb.x1 && bb.x2 >= grown.x1 && grown.y2 >= bb.y1 && bb.y2 >= grown.y1)
        sl = Math.max(screenRun(screenPaths.get(a.id)!, screenPaths.get(b.id)!, LANE_SCREEN_DIST), screenRun(screenPaths.get(b.id)!, screenPaths.get(a.id)!, LANE_SCREEN_DIST))
      if (wl > LANE_WORLD_LEN)
        add('coincident-pipes', 'minor', `Pipes ${pipeName(a)} and ${pipeName(b)} share a lane for ${wl.toFixed(1)} units`, [a.id, b.id])
      else if (sl > LANE_SCREEN_LEN)
        add('coincident-pipes', 'minor', `Pipes ${pipeName(a)} and ${pipeName(b)} overlap on screen for ${Math.round(sl)}px from the default view`, [a.id, b.id])
    }

  for (const pipe of pipes) {
    const c = model.connections[pipe.id]
    const name = c?.name ? `${q(c.name)} (${pipe.id})` : pipe.id
    const { from, to } = pipe.ends
    const remote = (side: 'from' | 'to') => (c ? endpointLabel(model, c[side]) : (pipe.ends[side] as { remoteLabel: string }).remoteLabel)
    for (const side of ['from', 'to'] as const) {
      const e = pipe.ends[side]
      if (e.kind === 'loose') add('loose-end', 'info', `${name} has a loose ${side} end at [${e.position.join(', ')}]; it attaches when a component is placed there`, [pipe.id])
    }
    if (from.kind === 'boundary' || to.kind === 'boundary') {
      const other = from.kind === 'boundary' ? 'to' : 'from'
      add('boundary-end', 'info', `${name} attaches to this container's boundary (other end: ${remote(other)}); retarget the ${other === 'to' ? 'from' : 'to'} end to a child here to refine it`, [pipe.id])
    } else
      for (const side of ['from', 'to'] as const)
        if (pipe.ends[side].kind === 'external') add('external-strand', 'info', `${name} ${side === 'to' ? 'continues toward' : 'arrives from'} ${remote(side)}`, [pipe.id])
  }
  if (!kids.length) add('empty-world', 'info', 'This level has no components yet', [])

  const name = worldName(model, world)
  // Text appears only on hover or selection, so label collisions aren't part of the resting view.
  for (let i = obs.length - 1; i >= 0; i--) if (obs[i].code.startsWith('label')) obs.splice(i, 1)
  const warnings = obs.filter((o) => o.severity === 'warning')
  const minor = obs.filter((o) => o.severity === 'minor')
  const infos = obs.filter((o) => o.severity === 'info')
  function orientation(): string {
    const f = [pose.target[0] - pose.position[0], pose.target[1] - pose.position[1], pose.target[2] - pose.position[2]]
    const fl = Math.hypot(f[0], f[1], f[2]) || 1
    const fn = f.map((v) => v / fl)
    const r = [-fn[2], 0, fn[0]]
    const axisName = (v: number[]) => {
      const a = [0, 1, 2].reduce((b, i) => (Math.abs(v[i]) > Math.abs(v[b]) ? i : b), 0)
      return `${v[a] >= 0 ? '+' : '-'}${'xyz'[a]}`
    }
    const toward = [-fn[0], 0, -fn[2]]
    return `On screen, ${axisName(r)} points right, +y points up, and ${axisName(toward)} points toward the viewer; things further from the viewer or lower can be hidden behind things in front of them.`
  }
  const lines = [
    `Layout report for ${world === ROOT ? 'project top level' : 'inside ' + q(name)} from the default ${width}x${height} camera`,
    `In frame: ${inFrame.length}/${kids.length} components; ${pipes.length} visible connection${pipes.length === 1 ? '' : 's'}`,
  ]
  if (errors.length) lines.push(`Model errors (${errors.length}):`, ...errors.slice(0, 10).map((e) => `- ${e.message}`))
  lines.push(warnings.length ? `Warnings (${warnings.length}). ${orientation()}` : 'No layout warnings.')
  lines.push(...warnings.slice(0, 40).map((o) => `- ${o.message}`))
  if (warnings.length > 40) lines.push(`- … and ${warnings.length - 40} more`)
  if (minor.length) {
    lines.push(`Optional (${minor.length}), fine to leave:`)
    lines.push(...minor.slice(0, 10).map((o) => `- ${o.message}`))
    if (minor.length > 10) lines.push(`- … and ${minor.length - 10} more`)
  }
  if (infos.length) {
    lines.push(`Info (${infos.length}):`)
    lines.push(...infos.slice(0, 20).map((o) => `- ${o.message}`))
    if (infos.length > 20) lines.push(`- … and ${infos.length - 20} more`)
  }

  return { world, worldName: name, camera: pose, viewport: { width, height }, inFrame, errors, observations: obs, summary: lines.join('\n') }
}
