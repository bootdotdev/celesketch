import { describe, expect, it } from 'vitest'
import { BOOTDEV_FIXTURE } from './fixture'
import { deepEqual, fromDocument, toDocument, type Model, type Vec3 } from './model'
import { applyOperation, revertChanges, type Operation } from './ops'
import { parseDocument } from './validate'

let n = 0
const ctx = { newId: (p: string) => `${p}_${++n}` }
const apply = (m: Model, op: Operation) => applyOperation(m, op, ctx).model

const fixture = () => fromDocument(structuredClone(BOOTDEV_FIXTURE))

describe('deletion', () => {
  it('subtree delete removes internal wiring and removes crossing connections', () => {
    const before = fixture()
    const res = applyOperation(before, { type: 'deleteComponents', ids: ['cluster'] }, ctx)
    const m = res.model
    expect(m.components['api-1']).toBeUndefined()
    expect(m.components['submit-handler']).toBeUndefined()
    expect(m.connections['route-1']).toBeUndefined()
    expect(m.connections['auth-to-submit']).toBeUndefined()
    expect(m.connections['api-calls']).toBeUndefined()
    expect(m.connections['progress-writes']).toBeUndefined()
    const restored = revertChanges(m, res.changes, deepEqual)
    expect(deepEqual(restored.components, before.components)).toBe(true)
    expect(deepEqual(restored.connections, before.connections)).toBe(true)
  })
})

describe('batch placement', () => {
  it('swaps two components in one atomic step (single moves would collide)', () => {
    const m0 = fixture()
    const a = m0.components['postgres'].position
    const b = m0.components['redis'].position
    expect(() => apply(m0, { type: 'placeComponent', id: 'postgres', position: b })).toThrow(/both at cell/)
    const m = apply(m0, { type: 'placeComponents', moves: [{ id: 'postgres', position: b }, { id: 'redis', position: a }] })
    expect(m.components['postgres'].position).toEqual(b)
    expect(m.components['redis'].position).toEqual(a)
  })
  it('reparents in any order within a batch, and still rejects real cycles', () => {
    const moves = [
      { id: 'gcp', parent: 'cluster', position: [9, 9, 9] as Vec3 },
      { id: 'cluster', parent: null, position: [9, 0, 9] as Vec3 },
    ]
    const m = apply(fixture(), { type: 'placeComponents', moves })
    expect(m.components['gcp'].parent).toBe('cluster')
    expect(apply(fixture(), { type: 'placeComponents', moves: [...moves].reverse() }).components['gcp'].parent).toBe('cluster')
    expect(() => apply(fixture(), { type: 'placeComponents', moves: [{ id: 'gcp', parent: 'cluster' }] })).toThrow(/cycle/i)
  })
})

describe('undo', () => {
  it('refuses when an intervening edit touched the same objects', () => {
    let m = fixture()
    const r1 = applyOperation(m, { type: 'updateComponents', target: { ids: ['redis'] }, patch: { name: 'Cache A' } }, ctx)
    m = apply(r1.model, { type: 'updateComponents', target: { ids: ['redis'] }, patch: { name: 'Cache B' } })
    expect(() => revertChanges(m, r1.changes, deepEqual)).toThrow(/changed since/)
  })
})

describe('portable JSON', () => {
  it('round-trips hierarchy, groups, parallel and unfinished wiring', () => {
    const m = fixture()
    const json = JSON.parse(JSON.stringify(toDocument(m)))
    const { doc, issues } = parseDocument(json)
    expect(issues).toEqual([])
    expect(deepEqual(toDocument(fromDocument(doc!)), toDocument(m))).toBe(true)
  })
  it('rejects duplicate ids instead of silently keeping the last record', () => {
    const doc = structuredClone(BOOTDEV_FIXTURE)
    doc.components.push({ ...doc.components[0], name: 'Impostor' })
    const { doc: parsed, issues } = parseDocument(doc)
    expect(parsed).toBeUndefined()
    expect(issues[0]).toMatchObject({ code: 'duplicate-id', path: `components[${doc.components.length - 1}].id` })
  })
})

it('imports arbitrary local keys and rewrites hierarchy, loose ends and attached ends on every import', () => {
  const document = {
    formatVersion: 1, name: 'Portable',
    components: [
      { id: 'root', parent: null, name: 'Cloud', type: 'cloud', position: [0, 0, 0] as Vec3 },
      { id: '__proto__', parent: 'root', name: 'API', type: 'server', position: [0, 0, 0] as Vec3 },
    ],
    connections: [{ id: 'any local key', name: 'Requests', direction: 'forward' as const, from: { componentId: '__proto__' }, to: {parent: 'root', position: [2, 0, 0] as Vec3} }],
  }
  const first = applyOperation(fixture(), { type: 'replaceDocument', document }, ctx)
  const [cloud, api, pipe] = first.createdIds
  expect(first.model.components[api].parent).toBe(cloud)
  expect(first.model.connections[pipe]).toMatchObject({ from: {componentId: api}, to: {parent: cloud} })
  const second = applyOperation(first.model, { type: 'replaceDocument', document: toDocument(first.model) }, ctx)
  expect(second.createdIds.every(id => !first.createdIds.includes(id))).toBe(true)
})

describe('persistent slugs', () => {
  function create() {
    return applyOperation(fixture(), {
      type: 'createComponents',
      components: [
        { slug: 'outer', type: 'server', name: 'Outer', position: [20, 0, 20] },
        { slug: 'inner', parent: 'outer', type: 'server', name: 'Inner', position: [0, 0, 0] },
      ],
      connections: [{ slug: 'wire', name: 'Wire', from: 'inner', to: { parent: 'outer', position: [2, 0, 0] } }],
    }, ctx)
  }

  it('resolves same-batch parents and endpoints, then addresses both kinds by slug', () => {
    const { model, createdIds: [outer, inner, wire] } = create()
    expect(model.components[inner].parent).toBe(outer)
    expect(model.connections[wire].from).toEqual({ componentId: inner })
    const updated = apply(model, { type: 'updateConnections', ids: ['wire'], patch: { name: 'inner', from: 'outer' } })
    expect(updated.connections[wire]).toMatchObject({ name: 'inner', from: { componentId: outer } })
  })

  it('shares a namespace across kinds and preserves a reused slug on undo', () => {
    const { model, createdIds: [, , wire] } = create()
    const component = { slug: 'wire', name: 'New', type: 'server', position: [25, 0, 25] as Vec3 }
    expect(() => apply(model, { type: 'createComponents', components: [component] })).toThrow(wire)
    const deleted = applyOperation(model, { type: 'deleteConnections', ids: ['wire'] }, ctx)
    const reused = apply(deleted.model, { type: 'createComponents', components: [component] })
    expect(revertChanges(reused, deleted.changes, deepEqual).connections[wire].slug).toBeUndefined()
  })

  it('duplicates the interior and internal wiring without copying their slugs', () => {
    const result = applyOperation(create().model, { type: 'duplicateComponent', id: 'outer', copies: [{ position: [26, 0, 26] }] }, ctx)
    expect(result.createdIds).toHaveLength(3)
    for (const id of result.createdIds) expect((result.model.components[id] ?? result.model.connections[id]).slug).toBeUndefined()
  })
})
