import type { ChangeSet } from '../shared/ops'

export const STEP_MS = 650
const MIN_STEP_MS = 120
/** Longer changes are chunked so a big import doesn't take minutes to replay. */
const MAX_STEPS = 40

const empty = (): ChangeSet => ({ components: {}, connections: {} })

function merge(into: ChangeSet, from: ChangeSet) {
  Object.assign(into.components, from.components)
  Object.assign(into.connections, from.connections)
  if (from.project) into.project = from.project
  return into
}

/**
 * Updates and deletions land together first (making room), except an update that refers to
 * something new, which lands with it so nothing on screen ever points at a missing component.
 */
export function splitChanges(changes: ChangeSet): ChangeSet[] {
  const lead = empty()
  if (changes.project) lead.project = changes.project
  const steps: ChangeSet[] = [lead]
  const createdAt = new Map<string, number>()
  for (const [id, ch] of Object.entries(changes.components)) {
    if (ch.before || !ch.after) continue
    createdAt.set(id, steps.length)
    steps.push({ components: { [id]: ch }, connections: {} })
  }
  const stepFor = (refs: (string | null | undefined)[]) => Math.max(0, ...refs.map(r => (r && createdAt.get(r)) || 0))
  for (const [id, ch] of Object.entries(changes.components)) {
    if (createdAt.has(id)) continue
    merge(steps[stepFor([ch.after?.parent])], { components: { [id]: ch }, connections: {} })
  }
  for (const [id, ch] of Object.entries(changes.connections)) {
    const c = ch.after
    const refs = c ? [c.from, c.to].map(e => 'componentId' in e ? e.componentId : e.parent) : []
    const part = { components: {}, connections: { [id]: ch } }
    if (c && !ch.before) steps.push(part)
    else merge(steps[stepFor(refs)], part)
  }
  const visible = steps.filter((s, i) => i > 0 || Object.keys(s.components).length || Object.keys(s.connections).length || s.project)
  if (visible.length <= MAX_STEPS) return visible
  const size = Math.ceil(visible.length / MAX_STEPS)
  const chunks: ChangeSet[] = []
  for (let i = 0; i < visible.length; i += size) chunks.push(visible.slice(i, i + size).reduce(merge, empty()))
  return chunks
}

export class Playback {
  private queue: (() => void)[] = []
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly hidden = () => typeof document !== 'undefined' && document.hidden) {}

  get busy() {
    return this.queue.length > 0
  }

  push(steps: (() => void)[], paced = true) {
    this.queue.push(...steps)
    // Nobody is watching a background tab, and the user's own edits shouldn't wait on the agent's.
    if (!paced || this.hidden()) return this.flush()
    if (this.timer === undefined) this.tick()
  }

  flush() {
    clearTimeout(this.timer)
    this.timer = undefined
    while (this.queue.length) this.queue.shift()!()
  }

  clear() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.queue = []
  }

  private tick = () => {
    this.timer = undefined
    const step = this.queue.shift()
    if (!step) return
    step()
    // Keep the cooldown even after a singleton so adjacent small pushes are paced too.
    const backlog = this.queue.length
    this.timer = setTimeout(this.tick, Math.max(MIN_STEP_MS, (STEP_MS * 12) / (12 + backlog)))
  }
}
