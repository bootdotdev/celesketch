import { PROJECT_LIMIT } from '../shared/limits'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestHarness } from 'wrangler'
import { validateModel } from '../shared/validate'
import { fromDocument, emptyModel } from '../shared/model'
import { Service } from './service'
import { discoverProjects, setProjectStar, syncIndex } from './db'

async function insertUser(db: D1Database, user: { id: string; email: string; createdAt: string }) {
  await db.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').bind(user.id, user.email, user.createdAt).run()
}

const config = {
  name: 'project-test', main: 'src/worker/__fixtures__/projects.ts', compatibility_date: '2026-11-01',
  durable_objects: { bindings: [{ name: 'PROJECTS', class_name: 'ProjectDO' }] },
  migrations: [{ tag: 'v1', new_sqlite_classes: ['ProjectDO'] }],
  d1_databases: [{ binding: 'DB', database_name: 'test', database_id: 'test', migrations_dir: 'migrations' }],
  r2_buckets: [{ binding: 'PREVIEWS', bucket_name: 'test' }],
}
const server = createTestHarness({ workers: [{ config }] })
const worker = server.getWorker<Env>()
let svc: Service
beforeAll(async () => {
  await server.listen()
  await worker.applyD1Migrations('DB')
  svc = new Service(await worker.getEnv())
})
afterAll(() => server.close())

async function restartWorker() {
  await server.update({ workers: [{ config: { ...config, vars: { RESTART: crypto.randomUUID() } } }] })
  svc = new Service(await worker.getEnv())
}

it('opens an owner-only blank editor without storing project data, even across object eviction', async () => {
  const user = { id: 'alice', email: 'alice@example.org', createdAt: '' }
  const { id } = await svc.createProject(user)
  await expect(svc.get(id, 'bob')).rejects.toMatchObject({ code: 'not_found' })
  await expect(svc.publicProject(id)).rejects.toMatchObject({ code: 'not_found' })
  await svc.touchAgent(id)
  expect(await svc.agentSeen(id, user.id)).toBeTruthy()
  expect(await svc.history(id, user.id, 10)).toEqual({ revision: 0, canUndo: false, history: [] })
  await expect(svc.undo(id, user.id, { actor: 'editor' })).rejects.toMatchObject({ code: 'nothing_to_undo' })
  expect(await svc.setVisibility(id, user.id, false)).toBe(false)
  await expect(svc.apply(id, user.id, { type: 'setProject', name: 'x' }, { actor: 'editor', expectedRevision: 1 })).rejects.toMatchObject({ code: 'conflict' })
  await expect(svc.apply(id, user.id, { type: 'setProject', name: '  ' }, { actor: 'editor' })).rejects.toMatchObject({ code: 'no_changes' })
  expect(await svc.listProjects(user.id)).toEqual([])
  const storage = await worker.getDurableObjectStorage('PROJECTS', { name: id })
  expect(await storage.exec("SELECT name FROM sqlite_master WHERE name IN ('kv','history','receipts')")).toEqual([])
  await restartWorker()
  expect((await svc.get(id, user.id)).model).toEqual(emptyModel())
  expect(await svc.agentSeen(id, user.id)).toBeNull()

  const rename = () => svc.apply(id, user.id, { type: 'setProject', name: 'Architecture' }, { actor: 'agent', expectedRevision: 0, opId: 'rename' })
  const edits = await Promise.all([rename(), rename()])
  expect(edits.filter(edit => edit.duplicate)).toHaveLength(1)
  expect(await svc.listProjects(user.id)).toMatchObject([{ id, name: 'Architecture', revision: 1 }])
  await restartWorker()
  expect((await svc.history(id, user.id, 10)).history).toHaveLength(1)
  await svc.undo(id, user.id, { actor: 'editor', expectedSeq: 1 })
  expect((await svc.get(id, user.id)).model.name).toBe('')
  await svc.deleteProject(id, user.id)
  await restartWorker()
  await expect(rename()).rejects.toMatchObject({ code: 'not_found' })
  expect(await svc.listProjects(user.id)).toEqual([])
})

