// Kept out of component modules so Vite fast refresh keeps working.
import * as THREE from 'three'
import type { Connection, Vec3 } from '../../shared/model'
import type { RoutedPipe } from '../../shared/routing'

export function buildCurve(points: Vec3[], radius = 0.45): THREE.CurvePath<THREE.Vector3> {
  const pts = points.map((p) => new THREE.Vector3(...p))
  const path = new THREE.CurvePath<THREE.Vector3>()
  if (pts.length < 2) {
    path.add(new THREE.LineCurve3(pts[0] ?? new THREE.Vector3(), (pts[0] ?? new THREE.Vector3()).clone().add(new THREE.Vector3(0.01, 0, 0))))
    return path
  }
  let cursor = pts[0].clone()
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]
    const cur = pts[i]
    const next = pts[i + 1]
    const inDir = cur.clone().sub(prev)
    const outDir = next.clone().sub(cur)
    const r = Math.min(radius, inDir.length() / 2, outDir.length() / 2)
    const a = cur.clone().sub(inDir.normalize().multiplyScalar(r))
    const b = cur.clone().add(outDir.normalize().multiplyScalar(r))
    if (cursor.distanceTo(a) > 1e-4) path.add(new THREE.LineCurve3(cursor, a))
    path.add(new THREE.QuadraticBezierCurve3(a, cur.clone(), b))
    cursor = b
  }
  const last = pts[pts.length - 1]
  if (cursor.distanceTo(last) > 1e-4) path.add(new THREE.LineCurve3(cursor, last))
  return path
}

export interface PipeVisual {
  radius: number
  speed: number
  spacing: number
  pulse: number
  dir: number
  rr: number
  rrIdx: number
  phase: number
}

export function pipeVisual(conn: Connection, inWorldLength: number): PipeVisual {
  const t = conn.traffic ?? {}
  const radius = { low: 0.05, medium: 0.08, high: 0.14 }[t.thickness ?? 'medium']
  const spacing = { low: 7, medium: 3.4, high: 1.2 }[t.frequency ?? 'medium']
  const transit = { low: 4.5, medium: 2.6, high: 1.4 }[t.speed ?? 'medium']
  const speed = Math.max(0.8, Math.min(12, Math.max(inWorldLength, 4) / transit))
  const pulse = t.frequency === undefined ? 0.6 : 1
  const dir = conn.direction === 'forward' ? 1 : conn.direction === 'backward' ? 2 : conn.direction === 'both' ? 3 : 0
  return { radius, speed, spacing, pulse, dir, rr: 1, rrIdx: 0, phase: 0 }
}

export function plugPipePoints(route: RoutedPipe): Vec3[] {
  const pts = route.points.map((p) => [...p] as Vec3)
  const inward = (end: Vec3, next: Vec3): Vec3 => {
    const d = [end[0] - next[0], end[1] - next[1], end[2] - next[2]]
    const l = Math.hypot(d[0], d[1], d[2]) || 1
    return [end[0] + (d[0] / l) * 0.5, end[1] + (d[1] / l) * 0.5, end[2] + (d[2] / l) * 0.5]
  }
  if (route.ends.from.kind === 'component' && pts.length > 1) pts[0] = inward(pts[0], pts[1])
  if (route.ends.to.kind === 'component' && pts.length > 1) pts[pts.length - 1] = inward(pts[pts.length - 1], pts[pts.length - 2])
  return pts
}
