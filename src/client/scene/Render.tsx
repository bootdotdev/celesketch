// WebGPURenderer falls back to WebGL2 on its own where WebGPU isn't available;
// everything here is TSL, so it runs on either backend.

import { create } from 'zustand'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { sceneBrightness } from './sceneBrightness'
import { max, clamp, distance, float, instancedBufferAttribute, mix, pass, screenUV, sin, smoothstep, time, uv, vec3, vec4, length } from 'three/tsl'
import { PMREMGenerator, PointsNodeMaterial, RenderPipeline, WebGPURenderer, type Node } from 'three/webgpu'

export const useRendererUnavailable = create<boolean>(() => false)
/** Longest edge, in pixels, the graphics backend can draw to. Privacy modes can report as little as 2048. */
export const useBufferLimit = create<number>(() => Infinity)

export async function createRenderer(props: { canvas: HTMLCanvasElement | OffscreenCanvas }) {
  const r = new WebGPURenderer({ canvas: props.canvas as HTMLCanvasElement, antialias: true, powerPreference: 'high-performance' })
  try {
    await r.init()
  } catch (error) {
    useRendererUnavailable.setState(true)
    throw error
  }
  const { isWebGPUBackend, device, gl } = r.backend as { isWebGPUBackend?: boolean; device?: { limits: { maxTextureDimension2D: number } }; gl?: WebGL2RenderingContext }
  const backend = isWebGPUBackend ? 'WebGPU' : 'WebGL2 fallback'
  const limit = isWebGPUBackend ? device?.limits.maxTextureDimension2D
    : gl && Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE))
  if (limit) useBufferLimit.setState(limit)
  console.info(`Celesketch renderer: ${backend}`)
  if (import.meta.env.DEV) (globalThis as { __renderer?: unknown }).__renderer = r
  return r
}

export function LightRig() {
  const gl = useThree((s) => s.gl) as unknown as WebGPURenderer
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    const env = new THREE.Scene()
    const panel = (intensity: number, geo: THREE.BufferGeometry, pos: Vec, rot: Vec = [0, 0, 0], scale: Vec = [1, 1, 1]) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(intensity, intensity, intensity), side: THREE.DoubleSide, toneMapped: false }))
      m.position.set(...pos)
      m.rotation.set(...rot)
      m.scale.set(...scale)
      m.lookAt(0, 0, 0)
      env.add(m)
    }
    const plane = new THREE.PlaneGeometry(1, 1)
    panel(2, plane, [0, 8, -10], [0, 0, 0], [20, 6, 1])
    panel(1.2, plane, [10, 4, 6], [0, -Math.PI / 2, 0], [10, 4, 1])
    panel(1.5, new THREE.RingGeometry(0.5, 1, 64), [-8, 10, 8], [0, 0, 0], [4, 4, 4])
    const pmrem = new PMREMGenerator(gl)
    const target = pmrem.fromScene(env, 0.04)
    scene.environment = target.texture
    return () => {
      scene.environment = null
      target.dispose()
      pmrem.dispose()
      env.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        ;(m.material as THREE.Material | undefined)?.dispose()
      })
    }
  }, [gl, scene])
  return null
}
type Vec = [number, number, number]

export function SkyStars({ count = 1100, radius = 260, depth = 40 }: { count?: number; radius?: number; depth?: number }) {
  const ref = useRef<THREE.Group>(null)
  const stars = useMemo(() => {
    const pos = new Float32Array(count * 3)
    const seed = new Float32Array(count)
    let r = radius + depth
    const inc = depth / count
    for (let i = 0; i < count; i++) {
      r -= inc * Math.random()
      const u = Math.random() * 2 - 1
      const t = Math.random() * Math.PI * 2
      const s = Math.sqrt(1 - u * u)
      pos.set([r * s * Math.cos(t), r * u, r * s * Math.sin(t)], i * 3)
      seed[i] = Math.random()
    }
    const p = instancedBufferAttribute(new THREE.InstancedBufferAttribute(pos, 3)) as unknown as Node<'vec3'>
    const sd = instancedBufferAttribute(new THREE.InstancedBufferAttribute(seed, 1)) as unknown as Node<'float'>
    const m = new PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false, fog: false })
    m.positionNode = p
    m.sizeNode = sd.mul(1.4).add(0.9).mul(2)
    const d = length(uv().sub(0.5))
    const twinkle = sin(time.mul(sd.mul(0.6).add(0.15)).add(sd.mul(60))).mul(0.25).add(0.75)
    m.colorNode = vec3(1, 0.97, 0.9)
    m.opacityNode = float(1).sub(smoothstep(0, 0.5, d)).pow(2).mul(twinkle).mul(sd.mul(0.6).add(0.4))
    const sprite = new THREE.Sprite(m as unknown as THREE.SpriteMaterial)
    sprite.count = count
    sprite.frustumCulled = false
    sprite.renderOrder = -2
    sprite.raycast = () => {}
    return { sprite, m }
  }, [count, radius, depth])
  useEffect(() => () => stars.m.dispose(), [stars])
  useFrame(({ camera }) => {
    ref.current?.position.copy(camera.position)
  })
  return (
    <group ref={ref}>
      <primitive object={stars.sprite} />
    </group>
  )
}

/** Takes over rendering (useFrame priority 1). */
export function Post({ onCapture }: { onCapture?: (canvas: HTMLCanvasElement) => void }) {
  const frames = useRef(0)
  const gl = useThree((s) => s.gl) as unknown as WebGPURenderer
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const pipeline = useMemo(() => {
    const p = new RenderPipeline(gl)
    const scenePass = pass(scene, camera, { samples: 4 })
    const color = scenePass.getTextureNode('output')
    const glow = bloom(color, 0.48, 0.2, 0.9)
    // Favor the narrow blur levels so neighboring components keep separate halos.
    glow.bloomTintColors.forEach((tint, level) => tint.setScalar(0.46 ** level))
    // A saturated blue or red emitter should bloom as readily as a green one.
    // The soft knee keeps fine wires from flickering as their pixel coverage changes.
    glow.smoothWidth.value = 0.42
    glow.highPassFn = ({ input, threshold, smoothWidth }) => {
      const peak = max(input.r, max(input.g, input.b))
      return input.mul(smoothstep(threshold, threshold.add(smoothWidth), peak))
    }
    // Lift dark faces and midtones while preserving the color of hot emitters.
    const peak = max(color.r, max(color.g, color.b))
    const gain = mix(float(sceneBrightness.componentIdle), float(1), smoothstep(0.25, 1, peak))
    const lit = color.rgb.mul(gain).add(glow.rgb)
    const v = mix(float(1), float(0.42), smoothstep(0.32, 0.9, distance(screenUV, vec4(0.5).xy)))
    p.outputNode = vec4(clamp(lit.rgb.mul(v), 0, 64), color.a)
    return { p, scenePass, glow }
  }, [gl, scene, camera])
  // The pipeline only owns its fullscreen material; the passes own their render targets.
  useEffect(
    () => () => {
      pipeline.glow.dispose()
      pipeline.scenePass.dispose()
      pipeline.p.dispose()
    },
    [pipeline],
  )
  useFrame(() => {
    pipeline.p.render()
    // Read the presented frame synchronously, before the swap chain advances.
    if (onCapture && ++frames.current === 8) onCapture(gl.domElement)
  }, 1)
  return null
}
