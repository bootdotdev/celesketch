const hex = (bytes: Uint8Array) => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
export const randomToken = (size = 32) => hex(crypto.getRandomValues(new Uint8Array(size)))
export const digest = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))

// workerd caps WebCrypto PBKDF2 at 100,000 iterations per derivation.
async function derive(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256)
  return hex(new Uint8Array(bits))
}

export async function hashPassword(password: string) {
  const salt = randomToken(16)
  return ['pbkdf2-sha256', '100000', salt, await derive(password, salt)].join('$')
}

export async function matchesPassword(password: string, encoded: string) {
  const [algorithm, rounds, salt, expected] = encoded.split('$')
  if (algorithm !== 'pbkdf2-sha256' || rounds !== '100000' || expected?.length !== 64) return false
  const actual = await derive(password, salt)
  let difference = 0
  for (let i = 0; i < actual.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i)
  return difference === 0
}