it('shares live edits and undo at the same URL, and revokes access across restarts', async () => {
  const owner = { id: 'sharing', email: 'sharing@example.org', createdAt: '' }
  const { id } = await svc.createProject(owner)
  await svc.setVisibility(id, owner.id, false)
  expect(await svc.listProjects(owner.id)).toEqual([])
  await expect(svc.setVisibility(id, 'another-owner', true)).rejects.toMatchObject({ code: 'not_found' })

  await svc.setVisibility(id, owner.id, true)
  expect(await svc.publicProject(id)).toMatchObject({ id, revision: 0, document: { name: '' } })
  await svc.apply(id, owner.id, { type: 'setProject', name: 'Shared map' }, { actor: 'agent' })
  expect((await svc.publicProject(id)).document.name).toBe('Shared map')
  await svc.undo(id, owner.id, { actor: 'editor' })
  expect(await svc.publicProject(id)).toMatchObject({ revision: 2, document: { name: '' } })
  const oldPublicState = await svc.get(id, owner.id)
  await expect(svc.setVisibility(id, 'another-owner', false)).rejects.toMatchObject({ code: 'not_found' })
  await svc.setVisibility(id, owner.id, false)
  await syncIndex(await worker.getEnv(), oldPublicState)
  expect(await svc.listProjects(owner.id)).toMatchObject([{ id, is_public: 0 }])
  await restartWorker()
  await expect(svc.publicProject(id)).rejects.toMatchObject({ code: 'not_found' })
  expect((await svc.publicEvents(id, new AbortController().signal)).status).toBe(404)
  await svc.apply(id, owner.id, { type: 'setProject', name: 'Private edit' }, { actor: 'editor' })
  await expect(svc.publicProject(id)).rejects.toMatchObject({ code: 'not_found' })
  await svc.setVisibility(id, owner.id, true)
  expect(await svc.publicProject(id)).toMatchObject({ id, revision: 3, document: { name: 'Private edit' } })
})

it('serves the bundled homepage map from a fresh install with a matching public listing', async () => {
  const { document } = await svc.publicProject('bootdev')
  const page = await discoverProjects((await worker.getEnv()).DB, null, null)
  expect(page.projects).toContainEqual(expect.objectContaining({ id: 'bootdev', name: document.name,
    description: document.description ?? null, components: document.components.length, connections: document.connections.length }))
  expect(validateModel(fromDocument(document)).filter(issue => issue.severity === 'error')).toEqual([])
  await expect(svc.get('bootdev', 'alice')).rejects.toMatchObject({ code: 'not_found' })
})

it('counts one star per user across retries, edits, and visibility changes', async () => {
  const { DB } = await worker.getEnv()
  const owner = { id: 'star-owner', email: 'owner@stars.test', createdAt: '' }
  const visitor = { id: 'star-visitor', email: 'visitor@stars.test', createdAt: '' }
  await insertUser(DB, owner)
  await insertUser(DB, visitor)
  const { id } = await svc.createProject(owner, { name: 'Starred project' })
  const vote = (starred: boolean) => setProjectStar(DB, id, visitor.id, starred)
  await expect(vote(true)).rejects.toMatchObject({ code: 'not_found' })
  expect(await setProjectStar(DB, id, owner.id, true)).toEqual({ stars: 1, starred: true })
  await svc.setVisibility(id, owner.id, true)
  expect(await svc.publicProject(id, visitor.id)).toMatchObject({ stars: 1, starred: false, isOwner: false })
  expect(await Promise.all([vote(true), vote(true)])).toEqual(Array(2).fill({ stars: 2, starred: true }))
  await svc.apply(id, owner.id, { type: 'setProject', name: 'Renamed' }, { actor: 'editor' })
  expect(await svc.publicProject(id)).toMatchObject({ stars: 2, starred: null })
  await svc.setVisibility(id, owner.id, false)
  await expect(vote(false)).rejects.toMatchObject({ code: 'not_found' })
  expect((await discoverProjects(DB, visitor.id, null)).projects.map(p => p.id)).not.toContain(id)
  await svc.setVisibility(id, owner.id, true)
  expect(await svc.publicProject(id, owner.id)).toMatchObject({ stars: 2, starred: true, isOwner: true })
  expect(await Promise.all([vote(false), vote(false)])).toEqual(Array(2).fill({ stars: 1, starred: false }))
  await svc.deleteProject(id, owner.id)
  expect(await DB.prepare('SELECT COUNT(*) FROM project_stars WHERE project_id = ?').bind(id).first('COUNT(*)')).toBe(0)
})

