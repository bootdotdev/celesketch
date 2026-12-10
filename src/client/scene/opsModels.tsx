import { accentTones, emissionColor } from './accentTones'

import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { abs, clamp, float, fract, length, mix, pow, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { EdgeLines, bodyMat, glowMat, tintBody, type ModelProps } from './models'

const ECG_SWEEP_PERIOD = 3.6
const ECG_BEAT_CENTERS = [0.27, 0.72]

function ecgWaveform(u: number): number {
  let y = -0.07
  for (const c of ECG_BEAT_CENTERS) {
    const p = u - c
    y += 0.085 * Math.exp(-Math.pow((p + 0.105) / 0.024, 2))
    y -= 0.095 * Math.exp(-Math.pow((p + 0.03) / 0.011, 2))
    y += 0.48 * Math.exp(-Math.pow(p / 0.013, 2))
    y -= 0.21 * Math.exp(-Math.pow((p - 0.027) / 0.012, 2))
    y += 0.13 * Math.exp(-Math.pow((p - 0.108) / 0.032, 2))
  }
  return y
}

function buildEcgRibbon(sw: number, sh: number, halfWidth: number, samples = 320): THREE.BufferGeometry {
  const padX = sw * 0.045
  const spanX = sw - padX * 2
  const pts: [number, number][] = []
  for (let i = 0; i <= samples; i++) {
    const u = i / samples
    pts.push([-sw / 2 + padX + u * spanX, ecgWaveform(u) * sh])
  }
  const positions = new Float32Array((samples + 1) * 2 * 3)
  const uvs = new Float32Array((samples + 1) * 2 * 2)
  const indices: number[] = []
  for (let i = 0; i <= samples; i++) {
    const prev = pts[Math.max(0, i - 1)]
    const curr = pts[i]
    const next = pts[Math.min(samples, i + 1)]
    let tx = next[0] - prev[0]
    let ty = next[1] - prev[1]
    const len = Math.hypot(tx, ty) || 1
    tx /= len
    ty /= len
    const nx = -ty
    const ny = tx
    const v0 = i * 2
    const v1 = v0 + 1
    positions[v0 * 3] = curr[0] + nx * halfWidth
    positions[v0 * 3 + 1] = curr[1] + ny * halfWidth
    positions[v0 * 3 + 2] = 0
    positions[v1 * 3] = curr[0] - nx * halfWidth
    positions[v1 * 3 + 1] = curr[1] - ny * halfWidth
    positions[v1 * 3 + 2] = 0
    const u = i / samples
    uvs[v0 * 2] = u
    uvs[v0 * 2 + 1] = 0
    uvs[v1 * 2] = u
    uvs[v1 * 2 + 1] = 1
    if (i < samples) {
      const a = v0
      const b = v1
      const c = v0 + 2
      const d = v1 + 2
      indices.push(a, b, c, b, d, c)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  g.setIndex(indices)
  return g
}

function buildScreenGrid(sw: number, sh: number): THREE.BufferGeometry {
  const pos: number[] = []
  const cols = 6
  const rows = 4
  for (let i = 1; i < cols; i++) {
    const x = -sw / 2 + (sw * i) / cols
    pos.push(x, -sh / 2, 0, x, sh / 2, 0)
  }
  for (let j = 1; j < rows; j++) {
    const y = -sh / 2 + (sh * j) / rows
    pos.push(-sw / 2, y, 0, sw / 2, y, 0)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return g
}

export function Monitor({ color, w, d, h }: ModelProps) {
  const s = Math.min(w, d)
  const bw = s * 0.82
  const footH = h * 0.055
  const bh = h * 0.65
  const zBack = -s * 0.24
  const zFrontBot = s * 0.28
  const zFrontTop = s * 0.02
  const chinH = bh * 0.12

  const dy = bh - chinH
  const dz = zFrontTop - zFrontBot
  const faceH = Math.hypot(dy, dz)
  const tilt = Math.atan2(-dz, dy)
  const faceCenterY = footH + (chinH + bh) / 2
  const faceCenterZ = (zFrontBot + zFrontTop) / 2

  const sw = bw * 0.66
  const sh = faceH * 0.74
  const screenX = -bw * 0.11
  const stripX = bw * 0.35

  const chassisGeo = useMemo(() => {
    const shape = new THREE.Shape()
    shape.moveTo(zBack, 0)
    shape.lineTo(zFrontBot, 0)
    shape.lineTo(zFrontBot, chinH)
    shape.lineTo(zFrontTop, bh)
    shape.lineTo(zBack + 0.05, bh)
    shape.lineTo(zBack, bh - 0.07)
    shape.closePath()
    const g = new THREE.ExtrudeGeometry(shape, { depth: bw, bevelEnabled: false })
    g.translate(0, 0, -bw / 2)
    // rotateY(-PI/2) maps (sx, sy, sz) -> (-sz, sy, sx), putting profile in YZ and width in X
    g.rotateY(-Math.PI / 2)
    return g
  }, [bw, bh, chinH, zBack, zFrontBot, zFrontTop])

  const ecgRibbonGeo = useMemo(() => buildEcgRibbon(sw, sh, 0.0185), [sw, sh])
  const gridGeo = useMemo(() => buildScreenGrid(sw * 0.96, sh * 0.92), [sw, sh])

  useEffect(
    () => () => {
      chassisGeo.dispose()
      ecgRibbonGeo.dispose()
      gridGeo.dispose()
    },
    [chassisGeo, ecgRibbonGeo, gridGeo],
  )

  const ecgShader = useMemo(() => {
    const uHead = uniform(0)
    const baseCol = new THREE.Color(color)
    const u = uv().x
    const v = uv().y
    const age = fract(uHead.sub(u))
    const trail = pow(clamp(float(1).sub(age.div(0.84)), 0, 1), 1.65)
    const eraseGap = float(1).sub(smoothstep(0.8, 0.88, age))
    const hot = float(1).sub(smoothstep(0.0, 0.065, age))
    const margin = smoothstep(0.0, 0.035, u).mul(float(1).sub(smoothstep(0.965, 1.0, u)))
    const across = float(1).sub(smoothstep(0.16, 0.5, abs(v.sub(0.5))))
    const alpha = clamp(trail.mul(eraseGap).mul(margin).mul(across), 0, 1)

    const tint = vec3(baseCol.r, baseCol.g, baseCol.b)
    const white = vec3(1)
    const col = mix(tint, white, hot.mul(0.82)).mul(float(0.85).add(trail.mul(2.5)).add(hot.mul(2.2)))

    const mat = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    mat.colorNode = col
    mat.opacityNode = alpha
    return { mat, uHead }
  }, [color])

  const dynMats = useMemo(() => {
    const head = new THREE.MeshStandardMaterial({
      color: '#fbfbfb',
      emissive: '#fbfbfb',
      emissiveIntensity: 3.8,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    })
    const headHalo = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      toneMapped: false,
    })
    const pulseLed = new THREE.MeshStandardMaterial({
      color: '#111111',
      emissive: color,
      emissiveIntensity: 0.4,
      toneMapped: false,
    })
    const metricBar = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 1.4,
      toneMapped: false,
    })
    const screenBg = new THREE.MeshStandardMaterial({
      color: '#050505',
      emissive: color,
      emissiveIntensity: 0.015,
      metalness: 0.12,
      roughness: 0.72,
    })
    return { head, headHalo, pulseLed, metricBar, screenBg }
  }, [color])

  useEffect(
    () => () => {
      ecgShader.mat.dispose()
      dynMats.head.dispose()
      dynMats.headHalo.dispose()
      dynMats.pulseLed.dispose()
      dynMats.metricBar.dispose()
      dynMats.screenBg.dispose()
    },
    [ecgShader, dynMats],
  )

  const headRef = useRef<THREE.Group>(null)
  const padX = sw * 0.045
  const spanX = sw - padX * 2

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const uHead = (t / ECG_SWEEP_PERIOD) % 1
    ecgShader.uHead.value = uHead

    if (headRef.current) {
      headRef.current.position.set(-sw / 2 + padX + uHead * spanX, ecgWaveform(uHead) * sh, 0.017)
      const edge = Math.min(1, uHead / 0.045, (1 - uHead) / 0.045)
      const a = edge * edge * (3 - 2 * edge)
      dynMats.head.opacity = a
      dynMats.headHalo.opacity = 0.42 * a
      headRef.current.scale.setScalar(0.55 + 0.45 * a)
    }

    let beatGlow = 0
    for (const c of ECG_BEAT_CENTERS) {
      const dtBeat = (uHead - c + 1) % 1
      if (dtBeat < 0.24) {
        const rise = Math.min(1, dtBeat / 0.025)
        const fall = Math.exp(-dtBeat * 14)
        beatGlow = Math.max(beatGlow, rise * fall)
      }
    }
    dynMats.pulseLed.emissiveIntensity = 0.28 + 3.2 * beatGlow
    dynMats.metricBar.emissiveIntensity = 1.0 + 0.7 * (0.5 + 0.5 * Math.sin(t * 1.4))
  })

  const handleY = footH + bh
  const handleRise = h * 0.115
  const handleSpan = bw * 0.58
  const handleZ = (zBack + zFrontTop) * 0.5 + 0.02
  const bezelThick = 0.024
  const chassisMat = tintBody(color, 0.1)

  return (
    <group rotation={[0, 0.14, 0]}>
      <mesh position={[0, footH * 0.5, (zBack + zFrontBot) * 0.5]} material={tintBody(color)}>
        <boxGeometry args={[bw * 0.84, footH, (zFrontBot - zBack) * 0.82]} />
        <EdgeLines color={color} opacity={0.55} />
      </mesh>

      <mesh castShadow position={[0, footH, 0]} geometry={chassisGeo} material={chassisMat}>
        <EdgeLines color={color} threshold={18} />
      </mesh>

      <group position={[0, handleY, handleZ]}>
        {[-1, 1].map((sgn) => (
          <mesh key={sgn} castShadow position={[(sgn * handleSpan) / 2, handleRise / 2, 0]} material={chassisMat}>
            <boxGeometry args={[0.056, handleRise, 0.07]} />
            <EdgeLines color={color} opacity={0.85} />
          </mesh>
        ))}
        <mesh castShadow position={[0, handleRise + 0.024, 0]} material={chassisMat}>
          <boxGeometry args={[handleSpan + 0.056, 0.048, 0.074]} />
          <EdgeLines color={color} />
        </mesh>
        <mesh position={[0, handleRise + 0.049, 0]} rotation={[-Math.PI / 2, 0, 0]} material={glowMat(color, 1.5)}>
          <planeGeometry args={[handleSpan * 0.72, 0.016]} />
        </mesh>
      </group>

      {[-1, 1].map((sgn) => (
        <mesh
          key={sgn}
          position={[sgn * (bw / 2 + 0.004), footH + bh * 0.24, (zBack + zFrontBot) * 0.5]}
          rotation={[0, sgn > 0 ? Math.PI / 2 : -Math.PI / 2, 0]}
          material={glowMat(color, 1.25)}
        >
          <planeGeometry args={[(zFrontBot - zBack) * 0.68, 0.018]} />
        </mesh>
      ))}

      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[0, footH + bh * (0.32 + i * 0.16), zBack - 0.004]} rotation={[0, Math.PI, 0]} material={glowMat(color, 0.75)}>
          <planeGeometry args={[bw * 0.56, 0.014]} />
        </mesh>
      ))}

      <group position={[0, faceCenterY, faceCenterZ]} rotation={[-tilt, 0, 0]}>
        <group position={[screenX, 0, 0]}>
          <mesh position={[0, 0, 0.004]} material={dynMats.screenBg}>
            <planeGeometry args={[sw, sh]} />
          </mesh>
          {[
            [0, sh / 2 + bezelThick / 2, sw + bezelThick * 2, bezelThick],
            [0, -(sh / 2 + bezelThick / 2), sw + bezelThick * 2, bezelThick],
            [-(sw / 2 + bezelThick / 2), 0, bezelThick, sh],
            [sw / 2 + bezelThick / 2, 0, bezelThick, sh],
          ].map(([bx, by, wBar, hBar], idx) => (
            <mesh key={idx} position={[bx, by, 0.012]} material={tintBody(color, 0.15)}>
              <boxGeometry args={[wBar, hBar, 0.02]} />
              <EdgeLines color={color} opacity={0.9} />
            </mesh>
          ))}
          <lineSegments geometry={gridGeo} position={[0, 0, 0.007]} raycast={() => null}>
            <lineBasicMaterial color={color} transparent opacity={0.14} toneMapped={false} />
          </lineSegments>
          <mesh position={[0, -0.07 * sh, 0.008]}>
            <planeGeometry args={[sw * 0.92, 0.004]} />
            <meshBasicMaterial color={color} transparent opacity={0.2} toneMapped={false} />
          </mesh>
          <mesh geometry={ecgRibbonGeo} position={[0, 0, 0.012]} material={ecgShader.mat} />
          <group ref={headRef} position={[0, 0, 0.017]}>
            <mesh material={dynMats.head}>
              <sphereGeometry args={[0.021, 14, 10]} />
            </mesh>
            <mesh material={dynMats.headHalo}>
              <sphereGeometry args={[0.042, 12, 10]} />
            </mesh>
          </group>
        </group>

        <group position={[stripX, 0, 0]}>
          <mesh position={[0, sh * 0.34, 0.01]} material={dynMats.pulseLed}>
            <sphereGeometry args={[0.031, 14, 10]} />
          </mesh>
          <mesh position={[0, sh * 0.34, 0.006]} material={glowMat(color, 1.3)}>
            <ringGeometry args={[0.037, 0.046, 24]} />
          </mesh>

          <mesh position={[0, sh * 0.13, 0.008]} material={dynMats.metricBar}>
            <planeGeometry args={[bw * 0.13, 0.026]} />
          </mesh>
          <mesh position={[-bw * 0.015, sh * 0.03, 0.008]} material={glowMat('#ffffff', 1.4)}>
            <planeGeometry args={[bw * 0.1, 0.016]} />
          </mesh>
          <mesh position={[0, -sh * 0.05, 0.008]} material={glowMat(color, 1.1)}>
            <planeGeometry args={[bw * 0.13, 0.016]} />
          </mesh>

          {[-0.22, -0.38].map((ry, idx) => (
            <group key={idx} position={[0, sh * ry, 0.014]} rotation={[Math.PI / 2, 0, 0]}>
              <mesh material={bodyMat('#131313', 0.65, 0.35)}>
                <cylinderGeometry args={[0.037, 0.041, 0.026, 20]} />
              </mesh>
              <mesh position={[0, 0.014, 0]} rotation={[-Math.PI / 2, 0, 0]} material={glowMat(idx === 0 ? color : '#ffffff', 1.5)}>
                <ringGeometry args={[0.027, 0.035, 20]} />
              </mesh>
            </group>
          ))}
        </group>
      </group>
    </group>
  )
}

