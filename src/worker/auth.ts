import { safeNext } from '../shared/auth-next'
import type { User } from '../server/core'
import { digest, hashPassword, matchesPassword, randomToken } from './password'
import { syncContact } from './contacts'
import { claimSend, releaseSend, sendTransactional } from './email'

const SESSION_SECONDS = 30 * 86400
const error = (status: number, message: string) => Response.json({ error: { code: 'auth', message } }, { status })
const ok = () => Response.json({ ok: true })
const normalize = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : ''
function cookie(req: Request, name: string) {
  return req.headers.get('Cookie')?.split(/;\s*/).find(item => item.startsWith(name + '='))?.slice(name.length + 1) ?? ''
}
function setCookie(req: Request, name: string, value: string, age: number) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${new URL(req.url).protocol === 'https:' ? '; Secure' : ''}`
}
export const clearSessionCookie = (req: Request) => setCookie(req, 'cs_session', '', 0)

export async function sessionUser(req: Request, env: Env) {
  const token = cookie(req, 'cs_session')
  if (!/^[0-9a-f]{64}$/.test(token)) return undefined
  return await env.DB.prepare(`SELECT u.id, u.email, u.created_at AS createdAt FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?`).bind(await digest(token), Date.now()).first<User>() ?? undefined
}

async function session(req: Request, env: Env, id: string, passwordHash?: string, redirect?: string) {
  const token = randomToken()
  const result = await env.DB.prepare(`INSERT INTO sessions SELECT ?, id, ? FROM users
    WHERE id = ? AND email_verified_at IS NOT NULL AND (? IS NULL OR password_hash = ?)`)
    .bind(await digest(token), Date.now() + SESSION_SECONDS * 1000, id, passwordHash ?? null, passwordHash ?? null).run()
  if (!result.meta.changes) return error(401, 'Sign in again')
  const headers = new Headers({ 'Set-Cookie': setCookie(req, 'cs_session', token, SESSION_SECONDS), 'Cache-Control': 'no-store' })
  if (redirect) {
    headers.set('Location', redirect)
    headers.append('Set-Cookie', setCookie(req, 'cs_github', '', 0))
    return new Response(null, { status: 303, headers })
  }
  return Response.json({ ok: true }, { headers })
}

export async function linkGithub(db: D1Database, githubId: string, login: string, email: string, updates = false) {
  return db.prepare(`INSERT INTO users(id, email, github_id, github_login, created_at, email_verified_at, updates_opt_in)
    VALUES(?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?)
    ON CONFLICT(github_id) DO UPDATE SET github_login = excluded.github_login
    ON CONFLICT(email) DO UPDATE SET github_id = excluded.github_id, github_login = excluded.github_login,
    email_verified_at = COALESCE(users.email_verified_at, excluded.email_verified_at),
    updates_opt_in = COALESCE(users.updates_opt_in, excluded.updates_opt_in)
    WHERE users.github_id IS NULL RETURNING id`)
    .bind(crypto.randomUUID(), email, githubId, login, updates ? 1 : 0).first<{ id: string }>()
}

function queueContact(env: Env, ctx: ExecutionContext, userId: string) {
  ctx.waitUntil(syncContact(env, userId).catch(err => console.error('Customer.io contact:', err.message)))
}

async function github(req: Request, env: Env, base: string, path: string, ctx: ExecutionContext) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return error(503, 'GitHub sign-in is unavailable')
  const url = new URL(req.url)
  const callback = new URL('/api/auth/github/callback', base).href
  if (path === 'github/start') {
    const state = randomToken()
    const next = safeNext(url.searchParams.get('next'), base)
    const location = new URL('https://github.com/login/oauth/authorize')
    location.search = new URLSearchParams({ state, scope: 'read:user user:email', client_id: env.GITHUB_CLIENT_ID, redirect_uri: callback }).toString()
    const updates = url.searchParams.get('updates') === '1' ? '1' : '0'
    const headers = { 'Set-Cookie': setCookie(req, 'cs_github', [state, encodeURIComponent(next), updates].join(':'), 300), 'Cache-Control': 'no-store' }
    if (req.headers.get('Accept') === 'application/json') return Response.json({ url: location.href }, { headers })
    return new Response(null, { status: 302, headers: { ...headers, Location: location.href } })
  }
  const [state, next, updates] = cookie(req, 'cs_github').split(':')
  const code = url.searchParams.get('code')
  if (!code || !state || state !== url.searchParams.get('state')) return error(400, 'GitHub authentication expired or canceled')
  const exchange = await fetch('https://github.com/login/oauth/access_token', { method: 'POST', headers: { Accept: 'application/json' },
    body: new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, redirect_uri: callback, code }) })
  if (!exchange.ok) return error(502, 'GitHub authentication failed')
  const { access_token } = await exchange.json<{ access_token?: string }>()
  if (!access_token) return error(401, 'GitHub authentication failed')
  const headers = { Authorization: 'Bearer ' + access_token, Accept: 'application/vnd.github+json', 'User-Agent': 'Celesketch' }
  const [profile, emails] = await Promise.all(['user', 'user/emails'].map(path => fetch('https://api.github.com/' + path, { headers })))
  if (!profile.ok || !emails.ok) return error(502, 'GitHub profile unavailable')
  const { id, login } = await profile.json<{ id: number; login: string }>()
  const primary = (await emails.json<{ email: string; primary: boolean; verified: boolean }[]>()).find(e => e.primary && e.verified)
  if (!id || !login || !primary?.email) return error(403, 'Verify your primary email on GitHub')
  const user = await linkGithub(env.DB, String(id), login, normalize(primary.email), updates === '1')
  if (!user) return error(409, 'Email linked to another GitHub account')
  queueContact(env, ctx, user.id)
  return session(req, env, user.id, undefined, safeNext(decodeURIComponent(next || ''), base))
}

export async function limited(req: Request, env: Env, email: string) {
  const now = Date.now()
  const keys = ['ip:' + (req.headers.get('CF-Connecting-IP') || 'local')]
  if (email) keys.push('email:' + email)
  const checks = await Promise.all(keys.map(async key => env.DB.prepare(`INSERT INTO auth_limits VALUES(?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1 RETURNING attempts`).bind(await digest(key), now + 600000)))
  const results = await env.DB.batch<{ attempts: number }>([
    env.DB.prepare('DELETE FROM auth_limits WHERE until <= ?').bind(now),
    ...checks,
    env.DB.prepare('DELETE FROM sessions WHERE expires <= ?').bind(now),
    env.DB.prepare('DELETE FROM auth_links WHERE expires <= ?').bind(now),
    env.DB.prepare('DELETE FROM agent_connects WHERE expires <= ?').bind(now),
  ])
  return checks.some((_, i) => Number(results[i + 1].results[0].attempts) > (i ? 15 : 90))
}

async function sendLink(env: Env, base: string, email: string, purpose: 'verify' | 'reset', next: string) {
  // A new link replaces the last one, so only make one when its email will actually go out.
  // Otherwise anyone could submit the form during the cooldown and silently break the link in the inbox.
  const claim = await claimSend(env, email, purpose)
  if (claim === null) return
  try {
    const token = randomToken()
    const condition = purpose === 'verify' ? 'email_verified_at IS NULL' : 'email_verified_at IS NOT NULL'
    const result = await env.DB.prepare(`INSERT OR REPLACE INTO auth_links(hash, user_id, purpose, expires)
      SELECT ?, id, ?, ? FROM users WHERE email = ? AND ${condition}`)
      .bind(await digest(token), purpose, Date.now() + (purpose === 'verify' ? 86400000 : 3600000), email).run()
    if (!result.meta.changes) return await releaseSend(env, email, purpose, claim)
    const url = new URL('/' + purpose, base)
    url.searchParams.set('next', next)
    url.hash = new URLSearchParams({ token, email }).toString()
    await sendTransactional(env, email, purpose, url.href)
  } catch (err) {
    await releaseSend(env, email, purpose, claim)
    throw err
  }
}

// Both links set the password chosen by whoever opened them. Signup never takes a password:
// one saved before verification could be chosen by someone else signing up with that address.
export async function consumeLink(db: D1Database, action: 'verify' | 'reset', token: string, passwordHash: string) {
  const hash = await digest(token)
  const link = 'SELECT user_id FROM auth_links WHERE hash = ? AND purpose = ? AND expires > ?'
  const args = [hash, action, Date.now()]
  const update = action === 'reset'
    ? db.prepare(`UPDATE users SET password_hash = ? WHERE id IN (${link}) AND email_verified_at IS NOT NULL`).bind(passwordHash, ...args)
    : db.prepare(`UPDATE users SET password_hash = ?, email_verified_at = CURRENT_TIMESTAMP
        WHERE id IN (${link}) AND email_verified_at IS NULL`).bind(passwordHash, ...args)
  const statements = [update]
  if (action === 'reset') statements.push(db.prepare(`DELETE FROM sessions WHERE user_id IN (${link})`).bind(...args))
  statements.push(db.prepare('DELETE FROM auth_links WHERE hash = ? AND purpose = ?').bind(hash, action))
  return (await db.batch(statements))[0].meta.changes > 0
}

export async function authResponse(req: Request, env: Env, base: string, ctx: ExecutionContext) {
  const url = new URL(req.url)
  const action = url.pathname.slice('/api/auth/'.length)
  if (req.method === 'GET' && ['github/start', 'github/callback'].includes(action)) return github(req, env, base, action, ctx)
  if (req.method !== 'POST') return error(405, 'Method unavailable')
  if (req.headers.has('Origin') && req.headers.get('Origin') !== url.origin) return error(403, 'Invalid origin')
  if (action === 'logout') {
    await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await digest(cookie(req, 'cs_session'))).run()
    return Response.json({ ok: true }, { headers: { 'Set-Cookie': clearSessionCookie(req) } })
  }
  if (!req.headers.get('Content-Type')?.startsWith('application/json')) return error(415, 'Expected JSON')
  const body = await req.json<Record<string, unknown>>().catch(() => null)
  if (!body) return error(400, 'Invalid request')
  const email = normalize(body.email)
  const password = typeof body.password === 'string' ? body.password : ''
  const next = safeNext(typeof body.next === 'string' ? body.next : null, base)
  if (await limited(req, env, email)) return action === 'forgot' ? ok() : error(429, 'Too many attempts. Try again later.')
  if (action === 'verify' || action === 'reset') {
    if (password.length < 12 || password.length > 256) return error(400, 'Use 12 to 256 characters for your password')
    if (typeof body.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token)) return error(400, 'Invalid or expired link')
    const link = await env.DB.prepare('SELECT user_id FROM auth_links WHERE hash = ? AND purpose = ?').bind(await digest(body.token), action).first<{ user_id: string }>()
    if (!await consumeLink(env.DB, action, body.token, await hashPassword(password))) return error(400, 'Invalid or expired link')
    if (action === 'reset' || !link) return ok()
    // Opening the link is proof of the inbox: sign in on whatever device opened it.
    queueContact(env, ctx, link.user_id)
    return session(req, env, link.user_id)
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return action === 'forgot' ? ok() : error(400, 'Enter an email address')
  if (action === 'forgot') {
    ctx.waitUntil(sendLink(env, base, email, 'reset', next).catch(err => console.error('Password reset email:', err.message)))
    return ok()
  }
  if (action === 'signup') {
    await env.DB.prepare(`INSERT INTO users(id, email, created_at, updates_opt_in) VALUES(?, ?, CURRENT_TIMESTAMP, ?)
      ON CONFLICT(email) DO UPDATE SET updates_opt_in = excluded.updates_opt_in WHERE users.email_verified_at IS NULL`)
      .bind(crypto.randomUUID(), email, body.updates === true ? 1 : 0).run()
    await sendLink(env, base, email, 'verify', next)
    return ok()
  }
  if (action === 'login') {
    const user = await env.DB.prepare('SELECT id, password_hash FROM users WHERE email = ? AND email_verified_at IS NOT NULL').bind(email).first<{ id: string; password_hash: string | null }>()
    if (!user?.password_hash || password.length > 256 || !await matchesPassword(password, user.password_hash)) return error(401, 'Invalid email or password')
    return session(req, env, user.id, user.password_hash)
  }
  return error(404, 'Unknown action')
}
