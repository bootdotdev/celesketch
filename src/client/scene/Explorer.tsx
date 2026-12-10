import { CameraControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { DEFAULT_FOV, defaultCamera } from '../../shared/camera'
import { boundsOf, boxCenter } from '../../shared/catalog'
import { pathOf, ROOT, type Vec3 } from '../../shared/model'
import { worldBounds } from '../../shared/routing'
import { flightDirection, integrateVelocity, navigation } from './flight'
import { TouchTwistTracker } from './touchTwist'
import { blocksSceneKeys, isTextEntry } from '../shortcuts'
import { requestRoutes } from './routes'
import { useExplorer, type Director, type Pose } from '../store'
import { createRenderer, useBufferLimit, useRendererUnavailable, LightRig, Post, SkyStars } from './Render'
import { WorldScene } from './WorldScene'

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const FOLLOW_DWELL_MS = 2500

export interface InitialView {
  world: string | null
  pose?: Pose
}

function DirectorRig({ initialView }: { initialView?: InitialView }) {
  const controls = useRef<CameraControls>(null)
  const size = useThree((s) => s.size)
  const camera = useThree((s) => s.camera)
  const camRef = useRef(camera)
  camRef.current = camera
  const sizeRef = useRef(size)
  sizeRef.current = size
  const refreshFitRef = useRef<() => void>(undefined)
  const aspectRef = useRef(size.width / Math.max(1, size.height))
  aspectRef.current = size.width / Math.max(1, size.height)
  const drag = useExplorer((s) => s.drag)
  const transitioning = useExplorer((s) => s.transitioning)

  useEffect(() => {
    if (controls.current) controls.current.enabled = !drag && !transitioning
  }, [drag, transitioning])

  useEffect(() => {
    const cc = controls.current!
    const saved = new Map<string | null, Pose>()
    const st = () => useExplorer.getState()
    const getPose = (): Pose => {
      const p = cc.getPosition(new THREE.Vector3(), false)
      const t = cc.getTarget(new THREE.Vector3(), false)
      return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z] }
    }
    let boundsModel = st().model
    let boundsWorld = st().world
    let bounds = worldBounds(boundsModel, boundsWorld)
    const apply = (p: Pose) => {
      // Size the clip range before placing the camera, so drei <Html> labels compute their
      // z-order against the right far plane from the very first frame.
      const cam = camRef.current as THREE.PerspectiveCamera
      const d = Math.hypot(p.position[0] - p.target[0], p.position[1] - p.target[1], p.position[2] - p.target[2])
      if (boundsModel !== st().model || boundsWorld !== st().world) {
        boundsModel = st().model
        boundsWorld = st().world
        bounds = worldBounds(boundsModel, boundsWorld)
      }
      const b = bounds
      const span = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])
      const far = Math.max(600, d * 5, (d + span) * 2)
      if (cam.far < far) {
        cam.far = far
        cam.near = Math.max(0.05, d / 2000)
        cam.updateProjectionMatrix()
      }
      return cc.setLookAt(p.position[0], p.position[1], p.position[2], p.target[0], p.target[1], p.target[2], false)
    }
    let fitModel = st().model
    let fitWorld = st().world
    let fitAspect = aspectRef.current
    let fittedPose = defaultCamera(fitModel, fitWorld, fitAspect)
    let tracking = false
    let fitGeneration = 0
    const moveToFit = () => {
      const { position, target } = fittedPose
      cc.smoothTime = 0.45
      void cc.setLookAt(...position, ...target, true)
    }
    const fitPose = (world: string | null): Pose => {
      if (world === fitWorld && st().model === fitModel && aspectRef.current === fitAspect) return fittedPose
      const f = defaultCamera(st().model, world, aspectRef.current)
      return { position: f.position, target: f.target }
    }
    let token = 0
    let skipping = false
    const tween = (to: Pose, ms: number, fade?: [number, number]) =>
      new Promise<void>((resolve) => {
        const from = getPose()
        const start = performance.now()
        const my = token
        const step = () => {
          if (my !== token) return resolve()
          const k = skipping ? 1 : Math.min(1, (performance.now() - start) / ms)
          const e = ease(k)
          apply({ target: lerp3(from.target, to.target, e), position: lerp3(from.position, to.position, e) })
          if (fade) st().set({ fade: fade[0] + (fade[1] - fade[0]) * k })
          if (k < 1) requestAnimationFrame(step)
          else resolve()
        }
        step()
      })

    const busy = async (fn: () => Promise<void>, keepFollowing = false) => {
      if (st().transitioning) return
      token++
      tracking = false
      cc.smoothTime = navigation.smoothSeconds
      st().set({ transitioning: true, hover: null, ...(keepFollowing ? {} : { following: false }) })
      skipping = false
      try {
        await fn()
      } finally {
        skipping = false
        st().set({ transitioning: false, fade: 0 })
      }
    }

    const enterStep = async (id: string) => {
      const s = st()
      id = s.resolveId(id)
      const c = s.model.components[id]
      if (!c) return
      saved.set(s.world, getPose())
      const b = boundsOf(c)
      const center = boxCenter(b) as Vec3
      const cur = getPose()
      const dir = new THREE.Vector3(...cur.position).sub(new THREE.Vector3(...center)).normalize()
      const r = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2], 1.2)
      await tween({ target: center, position: [center[0] + dir.x * r * 0.55, center[1] + dir.y * r * 0.55, center[2] + dir.z * r * 0.55] }, 620, [0, 1])
      id = st().resolveId(id)
      if (!st().model.components[id]) return
      const mode = st().mode // read fresh: an op may have finished during the tween
      st().set({ world: id, selection: { components: [] }, hover: null, layer: 0, hoverCell: null, mode: mode.kind === 'retarget' || (mode.kind === 'connect' && !mode.strandId) ? mode : { kind: 'select' } })
      const f = fitPose(id)
      apply({ target: f.target, position: lerp3(f.target, f.position, 0.18) })
      await tween(f, 700, [1, 0])
    }

    const exitStep = async () => {
      const s = st()
      if (s.world === ROOT) return
      const from = s.model.components[s.world]
      if (!from) {
        st().set({ world: ROOT })
        return
      }
      saved.set(s.world, getPose())
      const cur = getPose()
      const back: Pose = { target: cur.target, position: lerp3(cur.target, cur.position, 1.9) }
      await tween(back, 420, [0, 1])
      const current = st().model.components[st().resolveId(from.id)]
      if (!current) return
      const parent = current.parent
      st().set({ world: parent, selection: { components: [current.id] }, hover: null, layer: 0, hoverCell: null })
      const b = boundsOf(from)
      const center = boxCenter(b) as Vec3
      const dest = saved.get(parent) ?? fitPose(parent)
      const dir = new THREE.Vector3(...dest.position).sub(new THREE.Vector3(...center)).normalize()
      const r = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2], 1.2)
      apply({ target: center, position: [center[0] + dir.x * r * 0.5, center[1] + dir.y * r * 0.5, center[2] + dir.z * r * 0.5] })
      await tween(dest, 750, [1, 0])
    }

    const worldChain = (world: string | null) => (world === ROOT ? [] : pathOf(st().model, world))

    const goToWorldSteps = async (world: string | null) => {
      const target = worldChain(world)
      for (let guard = 0; guard < 64; guard++) {
        const cur = worldChain(st().world)
        const isPrefix = cur.every((id, i) => st().resolveId(target[i]) === id)
        if (isPrefix) break
        await exitStep()
      }
      for (let guard = 0; guard < 64; guard++) {
        const cur = worldChain(st().world)
        if (cur.length >= target.length) break
        await enterStep(target[cur.length])
      }
    }

    let arrivedAt = 0
    let pendingWorld: string | null | undefined
    let pendingTimer: ReturnType<typeof setTimeout> | undefined
    const director: Director = {
      skip: () => {
        if (st().transitioning) skipping = true
      },
      getPose,
      project: (p) => {
        const v = new THREE.Vector3(...p).project(camRef.current)
        return [((v.x + 1) / 2) * sizeRef.current.width, ((1 - v.y) / 2) * sizeRef.current.height]
      },
      setPose: (p, animate) => {
        if (animate) busy(() => tween(p, 600))
        else apply(p)
      },
      fit: (animate = true) => {
        const f = fitPose(st().world)
        if (animate) busy(() => tween(f, 600))
        else apply(f)
      },
      track: () => {
        if (st().transitioning) return
        tracking = true
        if (fitWorld === st().world && fitModel === st().model) moveToFit()
      },
      followAgent: (world) => {
        if (!st().following) return
        if (world !== ROOT && !st().model.components[world]) world = ROOT
        const hold = arrivedAt + FOLLOW_DWELL_MS - performance.now()
        if (world === st().world) {
          pendingWorld = undefined
          return director.track()
        }
        if (st().transitioning || hold > 0) {
          pendingWorld = world
          clearTimeout(pendingTimer)
          pendingTimer = setTimeout(() => {
            const next = pendingWorld
            pendingWorld = undefined
            if (next !== undefined) director.followAgent(next)
          }, Math.max(hold, 200))
          return
        }
        void busy(() => goToWorldSteps(world), true).then(() => {
          arrivedAt = performance.now()
          if (st().following) director.track()
        })
      },
      enter: (id) => busy(() => enterStep(id)),
      exit: () => busy(() => exitStep()),
      goToWorld: world => busy(() => goToWorldSteps(world)),
    }
    useExplorer.getState().set({ director })

    let fitFrame = 0
    const computeFit = async (generation: number) => {
      fitFrame = 0
      const { model, world } = st()
      const routes = await requestRoutes(model, world)
      if (!routes || generation !== fitGeneration) return
      fitModel = model
      fitWorld = world
      fitAspect = aspectRef.current
      fittedPose = defaultCamera(model, world, fitAspect, routes)
      if (tracking && st().following && !st().transitioning) moveToFit()
    }
    const refreshFit = () => {
      ++fitGeneration
      if (!fitFrame) fitFrame = requestAnimationFrame(() => void computeFit(fitGeneration))
    }
    const unsubscribe = useExplorer.subscribe((s, prev) => {
      if (tracking && !s.following) {
        tracking = false
        cc.smoothTime = navigation.smoothSeconds
        cc.stop()
      }
      if (s.model !== prev.model || s.world !== prev.world) refreshFit()
    })
    refreshFitRef.current = refreshFit
    const unfollow = () => { if (st().following) st().set({ following: false }) }
    cc.addEventListener('control', unfollow)
    const iv = initialView
    if (iv && (iv.world === ROOT || st().model.components[iv.world])) {
      st().set({ world: iv.world })
      apply(iv.pose ?? fitPose(iv.world))
    } else apply(fitPose(ROOT))
    return () => {
      fitGeneration++
      cancelAnimationFrame(fitFrame)
      unsubscribe()
      cc.removeEventListener('control', unfollow)
      clearTimeout(pendingTimer)
      refreshFitRef.current = undefined
      token++
      useExplorer.getState().set({ director: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { refreshFitRef.current?.() }, [size.width, size.height])

  return (
    <CameraControls
      ref={controls}
      makeDefault
      minDistance={3}
      infinityDolly
      smoothTime={navigation.smoothSeconds}
      draggingSmoothTime={navigation.dragSmoothSeconds}
      azimuthRotateSpeed={0.95}
      polarRotateSpeed={0.95}
      dollyToCursor
      maxPolarAngle={Math.PI * 0.94}
      minPolarAngle={0.001}
    />
  )
}

const flightKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])

