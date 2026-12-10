import { resolveColor, pipeColors } from '../../shared/themes'
import { connectionLevel } from './sceneBrightness'
import { Icon } from '../Icon'
import { SceneLabel } from './SceneLabel'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { boxCenter, CELL, cellCenter, typeInfo, UNIT } from '../../shared/catalog'
import { childrenOf, componentAt, isAttached, ROOT, type Component, type Connection, type Endpoint, type Model, type Vec3 } from '../../shared/model'
import { isVec3 } from '../../shared/validate'
import { innerSide } from '../../shared/projection'
import { worldBounds, type OutsideComponent, type RoutedPipe } from '../../shared/routing'
import { useRoutes } from './routes'
import { useExplorer } from '../store'
import { ComponentModel, isContainerType } from './models'
import { emphasize, type Emphasis } from './focusMaterials'
import { Pipe } from './Pipe'
import { ConnectionPreview } from './ConnectionPreview'
import { pipeVisual, type PipeVisual } from './pipeStyle'
import { clickComponent, clickCell, clickConnection } from './interactions'
import { StarLattice } from './Lattice'

function hashSeed(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

export function WorldScene() {
  const model = useExplorer((s) => s.model)
  const world = useExplorer((s) => s.world)
  const editable = useExplorer((s) => s.editable)
  const layer = useExplorer((s) => s.layer)
  const gridBoost = useExplorer((s) => s.gridBoost || !!s.drag)
  const kids = useMemo(() => childrenOf(model, world), [model, world])
  const routes = useRoutes(model, world)
  const bounds = useMemo(() => worldBounds(model, world), [model, world])

  const outside = useMemo(() => {
    const byId = new Map<string, OutsideComponent>()
    for (const r of routes) if (r.outside) byId.set(r.outside.id, r.outside)
    return Array.from(byId.values())
  }, [routes])

  const selection = useExplorer((s) => s.selection)
  const focusing = !!selection.connections?.length || selection.components.length > 0
  const focus = useMemo(() => {
    const components = new Set(selection.components)
    const pipes = new Set<string>()
    for (const route of routes) {
      const ends = [route.ends.from, route.ends.to]
      const incident = ends.some(end => end.kind === 'component' && selection.components.includes(end.id))
      if (incident || selection.connections?.includes(route.id)) {
        pipes.add(route.id)
        if (route.outside) components.add(route.outside.id)
        for (const end of ends) if (end.kind === 'component') components.add(end.id)
      }
    }
    return { components, pipes }
  }, [selection, routes])

  // Fan-out to replicas: strands from one source to members of one replica group get
  // staggered phases, so successive pulses leave the source on strand 1, 2, 3… in turn.
  // Grouping uses the real endpoints, so it also works when the source is outside this world.
  const visuals = useMemo(() => {
    const out = new Map<string, PipeVisual>()
    const groups = new Map<string, RoutedPipe[]>()
    const endKey = (e: Endpoint) => (isAttached(e) ? e.componentId : `${e.parent}:${e.position.join(',')}`)
    const groupOf = (e: Endpoint) => (isAttached(e) ? model.components[e.componentId]?.replicaGroupId : undefined)
    for (const r of routes) {
      const conn = model.connections[r.id]
      const v = pipeVisual(conn, r.length)
      v.phase = (hashSeed(r.id) % 1000) / 1000
      out.set(r.id, v)
      const [src, dst] = conn.direction === 'backward' ? [conn.to, conn.from] : [conn.from, conn.to]
      if (conn.direction === 'none') continue
      const gid = groupOf(dst)
      if (gid) {
        const k = 'out|' + endKey(src) + '|' + gid
        groups.set(k, [...(groups.get(k) ?? []), r])
      }
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue
      const turns = Math.min(g.length, 6)
      g.forEach((r, i) => {
        const v = out.get(r.id)!
        v.phase = i / g.length
        v.spacing *= turns
      })
    }
    return out
  }, [routes, model.connections, model.components])

  return (
    <group>
      <StarLattice pulse={editable && !kids.length} bounds={bounds} activeY={editable ? layer : undefined} boost={editable && gridBoost} />
      {kids.map((c) => (
        <ComponentNode key={c.id} c={c} model={model} emphasis={focus.components.has(c.id) ? 'bright' : focusing ? 'dim' : 'rest'} />
      ))}
      {outside.map(remote => {
        const c = model.components[remote.id]
        return c && <OutsideNode key={c.id} c={c} color={resolveColor(c.color, model.theme)} remote={remote} filled={isContainerType(c.type) && childrenOf(model, c.id).length > 0} dim={focusing && !focus.components.has(c.id)} />
      })}
      {routes.map((r) => (
        <PipeNode key={r.id} route={r} emphasis={focus.pipes.has(r.id) ? 'bright' : focusing ? 'dim' : 'rest'} conn={model.connections[r.id]} visual={visuals.get(r.id)!} model={model} />
      ))}
      {world !== ROOT && <WorldShell model={model} world={world} bounds={bounds} />}
      {editable && <PlacementLayer model={model} world={world} />}
    </group>
  )
}

/** Squat silhouettes are lifted so every model sits centered in its cube with equal visual mass. */
const MODEL_LIFT: Record<string, number> = { 'load-balancer': 0.38, gpu: 0.36, queue: 0.12, compute: 0.18, function: 0.1, cache: 0.08, storage: 0.12, payments: 0.1 }

const ComponentShape = memo(function ComponentShape({ c, color, filled }: { c: Component; color: string; filled: boolean }) {
  return (
    <group position={[0, -UNIT / 2 + (MODEL_LIFT[c.type] ?? 0), 0]}>
      <ComponentModel type={c.type} color={color} w={UNIT} d={UNIT} h={UNIT} seed={hashSeed(c.id)} filled={filled} />
    </group>
  )
})

function OrbitingChildren({ kids, theme }: { kids: Component[]; theme: Model['theme'] }) {
  const orbit = useRef<THREE.Group>(null)
  const elapsed = useRef(0)
  const [reducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useFrame((_, delta) => {
    const group = orbit.current
    if (!group) return
    elapsed.current += Math.min(delta, 0.08)
    const progress = reducedMotion ? 1 : Math.min(elapsed.current / 0.36, 1)
    const ease = 1 - (1 - progress) ** 3
    group.position.y = UNIT * (0.85 - 0.16 * (1 - ease))
    group.scale.setScalar(ease)
    const phase = reducedMotion ? 0 : elapsed.current * 0.28
    group.children.forEach((mini, i) => {
      const angle = phase + 0.32 + i * Math.PI * 2 / group.children.length
      mini.position.set(UNIT * 0.7 * Math.cos(angle), -0.10 * Math.sin(angle), UNIT * 0.57 * Math.sin(angle))
    })
  })
  return <group ref={orbit} name="Orbiting children" scale={0}>
    {kids.slice(0, 5).map(child => <group key={child.id} name={child.name} scale={0.27}>
      <ComponentShape c={child} color={resolveColor(child.color, theme)} filled={false} />
    </group>)}
  </group>
}

function OutsideNode({ c, color, remote, filled, dim }: { c: Component; color: string; remote: OutsideComponent; filled: boolean; dim: boolean }) {
  const shape = useRef<THREE.Group>(null)
  const rim = useRef<THREE.MeshBasicMaterial>(null)
  const offset: Vec3 = [0, 0, 0]
  offset[remote.axis] = -remote.sign * UNIT * 0.78
  const rotation: Vec3 = [remote.axis === 1 ? Math.PI / 2 : 0, remote.axis === 0 ? Math.PI / 2 : 0, 0]
  useLayoutEffect(() => {
    if (shape.current && dim) return emphasize(shape.current, 'dim')
  }, [dim, c, color, filled])
  useFrame(({ clock }) => {
    if (rim.current) rim.current.opacity = (dim ? 0.12 : 0.5) * (0.8 + 0.2 * Math.sin(clock.elapsedTime * 2))
  })
  return <group position={remote.center}>
    <group ref={shape}><ComponentShape c={c} color={color} filled={filled} /></group>
    <group position={offset} rotation={rotation}>
      <mesh>
        <circleGeometry args={[UNIT * 0.8, 48]} />
        <meshBasicMaterial color={color} transparent opacity={dim ? 0.025 : 0.08} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh>
        <ringGeometry args={[UNIT * 0.78, UNIT * 0.8, 48]} />
        <meshBasicMaterial ref={rim} color={color} transparent side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  </group>
}

const ComponentNode = memo(function ComponentNode({ c, model, emphasis }: { emphasis: Emphasis; c: Component; model: Model }) {
  const selected = useExplorer((s) => s.selection.components.includes(c.id))
  const soleSelection = useExplorer(s => s.selection.components.length === 1 && !s.selection.connections?.length)
  const hovered = useExplorer((s) => s.hover?.kind === 'component' && s.hover.id === c.id)
  const mode = useExplorer((s) => s.mode)
  const dragging = useExplorer((s) => !!s.drag?.ids.includes(c.id))
  const agentTouch = useExplorer((s) => s.agentPulse[c.id])
  const meshGroup = useRef<THREE.Group>(null)
  const touch = useRef(false)
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null)
  const brightness = selected || hovered ? 'bright' : emphasis
  const kids = useMemo(() => childrenOf(model, c.id), [model, c.id])
  const color = resolveColor(c.color, model.theme)
  const hasInterior = kids.length > 0
  useLayoutEffect(() => {
    if (meshGroup.current && brightness !== 'rest') return emphasize(meshGroup.current, brightness)
  }, [brightness, c, color, hasInterior])
  const center = cellCenter(c.position)

  const onOver = (e: ThreeEvent<PointerEvent>) => {
    const st = useExplorer.getState()
    if (st.drag || (st.mode.kind === 'connect' && st.mode.from?.includes(c.id))) return
    e.stopPropagation()
    useExplorer.getState().set({ hover: { kind: 'component', id: c.id } })
    document.body.style.cursor = 'pointer'
  }
  const onOut = () => {
    const s = useExplorer.getState()
    if (s.hover?.id === c.id) s.set({ hover: null })
    document.body.style.cursor = ''
  }
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    const st = useExplorer.getState()
    const d = st.drag
    if (d && d.cell.some((v, i) => v !== d.start[i])) return
    e.stopPropagation()
    if (e.delta > 5) return
    const additive = st.editable && (e.nativeEvent.shiftKey || e.nativeEvent.metaKey)
    const { clientX, clientY, timeStamp, detail } = e.nativeEvent
    const previous = lastTap.current
    lastTap.current = null
    if (st.mode.kind === 'select' && !additive && !st.transitioning && performance.now() >= st.suppressClicksUntil) {
      // Touch browsers don't consistently report a click count.
      const doubleTap = previous && timeStamp - previous.time <= 350 &&
        Math.hypot(clientX - previous.x, clientY - previous.y) <= 24
      if (st.selection.components.includes(c.id) && (touch.current ? doubleTap : detail === 2)) {
        void st.director?.enter(c.id)
        return
      }
      if (touch.current) lastTap.current = { time: timeStamp, x: clientX, y: clientY }
    }
    clickComponent(c.id, additive)
  }
  const onDown = (e: ThreeEvent<PointerEvent>) => {
    const s = useExplorer.getState()
    touch.current = e.nativeEvent.pointerType === 'touch'
    if (!touch.current || !s.selection.components.includes(c.id)) lastTap.current = null
    if (!s.editable || s.mode.kind !== 'select' || e.button !== 0) return
    // On touch, a drag that starts on an unselected component orbits the camera: tap to select first, then drag to move.
    if (e.nativeEvent.pointerType === 'touch' && !s.selection.components.includes(c.id)) return
    e.stopPropagation()
    if (e.nativeEvent.metaKey) return
    const sel = s.selection.components.includes(c.id) ? s.selection.components : [c.id]
    if (!e.nativeEvent.shiftKey && sel !== s.selection.components) s.select({ components: sel })
    const ids = sel.filter((id) => s.model.components[id]?.parent === c.parent)
    s.set({ drag: { ids, clone: e.nativeEvent.shiftKey, anchorId: c.id, cell: [...c.position] as Vec3, start: [...c.position] as Vec3 } })
  }

  const outline = mode.kind === 'select' ? selected || hovered || dragging : hovered
  const half = UNIT / 2
  return (
    <group position={center}>
      <group ref={meshGroup} onPointerOver={onOver} onPointerOut={onOut} onClick={onClick} onPointerDown={onDown}>
        <ComponentShape c={c} color={color} filled={hasInterior} />
        <mesh userData={{ pick: 'component', id: c.id }}>
          <boxGeometry args={[UNIT, UNIT, UNIT]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
      {selected && soleSelection && mode.kind === 'select' && hasInterior && <OrbitingChildren kids={kids} theme={model.theme} />}
      {outline && <SelectBox color={selected ? '#fff9e6' : dragging ? '#fde047' : hovered ? color : '#6b675e'} strong={selected || dragging} />}
      {agentTouch && <AgentFlash key={agentTouch} />}
      {(selected || hovered) && <SceneLabel position={[0, -half - 0.24, half]} priority={10}>
        <div className="clabel sel">
          <div className="clabel-name">{c.name}</div>
          <div className="clabel-type">{typeInfo(c.type).label}</div>
        </div>
      </SceneLabel>}
    </group>
  )
})

function SelectBox({ color, strong }: { color: string; strong?: boolean }) {
  const ref = useRef<THREE.LineBasicMaterial>(null)
  const s = UNIT * 1.22
  useFrame(({ clock }) => {
    if (ref.current && strong) ref.current.opacity = 0.75 + Math.sin(clock.elapsedTime * 4) * 0.25
  })
  return (
    <BoxEdges w={s} h={s} d={s} position={[0, 0, 0]}>
      <lineBasicMaterial ref={ref} color={color} transparent opacity={strong ? 1 : 0.6} toneMapped={false} />
    </BoxEdges>
  )
}

function AgentFlash() {
  const ref = useRef<THREE.Mesh>(null)
  const start = useRef<number | null>(null)
  useFrame(({ clock }) => {
    if (!ref.current) return
    if (start.current === null) start.current = clock.elapsedTime
    const t = (clock.elapsedTime - start.current) / 1.6
    const m = ref.current.material as THREE.MeshBasicMaterial
    m.opacity = Math.max(0, 0.5 * (1 - t))
    ref.current.scale.setScalar(1 + t * 0.35)
    ref.current.visible = t < 1
  })
  return (
    <mesh ref={ref}>
      <boxGeometry args={[UNIT * 1.1, UNIT * 1.1, UNIT * 1.1]} />
      <meshBasicMaterial color="#fef3c4" transparent opacity={0.5} toneMapped={false} depthWrite={false} wireframe />
    </mesh>
  )
}

const PipeNode = memo(function PipeNode({ route, conn, visual, model, emphasis }: { emphasis: Emphasis; route: RoutedPipe; conn: Connection; visual: PipeVisual; model: Model }) {
  const hovered = useExplorer((s) => s.hover?.kind === 'connection' && s.hover.id === conn.id)
  const targetable = useExplorer(s => s.mode.kind !== 'connect' || (
    s.mode.from?.length === 1 && s.model.components[s.mode.from[0]]?.parent === s.world && !!innerSide(route.ends)
  ))
  const selected = useExplorer(s => s.selection.connections?.includes(conn.id))
  const dim = emphasis === 'dim' && !hovered
  const { fromColor, toColor } = pipeColors(conn, model)
  const lit = emphasis === 'bright' || hovered
  // Pipes end at the cube's face; extend them a little inward so they visibly plug into the
  // model itself (models are smaller than their cell's cube).
  const pluggedFrom = route.ends.from.kind === 'component' || (route.ends.from.kind === 'external' && !!route.outside)
  const pluggedTo = route.ends.to.kind === 'component' || (route.ends.to.kind === 'external' && !!route.outside)
  const plugged = useMemo(() => {
    const pts = route.points.map((p) => [...p] as Vec3)
    const inward = (end: Vec3, next: Vec3): Vec3 => {
      const d = [end[0] - next[0], end[1] - next[1], end[2] - next[2]]
      const l = Math.hypot(d[0], d[1], d[2]) || 1
      return [end[0] + (d[0] / l) * 0.5, end[1] + (d[1] / l) * 0.5, end[2] + (d[2] / l) * 0.5]
    }
    if (pluggedFrom && pts.length > 1) pts[0] = inward(pts[0], pts[1])
    if (pluggedTo && pts.length > 1) pts[pts.length - 1] = inward(pts[pts.length - 1], pts[pts.length - 2])
    return pts
  }, [route.points, pluggedFrom, pluggedTo])
  // A pipe that leaves this level says where its far end is.
  const { from, to } = route.ends
  const remote = from.kind === 'external' ? `from ${from.remoteLabel}` : to.kind === 'external' ? `to ${to.remoteLabel}` : null
  return (
    <group>
      <Pipe
        id={conn.id}
        points={plugged}
        fromColor={fromColor}
        toColor={toColor}
        encrypted={conn.traffic?.encrypted}
        visual={visual}
        fadeFrom={route.fadeFrom}
        fadeTo={route.fadeTo}
        softFrom={pluggedFrom}
        softTo={pluggedTo}
        selected={emphasis === 'bright'}
        hovered={hovered}
        dim={dim}
        onPointerOver={(e) => {
          if (useExplorer.getState().drag || !targetable) return
          e.stopPropagation()
          useExplorer.getState().set({ hover: { kind: 'connection', id: conn.id } })
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          const s = useExplorer.getState()
          if (s.hover?.id === conn.id) s.set({ hover: null })
          document.body.style.cursor = ''
        }}
        onClick={(e) => {
          e.stopPropagation()
          if (!targetable) return
          if (e.delta > 5) return
          clickConnection(conn.id, e.nativeEvent.shiftKey || e.nativeEvent.metaKey)
        }}
      />
      {(selected || hovered) && <SceneLabel position={route.labelAnchor} center priority={11}>
        <div className="strand-label">
          <span className="strand-name" style={{ borderColor: fromColor }}>{conn.name}</span>
          {remote && <div className="strand-remote">{remote}</div>}
        </div>
      </SceneLabel>}
      {route.sockets.map(socket => (
        <Socket key={socket.side} dim={dim} lit={lit} point={socket.point} kind={socket.kind}
          color={socket.side === 'from' ? fromColor : toColor} connId={conn.id} side={socket.side} end={route.ends[socket.side]} targetable={targetable} />
      ))}
    </group>
  )
})

function Socket({ dim, lit, point, kind, color, connId, side, end, targetable }: { dim: boolean; lit: boolean; point: Vec3; kind: 'loose' | 'boundary'; color: string; connId: string; side: 'from' | 'to'; end: RoutedPipe['ends']['from']; targetable: boolean }) {
  const level = connectionLevel(lit, dim)
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (ref.current) {
      const k = 1 + Math.sin(clock.elapsedTime * 3 + point[0]) * 0.15
      ref.current.scale.set(k, k, k)
    }
  })
  return (
    <group position={point}>
      <group ref={ref}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.2, 0.3, 32]} />
          <meshBasicMaterial color={kind === 'boundary' ? '#ffffff' : color} transparent opacity={level * 0.8} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.1, 16, 12]} />
          <meshBasicMaterial color={kind === 'boundary' ? '#ffffff' : color} transparent opacity={level} toneMapped={false} />
        </mesh>
      </group>
      <mesh
        onClick={(e) => {
          e.stopPropagation()
          if (!targetable || e.delta > 5) return
          const s = useExplorer.getState()
          const additive = e.nativeEvent.shiftKey || e.nativeEvent.metaKey
          if (s.mode.kind === 'retarget' && end.kind === 'loose') {
            clickCell(end.position)
            return
          }
          if (!additive && s.editable && s.mode.kind === 'select' && s.selection.connections?.length === 1 && s.selection.connections[0] === connId) {
            s.set({ mode: { kind: 'retarget', connId, side } })
          } else clickConnection(connId, additive)
        }}
        onPointerOver={e => {
          if (!targetable) return
          e.stopPropagation()
          if (useExplorer.getState().mode.kind === 'retarget' && end.kind === 'loose') useExplorer.setState({ hoverCell: end.position })
          useExplorer.setState({ hover: { kind: 'connection', id: connId } })
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          if (useExplorer.getState().hover?.id === connId) useExplorer.setState({ hover: null })
          document.body.style.cursor = ''
        }}
        onPointerDown={e => e.stopPropagation()}
        userData={{ pick: 'socket' }}
      >
        <sphereGeometry args={[0.45, 8, 8]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  )
}

