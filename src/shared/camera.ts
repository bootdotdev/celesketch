import { boundsOf, boxCenter, cellCenter, UNIT, type Box } from './catalog'
import { routeWorld, worldBounds, type RoutedPipe } from './routing'
import { childrenOf, ROOT, type Model, type Vec3 } from './model'

export interface CameraPose {
  position: Vec3
  target: Vec3
  fov: number
}

export const DEFAULT_FOV = 42
const VIEW_DIR: Vec3 = (() => {
  const v: Vec3 = [0.62, 0.68, 0.95]
  const l = Math.hypot(...v)
  return [v[0] / l, v[1] / l, v[2] / l]
})()

function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/** Looks at `center` from far enough away that all of `b` is in view. */
export function fitBox(b: Box, aspect = 16 / 9, fov = DEFAULT_FOV, dir: Vec3 = VIEW_DIR, center: Vec3 = boxCenter(b)): CameraPose {
  const c = center
  const t = Math.tan(((fov * Math.PI) / 180) / 2)
  // portrait screens need more room at the sides for labels
  const margin = aspect < 0.9 ? 0.82 : 0.92
  const fwd: Vec3 = [-dir[0], -dir[1], -dir[2]]
  const up0: Vec3 = [0, 1, 0]
  const cross = (a: Vec3, b2: Vec3): Vec3 => [a[1] * b2[2] - a[2] * b2[1], a[2] * b2[0] - a[0] * b2[2], a[0] * b2[1] - a[1] * b2[0]]
  const norm = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1
    return [v[0] / l, v[1] / l, v[2] / l]
  }
  const right = norm(cross(fwd, up0))
  const up = cross(right, fwd)
  const corners: Vec3[] = []
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) corners.push([x - c[0], y - c[1], z - c[2]])
  let dist = 4
  for (const p of corners) {
    const px = p[0] * right[0] + p[1] * right[1] + p[2] * right[2]
    const py = p[0] * up[0] + p[1] * up[1] + p[2] * up[2]
    const pz = p[0] * fwd[0] + p[1] * fwd[1] + p[2] * fwd[2]
    dist = Math.max(dist, Math.abs(px) / (t * aspect * margin) - pz, Math.abs(py) / (t * margin) - pz)
  }
  dist = Math.max(dist, 6)
  // Nudge the view up a little so content sits slightly below center, clear of top chrome
  // (title bar and breadcrumbs).
  const lift = t * dist * 0.03
  const tc: Vec3 = [c[0] + up[0] * lift, c[1] + up[1] * lift, c[2] + up[2] * lift]
  return { position: [tc[0] + dir[0] * dist, tc[1] + dir[1] * dist, tc[2] + dir[2] * dist], target: tc, fov }
}

export function defaultCamera(m: Model, world: string | null, aspect = 16 / 9, routes = routeWorld(m, world)): CameraPose {
  const b = worldBounds(m, world)
  const min = [...b.min] as Vec3
  const max = [...b.max] as Vec3
  // Strands entering from outside get only a small allowance, so the interior's own
  // components stay the subject of the shot.
  const ALLOW = 3
  const lo = [b.min[0] - ALLOW, b.min[1] - ALLOW, b.min[2] - ALLOW]
  const hi = [b.max[0] + ALLOW, b.max[1] + ALLOW, b.max[2] + ALLOW]
  for (const r of routes) {
    if (r.outside) {
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], r.outside.center[a] - UNIT)
        max[a] = Math.max(max[a], r.outside.center[a] + UNIT)
      }
    }
    const pts = r.points.slice(r.fadeFrom ? 1 : 0, r.fadeTo ? r.points.length - 1 : r.points.length)
    for (const p of [...pts, r.labelAnchor])
      for (let a = 0; a < 3; a++) {
        const v = Math.max(lo[a], Math.min(hi[a], p[a]))
        min[a] = Math.min(min[a], v - 0.6)
        max[a] = Math.max(max[a], v + 0.6)
      }
  }
  const box = { min, max }
  // Inside a component the shell box stays in the middle of the view; what connects from outside
  // only pushes the camera back.
  const center = world === ROOT ? undefined : boxCenter(b)
  if (aspect >= 0.9) return fitBox(box, aspect, DEFAULT_FOV, VIEW_DIR, center)
  const centers = childrenOf(m, world).map((c) => cellCenter(c.position))
  const separated = (dirV: Vec3) => {
    const f: Vec3 = [-dirV[0], -dirV[1], -dirV[2]]
    const r = norm([f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0])
    const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
    const pts = centers.map((p) => [p[0] * r[0] + p[1] * r[1] + p[2] * r[2], p[0] * u[0] + p[1] * u[1] + p[2] * u[2]])
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) < UNIT * 1.15) return false
    return true
  }
  let best = fitBox(box, aspect, DEFAULT_FOV, VIEW_DIR, center)
  const bestDist = (p: CameraPose) => Math.hypot(p.position[0] - p.target[0], p.position[1] - p.target[1], p.position[2] - p.target[2])
  for (const az of [-0.35, -0.18, 0.18, 0.35])
    for (const elev of [0.68, 0.95, 1.25]) {
      const c = Math.cos(az)
      const sn = Math.sin(az)
      const d: Vec3 = [VIEW_DIR[0] * c + VIEW_DIR[2] * sn, elev, -VIEW_DIR[0] * sn + VIEW_DIR[2] * c]
      const dn = norm(d)
      if (!separated(dn)) continue
      const cand = fitBox(box, aspect, DEFAULT_FOV, dn, center)
      if (bestDist(cand) < bestDist(best) * 0.92) best = cand
    }
  return best
}

