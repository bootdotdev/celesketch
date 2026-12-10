// Clients like Claude Code only start MCP OAuth from their own UI, so the agent drives this device-style
// sign-in itself. Approval mints an ordinary provider grant and access token (long-lived, since the agent
// stores it as a static header), so /mcp needs no second auth path.
// Only the requested project's owner can approve account-wide access.
import OAuthProvider, { getOAuthApi } from '@cloudflare/workers-oauth-provider'
import { limited, sessionUser } from './auth'
import { options, type GrantProps } from './oauth'
import { digest, randomToken } from './password'
import { DomainError } from '../shared/validate'
import { Service } from './service'

const REQUEST_MS = 10 * 60_000
const CLIENT_KEY = 'celesketch:agent-connect-client'
const error = (status: number, message: string) => Response.json({ error: { code: 'agent_connect', message } }, { status })

interface ConnectRow { id: string; project_id: string | null; client: string | null; user_id: string | null; status: string; token: string | null; expires: number }

export async function agentConnectResponse(req: Request, env: Env, ctx: ExecutionContext, base: string) {
  const url = new URL(req.url)
  const path = url.pathname.slice('/api/agent/'.length)
  if (req.method === 'POST' && path === 'connect') return start(req, env, base)
  if (req.method === 'POST' && path === 'token') return poll(req, env, base)
  const id = /^connect\/([a-f0-9]{24})(\/approve|\/deny)?$/.exec(path)
  if (!id) return error(404, 'Unknown agent route')
  const user = await sessionUser(req, env)
  if (!user) return error(401, 'Sign in first')
  const row = await env.DB.prepare('SELECT * FROM agent_connects WHERE id = ? AND expires > ?').bind(id[1], Date.now()).first<ConnectRow>()
  if (!row || (row.user_id && row.user_id !== user.id)) return error(404, 'This request expired. Ask your agent to start again.')
  let saved
  try {
    if (!row.project_id) throw new DomainError('not_found', 'No project')
    saved = await new Service(env).owned(row.project_id, user.id)
  } catch (e) {
    if (!(e instanceof DomainError && e.code === 'not_found')) throw e
    return error(404, "This request is for a project that isn't in your account. Ask your agent to start again with the prompt from your project.")
  }
  if (req.method === 'GET' && !id[2]) {
    const project = { id: row.project_id, name: saved?.name ?? '' }
    return Response.json({ client: row.client, project, status: row.status })
  }
  if (req.method !== 'POST') return error(405, 'Method unavailable')
  if (req.headers.get('Origin') !== url.origin) return error(403, 'Invalid origin')
  if (row.status !== 'pending') return Response.json({ status: row.status })
  if (id[2] === '/deny') {
    await env.DB.prepare("UPDATE agent_connects SET status = 'denied', user_id = ? WHERE id = ?").bind(user.id, row.id).run()
    return Response.json({ status: 'denied' })
  }
  const token = await mint(env, ctx, base, user.id, row.client)
  await env.DB.prepare("UPDATE agent_connects SET status = 'approved', user_id = ?, token = ?, approved_at = ? WHERE id = ? AND status = 'pending'")
    .bind(user.id, token, Date.now(), row.id).run()
  return Response.json({ status: 'approved' })
}

async function start(req: Request, env: Env, base: string) {
  if (await limited(req, env, '')) return error(429, 'Too many attempts. Try again later.')
  const body = await req.json<{ projectId?: unknown; client?: unknown }>().catch(() => ({} as { projectId?: unknown; client?: unknown }))
  const id = randomToken(12)
  const code = randomToken(32)
  const projectId = typeof body.projectId === 'string' && /^[a-z0-9]{1,32}$/.test(body.projectId) ? body.projectId : null
  if (!projectId) return error(400, "projectId is required. Use the project ID from the prompt in the project's Connect agent menu.")
  const client = typeof body.client === 'string' ? body.client.trim().slice(0, 60) || null : null
  await env.DB.prepare('INSERT INTO agent_connects(id, secret_hash, project_id, client, created_at, expires) VALUES(?, ?, ?, ?, ?, ?)')
    .bind(id, await digest(code), projectId, client, Date.now(), Date.now() + REQUEST_MS).run()
  return Response.json({ code, url: `${base}/connect/${id}`, interval: 2, expiresIn: REQUEST_MS / 1000 })
}

async function poll(req: Request, env: Env, base: string) {
  const body = await req.json<{ code?: unknown }>().catch(() => ({} as { code?: unknown }))
  if (typeof body.code !== 'string' || !/^[a-f0-9]{64}$/.test(body.code)) return error(400, 'Invalid code')
  const row = await env.DB.prepare('SELECT * FROM agent_connects WHERE secret_hash = ?').bind(await digest(body.code)).first<ConnectRow>()
  if (!row || row.expires <= Date.now()) return error(410, 'This request expired. Start again.')
  if (row.status === 'pending') return Response.json({ status: 'pending' }, { status: 202 })
  if (row.status === 'denied') return error(403, 'The user denied this request.')
  if (row.status !== 'approved' || !row.token) return error(410, 'This request was already used. Start again.')
  const claimed = await env.DB.prepare("UPDATE agent_connects SET status = 'claimed', token = NULL WHERE id = ? AND status = 'approved'").bind(row.id).run()
  if (!claimed.meta.changes) return error(410, 'This request was already used. Start again.')
  return Response.json({ status: 'approved', accessToken: row.token, mcpUrl: `${base}/mcp`, projectId: row.project_id })
}

async function deviceClient(env: Env, base: string) {
  const oauth = getOAuthApi(options(base), env)
  const known = await env.OAUTH_KV.get(CLIENT_KEY)
  if (known && await oauth.lookupClient(known)) return known
  const client = await oauth.createClient({
    clientName: 'Celesketch agent', redirectUris: [base + '/api/agent/callback'],
    tokenEndpointAuthMethod: 'none', grantTypes: ['authorization_code', 'refresh_token'], responseTypes: ['code'],
  })
  await env.OAUTH_KV.put(CLIENT_KEY, client.clientId)
  return client.clientId
}

async function mint(env: Env, ctx: ExecutionContext, base: string, userId: string, client: string | null) {
  const oauth = getOAuthApi(options(base), env)
  const clientId = await deviceClient(env, base)
  const redirectUri = base + '/api/agent/callback'
  const verifier = randomToken(32)
  const challenge = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const { redirectTo } = await oauth.completeAuthorization({
    request: { responseType: 'code', clientId, redirectUri, scope: [], state: 'agent', codeChallenge: challenge, codeChallengeMethod: 'S256', resource: base + '/mcp' },
    userId, metadata: { agentConnect: true, client }, scope: [], props: { userId, agentConnect: true } satisfies GrantProps,
    // Every agent sign-in shares one client, so the default would sign the user's other agents out.
    revokeExistingGrants: false,
  })
  const code = new URL(redirectTo).searchParams.get('code') ?? ''
  const res = await new OAuthProvider(options(base)).fetch(new Request(base + '/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier, resource: base + '/mcp' }),
  }), env, ctx)
  const token = (await res.json<{ access_token?: string }>()).access_token
  if (!res.ok || !token) throw new Error('Agent token exchange failed (' + res.status + ')')
  return token
}
