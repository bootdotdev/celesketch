import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { abs, clamp, float, instancedBufferAttribute, length, max, mix, modelViewMatrix, select, sin, smoothstep, time, uniform, uv, varying, vec3, vec4 } from 'three/tsl'
import { PointsNodeMaterial, type Node } from 'three/webgpu'
import { CELL, GRID_PADDING } from '../../shared/catalog'
import type { Box } from '../../shared/catalog'

// WebGPU only rasterizes 1px points, so stars are instanced camera-facing quads
// (Sprite + PointsNodeMaterial) sized in pixels.
function latticeMaterial(pos: THREE.InstancedBufferAttribute, seedAttr: THREE.InstancedBufferAttribute) {
  const u = { activeY: uniform(-99999), pulse: uniform(0), boost: uniform(0), lo: uniform(new THREE.Vector3()), hi: uniform(new THREE.Vector3()) }
  const p = instancedBufferAttribute(pos) as unknown as Node<'vec3'>
  const seed = instancedBufferAttribute(seedAttr) as unknown as Node<'float'>
  const mv = modelViewMatrix.mul(vec4(p, 1))
  const dist = mv.z.negate()
  const twinkle = sin(time.mul(seed.mul(1.3).add(0.5)).add(seed.mul(40))).mul(0.3).add(0.7)
  const editing = u.activeY.greaterThan(-9999)
  const onLayer = select(editing.and(abs(p.y.sub(u.activeY)).lessThan(0.01)), float(1), float(0))
  const mid = u.lo.add(u.hi).mul(0.5)
  const halfSpan = max(u.hi.sub(u.lo).mul(0.5), vec3(0.001))
  const q = p.sub(mid).div(halfSpan)
  const edge = float(1).sub(smoothstep(0.55, 1, length(q.xz)).mul(0.85))
  const base = select(editing, mix(0.22, 0.9, onLayer), float(0.68))
  const nearFade = mix(smoothstep(4, 22, dist), smoothstep(1.5, 4.5, dist), onLayer)
  const alpha = twinkle
    .mul(base)
    .mul(edge)
    .mul(clamp(float(160).div(dist), 0.45, 1))
    .mul(nearFade)
    .mul(u.boost.mul(onLayer).mul(0.4).add(1))
  const vAlpha = varying(alpha)
  const vActive = varying(onLayer)

  const m = new PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false, fog: false })
  m.positionNode = p
  const beacon = select(length(p.xz).lessThan(0.01), onLayer.mul(u.pulse).mul(sin(time.mul(2)).mul(2).add(5)), float(0))
  m.sizeNode = beacon.add(onLayer.mul(2.4)).add(2.1).add(u.boost.mul(onLayer).mul(2.4)).mul(clamp(float(45).div(dist), 0.75, 1.5))
  const d = length(uv().sub(0.5))
  const core = mix(float(1).sub(smoothstep(0, 0.5, d)), float(1).sub(smoothstep(0.18, 0.5, d)), vActive)
  m.colorNode = mix(vec3(1, 0.97, 0.9), vec3(1, 0.91, 0.62), vActive)
  m.opacityNode = core.mul(core).mul(vAlpha)
  return { m, u }
}

function gridSpan(bounds: Box, activeY: number | undefined): number[] {
  const step = [CELL, CELL, CELL]
  const lo = [0, 1, 2].map((a) => Math.floor(bounds.min[a] / step[a] + 0.5) - GRID_PADDING[a])
  const hi = [0, 1, 2].map((a) => Math.ceil(bounds.max[a] / step[a] - 0.5) + GRID_PADDING[a])
  for (let a = 0; a < 3; a++) {
    const span = hi[a] - lo[a]
    const max = a === 1 ? 12 : 70
    if (span > max) {
      const mid = Math.round((hi[a] + lo[a]) / 2)
      lo[a] = mid - max / 2
      hi[a] = mid + max / 2
    }
  }
  if (activeY !== undefined) {
    lo[1] = Math.min(lo[1], activeY - 1)
    hi[1] = Math.max(hi[1], activeY + 1)
  }
  return [...lo, ...hi]
}

export function StarLattice({ bounds, activeY, boost, pulse }: { pulse: boolean; bounds: Box; activeY?: number; boost?: boolean }) {
  // Rebuild the stars only when the integer grid span changes, not on every edit or layer step.
  const span = gridSpan(bounds, activeY)
  const key = span.join(',')
  const lattice = useMemo(() => {
    const lo = span.slice(0, 3)
    const hi = span.slice(3)
    const pos: number[] = []
    const seed: number[] = []
    for (let x = lo[0]; x <= hi[0]; x++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let z = lo[2]; z <= hi[2]; z++) {
          pos.push(x * CELL, y * CELL, z * CELL)
          seed.push(Math.abs((((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) % 1000) / 1000))
        }
    const posAttr = new THREE.InstancedBufferAttribute(new Float32Array(pos), 3)
    const seedAttr = new THREE.InstancedBufferAttribute(new Float32Array(seed), 1)
    const { m, u } = latticeMaterial(posAttr, seedAttr)
    const sprite = new THREE.Sprite(m as unknown as THREE.SpriteMaterial)
    sprite.count = seed.length
    sprite.frustumCulled = false
    sprite.renderOrder = -1
    sprite.raycast = () => {}
    u.lo.value.set(lo[0] * CELL, lo[1] * CELL, lo[2] * CELL)
    u.hi.value.set(hi[0] * CELL, hi[1] * CELL, hi[2] * CELL)
    return { sprite, m, u }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(() => () => lattice.m.dispose(), [lattice])
  useFrame(() => {
    const { u } = lattice
    u.pulse.value = pulse ? 1 : 0
    u.activeY.value = activeY === undefined ? -99999 : activeY * CELL
    u.boost.value += ((boost ? 1 : 0) - u.boost.value) * 0.2
  })
  return <primitive object={lattice.sprite} />
}
