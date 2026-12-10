import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { accentTones, emissionColor } from './accentTones'
import { EdgeLines, glowMat, tintBody, type ModelProps } from './models'

type Face = 'browser' | 'desktop' | 'phone' | 'keyboard'

function paintFace(face: Face, accent: string) {
  const canvas = document.createElement('canvas')
  const [w, h] = face === 'phone' ? [240, 480] : face === 'keyboard' ? [480, 220] : [480, 280]
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const box = (x: number, y: number, width: number, height: number, r: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x, y, width, height, r)
    ctx.fill()
  }
  const tone = accentTones(accent)
  const background = tone(0.075, 0.35) + '78'
  const panel = tone(0.17, 0.46) + 'ad'
  const raised = tone(0.28, 0.56)
  const muted = tone(0.61, 0.42)
  const text = tone(0.91, 0.32)
  const stripe = (x: number, y: number, width: number, color = muted) => box(x, y, width, 5, 2, color)
  ctx.beginPath()
  ctx.roundRect(0, 0, w, h, face === 'phone' ? 25 : 10)
  ctx.clip()
  box(0, 0, w, h, 0, background)
  if (face === 'browser') {
    box(0, 0, w, 75, 0, panel)
    ;[accent, muted, text].forEach((c, i) => box(12 + i * 19, 12, 12, 12, 6, c))
    box(78, 5, 98, 29, 6, raised)
    stripe(91, 16, 63, text)
    stripe(190, 16, 44)
    box(13, 40, 454, 23, 11, background)
    box(23, 47, 9, 9, 4, accent)
    stripe(44, 49, 142)
    box(16, 92, 180, 169, 10, panel)
    ctx.fillStyle = tone(0.37)
    ctx.beginPath()
    ctx.moveTo(22, 231)
    ctx.lineTo(89, 148)
    ctx.lineTo(155, 231)
    ctx.fill()
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.moveTo(76, 231)
    ctx.lineTo(137, 166)
    ctx.lineTo(190, 231)
    ctx.fill()
    box(46, 115, 28, 28, 14, text)
    box(218, 103, 179, 13, 4, text)
    ;[230, 192, 215].forEach((n, i) => stripe(218, 139 + i * 20, n))
    box(218, 216, 101, 30, 8, accent)
  } else if (face === 'desktop') {
    box(0, 0, 95, h, 0, panel)
    box(13, 20, 27, 27, 7, accent)
    for (let i = 0; i < 4; i++) {
      if (i === 0) box(5, 66, 84, 27, 4, raised)
      box(13, 74 + i * 39, 10, 10, 2, i === 0 ? accent : muted)
      stripe(32, 77 + i * 39, 44)
    }
    box(113, 20, 167, 13, 3, text)
    box(113, 54, 349, 150, 7, panel)
    for (let i = 0; i < 3; i++) box(127, 84 + i * 39, 321, 2, 1, raised)
    ctx.beginPath()
    ;[148, 143, 156, 119, 129, 94, 109, 78, 85, 65].forEach((y, i) =>
      i ? ctx.lineTo(129 + i * 35, y) : ctx.moveTo(129, y))
    ctx.strokeStyle = accent
    ctx.lineWidth = 7
    ctx.lineJoin = 'round'
    ctx.stroke()
    stripe(116, 225, 89)
    box(116, 245, 334, 9, 4, raised)
  } else if (face === 'phone') {
    box(77, 10, 86, 17, 9, background)
    stripe(17, 16, 29, text)
    box(198, 13, 23, 10, 3, text)
    box(18, 61, 131, 14, 4, text)
    box(15, 97, 210, 132, 16, panel)
    stripe(33, 119, 65)
    for (let i = 0; i < 3; i++) {
      box(16, 249 + i * 54, 35, 35, 10, raised)
      stripe(66, 254 + i * 54, 126 - i * 11, text)
      stripe(66, 270 + i * 54, 76)
    }
    box(0, 418, w, 62, 0, panel)
    for (let i = 0; i < 3; i++) box(42 + i * 71, 431, 14, 14, 5, i === 0 ? accent : muted)
    box(85, 463, 70, 5, 3, text)
  } else {
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 12; col++) box(16 + col * 38, 13 + row * 29, 32, 21, 3, raised)
    }
    box(161, 135, 158, 67, 7, raised)
    box(164, 138, 152, 61, 6, background)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function Interface({ face, color, w, h, z }: { face: Face; color: string; w: number; h: number; z: number }) {
  const texture = useMemo(() => paintFace(face, color), [face, color])
  useEffect(() => () => texture.dispose(), [texture])
  return <mesh position-z={z}>
    <planeGeometry args={[w, h]} />
    <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
  </mesh>
}

function Shell({ w, h, depth, radius, color }: { w: number; h: number; depth: number; radius: number; color: string }) {
  const shape = useMemo(() => {
    const s = new THREE.Shape()
    const x = w / 2, y = h / 2, r = radius
    s.moveTo(-x + r, -y)
    s.lineTo(x - r, -y)
    s.lineTo(x, -y + r)
    s.lineTo(x, y - r)
    s.lineTo(x - r, y)
    s.lineTo(-x + r, y)
    s.lineTo(-x, y - r)
    s.lineTo(-x, -y + r)
    s.lineTo(-x + r, -y)
    return s
  }, [w, h, radius])
  return <mesh castShadow position-z={-depth / 2} material={tintBody(color, 0.07)}>
    <extrudeGeometry args={[shape, { depth, bevelEnabled: false }]} />
    <EdgeLines color={color} />
  </mesh>
}