it('deletes an account with its projects, share cards and stars, and leaves other accounts alone', async () => {
  const { DB, PREVIEWS } = await worker.getEnv()
  const leaving = { id: 'leaving', email: 'leaving@example.org', createdAt: '' }
  const staying = { id: 'staying', email: 'staying@example.org', createdAt: '' }
  await insertUser(DB, leaving)
  await insertUser(DB, staying)
  const named = await svc.createProject(leaving, { name: 'Named' })
  const { id: blank } = await svc.createProject(leaving)
  await svc.apply(blank, leaving.id, { type: 'setProject', name: 'Saved blank' }, { actor: 'editor' })
  const kept = await svc.createProject(staying, { name: 'Kept' })
  for (const [id, ownerId] of [[named.id, leaving.id], [kept.id, staying.id]]) {
    await svc.setVisibility(id, ownerId, true)
    await PREVIEWS.put(id + '/1', 'card')
  }
  await setProjectStar(DB, kept.id, leaving.id, true)
  await setProjectStar(DB, named.id, staying.id, true)
  await DB.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind('leaving-session', leaving.id, Date.now() + 60_000).run()

  await svc.deleteAccount(leaving.id)

  expect(await svc.listProjects(leaving.id)).toEqual([])
  await expect(svc.publicProject(named.id)).rejects.toMatchObject({ code: 'not_found' })
  // The retired blank URL stays dead, even for a request that still carries the old user id.
  await expect(svc.get(blank, leaving.id)).rejects.toMatchObject({ code: 'not_found' })
  const storage = await worker.getDurableObjectStorage('PROJECTS', { name: named.id })
  expect(await storage.exec("SELECT name FROM sqlite_master WHERE name = 'kv'")).toEqual([])
  expect((await PREVIEWS.list({ prefix: named.id + '/' })).objects).toEqual([])
  expect((await PREVIEWS.list({ prefix: kept.id + '/' })).objects).toHaveLength(1)
  expect(await svc.publicProject(kept.id, staying.id)).toMatchObject({ stars: 0, isOwner: true })
  expect(await DB.prepare(`SELECT (SELECT COUNT(*) FROM users WHERE id = ?1) + (SELECT COUNT(*) FROM sessions WHERE user_id = ?1)
    + (SELECT COUNT(*) FROM project_stars WHERE user_id = ?1) AS n`).bind(leaving.id).first('n')).toBe(0)
})

it('pages through public summaries in star order, including ties across page boundaries', async () => {
  const { DB } = await worker.getEnv()
  const user = { id: 'rank-reader', email: 'rank@stars.test', createdAt: '' }
  await insertUser(DB, user)
  const seed = DB.prepare(`INSERT INTO projects
    (id, owner_id, name, revision, components, connections, created_at, updated_at, is_public)
    VALUES (?, 'fixture', 'Rank test', 0, 1, 0, '', '', ?)`)
  await DB.batch(Array.from({ length: 45 }, (_, i) => seed.bind('rank-' + i, Number(i !== 44))))
  await setProjectStar(DB, 'rank-0', user.id, true)
  const first = await discoverProjects(DB, user.id, null)
  expect(first.projects).toHaveLength(20)
  expect(first.projects[0]).toMatchObject({ id: 'rank-0', stars: 1, starred: true })
  const second = await discoverProjects(DB, null, first.nextCursor)
  expect(second.projects).toHaveLength(20)
  expect(second.projects.every(p => p.starred === null)).toBe(true)
  const third = await discoverProjects(DB, null, second.nextCursor)
  expect(third.nextCursor).toBeNull()
  const ids = [...first.projects, ...second.projects, ...third.projects].map(p => p.id)
  const expected = await DB.prepare('SELECT id FROM projects WHERE is_public = 1 ORDER BY stars DESC, id DESC').all<{ id: string }>()
  expect(ids).toEqual(expected.results.map(p => p.id))
  expect(ids).not.toContain('rank-44')
  await expect(discoverProjects(DB, null, 'bad-cursor')).rejects.toMatchObject({ code: 'invalid' })
})

it('checks the project limit again when a previously issued blank project is first saved', async () => {
  const owner = { id: 'limit-owner', email: 'limit@example.org', createdAt: '' }
  const { id } = await svc.createProject(owner)
  const { DB } = await worker.getEnv()
  const seed = DB.prepare(`INSERT INTO projects
    (id, owner_id, name, revision, components, connections, created_at, updated_at)
    VALUES (?, ?, '', 0, 0, 0, '', '')`)
  await DB.batch(Array.from({ length: PROJECT_LIMIT }, (_, i) => seed.bind('limit-' + i, owner.id)))
  const save = () => svc.apply(id, owner.id, { type: 'setProject', name: 'First save' }, { actor: 'editor' })
  await expect(save()).rejects.toMatchObject({ code: 'invalid' })
  await DB.prepare('DELETE FROM projects WHERE id = ?').bind('limit-0').run()
  await expect(save()).resolves.toMatchObject({ revision: 1 })
})
