import type { ThemeId } from './themes'
import { CATALOG_BY_TYPE } from './catalog'
import {
  componentAt,
  descendantsOf,
  fromDocument,
  isAttached,
  occupies,
  pathOf,
  ROOT,
  type ArchitectureDocument,
  type Component,
  type Connection,
  type Direction,
  type Endpoint,
  type Model,
  type Traffic,
  type Vec3,
  endpointLabel,
  slugIndex,
} from './model'
import { DomainError, parseDocument, validateModel } from './validate'

export type Target = { ids: string[] } | { replicaGroupId: string }

export interface ComponentInput {
  slug?: string
  parent?: string | null
  type: string
  name: string
  position: Vec3
  color?: string
}

export interface ComponentPatch {
  name?: string
  type?: string
  color?: string | null
}

export type EndpointInput = Endpoint | string

export interface ConnectionInput {
  color?: string
  slug?: string
  name: string
  direction?: Direction
  from: EndpointInput
  to: EndpointInput
  traffic?: Traffic
}

export type TrafficPatch = { [K in keyof Traffic]?: Traffic[K] | null }

export interface ConnectionPatch {
  color?: string | null
  name?: string
  direction?: Direction
  traffic?: TrafficPatch
  from?: EndpointInput
  to?: EndpointInput
}

export type Operation =
  | { type: 'cloneComponents'; ids: string[]; offset: Vec3 }
  | { type: 'createComponents'; components: ComponentInput[]; connections?: ConnectionInput[] }
  | { type: 'updateComponents'; target: Target; patch: ComponentPatch }
  | { type: 'moveComponents'; target: Target; offset: Vec3 }
  | { type: 'placeComponent'; id: string; position?: Vec3; parent?: string | null }
  | { type: 'placeComponents'; moves: { id: string; position?: Vec3; parent?: string | null }[] }
  | { type: 'deleteComponents'; ids: string[] }
  | { type: 'groupReplicas' | 'ungroupReplicas'; ids: string[] }
  | { type: 'makeReplicas'; id: string; count: number }
  | { type: 'duplicateComponent'; id: string; copies: { position: Vec3; parent?: string | null; name?: string }[]; group?: boolean }
  | { type: 'createConnections'; connections: ConnectionInput[] }
  | { type: 'updateConnections'; ids: string[]; patch: ConnectionPatch }
  | { type: 'deleteConnections'; ids: string[] }
  | { type: 'setProject'; theme?: ThemeId; name?: string; description?: string | null }
  | { type: 'replaceDocument'; document: ArchitectureDocument }

export interface EntityChange<T> {
  before?: T
  after?: T
}

export interface ChangeSet {
  components: Record<string, EntityChange<Component>>
  connections: Record<string, EntityChange<Connection>>
  project?: EntityChange<ProjectDetails>
}

export interface ApplyContext {
  newId: (prefix: 'c' | 'p' | 'g') => string
}

export interface ApplyResult {
  model: Model
  changes: ChangeSet
  summary: string
  createdIds: string[]
}

const fail = (message: string, ids?: string[]): never => {
  throw new DomainError('invalid', message, [{ severity: 'error', code: 'invalid', message, ids }])
}

function resolveTarget(m: Model, t: Target): Component[] {
  if ('ids' in t && Array.isArray(t.ids)) {
    if (!t.ids.length) fail('target.ids is empty')
    return t.ids.map((id) => m.components[id] ?? fail(`Component "${id}" does not exist (expected an id or slug)`, [id]))
  }
  const gid = (t as { replicaGroupId: string }).replicaGroupId
  const members = Object.values(m.components).filter((c) => c.replicaGroupId === gid)
  if (!members.length) fail(`No components belong to replica group "${gid}"`)
  return members
}