// Horizontal bearing of the gallery focus camera.
const front = Math.atan2(0.62, 0.95) - 0.18

export function WebClient({ color, w, d, h, seed }: ModelProps) {
  const bar = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime * 0.75 + seed
    bar.current!.scale.x = 0.5 - 0.45 * Math.cos(t)
  })
  return <group scale={[w, h, d]}>
    <group position-y={0.54} rotation={[-0.12, front, 0, 'YXZ']}>
      <Shell w={0.91} h={0.56} depth={0.038} radius={0.028} color={color} />
      <Interface face="browser" color={color} w={0.89} h={0.54} z={0.0205} />
      <group ref={bar} position={[-0.445, 0.126, 0.022]}>
        <mesh position-x={0.445} material={glowMat(color, 0.75)}><planeGeometry args={[0.89, 0.011]} /></mesh>
      </group>
    </group>
  </group>
}

export function DesktopApp({ color, w, d, h, seed }: ModelProps) {
  const meter = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime * 0.73 + seed
    meter.current!.scale.x = 0.53 + 0.39 * Math.sin(t)
  })
  return <group scale={[w, h, d]}>
    <group rotation-y={front} scale={0.89}>
      <group position={[0, 0.085, 0.035]} rotation-x={-Math.PI / 2}>
        <Shell w={0.85} h={0.55} depth={0.067} radius={0.036} color={color} />
        <Interface face="keyboard" color={color} w={0.8} h={0.49} z={0.035} />
      </group>
      <group position={[0, 0.398, -0.265]} rotation-x={-0.22}>
        <Shell w={0.85} h={0.575} depth={0.044} radius={0.029} color={color} />
        <Interface face="desktop" color={color} w={0.794} h={0.498} z={0.0235} />
        <group ref={meter} position={[-0.205, -0.195, 0.025]}>
          <mesh position-x={0.273} material={glowMat(color, 0.8)}><planeGeometry args={[0.546, 0.016]} /></mesh>
        </group>
      </group>
    </group>
  </group>
}

export function MobileApp({ color, w, h, d, seed }: ModelProps) {
  const chart = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    chart.current?.children.forEach((bar, i) => {
      const height = 0.072 + 0.038 * Math.sin(clock.elapsedTime * 1.05 + seed - i * 0.8)
      bar.scale.y = height
      bar.position.y = height / 2
    })
  })
  return <group scale={[w, h, d]}>
    <group rotation={[-0.16, front, -0.035, 'YXZ']} position-y={0.51}>
      <Shell w={0.425} h={0.843} depth={0.075} radius={0.055} color={color} />
      <Interface face="phone" color={color} w={0.392} h={0.8} z={0.039} />
      <group ref={chart} position={[0, 0.053, 0.0405]}>
        {[-2, -1, 0, 1, 2].map(i => (
          <mesh key={i} position={[i * 0.057, 0.036, 0]} scale-y={0.072} material={glowMat(color, 0.75)}>
            <planeGeometry args={[0.033, 1]} />
          </mesh>
        ))}
      </group>
      <mesh position={[0.215, 0.12, 0]} material={glowMat(color, 0.45)}><boxGeometry args={[0.008, 0.092, 0.023]} /></mesh>
      <mesh position={[-0.136, 0.33, -0.047]} rotation-x={Math.PI / 2} material={tintBody(color, 0.18)}>
        <cylinderGeometry args={[0.043, 0.043, 0.025, 24]} />
      </mesh>
    </group>
  </group>
}

export function IotDevice({ color, h, w, d, seed }: ModelProps) {
  const rings = useMemo(() => Array.from({ length: 2 }, () => new THREE.MeshBasicMaterial({
    color: emissionColor(color, 3.3), side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
  })), [color])
  useEffect(() => () => rings.forEach(material => material.dispose()), [rings])
  const signals = useRef<(THREE.Mesh | null)[]>([])
  useFrame(({ clock }) => {
    signals.current.forEach((signal, i) => {
      if (!signal) return
      const phase = (clock.elapsedTime / 3.6 + seed + i / 2) % 1
      signal.scale.setScalar(0.22 + 0.78 * phase)
      signal.position.y = 0.36 + 0.42 * phase
      rings[i].opacity = 0.8 * Math.sin(Math.PI * phase) ** 2
    })
  })
  return <group scale={[w, h, d]} rotation-y={front}>
    <mesh position-y={0.24} material={tintBody(color, 0.11)}>
      <cylinderGeometry args={[0.31, 0.35, 0.21, 8]} />
      <EdgeLines color={color} />
    </mesh>
    <mesh position-y={0.354} material={glowMat(color, 1.2)}>
      <cylinderGeometry args={[0.074, 0.085, 0.028, 8]} />
    </mesh>
    {rings.map((material, i) => (
      <mesh key={i} material={material} ref={mesh => { signals.current[i] = mesh }} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.40, 0.42, 8]} />
      </mesh>
    ))}
  </group>
}
