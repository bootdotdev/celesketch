import { emissionColor } from './accentTones'
import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { EdgeLines, Spin, glowMat, tintBody, type ModelProps } from './models'

type Point = [number, number, number]

function Panel({ at, size, color }: { at: Point; size: Point; color: string }) {
  return <mesh position={at} material={tintBody(color)}>
    <boxGeometry args={size} />
    <EdgeLines color={color} />
  </mesh>
}

export function ViewModel({ color, seed }: ModelProps) {
  const loading = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (loading.current) loading.current.scale.x = 0.56 + 0.42 * Math.sin(clock.elapsedTime * 0.75 + seed)
  })
  return <group>
    <Panel at={[0, 0.5, 0]} size={[0.94, 0.72, 0.14]} color={color} />
    <Panel at={[-0.31, 0.45, 0.09]} size={[0.18, 0.44, 0.03]} color={color} />
    <Panel at={[0.12, 0.45, 0.09]} size={[0.57, 0.44, 0.03]} color={color} />
    <group ref={loading} position={[-0.415, 0.74, 0.08]}>
      <mesh position-x={0.415} material={glowMat(color)}><boxGeometry args={[0.83, 0.035, 0.02]} /></mesh>
    </group>
  </group>
}

export function ModuleModel({ color, seed }: ModelProps) {
  const cartridge = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (cartridge.current) cartridge.current.position.y = 0.045 * (1 + Math.cos(clock.elapsedTime * 0.85 + seed))
  })
  return <group>
    <group ref={cartridge}>
      <Panel at={[0, 0.55, 0]} size={[0.74, 0.68, 0.38]} color={color} />
      <Panel at={[0, 0.57, 0.2]} size={[0.52, 0.32, 0.035]} color={color} />
    </group>
    {[-0.24, -0.08, 0.08, 0.24].map(x => <mesh key={x} position={[x, 0.2, 0.115]} material={glowMat(color)}>
      <boxGeometry args={[0.07, 0.23, 0.09]} />
    </mesh>)}
  </group>
}

function octagon(radius: number) {
  return Array.from({ length: 8 }, (_, i) => {
    const angle = (i + 0.5) * Math.PI / 4
    return new THREE.Vector2(radius * Math.cos(angle), radius * Math.sin(angle))
  })
}
const chainLink = new THREE.Shape(octagon(0.282))
chainLink.holes.push(new THREE.Path(octagon(0.20).reverse()))

export function DependencyModel({ color }: ModelProps) {
  const rings = useRef<(THREE.Mesh | null)[]>([])
  useFrame(({ clock }) => {
    rings.current.forEach((ring, i) => {
      if (ring) ring.rotation.z = (i ? -0.25 : 0.22) * clock.elapsedTime
    })
  })
  return <group position-y={0.50} rotation={[0, -0.19, -0.56]}>
    {[-1, 1].map((side, i) => (
      <group key={side} position-y={side * 0.155} rotation-y={i * Math.PI / 2}>
        <mesh ref={mesh => { rings.current[i] = mesh }} position-z={-0.03}
          material={[glowMat(color, 0.66), tintBody(color, 0.30)]}>
          <extrudeGeometry args={[chainLink, { depth: 0.06, bevelEnabled: false }]} />
          <EdgeLines color={color} />
        </mesh>
      </group>
    ))}
  </group>
}

const decisionRails = new THREE.BufferGeometry().setFromPoints([
  [0, 0.46], [0, 0.34],
  [-0.35, 0.34], [0.35, 0.34],
  [-0.35, 0.34], [-0.35, 0.22],
  [0.35, 0.34], [0.35, 0.22],
].map(([x, y]) => new THREE.Vector3(x, y, 0)))

export function AlgorithmModel({ color }: ModelProps) {
  return <group>
    <Spin speed={0.22}>
      <mesh position-y={0.72} material={tintBody(color)}>
        <octahedronGeometry args={[0.26]} /><EdgeLines color={color} />
      </mesh>
    </Spin>
    <lineSegments geometry={decisionRails}>
      <lineBasicMaterial color={emissionColor(color, 3.2)} toneMapped={false} />
    </lineSegments>
    {[-1, 1].map(sign => <Panel key={sign} at={[sign * 0.35, 0.14, 0]} size={[0.25, 0.16, 0.25]} color={color} />)}
  </group>
}

function profile(points: [number, number][]) {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
}

const receiver = profile([
  [-0.19, -0.415], [0.34, -0.415], [0.45, -0.305], [0.45, 0.305], [0.34, 0.415],
  [-0.19, 0.415], [-0.19, 0.30], [0.27, 0.30], [0.31, 0.26],
  [0.31, -0.26], [0.27, -0.30], [-0.19, -0.30],
])

