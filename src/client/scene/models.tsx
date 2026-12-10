// Each model fits inside the component's bounds with its origin at the bottom center.

import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import { abs, float, frontFacing, normalView, positionViewDirection, select, smoothstep, texture, uniform, uv } from 'three/tsl'
import { LineBasicNodeMaterial, MeshBasicNodeMaterial } from 'three/webgpu'
import { accentTones, emissionColor } from './accentTones'
import { litEdges, edgeVisibility } from './componentEdges'
import { CATALOG_BY_TYPE, typeInfo } from '../../shared/catalog'
import { resolveColor, type ThemeId } from '../../shared/themes'
import { DesktopApp, IotDevice, MobileApp, WebClient } from './clientModels'
import { ColdStorage, Search, TimeSeriesDb, VectorDb, Warehouse } from './dataModels'
import { BuildDeploy, GitServer, Messaging, Monitor, Registry } from './opsModels'
import { ViewModel, ModuleModel, DependencyModel, AlgorithmModel, HandlerModel, FileSystemModel } from './softwareModels'
import { Auth, Firewall } from './securityModels'

export interface ModelProps {
  type: string
  color: string
  w: number
  d: number
  h: number
  seed: number
  emblem?: string
}

const bodyCache = new Map<string, THREE.MeshStandardMaterial>()
export function bodyMat(tint = '#222222', metal = 0.55, rough = 0.38) {
  const k = tint + metal + rough
  let m = bodyCache.get(k)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: tint, metalness: metal, roughness: rough })
    bodyCache.set(k, m)
  }
  return m
}
const glowCache = new Map<string, THREE.MeshStandardMaterial>()
export function glowMat(color: string, intensity = 2.4) {
  const k = color + intensity
  let m = glowCache.get(k)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, emissive: emissionColor(color), emissiveIntensity: intensity * 1.25, toneMapped: false })
    glowCache.set(k, m)
  }
  return m
}
const sheetCache = new Map<string, THREE.MeshLambertMaterial>()
export function tintBody(color: string, strength = 0.18, side: THREE.Side = THREE.FrontSide) {
  const key = color + ':' + strength + ':' + side
  let material = sheetCache.get(key)
  if (!material) {
    material = new THREE.MeshLambertMaterial({
      color: new THREE.Color(color).multiplyScalar(0.2),
      emissive: color, emissiveIntensity: 0.08, side,
      transparent: true, opacity: 0.12 + 0.68 * strength, depthWrite: false,
    })
    sheetCache.set(key, material)
  }
  return material
}

/** Plain 1px line segments, which every backend draws. The explicit box is for rounded bodies whose bevels are too gentle to register as edges. */
export function EdgeLines({ color, threshold = 20, opacity = 1, box }: { color: string; threshold?: number; opacity?: number; box?: [number, number, number] }) {
  const ref = useRef<THREE.LineSegments>(null)
  const mine = useRef<{ key: unknown; threshold: number; edges: THREE.BufferGeometry } | null>(null)
  const boxKey = box?.join(',')
  const material = useMemo(() => {
    const lines = new LineBasicNodeMaterial({ color: emissionColor(color, 3.6), vertexColors: true, transparent: true, depthWrite: false, toneMapped: false })
    lines.opacityNode = edgeVisibility.mul(uniform(opacity))
    return lines
  }, [color, opacity])
  useEffect(() => () => material.dispose(), [material])
  useLayoutEffect(() => {
    const seg = ref.current
    const parent = seg?.parent as THREE.Mesh | null
    if (!seg) return
    const key = boxKey ?? parent?.geometry
    if (!key || (mine.current?.key === key && mine.current.threshold === threshold && seg.geometry === mine.current.edges)) return
    let edges: THREE.BufferGeometry
    if (box) {
      const g = new THREE.BoxGeometry(...box)
      edges = litEdges(g, threshold)
      g.dispose()
    } else edges = litEdges(parent!.geometry, threshold)
    mine.current?.edges.dispose()
    seg.geometry = edges
    mine.current = { key, threshold, edges }
  })
  useLayoutEffect(() => () => {
    mine.current?.edges.dispose()
    mine.current = null
  }, [])
  return <lineSegments ref={ref} material={material} raycast={() => null} />
}

export function Spin({ speed = 0.2, children }: { speed?: number; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * speed
  })
  return <group ref={ref}>{children}</group>
}

function Database({ color, w, d, h, type }: ModelProps) {
  const hex = type === 'nosql-database'
  const sides = hex ? 6 : 32
  const radius = Math.min(w, d) * 0.4
  const layers = hex ? 4 : 3
  const pitch = h * 0.86 / layers
  return (
    <group position-y={h * 0.07}>
      {Array.from({ length: layers }, (_, i) => (
        <group key={i} position-y={(i + 0.5) * pitch} rotation-y={i * Math.PI / 8}>
          <Spin speed={(i % 2 ? -1 : 1) * (hex ? 0.14 : 0.2)}>
            <mesh material={tintBody(color, 0.12)}>
              <cylinderGeometry args={[radius, radius, pitch * 0.83, sides]} />
              <EdgeLines color={color} opacity={0.72} />
            </mesh>
            <mesh position-y={pitch * 0.29} material={glowMat(color, 1.65)}>
              <cylinderGeometry args={[radius * 1.006, radius * 1.006, pitch * 0.073, sides, 1, true]} />
            </mesh>
            {!hex && [0, 1, 2].map(sector => (
              <group key={sector} rotation-y={sector * Math.PI * 2 / 3}>
                <mesh position={[0, 0, radius]} material={glowMat(color, 1.5)}>
                  <boxGeometry args={[radius * 0.15, pitch * 0.12, radius * 0.018]} />
                </mesh>
                <mesh position={[radius * 0.15, 0, radius * 0.986]} rotation-y={0.15} material={glowMat('#f2f2f2', 1.3)}>
                  <boxGeometry args={[radius * 0.065, pitch * 0.12, radius * 0.018]} />
                </mesh>
              </group>
            ))}
          </Spin>
        </group>
      ))}
    </group>
  )
}

const bolt = new THREE.Shape([
  [0.03, 0.25], [-0.17, -0.035], [-0.027, -0.035],
  [-0.055, -0.25], [0.17, 0.067], [0.037, 0.067],
].map(([x, y]) => new THREE.Vector2(x, y)))

function Cache({ color, w, d, h, seed }: ModelProps) {
  const buttons = useRef<(THREE.Mesh | null)[]>([])
  useFrame(({ clock }) => {
    buttons.current.forEach((button, i) => {
      if (!button) return
      const phase = clock.elapsedTime * 0.95 + seed - i * Math.PI / 3
      button.position.z = 0.245 + 0.04 * Math.cos(phase)
    })
  })
  return <group scale={[w, h, d]} rotation-y={0.48}>
    <mesh position-y={0.25} material={tintBody(color, 0.13)}>
      <boxGeometry args={[0.72, 0.20, 0.48]} />
      <EdgeLines color={color} />
    </mesh>
    {[0, 1].map(face => (
      <group key={face} rotation-y={face * Math.PI}>
        {[-1, 0, 1].map((x, i) => (
          <mesh key={x} ref={mesh => { buttons.current[face * 3 + i] = mesh }}
            position={[x * 0.20, 0.22, 0.245]} material={glowMat(color, 0.75)}>
            <boxGeometry args={[0.075, 0.036, 0.10]} />
          </mesh>
        ))}
      </group>
    ))}
    <Spin speed={0.32}>
      <mesh position={[0, 0.605, -0.018]} material={glowMat(color, 1.45)}>
        <extrudeGeometry args={[bolt, { depth: 0.036, bevelEnabled: false }]} />
      </mesh>
    </Spin>
  </group>
}

