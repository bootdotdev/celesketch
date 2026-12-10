import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PipeVisual } from './pipeStyle'

// Face values supply graphic shading even on unlit maps.
function packetGeometry(armored: boolean) {
  const parts: THREE.BufferGeometry[] = []
  function part(geometry: THREE.BufferGeometry, x: number, y: number, z: number, light: number) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    g.translate(x, y, z)
    const n = g.getAttribute('normal')
    const colors = new Float32Array(n.count * 3)
    for (let i = 0; i < n.count; i++) {
      const value = light * (0.76 + n.getY(i) * 0.2 + n.getX(i) * 0.08)
      colors.fill(value, i * 3, i * 3 + 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    parts.push(g)
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, light: number) {
    part(new THREE.BoxGeometry(w, h, d), x, y, z, light)
  }
  if (armored) {
    const stern = [-1.69, 0.46, 0.60] as const
    const roof = [-1.35, 0.83, 0.56] as const
    const bridge = [0.36, 0.83, 0.51] as const
    const windshield = [1.05, 0.18, 0.44] as const
    const deck = [1.44, 0.18, 0.40] as const
    const nose = [2.03, -0.39, 0.28] as const
    const keel = [0.76, -0.72, 0.62] as const
    const heel = [-1.19, -0.72, 0.68] as const
    type Station = readonly [number, number, number]
    const axis = new THREE.Vector3(1, 0, 0)
    function rail(a: Station, b: Station, side: number, gauge: number, light: number) {
      const start = new THREE.Vector3(a[0], a[1], side * a[2])
      const end = new THREE.Vector3(b[0], b[1], side * b[2])
      const direction = end.clone().sub(start)
      const beam = new THREE.BoxGeometry(direction.length() + gauge * 0.35, gauge, gauge)
      beam.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(axis, direction.normalize()))
      const center = start.lerp(end, 0.5)
      part(beam, center.x, center.y, center.z, light)
    }
    const outline = [stern, roof, bridge, windshield, deck, nose, keel, heel, stern]
    for (const side of [-1, 1]) {
      for (let i = 1; i < outline.length; i++) rail(outline[i - 1], outline[i], side, 0.18, 1.58)
      rail(bridge, keel, side, 0.15, 1.03)
    }
    for (const [x, y, halfWidth] of [roof, bridge, nose, heel, keel]) {
      box(x, y, 0, 0.16, 0.16, halfWidth * 2, 1.20)
    }
  } else {
    const runs = [
      [-0.62, 0.65, -0.46, 1.76, 1.75],
      [0.87, 0.65, -0.46, 0.30, 1.10],
      [0.44, 0.21, 0.32, 2.16, 2.10],
      [-1.35, 0.21, 0.32, 0.38, 1.25],
      [-0.89, -0.24, -0.20, 1.32, 1.30],
      [0.66, -0.24, -0.20, 0.62, 1.85],
      [0.12, -0.63, 0.53, 1.40, 1.30],
    ]
    for (const [x, y, z, width, light] of runs) {
      box(x, y, z, width, 0.18, 0.27, light)
    }
  }
  return mergeGeometries(parts)!
}

const ship = packetGeometry(true)
const glitch = packetGeometry(false)
const packetMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })
const noRaycast = () => {}
const reverse = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)
const { smoothstep, euclideanModulo } = THREE.MathUtils

interface Props {
  curve: THREE.Curve<THREE.Vector3>
  tube: THREE.TubeGeometry
  length: number
  visual: PipeVisual
  encrypted: boolean
  fromColor: string
  toColor: string
  level: number
  fadeFrom: boolean
  fadeTo: boolean
  softFrom?: boolean
  softTo?: boolean
}

export function SolidPackets(p: Props) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const { curve, tube, length, visual } = p
  const perLane = Math.ceil(length / visual.spacing)
  const count = perLane * (visual.dir === 3 ? 2 : 1)
  const from = useMemo(() => new THREE.Color(p.fromColor), [p.fromColor])
  const to = useMemo(() => new THREE.Color(p.toColor), [p.toColor])
  const scratch = useMemo(() => ({ transform: new THREE.Object3D(), tint: new THREE.Color() }), [])
  const bounds = useMemo(() => {
    tube.computeBoundingSphere()
    const sphere = tube.boundingSphere!.clone()
    sphere.radius += 3 * (0.069 + visual.radius * 0.64)
    return sphere
  }, [tube, visual.radius])
  // Parallel transport keeps the units upright on level routes and avoids flips at vertical bends.
  const frames = useMemo(() => {
    const up = new THREE.Vector3(0, 1, 0)
    if (Math.abs(tube.tangents[0].y) > 0.99) up.set(0, 0, 1)
    const side = new THREE.Vector3()
    const basis = new THREE.Matrix4()
    const transport = new THREE.Quaternion()
    return tube.tangents.map((axis, i) => {
      if (i) up.applyQuaternion(transport.setFromUnitVectors(tube.tangents[i - 1], axis))
      side.crossVectors(axis, up).normalize()
      up.crossVectors(side, axis)
      return { position: curve.getPointAt(i / (tube.tangents.length - 1)), rotation: new THREE.Quaternion().setFromRotationMatrix(basis.makeBasis(axis, up, side)) }
    })
  }, [curve, tube])

  useFrame(({ clock }) => {
    const batch = mesh.current
    if (!batch) return
    const { transform, tint } = scratch
    const t = clock.elapsedTime
    const shift = visual.dir === 0 ? 0 : t * visual.speed
    const idle = visual.dir === 0 ? 0.88 + 0.12 * Math.sin(t * 1.4) : 1
    let visible = 0
    const offset = euclideanModulo(shift / visual.spacing - visual.phase, 1)
    const returnOffset = (offset + 0.41) % 1
    for (let i = 0; i < count; i++) {
      const backward = visual.dir === 2 || i >= perLane
      const phase = i >= perLane ? returnOffset : offset
      const travel = visual.dir === 0 && length < visual.spacing ? length / 2 : ((i % perLane) + phase) * visual.spacing
      if (travel >= length) continue
      const d = backward ? length - travel : travel
      const fraction = d / length
      const f = fraction * (frames.length - 1)
      const a = Math.floor(f)
      const b = Math.min(a + 1, frames.length - 1)
      transform.position.lerpVectors(frames[a].position, frames[b].position, f - a)
      transform.quaternion.slerpQuaternions(frames[a].rotation, frames[b].rotation, f - a)
      if (backward) transform.quaternion.multiply(reverse)
      const end = length - d
      const fade = smoothstep(d, 0, p.softFrom ? 1.1 : 0.2) * smoothstep(end, 0, p.softTo ? 1.1 : 0.2)
        * (p.fadeFrom ? smoothstep(d, 0, 11) ** 1.6 : 1) * (p.fadeTo ? smoothstep(end, 0, 11) ** 1.6 : 1)
      transform.scale.setScalar((0.069 + visual.radius * 0.64) * Math.sqrt(fade))
      transform.updateMatrix()
      tint.copy(from).lerp(to, fraction).multiplyScalar(fade * p.level * visual.pulse * idle)
      batch.setMatrixAt(visible, transform.matrix)
      batch.setColorAt(visible++, tint)
    }
    batch.count = p.level > 0 ? visible : 0
    batch.instanceMatrix.needsUpdate = true
    if (batch.instanceColor) batch.instanceColor.needsUpdate = true
  })
  return <instancedMesh key={count} ref={mesh} args={[p.encrypted ? ship : glitch, packetMaterial, count]}
    boundingSphere={bounds} raycast={noRaycast} />
}
