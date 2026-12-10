import { COMPONENT_LIMIT } from '../shared/limits'
import { customAlphabet } from 'nanoid'
import { deepEqual, emptyModel, type ArchitectureDocument, type Model } from '../shared/model'
import { applyOperation, computeChanges, revertChanges, type ChangeSet, type Operation } from '../shared/ops'
import { DomainError, validateModel } from '../shared/validate'

export const shortId = customAlphabet('abcdefghijkmnpqrstuvwxyz23456789', 8)
export const token = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', 32)

export type Actor = 'editor' | 'agent'

export interface User {
  id: string
  email: string
  createdAt: string
}

export interface HistoryEntry {
  seq: number
  opId: string
  kind: 'op' | 'undo'
  actor: Actor
  at: string
  summary: string
  opType: string
  changes: ChangeSet
  createdIds?: string[]
  undoneBy?: number
  undoes?: number
}

export interface ProjectMeta {
  id: string
  ownerId: string
  createdAt: string
  updatedAt: string
  revision: number
}

export interface ProjectState extends ProjectMeta {
  model: Model
  isPublic: boolean
}

export interface ApplyOutcome {
  revision: number
  seq: number
  summary: string
  createdIds: string[]
  duplicate: boolean
}

export interface ChangeEvent {
  type: 'change'
  revision: number
  entry: Omit<HistoryEntry, 'changes'>
  changes: ChangeSet
}
export interface AgentEvent {
  type: 'agent'
  at: number
  done?: boolean
}
export type ProjectEvent = ChangeEvent | { type: 'visibility'; isPublic: boolean } | AgentEvent

export const HISTORY_LIMIT = 500
export const RECEIPT_LIMIT = 5000

export function uuidv7(): string {
  const time = Date.now().toString(16).padStart(12, '0')
  const random = crypto.randomUUID()
  return time.slice(0, 8) + '-' + time.slice(8) + '-7' + random.slice(15)
}

function checkComponentLimit(model: Model, previous?: Model) {
  const count = Object.keys(model.components).length
  if (count > COMPONENT_LIMIT && (!previous || count > Object.keys(previous.components).length))
    throw new DomainError('invalid', `A project can have at most ${COMPONENT_LIMIT.toLocaleString('en-US')} components.`)
}

export function initialModel(opts: { name?: string; document?: ArchitectureDocument }): Model {
  // Imports go through the same validation and normalization as an in-place import
  // (e.g. loose ends lying on occupied cells attach).
  if (opts.name !== undefined && typeof opts.name !== 'string') throw new DomainError('invalid', 'Project name must be a string')
  let model = opts.document
    ? applyOperation(emptyModel(), { type: 'replaceDocument', document: structuredClone(opts.document) }, { newId: uuidv7 }).model
    : emptyModel()
  checkComponentLimit(model)
  if (opts.name?.trim()) model = { ...model, name: opts.name.trim() }
  const errors = validateModel(model).filter((i) => i.severity === 'error')
  if (errors.length) throw new DomainError('invalid', 'Document is invalid:\n' + errors.map((e) => e.message).join('\n'), errors)
  return model
}

export function applyToState(state: ProjectState, op: Operation, opts: { opId: string; actor: Actor; expectedRevision?: number }) {
  if (opts.expectedRevision !== undefined && opts.expectedRevision !== state.revision)
    throw new DomainError('conflict', `Stale edit: expected revision ${opts.expectedRevision} but the project is at ${state.revision}. Re-read and retry.`)
  let res
  try {
    res = applyOperation(state.model, op, { newId: uuidv7 })
  } catch (e) {
    // A structurally malformed op (missing fields) is the caller's mistake, not a server fault.
    if (e instanceof DomainError) throw e
    throw new DomainError('invalid', `Malformed "${String((op as { type?: unknown })?.type)}" operation: ${(e as Error)?.message ?? e}`)
  }
  checkComponentLimit(res.model, state.model)
  const entry: HistoryEntry = {
    seq: state.revision + 1,
    opId: opts.opId,
    kind: 'op',
    actor: opts.actor,
    at: new Date().toISOString(),
    summary: res.summary,
    opType: op.type,
    changes: res.changes,
    createdIds: res.createdIds.length ? res.createdIds : undefined,
  }
  const outcome: ApplyOutcome = { revision: entry.seq, seq: entry.seq, summary: res.summary, createdIds: res.createdIds, duplicate: false }
  return { model: res.model, entry, outcome }
}

export function undoOnState(state: ProjectState, target: HistoryEntry | undefined, opts: { opId: string; actor: Actor; expectedSeq?: number }) {
  if (!target) throw new DomainError('nothing_to_undo', 'Nothing to undo')
  if (opts.expectedSeq !== undefined && opts.expectedSeq !== target.seq)
    throw new DomainError('conflict', `The latest undoable operation is #${target.seq} ("${target.summary}" by ${target.actor}), not #${opts.expectedSeq}. Nothing was undone.`)
  const model = revertChanges(state.model, target.changes, deepEqual)
  checkComponentLimit(model, state.model)
  const reverse = computeChanges(state.model, model)
  const entry: HistoryEntry = {
    seq: state.revision + 1,
    opId: opts.opId,
    kind: 'undo',
    actor: opts.actor,
    at: new Date().toISOString(),
    summary: `Undid #${target.seq}: ${target.summary}`,
    opType: 'undo',
    changes: reverse,
    undoes: target.seq,
  }
  const outcome: ApplyOutcome = { revision: entry.seq, seq: entry.seq, summary: entry.summary, createdIds: [], duplicate: false }
  return { model, entry, outcome }
}

export function changeEvent(entry: HistoryEntry): ChangeEvent {
  const { changes, ...meta } = entry
  return { type: 'change', revision: entry.seq, entry: meta, changes }
}

export function outcomeFromHistory(h: HistoryEntry): ApplyOutcome {
  return { revision: h.seq, seq: h.seq, summary: h.summary, createdIds: h.createdIds ?? [], duplicate: true }
}
