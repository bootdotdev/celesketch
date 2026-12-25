import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestHarness } from 'wrangler'

const config = {
  name: 'oauth-test',
  main: 'src/worker/__fixtures__/oauth.ts',
  compatibility_date: '2026-11-01',
  kv_namespaces: [{ binding: 'OAUTH_KV', id: 'test' }],
  rules: [{ type: 'Text' as const, globs: ['**/*.md?raw'], fallthrough: true }],
}
const server = createTestHarness({ workers: [{ config }] })
const worker = server.getWorker<Env>()

beforeAll(() => server.listen())
afterAll(() => server.close())

const base = 'https://app.test'
const redirectUri = 'https://client.test/callback'
const challenge = 'a'.repeat(43)

it('serves the consent page with same-origin referrer policy and completes approve and cancel POSTs', async () => {
  const reg = await worker.fetch(`${base}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Test MCP', redirect_uris: [redirectUri], grant_types: ['authorization_code'], response_types: ['code'], token_endpoint_auth_method: 'none',
    }),
  })
  expect(reg.status).toBe(201)
  const { client_id: clientId } = await reg.json() as { client_id: string }

  async function openConsent() {
    const url = new URL('/authorize', base)
    url.search = new URLSearchParams({
      response_type: 'code', client_id: clientId, redirect_uri: redirectUri,
      code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz',
    }).toString()
    const res = await worker.fetch(url)
    const html = await res.text()
    return {
      res,
      handle: /<head\b[^>]*\bdata-consent="([^"]+)"/.exec(html)?.[1] ?? '',
      cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '',
    }
  }

  const submit = (cookie: string, handle: string, decision: string, origin?: string) => worker.fetch(`${base}/authorize`, {
    method: 'POST',
    headers: origin === undefined ? { Cookie: cookie } : { Origin: origin, Cookie: cookie },
    body: new URLSearchParams({ handle, decision }),
    redirect: 'manual',
  })

  const first = await openConsent()
  expect(first.res.status).toBe(200)
  expect(first.res.headers.get('referrer-policy')).toBe('same-origin')
  expect(first.res.headers.get('cache-control')).toBe('no-store')
  expect(first.res.headers.get('x-frame-options')).toBe('DENY')
  expect(first.handle).toBeTruthy()
  expect(first.cookie).toBeTruthy()

  // Rejects missing, null (what `no-referrer` causes), and cross-origin form submissions.
  for (const origin of [undefined, 'null', 'https://evil.test']) {
    expect((await submit(first.cookie, first.handle, 'authorize', origin)).status).toBe(403)
  }

  const approved = await submit(first.cookie, first.handle, 'authorize', base)
  expect(approved.status).toBe(303)
  const approvedUrl = new URL(approved.headers.get('location')!)
  expect(approvedUrl.origin + approvedUrl.pathname).toBe(redirectUri)
  expect(approvedUrl.searchParams.get('code')).toBeTruthy()
  expect(approvedUrl.searchParams.get('state')).toBe('xyz')

  const second = await openConsent()
  const denied = await submit(second.cookie, second.handle, 'cancel', base)
  expect(denied.status).toBe(303)
  const deniedUrl = new URL(denied.headers.get('location')!)
  expect(deniedUrl.origin + deniedUrl.pathname).toBe(redirectUri)
  expect(deniedUrl.searchParams.get('error')).toBe('access_denied')
  expect(deniedUrl.searchParams.get('state')).toBe('xyz')
})
