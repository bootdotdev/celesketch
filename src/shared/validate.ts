import { isColor, isTheme } from './themes'
import { CATALOG, CATALOG_BY_TYPE } from './catalog'
import { SLUG_PATTERN, TIERS, type Component, type Connection, cellKey, FORMAT_VERSION, isAttached, ROOT, type ArchitectureDocument, type Endpoint, type Model } from './model'

export type Severity = 'error' | 'warning' | 'info'

export interface Issue {
  severity: Severity
  code: string
  message: string
  path?: string
  ids?: string[]
}

export class DomainError extends Error {
  code: string
  issues: Issue[]
  constructor(code: string, message: string, issues: Issue[] = []) {
    super(message)
    this.code = code
    this.issues = issues
  }
}

const ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/
const DIRECTIONS = ['forward', 'backward', 'both', 'none']
const MAX_COORD = 10000

function isInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= MAX_COORD
}

export function isVec3(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every(isInt)
}

function validEndpointShape(e: unknown): e is Endpoint {
  if (!e || typeof e !== 'object') return false
  const o = e as Record<string, unknown>
  if (typeof o.componentId === 'string') return true
  return (o.parent === null || typeof o.parent === 'string') && isVec3(o.position)
}

export function validateId(id: unknown): string | undefined {
  if (typeof id !== 'string' || !ID_RE.test(id)) return 'IDs must be 1–64 characters of letters, digits, _ . : -'
  return undefined
}

function trafficIssues(conn: Connection, path: string): Issue[] {
  const t = conn.traffic
  const issues: Issue[] = []
  function invalid(field: string, reason: string) {
    const location = path + '.traffic' + (field ? '.' + field : '')
    issues.push({ severity: 'error', code: 'traffic', message: location + ' ' + reason, path: location, ids: [conn.id] })
  }
  if (t === undefined) return issues
  if (!t || typeof t !== 'object' || Array.isArray(t)) invalid('', 'must be an object')
  else {
    for (const key of ['frequency', 'thickness', 'speed'] as const) {
      if (t[key] !== undefined && !TIERS.includes(t[key])) invalid(key, 'must be one of ' + TIERS.join(', '))
    }
    if (t.encrypted !== undefined && typeof t.encrypted !== 'boolean') invalid('encrypted', 'must be true or false')
    for (const key of Object.keys(t)) {
      if (!['frequency', 'thickness', 'speed', 'encrypted'].includes(key)) invalid(key, 'is an unknown traffic field')
    }
  }
  return issues
}

function checkSlugs(comps: Component[], conns: Connection[], report: (message: string) => void) {
  const entities = [...comps, ...conns]
  const owners = new Map(entities.map(e => [e.id, e.id]))
  for (const c of comps) if (c.replicaGroupId) owners.set(c.replicaGroupId, c.replicaGroupId)
  for (const e of entities) {
    if (e.slug === undefined) continue
    if (typeof e.slug !== 'string' || e.slug.length > 64 || !SLUG_PATTERN.test(e.slug)) report(`Invalid slug "${e.slug}" on "${e.id}": expected kebab-case, at most 64 characters`)
    if (owners.has(e.slug)) report(`Slug "${e.slug}" is already held by "${owners.get(e.slug)}"`)
    owners.set(e.slug, e.id)
  }
}