function Queue({ color, w, d, h }: ModelProps) {
  const len = w * 0.95
  const r = Math.min(d * 0.3, h * 0.32)
  const cy = h * 0.42
  const ref = useRef<THREE.Group>(null)
  const n = 4
  const orbMats = useMemo(
    () =>
      Array.from({ length: n }, (_, i) => {
        const c = i % 2 ? color : '#e8e8e8'
        return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i % 2 ? 1.1 : 0.7, transparent: true, depthWrite: false, toneMapped: false })
      }),
    [color],
  )
  useEffect(() => () => orbMats.forEach((m) => m.dispose()), [orbMats])
  useFrame(({ clock }) => {
    if (!ref.current) return
    ref.current.children.forEach((ch, i) => {
      const t = ((clock.elapsedTime * 0.12 + i / n) % 1) - 0.5
      ch.position.x = t * len * 0.85
      const edge = Math.min(1, Math.max(0, (0.5 - Math.abs(t)) / 0.16))
      const a = edge * edge * (3 - 2 * edge)
      orbMats[i].opacity = a
      ch.scale.setScalar(0.55 + 0.45 * a)
    })
  })
  return (
    <group>
      {[0, 1, 2, 3].map((k) => {
        const a = Math.PI / 4 + (k * Math.PI) / 2
        return (
          <mesh key={k} position={[0, cy + Math.sin(a) * r, Math.cos(a) * r]} material={tintBody(color, 0.2)}>
            <boxGeometry args={[len, 0.035, 0.035]} />
            <EdgeLines color={color} />
          </mesh>
        )
      })}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * len) / 2, cy, 0]} rotation={[0, Math.PI / 2, 0]} material={glowMat(color, 2)}>
          <torusGeometry args={[r, 0.018, 6, 8]} />
        </mesh>
      ))}
      <mesh position={[0, cy - r - 0.06, 0]} castShadow material={tintBody(color, 0.15)}>
        <boxGeometry args={[len * 0.9, 0.1, r * 1.4]} />
      </mesh>
      <group ref={ref} position={[0, cy, 0]}>
        {orbMats.map((m, i) => (
          <mesh key={i} material={m}>
            <octahedronGeometry args={[r * 0.24]} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

const pageShapes = new Map<number, THREE.Shape>()
function pageShape(s: number) {
  let shape = pageShapes.get(s)
  if (shape) return shape
  const w = s * 0.62
  const h = s * 0.8
  const fold = s * 0.2
  shape = new THREE.Shape()
  shape.moveTo(-w / 2, -h / 2)
  shape.lineTo(w / 2, -h / 2)
  shape.lineTo(w / 2, h / 2 - fold)
  shape.lineTo(w / 2 - fold, h / 2)
  shape.lineTo(-w / 2, h / 2)
  shape.lineTo(-w / 2, -h / 2)
  pageShapes.set(s, shape)
  return shape
}

interface AssetShade {
  edge: string
  highlight: string
  bodyTint: number
  baseGlow: number
  hiGlow: number
}

const assetShadeCache = new Map<string, [AssetShade, AssetShade, AssetShade]>()
function assetShades(color: string): [AssetShade, AssetShade, AssetShade] {
  const cached = assetShadeCache.get(color)
  if (cached) return cached
  const tone = accentTones(color)
  const spec = (lightness: number, bodyTint: number, baseGlow: number, hiGlow: number): AssetShade => ({
    edge: tone(lightness),
    highlight: tone(lightness + 0.12, 0.8),
    bodyTint,
    baseGlow,
    hiGlow,
  })
  const trio: [AssetShade, AssetShade, AssetShade] = [
    spec(0.42, 0.24, 1.7, 2.0),
    spec(0.60, 0.36, 1.5, 1.85),
    spec(0.78, 0.50, 1.35, 1.7),
  ]
  assetShadeCache.set(color, trio)
  return trio
}

let cachedAssetIconGeos: {
  plane: THREE.PlaneGeometry
  sun: THREE.CircleGeometry
  docFold: THREE.ShapeGeometry
  playTri: THREE.ShapeGeometry
  mtnLeft: THREE.ShapeGeometry
  mtnRight: THREE.ShapeGeometry
} | null = null

function assetIconGeos() {
  if (cachedAssetIconGeos) return cachedAssetIconGeos
  const tri = (pts: [number, number][]) => {
    const sh = new THREE.Shape()
    sh.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1])
    sh.closePath()
    return new THREE.ShapeGeometry(sh)
  }
  cachedAssetIconGeos = {
    plane: new THREE.PlaneGeometry(1, 1),
    sun: new THREE.CircleGeometry(0.068, 20),
    docFold: tri([
      [0.09, 0.34],
      [0.09, 0.16],
      [0.27, 0.16],
    ]),
    playTri: tri([
      [-0.11, 0.135],
      [-0.11, -0.135],
      [0.16, 0],
    ]),
    mtnLeft: tri([
      [-0.31, -0.225],
      [0.14, -0.225],
      [-0.08, 0.1],
    ]),
    mtnRight: tri([
      [-0.02, -0.225],
      [0.31, -0.225],
      [0.15, 0.02],
    ]),
  }
  return cachedAssetIconGeos
}

function AssetIcon({ kind, shade }: { kind: 'doc' | 'image' | 'video'; shade: AssetShade }) {
  const g = assetIconGeos()
  const baseMat = glowMat(shade.edge, shade.baseGlow)
  const hiMat = glowMat(shade.highlight, shade.hiGlow)
  if (kind === 'doc') {
    const st = 0.036
    const foldDiag = Math.hypot(0.18, 0.18) + st * 0.4
    return (
      <group>
        <mesh geometry={g.plane} position={[-0.27, 0, 0]} scale={[st, 0.68 + st, 1]} material={baseMat} />
        <mesh geometry={g.plane} position={[0, -0.34, 0]} scale={[0.54 + st, st, 1]} material={baseMat} />
        <mesh geometry={g.plane} position={[-0.09, 0.34, 0]} scale={[0.36 + st, st, 1]} material={baseMat} />
        <mesh geometry={g.plane} position={[0.27, -0.09, 0]} scale={[st, 0.5 + st, 1]} material={baseMat} />
        <mesh geometry={g.plane} position={[0.18, 0.25, 0]} rotation={[0, 0, -Math.PI / 4]} scale={[foldDiag, st, 1]} material={baseMat} />
        <mesh geometry={g.docFold} position={[0, 0, 0.0008]} material={glowMat(shade.edge, shade.baseGlow * 0.85)} />
        <mesh geometry={g.plane} position={[-0.08, 0.16, 0.0015]} scale={[0.18, 0.044, 1]} material={hiMat} />
        <mesh geometry={g.plane} position={[0, 0.03, 0.0015]} scale={[0.34, 0.044, 1]} material={hiMat} />
        <mesh geometry={g.plane} position={[0, -0.1, 0.0015]} scale={[0.34, 0.044, 1]} material={hiMat} />
        <mesh geometry={g.plane} position={[-0.05, -0.23, 0.0015]} scale={[0.24, 0.044, 1]} material={hiMat} />
      </group>
    )
  }
  if (kind === 'image') {
    const st = 0.036
    return (
      <group>
        <mesh geometry={g.plane} position={[0, 0.27, 0]} scale={[0.7 + st, st, 1]} material={baseMat} />
        <mesh geometry={g.plane} position={[0, -0.27, 0]} scale={[0.7 + st, st, 1]} material={baseMat} />
        <mesh geometry={g.plane} position={[-0.35, 0, 0]} scale={[st, 0.54 + st, 1]} material={baseMat} />
        <mesh geometry={g.plane} position={[0.35, 0, 0]} scale={[st, 0.54 + st, 1]} material={baseMat} />
        <mesh geometry={g.mtnLeft} position={[0, 0, 0.0006]} material={glowMat(shade.edge, shade.baseGlow * 1.05)} />
        <mesh geometry={g.mtnRight} position={[0, 0, 0.002]} material={hiMat} />
        <mesh geometry={g.sun} position={[0.18, 0.135, 0.002]} material={glowMat(shade.highlight, shade.hiGlow * 1.05)} />
      </group>
    )
  }
  const st = 0.032
  const frameMat = glowMat(shade.edge, shade.baseGlow * 0.9)
  return (
    <group>
      <mesh geometry={g.plane} position={[0, 0.32, 0]} scale={[0.72 + st, st, 1]} material={frameMat} />
      <mesh geometry={g.plane} position={[0, 0.2, 0]} scale={[0.72 + st, st, 1]} material={frameMat} />
      <mesh geometry={g.plane} position={[0, -0.2, 0]} scale={[0.72 + st, st, 1]} material={frameMat} />
      <mesh geometry={g.plane} position={[0, -0.32, 0]} scale={[0.72 + st, st, 1]} material={frameMat} />
      <mesh geometry={g.plane} position={[-0.36, 0, 0]} scale={[st, 0.64 + st, 1]} material={frameMat} />
      <mesh geometry={g.plane} position={[0.36, 0, 0]} scale={[st, 0.64 + st, 1]} material={frameMat} />
      {[-0.18, 0, 0.18].map((x) =>
        [-0.26, 0.26].map((y) => (
          <mesh key={`${x}:${y}`} geometry={g.plane} position={[x, y, 0]} scale={[st, 0.12, 1]} material={frameMat} />
        )),
      )}
      <mesh geometry={g.playTri} position={[0, 0, 0.002]} material={glowMat(shade.highlight, shade.hiGlow * 1.05)} />
    </group>
  )
}

const ASSET_TILES: {
  kind: 'doc' | 'image' | 'video'
  pos: [number, number, number]
  rot: [number, number, number]
}[] = [
  { kind: 'doc', pos: [-0.64, -0.06, -0.04], rot: [0, 0.16, 0.15] },
  { kind: 'image', pos: [0, 0.15, 0.07], rot: [0, 0, 0] },
  { kind: 'video', pos: [0.64, -0.06, -0.04], rot: [0, -0.16, -0.15] },
]

function FloatingAssetFiles({ color, size: s }: { color: string; size: number }) {
  const t = s * 0.64
  const depth = s * 0.042
  const faceZ = depth / 2 + s * 0.012
  const shades = assetShades(color)
  const files = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    files.current?.children.forEach((file, i) => {
      const phase = clock.elapsedTime * 0.95 - i * (2 * Math.PI / 3)
      file.position.y = s * (ASSET_TILES[i].pos[1] + 0.03 + 0.14 * Math.sin(phase))
    })
  })
  return (
    <group ref={files}>
      {ASSET_TILES.map((tile, i) => {
        const shade = shades[i]
        return (
          <group key={tile.kind} position={[tile.pos[0] * s, tile.pos[1] * s, tile.pos[2] * s]} rotation={tile.rot}>
            <mesh material={tintBody(shade.edge, shade.bodyTint)}>
              <boxGeometry args={[t, t, depth]} />
              <EdgeLines color={shade.edge} threshold={1} />
            </mesh>
            <group position={[0, 0, faceZ]} scale={[t, t, 1]}>
              <AssetIcon kind={tile.kind} shade={shade} />
            </group>
            <group position={[0, 0, -faceZ]} rotation={[0, Math.PI, 0]} scale={[t, t, 1]}>
              <AssetIcon kind={tile.kind} shade={shade} />
            </group>
          </group>
        )
      })}
    </group>
  )
}