export interface FitMargins {
  xMin: number
  xMax: number
  yMin: number
  yMax: number
}

function centerAxisOffset(vals: number[], ws: number[], dist: number, tScale: number, lo: number, hi: number, targetMid: number): number {
  let a = lo
  let b = hi
  if (a >= b) return (a + b) / 2
  for (let iter = 0; iter < 24; iter++) {
    const mid = (a + b) / 2
    let mn = Infinity
    let mx = -Infinity
    for (let i = 0; i < vals.length; i++) {
      const ndc = (vals[i] - mid) / ((ws[i] + dist) * tScale)
      if (ndc < mn) mn = ndc
      if (ndc > mx) mx = ndc
    }
    if ((mn + mx) / 2 > targetMid) a = mid
    else b = mid
  }
  return (a + b) / 2
}

export function fitProjected(
  points: Vec3[],
  aspect: number,
  margins: FitMargins = { xMin: -0.88, xMax: 0.88, yMin: -0.86, yMax: 0.86 },
  fov = DEFAULT_FOV,
  dir: Vec3 = VIEW_DIR,
): CameraPose {
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const p of points) {
    for (let a = 0; a < 3; a++) {
      if (p[a] < min[a]) min[a] = p[a]
      if (p[a] > max[a]) max[a] = p[a]
    }
  }
  const origin: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]
  const d = norm(dir)
  const fwd: Vec3 = [-d[0], -d[1], -d[2]]
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const right = norm(cross(fwd, [0, 1, 0]))
  const up = cross(right, fwd)

  const ty = Math.tan(((fov * Math.PI) / 180) / 2)
  const tx = ty * aspect
  const us: number[] = []
  const vs: number[] = []
  const ws: number[] = []
  let ax = -Infinity
  let bx = Infinity
  let ay = -Infinity
  let by = Infinity
  let minW = Infinity
  for (const p of points) {
    const dx = p[0] - origin[0]
    const dy = p[1] - origin[1]
    const dz = p[2] - origin[2]
    const u = dx * right[0] + dy * right[1] + dz * right[2]
    const v = dx * up[0] + dy * up[1] + dz * up[2]
    const w = dx * fwd[0] + dy * fwd[1] + dz * fwd[2]
    us.push(u)
    vs.push(v)
    ws.push(w)
    ax = Math.max(ax, u - margins.xMax * tx * w)
    bx = Math.min(bx, u - margins.xMin * tx * w)
    ay = Math.max(ay, v - margins.yMax * ty * w)
    by = Math.min(by, v - margins.yMin * ty * w)
    if (w < minW) minW = w
  }

  const distX = (ax - bx) / ((margins.xMax - margins.xMin) * tx)
  const distY = (ay - by) / ((margins.yMax - margins.yMin) * ty)
  const dist = Math.max(distX, distY, -minW + 2, 4.5)

  const cx = centerAxisOffset(us, ws, dist, tx, ax - margins.xMax * tx * dist, bx - margins.xMin * tx * dist, (margins.xMin + margins.xMax) / 2)
  const cy = centerAxisOffset(vs, ws, dist, ty, ay - margins.yMax * ty * dist, by - margins.yMin * ty * dist, (margins.yMin + margins.yMax) / 2)

  const target: Vec3 = [origin[0] + right[0] * cx + up[0] * cy, origin[1] + right[1] * cx + up[1] * cy, origin[2] + right[2] * cx + up[2] * cy]
  return {
    position: [target[0] + d[0] * dist, target[1] + d[1] * dist, target[2] + d[2] * dist],
    target,
    fov,
  }
}

export function cardCamera(
  m: Model,
  routes: RoutedPipe[],
  aspect: number,
  margins: FitMargins = { xMin: -0.9, xMax: 0.9, yMin: -0.67, yMax: 0.85 },
): CameraPose {
  const points: Vec3[] = []
  const addBox = (b: Box, pad = 0) => {
    for (const x of [b.min[0] - pad, b.max[0] + pad])
      for (const y of [b.min[1] - pad, b.max[1] + pad])
        for (const z of [b.min[2] - pad, b.max[2] + pad])
          points.push([x, y, z])
  }
  for (const c of childrenOf(m, ROOT)) addBox(boundsOf(c), 0.08)
  for (const c of Object.values(m.connections))
    for (const e of [c.from, c.to])
      if (e && 'parent' in e && e.parent === ROOT && Array.isArray(e.position)) {
        const p = cellCenter(e.position)
        addBox({ min: [p[0] - 0.35, p[1] - 0.35, p[2] - 0.35], max: [p[0] + 0.35, p[1] + 0.35, p[2] + 0.35] })
      }
  for (const r of routes) {
    const pts = r.points.slice(r.fadeFrom ? 1 : 0, r.fadeTo ? r.points.length - 1 : r.points.length)
    for (const p of pts) {
      const pad = 0.3
      points.push(
        [p[0] - pad, p[1], p[2]],
        [p[0] + pad, p[1], p[2]],
        [p[0], p[1] - pad, p[2]],
        [p[0], p[1] + pad, p[2]],
        [p[0], p[1], p[2] - pad],
        [p[0], p[1], p[2] + pad],
      )
    }
  }
  if (!points.length) return defaultCamera(m, ROOT, aspect)
  return fitProjected(points, aspect, margins)
}
