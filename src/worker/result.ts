// Durable Object RPC loses custom error classes, so domain failures cross the
// boundary as plain values and are rethrown as DomainError on the Worker side.

import { DomainError, type Issue } from '../shared/validate'

export type Result<T> = { ok: true; value: T } | { ok: false; error: { code: string; message: string; issues: Issue[] } }

export const ok = <T>(value: T): Result<T> => ({ ok: true, value })

export function fail(e: unknown): { ok: false; error: { code: string; message: string; issues: Issue[] } } {
  if (e instanceof DomainError) return { ok: false, error: { code: e.code, message: e.message, issues: e.issues } }
  throw e
}

export async function unwrap<T>(p: Promise<Result<T>> | Result<T>): Promise<T> {
  const r = await p
  if (r.ok) return r.value
  throw new DomainError(r.error.code, r.error.message, r.error.issues)
}
