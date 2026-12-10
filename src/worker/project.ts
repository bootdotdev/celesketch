// The Durable Object is single-threaded, so operations on a project are totally ordered,
// and every mutation commits to its SQLite storage synchronously before anything awaits.

import { DurableObject } from 'cloudflare:workers'
import { emptyModel, toDocument, type Model } from '../shared/model'
import { changeCount, type Operation } from '../shared/ops'
import { DomainError } from '../shared/validate'
import {
  applyToState,
  changeEvent,
  HISTORY_LIMIT,
  outcomeFromHistory,
  RECEIPT_LIMIT,
  token,
  undoOnState,
  type Actor,
  type ApplyOutcome,
  type HistoryEntry,
  type ProjectEvent,
  type ProjectState,
} from '../server/core'
import { fail, ok, type Result } from './result'
import { syncIndex } from './db'

export interface HistoryItem extends Omit<HistoryEntry, 'changes'> {
  changed: number
}

const STREAM_IDLE_MS = 30 * 60_000

interface Listener {
  connectedAt: number
  scope: 'editor' | 'public'
  send: (event: string, data: unknown) => void
  close: () => void
}

const enc = new TextEncoder()
const receiptKey = (opId: string, kind: 'op' | 'undo') => (kind === 'undo' ? `undo:${opId}` : opId)