function NeonBar({
  from,
  to,
  z,
  thickness,
  depth = 0.011,
  extend = 0,
  material,
}: {
  from: [number, number]
  to: [number, number]
  z: number
  thickness: number
  depth?: number
  extend?: number
  material: THREE.Material
}) {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const len = Math.hypot(dx, dy)
  const angle = Math.atan2(dy, dx)
  return (
    <mesh position={[(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, z]} rotation={[0, 0, angle]} material={material}>
      <boxGeometry args={[len + extend, thickness, depth]} />
    </mesh>
  )
}

const MSG_PULSE_PERIOD = 4.6
const MSG_SCALE_MIN = 0.87
const MSG_SCALE_MAX = 1.0
const MSG_BOB_AMP = 0.055
const MSG_BOB_SPEED = 1.05
const MSG_SPIN_SPEED = 0.24

export function Messaging({ color, w, d, h }: ModelProps) {
  const s = Math.min(w, d)
  const ew = s * 1.12
  const eh = ew * 0.68
  const et = 0.088
  const vTipY = -eh * 0.06

  const innerAura = useMemo(() => {
    const uBreath = uniform(0.5)
    const c = new THREE.Color(color)
    const p = uv().sub(vec2(0.5, 0.48))
    const dist = length(vec2(p.x.mul(1.15), p.y.mul(1.45)))
    const radial = float(1).sub(smoothstep(0.05, 0.62, dist))
    const edgeFade = smoothstep(0.0, 0.08, uv().x)
      .mul(float(1).sub(smoothstep(0.92, 1.0, uv().x)))
      .mul(smoothstep(0.0, 0.08, uv().y))
      .mul(float(1).sub(smoothstep(0.92, 1.0, uv().y)))
    const mat = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    mat.colorNode = vec3(c.r, c.g, c.b).mul(float(0.85).add(uBreath.mul(0.55)))
    mat.opacityNode = radial.mul(radial).mul(edgeFade).mul(float(0.14).add(uBreath.mul(0.16)))
    return { mat, uBreath }
  }, [color])

  const mats = useMemo(() => {
    const body = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#070707').lerp(new THREE.Color(color), 0.08),
      emissive: color,
      emissiveIntensity: 0.04,
      metalness: 0.45,
      roughness: 0.42,
    })
    const flapEdge = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 2.0,
      toneMapped: false,
    })
    const seal = new THREE.MeshStandardMaterial({
      color: '#eaeaea',
      emissive: '#eaeaea',
      emissiveIntensity: 2.1,
      toneMapped: false,
    })
    return { body, flapEdge, seal }
  }, [color])

  useEffect(
    () => () => {
      innerAura.mat.dispose()
      mats.body.dispose()
      mats.flapEdge.dispose()
      mats.seal.dispose()
    },
    [innerAura, mats],
  )

  const animRef = useRef<THREE.Group>(null)

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const breath = 0.5 + 0.5 * Math.sin(t * ((Math.PI * 2) / MSG_PULSE_PERIOD))
    const smooth = breath * breath * (3 - 2 * breath)

    if (animRef.current) {
      animRef.current.position.y = h * 0.5 + Math.sin(t * MSG_BOB_SPEED) * MSG_BOB_AMP
      animRef.current.rotation.y = 0.38 + t * MSG_SPIN_SPEED
      animRef.current.scale.setScalar(MSG_SCALE_MIN + (MSG_SCALE_MAX - MSG_SCALE_MIN) * smooth)
    }

    innerAura.uBreath.value = smooth
    mats.body.emissiveIntensity = 0.03 + 0.05 * smooth
    mats.flapEdge.emissiveIntensity = 1.65 + 1.25 * smooth
    mats.seal.emissiveIntensity = 1.6 + 1.4 * smooth
  })

  const rimThick = 0.017
  const cornerX = ew / 2 - rimThick * 0.45
  const cornerY = eh / 2 - rimThick * 0.45
  const lowerJoinX = cornerX * 0.34
  const lowerJoinY = vTipY + (cornerY - vTipY) * 0.34
  const rimMat = glowMat(color, 1.9)
  const creaseMat = glowMat(color, 1.25)

  return (
    <group ref={animRef} position={[0, h * 0.5, 0]} rotation={[0, 0.38, 0]}>
      <group rotation={[0.05, 0, -0.025]}>
        <mesh castShadow material={mats.body}>
          <boxGeometry args={[ew, eh, et]} />
          <EdgeLines color={color} />
        </mesh>

        {([1, -1] as const).map((side) => {
          const faceBase = side * (et / 2)
          const rimZ = side * (et / 2 + 0.004)
          const flapZ = side * (et / 2 + 0.006)
          const creaseZ = side * (et / 2 + 0.005)
          return (
            <group key={side}>
              <mesh position={[0, 0, faceBase + side * 0.002]} material={innerAura.mat}>
                <planeGeometry args={[ew * 0.94, eh * 0.92]} />
              </mesh>

              <NeonBar from={[-ew / 2, eh / 2]} to={[ew / 2, eh / 2]} z={rimZ} thickness={rimThick} depth={0.012} extend={rimThick} material={rimMat} />
              <NeonBar from={[-ew / 2, -eh / 2]} to={[ew / 2, -eh / 2]} z={rimZ} thickness={rimThick} depth={0.012} extend={rimThick} material={rimMat} />
              <NeonBar from={[-ew / 2, -eh / 2]} to={[-ew / 2, eh / 2]} z={rimZ} thickness={rimThick} depth={0.012} extend={-rimThick} material={rimMat} />
              <NeonBar from={[ew / 2, -eh / 2]} to={[ew / 2, eh / 2]} z={rimZ} thickness={rimThick} depth={0.012} extend={-rimThick} material={rimMat} />

              <NeonBar from={[-cornerX, cornerY]} to={[0, vTipY]} z={flapZ} thickness={0.017} depth={0.011} material={mats.flapEdge} />
              <NeonBar from={[cornerX, cornerY]} to={[0, vTipY]} z={flapZ} thickness={0.017} depth={0.011} material={mats.flapEdge} />

              <NeonBar from={[-cornerX, -cornerY]} to={[-lowerJoinX, lowerJoinY]} z={creaseZ} thickness={0.012} depth={0.009} material={creaseMat} />
              <NeonBar from={[cornerX, -cornerY]} to={[lowerJoinX, lowerJoinY]} z={creaseZ} thickness={0.012} depth={0.009} material={creaseMat} />

              <mesh position={[0, vTipY, flapZ + side * 0.006]} rotation={[0, 0, Math.PI / 4]} material={mats.seal}>
                <boxGeometry args={[0.056, 0.056, 0.014]} />
              </mesh>
            </group>
          )
        })}
      </group>
    </group>
  )
}