export function validateModel(m: Model, opts: { reportLooseEnds?: boolean } = {}): Issue[] {
  const issues: Issue[] = []
  const comps = Object.values(m.components)
  const conns = Object.values(m.connections)
  const err = (code: string, message: string, path?: string, ids?: string[]) => issues.push({ severity: 'error', code, message, path, ids })

  if (m.theme !== undefined && !isTheme(m.theme)) err('theme', 'Unknown project theme', 'theme')
  if (typeof m.name !== 'string') err('name', 'Project name must be a string', 'name')

  checkSlugs(comps, conns, message => err('slug', message))

  const seen = new Set<string>()
  const groupParents = new Map<string, string | null>()
  comps.forEach((c, i) => {
    const p = `components[${i}]`
    const idErr = validateId(c.id)
    if (idErr) err('id', `${p}.id ${JSON.stringify(c.id)}: ${idErr}`, `${p}.id`, [c.id])
    if (seen.has(c.id)) err('duplicate-id', `Duplicate id "${c.id}"`, `${p}.id`, [c.id])
    seen.add(c.id)
    if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 120) err('name', `${p} (${c.id}): name must be 1–120 characters`, `${p}.name`, [c.id])
    if (c.color !== undefined && !isColor(c.color)) err('color', `${p}.color must be a theme slot or #RRGGBB`, `${p}.color`, [c.id])
    if (typeof c.type !== 'string' || !Object.hasOwn(CATALOG_BY_TYPE, c.type))
      err('type', `${p} (${c.id}): unknown type ${JSON.stringify(c.type)}. Use one of: ${CATALOG.map((t) => t.type).join(', ')} (put product names like "PostgreSQL" in name)`, `${p}.type`, [c.id])
    if (!isVec3(c.position)) err('position', `${p} (${c.id}): position must be three integers [x, y, z]`, `${p}.position`, [c.id])
    if (c.parent !== ROOT && !m.components[c.parent]) err('parent', `${p} (${c.id}): parent "${c.parent}" does not exist (use null or a component id)`, `${p}.parent`, [c.id])
    if (c.replicaGroupId !== undefined && (typeof c.replicaGroupId !== 'string' || !c.replicaGroupId)) err('group', `${p} (${c.id}): replicaGroupId must be a non-empty string`, `${p}.replicaGroupId`, [c.id])
    if (c.replicaGroupId) {
      if (groupParents.has(c.replicaGroupId) && groupParents.get(c.replicaGroupId) !== c.parent)
        err('group', 'Grouped components must share the same parent', p, [c.id])
      else groupParents.set(c.replicaGroupId, c.parent)
    }
  })

  for (const c of comps) {
    let cur = c.parent
    const visited = new Set<string>([c.id])
    while (cur !== ROOT && m.components[cur]) {
      if (visited.has(cur)) {
        err('cycle', `Containment cycle involving "${c.id}" (${c.name})`, undefined, [...visited])
        break
      }
      visited.add(cur)
      cur = m.components[cur].parent
    }
  }

  const occupied = new Map<string, string>()
  for (const c of comps) {
    if (!isVec3(c.position)) continue
    const k = c.parent + '|' + cellKey(c.position)
    const other = occupied.get(k)
    if (other && other !== c.id) {
      const o = m.components[other]
      err('overlap', `"${c.name}" (${c.id}) and "${o.name}" (${o.id}) are both at cell [${c.position.join(', ')}] in parent "${c.parent}". Move one of them; each cell holds one component.`, undefined, [c.id, o.id])
    }
    occupied.set(k, c.id)
  }

  conns.forEach((p, i) => {
    const path = `connections[${i}]`
    const idErr = validateId(p.id)
    if (idErr) err('id', `${path}.id ${JSON.stringify(p.id)}: ${idErr}`, `${path}.id`, [p.id])
    if (seen.has(p.id)) err('duplicate-id', `Duplicate id "${p.id}"`, `${path}.id`, [p.id])
    seen.add(p.id)
    if (typeof p.name !== 'string' || !p.name.trim()) err('name', `${path}.name must be a non-empty string`, `${path}.name`, [p.id])
    for (const field of Object.keys(p)) {
      if (!['slug', 'id', 'name', 'direction', 'from', 'to', 'color', 'traffic'].includes(field)) err('connection', `${path}.${field} is unknown`, path, [p.id])
    }
    if (p.color !== undefined && !isColor(p.color)) err('color', `${path}.color must be a theme slot or #RRGGBB`, `${path}.color`, [p.id])
    if (!DIRECTIONS.includes(p.direction)) err('direction', `${path} (${p.id}): direction must be one of ${DIRECTIONS.join(', ')}`, `${path}.direction`, [p.id])
    for (const side of ['from', 'to'] as const) {
      const e = p[side]
      if (!validEndpointShape(e)) {
        err('endpoint', `${path} (${p.id}).${side}: endpoint must be {componentId} or {parent, position:[x,y,z]}`, `${path}.${side}`, [p.id])
        continue
      }
      if (isAttached(e)) {
        if (!m.components[e.componentId]) err('endpoint', `${path} (${p.id}).${side}: component "${e.componentId}" does not exist`, `${path}.${side}.componentId`, [p.id])
      } else {
        if (e.parent !== ROOT && !m.components[e.parent]) err('endpoint', `${path} (${p.id}).${side}: parent "${e.parent}" does not exist`, `${path}.${side}.parent`, [p.id])
        else if (opts.reportLooseEnds) issues.push({ severity: 'info', code: 'loose-end', message: `"${p.name ?? p.id}" has an intentional loose ${side} end at [${e.position.join(', ')}] in parent "${e.parent}"`, ids: [p.id] })
      }
    }
    if (validEndpointShape(p.from) && validEndpointShape(p.to) && isAttached(p.from) && isAttached(p.to) && p.from.componentId === p.to.componentId) err('self-loop', `${path} (${p.id}): both ends attach to "${p.from.componentId}"`, path, [p.id])
    issues.push(...trafficIssues(p, path))
  })

  if (opts.reportLooseEnds) {
    const hasKids = new Set(comps.map((c) => c.parent))
    for (const p of conns)
      for (const side of ['from', 'to'] as const) {
        const e = p[side]
        if (validEndpointShape(e) && isAttached(e) && hasKids.has(e.componentId))
          issues.push({ severity: 'info', code: 'unrefined-boundary', message: `"${p.name ?? p.id}" ends on the boundary of "${m.components[e.componentId]?.name ?? e.componentId}", which has an interior. If a specific child handles it, retarget that end with update_connections (keeps the pipe's id).`, ids: [p.id, e.componentId] })
      }
  }

  return issues
}