function ServeEmblem({ kind = 'data', color, size }: { kind?: string; color: string; size: number }) {
  const s = size
  if (kind === 'pages') {
    const depth = s * 0.05
    const tag = glowMat(color, 1.6)
    const accent = glowMat('#ffffff', 1.25)
    const stroke = (x: number, y: number, width: number, angle = 0, material = tag) => (
      <mesh position={[x, y, 0]} rotation={[0, 0, angle]} scale={[width, 0.032, 1]} material={material}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    )
    return (
      <group>
        <mesh material={tintBody(color, 0.2)}>
          <extrudeGeometry args={[pageShape(s), { depth, bevelEnabled: false }]} />
          <EdgeLines color={color} threshold={1} />
        </mesh>
        {[true, false].map((front) => (
          <group key={front ? 'front' : 'back'} position={[0, 0, front ? depth + s * 0.008 : -s * 0.008]} rotation={[0, front ? 0 : Math.PI, 0]} scale={s}>
            {stroke(-0.147, 0.224, 0.117, 0.63)}
            {stroke(-0.147, 0.156, 0.117, -0.63)}
            {stroke(0, 0.19, 0.184, 1.22, accent)}
            {stroke(0.147, 0.224, 0.117, -0.63)}
            {stroke(0.147, 0.156, 0.117, 0.63)}
            {stroke(-0.1, 0.012, 0.24)}
            {stroke(-0.075, -0.087, 0.13)}
            {stroke(0.106, -0.087, 0.17, 0, accent)}
            {stroke(0.05, -0.186, 0.22, 0, accent)}
            {stroke(-0.115, -0.285, 0.21)}
          </group>
        ))}
      </group>
    )
  }
  if (kind === 'assets') return <FloatingAssetFiles color={color} size={s} />
  const g = s * 0.2
  return (
    <group>
      {[-1, 0, 1].map((x) =>
        [-1, 0, 1].map((y) => (
          <mesh key={`${x}${y}`} position={[x * g, y * g, 0]} material={glowMat((x + y) % 2 === 0 ? color : '#ffffff', (x + y) % 2 === 0 ? 1.8 : 1.4)}>
            <boxGeometry args={[g * 0.5, g * 0.5, g * 0.5]} />
          </mesh>
        )),
      )}
    </group>
  )
}

const RACK_FACES: [number, boolean][] = [
  [0, true],
  [Math.PI / 2, false],
  [Math.PI, true],
  [-Math.PI / 2, false],
]

const RACK_LED_PHASES = 3

