import { DurableObject } from 'cloudflare:workers'
import { apiUrls } from '../shared/apiUrls'
import { layoutReport } from '../shared/diagnostics'
import { toDocument } from '../shared/model'
import { DomainError, parseDocument, validateModel } from '../shared/validate'
import type { ProjectState, User } from '../server/core'
import { pageHead, sitemap } from './discovery'
import { discoverProjects, projectRow, setProjectStar, starState, type ProjectRow } from './db'
import { authorize, isMcp, oauthResponse, revokeGrants } from './oauth'
import { agentConnectResponse } from './agentConnect'
import { authResponse, clearSessionCookie, sessionUser } from './auth'
import { deleteContact } from './contacts'
import { agentSetup, setupSources } from './agent-setup'
import { Service } from './service'

export { ProjectDO as ProjectStore } from './project'

// Retain the alpha namespace for rollback. Its old alarms must not write to the new index.
export class ProjectDO extends DurableObject {
  async alarm() {}
}

type Ctx = { req: Request; url: URL; env: Env; svc: Service; base: string; params: Record<string, string> }
type Handler = (c: Ctx) => Promise<Response | unknown>

const routes: { method: string; pattern: URLPattern; auth: boolean; handler: (c: Ctx & { user: User }) => Promise<Response | unknown> }[] = []
const route = (method: string, path: string, handler: Handler, auth = false) => routes.push({ method, pattern: new URLPattern({ pathname: path }), auth, handler })
const authed = (method: string, path: string, handler: (c: Ctx & { user: User }) => Promise<Response | unknown>) =>
  routes.push({ method, pattern: new URLPattern({ pathname: path }), auth: true, handler })

function errorResponse(e: unknown): Response {
  if (e instanceof DomainError) {
    const status = e.code === 'not_found' ? 404 : e.code === 'conflict' ? 409 : e.code === 'unauthorized' ? 401 : 422
    return Response.json({ error: { code: e.code, message: e.message, issues: e.issues } }, { status })
  }
  console.error(e)
  return Response.json({ error: { code: 'internal', message: String((e as Error)?.message ?? e) } }, { status: 500 })
}

async function body(req: Request): Promise<Record<string, any>> {
  if (!req.headers.get('content-type')?.includes('json')) return {}
  const b = await req.json().catch(() => {
    throw new DomainError('invalid', 'Request body is not valid JSON')
  })
  return b && typeof b === 'object' ? (b as Record<string, any>) : {}
}

function summary(p: ProjectRow, base: string) {
  return {
    id: p.id,
    name: p.name,
    description: p.description ?? undefined,
    revision: p.revision,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    components: p.components,
    connections: p.connections,
    isPublic: !!p.is_public,
    editorUrl: `${base}/edit/${p.id}`,
    publicUrl: `${base}/p/${p.id}`,
  }
}

function stateSummary(s: ProjectState, base: string) {
  return {
    id: s.id,
    name: s.model.name,
    description: s.model.description,
    revision: s.revision,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    components: Object.keys(s.model.components).length,
    connections: Object.keys(s.model.connections).length,
    isPublic: s.isPublic,
    editorUrl: `${base}/edit/${s.id}`,
    publicUrl: `${base}/p/${s.id}`,
  }
}

route('GET', '/api/me', async ({ req, env, base }) => ({
  user: await sessionUser(req, env) ?? null, mcpUrl: `${base}/mcp`,
}))

// The client asks the user to type "delete". Checking the word here too means no stray request can delete an account.
authed('DELETE', '/api/me', async ({ req, url, env, svc, user, base }) => {
  if (req.headers.has('Origin') && req.headers.get('Origin') !== url.origin)
    return Response.json({ error: { code: 'forbidden', message: 'Invalid origin' } }, { status: 403 })
  const { confirm } = await body(req)
  if (typeof confirm !== 'string' || confirm.trim().toLowerCase() !== 'delete') throw new DomainError('invalid', 'Type delete to confirm')
  // Customer.io goes first. If it's unreachable, nothing else has changed and the user can try again.
  await deleteContact(env, user.email).catch(e => {
    console.error('Customer.io contact deletion:', e.message)
    throw new Error("We couldn't reach our email provider, so nothing was deleted. Try again in a minute.")
  })
  // Sign agents out next, so none of them can save a project while the rest is deleted.
  await revokeGrants(env, base, user.id)
  await svc.deleteAccount(user.id)
  return Response.json({ ok: true }, { headers: { 'Set-Cookie': clearSessionCookie(req), 'Cache-Control': 'no-store' } })
})

route('GET', '/api/discover', async ({ env, req, url }) => {
  const user = await sessionUser(req, env)
  const page = await discoverProjects(env.DB, user?.id ?? null, url.searchParams.get('cursor'))
  return Response.json(page, { headers: { 'cache-control': 'private, no-store' } })
})

authed('GET', '/api/projects', async ({ svc, user, base }) => ({
  projects: (await svc.listProjects(user.id)).map(p => ({ ...summary(p, base), ...starState(p) })),
}))

