import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { emissionColor } from './accentTones'
import { EdgeLines, glowMat, tintBody, type ModelProps } from './models'

const page = new THREE.Shape()
page.moveTo(-0.33, 0)
page.lineTo(0.33, 0)
page.lineTo(0.33, 0.67)
page.lineTo(0.17, 0.84)
page.lineTo(-0.33, 0.84)
page.closePath()
const fold = new THREE.Shape()
fold.moveTo(0.17, 0.84)
fold.lineTo(0.33, 0.67)
fold.lineTo(0.17, 0.67)
fold.closePath()

const words = [
  [0.2, 0.68],
  [0.105, 0.54],
  [0.18, 0.54],
  [0.12, 0.54],
  [0.17, 0.46],
  [0.11, 0.46],
  [0.17, 0.46],
  [0.22, 0.38],
  [0.12, 0.38],
  [0.13, 0.27],
  [0.21, 0.27],
  [0.08, 0.27],
  [0.2, 0.19],
  [0.12, 0.19],
  [0.14, 0.19],
  [0.14, 0.11],
  [0.08, 0.11],
].map(([width, y], i, all) => {
  let x = -0.251
  for (let j = i - 1; j >= 0 && all[j][1] === y; j--) x += all[j][0] + 0.024
  return { width, y, x: x + width / 2 }
})

export function Search({ w, d, h, color }: ModelProps) {
  const lens = useRef<THREE.Group>(null)
  const ink = useMemo(
    () =>
      words.map(
        () =>
          new THREE.MeshStandardMaterial({
            color: '#474747',
            emissive: color,
            toneMapped: false,
          }),
      ),
    [color],
  )
  useEffect(() => () => ink.forEach((m) => m.dispose()), [ink])
  useFrame(({ clock }) => {
    const y = 0.411 + Math.sin(clock.elapsedTime * 0.69) * 0.223
    const x = 0.015 + 0.065 * Math.sin(clock.elapsedTime * 0.345)
    if (lens.current) lens.current.position.set(x, y, 0.11)
    for (let i = 0; i < words.length; i++) {
      const dx = Math.max(0, Math.abs(words[i].x - x) - words[i].width / 2)
      const dy = words[i].y - y
      ink[i].emissiveIntensity = (i === 0 ? 0.68 : 0.27) + 1.3 * Math.exp(-(dx * dx + dy * dy) / 0.012)
    }
  })
  return (
    <group scale={Math.min(h, w * 0.98, d)} rotation-y={0.34}>
      <group position={[0, 0.055, 0.025]} rotation-x={-0.23}>
        <mesh material={tintBody(color, 0.14)} castShadow>
          <extrudeGeometry args={[page, { depth: 0.038, bevelEnabled: false }]} />
          <EdgeLines color={color} />
        </mesh>
        <mesh position-z={0.04} material={tintBody(color, 0.4)}>
          <shapeGeometry args={[fold]} />
          <EdgeLines color={color} />
        </mesh>
        {words.map(({ x, y, width }, i) => (
          <mesh key={i} position={[x, y, 0.042]} material={ink[i]}>
            <boxGeometry args={[width, i === 0 ? 0.039 : 0.015, 0.004]} />
          </mesh>
        ))}
        <group ref={lens}>
          <mesh rotation-z={0.73} position={[0.158, -0.179, 0]} material={tintBody(color, 0.5)}>
            <cylinderGeometry args={[0.031, 0.042, 0.217, 12]} />
            <EdgeLines color={color} />
          </mesh>
          <mesh material={tintBody(color, 0.35)}>
            <torusGeometry args={[0.15, 0.027, 12, 40]} />
          </mesh>
          <mesh position-z={0.023} material={glowMat(color, 1.35)}>
            <torusGeometry args={[0.15, 0.011, 8, 40]} />
          </mesh>
          <mesh>
            <circleGeometry args={[0.141, 40]} />
            <meshBasicMaterial color={color} transparent opacity={0.16} depthWrite={false} />
          </mesh>
        </group>
      </group>
    </group>
  )
}