export function parseDocument(input: unknown): { doc?: ArchitectureDocument; issues: Issue[] } {
  const issues: Issue[] = []
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { issues: [{ severity: 'error', code: 'shape', message: 'Document must be a JSON object' }] }
  const d = input as Record<string, unknown>
  if (d.formatVersion !== FORMAT_VERSION)
    return { issues: [{ severity: 'error', code: 'version', message: `Unsupported formatVersion ${JSON.stringify(d.formatVersion)}. This server reads formatVersion ${FORMAT_VERSION}.`, path: 'formatVersion' }] }
  if (d.theme !== undefined && !isTheme(d.theme)) issues.push({ severity: 'error', code: 'theme', message: 'Unknown project theme', path: 'theme' })
  if (d.name !== undefined && typeof d.name !== 'string') issues.push({ severity: 'error', code: 'name', message: 'Project name must be a string', path: 'name' })
  if (!Array.isArray(d.components)) issues.push({ severity: 'error', code: 'shape', message: 'components must be an array', path: 'components' })
  if (!Array.isArray(d.connections)) issues.push({ severity: 'error', code: 'shape', message: 'connections must be an array', path: 'connections' })
  if (issues.length) return { issues }
  const comps = (d.components as unknown[]).map((c, i) => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      issues.push({ severity: 'error', code: 'shape', message: `components[${i}] must be an object`, path: `components[${i}]` })
      return null
    }
    const o = c as Record<string, unknown>
    for (const key of Object.keys(o)) if (!['slug', 'id','parent','type','name','position','replicaGroupId','color'].includes(key))
      issues.push({ severity: 'error', code: 'field', message: `Unknown component field "${key}"` })
    return o
  })
  const conns = (d.connections as unknown[]).map((c, i) => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      issues.push({ severity: 'error', code: 'shape', message: `connections[${i}] must be an object`, path: `connections[${i}]` })
      return null
    }
    const o = c as Record<string, unknown>
    for (const key of Object.keys(o)) {
      if (!['slug', 'id', 'from', 'to', 'direction', 'name', 'color', 'traffic'].includes(key))
        issues.push({ severity: 'error', code: 'field', message: `Unknown connection field "${key}"` })
    }
    for (const side of ['from', 'to'] as const) {
      if (!validEndpointShape(o[side])) issues.push({ severity: 'error', code: 'endpoint', message: `connections[${i}].${side} requires a componentId or a parent and position` })
    }
    const connection = c as Connection
    issues.push(...trafficIssues(connection, `connections[${i}]`))
    return { ...connection, direction: o.direction ?? 'forward' }
  })
  if (issues.length) return { issues }
  // Duplicate ids must be caught on the raw arrays: converting to a map would silently keep the last one.
  const firstSeen = new Map<string, string>()
  for (const kind of ['components', 'connections'] as const) {
    const records = d[kind] as Record<string, unknown>[]
    records.forEach((record, i) => {
      const path = `${kind}[${i}]`
      const id = record.id
      if (typeof id !== 'string') {
        issues.push({ severity: 'error', code: 'id', message: path + '.id must be a string', path: path + '.id' })
        return
      }
      const prev = firstSeen.get(id)
      if (prev) issues.push({ severity: 'error', code: 'duplicate-id', message: `Duplicate id "${id}" at ${path} (first used at ${prev})`, path: path + '.id', ids: [id] })
      else firstSeen.set(id, path)
    })
  }
  if (issues.length) return { issues }
  const doc = {
    formatVersion: FORMAT_VERSION,
    name: typeof d.name === 'string' ? d.name.trim() : '',
    theme: d.theme,
    description: typeof d.description === 'string' ? d.description : undefined,
    components: comps,
    connections: conns,
  } as unknown as ArchitectureDocument
  checkSlugs(doc.components, doc.connections, message => issues.push({ severity: 'error', code: 'slug', message }))
  return issues.length ? { issues } : { doc, issues }
}