function Rack({ color, w, d, h: fullH, emblem, seed }: ModelProps) {
  const h = fullH * 0.48
  const rw = Math.min(w * 0.62, 1.2)
  const rd = Math.min(d * 0.7, 1.3)
  const units = 3
  const uh = (h * 0.86) / units
  const ledMats = useMemo(
    () =>
      Array.from({ length: RACK_LED_PHASES }, () =>
        [color, '#ffffff'].map((c) => new THREE.MeshStandardMaterial({ color: '#111111', emissive: c, emissiveIntensity: 0.2, toneMapped: false })),
      ),
    [color],
  )
  useEffect(() => () => ledMats.forEach((pair) => pair.forEach((m) => m.dispose())), [ledMats])
  useFrame(({ clock }) => {
    const base = clock.elapsedTime * ((Math.PI * 2) / 4.8) + seed * 1.7
    for (let p = 0; p < RACK_LED_PHASES; p++) {
      const pulse = Math.pow(0.5 + 0.5 * Math.cos(base - (p * Math.PI * 2) / RACK_LED_PHASES), 2.5)
      const intensity = 0.16 + 2.95 * pulse
      ledMats[p][0].emissiveIntensity = intensity
      ledMats[p][1].emissiveIntensity = intensity
    }
  })
  return (
    <group>
      {[-1, 1].flatMap(x => [-1, 1].map(z => (
        <mesh key={x + ':' + z} position={[x * rw * 0.48, h / 2, z * rd * 0.48]} material={tintBody(color, 0.65)}>
          <boxGeometry args={[rw * 0.035, h, rd * 0.035]} />
        </mesh>
      )))}
      {Array.from({ length: units }, (_, i) => (
        <mesh key={i} position-y={h * 0.07 + uh * (i + 0.5)} material={tintBody(color, 0.3)}>
          <boxGeometry args={[rw, uh * 0.59, rd]} />
          <EdgeLines color={color} opacity={0.8} />
        </mesh>
      ))}
      {RACK_FACES.map(([angle, front], f) => {
        const fw = front ? rw : rd
        const depth = front ? rd : rw
        return (
          <group key={f} rotation={[0, angle, 0]}>
            {Array.from({ length: units }, (_, i) => (
              <group key={i} position={[0, h * 0.07 + uh * (i + 0.5), depth / 2 + 0.005]}>
                <mesh position={[-fw * 0.25, 0, 0.012]} material={glowMat(color, 1.8)}>
                  <planeGeometry args={[fw * 0.22, uh * 0.14]} />
                </mesh>
                {[0, 1, 2].map((k) => {
                  const white = (i + k + f) % 3 === 0 ? 1 : 0
                  const phase = (i + k * 2 + f) % RACK_LED_PHASES
                  return (
                    <mesh key={k} position={[fw * (0.16 + k * 0.08), 0, 0.012]} material={ledMats[phase][white]}>
                      <circleGeometry args={[0.02, 10]} />
                    </mesh>
                  )
                })}
              </group>
            ))}
          </group>
        )
      })}
      <group position={[0, h + fullH * 0.24, 0]} rotation-y={0.55}>
        <ServeEmblem kind={emblem} color={color} size={fullH * 0.42} />
      </group>
    </group>
  )
}

function mobiusPoint(u: number, v: number, R: number, half: number, out = new THREE.Vector3()) {
  const r = R + v * half * Math.cos(u / 2)
  return out.set(r * Math.cos(u), v * half * Math.sin(u / 2), r * Math.sin(u))
}

const mobiusCache = new Map<string, { band: THREE.BufferGeometry; edge: THREE.TubeGeometry; ribs: THREE.BufferGeometry; curve: THREE.Curve<THREE.Vector3> }>()
function mobiusGeometry(R: number, half: number) {
  const key = `${R.toFixed(4)}:${half.toFixed(4)}`
  let g = mobiusCache.get(key)
  if (g) return g
  const U = 160
  const V = 8
  const pos: number[] = []
  const idx: number[] = []
  const p = new THREE.Vector3()
  for (let i = 0; i <= U; i++)
    for (let j = 0; j <= V; j++) {
      mobiusPoint((i / U) * Math.PI * 2, (j / V) * 2 - 1, R, half, p)
      pos.push(p.x, p.y, p.z)
    }
  for (let i = 0; i < U; i++)
    for (let j = 0; j < V; j++) {
      const a = i * (V + 1) + j
      const b = a + V + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  const band = new THREE.BufferGeometry()
  band.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  band.setIndex(idx)
  band.computeVertexNormals()
  // the boundary: v = 1 traced over u ∈ [0, 4π] is one closed curve
  class Edge extends THREE.Curve<THREE.Vector3> {
    constructor() {
      super()
    }
    getPoint(t: number, out = new THREE.Vector3()) {
      return mobiusPoint(t * Math.PI * 4, 1, R, half, out)
    }
  }
  const curve = new Edge()
  const edge = new THREE.TubeGeometry(curve, 320, 0.014, 6, true)
  const rib: number[] = []
  const q = new THREE.Vector3()
  for (let i = 0; i < 12; i++) {
    const u = (i / 12) * Math.PI * 2
    mobiusPoint(u, -0.92, R, half, p)
    mobiusPoint(u, 0.92, R, half, q)
    rib.push(p.x, p.y, p.z, q.x, q.y, q.z)
  }
  const ribs = new THREE.BufferGeometry()
  ribs.setAttribute('position', new THREE.Float32BufferAttribute(rib, 3))
  g = { band, edge, ribs, curve }
  mobiusCache.set(key, g)
  return g
}

function Compute({ color, w, d, h }: ModelProps) {
  const R = Math.min(w, d) * 0.34
  const half = R * 0.62
  const { band, edge, ribs, curve } = mobiusGeometry(R, half)
  const jobs = useRef<(THREE.Mesh | null)[]>([])
  useFrame(({ clock }) => {
    jobs.current.forEach((m, i) => {
      if (m) curve.getPointAt((clock.elapsedTime / 14 + i / 3) % 1, m.position)
    })
  })
  return (
    <group position={[0, h * 0.5, 0]} rotation={[0.12, 0, 0.08]}>
      <Spin speed={0.18}>
        <mesh geometry={band} material={tintBody(color, 0.28, THREE.DoubleSide)} />
        <mesh geometry={edge} material={glowMat(color, 2.2)} />
        <lineSegments geometry={ribs} raycast={() => null}>
          <lineBasicMaterial color={color} transparent opacity={0.45} toneMapped={false} />
        </lineSegments>
        {[0, 1, 2].map((i) => (
          <mesh key={i} ref={(m) => void (jobs.current[i] = m)} material={glowMat('#ffffff', 3)}>
            <sphereGeometry args={[0.035, 12, 12]} />
          </mesh>
        ))}
      </Spin>
    </group>
  )
}

function Func({ color, w, d, h, seed }: ModelProps) {
  const token = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (token.current) token.current.rotation.y = 0.54 + 0.22 * Math.sin(clock.elapsedTime * 0.62 + seed)
  })
  const size = Math.min(w, d, h)
  return <group ref={token} position-y={h * 0.43} rotation={[0, 0.54, 0]} scale={size}>
    <mesh rotation-x={Math.PI / 2} material={tintBody(color, 0.095)}>
      <cylinderGeometry args={[0.39, 0.39, 0.13, 6]} />
      <EdgeLines color={color} />
    </mesh>
    {[-1, 1].map(side => (
      <group key={side} position-z={side * 0.067} rotation-y={side > 0 ? 0 : Math.PI}>
        <mesh rotation-z={0.42} position={[0.015, 0, 0]} material={glowMat(color, 1.6)}>
          <planeGeometry args={[0.048, 0.4]} />
        </mesh>
        <mesh rotation-z={-0.51} position={[-0.051, -0.081, 0.001]} material={glowMat(color, 1.6)}>
          <planeGeometry args={[0.048, 0.212]} />
        </mesh>
      </group>
    ))}
  </group>
}

