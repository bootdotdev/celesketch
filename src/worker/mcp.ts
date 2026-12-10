// Every mutating tool is exactly one atomic apply (one history entry), so the human
// watching the editor sees each agent edit land live.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { COLOR_SLOTS, DEFAULT_THEME, HEX_COLOR, THEMES } from '../shared/themes'
import { z } from 'zod'
import { CATALOG, CELL } from '../shared/catalog'
import { layoutReport } from '../shared/diagnostics'
import {
  TIERS,
  slugIndex,
  SLUG_PATTERN,
  ancestryLabel,
  childrenOf,
  descendantsOf,
  endpointLabel,
  isAttached,
  pathOf,
  ROOT,
  worldName,
  type Endpoint,
  type Model,
  type Vec3,
} from '../shared/model'
import type { Operation } from '../shared/ops'
import { projectWorld, type ProjectedEnd } from '../shared/projection'
import { modelingSource } from './agent-setup'
import { DomainError } from '../shared/validate'
import type { ProjectState, User } from '../server/core'
import type { Service } from './service'

const INSTRUCTIONS = `Celesketch builds explorable 3D models of software architectures. A human watches your edits appear live in their browser editor.

MODEL
- A component has parent null at the top level or the id of its container. Any component may contain others.
- Grid: integer cells [x, y, z]. Y is up, x runs left→right, z runs back→front. Every component is the same-sized cube in one cell, with one component per cell. A component's interior is a separate level with its own coordinates, centered on [0, 0, 0].
- Use a catalog type and put product details in the name. Give every component and connection you create a slug: kebab-case and unique in the project, such as "api-gateway" or "api-to-postgres". A slug works anywhere an id is accepted, in the same call and in every later one.
- Connections (pipes) have exactly two ends and a name, and route themselves. Fan-out is several pipes. A pipe may end at a container (e.g. "Frontend → GCP") before you know which child receives it: later, retarget that end to the child with update_connections instead of deleting and recreating the pipe.
- Replicas: make_replicas creates grouped copies of a component, and group_replicas groups existing siblings.
- Optional traffic: frequency (pulse density), thickness (conduit width) and speed each take low, medium or high, relative to the rest of the system. Leave encrypted unset, even on HTTPS hops, unless the user asks to show which hops are encrypted.

DESIGN
- Start flat. Lay a level out on one layer (y = 0), with the main flow reading left→right (clients → edge → services → data) and parallel groups on separate rows (z). When a tier has several components, stack them down its column (z = -2, 0, 2) instead of making the row longer.
- Use another layer only when it carries meaning: a whole tier that every flow passes through (all clients above, or shared data stores below), or when one layer would still need more than about 6 columns. Everything on a layer should share a role.
- Keep layouts TIGHT: use even cells with one empty cell between neighbors (x and z = -2, 0, 2, …), and adjacent layers when a level has tiers (y = 1 over y = 0). Wide spacing just makes everything tiny. Keep related things near each other and replicas side by side.
- Color by one organizing idea, such as a request path versus background processing, or ownership by subsystem: "theme-1" for an API and its handlers, "theme-2" for the queue and its consumers. Two or three slots are usually enough. Use the same slot for a subsystem at every level. Omit color on containers and shared infrastructure so they stay neutral, and on pipes so they blend between their ends. Use a literal "#RRGGBB" only for a color the user asks for. When extending a map, continue the slots it already uses.
- By default, sketch software internals only for first-party code maintained in the project being modeled. Trace one or two important behaviors through its views, modules, algorithms, handlers and I/O. Include external libraries, databases and services as leaf components where they explain a connection, such as which module queries Postgres. Open an external dependency only if the user explicitly asks to explore its internals.
- Sketch each first-party program with about six internal components. A simple program needs fewer. Ten is the ceiling unless the user explicitly asks for a more detailed breakdown of that program.
- A level reads best with roughly 3–12 components. When one gets crowded, group related things into a container and nest the detail one level deeper.
- Names are short (1–3 words) with the product in them: "Postgres (users)", "Next.js web", "Stripe". Connection names say what flows: "HTTPS", "orders", "auth events". Set each pipe's direction.
- Ground the map in the repository or the user's description. Where hosting, replica counts or managed services aren't evident, pick something reasonable and list it as an assumption in the project description.

WORKFLOW
1. Every project-scoped tool takes projectId. Use the one from the user prompt. If none was given, pick from list_projects or call create_project. ${modelingSource}
2. Build in small batches, so the human watches the system grow from the start. Make each call about 5–6 related changes, such as one create_components call with a few components and the connections between them. Read just enough (README, top-level configs) to send the first batch within your first few calls, then alternate: learn a little, add a batch. Never sleep or wait between calls: the editor paces the replay itself.
3. Finish one area before moving on: build a level's outside, then go into one container and fill it, then the next. The editor's camera follows your edits, and jumping between levels makes it chase you. Correcting the map as you learn more is fine.
4. You cannot see the scene, so do not try to work out where pipes will run or what the camera will hide. Place components by the rules above and let layout_report tell you what to move. When a level is finished, run layout_report on it once. If it lists warnings (something hidden, off screen or too small), fix them with one move_components call and run it once more. Two rounds per level is enough: leave whatever remains and move on. Entries under Optional are pipe overlaps and are fine to leave. Never change what connects to what just to improve the picture.
5. After your last edit, call done with the projectId. Then tell the user the map is ready, what each color slot groups, and that they control public access in the Share menu.`