function infinityPoint(t: number, A: number, B: number, Z: number, out = new THREE.Vector3()) {
  const s = Math.sin(t)
  const c = Math.cos(t)
  const denom = 1 + 0.32 * s * s
  return out.set((A * c) / denom, (B * s * c) / denom, Z * s)
}

interface InfinityGeo {
  band: THREE.BufferGeometry
  edges: THREE.BufferGeometry
  track: THREE.BufferGeometry
  curve: THREE.Curve<THREE.Vector3>
}

const infinityCache = new Map<string, InfinityGeo>()

function infinityGeometry(A: number, B: number, Z: number, halfW: number, halfD: number): InfinityGeo {
  const key = `${A.toFixed(4)}:${B.toFixed(4)}:${Z.toFixed(4)}:${halfW.toFixed(4)}:${halfD.toFixed(4)}`
  const cached = infinityCache.get(key)
  if (cached) return cached

  class InfinityCurve extends THREE.Curve<THREE.Vector3> {
    constructor() {
      super()
    }
    getPoint(u: number, out = new THREE.Vector3()) {
      return infinityPoint(u * Math.PI * 2, A, B, Z, out)
    }
  }
  const curve = new InfinityCurve()

  const U = 180
  const eps = 1e-4
  const p = new THREE.Vector3()
  const pNext = new THREE.Vector3()
  const pPrev = new THREE.Vector3()
  const T = new THREE.Vector3()
  const Bvec = new THREE.Vector3()
  const Nvec = new THREE.Vector3()
  const zAxis = new THREE.Vector3(0, 0, 1)

  const centers: THREE.Vector3[] = []
  const normals: THREE.Vector3[] = []
  const binormals: THREE.Vector3[] = []
  for (let i = 0; i <= U; i++) {
    const t = (i / U) * Math.PI * 2
    infinityPoint(t, A, B, Z, p)
    infinityPoint(t + eps, A, B, Z, pNext)
    infinityPoint(t - eps, A, B, Z, pPrev)
    T.subVectors(pNext, pPrev).normalize()
    // Project global Z perpendicular to T so the wide face always faces forward/backward
    Bvec.copy(zAxis).addScaledVector(T, -T.z).normalize()
    Nvec.crossVectors(Bvec, T).normalize()
    centers.push(p.clone())
    normals.push(Nvec.clone())
    binormals.push(Bvec.clone())
  }

  const faceCorners: [[number, number], [number, number]][] = [
    [
      [1, 1],
      [-1, 1],
    ],
    [
      [-1, -1],
      [1, -1],
    ],
    [
      [1, -1],
      [1, 1],
    ],
    [
      [-1, 1],
      [-1, -1],
    ],
  ]

  const faceGeos: THREE.BufferGeometry[] = []
  for (const [[n0, b0], [n1, b1]] of faceCorners) {
    const pos: number[] = []
    const idx: number[] = []
    for (let i = 0; i <= U; i++) {
      const c = centers[i]
      const n = normals[i]
      const b = binormals[i]
      pos.push(
        c.x + n.x * n0 * halfW + b.x * b0 * halfD,
        c.y + n.y * n0 * halfW + b.y * b0 * halfD,
        c.z + n.z * n0 * halfW + b.z * b0 * halfD,
        c.x + n.x * n1 * halfW + b.x * b1 * halfD,
        c.y + n.y * n1 * halfW + b.y * b1 * halfD,
        c.z + n.z * n1 * halfW + b.z * b1 * halfD,
      )
    }
    for (let i = 0; i < U; i++) {
      const a = i * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      idx.push(a, c, b, b, c, d)
    }
    const fg = new THREE.BufferGeometry()
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    fg.setIndex(idx)
    fg.computeVertexNormals()
    faceGeos.push(fg)
  }
  const band = mergeGeometries(faceGeos)
  faceGeos.forEach((g) => g.dispose())

  const cornerSigns: [number, number][] = [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ]
  const edgeTubes: THREE.BufferGeometry[] = []
  for (const [sn, sb] of cornerSigns) {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i < U; i++) {
      const c = centers[i]
      const n = normals[i]
      const b = binormals[i]
      pts.push(new THREE.Vector3(c.x + n.x * sn * halfW + b.x * sb * halfD, c.y + n.y * sn * halfW + b.y * sb * halfD, c.z + n.z * sn * halfW + b.z * sb * halfD))
    }
    edgeTubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 220, 0.011, 6, true))
  }
  const edges = mergeGeometries(edgeTubes)
  edgeTubes.forEach((g) => g.dispose())

  const trackTubes: THREE.BufferGeometry[] = []
  for (const sb of [-1, 1]) {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i < U; i++) {
      const c = centers[i]
      const b = binormals[i]
      pts.push(new THREE.Vector3(c.x + b.x * sb * (halfD + 0.002), c.y + b.y * sb * (halfD + 0.002), c.z + b.z * sb * (halfD + 0.002)))
    }
    trackTubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 200, 0.004, 5, true))
  }
  const track = mergeGeometries(trackTubes)
  trackTubes.forEach((g) => g.dispose())

  const built = { band, edges, track, curve }
  infinityCache.set(key, built)
  return built
}