authed('PUT', '/api/projects/:id/star', async ({ req, env, user, params }) => {
  const { starred } = await body(req)
  if (typeof starred !== 'boolean') throw new DomainError('invalid', 'starred must be a boolean')
  return setProjectStar(env.DB, params.id, user.id, starred)
})

authed('GET', '/api/projects/:id/agent', async ({ env, svc, user, params }) => {
  const approved = await env.DB.prepare('SELECT MAX(approved_at) AS at FROM agent_connects WHERE user_id = ? AND project_id = ?').bind(user.id, params.id).first<{ at: number | null }>()
  return { authorizedAt: approved?.at ?? null, agentAt: await svc.agentSeen(params.id, user.id) }
})

authed('POST', '/api/projects', async ({ req, svc, user, base }) => {
  return stateSummary(await svc.createProject(user, { name: (await body(req)).name }), base)
})

authed('POST', '/api/projects/import', async ({ req, svc, user, base }) => {
  const b = await body(req)
  const { doc, issues } = parseDocument(b.document)
  if (!doc) throw new DomainError('invalid', issues.map((i) => i.message).join('\n'), issues)
  return stateSummary(await svc.createProject(user, { document: doc, name: b.name }), base)
})

authed('GET', '/api/projects/:id', async ({ svc, user, params, base }) => {
  // Both halves come from the project's object, so the summary never lags the document.
  const s = await svc.get(params.id, user.id)
  return { project: stateSummary(s, base), document: toDocument(s.model) }
})

authed('DELETE', '/api/projects/:id', async ({ svc, user, params }) => {
  await svc.deleteProject(params.id, user.id)
  return { ok: true }
})

authed('POST', '/api/projects/:id/ops', async ({ req, svc, user, params }) => {
  const b = await body(req)
  return svc.apply(params.id, user.id, b.op, { opId: b.opId, actor: 'editor', expectedRevision: b.expectedRevision })
})

authed('POST', '/api/projects/:id/undo', async ({ req, svc, user, params }) => {
  const b = await body(req)
  return svc.undo(params.id, user.id, { actor: 'editor', expectedSeq: b.expectedSeq, opId: b.opId })
})

authed('GET', '/api/projects/:id/history', async ({ svc, user, params }) => svc.history(params.id, user.id, 100))

authed('PUT', '/api/projects/:id/visibility', async ({ req, svc, user, params }) => {
  const { isPublic } = await body(req)
  if (typeof isPublic !== 'boolean') throw new DomainError('invalid', 'isPublic must be a boolean')
  return { isPublic: await svc.setVisibility(params.id, user.id, isPublic) }
})

authed('PUT', '/api/projects/:id/preview/:revision', async ({ svc, env, user, params, req }) => {
  const project = await svc.get(params.id, user.id)
  if (!project.isPublic || String(project.revision) !== params.revision)
    throw new DomainError('conflict', 'Public project changed')
  const limit = 4 * 1024 * 1024
  const length = Number(req.headers.get('content-length'))
  if (!length || length > limit || req.headers.get('content-type') !== 'image/png')
    throw new DomainError('invalid', 'Invalid preview')
  const bytes = await req.arrayBuffer()
  const header = new DataView(bytes)
  if (bytes.byteLength < 33 || bytes.byteLength > limit || header.getUint32(0) !== 0x89504e47 ||
      header.getUint32(4) !== 0x0d0a1a0a || header.getUint32(12) !== 0x49484452 ||
      header.getUint32(16) !== 1200 || header.getUint32(20) !== 630)
    throw new DomainError('invalid', 'Invalid preview')
  await env.PREVIEWS.put(params.id + '/' + params.revision, bytes)
  return { ok: true }
})

authed('GET', '/api/projects/:id/export', async ({ svc, user, params }) => {
  const s = await svc.get(params.id, user.id)
  const slug = s.model.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'architecture'
  return new Response(JSON.stringify(toDocument(s.model), null, 2), {
    headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${slug}.json"` },
  })
})

authed('GET', '/api/projects/:id/validate', async ({ svc, user, params }) => ({ issues: validateModel((await svc.get(params.id, user.id)).model, { reportLooseEnds: true }) }))

authed('GET', '/api/projects/:id/diagnostics', async ({ svc, user, params, url }) => layoutReport((await svc.get(params.id, user.id)).model, url.searchParams.get('world') || null))

authed('GET', '/api/projects/:id/events', async ({ req, svc, user, params }) => {
  await svc.owned(params.id, user.id)
  return svc.stub(params.id).fetch(new Request('https://do/editor', { signal: req.signal }))
})

route('GET', '/api/public/:id', async ({ req, env, svc, params }) => {
  const user = await sessionUser(req, env)
  return Response.json(await svc.publicProject(params.id, user?.id), { headers: { 'cache-control': 'private, no-store' } })
})

route('GET', '/api/public/:id/events', async ({ req, svc, params }) => svc.publicEvents(params.id, req.signal))

