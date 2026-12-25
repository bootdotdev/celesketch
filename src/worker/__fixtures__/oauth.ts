import { authorize, oauthResponse } from '../oauth'

const user = { id: 'user-1', email: 'alice@example.org', createdAt: '2026-01-01T00:00:00Z' }
const assets = {
  fetch: () => Promise.resolve(new Response('<!doctype html><html><head></head><body></body></html>', {
    headers: { 'Content-Type': 'text/html' },
  })),
} as unknown as Fetcher

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(req.url)
    if (url.pathname === '/authorize') return authorize(req, { ...env, ASSETS: assets }, url.origin, user)
    return oauthResponse(req, env, ctx, url.origin)
  },
} satisfies ExportedHandler<Env>