function KeyboardFlight() {
  const controls = useThree((s) => s.controls) as unknown as CameraControls | null
  const held = useRef(new Set<string>())
  const multiplier = useRef(1)
  const [velocity, direction, target] = useMemo(() => Array.from({ length: 3 }, () => new THREE.Vector3()), [])
  useEffect(() => {
    const clear = () => {
      held.current.clear()
      velocity.set(0, 0, 0)
      multiplier.current = 1
    }
    const modifiers = (e: KeyboardEvent) => {
      multiplier.current = e.altKey ? navigation.precision : e.shiftKey ? navigation.boost : 1
    }
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || isTextEntry(e.target) || blocksSceneKeys()) return clear()
      modifiers(e)
      if (e.defaultPrevented || !flightKeys.has(e.code)) return
      const s = useExplorer.getState()
      if (s.transitioning || s.drag || (e.code.startsWith('Arrow') && s.editable && s.selection.components.length)) return
      e.preventDefault()
      held.current.add(e.code)
      if (s.following) s.set({ following: false })
    }
    const up = (e: KeyboardEvent) => {
      modifiers(e)
      held.current.delete(e.code)
    }
    const focus = (e: FocusEvent) => { if (isTextEntry(e.target)) clear() }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up, true)
    window.addEventListener('focusin', focus)
    window.addEventListener('blur', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('focusin', focus)
      window.removeEventListener('blur', clear)
      document.removeEventListener('visibilitychange', clear)
    }
  }, [velocity])
  useFrame((_, dt) => {
    const keys = held.current
    if (!keys.size && !velocity.lengthSq()) return
    const s = useExplorer.getState()
    if (!controls?.enabled || s.transitioning || s.drag || blocksSceneKeys() || isTextEntry(document.activeElement)) {
      keys.clear()
      velocity.set(0, 0, 0)
      return
    }
    const axis = (positive: string, negative: string) => Number(keys.has(positive)) - Number(keys.has(negative))
    if (!(s.editable && s.selection.components.length)) {
      const yaw = axis('ArrowLeft', 'ArrowRight')
      const pitch = axis('ArrowDown', 'ArrowUp')
      if (yaw || pitch) controls.rotate(yaw * dt * navigation.orbitRadiansPerSecond, pitch * dt * navigation.orbitRadiansPerSecond, false)
    }
    direction.set(...flightDirection(controls.azimuthAngle, axis('KeyW', 'KeyS'), axis('KeyD', 'KeyA'), axis('KeyE', 'KeyQ')))
    const cruise = THREE.MathUtils.clamp(controls.distance * navigation.cruiseDistancesPerSecond,
      navigation.minimumCruise, navigation.maximumCruise) * multiplier.current
    const tau = direction.lengthSq() ? navigation.accelerationSeconds : navigation.brakingSeconds
    direction.multiplyScalar(cruise)
    controls.getTarget(target, true)
    for (const axis of ['x', 'y', 'z'] as const) {
      const step = integrateVelocity(velocity[axis], direction[axis], dt, tau)
      velocity[axis] = step.speed
      target[axis] += step.distance
    }
    if (velocity.lengthSq() || direction.lengthSq()) controls.moveTo(target.x, target.y, target.z, false)
    if (!direction.lengthSq() && velocity.length() < navigation.restSpeed) velocity.set(0, 0, 0)
  }, -2)
  return null
}