export default {
  async fetch(req, env, ctx): Promise<Response> {
    const url = new URL(req.url)
    const limiter = url.pathname === '/register' ? env.REGISTER_LIMIT
      : isMcp(url.pathname) || url.pathname.startsWith('/api/') ? env.API_LIMIT : undefined
    if (limiter) {
      try {
        const { success } = await limiter.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' })
        if (!success) return Response.json({ error: { code: 'rate_limited', message: 'Too many requests. Try again in a minute.' } },
          { status: 429, headers: { 'Retry-After': '60' } })
      } catch { /* Keep serving requests if the limiter is unavailable. */ }
    }
    const base = env.PUBLIC_URL || url.origin
    const svc = new Service(env)
    try {
      const setupSource = setupSources.get(url.pathname)
      if (setupSource) return agentSetup(base, setupSource)
      if (url.pathname === '/agent-setup.md') return agentSetup(base)
      if (url.pathname.startsWith('/.well-known/') || isMcp(url.pathname) || ['/token', '/register'].includes(url.pathname))
        return await oauthResponse(req, env, ctx, base)
      if (req.method === 'GET' || req.method === 'HEAD') {
        const path = url.pathname
        const project = /^\/p\/([^/]+)$/.exec(path)
        if (['/', '/about', '/discover', '/projects', '/terms', '/privacy'].includes(path) || project) {
          const row = project ? await projectRow(env.DB, project[1]) : undefined
          const head = path === '/projects' ? undefined : pageHead(base, path, row)
          const withAccount = path === '/' || path === '/projects'
          const [asset, account] = await Promise.all([
            env.ASSETS.fetch(new Request(new URL('/', url), { headers: { Accept: 'text/html' } })),
            withAccount ? sessionUser(req, env)
              .then(user => user ? { id: user.id, email: user.email } : null)
              .catch(() => undefined) : undefined,
          ])
          // Start the page's first API request alongside the script bundle instead of after it.
          const preload = project ? (row?.is_public ? apiUrls.publicProject(row.id) : null)
            : path === '/discover' ? apiUrls.discover()
            : path === '/projects' && account ? apiUrls.projects : null
          const page = new Response(asset.body, { status: project && !row?.is_public ? 404 : asset.status, headers: asset.headers })
          page.headers.delete('etag')
          page.headers.set('cache-control', project || withAccount ? 'private, no-store' : 'no-cache')
          let rewriter = new HTMLRewriter()
          if (head) rewriter = rewriter.on('title', { element: el => { el.setInnerContent(head.title) } })
          return rewriter.on('head', { element: el => {
            if (account !== undefined) el.setAttribute('data-account', encodeURIComponent(JSON.stringify(account)))
            if (preload) el.append(`<link rel="preload" as="fetch" href="${preload}" crossorigin="anonymous">`, { html: true })
            if (head) el.append(head.tags, { html: true })
          } }).transform(page)
        }
        const og = /^\/og\/([^/]+)\.png$/.exec(path)
        if (og) {
          const p = await projectRow(env.DB, og[1])
          const image = p?.is_public && await env.PREVIEWS.get(p.id + '/' + p.revision)
          if (image) return new Response(image.body, { headers: { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
          return env.ASSETS.fetch(new Request(new URL('/social.png', url)))
        }
        if (path === '/sitemap.xml') {
          const { results } = await env.DB.prepare('SELECT id, updated_at, is_public FROM projects WHERE is_public = 1 ORDER BY id').all<ProjectRow>()
          return new Response(sitemap(base, results), { headers: { 'content-type': 'application/xml', 'cache-control': 'no-store' } })
        }
        if (path === '/robots.txt') return new Response(['User-agent: *', ...['/', '/about', '/p/', '/og/'].map(p => 'Allow: ' + p),
          ...['/card', '/edit', '/projects', '/api', '/mcp', '/authorize', '/connect', '/login', '/verify', '/reset'].map(p => 'Disallow: ' + p), 'Sitemap: ' + base + '/sitemap.xml'].join('\n'))
      }
      if (url.pathname.startsWith('/api/auth/')) return await authResponse(req, env, base, ctx)
      if (url.pathname.startsWith('/api/agent/')) return await agentConnectResponse(req, env, ctx, base)
      if (url.pathname === '/authorize') {
        return await authorize(req, env, base, await sessionUser(req, env))
      }
      for (const r of routes) {
        if (r.method !== req.method) continue
        const m = r.pattern.exec({ pathname: url.pathname })
        if (!m) continue
        const params = m.pathname.groups as Record<string, string>
        let user: User | undefined
        if (r.auth) {
          user = await sessionUser(req, env)
          if (!user) return Response.json({ error: { code: 'unauthorized', message: 'Sign in first' } }, { status: 401 })
        }
        const out = await r.handler({ req, url, env, svc, base, params, user: user! })
        return out instanceof Response ? out : Response.json(out)
      }
      return Response.json({ error: { code: 'not_found', message: `No route for ${req.method} ${url.pathname}` } }, { status: 404 })
    } catch (e) {
      return errorResponse(e)
    }
  },
} satisfies ExportedHandler<Env>
