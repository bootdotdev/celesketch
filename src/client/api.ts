import type { ArchitectureDocument } from '../shared/model'
import type { Operation } from '../shared/ops'
import { apiUrls } from '../shared/apiUrls'

export interface ApiErrorBody {
  code: string
  message: string
  issues?: { severity: string; message: string; ids?: string[] }[]
}

export class ApiError extends Error {
  body: ApiErrorBody
  status: number
  constructor(status: number, body: ApiErrorBody) {
    super(body.message)
    this.body = body
    this.status = status
  }
}

// Any write drops every prefetched GET, since it may have changed what they contain.
const PREFETCH_TTL = 10_000
/** Hover must rest this long before prefetching, so sweeping the pointer down a list doesn't fetch every row. */
const HOVER_DELAY = 80
const prefetched = new Map<string, { at: number; response: Promise<Response> }>()

function prefetch(url: string) {
  const entry = prefetched.get(url)
  if (entry && performance.now() - entry.at < PREFETCH_TTL) return
  const response = fetch(url, { credentials: 'same-origin' })
  response.catch(() => { if (prefetched.get(url)?.response === response) prefetched.delete(url) })
  prefetched.set(url, { at: performance.now(), response })
}

export function prefetchOnIntent(url: string) {
  const start = () => prefetch(url)
  const cancel = () => { clearTimeout(hoverTimers.get(url)); hoverTimers.delete(url) }
  return {
    onPointerEnter: () => { cancel(); hoverTimers.set(url, setTimeout(() => { hoverTimers.delete(url); start() }, HOVER_DELAY)) },
    onPointerLeave: cancel,
    onFocus: start,
    onTouchStart: start,
  }
}
const hoverTimers = new Map<string, ReturnType<typeof setTimeout>>()

function takePrefetched(url: string) {
  const entry = prefetched.get(url)
  prefetched.delete(url)
  return entry && performance.now() - entry.at < PREFETCH_TTL ? entry.response.catch(() => undefined) : undefined
}

// The account store registers here (rather than this module importing it) to clear the user on any 401.
let unauthorized = () => {}
export function onUnauthorized(handler: () => void) { unauthorized = handler }

async function req<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  if (method !== 'GET') prefetched.clear()
  const res = (method === 'GET' && await takePrefetched(url)) || await fetch(url, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    signal,
  })
  if (res.status === 401) unauthorized()
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, json.error ?? { code: 'http', message: res.statusText })
  return json as T
}

export interface UserInfo {
  id: string
  email: string
}

export interface ProjectStars {
  stars: number
  starred: boolean | null
}

export interface DiscoverProject extends ProjectStars {
  id: string
  name: string
  description: string | null
  components: number
  connections: number
}

export interface ProjectSummary {
  id: string
  name: string
  description?: string
  revision: number
  updatedAt: string
  components: number
  connections: number
  isPublic: boolean
  editorUrl: string
  publicUrl: string
}

export interface OpResult {
  revision: number
  seq: number
  summary: string
  createdIds: string[]
}

export interface HistoryItem {
  seq: number
  kind: 'op' | 'undo'
  actor: 'editor' | 'agent'
  at: string
  summary: string
  undoneBy?: number
  undoes?: number
  changed: number
}

export const api = {
  me: () => req<{ user: UserInfo | null; mcpUrl: string }>('GET', '/api/me'),
  auth: (action: string, payload: Record<string, string | boolean>) => req('POST', '/api/auth/' + action, payload),
  logout: () => req('POST', '/api/auth/logout'),
  deleteAccount: (confirm: string) => req('DELETE', '/api/me', { confirm }),
  agentStatus: (projectId: string) => req<{ authorizedAt: number | null; agentAt: number | null }>('GET', `/api/projects/${projectId}/agent`),
  agentRequest: (id: string) => req<{ client: string | null; project: { id: string; name: string }; status: string }>('GET', `/api/agent/connect/${id}`),
  agentDecide: (id: string, decision: 'approve' | 'deny') => req<{ status: string }>('POST', `/api/agent/connect/${id}/${decision}`),
  discover: (cursor: string | null, signal: AbortSignal) => req<{ projects: DiscoverProject[]; nextCursor: string | null }>(
    'GET', apiUrls.discover(cursor), undefined, signal),
  setStar: (id: string, starred: boolean) => req<ProjectStars>('PUT', `/api/projects/${id}/star`, { starred }),
  projects: () => req<{ projects: (ProjectSummary & ProjectStars)[] }>('GET', apiUrls.projects),
  createProject: (name?: string) => req<ProjectSummary>('POST', '/api/projects', { name }),
  importProject: (document: unknown) => req<ProjectSummary>('POST', '/api/projects/import', { document }),
  deleteProject: (id: string) => req('DELETE', `/api/projects/${id}`),
  project: (id: string) => req<{ project: ProjectSummary; document: ArchitectureDocument }>('GET', `/api/projects/${id}`),
  op: (id: string, op: Operation, opId: string) => req<OpResult>('POST', `/api/projects/${id}/ops`, { op, opId }),
  undo: (id: string, opId: string, expectedSeq?: number) => req<OpResult>('POST', `/api/projects/${id}/undo`, { opId, expectedSeq }),
  history: (id: string) => req<{ revision: number; canUndo: boolean; history: HistoryItem[] }>('GET', `/api/projects/${id}/history`),
  setVisibility: (id: string, isPublic: boolean) =>
    req<{ isPublic: boolean }>('PUT', `/api/projects/${id}/visibility`, { isPublic }),
  publicProject: (id: string) => req<ProjectStars & { id: string; revision: number; updatedAt: string; document: ArchitectureDocument; isOwner: boolean }>('GET', apiUrls.publicProject(id)),
}
