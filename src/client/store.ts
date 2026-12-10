import { create } from 'zustand'
import { emptyModel, ROOT, type Model, type Vec3 } from '../shared/model'
import type { Operation } from '../shared/ops'

export interface Pose {
  position: Vec3
  target: Vec3
}

export type Mode =
  | { kind: 'select' }
  | { kind: 'connect'; from?: string[]; strandId?: string }
  | { kind: 'retarget'; connId: string; side: 'from' | 'to' }

export interface Selection {
  components: string[]
  connections?: string[]
}

export interface Director {
  fit(animate?: boolean): void
  track(): void
  followAgent(world: string | null): void
  enter(id: string): Promise<void>
  exit(): Promise<void>
  goToWorld(world: string | null): Promise<void>
  getPose(): Pose
  skip(): void
  setPose(p: Pose, animate?: boolean): void
  project(p: Vec3): [number, number]
}

export interface Toast {
  duration: number
  id: number
  kind: 'error' | 'info' | 'agent'
  text: string
  undo?: () => void
}

export interface DragState {
  clone: boolean
  ids: string[]
  anchorId: string
  cell: Vec3
  start: Vec3
}

interface ExplorerState {
  following: boolean
  resolveId: (id: string) => string
  model: Model
  world: string | null
  editable: boolean
  selection: Selection
  hover: { kind: 'component' | 'connection'; id: string } | null
  mode: Mode
  changeTypeIds: string[] | null
  insertCell: Vec3 | null
  layer: number
  hoverCell: Vec3 | null
  gridBoost: boolean
  drag: DragState | null
  director: Director | null
  transitioning: boolean
  fade: number
  toasts: Toast[]
  agentFeed: { seq: number; text: string }[]
  logAgent: (text: string) => void
  sendOp: ((op: Operation) => Promise<{ createdIds: string[] } | null>) | null

  agentPulse: Record<string, number>
  /** Until this time (ms), canvas clicks are ignored: the click that skipped a journey shouldn't also act. */
  suppressClicksUntil: number

  set: (p: Partial<ExplorerState>) => void
  select: (s: Selection) => void
  toast: (kind: Toast['kind'], text: string, undo?: () => void) => void
}

let toastId = 0
let feedSeq = 0

export const useExplorer = create<ExplorerState>((set, get) => ({
  following: false,
  model: emptyModel(),
  world: ROOT,
  resolveId: id => id,
  editable: false,
  selection: { components: [] },
  hover: null,
  mode: { kind: 'select' },
  changeTypeIds: null,
  insertCell: null,
  layer: 0,
  hoverCell: null,
  gridBoost: false,
  drag: null,
  director: null,
  transitioning: false,
  fade: 0,
  toasts: [],
  agentFeed: [],
  sendOp: null,

  agentPulse: {},
  suppressClicksUntil: 0,

  set: (p) => set(p),
  select: (s) => set({ selection: s }),
  logAgent: (text) => set({ agentFeed: [...get().agentFeed.slice(-19), { seq: ++feedSeq, text }] }),
  toast: (kind, text, undo) => {
    const id = ++toastId
    const kept = get().toasts.filter(t => t.text !== text).slice(-1)
    const duration = undo ? 6000 : kind === 'error' ? 5000 : 2400
    set({ toasts: [...kept, { id, kind, text, undo, duration }] })
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), duration)
  },
}))

export function resetExplorer(p: Partial<ExplorerState>) {
  useExplorer.setState({
    toasts: [],
    world: ROOT,
    resolveId: id => id,
    selection: { components: [] },
    hover: null,
    mode: { kind: 'select' },
    changeTypeIds: null,
    insertCell: null,
    layer: 0,
    hoverCell: null,
    drag: null,
    transitioning: false,
    fade: 0,

    agentPulse: {},
    ...p,
  })
}

if (import.meta.env.DEV) (window as unknown as { __explorer: typeof useExplorer }).__explorer = useExplorer