const TYPES = CATALOG.map((t) => t.type) as [string, ...string[]]
const int = z.number().int()
// Plain fixed-length arrays (not tuples) so the published JSON Schema is portable.
const vec3 = () => z.array(z.number().int()).length(3).transform((v) => v as Vec3)
const projectId = z.string()
const opId = z.string().optional().describe('Idempotency key for retries')
const expectedRevision = int.optional().describe('Fail if the project revision differs')
const endpoint = () =>
  z
  .union([z.string(), z.object({ componentId: z.string() }), z.object({ parent: z.string().nullable(), position: vec3() })])
  .describe('Component id or loose end {parent, position}')
const target = z
  .union([z.object({ ids: z.array(z.string()).min(1) }), z.object({ replicaGroupId: z.string() })])
  .describe('{ids:[...]} or {replicaGroupId}')
const modelColor = z.union([z.enum(COLOR_SLOTS), z.string().regex(HEX_COLOR)]).describe('Theme slot or fixed #RRGGBB')
const connectionName = z.string().trim().min(1)
const componentFields = {
  type: z.enum(TYPES).describe('Catalog silhouette. Products go in the name.'),
  name: z.string().describe('What it is called in this system'),
  position: vec3().describe('Integer cell [x, y, z] local to its parent; Y up'),
  color: modelColor.optional().describe('Theme slot or fixed #RRGGBB. Omit for neutral gray.'),
}
const slug = z.string().max(64).regex(SLUG_PATTERN, 'Slug must be kebab-case, such as "api-gateway"').optional().describe('Optional kebab-case handle, unique in the project and usable anywhere an id is accepted')
const componentInput = z.object({
  slug,
  parent: z.string().nullable().optional().describe('Containing id, slug, or null for the top level'),
  ...componentFields,
}).strict()
const tier = z.enum(TIERS)
const trafficFields = {
  frequency: tier.describe('Pulse density'), thickness: tier.describe('Conduit width'), speed: tier.describe('Pulse travel speed'),
  encrypted: z.boolean().describe('Omit unless the user asks to show encryption'),
}
const traffic = z.object(trafficFields).partial().strict().describe('Omit unknown fields')
const trafficPatch = z.object({
  frequency: tier.nullable(), thickness: tier.nullable(), speed: tier.nullable(),
  encrypted: trafficFields.encrypted.nullable(),
}).partial().strict().describe('Merge traffic fields; null clears a field')
const direction = z.enum(['forward', 'backward', 'both', 'none'])

const connectionInput = z.object({ slug, name: connectionName, color: modelColor.optional(), direction: direction.optional(), from: endpoint(), to: endpoint(), traffic: traffic.optional() }).strict()

const text = (s: string): CallToolResult => ({ content: [{ type: 'text', text: s }] })
const json = (v: unknown): CallToolResult => text(JSON.stringify(v))