function WorldShell({ model, world, bounds }: { model: Model; world: string; bounds: { min: Vec3; max: Vec3 } }) {
  const c = model.components[world]
  if (!c) return null
  const color = resolveColor(c.color, model.theme)
  const pad = 2 // same margin the router uses for boundary sockets and edge crossings
  const w = bounds.max[0] - bounds.min[0] + pad * 2
  const h = bounds.max[1] - bounds.min[1] + pad * 2
  const d = bounds.max[2] - bounds.min[2] + pad * 2
  const ctr = boxCenter(bounds)
  return (
    <group position={ctr}>
      <BoxEdges w={w} h={h} d={d} position={[0, 0, 0]}>
        <lineBasicMaterial color={color} transparent opacity={0.14} toneMapped={false} />
      </BoxEdges>
    </group>
  )
}

function PlacementLayer({ model, world }: { model: Model; world: string | null }) {
  const layer = useExplorer((s) => s.layer)
  const mode = useExplorer((s) => s.mode)
  const hoverCell = useExplorer((s) => s.hoverCell)
  const drag = useExplorer((s) => s.drag)
  // The pointer plane passes through the centers of the active layer's cells. While
  // dragging it follows the dragged component's own layer, so there's no parallax.
  const planeLayer = drag ? drag.start[1] : layer
  const y = planeLayer * CELL

  const hoverPreview = !drag && mode.kind === 'select' && hoverCell
    ? [hoverCell[0], layer, hoverCell[2]] as Vec3
    : null
  const showHoverPreview = hoverPreview && !componentAt(model, world, hoverPreview)
  const ghosts = useMemo(() => {
    if (!drag || drag.cell.every((v, i) => v === drag.start[i])) return []
    const moving = new Set(drag.ids)
    return drag.ids.flatMap(id => {
      const c = model.components[id]
      if (!c || c.parent !== world) return []
      const pos = c.position.map((v, i) => v + drag.cell[i] - drag.start[i]) as Vec3
      const hit = componentAt(model, world, pos)
      return [{ c, pos, blocked: !isVec3(pos) || !!hit && (drag.clone || !moving.has(hit.id)) }]
    })
  }, [drag, model, world])
  const blocked = ghosts.some(g => g.blocked)

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    const s = useExplorer.getState()
    // a loose socket under the pointer owns the preview (it sets hoverCell to its own cell)
    if (!s.drag && e.intersections.some((i) => i.object.userData?.pick === 'socket')) return
    const cell: Vec3 = [Math.round(e.point.x / CELL) || 0, s.drag ? s.drag.start[1] : s.layer, Math.round(e.point.z / CELL) || 0]
    if (s.drag && (cell[0] !== s.drag.cell[0] || cell[2] !== s.drag.cell[2] || s.drag.clone !== e.nativeEvent.shiftKey)) s.set({ drag: { ...s.drag, cell, clone: e.nativeEvent.shiftKey } })
    if (!s.hoverCell || s.hoverCell.some((v, i) => v !== cell[i])) s.set({ hoverCell: cell })
  }
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 5) return
    const s = useExplorer.getState()
    if (s.drag) return
    // The active layer can be closer than a visible component or pipe.
    if (e.intersections.some(i => i.object.userData.pick)) return
    clickCell([Math.round(e.point.x / CELL) || 0, layer, Math.round(e.point.z / CELL) || 0])
  }

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} onPointerMove={onMove} onClick={onClick} onPointerOut={() => useExplorer.getState().set({ hoverCell: null })}>
        <planeGeometry args={[2000, 2000]} />
        <meshBasicMaterial visible={false} side={THREE.DoubleSide} />
      </mesh>
      {hoverCell && !showHoverPreview && !drag && mode.kind !== 'connect' && !componentAt(model, world, [hoverCell[0], layer, hoverCell[2]]) && (
        <BoxEdges w={CELL * 0.92} h={UNIT * 1.15} d={CELL * 0.92} position={cellCenter(hoverCell)}>
          <lineBasicMaterial color="#f0ece0" transparent opacity={0.18} toneMapped={false} />
        </BoxEdges>
      )}
      {showHoverPreview && <BoxEdges w={UNIT} h={UNIT} d={UNIT} position={cellCenter(hoverPreview)}>
        <lineBasicMaterial color="#fef3c4" toneMapped={false} />
      </BoxEdges>}
      {ghosts.map(({ c, pos }) => <DragGhost key={c.id} c={c} pos={pos} model={model} blocked={blocked} label={!blocked && c.id === drag?.anchorId ? (drag.clone ? 'Clone' : 'Move') : undefined} />)}
      {mode.kind === 'connect' && <ConnectionPreview model={model} world={world} />}
    </group>
  )
}

