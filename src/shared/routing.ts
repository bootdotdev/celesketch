import { boundsOf, boxCenter, CELL, cellCenter, GRID_PADDING, UNIT, type Box } from './catalog'
import { childrenOf, isAttached, type Model, type Vec3 } from './model'
import { projectWorld, type ProjectedConnection, type ProjectedEnd } from './projection'

export interface OutsideComponent {
  id: string
  center: Vec3
  axis: number
  sign: number
}

export interface RoutedPipe {
  outside?: OutsideComponent
  id: string
  points: Vec3[]
  fadeFrom: boolean
  fadeTo: boolean
  ends: { from: ProjectedEnd; to: ProjectedEnd }
  labelAnchor: Vec3
  sockets: { side: 'from' | 'to'; kind: 'loose' | 'boundary'; point: Vec3 }[]
  length: number
}

// Lattice spacing is CELL / 4 on every axis so every
// cell center and every corridor midpoint between adjacent cubes sits on an exact plane.
const BASE_R: Vec3 = [CELL / 4, CELL / 4, CELL / 4]
const MAX_NODES = 400_000 // coarsen the lattice beyond this so huge worlds can't exhaust memory
const OBSTACLE_PAD = 0.16
const TURN_COST = 1.2
const VERTICAL_COST = 1.15
const CONGESTION_COST = 1.2
const AETHER_LENGTH = 9
const EDGE_PAD = 2 // matches the interior shell drawn by the client, so boundary sockets sit on it

export function worldBounds(m: Model, world: string | null): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  const add = (b: Box) => {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], b.min[a])
      max[a] = Math.max(max[a], b.max[a])
    }
  }
  for (const k of childrenOf(m, world)) add(boundsOf(k))
  for (const c of Object.values(m.connections))
    for (const e of [c.from, c.to]) if (e && 'parent' in e && e.parent === world && Array.isArray(e.position)) add(boundsOf({ position: e.position }))
  if (!Number.isFinite(min[0])) return { min: [-4, -1, -4], max: [4, 1, 4] }
  return { min, max }
}

class Heap {
  private k: number[] = []
  private v: number[] = []
  get size() {
    return this.k.length
  }
  push(key: number, val: number) {
    const k = this.k
    const v = this.v
    k.push(key)
    v.push(val)
    let i = k.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (k[p] <= k[i]) break
      ;[k[p], k[i]] = [k[i], k[p]]
      ;[v[p], v[i]] = [v[i], v[p]]
      i = p
    }
  }
  pop(): number {
    const k = this.k
    const v = this.v
    const top = v[0]
    const lk = k.pop()!
    const lv = v.pop()!
    if (k.length) {
      k[0] = lk
      v[0] = lv
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let s = i
        if (l < k.length && k[l] < k[s]) s = l
        if (r < k.length && k[r] < k[s]) s = r
        if (s === i) break
        ;[k[s], k[i]] = [k[i], k[s]]
        ;[v[s], v[i]] = [v[i], v[s]]
        i = s
      }
    }
    return top
  }
  clear() {
    this.k.length = 0
    this.v.length = 0
  }
}

function pathLength(pts: Vec3[]): number {
  let l = 0
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])
  return l
}

function pointAlong(pts: Vec3[], t: number): Vec3 {
  const total = pathLength(pts)
  let target = total * t
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    if (l >= target && l > 0) {
      const f = target / l
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
    }
    target -= l
  }
  return pts[pts.length - 1]
}

function simplify(pts: Vec3[]): Vec3[] {
  const out: Vec3[] = []
  for (const p of pts) {
    if (out.length && Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1], p[2] - out[out.length - 1][2]) < 1e-4) continue
    if (out.length >= 2) {
      const a = out[out.length - 2]
      const b = out[out.length - 1]
      const d1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const d2 = [p[0] - b[0], p[1] - b[1], p[2] - b[2]]
      const cross = Math.hypot(d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0])
      const dot = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]
      if (cross < 1e-6 && dot > 0) {
        out[out.length - 1] = p
        continue
      }
    }
    out.push(p)
  }
  return out
}