function failure(e: unknown): CallToolResult {
  if (e instanceof DomainError) {
    const issues = e.issues.length ? '\n' + JSON.stringify(e.issues.slice(0, 20).map(({ code, message, ids }) => ({ code, message, ids }))) : ''
    return { isError: true, content: [{ type: 'text', text: `${e.code}: ${e.message}${issues}` }] }
  }
  console.error(e)
  return { isError: true, content: [{ type: 'text', text: `internal: ${String((e as Error)?.message ?? e)}` }] }
}

const guard =
  <A>(fn: (args: A) => CallToolResult | Promise<CallToolResult>) =>
  async (args: A): Promise<CallToolResult> => {
    try {
      return await fn(args)
    } catch (e) {
      return failure(e)
    }
  }

const fmtV = (v: number[]) => `[${v.join(',')}]`

function componentLabel(m: Model, id: string) {
  const slug = m.components[id]?.slug
  return slug ? `${id} (${slug})` : id
}

function endStr(m: Model, e: Endpoint): string {
  if (isAttached(e)) return `${componentLabel(m, e.componentId)} (${ancestryLabel(m, e.componentId)})`
  return `loose end in ${e.parent && componentLabel(m, e.parent)} at ${fmtV(e.position)}`
}

function projectedStr(m: Model, p: ProjectedEnd, real: Endpoint): string {
  switch (p.kind) {
    case 'component':
      return p.exact ? componentLabel(m, p.id) : `${componentLabel(m, p.id)} (real end deeper: ${endpointLabel(m, real)})`
    case 'loose':
      return `loose end at ${fmtV(p.position)}`
    case 'boundary':
      return 'this container\'s boundary'
    case 'external':
      return `external → ${p.remoteLabel}`
  }
}

function links(base: string, p: ProjectState) {
  return {
    projectId: p.id,
    editorUrl: `${base}/edit/${p.id}`,
    publicUrl: p.isPublic ? `${base}/p/${p.id}` : null,
    revision: p.revision,
    isPublic: p.isPublic,
  }
}

function childCount(m: Model, id: string): number {
  let n = 0
  for (const c of Object.values(m.components)) if (c.parent === id) n++
  return n
}

function tree(m: Model, world: string | null, depth: number, indent = ''): string[] {
  const out: string[] = []
  const kids = childrenOf(m, world).sort((a, b) => a.position[2] - b.position[2] || a.position[0] - b.position[0])
  for (const c of kids) {
    const n = childCount(m, c.id)
    const parts = [`${indent}- ${componentLabel(m, c.id)} [${c.type}] "${c.name}"`]
    parts.push(`@${fmtV(c.position)}`)
    if (c.color) parts.push(`color=${c.color}`)
    if (c.replicaGroupId) parts.push(`group=${c.replicaGroupId}`)
    if (n) parts.push(`· ${n} child${n === 1 ? '' : 'ren'}${depth <= 1 ? ' (not shown)' : ''}`)
    out.push(parts.join(' '))
    if (n && depth > 1) out.push(...tree(m, c.id, depth - 1, indent + '  '))
  }
  return out
}

function checkWorld(m: Model, world: string | null) {
  if (world !== ROOT && !m.components[world]) throw new DomainError('not_found', `Container "${world}" does not exist (use null or a component id or slug)`)
}

