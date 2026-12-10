import type { ProjectState, User } from '../server/core'
import { DomainError } from '../shared/validate'

export interface ProjectRow {
  id: string
  owner_id: string
  name: string
  description: string | null
  revision: number
  components: number
  connections: number
  is_public: number
  stars: number
  created_at: string
  updated_at: string
}

export async function userById(db: D1Database, id: string) {
  return db.prepare('SELECT id, email, created_at AS createdAt FROM users WHERE id = ?').bind(id).first<User>()
}

export async function projectRow(db: D1Database, id: string): Promise<ProjectRow | undefined> {
  return (await db.prepare('SELECT * FROM projects WHERE id = ?').bind(id).first<ProjectRow>()) ?? undefined
}

// NULL distinguishes a guest from a signed-in user who hasn't starred the project.
const viewerStar = `CASE WHEN ?1 IS NOT NULL THEN EXISTS (
  SELECT 1 FROM project_stars s WHERE s.project_id = p.id AND s.user_id = ?1
) END AS starred`
interface StarRow { stars: number; starred: number | null }
export function starState(row: StarRow) {
  return { stars: row.stars, starred: row.starred === null ? null : !!row.starred }
}

export async function projectCount(db: D1Database, ownerId: string) {
  return (await db.prepare('SELECT COUNT(*) FROM projects WHERE owner_id = ?').bind(ownerId).first<number>('COUNT(*)')) ?? 0
}

export async function projectsOf(db: D1Database, ownerId: string) {
  return (await db.prepare(`SELECT p.*, ${viewerStar} FROM projects p WHERE owner_id = ?1 ORDER BY updated_at DESC`)
    .bind(ownerId).all<ProjectRow & StarRow>()).results
}

const starDetails = `SELECT p.owner_id, p.is_public, p.revision, p.updated_at, p.stars, ${viewerStar}
  FROM projects p WHERE p.id = ?2 AND (p.is_public = 1 OR p.owner_id = ?1)`
type StarDetails = StarRow & Pick<ProjectRow, 'owner_id' | 'is_public' | 'revision' | 'updated_at'>

export function projectStars(db: D1Database, id: string, userId: string | null) {
  return db.prepare(starDetails).bind(userId, id).first<StarDetails>()
}

export async function setProjectStar(db: D1Database, id: string, userId: string, starred: boolean) {
  const visible = 'SELECT id FROM projects WHERE id = ?2 AND (is_public = 1 OR owner_id = ?1)'
  const change = starred
    ? `INSERT INTO project_stars (project_id, user_id) SELECT ?2, ?1 WHERE EXISTS (${visible}) ON CONFLICT DO NOTHING`
    : `DELETE FROM project_stars WHERE user_id = ?1 AND project_id IN (${visible})`
  const [, result] = await db.batch<StarDetails>([
    db.prepare(change).bind(userId, id),
    db.prepare(starDetails).bind(userId, id),
  ])
  const row = result.results[0]
  if (!row) throw new DomainError('not_found', 'Project not found')
  return starState(row)
}

export async function discoverProjects(db: D1Database, userId: string | null, cursor: string | null) {
  const limit = 20
  const args: (string | number | null)[] = [userId]
  if (cursor !== null) {
    const match = /^(\d+):([A-Za-z0-9_-]{1,128})$/.exec(cursor)
    if (!match || !Number.isSafeInteger(Number(match[1]))) throw new DomainError('invalid', 'Invalid discovery cursor')
    args.push(Number(match[1]), match[2])
  }
  const { results } = await db.prepare(`SELECT p.id, p.name, p.description, p.components, p.connections, p.stars, ${viewerStar}
    FROM projects p WHERE p.is_public = 1 ${cursor === null ? '' : 'AND (p.stars, p.id) < (?2, ?3)'}
    ORDER BY p.stars DESC, p.id DESC LIMIT ?`).bind(...args, limit + 1)
    .all<Pick<ProjectRow, 'id' | 'name' | 'description' | 'components' | 'connections'> & StarRow>()
  const projects = results.slice(0, limit).map(row => ({ ...row, ...starState(row) }))
  const last = projects[projects.length - 1]
  return { projects, nextCursor: results.length > limit ? `${last.stars}:${last.id}` : null }
}

export async function deleteProjectRow(db: D1Database, id: string) {
  await db.prepare('DELETE FROM projects WHERE id = ?').bind(id).run()
}

export async function projectIdsOf(db: D1Database, ownerId: string) {
  const { results } = await db.prepare('SELECT id FROM projects WHERE owner_id = ?').bind(ownerId).all<{ id: string }>()
  return results.map(row => row.id)
}

/** Delete the user's projects first. Their stars cascade with the user, and the trigger takes each off its project's count. */
export async function deleteUser(db: D1Database, id: string) {
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM auth_links WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM agent_connects WHERE user_id = ?').bind(id),
    db.prepare('DELETE FROM sent_emails WHERE to_email IN (SELECT email FROM users WHERE id = ?)').bind(id),
    db.prepare('DELETE FROM users WHERE id = ?').bind(id),
  ])
}

/** Only creation and visibility changes may set is_public. Late edit summaries cannot reopen a link. */
export async function syncIndex(env: { DB: D1Database }, s: ProjectState, full = false) {
  const values = [s.id, s.model.name, s.model.description ?? null, s.revision,
    Object.keys(s.model.components).length, Object.keys(s.model.connections).length, s.updatedAt]
  if (full) {
    await env.DB.prepare(`INSERT INTO projects
      (id, name, description, revision, components, connections, updated_at, owner_id, created_at, is_public)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description,
        revision = excluded.revision, components = excluded.components, connections = excluded.connections,
        updated_at = excluded.updated_at, is_public = excluded.is_public`).bind(...values, s.ownerId, s.createdAt, Number(s.isPublic)).run()
  } else {
    await env.DB.prepare(`UPDATE projects SET name = ?2, description = ?3, revision = ?4, components = ?5, connections = ?6, updated_at = ?7
       WHERE id = ?1 AND revision <= ?4`).bind(...values).run()
  }
}