function Gpu({ color, w, d, h }: ModelProps) {
  const bw = w * 0.82
  const bd = d * 0.56
  const bh = h * 0.36
  const finH = h * 0.1
  const fins = 5
  return (
    <group position={[0, 0.05, 0]}>
      <group position-y={bh / 2}>
        <EdgeLines color={color} box={[bw, bh, bd]} />
      </group>
      <mesh rotation-x={-Math.PI / 2} material={tintBody(color, 0.24, THREE.DoubleSide)}>
        <planeGeometry args={[bw, bd]} />
      </mesh>
      {Array.from({ length: fins }, (_, i) => (
        <mesh key={i} position={[-bw * 0.45 + (i * bw * 0.9) / (fins - 1), bh + finH / 2, 0]} material={tintBody(color, 0.38)}>
          <boxGeometry args={[0.018, finH, bd * 0.92]} />
        </mesh>
      ))}
      {[-1, 1].map((k) => (
        <group key={k} position={[k * bw * 0.24, bh + finH + 0.01, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} material={glowMat(color, 2.2)}>
            <ringGeometry args={[bd * 0.3, bd * 0.34, 40]} />
          </mesh>
          <Spin speed={k * 0.7}>
            <mesh position={[0, 0.012, 0]} material={glowMat(color, 1.6)}>
              <cylinderGeometry args={[bd * 0.06, bd * 0.06, 0.02, 16]} />
            </mesh>
            {Array.from({ length: 7 }, (_, b) => (
              <group key={b} rotation={[0, (b * Math.PI * 2) / 7, 0]}>
                <mesh position={[bd * 0.17, 0.01, 0]} rotation={[0.35, 0.25, 0]} material={glowMat(color, 0.45)}>
                  <boxGeometry args={[bd * 0.2, 0.006, bd * 0.045]} />
                </mesh>
              </group>
            ))}
          </Spin>
        </group>
      ))}
      <mesh position={[0, bh * 0.5, bd / 2 + 0.005]} material={glowMat(color, 3)}>
        <planeGeometry args={[bw * 0.8, 0.035]} />
      </mesh>
    </group>
  )
}

function LoadBalancer({ color, w, d, h }: ModelProps) {
  const span = Math.min(w, d) * 0.35
  const junctionY = h * 0.58
  const endY = h * 0.10
  const geo = useMemo(() => {
    const top = new THREE.Vector3(0, h * 0.9, 0)
    const junction = new THREE.Vector3(0, junctionY, 0)
    const trunk = new THREE.LineCurve3(top, junction)
    const points = [top, junction]
    const strands = [-1, 0, 1].map(side => {
      const end = new THREE.Vector3(side * span, endY, 0)
      const elbow = new THREE.Vector3(end.x, endY + h * 0.15, 0)
      const path = new THREE.CurvePath<THREE.Vector3>()
      path.add(trunk)
      path.add(new THREE.LineCurve3(junction, elbow))
      path.add(new THREE.LineCurve3(elbow, end))
      points.push(junction, elbow, elbow, end)
      return path
    })
    return { strands, rails: new THREE.BufferGeometry().setFromPoints(points) }
  }, [span, h, junctionY, endY])
  useEffect(() => () => geo.rails.dispose(), [geo])

  const n = 3
  const period = 6
  const orbMats = useMemo(
    () =>
      Array.from({ length: n }, (_, i) => {
        const c = i % 3 === 0 ? '#ffffff' : color
        return new THREE.MeshStandardMaterial({ color: c, emissive: emissionColor(c), emissiveIntensity: i % 3 === 0 ? 1.2 : 2.4, transparent: true, depthWrite: false, toneMapped: false })
      }),
    [color],
  )
  useEffect(() => () => orbMats.forEach((m) => m.dispose()), [orbMats])
  const orbs = useRef<(THREE.Mesh | null)[]>([])
  useFrame(({ clock }) => {
    orbs.current.forEach((m, i) => {
      if (!m) return
      const cycle = clock.elapsedTime / period + i / n
      const u = cycle % 1
      geo.strands[i].getPointAt(u, m.position)
      const edge = Math.min(1, u / 0.12, (1 - u) / 0.12)
      const a = edge * edge * (3 - 2 * edge)
      orbMats[i].opacity = a
      m.scale.setScalar(0.5 + 0.5 * a)
    })
  })

  return (
    <group position={[0, -0.38, 0]} rotation-y={0.42}>
      {[[0, h * 0.9], [-span, endY], [0, endY], [span, endY]].map(([x, y], i) => (
        <mesh key={i} position={[x, y, 0]} material={tintBody(color, 0.14)}>
          <cylinderGeometry args={[0.078, 0.078, 0.065, 6]} />
          <EdgeLines color={color} />
        </mesh>
      ))}
      <lineSegments geometry={geo.rails}>
        <lineBasicMaterial color={emissionColor(color, 3.2)} toneMapped={false} />
      </lineSegments>
      {orbMats.map((m, i) => (
        <mesh key={i} ref={(o) => void (orbs.current[i] = o)} material={m}>
          <octahedronGeometry args={[0.049]} />
        </mesh>
      ))}
    </group>
  )
}

function GateBars({ color, width, height }: { color: string; width: number; height: number }) {
  const barThickness = 0.04
  const halos = useMemo(
    () =>
      [0, 1, 2].map(() => {
        const strength = uniform(0)
        const m = new MeshBasicNodeMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false })
        const across = float(1).sub(abs(uv().y.sub(0.5)).mul(2))
        const along = smoothstep(0, 0.12, uv().x).mul(smoothstep(0, 0.12, float(1).sub(uv().x)))
        m.opacityNode = across.mul(across).mul(along).mul(strength)
        return { m, strength }
      }),
    [color],
  )
  useEffect(() => () => halos.forEach((h) => h.m.dispose()), [halos])
  const refs = useRef<(THREE.Group | null)[]>([])
  const bottomMargin = Math.max(barThickness * 1.8, height * 0.09)
  // Extra top clearance so the lintel overhang doesn't clip the top bar from elevated angles.
  const topMargin = Math.max(barThickness * 2.5, height * 0.125)
  const lowY = Math.min(bottomMargin, height * 0.25)
  const highY = Math.max(height - topMargin, height * 0.75)
  const usable = Math.max(0, highY - lowY)
  const midY = (lowY + highY) / 2
  const tightGap = Math.min(usable * 0.22, Math.max(barThickness * 1.9, height * 0.072))
  const amp = Math.max(0, usable / 2 - tightGap)
  useFrame(({ clock }) => {
    const theta = clock.elapsedTime * ((Math.PI * 2) / 7.2)
    const u = Math.cos(theta)
    const s2 = 1 - u * u
    // |waveSkew| <= 0.5 keeps the three bars strictly ordered and separated by at least tightGap.
    const waveSkew = 0.35
    const rise = 0.5 + 0.5 * u
    for (let i = 0; i < 3; i++) {
      const m = refs.current[i]
      if (m) {
        const y =
          i === 0
            ? midY - tightGap + amp * (u - 0.5 * s2)
            : i === 1
              ? midY + amp * (u + waveSkew * s2 * u)
              : midY + tightGap + amp * (u + 0.5 * s2)
        m.position.y = y
        halos[i].strength.value = 0.25 + 0.12 * i + 0.95 * rise
      }
    }
  })
  return (
    <>
      {[0, 1, 2].map((i) => (
        <group key={i} ref={(g) => void (refs.current[i] = g)} position={[0, midY + (i - 1) * (tightGap + amp * 0.5), 0]}>
          <mesh material={glowMat(color, 1.8)}>
            <boxGeometry args={[width, barThickness, barThickness]} />
          </mesh>
          <mesh material={halos[i].m}>
            <planeGeometry args={[width * 1.08, barThickness * 9]} />
          </mesh>
          <mesh material={halos[i].m} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[width * 1.08, barThickness * 9]} />
          </mesh>
        </group>
      ))}
    </>
  )
}

