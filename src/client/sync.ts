import type { Model } from '../shared/model'
import { applyChanges, applyOperation, type ApplyResult, type ChangeSet, type Operation } from '../shared/ops'

interface Pending {
  opId: string
  op: Operation
  temporary: string[]
  committedAt?: number
}

const prefix = Math.random().toString(36).slice(2, 8)
let counter = 0
export const newOpId = () => `web_${prefix}_${++counter}_${Date.now().toString(36)}`

function temporaryIds(opId: string) {
  let index = 0
  let group = 0
  return (kind: 'g' | 'c' | 'p') => kind === 'g' ? `tmp_group_${opId}_${group++}` : `tmp_${opId}_${index++}`
}

/** Only rewrite entity references. User text and import-local keys may contain any string. */
export function remapReferences<T>(value: T, ids: ReadonlyMap<string, string>): T {
  const keys = new Set(['id', 'ids', 'components', 'connections', 'changeTypeIds', 'componentId', 'from', 'to', 'parent', 'world', 'connId', 'strandId', 'anchorId'])
  function walk(v: unknown, key: string): unknown {
    if (typeof v === 'string') return keys.has(key) ? ids.get(v) ?? v : v
    if (Array.isArray(v)) return v.map(item => walk(item, key))
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, k === 'document' ? item : walk(item, k)]))
    return v
  }
  return walk(value, '') as T
}

export class ProjectSync {
  confirmed: Model
  revision: number
  readonly ids = new Map<string, string>()
  private pending: Pending[] = []

  constructor(model: Model, revision: number) {
    this.confirmed = model
    this.revision = revision
  }

  get hasPending() {
    return this.pending.length > 0
  }

  view(): Model {
    let m = this.confirmed
    for (const p of this.pending) {
      try {
        m = applyOperation(m, this.outgoing(p.op), { newId: this.replayIds(p.opId) }).model
      } catch {
        // stale against newer confirmed state; leave it to the server's verdict
      }
    }
    return m
  }

  submit(op: Operation): { opId: string; result: ApplyResult } {
    const opId = newOpId()
    const result = applyOperation(this.view(), this.outgoing(op), { newId: temporaryIds(opId) })
    this.pending.push({ opId, op, temporary: result.createdIds })
    return { opId, result }
  }

  outgoing(op: Operation): Operation {
    return remapReferences(op, this.ids)
  }

  private replayIds(opId: string) {
    const generate = temporaryIds(opId)
    return (kind: 'g' | 'c' | 'p') => {
      const id = generate(kind)
      return this.ids.get(id) ?? id
    }
  }

  private reconcile(opId: string, created: string[]) {
    this.pending.find(p => p.opId === opId)?.temporary.forEach((id, i) => {
      if (created[i]) this.ids.set(id, created[i])
    })
  }

  committed(opId: string, revision: number, created: string[] = []): boolean {
    this.reconcile(opId, created)
    const p = this.pending.find((x) => x.opId === opId)
    if (!p) return false
    // The change event for it may already have been applied (it usually arrives first).
    if (revision <= this.revision) {
      this.drop(opId)
      return true
    }
    p.committedAt = revision
    return created.length > 0
  }

  drop(opId: string) {
    this.pending = this.pending.filter((p) => p.opId !== opId)
  }

  /**
   * `recentOps` lists the op ids the snapshot already contains, so in-flight edits that landed
   * aren't replayed twice even when their HTTP acknowledgement hasn't arrived yet.
   */
  snapshot(model: Model, revision: number, recentOps: {opId: string; createdIds?: string[]}[] = []) {
    for (const op of recentOps) this.reconcile(op.opId, op.createdIds ?? [])
    const landed = new Set(recentOps.map(op => op.opId))
    this.confirmed = model
    this.revision = revision
    this.pending = this.pending.filter((p) => !landed.has(p.opId) && (p.committedAt === undefined || p.committedAt > revision))
  }

  /** `change` still applies the whole thing (which overwrites the same entities) and bumps the revision. */
  preview(changes: ChangeSet) {
    this.confirmed = applyChanges(this.confirmed, changes)
  }

  change(revision: number, opId: string, changes: ChangeSet, created: string[] = []): boolean {
    if (revision !== this.revision + 1) return false
    this.reconcile(opId, created)
    this.confirmed = applyChanges(this.confirmed, changes)
    this.revision = revision
    this.drop(opId)
    return true
  }
}