/**
 * Flying (strafing, or scrolling past the target) carries the orbit pivot along ahead
 * of the camera, so it can end up far beyond the scene, and a small drag then swings
 * everything around a distant point.
 */
function OrbitAnchor() {
  const controls = useThree((s) => s.controls) as unknown as CameraControls | null
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  useEffect(() => {
    if (!controls) return
    const el = gl.domElement as HTMLCanvasElement
    const forward = new THREE.Vector3()
    const target = new THREE.Vector3()
    const onDown = (e: PointerEvent) => {
      const s = useExplorer.getState()
      if (e.button !== 0 || s.transitioning) return
      raycaster.set(camera.position, camera.getWorldDirection(forward))
      controls.getTarget(target, false)
      const reach = camera.position.distanceTo(target) * 1.5
      // Only re-anchor on something actually under the crosshair, and only if it's not far
      // past the current pivot; otherwise keep the pivot so tilting stays a plain rotation.
      const hit = raycaster
        .intersectObjects(scene.children, true)
        .find((h) => h.distance > (camera as THREE.PerspectiveCamera).near && h.distance < reach && (h.object as THREE.Mesh).isMesh)
      const pivot = hit?.point
      if (!pivot) return
      if (target.distanceTo(pivot) < 0.01) return
      controls.setOrbitPoint(pivot.x, pivot.y, pivot.z)
    }
    // capture phase, so the pivot moves before the controls start the drag
    el.addEventListener('pointerdown', onDown, true)
    return () => el.removeEventListener('pointerdown', onDown, true)
  }, [controls, gl, camera, scene, raycaster])
  return null
}