const CICD_ORB_COUNT = 3
const CICD_ORBIT_PERIOD = 11

export function BuildDeploy({ color, w, d, h }: ModelProps) {
  const s = Math.min(w, d)
  const A = s * 0.4
  const B = A * 1.48
  const Z = 0.105
  const halfW = 0.082
  const halfD = 0.044

  const { band, edges, track, curve } = infinityGeometry(A, B, Z, halfW, halfD)

  const haloMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        toneMapped: false,
      }),
    [color],
  )

  useEffect(() => () => haloMat.dispose(), [haloMat])

  const orbsRef = useRef<(THREE.Group | null)[]>([])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    for (let i = 0; i < CICD_ORB_COUNT; i++) {
      const orb = orbsRef.current[i]
      if (!orb) continue
      const u = (t / CICD_ORBIT_PERIOD + i / CICD_ORB_COUNT) % 1
      curve.getPointAt(u, orb.position)
    }
  })

  return (
    <group position={[0, h * 0.5, 0]} rotation={[-0.14, 0.34, 0]}>
      <mesh geometry={band} material={tintBody(color, 0.26, THREE.DoubleSide)} />
      <mesh geometry={edges} material={glowMat(color, 1.55)} />
      <mesh geometry={track} material={glowMat(color, 0.45)} />

      {Array.from({ length: CICD_ORB_COUNT }, (_, i) => (
        <group key={i} ref={(g) => void (orbsRef.current[i] = g)}>
          <mesh material={glowMat(i % 2 === 0 ? '#ffffff' : color, i % 2 === 0 ? 2.8 : 3.2)}>
            <sphereGeometry args={[0.048, 16, 12]} />
          </mesh>
          <mesh material={haloMat}>
            <sphereGeometry args={[0.065, 16, 12]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function smoothstep01(x: number): number {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

function smootherstep01(x: number): number {
  const t = Math.min(1, Math.max(0, x))
  return t * t * t * (t * (t * 6 - 15) + 10)
}

interface GitCommitSpec {
  id: string
  pos: THREE.Vector3
  kind: 'main' | 'merge' | 'right' | 'left' | 'oldest' | 'head'
}

const GIT_PULSE_SPEC: { pathIdx: number; period: number; phase: number }[] = [
  { pathIdx: 0, period: 6.2, phase: 0.0 },
  { pathIdx: 0, period: 6.2, phase: 0.5 },
  { pathIdx: 1, period: 7.2, phase: 0.2 },
  { pathIdx: 2, period: 6.0, phase: 0.65 },
]
const GIT_HEAD_PERIOD = 8.0
const _gitScratch = new THREE.Vector3()

export function GitServer({ color, w, d, h, seed }: ModelProps) {
  const s = Math.min(w, d)
  const baseH = h * 0.15
  const bw = s * 0.72
  const bd = s * 0.44
  const deckH = 0.024
  const yBot = baseH + deckH
  const ySpan = h * 0.755

  const shades = useMemo(() => {
    const tone = accentTones(color)
    const right = tone(0.73, 0.75)
    const left = tone(0.42)
    const head = '#' + new THREE.Color('#ffffff').lerp(new THREE.Color(color), 0.36).getHexString()
    return { main: color, right, left, head }
  }, [color])

  const graph = useMemo(() => {
    const yAt = (u: number) => yBot + u * ySpan
    const mainX = -s * 0.015
    const rightX = s * 0.285
    const leftX = -s * 0.295
    const rightZ = 0.042
    const leftZ = -0.042

    const mainPath = new THREE.CurvePath<THREE.Vector3>()
    mainPath.add(new THREE.LineCurve3(new THREE.Vector3(mainX, yAt(0.0), 0), new THREE.Vector3(mainX, yAt(0.8), 0)))

    const headStemLen = yAt(1.0) - yAt(0.8)
    const headStemBaseY = yAt(0.8)

    const rightPath = new THREE.CurvePath<THREE.Vector3>()
    rightPath.add(
      new THREE.CubicBezierCurve3(
        new THREE.Vector3(mainX, yAt(0.28), 0),
        new THREE.Vector3(mainX, yAt(0.36), rightZ * 0.4),
        new THREE.Vector3(rightX, yAt(0.34), rightZ),
        new THREE.Vector3(rightX, yAt(0.42), rightZ),
      ),
    )
    rightPath.add(new THREE.LineCurve3(new THREE.Vector3(rightX, yAt(0.42), rightZ), new THREE.Vector3(rightX, yAt(0.66), rightZ)))
    rightPath.add(
      new THREE.CubicBezierCurve3(
        new THREE.Vector3(rightX, yAt(0.66), rightZ),
        new THREE.Vector3(rightX, yAt(0.74), rightZ),
        new THREE.Vector3(mainX, yAt(0.72), rightZ * 0.4),
        new THREE.Vector3(mainX, yAt(0.8), 0),
      ),
    )

    const leftPath = new THREE.CurvePath<THREE.Vector3>()
    leftPath.add(
      new THREE.CubicBezierCurve3(
        new THREE.Vector3(mainX, yAt(0.08), 0),
        new THREE.Vector3(mainX, yAt(0.17), leftZ * 0.4),
        new THREE.Vector3(leftX, yAt(0.16), leftZ),
        new THREE.Vector3(leftX, yAt(0.24), leftZ),
      ),
    )
    leftPath.add(new THREE.LineCurve3(new THREE.Vector3(leftX, yAt(0.24), leftZ), new THREE.Vector3(leftX, yAt(0.39), leftZ)))
    leftPath.add(
      new THREE.CubicBezierCurve3(
        new THREE.Vector3(leftX, yAt(0.39), leftZ),
        new THREE.Vector3(leftX, yAt(0.47), leftZ),
        new THREE.Vector3(mainX, yAt(0.46), leftZ * 0.4),
        new THREE.Vector3(mainX, yAt(0.54), 0),
      ),
    )

    const mainTubeGeo = new THREE.TubeGeometry(mainPath, 24, 0.018, 10, false)
    const rightTubeGeo = new THREE.TubeGeometry(rightPath, 64, 0.015, 10, false)
    const leftTubeGeo = new THREE.TubeGeometry(leftPath, 56, 0.015, 10, false)
    const headStemGeo = new THREE.CylinderGeometry(0.017, 0.017, headStemLen, 10)
    headStemGeo.translate(0, headStemLen / 2, 0)

    // Generous spacing (>= 0.20 * ySpan) between every node along main so rings never crowd
    const commits: GitCommitSpec[] = [
      { id: 'm0', pos: new THREE.Vector3(mainX, yAt(0.08), 0), kind: 'oldest' },
      { id: 'm1', pos: new THREE.Vector3(mainX, yAt(0.28), 0), kind: 'main' },
      { id: 'm2', pos: new THREE.Vector3(mainX, yAt(0.54), 0), kind: 'merge' },
      { id: 'm3', pos: new THREE.Vector3(mainX, yAt(0.8), 0), kind: 'merge' },
      { id: 'r0', pos: new THREE.Vector3(rightX, yAt(0.44), rightZ), kind: 'right' },
      { id: 'r1', pos: new THREE.Vector3(rightX, yAt(0.64), rightZ), kind: 'right' },
      { id: 'l0', pos: new THREE.Vector3(leftX, yAt(0.315), leftZ), kind: 'left' },
      { id: 'head', pos: new THREE.Vector3(mainX, yAt(1.0), 0), kind: 'head' },
    ]

    return {
      mainX,
      headStemBaseY,
      paths: [mainPath, rightPath, leftPath] as const,
      mainTubeGeo,
      rightTubeGeo,
      leftTubeGeo,
      headStemGeo,
      commits,
    }
  }, [s, yBot, ySpan])

  const mats = useMemo(() => {
    const commitCores = graph.commits.map((c) => {
      const col = c.kind === 'right' ? shades.right : c.kind === 'left' ? shades.left : c.kind === 'merge' || c.kind === 'head' ? shades.head : shades.main
      return new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 1.35,
        transparent: c.kind === 'oldest' || c.kind === 'head',
        depthWrite: !(c.kind === 'oldest' || c.kind === 'head'),
        toneMapped: false,
      })
    })
    const oldestRing = new THREE.MeshStandardMaterial({
      color: shades.main,
      emissive: shades.main,
      emissiveIntensity: 1.65,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    })
    const oldestDark = new THREE.MeshStandardMaterial({
      color: '#0a0a0a',
      metalness: 0.5,
      roughness: 0.38,
      transparent: true,
    })
    const headRing = new THREE.MeshStandardMaterial({
      color: shades.head,
      emissive: shades.head,
      emissiveIntensity: 2.0,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    })
    const headDark = new THREE.MeshStandardMaterial({
      color: '#0a0a0a',
      metalness: 0.5,
      roughness: 0.38,
      transparent: true,
    })
    const headStem = new THREE.MeshStandardMaterial({
      color: shades.main,
      emissive: shades.main,
      emissiveIntensity: 1.4,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    })
    const headHalo = new THREE.MeshBasicMaterial({
      color: shades.main,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      toneMapped: false,
    })
    const pulseCores = GIT_PULSE_SPEC.map(
      () =>
        new THREE.MeshStandardMaterial({
          color: '#f8f8f8',
          emissive: '#f8f8f8',
          emissiveIntensity: 3.4,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
    )
    const pulseHalos = GIT_PULSE_SPEC.map(
      (p) =>
        new THREE.MeshBasicMaterial({
          color: p.pathIdx === 1 ? shades.right : p.pathIdx === 2 ? shades.left : shades.main,
          transparent: true,
          opacity: 0.4,
          depthWrite: false,
          toneMapped: false,
        }),
    )
    const serverLeds = Array.from({ length: 3 }, (_, i) => {
      const c = i === 1 ? shades.head : shades.main
      return new THREE.MeshStandardMaterial({
        color: '#141414',
        emissive: c,
        emissiveIntensity: 0.5,
        toneMapped: false,
      })
    })
    return {
      commitCores,
      oldestRing,
      oldestDark,
      headRing,
      headDark,
      headStem,
      headHalo,
      pulseCores,
      pulseHalos,
      serverLeds,
    }
  }, [graph.commits, shades])

  useEffect(
    () => () => {
      graph.mainTubeGeo.dispose()
      graph.rightTubeGeo.dispose()
      graph.leftTubeGeo.dispose()
      graph.headStemGeo.dispose()
      mats.commitCores.forEach((m) => m.dispose())
      mats.oldestRing.dispose()
      mats.oldestDark.dispose()
      mats.headRing.dispose()
      mats.headDark.dispose()
      mats.headStem.dispose()
      mats.headHalo.dispose()
      mats.pulseCores.forEach((m) => m.dispose())
      mats.pulseHalos.forEach((m) => m.dispose())
      mats.serverLeds.forEach((m) => m.dispose())
    },
    [graph, mats],
  )

  const pulseRefs = useRef<(THREE.Group | null)[]>([])
  const headNodeRef = useRef<THREE.Group>(null)
  const headStemRef = useRef<THREE.Mesh>(null)
  const oldestNodeRef = useRef<THREE.Group>(null)

  const pulsePos = useMemo(() => GIT_PULSE_SPEC.map(() => new THREE.Vector3()), [])
  const pulseAlpha = useMemo(() => new Float32Array(GIT_PULSE_SPEC.length), [])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime

    for (let i = 0; i < GIT_PULSE_SPEC.length; i++) {
      const spec = GIT_PULSE_SPEC[i]
      const u = (t / spec.period + spec.phase + seed * 0.13) % 1
      graph.paths[spec.pathIdx].getPointAt(u, _gitScratch)
      pulsePos[i].copy(_gitScratch)

      const fadeIn = smoothstep01(u / 0.13)
      const fadeOut = smoothstep01((1 - u) / 0.13)
      const a = fadeIn * fadeOut
      pulseAlpha[i] = a

      const grp = pulseRefs.current[i]
      if (grp) {
        grp.visible = a > 0.01
        grp.position.copy(_gitScratch)
        grp.scale.setScalar(0.5 + 0.5 * a)
      }
      mats.pulseCores[i].opacity = a
      mats.pulseHalos[i].opacity = 0.44 * a
    }

    const hc = (t / GIT_HEAD_PERIOD + seed * 0.19) % 1
    let headVis = 0
    let headBirthFlash = 0
    if (hc < 0.28) {
      const p = smootherstep01(hc / 0.28)
      headVis = p
      headBirthFlash = Math.sin(p * Math.PI)
    } else if (hc < 0.72) {
      headVis = 1
    } else if (hc < 0.92) {
      headVis = 1 - smootherstep01((hc - 0.72) / 0.2)
    }

    if (headStemRef.current) {
      headStemRef.current.visible = headVis > 0.02
      headStemRef.current.scale.set(1, Math.max(0.001, headVis), 1)
    }
    mats.headStem.opacity = 0.92 * headVis
    mats.headStem.emissiveIntensity = 1.25 + 1.0 * headBirthFlash

    if (headNodeRef.current) {
      headNodeRef.current.visible = headVis > 0.02
      headNodeRef.current.scale.setScalar(0.45 + 0.55 * headVis)
    }
    mats.headRing.opacity = headVis
    mats.headRing.emissiveIntensity = 1.65 + 1.3 * headBirthFlash
    mats.headDark.opacity = headVis
    mats.headHalo.opacity = (0.15 + 0.24 * headBirthFlash) * headVis

    const oldestVis = 0.34 + 0.66 * (1 - 0.68 * headVis)
    if (oldestNodeRef.current) {
      oldestNodeRef.current.scale.setScalar(0.8 + 0.2 * oldestVis)
    }
    mats.oldestRing.opacity = oldestVis
    mats.oldestRing.emissiveIntensity = 0.85 + 1.0 * oldestVis
    mats.oldestDark.opacity = oldestVis

    for (let c = 0; c < graph.commits.length; c++) {
      const spec = graph.commits[c]
      let boost = 0
      for (let i = 0; i < GIT_PULSE_SPEC.length; i++) {
        const d2 = spec.pos.distanceToSquared(pulsePos[i])
        const b = Math.exp(-d2 / 0.016) * pulseAlpha[i]
        if (b > boost) boost = b
      }
      const coreMat = mats.commitCores[c]
      if (spec.kind === 'head') {
        coreMat.opacity = headVis
        coreMat.emissiveIntensity = 1.7 + 1.6 * headBirthFlash + 1.2 * boost
      } else if (spec.kind === 'oldest') {
        coreMat.opacity = oldestVis
        coreMat.emissiveIntensity = 0.65 + 0.9 * oldestVis + 1.7 * boost
      } else {
        const baseGlow = spec.kind === 'merge' ? 1.45 : 1.15
        coreMat.emissiveIntensity = baseGlow + 2.2 * boost
      }
    }

    const ledBase = t * ((Math.PI * 2) / 5.2) + seed * 1.3
    for (let i = 0; i < 3; i++) {
      const p = Math.pow(0.5 + 0.5 * Math.cos(ledBase - (i * Math.PI * 2) / 3), 2.2)
      mats.serverLeds[i].emissiveIntensity = 0.22 + 2.3 * p
    }
  })

  const serverChassisMat = tintBody(color, 0.20)
  const darkNodeMat = bodyMat('#070a12', 0.5, 0.36)

  return (
    <group rotation={[0, 0.54, 0]}>
      <mesh castShadow position={[0, baseH / 2, 0]} material={serverChassisMat}>
        <boxGeometry args={[bw, baseH, bd]} />
        <EdgeLines color={color} />
      </mesh>

      <mesh castShadow position={[0, baseH + deckH / 2, 0]} material={tintBody(color, 0.16)}>
        <boxGeometry args={[bw * 0.72, deckH, bd * 0.54]} />
        <EdgeLines color={color} opacity={0.85} />
      </mesh>

      <mesh position={[graph.mainX, yBot + 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} material={glowMat(color, 1.85)}>
        <ringGeometry args={[0.032, 0.052, 24]} />
      </mesh>

      {([1, -1] as const).map((side) => (
        <group key={side} position={[0, baseH * 0.5, side * (bd / 2 + 0.005)]} rotation={[0, side > 0 ? 0 : Math.PI, 0]}>
          <mesh material={tintBody(color, 0.42)}>
            <boxGeometry args={[bw * 0.88, baseH * 0.64, 0.012]} />
          </mesh>
          <mesh position={[-bw * 0.22, 0, 0.009]} material={glowMat(color, 1.55)}>
            <boxGeometry args={[bw * 0.28, baseH * 0.14, 0.008]} />
          </mesh>
          {[0, 1, 2].map((k) => (
            <mesh key={k} position={[bw * (0.14 + k * 0.09), 0, 0.009]} material={mats.serverLeds[k]}>
              <circleGeometry args={[0.018, 12]} />
            </mesh>
          ))}
        </group>
      ))}

      <mesh geometry={graph.mainTubeGeo} material={glowMat(shades.main, 1.35)} />
      <mesh geometry={graph.rightTubeGeo} material={glowMat(shades.right, 1.25)} />
      <mesh geometry={graph.leftTubeGeo} material={glowMat(shades.left, 1.25)} />

      <mesh ref={headStemRef} position={[graph.mainX, graph.headStemBaseY, 0]} geometry={graph.headStemGeo} material={mats.headStem} />

      {graph.commits.map((c, idx) => {
        const isMerge = c.kind === 'merge'
        const isHead = c.kind === 'head'
        const isOldest = c.kind === 'oldest'
        const ringR = isMerge || isHead ? 0.049 : 0.043
        const ringTube = isMerge || isHead ? 0.0135 : 0.012
        const ringColor = c.kind === 'right' ? shades.right : c.kind === 'left' ? shades.left : isMerge ? shades.head : shades.main
        const ringMat = isHead ? mats.headRing : isOldest ? mats.oldestRing : glowMat(ringColor, isMerge ? 1.8 : 1.65)
        const innerDark = isHead ? mats.headDark : isOldest ? mats.oldestDark : darkNodeMat
        const nodeRef = isHead ? headNodeRef : isOldest ? oldestNodeRef : undefined

        return (
          <group key={c.id} ref={nodeRef} position={[c.pos.x, c.pos.y, c.pos.z]}>
            <mesh material={ringMat}>
              <torusGeometry args={[ringR, ringTube, 10, 24]} />
            </mesh>
            {/* Dark obsidian inner sphere occludes the branch line inside the ring */}
            <mesh material={innerDark}>
              <sphereGeometry args={[ringR * 0.8, 14, 10]} />
            </mesh>
            <mesh material={mats.commitCores[idx]}>
              <sphereGeometry args={[isMerge || isHead ? 0.022 : 0.019, 12, 10]} />
            </mesh>
            {isHead && (
              <mesh material={mats.headHalo}>
                <sphereGeometry args={[0.072, 14, 10]} />
              </mesh>
            )}
          </group>
        )
      })}

      {GIT_PULSE_SPEC.map((_, i) => (
        <group key={i} ref={(g) => void (pulseRefs.current[i] = g)}>
          <mesh material={mats.pulseCores[i]}>
            <sphereGeometry args={[0.028, 14, 10]} />
          </mesh>
          <mesh material={mats.pulseHalos[i]}>
            <sphereGeometry args={[0.054, 12, 10]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function containerSeams(width: number, height: number, length: number) {
  const x = width / 2, y = height / 2, z = length / 2
  const points: THREE.Vector3[] = []
  function seam(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    points.push(new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz))
  }
  for (const fraction of [-0.6, -0.2, 0.2, 0.6]) {
    const at = fraction * z
    seam(-x, -y, at, -x, y, at)
    seam(-x, y, at, x, y, at)
    seam(x, y, at, x, -y, at)
  }
  for (const face of [-z, z]) {
    for (const rail of [-x / 2, x / 2]) seam(rail, -y, face, rail, y, face)
  }
  seam(-x / 2, 0, z, x / 2, 0, z)
  return new THREE.BufferGeometry().setFromPoints(points)
}

export function Registry({ color, w, h, d, seed }: ModelProps) {
  const active = useRef<THREE.Group>(null)
  const seams = useMemo(() => containerSeams(0.36, 0.245, 0.68), [])
  useEffect(() => () => seams.dispose(), [seams])
  useFrame(({ clock }) => {
    if (!active.current) return
    active.current.position.x = -0.19 * Math.cos(clock.elapsedTime * 0.72 + seed)
  })
  return <group scale={[w, h, d]} rotation-y={-0.22} position-y={h * 0.19}>
    <mesh position-y={0.045} material={tintBody(color, 0.09)}>
      <boxGeometry args={[0.85, 0.09, 0.76]} />
      <EdgeLines color={color} />
    </mesh>
    {[-1, 1, 0].map(side => <group key={side} ref={side === 0 ? active : undefined}
      position={[side * 0.19, side === 0 ? 0.47 : 0.213, 0]}>
      <mesh material={tintBody(color, side === 0 ? 0.2 : 0.10)}>
        <boxGeometry args={[0.36, 0.245, 0.68]} />
        <EdgeLines color={color} />
      </mesh>
      <lineSegments geometry={seams}>
        <lineBasicMaterial color={emissionColor(color, 1.8)} toneMapped={false} />
      </lineSegments>
    </group>)}
  </group>
}