function BoxEdges({ w, h, d, position, children }: { w: number; h: number; d: number; position: Vec3; children: React.ReactNode }) {
  const geo = useMemo(() => {
    const box = new THREE.BoxGeometry(w, h, d)
    const e = new THREE.EdgesGeometry(box)
    box.dispose()
    return e
  }, [w, h, d])
  useEffect(() => () => geo.dispose(), [geo])
  return (
    <lineSegments geometry={geo} position={position}>
      {children}
    </lineSegments>
  )
}

function DragGhost({ c, pos, model, blocked, label }: { c: Component; pos: Vec3; model: Model; blocked: boolean; label?: string }) {
  const group = useRef<THREE.Group>(null)
  const color = resolveColor(c.color, model.theme)
  const filled = useMemo(() => isContainerType(c.type) && childrenOf(model, c.id).length > 0, [model, c])
  useLayoutEffect(() => {
    if (!group.current) return
    group.current.traverse(obj => { obj.raycast = () => {} })
    return emphasize(group.current, blocked ? 'blockedGhost' : 'ghost')
  }, [blocked, c, color, filled])
  return <group position={cellCenter(pos)}>
    <group ref={group}><ComponentShape c={c} color={color} filled={filled} /></group>
    {label && <SceneLabel position={[0, UNIT * 1.25, 0]} center priority={12}><span className="drag-label">{label}</span></SceneLabel>}
  </group>
}