function Gateway({ color, w, d, h }: ModelProps) {
  const span = Math.min(w, d) * 0.7
  const pw = 0.16
  return (
    <group>
      {[-1, 1].map((s) => (
        <mesh key={s} castShadow position={[(s * (span - pw)) / 2, h / 2, 0]} material={tintBody(color, 0.18)}>
          <boxGeometry args={[pw, h, pw * 1.6]} />
          <EdgeLines color={color} />
        </mesh>
      ))}
      <mesh castShadow position={[0, h - 0.07, 0]} material={tintBody(color, 0.18)}>
        <boxGeometry args={[span + 0.1, 0.14, pw * 1.8]} />
        <EdgeLines color={color} />
      </mesh>
      <GateBars color={color} width={span - pw * 2} height={h - 0.14} />
    </group>
  )
}

function FillRings({ r, bh, color }: { r: number; bh: number; color: string }) {
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const materials = useMemo(() => Array.from({ length: 2 }, () => new THREE.MeshStandardMaterial({
    color, emissive: color, emissiveIntensity: 2.2, toneMapped: false,
    transparent: true, depthWrite: false, opacity: 0,
  })), [color])
  useEffect(() => () => materials.forEach((material) => material.dispose()), [materials])

  useFrame(({ clock }) => {
    refs.current.forEach((m, i) => {
      if (!m) return
      const seconds = (clock.elapsedTime + i * 6) % 12
      const rise = Math.min(seconds / 11, 1)
      m.position.y = bh * rise
      m.scale.setScalar(THREE.MathUtils.lerp(r * 0.74 + 0.005, r, rise))
      materials[i].opacity = THREE.MathUtils.smoothstep(rise, 0, 1) * (1 - THREE.MathUtils.smoothstep(seconds, 11, 12))
    })
  })
  return (
    <>
      {materials.map((material, i) => (
        <mesh key={i} ref={(m) => void (refs.current[i] = m)} rotation={[Math.PI / 2, 0, 0]} material={material}>
          <torusGeometry args={[1, 0.01 / r, 6, 48]} />
        </mesh>
      ))}
    </>
  )
}

function Storage({ color, w, d, h }: ModelProps) {
  const r = Math.min(w, d) * 0.4
  const bh = h * 0.7
  return (
    <group>
      <mesh position={[0, bh / 2, 0]} material={tintBody(color, 0.22)}>
        <cylinderGeometry args={[r, r * 0.74, bh, 12, 1, true]} />
        <EdgeLines color={color} opacity={0.55} />
      </mesh>
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} material={tintBody(color, 0.22)}>
        <circleGeometry args={[r * 0.74, 40]} />
      </mesh>
      <mesh position={[0, bh, 0]} rotation={[Math.PI / 2, 0, 0]} material={glowMat(color, 2.2)}>
        <torusGeometry args={[r, 0.025, 8, 48]} />
      </mesh>
      <FillRings r={r} bh={bh} color={color} />
      <mesh position={[0, bh * 0.85, 0]} rotation={[-Math.PI / 2, 0, 0]} material={tintBody(color, 0.38)}>
        <circleGeometry args={[r * 0.95, 40]} />
      </mesh>
    </group>
  )
}

// Simplified coastlines in longitude/latitude.
const CONTINENTS = [
  [[-166, 65], [-141, 70], [-121, 69], [-96, 75], [-76, 70], [-57, 54], [-78, 44], [-81, 26], [-98, 18], [-83, 9], [-91, 12], [-110, 23], [-125, 44], [-135, 56]],
  [[-80, 11], [-65, 12], [-48, 2], [-35, -7], [-47, -25], [-55, -35], [-70, -55], [-75, -35], [-72, -18], [-81, -5]],
  [[-73, 81], [-29, 83], [-19, 75], [-43, 60], [-55, 64]],
  [[-17, 16], [-10, 31], [7, 37], [33, 31], [43, 12], [51, 11], [40, -9], [34, -24], [20, -35], [13, -20], [8, 3], [-5, 5]],
  [[-10, 36], [-9, 44], [1, 47], [9, 55], [5, 60], [22, 71], [34, 69], [29, 58], [50, 69], [95, 77], [123, 72], [178, 66], [164, 54], [143, 48], [128, 38], [119, 24], [106, 16], [103, 4], [93, 20], [78, 8], [70, 24], [56, 26], [47, 13], [34, 30], [27, 40], [15, 37], [8, 44]],
  [[113, -22], [122, -16], [136, -13], [142, -10], [153, -25], [149, -38], [132, -32], [115, -35]],
]

function globeMap() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  // Alpha encodes the strength of the light at each point on the globe.
  ctx.fillStyle = 'white'
  ctx.strokeStyle = 'white'
  ctx.scale(canvas.width / 360, canvas.height / 180)
  ctx.translate(180, 90)
  ctx.lineWidth = 1.9
  ctx.lineJoin = 'bevel'
  for (const coast of CONTINENTS) {
    ctx.beginPath()
    coast.forEach(([lon, lat], i) => i ? ctx.lineTo(lon, -lat) : ctx.moveTo(lon, -lat))
    ctx.closePath()
    ctx.globalAlpha = 0.11
    ctx.fill()
    ctx.globalAlpha = 0.95
    ctx.stroke()
  }
  ctx.globalAlpha = 0.24
  for (let lon = -180; lon < 180; lon += 30) ctx.fillRect(lon, -90, 0.7, 180)
  for (let lat = -60; lat <= 60; lat += 30) ctx.fillRect(-180, lat, 360, 0.7)
  const map = new THREE.CanvasTexture(canvas)
  map.wrapS = THREE.RepeatWrapping
  map.anisotropy = 4
  return map
}

function Earth({ color, w, d, h }: ModelProps) {
  const radius = Math.min(w, d, h) * 0.42
  const map = useMemo(globeMap, [])
  useEffect(() => () => map.dispose(), [map])
  const material = useMemo(() => {
    const surface = new MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    })
    const rim = normalView.dot(positionViewDirection).clamp().oneMinus().pow(4)
    const coast = texture(map).a
    const light = coast.pow(1.35).mul(3.8).add(rim.mul(4)).add(0.018)
    surface.colorNode = uniform(emissionColor(color)).mul(light)
    return surface
  }, [map, color])
  useEffect(() => () => material.dispose(), [material])
  return <group position-y={h / 2} rotation-z={0.18}>
    <Spin speed={0.10}>
      <mesh material={material}>
        <sphereGeometry args={[radius, 64, 32]} />
      </mesh>
    </Spin>
  </group>
}

const COIN_ORBIT = { a: 0.49, b: 0.37, tilt: 0.3, period: 16 }
const COIN_COUNT = 3