function buildServer(svc: Service, user: User, base: string): McpServer {
  const server = new McpServer({ name: 'celesketch', version: '0.1.0' }, { instructions: 'Call ping with the projectId first: it returns the modeling guide to follow.' })
  // The SDK drops arguments a tool does not declare, so a mistyped name would silently fall back to the default.
  const register = server.registerTool.bind(server)
  server.registerTool = ((name: string, config: { inputSchema?: z.ZodRawShape }, cb: never) =>
    register(name, { ...config, inputSchema: z.object(config.inputSchema ?? {}).strict() }, cb)) as typeof server.registerTool
  const owned = (id: string) => svc.get(id, user.id)
  const mutate = async (pid: string, op: Operation, o: { opId?: string; expectedRevision?: number }) => {
    const r = await svc.apply(pid, user.id, op, { actor: 'agent', opId: o.opId, expectedRevision: o.expectedRevision })
    return json({ ok: true, summary: r.summary, revision: r.revision, seq: r.seq, ...(r.createdIds.length ? { createdIds: r.createdIds } : {}), ...(r.duplicate ? { duplicate: true, note: 'opId already applied; nothing changed' } : {}) })
  }
  const RO = { readOnlyHint: true }
  const tracked = <A,>(fn: (args: A) => CallToolResult | Promise<CallToolResult>) => guard(async (args: A) => {
    const result = await fn(args)
    const pid = (args as { projectId?: unknown } | undefined)?.projectId
    if (!result.isError && typeof pid === 'string') await svc.touchAgent(pid).catch(() => {})
    return result
  })

  server.registerTool('ping', { description: 'Call first with the project id from the user prompt: the human sees your agent as connected. Returns the project name and size, plus the modeling guide to follow.', inputSchema: { projectId }, annotations: RO }, tracked(async ({ projectId }) => {
    const s = await owned(projectId)
    return text(`Connected to project "${s.model.name || 'Untitled'}": ${Object.keys(s.model.components).length} components, ${Object.keys(s.model.connections).length} connections, theme ${s.model.theme ?? DEFAULT_THEME}.\n\n${INSTRUCTIONS}`)
  }))
  server.registerTool('done', { description: 'Call once when you have finished building, after your last edit: the human sees your agent as done and the camera flies back out to show the whole map.', inputSchema: { projectId }, annotations: RO }, guard(async ({ projectId }) => {
    const s = await owned(projectId)
    await svc.touchAgent(projectId, true)
    return json({ ok: true, project: s.model.name || 'Untitled', components: Object.keys(s.model.components).length, connections: Object.keys(s.model.connections).length, next: 'Tell the user the map is ready and that they can control public access in the Share menu.' })
  }))
  server.registerTool('list_projects', { description: 'List your projects (id, name, revision, counts, visibility).', annotations: RO }, tracked(async () =>
    json((await svc.listProjects(user.id)).map((p) => ({ id: p.id, name: p.name, revision: p.revision, components: p.components, connections: p.connections, isPublic: !!p.is_public, updatedAt: p.updated_at }))),
  ))

  server.registerTool('create_project', { description: 'Create a private project you own. Returns its id and editor URL; share the editor URL with the user so they can watch.', inputSchema: { name: z.string().optional() } }, tracked(async ({ name }) => json(links(base, await svc.createProject(user, { name })))))

  server.registerTool(
    'get_project',
    { description: 'Returns plain text with the project summary, the containment tree (id, type, name, position, group, child count), and every connection with its endpoints. Use depth to limit tree depth on big projects.', inputSchema: { projectId, depth: int.min(1).optional().describe('Max tree depth (default: all)') }, annotations: RO },
    tracked(async ({ projectId, depth }) => {
      const p = await owned(projectId)
      const m = p.model
      const conns = Object.values(m.connections).map((c) => `- ${c.id}${c.slug ? ` (${c.slug})` : ''} "${c.name}" [${c.direction}]${c.color ? ` color=${c.color}` : ''}: ${endStr(m, c.from)} → ${endStr(m, c.to)}`)
      return text(
        [
          `Project "${m.name}" (${p.id}) — revision ${p.revision}, ${p.isPublic ? 'public' : 'private'}`,
          `Theme: ${m.theme ?? DEFAULT_THEME}`,
          m.description ? `Description: ${m.description}` : '',
          `Editor: ${base}/edit/${p.id}`,
          ...(p.isPublic ? [`Public: ${base}/p/${p.id}`] : []),
          '',
          `Components (${Object.keys(m.components).length}), project top level:`,
          ...(Object.keys(m.components).length ? tree(m, ROOT, depth ?? Infinity) : ['(none)']),
          '',
          `Connections (${conns.length}):`,
          ...(conns.length ? conns : ['(none)']),
        ]
          .filter((l, i) => l !== '' || i > 2)
          .join('\n'),
      )
    }),
  )

  server.registerTool('set_project', { description: 'Rename the project or set its description (null clears the description).', inputSchema: { projectId, name: z.string().optional(), description: z.string().nullable().optional(), opId, expectedRevision } }, tracked(async ({ projectId, name, description, ...o }) => mutate(projectId, { type: 'setProject', name, description }, o)))

  server.registerTool('get_conventions', { description: 'Component type catalog, theme slots and palettes, axis/grid conventions, fields, and traffic tiers.', annotations: RO }, tracked(async () =>
    json({
      types: CATALOG.map((t) => ({ type: t.type, label: t.label, category: t.category, container: !!t.container, description: t.description })),
      grid: { axes: 'Integer cells [x, y, z]; Y is up; x left→right; z back→front', positions: 'Local to the parent level; interior coordinates are independent of the container\'s exterior size', footprint: 'Every component occupies exactly one cell and renders at the same size; one component per cell per level', cellSizeWorldUnits: { x: CELL, y: CELL, z: CELL }, layers: 'Use y for tiers: stack clients above edge above services above data', spacing: 'Leave 1 empty cell between same-layer neighbors; vertical neighbors may be adjacent' },
      palette: { slots: COLOR_SLOTS, defaultTheme: DEFAULT_THEME, themes: THEMES },
      componentFields: { id: 'server-assigned UUIDv7', parent: 'null or containing component id', type: 'catalog silhouette', name: 'name in this system', position: '[x,y,z]', replicaGroupId: 'shared by replicas', color: 'theme slot or fixed #RRGGBB; omit for neutral gray' },
      connectionFields: { id: 'server-assigned UUIDv7', color: 'optional theme slot or fixed #RRGGBB; omit to blend endpoint colors', name: 'required non-empty text shown on the pipe', direction: 'forward | backward | both | none', from: 'endpoint', to: 'endpoint', traffic: 'see traffic' },
      endpoint: '"componentId" | {componentId} | {parent, position} (loose end)',
      traffic: { frequency: 'low | medium | high (pulse density)', thickness: 'low | medium | high (conduit width)', speed: 'low | medium | high (pulse speed)', encrypted: 'omit unless the user asks to show which hops are encrypted', rule: 'omit unknowns' },
    }),
  ))

  server.registerTool(
    'list_world',
    { description: 'What one level contains: its children with positions, and every connection visible from inside it, including pipes that cross its boundary.', inputSchema: { projectId, world: z.string().nullable().default(null).describe('null, or a component id or slug') }, annotations: RO },
    tracked(async ({ projectId, world }) => {
      const m = (await owned(projectId)).model
      if (world) world = slugIndex(m).get(world) ?? world
      checkWorld(m, world)
      const kids = childrenOf(m, world)
      const min = [Infinity, Infinity, Infinity]
      const max = [-Infinity, -Infinity, -Infinity]
      let cells = 0
      for (const k of kids)
        for (const c of [k.position]) {
          cells++
          for (let a = 0; a < 3; a++) {
            min[a] = Math.min(min[a], c[a])
            max[a] = Math.max(max[a], c[a])
          }
        }
      const loose = Object.values(m.connections).flatMap((c) => (['from', 'to'] as const).filter((s) => !isAttached(c[s]) && (c[s] as { parent: string | null }).parent === world).map((s) => ({ connection: c.id, slug: c.slug, side: s, position: (c[s] as { position: number[] }).position })))
      return json({
        world,
        worldSlug: world ? m.components[world]?.slug : undefined,
        worldName: worldName(m, world),
        ancestry: world === ROOT ? '(root)' : ancestryLabel(m, world, 8),
        children: kids.map((k) => ({ id: k.id, slug: k.slug, type: k.type, name: k.name, position: k.position, color: k.color, replicaGroupId: k.replicaGroupId, childCount: childCount(m, k.id) })),
        occupied: cells ? { cells, extent: { min, max } } : { cells: 0 },
        looseEnds: loose,
        connections: projectWorld(m, world).map((pc) => ({ id: pc.conn.id, slug: pc.conn.slug, name: pc.conn.name, color: pc.conn.color, direction: pc.conn.direction, from: projectedStr(m, pc.from, pc.conn.from), to: projectedStr(m, pc.to, pc.conn.to) })),
      })
    }),
  )

  server.registerTool(
    'inspect',
    { description: 'Full records for components and/or connections by id, with ancestry labels; components also list their directly attached connections and interior child count.', inputSchema: { projectId, ids: z.array(z.string()).min(1) }, annotations: RO },
    tracked(async ({ projectId, ids }) => {
      const m = (await owned(projectId)).model
      const index = slugIndex(m)
      return json(
        ids.map((id) => {
          id = index.get(id) ?? id
          const c = m.components[id]
          if (c) {
            const attached = Object.values(m.connections).filter((p) => [p.from, p.to].some((e) => isAttached(e) && e.componentId === id))
            return {
              kind: 'component',
              ...c,
              ancestry: ancestryLabel(m, id, 8),
              path: pathOf(m, id).map(key => componentLabel(m, key)),
              children: childrenOf(m, id).map((k) => componentLabel(m, k.id)),
              descendants: descendantsOf(m, id).length,
              connections: attached.map((p) => ({ id: p.id, slug: p.slug, name: p.name, direction: p.direction, from: endStr(m, p.from), to: endStr(m, p.to) })),
            }
          }
          const p = m.connections[id]
          if (p) return { kind: 'connection', ...p, fromLabel: endStr(m, p.from), toLabel: endStr(m, p.to) }
          return { id, kind: 'not_found' }
        }),
      )
    }),
  )

  server.registerTool(
    'create_components',
    { description: 'Create one or more components atomically (one history entry). Optional connections follow components and may use their slugs. Returns createdIds in input order.', inputSchema: { projectId, components: z.array(componentInput).min(1), connections: z.array(connectionInput).optional(), opId, expectedRevision } },
    tracked(async ({ projectId, components, connections, ...o }) => mutate(projectId, { type: 'createComponents', components, connections }, o)),
  )

  server.registerTool(
    'update_components',
    { description: 'Patch non-placement fields on components by ids or replicaGroupId (bulk-edit replicas). null clears optional fields. To change position or parent level use move_components.', inputSchema: { projectId, target, patch: z.object({ name: z.string(), type: z.string().describe('Catalog type'), color: modelColor.nullable() }).partial().strict(), opId, expectedRevision } },
    tracked(async ({ projectId, target, patch, ...o }) => mutate(projectId, { type: 'updateComponents', target, patch }, o)),
  )

  server.registerTool(
    'move_components',
    {
      description:
        'Move components. One of: (a) {id, position?, parent?}: place ONE component at an absolute position and/or reparent it into another parent (its interior comes along); (b) {moves: [{id, position?, parent?}, ...]}: several absolute placements applied and validated together as ONE step (use this to rearrange a parent or swap two components); (c) {target, offset}: shift several components (or a replica group) by [dx,dy,dz] within their parents. Placing on an occupied cell fails.',
      inputSchema: {
        projectId,
        id: z.string().optional(),
        position: vec3().optional(),
        parent: z.string().nullable().optional().describe('New parent (null or component id)'),
        moves: z.array(z.object({ id: z.string(), position: vec3().optional(), parent: z.string().nullable().optional() })).optional().describe('Batch of absolute placements, applied atomically'),
        target: target.optional(),
        offset: vec3().optional(),
        opId,
        expectedRevision,
      },
    },
    tracked(async ({ projectId, id, position, parent, moves, target, offset, ...o }) => {
      if (moves !== undefined) {
        if (id !== undefined || target !== undefined || offset !== undefined || position !== undefined || parent !== undefined) throw new DomainError('invalid', 'Pass moves alone, without id/position/parent/target/offset')
        return mutate(projectId, { type: 'placeComponents', moves }, o)
      }
      const absolute = id !== undefined
      const relative = target !== undefined || offset !== undefined
      if (absolute === relative) throw new DomainError('invalid', 'Pass one of {id, position?, parent?}, {moves}, or {target, offset}')
      if (absolute) {
        if (position === undefined && parent === undefined) throw new DomainError('invalid', 'Give position and/or parent for the component')
        return mutate(projectId, { type: 'placeComponent', id: id!, position, parent }, o)
      }
      if (!target || !offset) throw new DomainError('invalid', 'Relative moves need both target and offset')
      if (position !== undefined || parent !== undefined) throw new DomainError('invalid', 'position/parent only apply with id')
      return mutate(projectId, { type: 'moveComponents', target, offset }, o)
    }),
  )

  server.registerTool(
    'delete_components',
    {
      description:
        'Delete components, all their descendants, and every connection touching the deleted subtree in one undoable operation.',
      inputSchema: { projectId, ids: z.array(z.string()).min(1), opId, expectedRevision },
      annotations: { destructiveHint: true },
    },
    tracked(async ({ projectId, ids, ...o }) => mutate(projectId, { type: 'deleteComponents', ids }, o)),
  )

  server.registerTool(
    'group_replicas',
    { description: 'Group any siblings under a new server-assigned group ID. Their types, names and colors may differ.', inputSchema: { projectId, ids: z.array(z.string()).min(2), opId, expectedRevision } },
    tracked(async ({ projectId, ids, ...o }) => mutate(projectId, { type: 'groupReplicas', ids }, o)),
  )

  server.registerTool(
    'ungroup_replicas',
    { description: 'Remove selected components from replica groups and clear any remaining singleton.', inputSchema: { projectId, ids: z.array(z.string()).min(1), opId, expectedRevision } },
    tracked(async ({ projectId, ids, ...o }) => mutate(projectId, { type: 'ungroupReplicas', ids }, o)),
  )

  server.registerTool(
    'make_replicas',
    { description: 'Create count nearby sibling copies of this component and group them with the original. Copies have no children or connections.', inputSchema: { projectId, id: z.string(), count: int.min(1).max(20), opId, expectedRevision } },
    tracked(async ({ projectId, id, count, ...o }) => mutate(projectId, { type: 'makeReplicas', id, count }, o)),
  )

  server.registerTool(
    'duplicate_component',
    { description: 'Copy a component (with its whole interior and internal wiring) to one or more positions. group=true (default) puts the original and copies in one replica group. Names auto-increment ("API 2" → "API 3") unless given.', inputSchema: { projectId, id: z.string(), copies: z.array(z.object({ position: vec3(), parent: z.string().nullable().optional(), name: z.string().optional() })).min(1), group: z.boolean().optional(), opId, expectedRevision } },
    tracked(async ({ projectId, id, copies, group, ...o }) => mutate(projectId, { type: 'duplicateComponent', id, copies, group }, o)),
  )

  server.registerTool(
    'create_connections',
    { description: 'Create pipes, each with exactly two ends. An end may be a component at any depth or a container (retarget it to a child later). Default direction is forward.', inputSchema: { projectId, connections: z.array(connectionInput).min(1), opId, expectedRevision } },
    tracked(async ({ projectId, connections, ...o }) => mutate(projectId, { type: 'createConnections', connections }, o)),
  )

  server.registerTool(
    'update_connections',
    {
      description:
        'Patch connections: retarget/refine either end (e.g. move a boundary end from a container to the child that really receives it; the pipe keeps its id), name, direction, and traffic (merged field-by-field; null clears a field).',
      inputSchema: {
        projectId,
        ids: z.array(z.string()).min(1),
        patch: z.object({ name: connectionName, color: modelColor.nullable(), direction, from: endpoint(), to: endpoint(), traffic: trafficPatch }).partial().strict(),
        opId,
        expectedRevision,
      },
    },
    tracked(async ({ projectId, ids, patch, ...o }) => mutate(projectId, { type: 'updateConnections', ids, patch }, o)),
  )

  server.registerTool('delete_connections', { description: 'Delete connections by id.', inputSchema: { projectId, ids: z.array(z.string()).min(1), opId, expectedRevision }, annotations: { destructiveHint: true } }, tracked(async ({ projectId, ids, ...o }) => mutate(projectId, { type: 'deleteConnections', ids }, o)))

  server.registerTool(
    'layout_report',
    {
      description:
        'Render one level from the default camera and report components that are off screen, too small or hidden behind others. Pipe overlaps are listed as optional and are fine to leave. Fix warnings by moving components, never by changing what connects to what.',
      inputSchema: { projectId, world: z.string().nullable().default(null).describe('null, a component id, or "*" for every level with contents'), viewport: z.enum(['desktop', 'laptop', 'phone']).default('desktop') },
      annotations: RO,
    },
    tracked(async ({ projectId, world, viewport }) => {
      const size = viewport === 'phone' ? { width: 390, height: 844 } : viewport === 'laptop' ? { width: 1280, height: 800 } : { width: 1600, height: 900 }
      const model = (await owned(projectId)).model
      if (world) world = slugIndex(model).get(world) ?? world
      if (world === '*') {
        const worlds = [ROOT, ...Object.values(model.components).filter((c) => Object.values(model.components).some((k) => k.parent === c.id)).map((c) => c.id)]
        const reports = worlds.map((w) => layoutReport(model, w, size))
        const lines = reports.map((r) => {
          const n = r.observations.filter((o) => o.severity === 'warning').length
          return `- ${r.world === ROOT ? 'root' : r.world} (${r.worldName}): ${n ? `${n} warning${n === 1 ? '' : 's'}` : 'clean'}`
        })
        const details = reports.filter((r) => r.observations.some((o) => o.severity === 'warning')).map((r) => r.summary)
        return text(`Layout across ${reports.length} levels (${viewport}):\n${lines.join('\n')}${details.length ? '\n\n' + details.join('\n\n') : ''}`)
      }
      const r = layoutReport(model, world, size)
      const warn = r.observations.filter((o) => o.severity === 'warning').map((o) => ({ code: o.code, ids: o.ids }))
      return text(r.summary + (warn.length ? `\n\nWarning ids: ${JSON.stringify(warn)}` : ''))
    }),
  )

  return server
}

