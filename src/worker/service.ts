import { PROJECT_LIMIT } from '../shared/limits'
import { bootdevDemo, DEMO_ID } from '../shared/bootdevDemo'
import { deepEqual, emptyModel, toDocument, type ArchitectureDocument } from '../shared/model'
import type { Operation } from '../shared/ops'
import { DomainError } from '../shared/validate'
import { initialModel, shortId, type Actor, type ApplyOutcome, type ProjectState, type User } from '../server/core'
import * as db from './db'
import type { ProjectDO } from './project'
import { unwrap } from './result'

function checkOpId(opId: unknown) {
  if (opId === undefined || opId === null) return
  if (typeof opId !== 'string' || !opId.trim() || opId.length > 128) throw new DomainError('invalid', 'opId must be a non-empty string of at most 128 characters')
}

export class Service {
  constructor(private env: Env) {}

  /** Typed as the class: RPC's structured clone keeps tuples like Vec3 intact. */
  stub(projectId: string): Pick<ProjectDO, 'init' | 'openBlank' | 'get' | 'apply' | 'undo' | 'history' | 'setVisibility' | 'destroy' | 'fetch' | 'touchAgent' | 'agentSeen'> {
    return this.env.PROJECTS.get(this.env.PROJECTS.idFromName(projectId)) as never
  }

  userById = (id: string) => db.userById(this.env.DB, id)

  async listProjects(userId: string) {
    return db.projectsOf(this.env.DB, userId)
  }

  // Bind an unsaved URL to its owner without storing a reservation. Keep it within
  // the 32 alphanumeric characters accepted by the agent approval flow.
  private blankId(userId: string, nonce: string) {
    const signature = this.env.PROJECTS.idFromName(`blank/${userId}/${nonce}`).toString()
    return nonce + signature.slice(0, 16)
  }

  private ownsBlankId(projectId: string, userId: string) {
    return projectId.length === 32 && projectId === this.blankId(userId, projectId.slice(0, 16))
  }

  private async checkProjectLimit(userId: string) {
    if (await db.projectCount(this.env.DB, userId) >= PROJECT_LIMIT)
      throw new DomainError('invalid', `You have reached the limit of ${PROJECT_LIMIT} projects. Delete one to create another.`)
  }

  /** An owned blank project has no row yet. */
  async owned(projectId: string, userId: string): Promise<db.ProjectRow | undefined> {
    const row = await db.projectRow(this.env.DB, projectId)
    if (row?.owner_id === userId) return row
    if (!row && this.ownsBlankId(projectId, userId)) {
      await this.checkProjectLimit(userId)
      await unwrap(this.stub(projectId).openBlank(projectId, userId))
      return undefined
    }
    throw new DomainError('not_found', `Project "${projectId}" not found (or you do not own it)`)
  }

  async get(projectId: string, userId: string): Promise<ProjectState> {
    await this.owned(projectId, userId)
    return unwrap(this.stub(projectId).get())
  }

  async createProject(user: User, opts: { name?: string; document?: ArchitectureDocument } = {}): Promise<ProjectState> {
    const model = initialModel(opts)
    if (deepEqual(model, emptyModel())) {
      const id = this.blankId(user.id, shortId(16))
      return this.get(id, user.id)
    }
    await this.checkProjectLimit(user.id)
    let id = shortId()
    while (await db.projectRow(this.env.DB, id)) id = shortId()
    return unwrap(this.stub(id).init({ id, ownerId: user.id, model }))
  }

  async deleteProject(projectId: string, userId: string) {
    await this.owned(projectId, userId)
    await this.purge(projectId, userId)
  }

  /**
   * Projects go before the user, so a failure leaves an account that can try again. A request
   * already past its sign-in check can still save a project meanwhile, so look once more at the end.
   */
  async deleteAccount(userId: string) {
    await this.purgeProjects(userId)
    await db.deleteUser(this.env.DB, userId)
    await this.purgeProjects(userId).catch(e => console.error('Project left behind by a deleted account:', e))
  }

  private async purgeProjects(userId: string) {
    const ids = await db.projectIdsOf(this.env.DB, userId)
    let next = 0
    // An account can hold hundreds of projects. Six at a time keeps a big account quick without a burst.
    await Promise.all(Array.from({ length: Math.min(6, ids.length) }, async () => {
      while (next < ids.length) await this.purge(ids[next++], userId)
    }))
  }

  private async purge(projectId: string, userId: string) {
    await unwrap(this.stub(projectId).destroy(this.ownsBlankId(projectId, userId)))
    await db.deleteProjectRow(this.env.DB, projectId)
  }

  async apply(projectId: string, userId: string, op: Operation, opts: { opId?: string; actor: Actor; expectedRevision?: number }): Promise<ApplyOutcome> {
    if (!op || typeof op !== 'object' || typeof (op as { type?: unknown }).type !== 'string') throw new DomainError('invalid', 'Body must include an "op" object with a "type"')
    checkOpId(opts.opId)
    await this.owned(projectId, userId)
    return unwrap(this.stub(projectId).apply(op, opts))
  }

  async undo(projectId: string, userId: string, opts: { actor: Actor; expectedSeq?: number; opId?: string }): Promise<ApplyOutcome> {
    checkOpId(opts.opId)
    if (opts.expectedSeq !== undefined && !Number.isInteger(opts.expectedSeq)) throw new DomainError('invalid', 'expectedSeq must be an integer')
    await this.owned(projectId, userId)
    return unwrap(this.stub(projectId).undo(opts))
  }

  async history(projectId: string, userId: string, limit: number) {
    await this.owned(projectId, userId)
    return unwrap(this.stub(projectId).history(limit))
  }

  async agentSeen(projectId: string, userId: string) {
    await this.owned(projectId, userId)
    return unwrap(this.stub(projectId).agentSeen())
  }

  /** Call only after a successful owned operation on the project. */
  async touchAgent(projectId: string, done = false) {
    await this.stub(projectId).touchAgent(done)
  }

  async setVisibility(projectId: string, userId: string, isPublic: boolean) {
    await this.owned(projectId, userId)
    return unwrap(this.stub(projectId).setVisibility(isPublic))
  }

  async publicProject(projectId: string, userId: string | null = null) {
    const row = await db.projectStars(this.env.DB, projectId, userId)
    if (!row?.is_public) throw new DomainError('not_found', 'Project not found')
    if (projectId === DEMO_ID) return { id: DEMO_ID, revision: row.revision, updatedAt: row.updated_at,
      document: bootdevDemo, isOwner: false, ...db.starState(row) }
    const s = await unwrap(this.stub(projectId).get())
    if (!s.isPublic) throw new DomainError('not_found', 'Project not found')
    return { id: s.id, revision: s.revision, updatedAt: s.updatedAt, document: toDocument(s.model),
      isOwner: row.owner_id === userId, ...db.starState(row) }
  }

  async publicEvents(projectId: string, signal: AbortSignal): Promise<Response> {
    if (projectId === DEMO_ID) return new Response(null, { status: 204 })
    if (!(await db.projectRow(this.env.DB, projectId))?.is_public) return new Response('not found', { status: 404 })
    return this.stub(projectId).fetch(new Request('https://do/public', { signal }))
  }
}
