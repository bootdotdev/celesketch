import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it, vi } from 'vitest'
import { safeNext } from '../shared/auth-next'
import { authResponse, consumeLink, linkGithub, sessionUser } from './auth'
import { syncContact } from './contacts'
import { digest, hashPassword, matchesPassword } from './password'

const opened: DatabaseSync[] = []
afterEach(() => opened.splice(0).forEach(db => db.close()))

async function database() {
  const sqlite = new DatabaseSync(':memory:')
  opened.push(sqlite)
  function prepare(sql: string, args: (string | number | null)[] = []) {
    return {
      bind: (...values: typeof args) => prepare(sql, values),
      first: () => sqlite.prepare(sql).get(...args) ?? null,
      run: () => /\bRETURNING\b/i.test(sql)
        ? { meta: { changes: 1 }, results: sqlite.prepare(sql).all(...args) }
        : { meta: sqlite.prepare(sql).run(...args) },
    }
  }
  const db = { prepare, batch(statements: ReturnType<typeof prepare>[]) {
    sqlite.exec('BEGIN')
    try {
      const results = statements.map(s => s.run())
      sqlite.exec('COMMIT')
      return results
    } catch (e) {
      sqlite.exec('ROLLBACK')
      throw e
    }
  } } as unknown as D1Database
  const dir = new URL('../../migrations/', import.meta.url)
  for (const file of readdirSync(dir).sort()) sqlite.exec(readFileSync(new URL(file, dir), 'utf8'))
  return { db, sqlite }
}

const post = (env: Env, action: string, body: Record<string, unknown>) => authResponse(new Request('https://app.test/api/auth/' + action, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}), env, 'https://app.test', { waitUntil: () => {} } as unknown as ExecutionContext)

it('preserves the consent query and rejects redirects that resolve outside the app', () => {
  const base = 'https://example.org'
  const path = '/authorize?redirect_uri=https%3A%2F%2Fclient.test'
  expect(safeNext(path, base)).toBe(path)
  for (const url of ['//outside.test', '/\\outside.test', '/x/..//outside.test', 'javascript:alert(1)', 'blob:https://example.org/id']) {
    expect(safeNext(url, base)).toBe('/projects')
  }
})

it('uses independent salts and verifies the password exactly', async () => {
  const first = await hashPassword('my password')
  expect(await hashPassword('my password')).not.toBe(first)
  expect(await matchesPassword('my password', first)).toBe(true)
  expect(await matchesPassword('My password', first)).toBe(false)
})

it('links by verified email once and follows GitHub ID after an email change', async () => {
  const { db, sqlite } = await database()
  sqlite.exec("INSERT INTO users(id,email,created_at,email_verified_at,password_hash) VALUES('one','one@example.org','now','now','existing')")
  expect(await linkGithub(db, '11', 'first', 'one@example.org')).toEqual({ id: 'one' })
  expect(await linkGithub(db, '12', 'second', 'one@example.org')).toBeNull()
  const two = await linkGithub(db, '22', 'another', 'two@example.org')
  expect(two?.id).toBeTruthy()
  expect(await linkGithub(db, '11', 'renamed', 'two@example.org')).toEqual({ id: 'one' })
  expect(sqlite.prepare("SELECT password_hash, github_login FROM users WHERE id='one'").get()).toEqual({ password_hash: 'existing', github_login: 'renamed' })
})

it('rejects expired and wrong-purpose links and consumes a valid link once', async () => {
  const { db, sqlite } = await database()
  sqlite.exec("INSERT INTO users(id,email,created_at) VALUES('one','one@example.org','now')")
  const add = sqlite.prepare("INSERT INTO auth_links(hash, user_id, purpose, expires) VALUES(?, 'one', 'verify', ?)")
  add.run(await digest('expired'), Date.now() - 1)
  expect(await consumeLink(db, 'verify', 'expired', 'chosen')).toBe(false)
  add.run(await digest('valid'), Date.now() + 60000)
  expect(await consumeLink(db, 'reset', 'valid', 'other')).toBe(false)
  expect(await consumeLink(db, 'verify', 'valid', 'chosen')).toBe(true)
  expect(await consumeLink(db, 'verify', 'valid', 'again')).toBe(false)
  expect(sqlite.prepare("SELECT password_hash FROM users WHERE id='one'").get()?.password_hash).toBe('chosen')
})