function TrackpadNavigation() {
  const controls = useThree((s) => s.controls) as unknown as CameraControls | null
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  useEffect(() => {
    if (!controls) return
    const el = gl.domElement
    const ray = new THREE.Raycaster()
    const target = new THREE.Vector3()
    const forward = new THREE.Vector3()
    let lastSwipe = -Infinity
    let swipe = false
    const onWheel = (e: WheelEvent) => {
      if (!controls.enabled || useExplorer.getState().transitioning) return
      if (useExplorer.getState().following) useExplorer.getState().set({ following: false })
      // WheelEvent exposes units but no hardware identity. Keep classification stable
      // through a burst, including the OS-generated momentum tail.
      if (!e.ctrlKey) {
        if (e.timeStamp - lastSwipe > navigation.wheelGestureGapMs) {
          swipe = e.deltaMode === 0 && (e.deltaX !== 0 || Math.abs(e.deltaY) < navigation.fineWheelPixels)
        }
        lastSwipe = e.timeStamp
        if (!swipe) return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      const rect = el.getBoundingClientRect()
      const radius = controls.getPosition(new THREE.Vector3(), true).distanceTo(controls.getTarget(target, true))
      if (!e.ctrlKey && e.deltaX) {
        const units = 2 * radius * Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2) / rect.height
        controls.truck(e.deltaX * units, 0, true)
      }
      if (!e.deltaY) return
      const exponent = THREE.MathUtils.clamp(e.deltaY * (e.ctrlKey ? navigation.pinchGain : navigation.swipeGain),
        -navigation.maxPinchExponent, navigation.maxPinchExponent)
      const desired = radius * Math.exp(exponent)
      const next = THREE.MathUtils.clamp(desired, controls.minDistance, controls.maxDistance)
      camera.getWorldDirection(forward)
      ray.setFromCamera(new THREE.Vector2(2 * (e.clientX - rect.left) / rect.width - 1,
        1 - 2 * (e.clientY - rect.top) / rect.height), camera)
      // Translate along the cursor ray. Dolly supplies its axial component until the
      // minimum radius, then the pivot travels with the camera through the scene.
      target.addScaledVector(ray.ray.direction, (radius - desired) / forward.dot(ray.ray.direction))
      target.addScaledVector(forward, next - radius)
      controls.dollyTo(next, true)
      controls.moveTo(target.x, target.y, target.z, true)
    }
    el.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => el.removeEventListener('wheel', onWheel, true)
  }, [controls, gl, camera])
  return null
}