export function resolveEndpoint(m: Model, e: EndpointInput): Endpoint {
  if (typeof e === 'string') {
    if (!m.components[e]) fail(`Component "${e}" does not exist (expected an id or slug)`, [e])
    return { componentId: e }
  }
  if (!e || typeof e !== 'object') return fail('Endpoint must be {componentId} or {parent, position}')
  if (isAttached(e)) {
    if (!m.components[e.componentId]) fail(`Component "${e.componentId}" does not exist (expected an id or slug)`, [e.componentId])
    return { componentId: e.componentId }
  }
  const parent = e.parent
  if (parent !== null && typeof parent !== 'string') fail('Loose endpoints require a parent id or null')
  if (parent !== ROOT && !m.components[parent]) fail(`Container "${parent}" does not exist (expected an id or slug)`, [parent])
  if (!Array.isArray(e.position) || e.position.length !== 3 || !e.position.every(Number.isInteger)) fail('Loose endpoint position must be three integers [x, y, z]')
  const hit = componentAt(m, parent, e.position)
  if (hit) return { componentId: hit.id }
  return { parent, position: [...e.position] as Vec3 }
}

function allIds(m: Model): Set<string> {
  return new Set([...Object.keys(m.components), ...Object.keys(m.connections)])
}

function claimId(prefix: 'c' | 'p' | 'g', ctx: ApplyContext, taken: Set<string>): string {
  let id = ctx.newId(prefix)
  while (taken.has(id)) id = ctx.newId(prefix)
  taken.add(id)
  return id
}

function buildComponent(input: ComponentInput, id: string, parent: string | null): Component {
  if (!input || typeof input !== 'object') fail('Component input must be an object')
  const c: Component = {
    id,
    parent,
    type: input.type,
    name: typeof input.name === 'string' ? input.name.trim() : input.name,
    position: Array.isArray(input.position) ? ([...input.position] as Vec3) : (input.position as Vec3),
  }
  if ('replicaGroupId' in input) fail('Use groupReplicas to assign a replica group')
  if (input.slug !== undefined) c.slug = input.slug
  if (input.color !== undefined) c.color = input.color
  return c
}

