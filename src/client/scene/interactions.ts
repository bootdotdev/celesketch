import { childrenOf, componentAt, isAttached, ROOT, type Endpoint, type Vec3 } from '../../shared/model'
import { findFreeCell, type Operation } from '../../shared/ops'
import { innerSide, projectConnection } from '../../shared/projection'
import { useExplorer } from '../store'

export async function send(op: Operation) {
  const s = useExplorer.getState()
  if (!s.sendOp) return null
  return s.sendOp(op)
}

const suppressed = () => performance.now() < useExplorer.getState().suppressClicksUntil

function attachStrand(connId: string, componentId: string) {
  const s = useExplorer.getState()
  const conn = s.model.connections[connId]
  if (!s.editable || !conn || s.model.components[componentId]?.parent !== s.world) return
  const side = innerSide(projectConnection(s.model, s.world, conn))
  if (!side) return
  s.set({ mode: { kind: 'select' }, selection: { components: [], connections: [connId] }, hover: null })
  send({ type: 'updateConnections', ids: [connId], patch: { [side]: { componentId } } })
}

export function clickComponent(id: string, additive: boolean) {
  if (suppressed()) return
  const s = useExplorer.getState()
  id = s.resolveId(id)
  if (!s.model.components[id]) return
  const mode = s.mode
  if (mode.kind === 'connect') {
    if (mode.strandId) return attachStrand(mode.strandId, id)
    if (!mode.from?.length) {
      s.set({ mode: { kind: 'connect', from: [id] }, selection: { components: [id] } })
      return
    }
    if (mode.from.includes(id)) return
    connect(mode.from, { componentId: id })
    return
  }
  if (mode.kind === 'retarget') {
    s.set({ mode: { kind: 'select' } })
    send({ type: 'updateConnections', ids: [mode.connId], patch: { [mode.side]: { componentId: id } } }).then((r) => {
      if (r) useExplorer.getState().set({ selection: { components: [], connections: [mode.connId] } })
    })
    return
  }
  if (additive) {
    const has = s.selection.components.includes(id)
    s.select({ components: has ? s.selection.components.filter((x) => x !== id) : [...s.selection.components, id] })
  } else s.select({ components: [id] })
}

export function clickConnection(id: string, additive = false) {
  if (suppressed()) return
  const s = useExplorer.getState()
  id = s.resolveId(id)
  if (s.mode.kind === 'connect') {
    if (s.mode.from?.length === 1) attachStrand(id, s.mode.from[0])
    return
  }
  if (s.mode.kind !== 'select') s.set({ mode: { kind: 'select' } })
  const current = s.selection.connections ?? []
  const connections = !additive || !s.editable ? [id] : current.includes(id) ? current.filter(item => item !== id) : [...current, id]
  s.select({ components: [], connections })
}

function connect(sourceIds: string[], target: Endpoint) {
  const { model } = useExplorer.getState()
  if (sourceIds.some(id => !model.components[id])) return
  if (isAttached(target) && !model.components[target.componentId]) return
  const targetName = isAttached(target) ? model.components[target.componentId].name : 'loose end'
  useExplorer.getState().set({ mode: { kind: 'select' } }) // one connection per gesture, even on a double click
  send({
    type: 'createConnections',
    connections: sourceIds.map(from => ({
      from,
      to: target,
      direction: 'forward',
      name: `${model.components[from].name} → ${targetName}`,
    })),
  }).then((r) => {
    if (r?.createdIds[0]) useExplorer.getState().set({ mode: { kind: 'select' }, selection: { components: [], connections: r.createdIds } })
  })
}

export function clickCell(cell: Vec3) {
  if (suppressed()) return
  const s = useExplorer.getState()
  const mode = s.mode
  if (mode.kind === 'connect') {
    if (!mode.from?.length) {
      s.set({ mode: { kind: 'select' } })
      return
    }
    const occupied = componentAt(s.model, s.world, cell)
    if (occupied) {
      if (mode.from.includes(occupied.id)) return
      connect(mode.from, { componentId: occupied.id })
    } else {
      connect(mode.from, { parent: s.world, position: cell })
    }
    return
  }
  if (mode.kind === 'retarget') {
    s.set({ mode: { kind: 'select' } })
    send({ type: 'updateConnections', ids: [mode.connId], patch: { [mode.side]: { parent: s.world, position: cell } } })
    return
  }
  const occupied = componentAt(s.model, s.world, cell)
  if (occupied) {
    if (s.editable) clickComponent(occupied.id, false)
    return
  }
  const busy = s.selection.components.length > 0 || (s.selection.connections?.length ?? 0) > 0 || !!s.insertCell || !!s.changeTypeIds
  if (busy) {
    s.set({ selection: { components: [] }, insertCell: null, changeTypeIds: null, hover: null })
    return
  }
  if (!s.editable) return
  s.set({ insertCell: cell, hover: null })
}

export function requestDelete() {
  const s = useExplorer.getState()
  if (!s.editable) return
  if (s.selection.connections?.length) send({ type: 'deleteConnections', ids: s.selection.connections })
  else if (s.selection.components.length) send({ type: 'deleteComponents', ids: s.selection.components })
}

export function moveSelection(offset: Vec3) {
  const s = useExplorer.getState()
  if (!s.editable || !s.selection.components.length) return
  send({ type: 'moveComponents', target: { ids: s.selection.components }, offset })
}

export function detachEnd(connId: string, side: 'from' | 'to') {
  const s = useExplorer.getState()
  const conn = s.model.connections[connId]
  const e = conn?.[side]
  if (!e || !isAttached(e)) return
  const c = s.model.components[e.componentId]
  // A genuinely free cell next to the component, so the end stays loose instead of
  // resolving onto a neighbor.
  const free = findFreeCell(s.model, c.parent, [c.position[0] + 1, c.position[1], c.position[2]])
  send({ type: 'updateConnections', ids: [connId], patch: { [side]: { parent: c.parent, position: free } } })
}

export function worldChildrenCount(world: string | null) {
  return childrenOf(useExplorer.getState().model, world).length
}

export { ROOT }
