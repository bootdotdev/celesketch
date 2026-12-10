import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { componentAt, isAttached, type Connection, type Endpoint, type Model, type Vec3 } from '../../shared/model'
import { innerSide, projectConnection } from '../../shared/projection'
import type { RoutedPipe } from '../../shared/routing'
import { isVec3 } from '../../shared/validate'
import { useExplorer } from '../store'
import { emphasize } from './focusMaterials'
import { Pipe } from './Pipe'
import { pipeColors } from '../../shared/themes'
import { pipeVisual, plugPipePoints } from './pipeStyle'
import { usePreviewRoutes } from './routes'

const NO_RAYCAST = () => {}
const EMPTY_SET: ReadonlySet<string> = new Set()

function endpointKey(e: Endpoint): string {
  return isAttached(e) ? `c:${e.componentId}` : `l:${e.parent ?? ''}:${e.position.join(',')}`
}

export function ConnectionPreview({ model, world }: { model: Model; world: string | null }) {
  const mode = useExplorer((s) => s.mode)
  const hover = useExplorer((s) => s.hover)
  const hoverCell = useExplorer((s) => s.hoverCell)
  const layer = useExplorer((s) => s.layer)

  const plan = useMemo(() => {
    if (mode.kind !== 'connect') return null

    if (mode.strandId) {
      const conn = model.connections[mode.strandId]
      const side = conn ? innerSide(projectConnection(model, world, conn)) : null
      if (!conn || !side) return null
      if (hover?.kind !== 'component' || model.components[hover.id]?.parent !== world) return null
      const previewConn: Connection = { ...conn, [side]: { componentId: hover.id } }
      const conns = new Map<string, Connection>([[conn.id, previewConn]])
      const ids = new Set<string>([conn.id])
      const cacheKey = `strand:${conn.id}|${side}:c:${hover.id}`
      const previewModel: Model = {
        ...model,
        connections: { ...model.connections, [conn.id]: previewConn },
      }
      return { cacheKey, previewModel, conns, ids }
    }

    const sourceIds = (mode.from ?? []).filter((id) => !!model.components[id])
    if (!sourceIds.length) return null

    let target: Endpoint | null = null
    if (hover?.kind === 'component' && model.components[hover.id]?.parent === world) {
      target = { componentId: hover.id }
    } else if (hoverCell) {
      const cell: Vec3 = [hoverCell[0], layer, hoverCell[2]]
      if (isVec3(cell)) {
        const hit = componentAt(model, world, cell)
        target = hit ? { componentId: hit.id } : { parent: world, position: cell }
      }
    }
    if (!target) return null
    if (isAttached(target) && sourceIds.includes(target.componentId)) return null

    const conns = new Map<string, Connection>()
    const added: Record<string, Connection> = {}
    const ids = new Set<string>()
    sourceIds.forEach((fromId, i) => {
      const id = `__connect_preview_${i}`
      const c: Connection = {
        id,
        name: '',
        direction: 'forward',
        from: { componentId: fromId },
        to: target,
      }
      conns.set(id, c)
      added[id] = c
      ids.add(id)
    })

    const cacheKey = `from:${sourceIds.join(',')}|to:${endpointKey(target)}`
    const previewModel: Model = {
      ...model,
      connections: { ...model.connections, ...added },
    }
    return { cacheKey, previewModel, conns, ids }
  }, [mode, hover, hoverCell, layer, model, world])

  const routes = usePreviewRoutes(
    model,
    plan?.previewModel ?? null,
    world,
    plan?.cacheKey ?? null,
    plan?.ids ?? EMPTY_SET,
  )

  if (!plan || !routes.length) return null

  return (
    <group>
      {routes.map((route) => {
        const conn = plan.conns.get(route.id)
        if (!conn) return null
        return <PreviewPipe key={route.id} route={route} conn={conn} model={plan.previewModel} />
      })}
    </group>
  )
}

function PreviewPipe({ route, conn, model }: { route: RoutedPipe; conn: Connection; model: Model }) {
  const ghostRef = useRef<THREE.Group>(null)
  const { fromColor, toColor } = pipeColors(conn, model)
  const plugged = useMemo(() => plugPipePoints(route), [route])
  const visual = useMemo(() => pipeVisual(conn, route.length), [conn, route.length])

  useLayoutEffect(() => {
    if (!ghostRef.current) return
    ghostRef.current.traverse((obj) => {
      obj.raycast = NO_RAYCAST
    })
    return emphasize(ghostRef.current, 'ghost')
  }, [route, conn.traffic?.encrypted, fromColor, toColor])

  return (
    <group ref={ghostRef}>
      <Pipe
        id={conn.id}
        points={plugged}
        fromColor={fromColor}
        toColor={toColor}
        encrypted={conn.traffic?.encrypted}
        visual={visual}
        fadeFrom={route.fadeFrom}
        fadeTo={route.fadeTo}
        softFrom={route.ends.from.kind === 'component'}
        softTo={route.ends.to.kind === 'component'}
        selected={false}
        hovered={false}
        dim={false}
        opacity={2.3}
        interactive={false}
      />
      {route.sockets.map((socket) => (
        <PreviewSocket
          key={socket.side}
          point={socket.point}
          kind={socket.kind}
          color={socket.side === 'from' ? fromColor : toColor}
        />
      ))}
    </group>
  )
}

function PreviewSocket({ point, kind, color }: { point: Vec3; kind: 'loose' | 'boundary'; color: string }) {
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
        <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
          <ringGeometry args={[0.2, 0.3, 32]} />
          <meshBasicMaterial color={kind === 'boundary' ? '#ffffff' : color} transparent opacity={0.65} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh raycast={NO_RAYCAST}>
          <sphereGeometry args={[0.1, 16, 12]} />
          <meshBasicMaterial color={kind === 'boundary' ? '#ffffff' : color} transparent opacity={0.8} toneMapped={false} />
        </mesh>
      </group>
    </group>
  )
}
