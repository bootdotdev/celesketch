const templates = {
  verify: { trigger: 'celesketch_email_verification_link', key: 'verifyLink', cooldownMs: 2 * 60_000 },
  reset: { trigger: 'celesketch_password_reset_link', key: 'resetLink', cooldownMs: 2 * 60_000 },
} as const

export type EmailCategory = keyof typeof templates

/** One statement, so two concurrent requests can't both pass the cooldown. */
export async function claimSend(env: Env, to: string, category: EmailCategory) {
  const now = Date.now()
  if (!env.CUSTOMERIO_APP_API_KEY) return now
  const claimed = await env.DB.prepare(`INSERT INTO sent_emails(to_email, category, sent_at) VALUES(?, ?, ?)
    ON CONFLICT(to_email, category) DO UPDATE SET sent_at = excluded.sent_at WHERE sent_emails.sent_at <= ?`)
    .bind(to, category, now, now - templates[category].cooldownMs).run()
  return claimed.meta.changes ? now : null
}

export async function releaseSend(env: Env, to: string, category: EmailCategory, claim: number) {
  if (!env.CUSTOMERIO_APP_API_KEY) return
  await env.DB.prepare('DELETE FROM sent_emails WHERE to_email = ? AND category = ? AND sent_at = ?').bind(to, category, claim).run()
}

/** Call only with a claim from claimSend. */
export async function sendTransactional(env: Env, to: string, category: EmailCategory, link: string) {
  const template = templates[category]
  if (!env.CUSTOMERIO_APP_API_KEY) {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(link).hostname)) throw new Error('Email delivery unavailable')
    console.info('Local email', to, category, link)
    return
  }
  const res = await fetch('https://api.customer.io/v1/send/email', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.CUSTOMERIO_APP_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, identifiers: { email: to }, transactional_message_id: template.trigger, message_data: { [template.key]: link } }),
  })
  if (res.status === 403 && (await res.text()).includes('Do Not Send')) {
    console.info('Customer.io suppressed email', category)
    return
  }
  if (!res.ok) throw new Error('Email delivery failed (' + res.status + ')')
}
