import type { ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { abs, clamp, cos, dot, float, fract, max, mix, normalView, positionViewDirection, pow, select, sin, smoothstep, time, uniform, uv } from 'three/tsl'
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu'
import { connectionLevel } from './sceneBrightness'
import type { Vec3 } from '../../shared/model'
import { buildCurve, type PipeVisual } from './pipeStyle'

import { SolidPackets } from './SolidPackets'

const TAU = Math.PI * 2

function pipeUniforms() {
  return {
    len: uniform(1),
    speed: uniform(1),
    spacing: uniform(3),
    fadeFrom: uniform(0),
    fadeTo: uniform(0),
    softFrom: uniform(0),
    softTo: uniform(0),
    dir: uniform(1),
    phase: uniform(0),
    level: uniform(connectionLevel(false, false)),
    pulse: uniform(1),
    fromColor: uniform(new THREE.Color()),
    toColor: uniform(new THREE.Color()),
  }
}

type PipeUniforms = ReturnType<typeof pipeUniforms>

function along(u: PipeUniforms, fraction = uv().x) {
  const s = fraction.mul(u.len)
  const tail = (d: Node<'float'>) => pow(smoothstep(0, 11, d), 1.6)
  const fade = mix(1, tail(s), u.fadeFrom)
    .mul(mix(1, tail(u.len.sub(s)), u.fadeTo))
    .mul(mix(1, smoothstep(0, 1.1, s), u.softFrom))
    .mul(mix(1, smoothstep(0, 1.1, u.len.sub(s)), u.softTo))
  const color = mix(u.fromColor, u.toColor, fraction)
  return { s, fade, color }
}

function directedPulse(u: PipeUniforms, s: Node<'float'>, comet: (d: Node<'float'>, t: Node<'float'>) => Node<'float'>) {
  const back = time.add(u.spacing.mul(0.41).div(max(u.speed, 0.01)))
  return select(
    u.dir.equal(1),
    comet(s, time),
    select(u.dir.equal(2), comet(u.len.sub(s), time), select(u.dir.equal(3), max(comet(s, time), comet(u.len.sub(s), back).mul(0.75)), float(0))),
  )
}

function conduitMaterial(u: PipeUniforms, wispy: boolean) {
  const { s, fade, color } = along(u)
  const rim = float(1).sub(abs(dot(normalView, positionViewDirection)))
  const body = float(0.045).add(pow(rim, 3).mul(0.09))
  let glow: Node<'float'> = float(0)
  if (wispy) {
    const ribbon = (d: Node<'float'>, t: Node<'float'>) => {
      const travel = select(u.dir.equal(0), float(0), t.mul(u.speed))
      const x = d.sub(travel)
      const wave = fract(x.div(u.spacing).add(u.phase)).mul(TAU)
      const envelope = pow(cos(wave).mul(0.5).add(0.5), 2.6)
      const theta = uv().y.mul(TAU).add(sin(x.mul(1.8)).mul(1.4)).add(t.mul(0.8))
      const strand = pow(cos(theta).mul(0.5).add(0.5), 5)
      const veil = pow(cos(theta.mul(2).add(wave)).mul(0.5).add(0.5), 3)
      return envelope.mul(strand.mul(0.82).add(veil.mul(0.34)).add(0.18))
    }
    glow = select(u.dir.equal(0), ribbon(s, time), directedPulse(u, s, ribbon)).mul(u.pulse)
      .mul(smoothstep(0, 0.67, float(1).sub(rim)))
  }
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
  m.colorNode = color.mul(glow.mul(1.35).add(0.6))
  m.opacityNode = clamp(body.add(glow), 0, 1).mul(fade).mul(u.level)
  return m
}

function coreMaterial(u: PipeUniforms) {
  const { fade, color } = along(u)
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
  m.colorNode = color.mul(0.75)
  m.opacityNode = fade.mul(0.14).mul(u.level)
  return m
}

interface PipeProps {
  id: string
  points: Vec3[]
  fromColor: string
  toColor: string
  encrypted?: boolean
  visual: PipeVisual
  fadeFrom: boolean
  fadeTo: boolean
  softFrom?: boolean
  softTo?: boolean
  selected: boolean
  hovered: boolean
  dim: boolean
  opacity?: number
  interactive?: boolean
  onPointerOver?: (e: ThreeEvent<PointerEvent>) => void
  onPointerOut?: (e: ThreeEvent<PointerEvent>) => void
  onClick?: (e: ThreeEvent<MouseEvent>) => void
}

const NO_RAYCAST = () => {}

export function Pipe(p: PipeProps) {
  const interactive = p.interactive !== false
  const wispy = p.encrypted === undefined
  const curve = useMemo(() => buildCurve(p.points), [p.points])
  const length = useMemo(() => curve.getLength(), [curve])
  const segs = Math.min(1200, Math.max(24, Math.ceil(length * 7)))
  const geo = useMemo(() => new THREE.TubeGeometry(curve, segs, p.visual.radius, 12, false), [curve, segs, p.visual.radius])
  const core = useMemo(() => new THREE.TubeGeometry(curve, segs, p.visual.radius * 0.22, 6, false), [curve, segs, p.visual.radius])
  const pick = useMemo(() => interactive ? new THREE.TubeGeometry(curve, Math.max(12, Math.ceil(length * 2)), Math.max(0.2, p.visual.radius * 2), 6, false) : null, [interactive, curve, length, p.visual.radius])
  const u = useMemo(pipeUniforms, [])
  const mat = useMemo(() => conduitMaterial(u, wispy), [u, wispy])
  const coreMat = useMemo(() => coreMaterial(u), [u])
  useEffect(() => () => geo.dispose(), [geo])
  useEffect(() => () => core.dispose(), [core])
  useEffect(() => () => pick?.dispose(), [pick])
  useEffect(() => () => mat.dispose(), [mat])
  useEffect(() => () => coreMat.dispose(), [coreMat])

  useEffect(() => {
    u.len.value = length
    u.speed.value = p.visual.speed
    u.spacing.value = p.visual.spacing
    u.fadeFrom.value = p.fadeFrom ? 1 : 0
    u.fadeTo.value = p.fadeTo ? 1 : 0
    u.softFrom.value = p.softFrom ? 1 : 0
    u.softTo.value = p.softTo ? 1 : 0
    u.dir.value = p.visual.dir
    u.phase.value = p.visual.phase
    u.level.value = connectionLevel(p.selected || p.hovered, p.dim) * (p.opacity ?? 1)
    u.pulse.value = p.visual.pulse
    u.fromColor.value.set(p.fromColor)
    u.toColor.value.set(p.toColor)
  }, [u, length, p.visual, p.fadeFrom, p.fadeTo, p.softFrom, p.softTo, p.selected, p.hovered, p.dim, p.opacity, p.fromColor, p.toColor])
  return (
    <group>
      <mesh geometry={geo} material={mat} renderOrder={2} raycast={interactive ? undefined : NO_RAYCAST} />
      {p.encrypted !== undefined && length > 0 && <SolidPackets curve={curve} tube={geo} length={length}
        encrypted={p.encrypted} visual={p.visual} fromColor={p.fromColor} toColor={p.toColor}
        level={connectionLevel(p.selected || p.hovered, p.dim) * (p.opacity ?? 1)}
        fadeFrom={p.fadeFrom} fadeTo={p.fadeTo} softFrom={p.softFrom} softTo={p.softTo} />}
      <mesh geometry={core} material={coreMat} renderOrder={1} raycast={interactive ? undefined : NO_RAYCAST} />
      {pick && <mesh userData={{ pick: 'connection' }} geometry={pick} onPointerDown={e => e.stopPropagation()} onPointerOver={p.onPointerOver} onPointerOut={p.onPointerOut} onClick={p.onClick}>
        <meshBasicMaterial visible={false} />
      </mesh>}
    </group>
  )
}