function nextNames(m: Model, base: string, count: number): string[] {
  const match = base.match(/^(.*?)(\s*)(\d+)$/)
  const stem = match ? match[1] : base
  const sep = match ? match[2] || ' ' : ' '
  let max = match ? Number(match[3]) : 1
  const re = new RegExp('^' + stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(\\d+)$')
  for (const c of Object.values(m.components)) {
    const mm = c.name.match(re)
    if (mm) max = Math.max(max, Number(mm[1]))
  }
  return Array.from({ length: count }, (_, i) => `${stem}${sep}${max + i + 1}`)
}

type ProjectDetails = Pick<Model, 'name' | 'description' | 'theme'>

function projectDetails({ name, description, theme }: Model): ProjectDetails {
  return { name, description, theme }
}

function setDetails(model: Model, details: ProjectDetails) {
  model.name = details.name
  if (details.description) model.description = details.description
  else delete model.description
  if (details.theme) model.theme = details.theme
  else delete model.theme
}

export function computeChanges(before: Model, after: Model): ChangeSet {
  const changes: ChangeSet = { components: {}, connections: {} }
  for (const kind of ['components', 'connections'] as const) {
    const b = before[kind] as Record<string, Component | Connection>
    const a = after[kind] as Record<string, Component | Connection>
    const keys = new Set([...Object.keys(b), ...Object.keys(a)])
    for (const k of keys) {
      if (b[k] !== a[k]) (changes[kind] as Record<string, EntityChange<unknown>>)[k] = { before: b[k], after: a[k] }
    }
  }
  if (before.name !== after.name || before.description !== after.description || before.theme !== after.theme)
    changes.project = { before: projectDetails(before), after: projectDetails(after) }
  return changes
}

export function changeCount(c: ChangeSet): number {
  return Object.keys(c.components).length + Object.keys(c.connections).length + (c.project ? 1 : 0)
}

function attachLooseEnds(m: Model, placed: Component[]) {
  if (!placed.length) return
  for (const conn of Object.values(m.connections)) {
    let next: Connection | undefined
    for (const side of ['from', 'to'] as const) {
      const e = (next ?? conn)[side]
      if (!e || typeof e !== 'object' || isAttached(e) || !isVec3Like(e.position)) continue
      const hit = placed.find((c) => c.parent === e.parent && isVec3Like(c.position) && occupies(c, e.position))
      if (hit) next = { ...(next ?? conn), [side]: { componentId: hit.id } }
    }
    if (next) m.connections[conn.id] = next
  }
}

function isVec3Like(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
}

export function findFreeCell(m: Model, parent: string | null, near: Vec3, ignore: Set<string> = new Set()): Vec3 {
  const comps = Object.values(m.components).filter((c) => c.parent === parent && !ignore.has(c.id) && isVec3Like(c.position))
  const free = (p: Vec3) => !comps.some((c) => occupies(c, p))
  if (free(near)) return near
  for (let r = 1; r < 200; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
        const p: Vec3 = [near[0] + dx, near[1], near[2] + dz]
        if (free(p)) return p
      }
  return near
}

function placementChanged(a: Component | undefined, b: Component): boolean {
  if (!a) return true
  return a.parent !== b.parent || a.position.some((v, i) => v !== b.position[i])
}

export interface DeletionScope {
  roots: string[]
  components: string[]
  touching: string[]
}

export function deletionScope(m: Model, rawIds: string[]): DeletionScope {
  const ids = [...new Set(rawIds)]
  const requested = new Set(ids)
  const roots = ids.filter(id => m.components[id] && !pathOf(m, id).slice(0, -1).some(parent => requested.has(parent)))
  const deleted = new Set(roots.flatMap(root => [root, ...descendantsOf(m, root)]))
  const touches = (end: Endpoint) => isAttached(end) ? deleted.has(end.componentId) : end.parent !== ROOT && deleted.has(end.parent)
  const touching = Object.values(m.connections).filter(conn => touches(conn.from) || touches(conn.to)).map(conn => conn.id)
  return { roots, components: [...deleted], touching }
}

export function applyOperation(before: Model, op: Operation, ctx: ApplyContext): ApplyResult {
  if (!op || typeof op !== 'object' || typeof (op as { type?: unknown }).type !== 'string') fail('Operation must be an object with a type')
  const m: Model = { ...before, components: { ...before.components }, connections: { ...before.connections } }
  const taken = allIds(before)
  for (const c of Object.values(before.components)) if (c.replicaGroupId) taken.add(c.replicaGroupId)
  const created: string[] = []
  const index = slugIndex(before)
  for (const key of index.keys()) taken.add(key)
  const lookup = (id: string) => index.get(id) ?? id
  if ('id' in op) op = { ...op, id: lookup(op.id) }
  if ('ids' in op) op = { ...op, ids: op.ids.map(lookup) }
  if ('target' in op && 'ids' in op.target) op = { ...op, target: { ids: op.target.ids.map(lookup) } }
  const resolveParent = <T extends { parent?: string | null }>(item: T) =>
    item.parent ? { ...item, parent: lookup(item.parent) } : item
  if (op.type === 'placeComponent') op = resolveParent(op)
  if (op.type === 'placeComponents') op = { ...op, moves: op.moves.map(move => ({ ...resolveParent(move), id: lookup(move.id) })) }
  if (op.type === 'duplicateComponent') op = { ...op, copies: op.copies.map(resolveParent) }
  const endpoint = (e: EndpointInput): EndpointInput => typeof e === 'string' ? lookup(e)
    : isAttached(e) ? { componentId: lookup(e.componentId) }
    : { ...e, parent: e.parent === null ? null : lookup(e.parent) }
  function allocate(input: ComponentInput | ConnectionInput, prefix: 'c' | 'p') {
    if ('id' in input) fail('Entity ids are assigned by the server')
    const id = claimId(prefix, ctx, taken)
    if (input.slug !== undefined) {
      if (taken.has(input.slug) || index.has(input.slug)) fail(`Slug "${input.slug}" is already held by "${lookup(input.slug)}"`)
      index.set(input.slug, id)
      taken.add(input.slug)
    }
    return id
  }
  function assignReplicaGroup(targets: Component[], groupId?: string) {
    const previous = new Set(targets.map(c => c.replicaGroupId))
    function assign(c: Component, id?: string) {
      const next = { ...c }
      if (id) next.replicaGroupId = id
      else delete next.replicaGroupId
      m.components[c.id] = next
    }
    for (const c of targets) assign(c, groupId)
    const survivors = new Map<string, Component | null>()
    for (const c of Object.values(m.components)) {
      const id = c.replicaGroupId
      if (id && previous.has(id)) survivors.set(id, survivors.has(id) ? null : c)
    }
    for (const member of survivors.values()) if (member) assign(member)
  }
  function createConnections(inputs: ConnectionInput[]) {
    for (const input of inputs) {
      for (const key of Object.keys(input)) {
        if (!['slug', 'name', 'from', 'to', 'direction', 'color', 'traffic'].includes(key)) fail(`Unknown connection field "${key}"`)
      }
      const id = allocate(input, 'p')
      const c: Connection = {
        id,
        name: input.name,
        direction: input.direction ?? 'forward',
        from: resolveEndpoint(m, endpoint(input.from)),
        to: resolveEndpoint(m, endpoint(input.to)),
      }
      if (input.slug !== undefined) c.slug = input.slug
      if (input.color !== undefined) c.color = input.color
      if (input.traffic !== undefined) c.traffic = input.traffic
      m.connections[id] = c
      created.push(id)
    }
  }
  let summary = ''

  switch (op.type) {
    case 'createComponents': {
      if (!Array.isArray(op.components) || !op.components.length) fail('components must be a non-empty array')
      // Allow later items to reference earlier ones as their parent.
      for (const input of op.components) {
        const parent = input.parent == null ? null : lookup(input.parent)
        const id = allocate(input, 'c')
        if (parent !== ROOT && !m.components[parent]) fail(`Container "${parent}" does not exist for "${input.name}"`, [parent])
        m.components[id] = buildComponent(input, id, parent)
        created.push(id)
      }
      summary = `Created ${created.length === 1 ? `"${m.components[created[0]].name}"` : `${created.length} components (${created.map((id) => m.components[id].name).slice(0, 6).join(', ')}${created.length > 6 ? ', …' : ''})`}`
      if (op.connections) createConnections(op.connections)
      break
    }
    case 'updateComponents': {
      const targets = resolveTarget(m, op.target)
      const p = op.patch ?? fail('patch is required')
      if ((p as Record<string, unknown>).position !== undefined || (p as Record<string, unknown>).parent !== undefined)
        fail('Use placeComponent (one component, absolute position or new parent) or moveComponents (offset) to change positions')
      if ('replicaGroupId' in p) fail('Use groupReplicas or ungroupReplicas to change replica groups')
      for (const t of targets) {
        const next: Component = { ...t }
        if (p.name !== undefined) next.name = String(p.name).trim()
        if (p.type !== undefined) next.type = p.type
        if (p.color === null) delete next.color
        else if (p.color !== undefined) next.color = p.color
        m.components[t.id] = next
      }
      summary = `Updated ${targets.length === 1 ? `"${targets[0].name}"` : `${targets.length} components`} (${Object.keys(p).join(', ')})`
      break
    }
    case 'moveComponents': {
      const targets = resolveTarget(m, op.target)
      const o = op.offset
      if (!Array.isArray(o) || o.length !== 3 || !o.every(Number.isInteger)) fail('offset must be three integers [dx, dy, dz]')
      for (const t of targets) m.components[t.id] = { ...t, position: [t.position[0] + o[0], t.position[1] + o[1], t.position[2] + o[2]] }
      summary = `Moved ${targets.length === 1 ? `"${targets[0].name}"` : `${targets.length} components`}`
      break
    }
    case 'placeComponent': {
      const t = m.components[op.id] ?? fail(`Component "${op.id}" does not exist (expected an id or slug)`, [op.id])
      const next = { ...t }
      if (op.parent !== undefined) {
        if (op.parent !== ROOT && !m.components[op.parent]) fail(`Container "${op.parent}" does not exist (expected an id or slug)`, [op.parent])
        if (op.parent === t.id || (op.parent !== ROOT && descendantsOf(m, t.id).includes(op.parent))) fail(`Cannot move "${t.name}" inside itself`, [t.id])
        next.parent = op.parent
      }
      if (op.position !== undefined) next.position = [...op.position] as Vec3
      m.components[t.id] = next
      summary = `Placed "${t.name}"${op.parent !== undefined && op.parent !== t.parent ? ` in ${op.parent === ROOT ? 'the top level' : `"${m.components[op.parent].name}"`}` : ''}`
      break
    }
    case 'placeComponents': {
      // Several absolute placements validated together, so swaps and rearrangements are one step.
      if (!Array.isArray(op.moves) || !op.moves.length) fail('moves must be a non-empty array of {id, position?, parent?}')
      const seenIds = new Set<string>()
      for (const mv of op.moves) {
        const t = m.components[mv.id] ?? fail(`Component "${mv.id}" does not exist (expected an id or slug)`, [mv.id])
        if (seenIds.has(mv.id)) fail(`Component "${mv.id}" appears twice in moves`, [mv.id])
        seenIds.add(mv.id)
        const next = { ...t }
        if (mv.parent !== undefined) {
          if (mv.parent !== ROOT && !m.components[mv.parent]) fail(`Container "${mv.parent}" does not exist (expected an id or slug)`, [mv.parent])
          if (mv.parent === t.id) fail(`Cannot move "${t.name}" inside itself`, [t.id])
          next.parent = mv.parent // containment cycles are checked on the completed hierarchy below
        }
        if (mv.position !== undefined) next.position = [...mv.position] as Vec3
        m.components[t.id] = next
      }
      summary = `Rearranged ${op.moves.length} component${op.moves.length === 1 ? '' : 's'} (${op.moves.map((mv) => `"${m.components[mv.id].name}"`).slice(0, 5).join(', ')}${op.moves.length > 5 ? ', …' : ''})`
      break
    }
    case 'deleteComponents': {
      if (!Array.isArray(op.ids) || !op.ids.length) fail('ids must be a non-empty array')
      for (const id of op.ids) if (!m.components[id]) fail(`Component "${id}" does not exist (expected an id or slug)`, [id])
      const scope = deletionScope(m, op.ids)
      for (const id of scope.touching) delete m.connections[id]
      for (const id of scope.components) delete m.components[id]
      const names = scope.roots.map((r) => `"${before.components[r].name}"`).join(', ')
      const extra = scope.components.length - scope.roots.length
      summary = `Deleted ${names}${extra ? ` and ${extra} contained component${extra === 1 ? '' : 's'}` : ''}${scope.touching.length ? `, removed ${scope.touching.length} connection${scope.touching.length === 1 ? '' : 's'}` : ''}`
      break
    }
    case 'groupReplicas':
    case 'ungroupReplicas': {
      if (!Array.isArray(op.ids) || !op.ids.length) fail('ids must be a non-empty array')
      const targets = resolveTarget(m, { ids: [...new Set(op.ids)] })
      if (op.type === 'groupReplicas') {
        if (targets.length < 2 || targets.some(c => c.parent !== targets[0].parent)) fail('Select at least two distinct components in the same parent')
        assignReplicaGroup(targets, claimId('g', ctx, taken))
        summary = `Grouped ${targets.length} replicas`
      } else {
        assignReplicaGroup(targets)
        summary = `Ungrouped ${targets.length} components`
      }
      break
    }
    case 'makeReplicas': {
      const src = m.components[op.id] ?? fail(`Component "${op.id}" does not exist (expected an id or slug)`)
      if (!Number.isInteger(op.count) || op.count < 1 || op.count > 20) fail('count must be an integer from 1 to 20')
      const replicaGroupId = claimId('g', ctx, taken)
      assignReplicaGroup([src], replicaGroupId)
      for (const name of nextNames(m, src.name, op.count)) {
        const id = claimId('c', ctx, taken)
        const position = findFreeCell(m, src.parent, src.position)
        m.components[id] = { ...src, id, name, position, replicaGroupId }
        delete m.components[id].slug
        created.push(id)
      }
      summary = `Made ${op.count} replicas of "${src.name}"`
      break
    }
    case 'cloneComponents': {
      const copies = new Map<string, string>()
      const queue = [...op.ids]
      for (const id of queue) {
        if (copies.has(id)) fail('Clone roots must be distinct and disjoint')
        const src = before.components[id] ?? fail(`Unknown component "${id}"`)
        const copyId = claimId('c', ctx, taken)
        const parent = src.parent && copies.get(src.parent)
        const position = parent ? src.position : src.position.map((v, i) => v + op.offset[i]) as Vec3
        const copy = { ...src, id: copyId, position, parent: parent ?? src.parent }
        delete copy.slug
        delete copy.replicaGroupId
        m.components[copyId] = copy
        created.push(copyId)
        copies.set(id, copyId)
        for (const child of Object.values(before.components)) if (child.parent === id) queue.push(child.id)
      }
      function copiedEndpoint(e: Endpoint): Endpoint | undefined {
        if (isAttached(e)) {
          const componentId = copies.get(e.componentId)
          if (componentId) return { componentId }
        } else if (e.parent && copies.has(e.parent)) return { ...e, parent: copies.get(e.parent)! }
      }
      for (const conn of Object.values(before.connections)) {
        const from = copiedEndpoint(conn.from), to = copiedEndpoint(conn.to)
        if (from && to) {
          const id = claimId('p', ctx, taken)
          m.connections[id] = { ...conn, id, from, to }
          delete m.connections[id].slug
          created.push(id)
        }
      }
      summary = `Copied ${copies.size} components`
      break
    }
    case 'duplicateComponent': {
      const src = m.components[op.id] ?? fail(`Component "${op.id}" does not exist (expected an id or slug)`, [op.id])
      if (!Array.isArray(op.copies) || !op.copies.length) fail('copies must be a non-empty array of {position}')
      if (op.copies.length > 200) fail('At most 200 copies per operation')
      const subtree = [src.id, ...descendantsOf(m, src.id)]
      const inSubtree = new Set(subtree)
      let gid = src.replicaGroupId
      if (op.group !== false && !gid) {
        gid = claimId('g', ctx, taken)
        m.components[src.id] = { ...src, replicaGroupId: gid }
      }
      const names = nextNames(m, src.name, op.copies.length)
      const internalConns = Object.values(m.connections).filter((c) =>
        [c.from, c.to].every((e) => (isAttached(e) ? inSubtree.has(e.componentId) : e.parent !== null && inSubtree.has(e.parent))),
      )
      op.copies.forEach((copy, i) => {
        const map = new Map<string, string>()
        const interiorGroups = new Map<string, string>()
        for (const id of subtree) map.set(id, claimId('c', ctx, taken))
        for (const id of subtree) {
          const orig = before.components[id]
          const nid = map.get(id)!
          const c: Component = { ...orig, id: nid, parent: id === src.id ? (copy.parent === undefined ? src.parent : copy.parent) : map.get(orig.parent!)! }
          delete c.slug
          if (id === src.id) {
            c.position = [...copy.position] as Vec3
            c.name = copy.name ?? names[i]
            if (op.group !== false) c.replicaGroupId = gid
            else delete c.replicaGroupId
          } else if (orig.replicaGroupId) {
            const group = interiorGroups.get(orig.replicaGroupId) ?? claimId('g', ctx, taken)
            interiorGroups.set(orig.replicaGroupId, group)
            c.replicaGroupId = group
          }
          m.components[nid] = c
          created.push(nid)
        }
        for (const conn of internalConns) {
          const pid = claimId('p', ctx, taken)
          const remap = (e: Endpoint): Endpoint => (isAttached(e) ? { componentId: map.get(e.componentId)! } : { parent: map.get(e.parent!)!, position: [...e.position] as Vec3 })
          created.push(pid)
          m.connections[pid] = { ...conn, id: pid, from: remap(conn.from), to: remap(conn.to) }
          delete m.connections[pid].slug
        }
      })
      summary = `Duplicated "${src.name}" ×${op.copies.length}${subtree.length > 1 ? ` with ${subtree.length - 1} interior component${subtree.length === 2 ? '' : 's'} each` : ''}${gid && op.group !== false ? ` (replica group ${gid})` : ''}`
      break
    }
    case 'createConnections': {
      if (!Array.isArray(op.connections) || !op.connections.length) fail('connections must be a non-empty array')
      createConnections(op.connections)
      {
        const counts = new Map<string, number>()
        for (const id of created) {
          const l = m.connections[id].name
          counts.set(l, (counts.get(l) ?? 0) + 1)
        }
        const parts = [...counts].map(([l, n]) => (n > 1 ? `${n} × "${l}"` : `"${l}"`))
        summary = `Connected ${parts.slice(0, 5).join(', ')}${parts.length > 5 ? ` and ${parts.length - 5} more kinds` : ''}`
      }
      break
    }
    case 'updateConnections': {
      if (!Array.isArray(op.ids) || !op.ids.length) fail('ids must be a non-empty array')
      const p = op.patch ?? fail('patch is required')
      for (const key of Object.keys(p)) {
        if (!['name', 'from', 'to', 'direction', 'color', 'traffic'].includes(key)) fail(`Unknown connection field "${key}"`)
      }
      for (const id of op.ids) {
        const conn = m.connections[id] ?? fail(`Connection "${id}" does not exist (expected an id or slug)`, [id])
        const next: Connection = { ...conn }
        if (p.name !== undefined) next.name = p.name
        if (p.direction !== undefined) next.direction = p.direction
        if (p.from !== undefined) next.from = resolveEndpoint(m, endpoint(p.from))
        if (p.to !== undefined) next.to = resolveEndpoint(m, endpoint(p.to))
        if (p.color === null) delete next.color
        else if (p.color !== undefined) next.color = p.color
        if (p.traffic !== undefined) {
          const t: Record<string, unknown> = { ...(conn.traffic ?? {}) }
          for (const [k, v] of Object.entries(p.traffic)) {
            if (v === null) delete t[k]
            else if (v !== undefined) t[k] = v
          }
          if (Object.keys(t).length) next.traffic = t as Traffic
          else delete next.traffic
        }
        m.connections[id] = next
      }
      summary = `Updated ${op.ids.length === 1 ? `"${m.connections[op.ids[0]].name}"` : `${op.ids.length} connections`} (${Object.keys(p).join(', ')})`
      if (op.ids.length === 1 && (p.from !== undefined || p.to !== undefined)) {
        const c = m.connections[op.ids[0]]
        summary += `: now ${endpointLabel(m, c.from)} → ${endpointLabel(m, c.to)}`
      }
      break
    }
    case 'deleteConnections': {
      if (!Array.isArray(op.ids) || !op.ids.length) fail('ids must be a non-empty array')
      const labels: string[] = []
      for (const id of op.ids) {
        const conn = m.connections[id] ?? fail(`Connection "${id}" does not exist (expected an id or slug)`, [id])
        labels.push(`"${conn.name}"`)
        delete m.connections[id]
      }
      summary = `Removed connection${op.ids.length === 1 ? '' : 's'} ${labels.join(', ')}`
      break
    }
    case 'setProject': {
      if (op.theme !== undefined) m.theme = op.theme
      if (op.name !== undefined) {
        if (typeof op.name !== 'string') fail('Project name must be a string')
        m.name = op.name.trim()
      }
      if (op.description === null || op.description === '') delete m.description
      else if (op.description !== undefined) m.description = op.description
      summary = `Updated project details`
      break
    }
    case 'replaceDocument': {
      const parsed = parseDocument(op.document)
      if (!parsed.doc) throw new DomainError('invalid', parsed.issues.map((i) => i.message).join('\n'), parsed.issues)
      const keys = new Map<string, string>()
      for (const c of parsed.doc.components) {
        const id = claimId('c', ctx, taken)
        keys.set(c.id, id)
        created.push(id)
      }
      const remap = (key: string) => keys.get(key) ?? fail(`Unknown import key "${key}"`)
      const parent = (key: string | null) => key === null ? null : remap(key)
      const endpoint = (e: Endpoint): Endpoint => isAttached(e)
        ? { componentId: remap(e.componentId) }
        : { parent: parent(e.parent), position: e.position }
      const groups = new Map<string, string>()
      for (const { replicaGroupId: key } of parsed.doc.components) {
        if (key && !groups.has(key)) groups.set(key, claimId('g', ctx, taken))
      }
      const next = fromDocument({
        ...parsed.doc,
        components: parsed.doc.components.map(c => ({ ...c, ...(c.replicaGroupId && { replicaGroupId: groups.get(c.replicaGroupId)! }), id: remap(c.id), parent: parent(c.parent) })),
        connections: parsed.doc.connections.map(c => {
          const id = claimId('p', ctx, taken)
          created.push(id)
          return { ...c, id, from: endpoint(c.from), to: endpoint(c.to) }
        }),
      })
      setDetails(m, next)
      m.components = next.components
      m.connections = next.connections
      attachLooseEnds(m, Object.values(m.components))
      summary = `Replaced the project with an imported document (${Object.keys(m.components).length} components, ${Object.keys(m.connections).length} connections)`
      break
    }
    default:
      fail(`Unknown operation type "${(op as { type: string }).type}"`)
  }

  const placed = Object.values(m.components).filter((c) => m.components[c.id] !== before.components[c.id] && placementChanged(before.components[c.id], c))
  attachLooseEnds(m, placed)

  const errors = validateModel(m).filter((i) => i.severity === 'error')
  if (errors.length) throw new DomainError('invalid', errors.map((e) => e.message).slice(0, 8).join('\n'), errors)

  const changes = computeChanges(before, m)
  return { model: m, changes, summary, createdIds: created }
}

export function revertChanges(current: Model, changes: ChangeSet, deepEqual: (a: unknown, b: unknown) => boolean): Model {
  const conflicts: string[] = []
  for (const kind of ['components', 'connections'] as const) {
    for (const [id, ch] of Object.entries(changes[kind])) {
      const now = (current[kind] as Record<string, unknown>)[id]
      if (!deepEqual(now, ch.after)) conflicts.push(id)
    }
  }
  if (changes.project && !deepEqual(projectDetails(current), changes.project.after)) conflicts.push('project')
  if (conflicts.length)
    throw new DomainError('conflict', `Cannot undo: ${conflicts.length} affected object${conflicts.length === 1 ? ' has' : 's have'} changed since (${conflicts.slice(0, 8).join(', ')}). Inspect history and edit manually instead.`, [
      { severity: 'error', code: 'conflict', message: 'Changed since the operation being undone', ids: conflicts },
    ])
  const m: Model = { ...current, components: { ...current.components }, connections: { ...current.connections } }
  const restoredSlugs: { entity: Component | Connection; slug: string }[] = []
  for (const kind of ['components', 'connections'] as const) {
    const rec = m[kind] as Record<string, unknown>
    for (const [id, ch] of Object.entries(changes[kind])) {
      if (ch.before === undefined) delete rec[id]
      else if (!ch.after && ch.before.slug) {
        const restored = { ...ch.before }
        delete restored.slug
        restoredSlugs.push({ entity: restored, slug: ch.before.slug })
        rec[id] = restored
      } else rec[id] = ch.before
    }
  }
  if (restoredSlugs.length) {
    const occupied = new Set(slugIndex(m).keys())
    for (const c of Object.values(m.components)) if (c.replicaGroupId) occupied.add(c.replicaGroupId)
    for (const { entity, slug } of restoredSlugs) {
      if (!occupied.has(slug)) entity.slug = slug
      occupied.add(slug)
    }
  }
  if (changes.project?.before) setDetails(m, changes.project.before)
  const errors = validateModel(m).filter((i) => i.severity === 'error')
  if (errors.length) throw new DomainError('conflict', 'Cannot undo: the result would be invalid.\n' + errors.map((e) => e.message).join('\n'), errors)
  return m
}

export function applyChanges(m: Model, changes: ChangeSet): Model {
  const next: Model = { ...m, components: { ...m.components }, connections: { ...m.connections } }
  for (const kind of ['components', 'connections'] as const) {
    const rec = next[kind] as Record<string, unknown>
    for (const [id, ch] of Object.entries(changes[kind])) {
      if (ch.after === undefined) delete rec[id]
      else rec[id] = ch.after
    }
  }
  if (changes.project?.after) setDetails(next, changes.project.after)
  return next
}