function TouchTwist() {
  const controls = useThree((s) => s.controls) as unknown as CameraControls | null
  const gl = useThree((s) => s.gl)
  const tracker = useMemo(() => new TouchTwistTracker(), [])
  const controlsRef = useRef(controls)
  controlsRef.current = controls
  const applyTwist = () => {
    const cc = controlsRef.current
    if (!cc) return
    const s = useExplorer.getState()
    if (!cc.enabled || s.transitioning || s.drag) {
      tracker.resetGesture()
      return
    }
    const delta = tracker.sample()
    if (!delta) return
    if (s.following) s.set({ following: false })
    cc.rotate(delta, 0, true)
  }
  useEffect(() => {
    const el = gl.domElement
    const doc = el.ownerDocument
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return
      tracker.down(e.pointerId, e.clientX, e.clientY)
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return
      tracker.move(e.pointerId, e.clientX, e.clientY)
    }
    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return
      tracker.move(e.pointerId, e.clientX, e.clientY)
      applyTwist()
      tracker.up(e.pointerId)
    }
    const onCancel = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return
      tracker.up(e.pointerId)
    }
    const clear = () => tracker.clear()
    el.addEventListener('pointerdown', onDown)
    doc.addEventListener('pointermove', onMove)
    doc.addEventListener('pointerup', onUp)
    doc.addEventListener('pointercancel', onCancel)
    window.addEventListener('blur', clear)
    doc.addEventListener('visibilitychange', clear)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      doc.removeEventListener('pointermove', onMove)
      doc.removeEventListener('pointerup', onUp)
      doc.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('blur', clear)
      doc.removeEventListener('visibilitychange', clear)
      tracker.clear()
    }
  }, [gl, tracker])
  useFrame(applyTwist, -2)
  return null
}

function DepthScaler() {
  const controls = useThree((s) => s.controls) as unknown as CameraControls | null
  const last = useRef(0)
  const tmp = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, scene }) => {
    if (!controls) return
    controls.getTarget(tmp, false)
    const d = camera.position.distanceTo(tmp)
    if (Math.abs(d - last.current) > last.current * 0.05) {
      last.current = d
      const cam = camera as THREE.PerspectiveCamera
      // far must exceed every object in the world (drei <Html> derives label z-order from it)
      const b = worldBounds(useExplorer.getState().model, useExplorer.getState().world)
      const span = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])
      cam.far = Math.max(600, d * 5, (d + span) * 2)
      cam.near = Math.max(0.05, d / 2000)
      cam.updateProjectionMatrix()
    }
    // fog is recreated when the world tint changes, so keep it in sync every frame
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = Math.max(60, d * 1.4)
      scene.fog.far = Math.max(190, d * 4)
    }
  })
  return null
}