const requestHedron = new THREE.BufferGeometry()
requestHedron.setAttribute('position', new THREE.Float32BufferAttribute([
  0, 0.32, 0,  0, -0.22, 0,
  0.14, -0.09, 0,  0, -0.09, 0.14,  -0.14, -0.09, 0,  0, -0.09, -0.14,
], 3))
requestHedron.setIndex([
  0, 3, 2,  0, 4, 3,  0, 5, 4,  0, 2, 5,
  1, 2, 3,  1, 3, 4,  1, 4, 5,  1, 5, 2,
])
const requestFaces = requestHedron.toNonIndexed()
requestFaces.computeVertexNormals()

export function HandlerModel({ color, seed }: ModelProps) {
  const hedron = useRef<THREE.Mesh>(null)
  const indicators = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const t = (clock.elapsedTime / 6.8 + (seed % 29) / 29) % 1
    const ease = THREE.MathUtils.smootherstep
    const travel = ease(t, 0.18, 0.78) - ease(t, 0.82, 1)
    if (hedron.current) {
      hedron.current.position.x = THREE.MathUtils.lerp(-0.35, 0.105, travel)
      hedron.current.scale.setScalar(0.78 * ease(t, 0, 0.21) * (1 - ease(t, 0.54, 0.78)))
      hedron.current.rotation.y = clock.elapsedTime * 0.45 + seed
    }
    if (indicators.current) indicators.current.scale.y = 0.18 + 0.82 * travel
  })
  return <group position-y={0.49} rotation-y={0.36}>
    <mesh position-z={-0.18} material={tintBody(color, 0.28)}>
      <extrudeGeometry args={[receiver, { depth: 0.36, bevelEnabled: false }]} />
      <EdgeLines color={color} />
    </mesh>
    <group ref={indicators} position-x={0.38}>
      {[-1, 1].map(side => <mesh key={side} position-z={side * 0.18} material={glowMat(color, 1.1)}>
        <boxGeometry args={[0.03, 0.52, 0.004]} />
      </mesh>)}
    </group>
    <mesh ref={hedron} position-x={-0.35} scale={0} geometry={requestFaces} material={tintBody(color, 0.62)}>
      <EdgeLines color={color} />
    </mesh>
  </group>
}

const folderBack = profile([
  [-0.445, 0.14], [0.445, 0.14], [0.445, 0.69], [-0.035, 0.69],
  [-0.13, 0.79], [-0.39, 0.79], [-0.445, 0.735],
])
const folderCover = profile([
  [-0.445, 0], [0.445, 0], [0.445, 0.33], [0.39, 0.385],
  [0.025, 0.385], [-0.055, 0.305], [-0.445, 0.305],
])
const filePage = profile([[-0.32, 0], [0.32, 0], [0.32, 0.40], [0.23, 0.49], [-0.32, 0.49]])

export function FileSystemModel({ color, seed }: ModelProps) {
  const sheet = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (sheet.current) sheet.current.position.y = 0.325 + 0.072 * Math.sin(clock.elapsedTime * 0.71 + seed)
  })
  return <group rotation-y={0.26}>
    <mesh position-z={-0.145} material={tintBody(color, 0.22)}>
      <extrudeGeometry args={[folderBack, { depth: 0.045, bevelEnabled: false }]} />
      <EdgeLines color={color} />
    </mesh>
    <Panel at={[0, 0.165, 0]} size={[0.89, 0.05, 0.25]} color={color} />
    <mesh position={[-0.038, 0.27, -0.072]} rotation-z={0.045} material={tintBody(color, 0.32, THREE.DoubleSide)}>
      <shapeGeometry args={[filePage]} />
      <EdgeLines color={color} opacity={0.6} />
    </mesh>
    <group ref={sheet} position={[0.024, 0.325, 0.012]}>
      <mesh material={tintBody(color, 0.72, THREE.DoubleSide)}>
        <shapeGeometry args={[filePage]} />
        <EdgeLines color={color} />
      </mesh>
      {[0.33, 0.21].map((width, i) => (
        <mesh key={i} position={[-0.23 + width / 2, 0.375 - i * 0.061, 0.002]} material={glowMat(color, 0.75)}>
          <planeGeometry args={[width, 0.021]} />
        </mesh>
      ))}
    </group>
    <group position={[0, 0.15, 0.102]} rotation-x={0.25}>
      <mesh material={tintBody(color, 0.14)}>
        <extrudeGeometry args={[folderCover, { depth: 0.038, bevelEnabled: false }]} />
        <EdgeLines color={color} />
      </mesh>
      <mesh position={[-0.248, 0.195, 0.042]} material={glowMat(color, 1.05)}>
        <planeGeometry args={[0.21, 0.034]} />
      </mesh>
    </group>
  </group>
}