function rpcError(status: number, code: number, message: string, headers: Record<string, string> = {}): Response {
  return Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status, headers })
}

export async function handleMcp(svc: Service, req: Request, baseUrl: string, user: User): Promise<Response> {
  const url = new URL(req.url)
  const plain = /^\/mcp\/tools(?:\/([a-z_]+))?$/.exec(url.pathname)
  if (plain) return plainTools(svc, req, baseUrl, user, plain[1], url.searchParams.get('projectId'))
  if (req.method !== 'POST') return rpcError(405, -32000, 'Method not allowed: this MCP endpoint is stateless; send JSON-RPC via POST', { Allow: 'POST' })
  return rpc(svc, req, baseUrl, user)
}

async function rpc(svc: Service, req: Request, baseUrl: string, user: User): Promise<Response> {
  const server = buildServer(svc, user, baseUrl)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  try {
    await server.connect(transport)
    return await transport.handleRequest(req)
  } catch (e) {
    console.error('MCP error', e)
    return rpcError(500, -32603, 'Internal server error')
  } finally {
    // JSON-response mode has the full body by now; closing frees the per-request server.
    void transport.close()
    void server.close()
  }
}

// The helper puts the project id on every URL, and these tools would reject it as an unknown argument.
const UNSCOPED_TOOLS = new Set(['create_project', 'list_projects', 'get_conventions'])

