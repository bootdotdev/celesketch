import OAuthProvider, { AuthorizationError, authorizationErrorRedirect, getOAuthApi, type OAuthProviderOptions } from '@cloudflare/workers-oauth-provider'
import { handleMcp } from './mcp'
import { Service } from './service'
import type { User } from '../server/core'

const metadataPath = '/.well-known/oauth-protected-resource'

export const isMcp = (path: string) => path === '/mcp' || path.startsWith('/mcp/')

/** Agent-connect tokens live in a client's config as a static header, so they outlast the default hour. */
const AGENT_CONNECT_TOKEN_SECONDS = 90 * 86400

/** Agent-connect grants use a longer access token lifetime. */
export interface GrantProps { userId: string; agentConnect?: boolean }

export function options(base: string): OAuthProviderOptions<Env> {
  return {
    apiRoute: '/mcp',
    apiHandler: {
      async fetch(req, env, ctx) {
        const props = ctx.props as GrantProps
        const svc = new Service(env)
        const user = await svc.userById(props.userId)
        if (!user) return new Response(null, { status: 401 })
        return handleMcp(svc, req, base, user)
      },
    },
    defaultHandler: { fetch: () => new Response(null, { status: 404 }) },
    authorizeEndpoint: base + '/authorize',
    tokenEndpoint: base + '/token',
    clientRegistrationEndpoint: base + '/register',
    resourceMetadata: { resource: base + '/mcp', authorization_servers: [base] },
    scopesSupported: ['offline_access'],
    tokenExchangeCallback: ({ props }) => (props as GrantProps)?.agentConnect ? { accessTokenTTL: AGENT_CONNECT_TOKEN_SECONDS } : undefined,
  }
}

export async function oauthResponse(req: Request, env: Env, ctx: ExecutionContext, base: string) {
  const path = new URL(req.url).pathname
  // Serve both root and resource-specific discovery URLs for MCP clients.
  if (path === metadataPath) req = new Request(base + metadataPath + '/mcp', req)
  const response = await new OAuthProvider(options(base)).fetch(req, env, ctx)
  if (!isMcp(path) || response.status !== 401) return response
  const result = new Response(response.body, response)
  result.headers.set('WWW-Authenticate', `Bearer resource_metadata="${base}${metadataPath}"`)
  return result
}

/** Revokes every grant the user approved, along with its tokens, so each connected agent loses access at once. */
export async function revokeGrants(env: Env, base: string, userId: string) {
  const oauth = getOAuthApi(options(base), env)
  let cursor: string | undefined
  do {
    const page = await oauth.listUserGrants(userId, { cursor })
    await Promise.all(page.items.map(grant => oauth.revokeGrant(grant.id, userId)))
    cursor = page.cursor
  } while (cursor)
}

export async function authorize(req: Request, env: Env, base: string, user?: User) {
  const oauth = getOAuthApi(options(base), env)
  try {
    if (req.method === 'GET') {
      const request = await oauth.parseAuthRequest(req)
      if (request.codeChallengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(request.codeChallenge ?? '')) {
        return Response.redirect(authorizationErrorRedirect(request, 'invalid_request', 'S256 PKCE is required'), 302)
      }
      if (!user) {
        const login = new URL('/', req.url)
        login.searchParams.set('next', '/authorize' + new URL(req.url).search)
        return Response.redirect(login.href, 302)
      }
      const details = await oauth.describeConsent(request)
      const consent = await oauth.beginConsent(request)
      const asset = await env.ASSETS.fetch(new Request(new URL('/', req.url), { headers: { Accept: 'text/html' } }))
      const page = new Response(asset.body, asset)
      consent.headers.forEach((v, k) => page.headers.set(k, v))
      page.headers.set('Cache-Control', 'no-store')
      // `no-referrer` causes browsers to send `Origin: null` on the POST form submit below, failing the origin check.
      page.headers.set('Referrer-Policy', 'same-origin')
      return new HTMLRewriter().on('head', {
        element(el) {
          el.setAttribute('data-client', encodeURIComponent(details.clientName))
          el.setAttribute('data-callback', details.redirectHost)
          el.setAttribute('data-consent', consent.handle)
        },
      }).transform(page)
    }
    if (req.method !== 'POST') return new Response(null, { status: 405 })
    if (!user) return new Response('Sign in first', { status: 401 })
    if (req.headers.get('Origin') !== new URL(req.url).origin) return new Response(null, { status: 403 })
    const form = await req.formData()
    const handle = String(form.get('handle') ?? '')
    if (form.get('decision') === 'cancel') {
      const denied = await oauth.denyConsent(req, handle)
      return new Response(null, { status: 303, headers: denied.headers })
    }
    if (form.get('decision') !== 'authorize') return new Response(null, { status: 400 })
    const approved = await oauth.approveConsent(req, handle)
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request, scope: approved.request.scope, userId: user.id,
      metadata: {}, props: { userId: user.id },
    })
    approved.headers.set('Location', redirectTo)
    return new Response(null, { status: 303, headers: approved.headers })
  } catch (err) {
    if (!(err instanceof AuthorizationError)) throw err
    return err.redirectTo ? Response.redirect(err.redirectTo, 302) : new Response(err.description, { status: 400 })
  }
}
