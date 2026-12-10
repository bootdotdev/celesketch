export function safeNext(value: string | null, base: string): string {
  try {
    const url = new URL(value || '/projects', base)
    if (url.protocol === new URL(base).protocol && url.origin === new URL(base).origin && !url.pathname.startsWith('//')) {
      return url.pathname + url.search + url.hash
    }
  } catch {}
  return '/projects'
}