// The same tools as plain text over HTTP, for an agent that signed in mid-session and has to use curl:
// GET lists the tools or shows one tool's schema, POST calls a tool with a JSON object of arguments.
async function plainTools(svc: Service, req: Request, baseUrl: string, user: User, tool: string | undefined, projectId: string | null): Promise<Response> {
  const reply = (body: string, status = 200) => new Response(body + '\n', { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  const send = async (method: string, params?: unknown) => {
    const res = await rpc(svc, new Request(baseUrl + '/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }), baseUrl, user)
    return await res.json() as { result?: { tools?: { name: string; description?: string; inputSchema: unknown }[] } & Partial<CallToolResult>; error?: { message: string } }
  }
  if (req.method === 'GET') {
    const tools = (await send('tools/list')).result?.tools ?? []
    if (!tool) return reply(tools.map(t => `${t.name}: ${t.description}`).join('\n'))
    const found = tools.find(t => t.name === tool)
    return found ? reply(`${found.description}\n\nArguments (JSON Schema):\n${JSON.stringify(found.inputSchema)}`) : reply(`not_found: no tool named ${tool}`, 404)
  }
  if (req.method !== 'POST' || !tool) return reply('invalid: GET lists the tools; POST /mcp/tools/<tool> with a JSON object of arguments calls one', 405)
  const args: unknown = await req.json().catch(() => null)
  if (!args || typeof args !== 'object' || Array.isArray(args)) return reply('invalid: the request body must be a JSON object of arguments, such as {}', 400)
  const body = await send('tools/call', { name: tool, arguments: projectId && !UNSCOPED_TOOLS.has(tool) ? { projectId, ...args } : args })
  if (!body.result) return reply(`invalid: ${body.error?.message ?? 'the call failed'}`, 400)
  const out = (body.result.content ?? []).map(c => c.type === 'text' ? c.text : '').join('\n')
  return reply(out, body.result.isError ? 400 : 200)
}
