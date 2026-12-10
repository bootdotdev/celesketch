import { describe, expect, it } from 'vitest'
import { emptyModel } from '../shared/model'
import { applyOperation, type Operation } from '../shared/ops'
import { uuidv7 } from '../server/core'
import { ProjectSync } from './sync'

const create: Operation = { type: 'createComponents', components: [{ type: 'compute', name: 'W', position: [0, 0, 0] }] }

describe('optimistic draft sync', () => {
  it('rewrites a queued connection when its optimistic source is acknowledged', () => {
    const sync = new ProjectSync(emptyModel(), 0)
    const { opId, result } = sync.submit(create)
    const server = applyOperation(emptyModel(), create, { newId: uuidv7 })
    const connection: Operation = { type: 'createConnections', connections: [{name: 'Requests', from: result.createdIds[0], to: {parent: null, position: [4,0,0]}}] }
    sync.submit(connection)
    expect(result.createdIds[0]).toMatch(/^tmp_/)
    sync.committed(opId, 1, server.createdIds)
    expect(sync.outgoing(connection)).toMatchObject({connections: [{name: 'Requests', from: server.createdIds[0]}]})
    expect(Object.values(sync.view().connections)[0].from).toEqual({componentId: server.createdIds[0]})
  })

  it('keeps a pending edit on top of someone else’s change, then folds it in when its own event lands', () => {
    const sync = new ProjectSync(emptyModel(), 0)
    const { opId } = sync.submit(create)
    const agentOp: Operation = { type: 'createComponents', components: [{ type: 'sql-database', name: 'DB', position: [2, 0, 0] }] }
    const agent = applyOperation(sync.confirmed, agentOp, { newId: uuidv7 })
    expect(sync.change(1, 'agent-1', agent.changes)).toBe(true)
    expect(Object.keys(sync.view().components)).toHaveLength(2)

    // the HTTP reply can land before or after its event
    const ours = applyOperation(sync.confirmed, create, { newId: uuidv7 })
    sync.committed(opId, 2)
    expect(sync.hasPending).toBe(true)
    expect(sync.change(2, opId, ours.changes)).toBe(true)
    expect(sync.hasPending).toBe(false)
    expect(Object.keys(sync.view().components)).toHaveLength(2)

    expect(sync.change(4, 'x', ours.changes)).toBe(false)
  })

  it('drops committed edits that a reconnect snapshot already includes', () => {
    const sync = new ProjectSync(emptyModel(), 0)
    const a = sync.submit(create)
    sync.committed(a.opId, 1)
    const b = sync.submit({ ...create, components: [{ type: 'compute', name: 'X', position: [4, 0, 0] }] })
    const snap = applyOperation(emptyModel(), create, { newId: uuidv7 }).model
    sync.snapshot(snap, 1)
    expect(Object.values(sync.view().components).map((c) => c.name).sort()).toEqual(['W', 'X'])
    void b
  })

  it('does not replay an edit a reconnect snapshot already contains, even before its acknowledgement', () => {
    const sync = new ProjectSync(emptyModel(), 0)
    const a = sync.submit(create)
    const snap = applyOperation(emptyModel(), create, { newId: uuidv7 }).model
    sync.snapshot(snap, 1, [{opId: a.opId}])
    expect(sync.hasPending).toBe(false)
    expect(Object.keys(sync.view().components)).toHaveLength(1)
  })
})