function Atmosphere() {
  const bg = useMemo(() => new THREE.Color('#000000'), [])
  return (
    <>
      <color attach="background" args={[bg]} />
      <fog attach="fog" args={[bg, 60, 190]} />
    </>
  )
}

function FirstFrame({ onReady }: { onReady: () => void }) {
  const frames = useRef(0)
  useFrame(() => {
    // useFrame runs before each render, so the second call means the first frame is on screen.
    if (++frames.current === 2) onReady()
  })
  return null
}

function LongestEdge({ onChange }: { onChange: (pixels: number) => void }) {
  const longest = useThree(s => Math.max(s.size.width, s.size.height))
  useEffect(() => onChange(longest), [longest, onChange])
  return null
}

export function Explorer({ initialView, autoRotate, holdRotation = false, keysEnabled = true, onCapture, onReady }: {
  initialView?: InitialView
  autoRotate?: boolean
  holdRotation?: boolean
  keysEnabled?: boolean
  onCapture?: (canvas: HTMLCanvasElement) => void
  onReady?: () => void
}) {
  // A drawing buffer past the backend's limit renders as a black screen, so the pixel ratio gives way first.
  const limit = useBufferLimit()
  const [longest, setLongest] = useState(0)
  const cap = longest ? limit / longest : Infinity
  if (useRendererUnavailable()) return <p className="scene-unavailable" role="status">
    This browser has WebGL turned off, so the 3D map can't load.<span>Turn WebGL on in your browser's settings, then reload.</span></p>
  return (
    <Canvas
      onCreated={({ gl }) => { gl.domElement.tabIndex = -1 }}
      onPointerMissed={(e) => {
        const s = useExplorer.getState()
        if (e.type !== 'click' || s.transitioning || performance.now() <= s.suppressClicksUntil) return
        if (s.mode.kind === 'select') s.select({ components: [] })
        else s.set({ mode: { kind: 'select' } })
      }}
      flat
      dpr={[Math.min(1, cap), Math.min(2, cap)]}
      camera={{ fov: DEFAULT_FOV, near: 0.1, far: 600, position: [20, 20, 20] }}
      gl={createRenderer as never}>
      <LongestEdge onChange={setLongest} />
      <Atmosphere />
      <DepthScaler />
      <ambientLight intensity={0.4} />
      <hemisphereLight args={['#efefef', '#070707', 0.5]} />
      <directionalLight position={[18, 30, 14]} intensity={1.5} />
      <directionalLight position={[-20, 10, -16]} intensity={0.55} />
      <directionalLight position={[0, -20, 10]} intensity={0.25} />
      <LightRig />
      <SkyStars />
      <WorldScene />
      <DirectorRig initialView={initialView} />
      {!autoRotate && keysEnabled && <KeyboardFlight />}
      <TrackpadNavigation />
      <TouchTwist />
      {!autoRotate && <OrbitAnchor />}
      {autoRotate && <AutoRotate held={holdRotation} />}
      <Post onCapture={onCapture} />
      {onReady && <FirstFrame onReady={onReady} />}
    </Canvas>
  )
}

const ROTATE_SPEED = 0.06
const ROTATE_RAMP = 1.5

function AutoRotate({ held }: { held: boolean }) {
  const controls = useThree((s) => s.controls) as unknown as CameraControls | null
  const heldRef = useRef(held)
  heldRef.current = held
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    let running = 0
    const tick = () => {
      const now = performance.now()
      // Clamp so a stalled frame (shader compile, busy tab) can't jump the camera.
      const dt = Math.min((now - last) / 1000, 1 / 30)
      last = now
      if (!heldRef.current) running += dt
      const ramp = Math.min(1, running / ROTATE_RAMP)
      const speed = ROTATE_SPEED * ramp * ramp * (3 - 2 * ramp)
      if (controls && speed && !useExplorer.getState().transitioning) controls.rotate(dt * speed, 0, true)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [controls])
  return null
}