function OrbitingCoins({ color, size, coinR }: { color: string; size: number; coinR: number }) {
  const refs = useRef<(THREE.Group | null)[]>([])
  const tiltQ = useMemo(() => new THREE.Quaternion().setFromEuler(new THREE.Euler(COIN_ORBIT.tilt, 0, 0)), [])
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ clock }) => {
    const base = (clock.elapsedTime / COIN_ORBIT.period) * Math.PI * 2
    const a = COIN_ORBIT.a * size
    const b = COIN_ORBIT.b * size
    for (let i = 0; i < COIN_COUNT; i++) {
      const g = refs.current[i]
      if (!g) continue
      const th = base + (i / COIN_COUNT) * Math.PI * 2
      v.set(a * Math.cos(th), 0, b * Math.sin(th)).applyQuaternion(tiltQ)
      g.position.copy(v)
      g.rotation.y = clock.elapsedTime * 0.72 + i * Math.PI / 3
    }
  })
  return (
    <>
      {Array.from({ length: COIN_COUNT }, (_, i) => (
        <group key={i} ref={(g) => void (refs.current[i] = g)}>
          <mesh rotation-x={Math.PI / 2} material={tintBody(color, 0.46)}>
            <cylinderGeometry args={[coinR, coinR, coinR * 0.28, 12]} />
          </mesh>
          {[-1, 1].map(side => (
            <group key={side} position-z={side * coinR * 0.15} rotation-y={side < 0 ? Math.PI : 0}>
              <mesh material={glowMat(color, 1.55)}>
                <ringGeometry args={[coinR * 0.74, coinR * 0.97, 12, 1, Math.PI / 2]} />
              </mesh>
              <mesh rotation-z={Math.PI / 4} material={glowMat(color, 0.85)}>
                <planeGeometry args={[coinR * 0.54, coinR * 0.54]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </>
  )
}

function Bank({ color, w, d, h }: ModelProps) {
  const bw = Math.min(w, d) * 0.78
  const bd = Math.min(w, d) * 0.5
  const colH = h * 0.42
  const roof = useMemo(() => {
    const s = new THREE.Shape()
    s.moveTo(-bw / 2 - 0.04, 0)
    s.lineTo(bw / 2 + 0.04, 0)
    s.lineTo(0, h * 0.2)
    s.lineTo(-bw / 2 - 0.04, 0)
    const g = new THREE.ExtrudeGeometry(s, { depth: bd, bevelEnabled: false })
    g.translate(0, 0, -bd / 2)
    return g
  }, [bw, bd, h])
  useEffect(() => () => roof.dispose(), [roof])
  const base = h * 0.12
  return (
    <group position={[0, h * 0.08, 0]}>
      {[0, 1].map((k) => (
        <mesh key={k} position={[0, base * (k + 0.5) * 0.5, 0]} material={tintBody(color, 0.1)}>
          <boxGeometry args={[bw + 0.12 - k * 0.06, base * 0.5, bd + 0.12 - k * 0.06]} />
          <EdgeLines color={color} />
        </mesh>
      ))}
      {[-1.5, -0.5, 0.5, 1.5].map((k) => (
        <mesh key={k} position={[(k * bw) / 4.4, base + colH / 2, 0]} material={tintBody(color, 0.12)}>
          <boxGeometry args={[bw * 0.1, colH, bw * 0.1]} />
          <EdgeLines color={color} />
        </mesh>
      ))}
      <mesh position={[0, base + colH + 0.03, 0]} material={tintBody(color, 0.1)}>
        <boxGeometry args={[bw + 0.08, 0.06, bd + 0.04]} />
        <EdgeLines color={color} />
      </mesh>
      <mesh geometry={roof} position={[0, base + colH + 0.06, 0]} material={tintBody(color, 0.12)}>
        <EdgeLines color={color} />
      </mesh>
      <group position={[0, (base + colH + 0.06 + h * 0.2) / 2, 0]}>
        <OrbitingCoins color={color} size={Math.min(w, d)} coinR={h * 0.061} />
      </group>
    </group>
  )
}

function Chip({ color, w, d, h, seed }: ModelProps) {
  const scan = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (scan.current) scan.current.position.x = 0.142 * Math.sin(clock.elapsedTime * 0.82 + seed)
  })
  return <group scale={[w, h, d]} position-y={h * 0.48}>
    <EdgeLines color={color} box={[0.63, 0.23, 0.63]} />
    <mesh position-y={0.115} rotation-x={-Math.PI / 2} material={tintBody(color, 0.26, THREE.DoubleSide)}>
      <planeGeometry args={[0.63, 0.63]} />
    </mesh>
    <mesh position-y={0.133} material={tintBody(color, 0.20)}>
      <boxGeometry args={[0.36, 0.035, 0.36]} />
      <EdgeLines color={color} />
    </mesh>
    <mesh ref={scan} position-y={0.152} material={glowMat(color, 1.15)}>
      <boxGeometry args={[0.022, 0.006, 0.27]} />
    </mesh>
    {[0, 1, 2, 3].map(face => <group key={face} rotation-y={face * Math.PI / 2}>
      {[-1, 0, 1].map(i => <mesh key={i} position={[i * 0.16, -0.045, 0.355]} material={glowMat(color, 0.85)}>
        <boxGeometry args={[0.06, 0.034, 0.095]} />
      </mesh>)}
    </group>)}
  </group>
}

function cloudProfile() {
  const s = new THREE.Shape()
  s.moveTo(-0.31, 0)
  s.bezierCurveTo(-0.55, 0, -0.56, 0.32, -0.36, 0.36)
  s.bezierCurveTo(-0.36, 0.51, -0.22, 0.57, -0.115, 0.49)
  s.bezierCurveTo(-0.015, 0.79, 0.32, 0.74, 0.35, 0.45)
  s.bezierCurveTo(0.58, 0.41, 0.56, 0.015, 0.32, 0)
  s.closePath()
  return s
}

function makeCloudGeometry() {
  const contour = cloudProfile().getPoints(7)
  if (contour[0].equals(contour[contour.length - 1])) contour.pop()
  if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse()
  const n = contour.length
  const inward = contour.map((point, i) => {
    const dir = contour[(i + 1) % n].clone().sub(point).normalize()
    return new THREE.Vector2(-dir.y, dir.x)
  })
  function inset(width: number) {
    return contour.map((point, i) => {
      const join = inward[(i + n - 1) % n].clone().add(inward[i])
      return point.clone().addScaledVector(join, width / join.dot(inward[i]))
    })
  }
  const lip = inset(0.009)
  const cap = inset(0.023)
  const capFaces = THREE.ShapeUtils.triangulateShape(cap, [])
  const surfaces: number[] = []
  const rims: number[] = []
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const a = contour[i], b = contour[j]
    surfaces.push(
      a.x, a.y, -0.17, b.x, b.y, -0.17, b.x, b.y, 0.17,
      a.x, a.y, -0.17, b.x, b.y, 0.17, a.x, a.y, 0.17,
    )
  }
  for (const side of [-1, 1]) {
    function triangle(target: number[], a: THREE.Vector2, za: number, b: THREE.Vector2, zb: number, c: THREE.Vector2, zc: number) {
      target.push(a.x, a.y, side * za)
      if (side > 0) target.push(b.x, b.y, zb, c.x, c.y, zc)
      else target.push(c.x, c.y, -zc, b.x, b.y, -zb)
    }
    function strip(outer: THREE.Vector2[], outerZ: number, inner: THREE.Vector2[], innerZ: number) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        triangle(rims, outer[i], outerZ, outer[j], outerZ, inner[j], innerZ)
        triangle(rims, outer[i], outerZ, inner[j], innerZ, inner[i], innerZ)
      }
    }
    strip(contour, 0.17, lip, 0.18)
    strip(lip, 0.18, cap, 0.18)
    for (const [a, b, c] of capFaces) triangle(surfaces, cap[a], 0.18, cap[b], 0.18, cap[c], 0.18)
  }
  const geometry = new THREE.BufferGeometry()
  const positions = new THREE.Float32BufferAttribute([...surfaces, ...rims], 3)
  geometry.setAttribute('position', positions)
  geometry.addGroup(0, surfaces.length / 3, 0)
  geometry.addGroup(surfaces.length / 3, rims.length / 3, 1)
  geometry.computeVertexNormals()

  const target = geometry.clone()
  const moved = target.getAttribute('position')
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i)
    const top = THREE.MathUtils.smoothstep(y, 0.02, 0.49)
    const swell = -Math.sin(5.2 * x + 0.25)
    moved.setXYZ(i, x + top * (0.042 - 0.085 * x), y + top * 0.132 * swell, positions.getZ(i))
  }
  target.computeVertexNormals()
  geometry.morphAttributes.position = [moved]
  geometry.morphAttributes.normal = [target.getAttribute('normal')]
  target.dispose()
  geometry.computeBoundingSphere()
  return geometry
}