const slab = new THREE.Shape()
slab.moveTo(-0.4, -0.235)
slab.lineTo(-0.335, -0.3)
slab.lineTo(0.335, -0.3)
slab.lineTo(0.4, -0.235)
slab.lineTo(0.4, 0.235)
slab.lineTo(0.335, 0.3)
slab.lineTo(-0.335, 0.3)
slab.lineTo(-0.4, 0.235)
slab.closePath()
const shelfRim = slab.clone()
shelfRim.holes.push(new THREE.Path(slab.getPoints().reverse().map(p => p.multiplyScalar(0.94))))
const levels = Array.from({ length: 6 }, (_, i) => 0.094 + i * 0.16)
export function Warehouse({ w, d, h, color }: ModelProps) {
  const plates = useRef<(THREE.Group | null)[]>([])
  const bands = useMemo(
    () => levels.map(() => new THREE.MeshBasicMaterial({
      color: emissionColor(color, 4.4), toneMapped: false, transparent: true, depthWrite: false,
    })),
    [color],
  )
  useEffect(() => () => bands.forEach((m) => m.dispose()), [bands])
  useFrame(({ clock }) => {
    for (let i = 0; i < levels.length; i++) {
      const phase = clock.elapsedTime * 1.4 - i * 2 * Math.PI / levels.length
      const pulse = ((1 + Math.cos(phase)) / 2) ** 4
      bands[i].opacity = 0.20 + 0.80 * pulse
      plates.current[i]?.scale.setScalar(0.96 + 0.13 * pulse)
    }
  })
  return (
    <group scale={[Math.min(w * 1.03, h * 1.05), h, Math.min(d * 1.35, h * 1.12)]}>
      {levels.map((y, i) => (
        <group key={i} ref={plate => { plates.current[i] = plate }} position-y={y} rotation-x={-Math.PI / 2}>
          <mesh material={tintBody(color, 0.16, THREE.DoubleSide)}>
            <shapeGeometry args={[slab]} />
          </mesh>
          <mesh material={bands[i]}>
            <extrudeGeometry args={[shelfRim, { depth: 0.014, bevelEnabled: false }]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

const centers = [
  [-0.22, 0.63, 0.14],
  [0.16, 0.72, -0.17],
  [0.18, 0.34, 0.16],
  [-0.18, 0.31, -0.17],
]
export function VectorDb({ w, d, h, color, seed }: ModelProps) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const cursor = useMemo(() => new THREE.Object3D(), [])
  const samples = useMemo(() => {
    let state = (Math.abs(seed) * 87199) >>> 0 || 123
    // Use an explicit local sequence so multiple clouds never affect one another.
    const next = () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0
      return state / 4294967296
    }
    return Array.from({ length: 48 }, (_, i) => {
      const azimuth = next() * Math.PI * 2,
        elevation = next() * 2 - 1
      const radius = Math.cbrt(next()),
        ring = Math.sqrt(1 - elevation * elevation) * radius
      return {
        center: centers[i % 4],
        x: Math.cos(azimuth) * ring,
        y: elevation * radius,
        z: Math.sin(azimuth) * ring,
        phase: next() * Math.PI * 2,
        size: 0.014 + next() * 0.012,
      }
    })
  }, [seed])
  useFrame(({ clock }) => {
    if (!mesh.current) return
    const t = clock.elapsedTime
    const tight = 0.5 + 0.5 * Math.cos(t * 0.64 + seed)
    const spread = 0.235 - 0.137 * tight
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i],
        angle = 0.29 * Math.sin(t * 0.33 + p.phase)
      const c = Math.cos(angle),
        s = Math.sin(angle)
      cursor.position.set(
        p.center[0] + spread * (p.x * c + p.z * s),
        p.center[1] + spread * p.y + 0.015 * Math.sin(t * 0.6 + p.phase),
        p.center[2] + spread * (p.z * c - p.x * s),
      )
      cursor.scale.setScalar(p.size)
      cursor.updateMatrix()
      mesh.current.setMatrixAt(i, cursor.matrix)
    }
    mesh.current.instanceMatrix.needsUpdate = true
  })
  return (
    <group scale={[Math.min(w, h * 1.3), h, Math.min(d, h * 1.3)]}>
      <mesh position-y={0.035} material={tintBody(color, 0.14)}>
        <cylinderGeometry args={[0.42, 0.38, 0.057, 6]} />
        <EdgeLines color={color} />
      </mesh>
      {[0.18, 0.31].map((r) => (
        <mesh key={r} position-y={0.065} rotation-x={-Math.PI / 2} material={glowMat(color, 0.57)}>
          <ringGeometry args={[r - 0.009, r, 6]} />
        </mesh>
      ))}
      <instancedMesh
        ref={mesh}
        args={[undefined, undefined, samples.length]}
        material={glowMat(color, 1.25)}
        frustumCulled={false}
      >
        <icosahedronGeometry args={[1, 0]} />
      </instancedMesh>
    </group>
  )
}

// The last interval joins the first at the same height, so the scrolling display has no visible seam.
function chartTexture(color: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 176
  const ctx = canvas.getContext('2d')!
  ctx.strokeStyle = color
  ctx.globalAlpha = 0.32
  ctx.lineWidth = 2
  ctx.beginPath()
  for (let x = 0; x <= 1024; x += 32) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, 176)
  }
  for (let y = 16; y < 176; y += 36) {
    ctx.moveTo(0, y)
    ctx.lineTo(1024, y)
  }
  ctx.stroke()
  const samples = [
    119, 116, 82, 93, 52, 72, 29, 54, 50, 108, 89, 99, 132, 106, 112, 66, 73, 81, 35, 45, 24, 62, 87, 79, 111,
    96, 125, 114, 70, 87, 94, 105, 119,
  ]
  ctx.beginPath()
  samples.forEach((y, i) => (i ? ctx.lineTo(i * 32, y) : ctx.moveTo(0, y)))
  ctx.lineJoin = 'round'
  ctx.globalAlpha = 1
  ctx.lineWidth = 7
  ctx.strokeStyle = '#' + new THREE.Color(color).lerp(new THREE.Color('white'), 0.4).getHexString()
  ctx.stroke()
  ctx.lineTo(1024, 176)
  ctx.lineTo(0, 176)
  ctx.fillStyle = color
  ctx.globalAlpha = 0.28
  ctx.fill()
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = THREE.RepeatWrapping
  map.anisotropy = 4
  return map
}

