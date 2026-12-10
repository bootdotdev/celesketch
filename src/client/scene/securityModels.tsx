import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { bodyMat, EdgeLines, glowMat, tintBody, type ModelProps } from './models'

function polygon(points: number[][]) {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
}

const lock = polygon([
  [-0.43, 0.11],
  [-0.35, 0.035],
  [0.35, 0.035],
  [0.43, 0.11],
  [0.43, 0.49],
  [0.36, 0.56],
  [-0.36, 0.56],
  [-0.43, 0.49],
])
const keyProfile = polygon([
  [-0.023, 0], [0.026, 0],
  [0.026, 0.234], [0.16, 0.39], [0, 0.595],
  [-0.16, 0.39], [-0.023, 0.234],
])
keyProfile.holes.push(polygon([[0, 0.297], [-0.085, 0.39], [0, 0.502], [0.085, 0.39]]))

const shackle = polygon([
  [-0.24, 0.52], [-0.24, 0.79], [-0.115, 0.93], [0.115, 0.93],
  [0.24, 0.79], [0.24, 0.52], [0.164, 0.52], [0.164, 0.76],
  [0.08, 0.855], [-0.08, 0.855], [-0.164, 0.76], [-0.164, 0.52],
])

export function Auth({ w, d, h, color }: ModelProps) {
  const key = useRef<THREE.Group>(null)
  const size = Math.min(h, w * 0.92, d * 0.93)
  useFrame(({ clock }) => {
    if (key.current) key.current.rotation.z = -Math.PI / 6 + (Math.PI / 3) * Math.cos(clock.elapsedTime)
  })
  return (
    <group scale={size} rotation-y={-0.29}>
      <mesh material={tintBody(color, 0.10)} position-z={-0.17} castShadow>
        <extrudeGeometry args={[lock, { depth: 0.29, bevelEnabled: false }]} />
        <EdgeLines color={color} />
      </mesh>
      <mesh position-z={-0.075} material={tintBody(color, 0.48)}>
        <extrudeGeometry args={[shackle, { depth: 0.11, bevelEnabled: false }]} />
        <EdgeLines color={color} />
      </mesh>
      <group position={[0, 0.298, 0.135]}>
        <mesh rotation-x={Math.PI / 2} material={bodyMat('#484848')}>
          <cylinderGeometry args={[0.112, 0.126, 0.06, 24]} />
        </mesh>
        <mesh position-z={0.031} material={glowMat(color, 0.9)}>
          <torusGeometry args={[0.091, 0.009, 8, 36]} />
        </mesh>
        <group ref={key}>
          <mesh position-z={0.031} material={tintBody(color, 0.06)}>
            <boxGeometry args={[0.14, 0.034, 0.006]} />
          </mesh>
          <mesh rotation-x={Math.PI / 2} position-y={0.014} material={glowMat(color, 0.65)}>
            <extrudeGeometry args={[keyProfile, { depth: 0.028, bevelEnabled: false }]} />
            <EdgeLines color={color} />
          </mesh>
        </group>
      </group>
    </group>
  )
}

const shield = polygon([
  [0, 0.013],
  [-0.245, 0.2],
  [-0.395, 0.38],
  [-0.454, 0.56],
  [-0.454, 0.895],
  [-0.25, 0.92],
  [0, 0.99],
  [0.25, 0.92],
  [0.454, 0.895],
  [0.454, 0.56],
  [0.395, 0.38],
  [0.245, 0.2],
])
const cells = [1, 2, 3, 4, 3].flatMap((count, row) =>
  Array.from({ length: count }, (_, column) => {
    const x = (column - (count - 1) / 2) * 0.185
    return { x, y: 0.16 + row * 0.16, z: -0.15 * x * x }
  }),
)
export function Firewall({ w, d, h, color }: ModelProps) {
  const ember = useMemo(() => new THREE.Color(color), [color])
  const hot = useMemo(() => ember.clone().lerp(new THREE.Color('white'), 0.25), [ember])
  const mats = useMemo(
    () =>
      cells.map(
        () =>
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(color).multiplyScalar(0.08),
            metalness: 0.52,
            roughness: 0.31,
            emissive: color,
            toneMapped: false,
          }),
      ),
    [color],
  )
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const breath = 0.5 - 0.5 * Math.cos(t * 0.68)
    for (let i = 0; i < cells.length; i++) {
      const phase = t * 0.82 - (cells[i].x + cells[i].y * 0.52) * 5.4
      const band = ((1 + Math.cos(phase)) * 0.5) ** 4
      const heat = band * (0.48 + breath * 0.52)
      mats[i].emissive.lerpColors(ember, hot, heat)
      mats[i].emissiveIntensity = 0.08 + breath * 0.14 + heat * 0.62
    }
  })
  return (
    <group scale={Math.min(h * 0.97, w * 0.95, d)} rotation-y={0.32}>
      <mesh position-z={-0.115} material={tintBody(color, 0.085)} castShadow>
        <extrudeGeometry args={[shield, { depth: 0.083, bevelEnabled: false }]} />
        <EdgeLines color={color} />
      </mesh>
      <mesh position={[0, 0.02, -0.033]} scale={[0.955, 0.958, 1]} material={tintBody(color, 0.045)}>
        <extrudeGeometry args={[shield, { depth: 0.012, bevelEnabled: false }]} />
        <EdgeLines color={color} opacity={0.85} />
      </mesh>
      <group position-y={0.096} scale={0.82}>
        {cells.map(({ x, y, z }, i) => (
          <group key={i} position={[x, y, z]} rotation-y={0.3 * x}>
            <mesh rotation-x={Math.PI / 2} material={mats[i]} castShadow>
              <cylinderGeometry args={[0.102, 0.102, 0.047, 6]} />
              <EdgeLines color={color} opacity={0.74} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  )
}