const cloudGeometry = makeCloudGeometry()

function Cloud({ color, w, d, h, seed, filled }: ModelProps & { filled?: boolean }) {
  const cloud = useRef<THREE.Mesh>(null)
  const rim = useMemo(() => {
    const material = new MeshBasicNodeMaterial({ side: THREE.DoubleSide, toneMapped: false })
    material.colorNode = uniform(emissionColor(color)).mul(select(frontFacing, 3.6, 0.32))
    return material
  }, [color])
  useEffect(() => () => rim.dispose(), [rim])
  const materials = useMemo(() => [
    tintBody(color, filled ? 0.09 : 0.065), rim,
  ], [color, filled, rim])
  useFrame(({ clock }) => {
    const weights = cloud.current?.morphTargetInfluences
    if (weights) weights[0] = 0.5 - 0.5 * Math.cos(clock.elapsedTime * 0.65 + seed)
  })
  return <mesh ref={cloud} args={[cloudGeometry]} material={materials} castShadow
    position-y={h * 0.095} rotation-y={0.12} scale={[w * 0.92, h * 1.13, d]} />
}

function ClusterShell({ color, w, d, h, filled }: ModelProps & { filled?: boolean }) {
  const span = Math.min(w, d, h)
  const nodeR = span * 0.12
  const nodeH = span * 0.13
  const nodes = useMemo(() => {
    const out: THREE.Vector3[] = []
    const a = span * 0.27
    const lowY = span * 0.22
    const highY = span * 0.72
    for (const [x, z] of [[-a, -a], [a, -a], [-a, a], [a, a]]) out.push(new THREE.Vector3(x, lowY, z))
    const b = a * 1.25
    for (const [x, z] of [[0, -b], [b, 0], [0, b], [-b, 0]]) out.push(new THREE.Vector3(x, highY, z))
    return out
  }, [span])
  const struts = useMemo(() => {
    const pairs: [number, number][] = [
      [0, 1], [1, 3], [3, 2], [2, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 4], [1, 5], [3, 5], [3, 6], [2, 6], [2, 7], [0, 7],
    ]
    const pos: number[] = []
    const corner = (from: THREE.Vector3, to: THREE.Vector3) => {
      const step = Math.PI / 3
      const direction = Math.atan2(to.x - from.x, to.z - from.z)
      const angle = Math.round((direction - step / 2) / step) * step + step / 2
      const y = to.y < from.y ? -nodeH / 2 : nodeH / 2
      return [from.x + nodeR * Math.sin(angle), from.y + y, from.z + nodeR * Math.cos(angle)]
    }
    for (const [i, j] of pairs) pos.push(...corner(nodes[i], nodes[j]), ...corner(nodes[j], nodes[i]))
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    return g
  }, [nodes, nodeR, nodeH])
  useEffect(() => () => struts.dispose(), [struts])
  return (
    <group position={[0, (h - span) / 2, 0]}>
      <Spin speed={0.105}>
        <lineSegments geometry={struts}>
          <lineBasicMaterial color={emissionColor(color, 2.4)} transparent opacity={filled ? 0.75 : 0.62} toneMapped={false} />
        </lineSegments>
        {nodes.map((p, i) => (
          <group key={i} position={p}>
            <mesh rotation={[0, Math.PI / 6, 0]} material={tintBody(color, 0.14)}>
              <cylinderGeometry args={[nodeR, nodeR, nodeH, 6]} />
              <EdgeLines color={color} threshold={10} opacity={filled ? 1 : 0.85} />
            </mesh>
            <mesh position={[0, nodeH / 2 + 0.002, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]} material={glowMat(color, filled ? 1.6 : 1.1)}>
              <circleGeometry args={[nodeR * 0.38, 6]} />
            </mesh>
          </group>
        ))}
      </Spin>
    </group>
  )
}

export function ComponentModel(props: ModelProps & { filled?: boolean }) {
  switch (props.type) {
    case 'view': return <group scale={[props.w, props.h, props.d]}><ViewModel {...props} /></group>
    case 'module': return <group scale={[props.w, props.h, props.d]}><ModuleModel {...props} /></group>
    case 'code-dependency': return <group scale={[props.w, props.h, props.d]}><DependencyModel {...props} /></group>
    case 'algorithm': return <group scale={[props.w, props.h, props.d]}><AlgorithmModel {...props} /></group>
    case 'handler': return <group scale={[props.w, props.h, props.d]}><HandlerModel {...props} /></group>
    case 'file-system': return <group scale={[props.w, props.h, props.d]}><FileSystemModel {...props} /></group>
    case 'sql-database':
    case 'nosql-database':
      return <Database {...props} />
    case 'cache':
      return <Cache {...props} />
    case 'queue':
      return <Queue {...props} />
    case 'asset-service': return <Rack {...props} emblem="assets" />
    case 'page-service':
      return <Rack {...props} emblem="pages" />
    case 'server':
      return <Rack {...props} />
    case 'compute':
      return <Compute {...props} />
    case 'function':
      return <Func {...props} />
    case 'gpu':
      return <Gpu {...props} />
    case 'load-balancer':
      return <LoadBalancer {...props} />
    case 'gateway':
      return <Gateway {...props} />
    case 'cdn':
      return <Earth {...props} />
    case 'client':
      return <WebClient {...props} />
    case 'desktop-app':
      return <DesktopApp {...props} />
    case 'mobile-app':
      return <MobileApp {...props} />
    case 'storage':
      return <Storage {...props} />
    case 'payments':
      return <Bank {...props} />
    case 'cloud':
      return <Cloud {...props} />
    case 'auth':
      return <Auth {...props} />
    case 'firewall':
      return <Firewall {...props} />
    case 'search':
      return <Search {...props} />
    case 'warehouse':
      return <Warehouse {...props} />
    case 'vector-database':
      return <VectorDb {...props} />
    case 'timeseries-database':
      return <TimeSeriesDb {...props} />
    case 'cold-storage':
      return <ColdStorage {...props} />
    case 'iot':
      return <IotDevice {...props} />
    case 'observability':
      return <Monitor {...props} />
    case 'messaging':
      return <Messaging {...props} />
    case 'cicd':
      return <BuildDeploy {...props} />
    case 'git':
      return <GitServer {...props} />
    case 'registry':
      return <Registry {...props} />
    case 'cluster':
      return <ClusterShell {...props} />
    default:
      return <Chip {...props} />
  }
}

export function MiniProxy({ type, color, size, theme }: { theme?: ThemeId; type: string; color?: string; size: number }) {
  const col = resolveColor(color, theme)
  const t = CATALOG_BY_TYPE[type]
  if (t?.container)
    return (
      <mesh position={[0, size * 0.2, 0]}>
        <boxGeometry args={[size, size * 0.4, size]} />
        <meshBasicMaterial color={col} wireframe transparent opacity={0.6} toneMapped={false} />
      </mesh>
    )
  const round = type.includes('database') || type === 'cache' || type === 'storage'
  return (
    <mesh position={[0, size * 0.35, 0]} material={glowMat(col, 1.2)}>
      {round ? <cylinderGeometry args={[size * 0.4, size * 0.4, size * 0.7, 12]} /> : <boxGeometry args={[size * 0.7, size * 0.7, size * 0.7]} />}
    </mesh>
  )
}

export function isContainerType(type: string) {
  return !!typeInfo(type).container
}
