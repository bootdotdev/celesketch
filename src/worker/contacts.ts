// Mirrors iCodeThis: identify by email through the celesketch_app Data Pipelines source and stamp
// celesketch_user_created_at, so Boot.dev's own automations (keyed on bd_* attributes) leave these people alone.
// Topic ids are the shared Boot.dev workspace topics; all of them are opt-out, so a new profile must say no explicitly.
const TOPICS = { newContent: 'topic_1', promotions: 'topic_2', reminders: 'topic_3', jobs: 'topic_4' }
const OTHER_PRODUCTS = ['bd_user_created_at', 'icodethis_user_created_at']

interface ContactRow { email: string; created_at: string; updates_opt_in: number | null }

export async function syncContact(env: Env, userId: string) {
  const user = await env.DB.prepare(`SELECT email, created_at, updates_opt_in FROM users
    WHERE id = ? AND email_verified_at IS NOT NULL AND cio_synced_at IS NULL`).bind(userId).first<ContactRow>()
  if (!user) return
  const updates = user.updates_opt_in === 1
  if (!env.CUSTOMERIO_CDP_API_KEY) {
    console.info('Local contact', user.email, updates ? 'updates' : 'no updates')
    return
  }
  const traits: Record<string, unknown> = {
    email: user.email,
    celesketch_user_created_at: Math.floor(Date.parse(user.created_at.replace(' ', 'T') + 'Z') / 1000),
  }
  const off = { [TOPICS.newContent]: false, [TOPICS.promotions]: false, [TOPICS.reminders]: false, [TOPICS.jobs]: false }
  if (await signedUpElsewhere(env, user.email)) {
    // Existing Boot.dev and iCodeThis people keep their preferences there unless they opt in here.
    if (updates) traits.cio_subscription_preferences = { topics: { [TOPICS.newContent]: true } }
  } else if (updates) {
    traits.cio_subscription_preferences = { topics: { ...off, [TOPICS.newContent]: true } }
  } else {
    // Same as Boot.dev's transactional-only profiles: unsubscribed from marketing, every topic off.
    traits.unsubscribed = true
    traits.cio_subscription_preferences = { topics: off }
  }
  const res = await fetch('https://cdp.customer.io/v1/identify', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(env.CUSTOMERIO_CDP_API_KEY + ':'), 'Content-Type': 'application/json', 'X-Strict-Mode': '1' },
    body: JSON.stringify({ type: 'identify', userId: user.email, traits }),
  })
  if (!res.ok) throw new Error('Customer.io identify failed (' + res.status + ')')
  await env.DB.prepare('UPDATE users SET cio_synced_at = CURRENT_TIMESTAMP WHERE id = ?').bind(userId).run()
}

// The verification email creates a bare profile for the address, so existence alone proves nothing.
async function signedUpElsewhere(env: Env, email: string) {
  if (!env.CUSTOMERIO_APP_API_KEY) return false
  const res = await fetch(`https://api.customer.io/v1/customers/${encodeURIComponent(email)}/attributes?id_type=email`, {
    headers: { Authorization: 'Bearer ' + env.CUSTOMERIO_APP_API_KEY },
  })
  if (res.status === 404) return false
  if (!res.ok) throw new Error('Customer.io lookup failed (' + res.status + ')')
  const attributes = (await res.json<{ customer?: { attributes?: Record<string, unknown> } }>()).customer?.attributes ?? {}
  return OTHER_PRODUCTS.some(key => attributes[key] !== undefined && attributes[key] !== '')
}