export function TimeSeriesDb({ color, h, w, d }: ModelProps) {
  const map = useMemo(() => chartTexture(color), [color])
  useEffect(() => () => map.dispose(), [map])
  useFrame(({ clock }) => {
    map.offset.x = (clock.elapsedTime * 0.025) % 1
  })
  return (
    <group scale={[w, h, d]}>
      <mesh position-y={0.44} material={tintBody(color, 0.12)}>
        <cylinderGeometry args={[0.303, 0.303, 0.79, 64]} />
      </mesh>
      {[0.084, 0.193, 0.302, 0.67, 0.779].map((y) => (
        <group key={y} position-y={y}>
          <mesh material={tintBody(color, 0.19)} castShadow>
            <cylinderGeometry args={[0.365, 0.343, 0.079, 64]} />
            <EdgeLines color={color} opacity={0.8} />
          </mesh>
        </group>
      ))}
      <mesh position-y={0.489} material={tintBody(color, 0.11)}>
        <cylinderGeometry args={[0.383, 0.383, 0.305, 80]} />
        <EdgeLines color={color} />
      </mesh>
      <mesh position-y={0.489}>
        <cylinderGeometry args={[0.386, 0.386, 0.296, 80, 1, true]} />
        <meshBasicMaterial map={map} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position-y={0.842} rotation-x={-Math.PI / 2} material={glowMat(color, 1.25)}>
        <ringGeometry args={[0.224, 0.241, 64]} />
      </mesh>
    </group>
  )
}

function mountainRange() {
  const rock: number[] = []
  const snow: number[] = []
  function triangle(target: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
    target.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
  }
  function peak(x: number, z: number, radius: number, height: number, turn: number) {
    const top = new THREE.Vector3(x - radius * 0.12, height, z + radius * 0.1)
    const feet = Array.from({ length: 5 }, (_, i) => {
      const angle = turn + (i * Math.PI * 2) / 5
      return new THREE.Vector3(x + radius * Math.cos(angle), 0.065, z + radius * Math.sin(angle))
    })
    const crests = feet.map((foot, i) => foot.clone().lerp(top, 0.62 + 0.06 * Math.sin(i * 3 + turn)))
    feet.forEach((a, i) => {
      const j = (i + 1) % feet.length
      const b = feet[j]
      const dip = a.clone().lerp(b, 0.42).lerp(top, 0.41 + 0.06 * Math.cos(i + turn))
      triangle(rock, a, crests[i], dip)
      triangle(rock, a, dip, b)
      triangle(rock, b, dip, crests[j])
      triangle(snow, crests[i], top, dip)
      triangle(snow, dip, top, crests[j])
    })
  }

  peak(-0.075, -0.10, 0.34, 0.92, 0.52)
  peak(0.215, -0.12, 0.255, 0.66, 1.11)
  peak(-0.16, 0.215, 0.24, 0.51, 0.15)
  function surface(vertices: number[]) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    geometry.computeVertexNormals()
    return geometry
  }
  return { rock: surface(rock), snow: surface(snow) }
}

export function ColdStorage({ color, h, w, d, seed }: ModelProps) {
  const crystals = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    crystals.current?.children.forEach((crystal, i) => {
      const phase = (clock.elapsedTime / 8 + i / 5 + (seed % 97) / 97) % 1
      crystal.position.y = 0.91 - phase * 0.77
      crystal.position.x = (i - 2) * 0.16 + 0.042 * Math.sin(2 * Math.PI * phase + i)
      crystal.scale.setScalar(Math.sin(Math.PI * phase) ** 2)
    })
  })
  const range = useMemo(mountainRange, [])
  const ice = useMemo(() => '#' + new THREE.Color(color).lerp(new THREE.Color('white'), 0.30).getHexString(), [color])
  useEffect(() => () => {
    range.rock.dispose()
    range.snow.dispose()
  }, [range])
  return (
    <group scale={[w, h, d]}>
      <mesh position-y={0.035} material={tintBody(color, 0.10)}>
        <boxGeometry args={[0.94, 0.07, 0.91]} />
        <EdgeLines color={color} opacity={0.66} />
      </mesh>
      <mesh geometry={range.rock} material={tintBody(color, 0.30)}>
        <EdgeLines color={color} opacity={0.65} />
      </mesh>
      <mesh geometry={range.snow} material={tintBody(ice, 0.74)}>
        <EdgeLines color={ice} opacity={0.76} />
      </mesh>
      <group ref={crystals}>
        {[0, 1, 2, 3, 4].map(i => (
          <mesh key={i} position-z={0.29 + 0.055 * Math.cos(i)} material={glowMat(color, 1.25)}>
            <octahedronGeometry args={[0.024]} />
          </mesh>
        ))}
      </group>
    </group>
  )
}