interface Candidate {
  node: number
  cost: number
  face: Vec3
  stub: Vec3
}

type Spec = { kind: 'box'; box: Box; outside?: OutsideComponent } | { kind: 'point'; point: Vec3 }

export function routeWorld(m: Model, world: string | null, projected?: ProjectedConnection[]): RoutedPipe[] {
  const conns = projected ?? projectWorld(m, world)
  if (!conns.length) return []
  const kids = childrenOf(m, world)
  const boxes = new Map(kids.map((k) => [k.id, boundsOf(k)]))
  const wb = worldBounds(m, world)
  const center = boxCenter(wb)
  const half3: Vec3 = [(wb.max[0] - wb.min[0]) / 2 + EDGE_PAD, (wb.max[1] - wb.min[1]) / 2 + 2, (wb.max[2] - wb.min[2]) / 2 + EDGE_PAD]
  const exitDist = (dir: Vec3) => Math.min(...[0, 1, 2].map((a) => (Math.abs(dir[a]) > 1e-6 ? half3[a] / Math.abs(dir[a]) : Infinity)))

  const buckets = new Map<string, number>()
  const slotOf = new Map<string, number>()
  for (const pc of conns)
    for (const side of ['from', 'to'] as const) {
      const e = pc[side]
      if (e.kind !== 'external' && e.kind !== 'boundary') continue
      let key = 'boundary'
      if (e.kind === 'external') {
        let az = Math.round(Math.atan2(e.dir[2], e.dir[0]) / (Math.PI / 12))
        if (az === -12) az = 12 // -π and +π are the same direction
        const el = Math.round(Math.asin(Math.max(-1, Math.min(1, e.dir[1]))) / (Math.PI / 6))
        key = `${az}|${el}`
      }
      const i = buckets.get(key) ?? 0
      buckets.set(key, i + 1)
      slotOf.set(pc.conn.id + side, i)
    }
  const laneOffset = (slot: number | undefined) => (slot ? (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * (BASE_R[0] * 2) : 0)

  const localPos = (pc: ProjectedConnection): Vec3 => {
    for (const e of [pc.from, pc.to]) {
      if (e.kind === 'component' && boxes.get(e.id)) return boxCenter(boxes.get(e.id)!) as Vec3
      if (e.kind === 'loose') return cellCenter(e.position)
    }
    return center as Vec3
  }
  const edgePoint = (dir: Vec3, slot: number | undefined, local: Vec3): Vec3 => {
    const off = laneOffset(slot)
    if (Math.abs(dir[1]) > 0.7) {
      const y = center[1] + Math.sign(dir[1]) * half3[1]
      return [local[0] + off, y, local[2]]
    }
    const h = Math.hypot(dir[0], dir[2]) || 1
    const flat: Vec3 = [dir[0] / h, 0, dir[2] / h]
    const r = exitDist(flat)
    return [center[0] + flat[0] * r - flat[2] * off, local[1], center[2] + flat[2] * r + flat[0] * off]
  }
  const dirToward = (other: ProjectedEnd): Vec3 => {
    if (other.kind === 'external') return other.dir
    let p: Vec3 | undefined
    if (other.kind === 'component' && boxes.get(other.id)) p = boxCenter(boxes.get(other.id)!) as Vec3
    if (other.kind === 'loose') p = cellCenter(other.position)
    if (!p) return [-1, 0, 0]
    const l = Math.hypot(p[0] - center[0], p[2] - center[2])
    return l < 1e-3 ? [-1, 0, 0] : [(p[0] - center[0]) / l, 0, (p[2] - center[2]) / l]
  }

  const outsideById = new Map<string, OutsideComponent>()
  const occupied = new Set<string>()
  const outsideBox = (id: string, dir: Vec3): Spec => {
    let outside = outsideById.get(id)
    if (!outside) {
      const axis = [0, 1, 2].reduce((best, a) => Math.abs(dir[a]) / half3[a] > Math.abs(dir[best]) / half3[best] ? a : best)
      const sign = Math.sign(dir[axis])
      const distance = exitDist(dir)
      const cell = center.map((v, a) => Math.round((v + distance * dir[a]) / CELL)) as Vec3
      const edge = sign > 0 ? wb.max[axis] : wb.min[axis]
      cell[axis] = Math.round(edge / CELL) + sign * (GRID_PADDING[axis] + 1)
      const lateral = axis === 0 ? 2 : 0
      const initial = cell[lateral]
      for (let slot = 1; occupied.has(cell.join(',')); slot++)
        cell[lateral] = initial + (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 2
      occupied.add(cell.join(','))
      outside = { id, center: cellCenter(cell), axis, sign }
      outsideById.set(id, outside)
      boxes.set(id, boundsOf({ position: cell }))
    }
    return { kind: 'box', box: boxes.get(id)!, outside }
  }

  // Resolve every end to a box or a fixed point first, so the lattice covers them all.
  const specs: { pc: ProjectedConnection; a: Spec; b: Spec; sockets: RoutedPipe['sockets'] }[] = []
  const extent: Vec3[] = [wb.min, wb.max]
  for (const pc of conns) {
    const sockets: RoutedPipe['sockets'] = []
    const local = localPos(pc)
    const spec = (e: ProjectedEnd, other: ProjectedEnd, side: 'from' | 'to'): Spec => {
      if (e.kind === 'component') return { kind: 'box', box: boxes.get(e.id)! }
      if (e.kind === 'loose') {
        const p: Vec3 = cellCenter(e.position)
        sockets.push({ side, kind: 'loose', point: p })
        return { kind: 'point', point: p }
      }
      const endpoint = pc.conn[side]
      if (e.kind === 'external' && isAttached(endpoint)) return outsideBox(endpoint.componentId, e.dir)
      const dir = e.kind === 'external' ? e.dir : dirToward(other)
      const p = edgePoint(dir, slotOf.get(pc.conn.id + side), local)
      if (e.kind === 'boundary') sockets.push({ side, kind: 'boundary', point: p })
      return { kind: 'point', point: p }
    }
    const a = spec(pc.from, pc.to, 'from')
    const b = spec(pc.to, pc.from, 'to')
    for (const s of [a, b]) {
      if (s.kind === 'point') extent.push(s.point)
      else if (s.outside) extent.push(s.box.min, s.box.max)
    }
    specs.push({ pc, a, b, sockets })
  }

  const lo: Vec3 = [Infinity, Infinity, Infinity]
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const p of extent)
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], p[i])
      hi[i] = Math.max(hi[i], p[i])
    }
  const margin: Vec3 = [3, 2, 3]
  for (let i = 0; i < 3; i++) {
    lo[i] -= margin[i]
    hi[i] += margin[i]
  }
  const vol = (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2])
  const baseVol = BASE_R[0] * BASE_R[1] * BASE_R[2]
  const scale = Math.max(1, Math.ceil(Math.cbrt(vol / (MAX_NODES * baseVol))))
  const R: Vec3 = [BASE_R[0] * scale, BASE_R[1] * scale, BASE_R[2] * scale]
  const org: Vec3 = [Math.floor(lo[0] / R[0]) * R[0], Math.floor(lo[1] / R[1]) * R[1], Math.floor(lo[2] / R[2]) * R[2]]
  const dims = [0, 1, 2].map((i) => Math.ceil((hi[i] - org[i]) / R[i]) + 1)
  const [nx, ny, nz] = dims
  const N = nx * ny * nz
  const idx = (ix: number, iy: number, iz: number) => (iz * ny + iy) * nx + ix
  const nodeX = (n: number) => org[0] + (n % nx) * R[0]
  const nodeY = (n: number) => org[1] + (Math.floor(n / nx) % ny) * R[1]
  const nodeZ = (n: number) => org[2] + Math.floor(n / (nx * ny)) * R[2]
  const clampI = (v: number, i: number) => Math.max(0, Math.min(dims[i] - 1, v))
  const nodeAt = (p: Vec3) => idx(clampI(Math.round((p[0] - org[0]) / R[0]), 0), clampI(Math.round((p[1] - org[1]) / R[1]), 1), clampI(Math.round((p[2] - org[2]) / R[2]), 2))

  // Points are shared by reference with socket records, so they move together.
  for (const sp of specs)
    for (const e of [sp.a, sp.b])
      if (e.kind === 'point') for (let i = 0; i < 3; i++) e.point[i] = org[i] + Math.round((e.point[i] - org[i]) / R[i]) * R[i]

  const blocked = new Uint8Array(N)
  for (const box of boxes.values()) {
    const r0 = [0, 1, 2].map((a) => clampI(Math.ceil((box.min[a] - OBSTACLE_PAD - org[a]) / R[a]), a))
    const r1 = [0, 1, 2].map((a) => clampI(Math.floor((box.max[a] + OBSTACLE_PAD - org[a]) / R[a]), a))
    for (let iz = r0[2]; iz <= r1[2]; iz++) for (let iy = r0[1]; iy <= r1[1]; iy++) for (let ix = r0[0]; ix <= r1[0]; ix++) blocked[idx(ix, iy, iz)] = 1
  }

  const snap = (v: number, axis: number) => org[axis] + Math.round((v - org[axis]) / R[axis]) * R[axis]
  const candidates = (s: Spec): Candidate[] => {
    if (s.kind === 'point') {
      const n = nodeAt(s.point)
      return [{ node: n, cost: 0, face: s.point, stub: [nodeX(n), nodeY(n), nodeZ(n)] }]
    }
    const c = boxCenter(s.box)
    const half = UNIT / 2
    const out: Candidate[] = []
    // Bottom ports cost a little extra so pipes prefer to leave sideways and don't run
    // through the name label under the cube.
    for (let axis = 0; axis < 3; axis++)
      for (const sign of [-1, 1]) {
        if (s.outside && (axis !== s.outside.axis || sign !== -s.outside.sign)) continue
        const others = [0, 1, 2].filter((a) => a !== axis)
        const k = sign > 0 ? Math.ceil((c[axis] + half + OBSTACLE_PAD + 1e-3 - org[axis]) / R[axis]) : Math.floor((c[axis] - half - OBSTACLE_PAD - 1e-3 - org[axis]) / R[axis])
        const plane = org[axis] + k * R[axis]
        const seen = new Set<number>()
        for (const du of [-1, 0, 1])
          for (const dv of [-1, 0, 1]) {
            const stub: Vec3 = [0, 0, 0]
            stub[axis] = plane
            stub[others[0]] = snap(c[others[0]] + du * R[others[0]], others[0])
            stub[others[1]] = snap(c[others[1]] + dv * R[others[1]], others[1])
            if (Math.abs(stub[others[0]] - c[others[0]]) > half - 0.05 || Math.abs(stub[others[1]] - c[others[1]]) > half - 0.05) continue
            const n = nodeAt(stub)
            if (blocked[n] || seen.has(n)) continue
            seen.add(n)
            const face: Vec3 = [stub[0], stub[1], stub[2]]
            face[axis] = c[axis] + sign * half
            const lateral = Math.abs(stub[others[0]] - c[others[0]]) + Math.abs(stub[others[1]] - c[others[1]])
            out.push({ node: n, cost: lateral * 0.8 + (axis === 1 && sign < 0 ? 1.0 : 0), face, stub: [nodeX(n), nodeY(n), nodeZ(n)] })
          }
      }
    return out
  }

  const congestion = new Float32Array(N)
  const S = N * 7 // node × arrival heading (6 directions + "start")
  const gScore = new Float32Array(S)
  const prev = new Int32Array(S)
  const stamp = new Uint32Array(S) // generation stamps avoid re-clearing per pipe
  let gen = 0
  const heap = new Heap()
  const D = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ]
  const STRIDE = [1, -1, nx, -nx, nx * ny, -nx * ny]

  const tail = (p: Vec3, dir: Vec3, prev?: Vec3): Vec3 => {
    if (prev) {
      const d: Vec3 = [p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]]
      const l = Math.hypot(d[0], d[1], d[2])
      if (l > 1e-6 && (d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2]) / l > 0.3) return [p[0] + (d[0] / l) * AETHER_LENGTH, p[1] + (d[1] / l) * AETHER_LENGTH, p[2] + (d[2] / l) * AETHER_LENGTH]
    }
    const axis = [0, 1, 2].reduce((best, a) => (Math.abs(dir[a]) > Math.abs(dir[best]) ? a : best), 0)
    const out: Vec3 = [p[0], p[1], p[2]]
    out[axis] += Math.sign(dir[axis] || 1) * AETHER_LENGTH
    return out
  }
  const out: RoutedPipe[] = []
  const endKey = (e: ProjectedEnd) => (e.kind === 'component' ? e.id : e.kind === 'loose' ? e.position.join(',') : e.kind === 'external' ? 'ext' + e.remoteLabel : 'boundary')
  const pairCount = new Map<string, number>()

  for (const { pc, a, b, sockets } of specs) {
    const pk = [endKey(pc.from), endKey(pc.to)].sort().join('|')
    const pairIdx = pairCount.get(pk) ?? 0
    pairCount.set(pk, pairIdx + 1)

    let path: Vec3[]
    const extOnly = a.kind === 'point' && b.kind === 'point' && (pc.from.kind === 'boundary' || pc.to.kind === 'boundary') && (pc.from.kind === 'external' || pc.to.kind === 'external')
    if (extOnly) {
      const sock = pc.from.kind === 'boundary' ? (a as { point: Vec3 }).point : (b as { point: Vec3 }).point
      const extEnd = pc.from.kind === 'external' ? pc.from : (pc.to as Extract<ProjectedEnd, { kind: 'external' }>)
      const ox = sock[0] - center[0]
      const oz = sock[2] - center[2]
      // arrive along the outward axis (vertical when the remote is above/below) so the strand
      // stays axis-aligned and parallel strands keep their own lanes
      const ext: Vec3 =
        Math.abs(extEnd.dir[1]) > 0.7
          ? [sock[0], sock[1] + Math.sign(extEnd.dir[1]) * 1.5, sock[2]]
          : Math.abs(ox) >= Math.abs(oz)
            ? [sock[0] + Math.sign(ox || 1) * 1.5, sock[1], sock[2]]
            : [sock[0], sock[1], sock[2] + Math.sign(oz) * 1.5]
      path = pc.from.kind === 'external' ? [ext, sock] : [sock, ext]
    } else {
      const starts = candidates(a)
      const goals = candidates(b)
      const goalMap = new Map<number, Candidate>()
      for (const g of goals) goalMap.set(g.node, g)
      const target = b.kind === 'box' ? boxCenter(b.box) : b.point
      const H = (n: number) => Math.abs(nodeX(n) - target[0]) + Math.abs(nodeY(n) - target[1]) * VERTICAL_COST + Math.abs(nodeZ(n) - target[2])

      gen++
      const visit = (st: number, g: number, p: number) => {
        if (stamp[st] === gen && gScore[st] <= g) return false
        stamp[st] = gen
        gScore[st] = g
        prev[st] = p
        return true
      }
      for (const s of starts) {
        const st = s.node * 7 + 6
        if (visit(st, s.cost, -1)) heap.push(s.cost + H(s.node), st)
      }
      let found = -1
      let iterations = 0
      while (heap.size && iterations++ < 2_000_000) {
        const st = heap.pop()
        if (stamp[st] !== gen) continue
        const n = Math.floor(st / 7)
        const d = st % 7
        const g = gScore[st]
        if (goalMap.has(n)) {
          found = st
          break
        }
        const ix = n % nx
        const iy = Math.floor(n / nx) % ny
        const iz = Math.floor(n / (nx * ny))
        for (let k = 0; k < 6; k++) {
          const jx = ix + D[k][0]
          const jy = iy + D[k][1]
          const jz = iz + D[k][2]
          if (jx < 0 || jy < 0 || jz < 0 || jx >= nx || jy >= ny || jz >= nz) continue
          const nn = n + STRIDE[k]
          if (blocked[nn] && !goalMap.has(nn)) continue
          const rStep = R[k >> 1]
          const step = rStep * (k === 2 || k === 3 ? VERTICAL_COST : 1)
          const cost = step + (d !== 6 && d !== k ? TURN_COST : 0) + congestion[nn] * CONGESTION_COST * rStep
          const ns = nn * 7 + k
          if (visit(ns, g + cost, st)) heap.push(g + cost + H(nn), ns)
        }
      }
      heap.clear()

      if (found < 0) {
        const pa = a.kind === 'box' ? boxCenter(a.box) : a.point
        const pb = b.kind === 'box' ? boxCenter(b.box) : b.point
        path = [pa, pb]
      } else {
        const nodes: number[] = []
        for (let s = found; s >= 0; s = prev[s]) nodes.unshift(Math.floor(s / 7))
        for (const n of nodes) congestion[n] += 1
        const sc = starts.find((s) => s.node === nodes[0])!
        const gc = goalMap.get(nodes[nodes.length - 1])!
        path = [sc.face, ...nodes.map((n) => [nodeX(n), nodeY(n), nodeZ(n)] as Vec3), gc.face]
      }
    }

    const fadeFrom = pc.from.kind === 'external' && a.kind === 'point'
    const fadeTo = pc.to.kind === 'external' && b.kind === 'point'
    const inWorld = simplify(path)
    const baseT = fadeFrom && !fadeTo ? 0.65 : fadeTo && !fadeFrom ? 0.35 : 0.5
    const stagger = pairIdx === 0 ? 0 : (pairIdx % 2 ? 1 : -1) * Math.ceil(pairIdx / 2) * 0.3
    const anchor = pointAlong(inWorld, Math.max(0.12, Math.min(0.88, baseT + stagger)))
    let full = inWorld
    if (fadeFrom && pc.from.kind === 'external') {
      const p = full[0]
      full = [tail(p, pc.from.dir, full[1]), ...full]
    }
    if (fadeTo && pc.to.kind === 'external') {
      const p = full[full.length - 1]
      full = [...full, tail(p, pc.to.dir, full[full.length - 2])]
    }
    const externalSpec = pc.from.kind === 'external' ? a : b
    const outside = externalSpec.kind === 'box' ? externalSpec.outside : undefined
    out.push({ outside, id: pc.conn.id, points: full, fadeFrom, fadeTo, ends: { from: pc.from, to: pc.to }, labelAnchor: [anchor[0], anchor[1] + 0.3, anchor[2]], sockets, length: pathLength(full) })
  }
  return out
}

export function remoteLabelPoint(pipe: RoutedPipe, side: 'from' | 'to'): Vec3 | undefined {
  const pts = pipe.points
  if (pts.length < 2) return undefined
  const [edge, far] = side === 'from' ? [pts[1], pts[0]] : [pts[pts.length - 2], pts[pts.length - 1]]
  const t = 0.3
  return [edge[0] + (far[0] - edge[0]) * t, edge[1] + (far[1] - edge[1]) * t + 0.5, edge[2] + (far[2] - edge[2]) * t]
}
