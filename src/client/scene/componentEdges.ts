import * as THREE from 'three'
import { attribute, dot, max, mix, positionViewDirection, smoothstep, transformNormalToView, varying } from 'three/tsl'

function facing(attributeName: string) {
  return dot(transformNormalToView(attribute(attributeName, 'vec3')).normalize(), positionViewDirection)
}
export const edgeVisibility = varying(mix(0.14, 1, smoothstep(-0.18, 0.06, max(facing('faceA'), facing('faceB')))))

interface Edge {
  a: THREE.Vector3
  b: THREE.Vector3
  faceA: THREE.Vector3
  faceB?: THREE.Vector3
}

export function litEdges(geometry: THREE.BufferGeometry, threshold: number) {
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  // Extrusions and boxes often repeat a position for each face's UVs or normals.
  const points: THREE.Vector3[] = []
  const keys: string[] = []
  for (let i = 0; i < position.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(position, i)
    points.push(p)
    keys.push([p.x, p.y, p.z].map(n => Math.round(n * 1e5)).join(','))
  }
  const edges = new Map<string, Edge>()
  const normal = new THREE.Vector3()
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const ids = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2]
    THREE.Triangle.getNormal(points[ids[0]], points[ids[1]], points[ids[2]], normal)
    if (!normal.lengthSq()) continue
    for (let j = 0; j < 3; j++) {
      const a = ids[j], b = ids[(j + 1) % 3]
      const k = keys[a] < keys[b] ? keys[a] + '/' + keys[b] : keys[b] + '/' + keys[a]
      const edge = edges.get(k)
      if (edge) edge.faceB = normal.clone()
      else edges.set(k, { a: points[a], b: points[b], faceA: normal.clone() })
    }
  }

  const size = new THREE.Box3().setFromPoints(points).getSize(new THREE.Vector3())
  const cap = Math.max(size.x, size.y, size.z) * 0.09
  const cutoff = Math.cos(THREE.MathUtils.degToRad(threshold))
  const positions: number[] = [], colors: number[] = [], facesA: number[] = [], facesB: number[] = []
  const p = new THREE.Vector3()
  for (const { a, b, faceA, faceB } of edges.values()) {
    if (faceB && faceA.dot(faceB) > cutoff) continue
    const other = faceB ?? faceA.clone().negate()
    const vertex = (t: number, intensity: number) => {
      p.lerpVectors(a, b, t)
      positions.push(p.x, p.y, p.z)
      colors.push(intensity, intensity, intensity)
      facesA.push(faceA.x, faceA.y, faceA.z)
      facesB.push(other.x, other.y, other.z)
    }
    const length = a.distanceTo(b)
    // Short chords on round rims stay continuous. Only long runs get a corner highlight.
    if (length > cap * 2) {
      const t = cap / length
      vertex(0, 2.8); vertex(t, 0.95)
      vertex(t, 0.95); vertex(1 - t, 0.95)
      vertex(1 - t, 0.95); vertex(1, 2.8)
    } else {
      vertex(0, 1.15); vertex(1, 1.15)
    }
  }
  const result = new THREE.BufferGeometry()
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  result.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  result.setAttribute('faceA', new THREE.Float32BufferAttribute(facesA, 3))
  result.setAttribute('faceB', new THREE.Float32BufferAttribute(facesB, 3))
  return result
}