it('binds GitHub callbacks to the browser and uses only the verified primary address', async () => {
  const { db } = await database()
  const env = { DB: db, GITHUB_CLIENT_ID: 'local-test', GITHUB_CLIENT_SECRET: 'mock' } as Env
  const base = 'https://app.test'
  const ctx = { waitUntil: () => {} } as unknown as ExecutionContext
  const start = await authResponse(new Request(base + '/api/auth/github/start?next=/authorize'), env, base, ctx)
  const stateCookie = start.headers.get('set-cookie')!.split(';')[0]
  const state = new URL(start.headers.get('location')!).searchParams.get('state')
  const callback = base + '/api/auth/github/callback?code=mock&state=' + state
  const call = (cookie: string) => authResponse(new Request(callback, { headers: { cookie } }), env, base, ctx)
  const provider = vi.fn()
  vi.stubGlobal('fetch', provider)
  try {
    expect((await call('')).status).toBe(400)
    expect(provider).not.toHaveBeenCalled()
    for (const verified of [false, true]) {
      provider.mockResolvedValueOnce(Response.json({ access_token: 'mock' }))
        .mockResolvedValueOnce(Response.json({ id: 123, login: 'demo' }))
        .mockResolvedValueOnce(Response.json([
          { email: 'other@example.org', primary: false, verified: true },
          { email: 'MAIN@example.org', primary: true, verified },
        ]))
      const response = await call(stateCookie)
      if (!verified) {
        expect(response.status).toBe(403)
        continue
      }
      expect(response.headers.get('location')).toBe('/authorize')
      const sessionCookie = response.headers.getSetCookie().find(c => c.startsWith('cs_session='))!.split(';')[0]
      expect((await sessionUser(new Request(base, { headers: { cookie: sessionCookie } }), env))?.email).toBe('main@example.org')
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('unsubscribes opted-out newcomers once without overriding an existing Boot.dev profile', async () => {
  const { db, sqlite } = await database()
  const env = { DB: db, CUSTOMERIO_CDP_API_KEY: 'cdp', CUSTOMERIO_APP_API_KEY: 'app' } as Env
  sqlite.exec(`INSERT INTO users(id, email, created_at, email_verified_at, updates_opt_in) VALUES
    ('member', 'member@example.org', '2026-11-30 17:00:00', CURRENT_TIMESTAMP, 0),
    ('fresh', 'fresh@example.org', '2026-11-30 17:00:00', CURRENT_TIMESTAMP, 0),
    ('pending', 'pending@example.org', '2026-11-30 17:00:00', NULL, 1)`)
  const provider = vi.fn()
  vi.stubGlobal('fetch', provider)
  const identified = () => JSON.parse(provider.mock.calls.at(-1)![1].body).traits
  try {
    provider.mockResolvedValueOnce(Response.json({ customer: { attributes: { bd_user_created_at: '1700000000' } } })).mockResolvedValueOnce(new Response('{}'))
    await syncContact(env, 'member')
    expect(identified()).toEqual({ email: 'member@example.org', celesketch_user_created_at: 1796058000 })

    // A bare profile left by the verification email is not another product's signup.
    provider.mockResolvedValueOnce(Response.json({ customer: { attributes: { email: 'fresh@example.org' } } })).mockResolvedValueOnce(new Response('{}'))
    await syncContact(env, 'fresh')
    expect(identified()).toMatchObject({ unsubscribed: true, cio_subscription_preferences: { topics: { topic_1: false, topic_2: false, topic_3: false, topic_4: false } } })

    provider.mockClear()
    await syncContact(env, 'member')
    await syncContact(env, 'pending')
    expect(provider).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('lets only the person who opens the verification link choose the password', async () => {
  const { db, sqlite } = await database()
  const env = { DB: db, CUSTOMERIO_APP_API_KEY: 'app' } as Env
  const email = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'))
  vi.stubGlobal('fetch', email)
  const token = () => new URLSearchParams(new URL(JSON.parse(String(email.mock.calls.at(-1)![1].body)).message_data.verifyLink).hash.slice(1)).get('token')!
  try {
    expect((await post(env, 'signup', { email: 'victim@example.org', password: 'attacker password' })).status).toBe(200)
    expect(sqlite.prepare("SELECT password_hash FROM users WHERE email='victim@example.org'").get()).toEqual({ password_hash: null })
    const sent = token()

    await post(env, 'signup', { email: 'victim@example.org' })
    expect(email).toHaveBeenCalledOnce()

    expect((await post(env, 'verify', { token: sent })).status).toBe(400)
    expect((await post(env, 'verify', { token: sent, password: 'my own password' })).status).toBe(200)
    expect((await post(env, 'login', { email: 'victim@example.org', password: 'attacker password' })).status).toBe(401)
    expect((await post(env, 'login', { email: 'victim@example.org', password: 'my own password' })).status).toBe(200)
  } finally {
    vi.unstubAllGlobals()
  }
})