/** Every public revision leaves a share card at "<project id>/<revision>". */
async function deletePreviews(bucket: R2Bucket, projectId: string) {
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix: projectId + '/', cursor })
    if (page.objects.length) await bucket.delete(page.objects.map(o => o.key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
}

export class ProjectDO extends DurableObject<Env> {
  private sql: SqlStorage
  private state: ProjectState | undefined
  private unsaved = false
  private listeners = new Set<Listener>()
  private ping: ReturnType<typeof setInterval> | undefined
  private lastEmit = 0
  private agentAt = 0
  private agentDone = false

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    // Only read here: an object that was never initialized (a probe for a made-up id) writes nothing.
    this.state = this.hasSchema() ? this.load() : undefined
    if (this.state) {
      this.agentAt = this.kv<number>('agentAt') ?? 0
      this.agentDone = this.kv<boolean>('agentDone') ?? false
      const pending = this.kv<boolean>('pendingVisibility')
      if (pending !== undefined) ctx.blockConcurrencyWhile(() => this.finishVisibility(pending))
    }
  }

  private hasSchema(): boolean {
    return this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'kv'").toArray().length > 0
  }

  /** Also runs after destroy() wiped the tables on a still-live instance. */
  private ensureSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS history (seq INTEGER PRIMARY KEY, op_id TEXT NOT NULL, kind TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0, entry TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS history_op ON history(op_id);
      CREATE TABLE IF NOT EXISTS receipts (op_id TEXT PRIMARY KEY, n INTEGER NOT NULL, outcome TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS receipts_n ON receipts(n);
    `)
  }

  private kv<T>(key: string): T | undefined {
    const row = this.sql.exec<{ value: string }>('SELECT value FROM kv WHERE key = ?', key).toArray()[0]
    return row ? (JSON.parse(row.value) as T) : undefined
  }

  private setKv(key: string, value: unknown) {
    if (value === undefined) this.sql.exec('DELETE FROM kv WHERE key = ?', key)
    else this.sql.exec('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, JSON.stringify(value))
  }

  private load(): ProjectState | undefined {
    const meta = this.kv<Omit<ProjectState, 'model'>>('meta')
    const model = this.kv<Model>('model')
    if (!meta || !model) return undefined
    return { ...meta, model }
  }

  private saveAll(s: ProjectState) {
    const { model, ...meta } = s
    this.setKv('meta', meta)
    this.setKv('model', model)
  }

  private require(): ProjectState {
    if (!this.state) throw new DomainError('not_found', 'Project not found')
    return this.state
  }

  private latestUndoable(): HistoryEntry | undefined {
    if (this.unsaved) return undefined
    const row = this.sql.exec<{ entry: string }>("SELECT entry FROM history WHERE kind = 'op' AND undone = 0 ORDER BY seq DESC LIMIT 1").toArray()[0]
    if (!row) return undefined
    const entry = JSON.parse(row.entry) as HistoryEntry
    return entry
  }

  /** Undo receipts live under "undo:<opId>", so an op and an undo never answer for each other. */
  private priorOp(opId: string, kind: 'op' | 'undo'): ApplyOutcome | undefined {
    if (this.unsaved) return undefined
    const r = this.sql.exec<{ outcome: string }>('SELECT outcome FROM receipts WHERE op_id = ?', receiptKey(opId, kind)).toArray()[0]
    if (r) return { ...(JSON.parse(r.outcome) as ApplyOutcome), duplicate: true }
    const h = this.sql.exec<{ entry: string; kind: string }>('SELECT entry, kind FROM history WHERE op_id = ? LIMIT 1', opId).toArray()[0]
    if (!h) return undefined
    if (h.kind !== kind) throw new DomainError('conflict', `opId "${opId}" was already used for ${h.kind === 'op' ? 'an edit' : 'an undo'}; use a fresh opId`)
    return outcomeFromHistory(JSON.parse(h.entry))
  }

  /** Memory only changes once the transaction has committed. */
  private commit(s: ProjectState, model: Model, entry: HistoryEntry, outcome: ApplyOutcome, also?: () => void) {
    const next: ProjectState = { ...s, model, revision: entry.seq, updatedAt: entry.at }
    const firstSave = this.unsaved
    this.ctx.storage.transactionSync(() => {
      if (firstSave) {
        this.ensureSchema()
        this.setKv('needsIndexInsert', true)
        if (this.agentAt) {
          this.setKv('agentAt', this.agentAt)
          this.setKv('agentDone', this.agentDone)
        }
      }
      also?.()
      this.saveAll(next)
      this.sql.exec('INSERT INTO history (seq, op_id, kind, entry) VALUES (?, ?, ?, ?)', entry.seq, entry.opId, entry.kind, JSON.stringify(entry))
      this.sql.exec('DELETE FROM history WHERE seq <= ?', entry.seq - HISTORY_LIMIT)
      this.sql.exec('INSERT OR REPLACE INTO receipts (op_id, n, outcome) VALUES (?, ?, ?)', receiptKey(entry.opId, entry.kind), entry.seq, JSON.stringify(outcome))
      // Retries arrive within seconds or minutes; 5000 receipts is a generous window.
      this.sql.exec('DELETE FROM receipts WHERE n <= ?', entry.seq - RECEIPT_LIMIT)
    })
    this.state = next
    this.unsaved = false
    this.emit(changeEvent(entry))
    if (firstSave) return this.index()
    this.ctx.waitUntil(this.index())
  }

  /**
   * The row is created with the project and only updated after that, so a late write can never
   * resurrect a deleted project. A failed write is retried from an alarm; the index is a summary,
   * never the source of truth.
   */
  private async index() {
    const s = this.state
    if (!s) return
    if (this.kv('needsIndexInsert')) {
      // Serialize the initial insert with later edits and deletion. If D1 is
      // unavailable, the committed model and its alarm survive an object restart.
      return this.ctx.blockConcurrencyWhile(async () => {
        await this.ctx.storage.setAlarm(Date.now() + 5000)
        try {
          await syncIndex(this.env, s, true)
          this.setKv('needsIndexInsert', undefined)
          await this.ctx.storage.deleteAlarm()
        } catch (e) {
          console.error('initial index sync failed; retrying', e)
        }
      })
    }
    try {
      await syncIndex(this.env, s)
    } catch (e) {
      console.error('index sync failed; retrying', e)
      await this.ctx.storage.setAlarm(Date.now() + 5000)
    }
  }

  async alarm() {
    await this.index()
  }

  /** Recent op ids, so a reconnecting editor can tell which of its in-flight edits already landed. */
  recentOps(limit = 200): { opId: string; createdIds: string[] }[] {
    if (this.unsaved) return []
    return this.sql.exec<{op_id: string; ids: string | null}>(
      "SELECT op_id, json_extract(entry, '$.createdIds') AS ids FROM history ORDER BY seq DESC LIMIT ?", limit
    ).toArray().map(row => ({ opId: row.op_id, createdIds: row.ids ? JSON.parse(row.ids) : [] }))
  }

  async openBlank(id: string, ownerId: string): Promise<Result<true>> {
    if (this.state) return this.state.ownerId === ownerId ? ok(true) : fail(new DomainError('not_found', 'Project not found'))
    if (this.hasSchema() && this.kv('deleted')) return fail(new DomainError('not_found', 'Project not found'))
    const now = new Date().toISOString()
    this.state = { id, ownerId, createdAt: now, updatedAt: now, revision: 0, isPublic: false, model: emptyModel() }
    this.unsaved = true
    return ok(true)
  }

  async init(p: { id: string; ownerId: string; model: Model }): Promise<Result<ProjectState>> {
    if (this.state) return fail(new DomainError('conflict', `Project "${p.id}" already exists`))
    const now = new Date().toISOString()
    const s: ProjectState = { id: p.id, ownerId: p.ownerId, createdAt: now, updatedAt: now, revision: 0, isPublic: false, model: p.model }
    this.ensureSchema()
    this.ctx.storage.transactionSync(() => this.saveAll(s))
    // The index row must exist before anyone is told the project does; without it the
    // project would be invisible and every later (update-only) index write a no-op.
    try {
      await syncIndex(this.env, s, true)
    } catch (e) {
      await this.ctx.storage.deleteAll()
      throw e
    }
    this.state = s
    return ok(s)
  }

  async get(): Promise<Result<ProjectState>> {
    try {
      return ok(this.require())
    } catch (e) {
      return fail(e)
    }
  }

  async apply(op: Operation, opts: { opId?: string; actor: Actor; expectedRevision?: number }): Promise<Result<ApplyOutcome>> {
    try {
      const s = this.require()
      const opId = opts.opId ?? 'op_' + token().slice(0, 16)
      const prior = this.priorOp(opId, 'op')
      if (prior) return ok(prior)
      const { model, entry, outcome } = applyToState(s, op, { ...opts, opId })
      if (this.unsaved && !changeCount(entry.changes)) throw new DomainError('no_changes', 'This edit leaves the project empty')
      await this.commit(s, model, entry, outcome)
      return ok(outcome)
    } catch (e) {
      return fail(e)
    }
  }

  async undo(opts: { actor: Actor; expectedSeq?: number; opId?: string }): Promise<Result<ApplyOutcome>> {
    try {
      const s = this.require()
      if (opts.opId) {
        const prior = this.priorOp(opts.opId, 'undo')
        if (prior) return ok(prior)
      }
      const target = this.latestUndoable()
      const { model, entry, outcome } = undoOnState(s, target, { ...opts, opId: opts.opId ?? 'undo_' + token().slice(0, 16) })
      target!.undoneBy = entry.seq
      await this.commit(s, model, entry, outcome, () => this.sql.exec('UPDATE history SET undone = 1, entry = ? WHERE seq = ?', JSON.stringify(target), target!.seq))
      return ok(outcome)
    } catch (e) {
      return fail(e)
    }
  }

  async history(limit: number): Promise<Result<{ revision: number; canUndo: boolean; history: HistoryItem[] }>> {
    try {
      const s = this.require()
      if (this.unsaved) return ok({ revision: 0, canUndo: false, history: [] })
      const rows = this.sql.exec<{ entry: string }>('SELECT entry FROM history ORDER BY seq DESC LIMIT ?', limit).toArray()
      const history = rows.map((r) => {
        const { changes, ...h } = JSON.parse(r.entry) as HistoryEntry
        return { ...h, changed: Object.keys(changes.components).length + Object.keys(changes.connections).length }
      })
      const canUndo = this.sql.exec("SELECT 1 FROM history WHERE kind = 'op' AND undone = 0 LIMIT 1").toArray().length > 0
      return ok({ revision: s.revision, canUndo, history })
    } catch (e) {
      return fail(e)
    }
  }

  async setVisibility(isPublic: boolean): Promise<Result<boolean>> {
    try {
      if (this.require().isPublic !== isPublic) {
        await this.ctx.blockConcurrencyWhile(async () => {
          // Resume an interrupted toggle before serving requests after a restart.
          this.ctx.storage.transactionSync(() => {
            if (this.unsaved) {
              this.ensureSchema()
              this.saveAll(this.require())
            }
            this.setKv('pendingVisibility', isPublic)
          })
          this.unsaved = false
          await this.finishVisibility(isPublic)
        })
      }
      return ok(isPublic)
    } catch (e) {
      return fail(e)
    }
  }

  private async finishVisibility(isPublic: boolean) {
    const { model, ...meta } = this.require()
    meta.isPublic = isPublic
    const next = { ...meta, model }
    await syncIndex(this.env, next, true)
    this.ctx.storage.transactionSync(() => {
      this.setKv('meta', meta)
      this.setKv('pendingVisibility', undefined)
    })
    this.state = next
    this.emit({ type: 'visibility', isPublic })
  }

  /** Persisted (at most every 30s) so it survives the object going idle. */
  async touchAgent(done = false): Promise<Result<true>> {
    const now = Date.now()
    if (this.state && !this.unsaved && (done || done !== this.agentDone || now - this.agentAt > 30_000)) {
      this.setKv('agentAt', now)
      this.setKv('agentDone', done)
    }
    this.agentAt = now
    this.agentDone = done
    this.emit({ type: 'agent', at: now, done })
    return ok(true)
  }

  async agentSeen(): Promise<Result<number | null>> {
    return ok(this.agentAt || null)
  }

  async destroy(retireBlankId: boolean): Promise<Result<true>> {
    // Share cards go first. If R2 fails, the project is still intact and deleting it again retries everything.
    if (this.state && !this.unsaved) await deletePreviews(this.env.PREVIEWS, this.state.id)
    this.state = undefined
    this.unsaved = false
    for (const l of [...this.listeners]) l.close()
    if (retireBlankId) {
      // This URL can open an empty project. Retire it on explicit deletion
      // so a stale tab cannot recreate the project after the index row is gone.
      this.ctx.storage.transactionSync(() => {
        this.ensureSchema()
        this.sql.exec('DELETE FROM history; DELETE FROM receipts; DELETE FROM kv;')
        this.setKv('deleted', true)
      })
    } else {
      await this.ctx.storage.deleteAll()
    }
    await this.ctx.storage.deleteAlarm()
    return ok(true)
  }

  private emit(e: ProjectEvent) {
    this.lastEmit = Date.now()
    for (const l of this.listeners) {
      if (l.scope === 'editor') l.send(e.type, e)
      else if (e.type === 'change') l.send('revision', { revision: e.revision })
      else if (e.type === 'visibility' && !e.isPublic) {
        l.send('private', {})
        l.close()
      }
    }
  }

  /** The Worker has already checked access. */
  async fetch(req: Request): Promise<Response> {
    const s = this.state
    const scope = new URL(req.url).pathname === '/public' ? 'public' : 'editor'
    if (!s || (scope === 'public' && !s.isPublic)) return new Response('not found', { status: 404 })

    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()
    const write = (chunk: string) => writer.write(enc.encode(chunk)).catch(() => drop())
    const listener: Listener = { connectedAt: Date.now(), scope, send: (event, data) => void write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`), close: () => drop() }
    const drop = () => {
      req.signal.removeEventListener('abort', drop)
      this.listeners.delete(listener)
      writer.close().catch(() => {})
      if (!this.listeners.size && this.ping) {
        clearInterval(this.ping)
        this.ping = undefined
      }
    }
    if (req.signal.aborted) return new Response(null, { status: 499 })
    // Register first, so a write failure or abort during the opening frames cleans up fully.
    this.listeners.add(listener)
    req.signal.addEventListener('abort', drop)

    void write(': connected\n\n')
    if (scope === 'editor') {
      listener.send('snapshot', {
        revision: s.revision,
        document: toDocument(s.model),
        isPublic: s.isPublic,
        recentOps: this.recentOps(),
        agentAt: this.agentAt || null,
        agentDone: this.agentDone,
      })
    } else {
      listener.send('revision', { revision: s.revision })
    }
    this.ping ??= setInterval(() => {
      const now = Date.now()
      for (const l of this.listeners) {
        if (now - Math.max(l.connectedAt, this.lastEmit) >= STREAM_IDLE_MS) {
          l.send('idle', {})
          l.close()
        } else l.send('ping', {})
      }
    }, 20000)

    return new Response(readable, {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' },
    })
  }
}
