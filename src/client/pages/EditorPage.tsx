import { useRendererUnavailable } from '../scene/Render'
import { streamWake } from '../wake'
import { DEFAULT_THEME } from '../../shared/themes'
import { ThemePicker } from '../editor/ThemePicker'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { fromDocument, ROOT, type ArchitectureDocument, type Model } from '../../shared/model'
import type { ChangeSet, Operation } from '../../shared/ops'
import { api, ApiError, type HistoryItem } from '../api'
import { AgentDialog, clearWaiting, isWaiting, markWaiting } from '../editor/Panels'
import { InsertPalette, LevelStepper } from '../editor/InsertPalette'
import { Inspector } from '../editor/Inspector'
import { LOGO_FACES, LOGO_FILLS, LOGO_H, LOGO_W } from '../logoMark'
import { Explorer } from '../scene/Explorer'
import { AgentLog, Breadcrumbs, FadeOverlay, Toasts } from '../scene/Hud'
import { ControlsGuide } from '../scene/ControlsGuide'
import { useShortcuts } from '../shortcuts'
import { useWorldHistory } from '../worldHistory'
import { resetExplorer, useExplorer } from '../store'
import { ProjectSync, newOpId, remapReferences } from '../sync'
import { Playback, splitChanges } from '../playback'

import { Share } from '../editor/Share'
import { uploadCard } from './PreviewCard'
import { Icon } from '../Icon'

interface ChangeMsg {
  revision: number
  entry: { createdIds?: string[]; seq: number; opId: string; actor: 'editor' | 'agent'; summary: string; kind: string }
  changes: ChangeSet
}

export function EditorPage() {
  const { id = '' } = useParams()
  // A fresh editor per project: no queue, sync state, or stream carries over between ids.
  return <ProjectEditor key={id} id={id} />
}

function ProjectEditor({ id }: { id: string }) {
  const nav = useNavigate()
  const [ready, setReady] = useState(false)
  const rendererUnavailable = useRendererUnavailable()
  const [sceneReady, setSceneReady] = useState(false)
  const [revision, setRevision] = useState(0)
  const [isPublic, setIsPublic] = useState(false)
  /** While the switch is saving, the stream's visibility updates are ignored; the save's own answer settles it. */
  const savingVisibility = useRef(false)
  const [base, setBase] = useState(location.origin)
  const [showAgent, setShowAgent] = useState(() => new URLSearchParams(location.search).get('agent') === '1')
  useEffect(() => {
    if (showAgent && location.search) window.history.replaceState(window.history.state, '', location.pathname)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [agentAt, setAgentAt] = useState<number | null>(null)
  const [agentDone, setAgentDone] = useState(false)
  const [waiting, setWaiting] = useState(() => isWaiting(id))
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(t)
  }, [])
  const agentFinished = agentDone && agentAt != null && now - agentAt < AGENT_DONE_SHOW_MS
  const agentConnected = !agentFinished && agentAt != null && now - agentAt < AGENT_IDLE_MS
  useEffect(() => {
    api.agentStatus(id).then(({ authorizedAt, agentAt }) => {
      if (authorizedAt && Date.now() - authorizedAt < APPROVAL_WAIT_MS && (!agentAt || agentAt < authorizedAt)) setWaiting(true)
    }).catch(() => {})
  }, [id])
  useEffect(() => {
    if (!(agentConnected || agentFinished) || !waiting) return
    clearWaiting(id)
    setWaiting(false)
  }, [agentConnected, agentFinished, waiting, id])
  const agentSeen = (at: number, done = false) => {
    setAgentAt(at)
    setAgentDone(done)
    setNow(Date.now())
  }
  const [history, setHistory] = useState<{ history: HistoryItem[]; canUndo: boolean }>({ history: [], canUndo: false })
  useEffect(() => {
    if (!ready) return
    let active = true
    api.history(id).then(r => { if (active) setHistory(r) }).catch(() => {})
    return () => { active = false }
  }, [id, ready, revision])
  const [conn, setConn] = useState<'live' | 'reconnecting'>('live')
  const syncRef = useRef<ProjectSync | null>(null)
  const playbackRef = useRef<Playback | null>(null)
  const theme = useExplorer(s => s.model.theme ?? DEFAULT_THEME)
  const modelName = useExplorer((s) => s.model.name)
  const following = useExplorer((s) => s.following)
  const [naming, setNaming] = useState(false)
  const nameWidth = useRef(0)
  useEffect(() => {
    if (!ready) return
    const previous = document.title
    document.title = (modelName || 'Untitled') + ' · Celesketch'
    return () => { document.title = previous }
  }, [ready, modelName])
  const fileRef = useRef<HTMLInputElement>(null)

  const present = useCallback((model: Model, extra: Partial<ReturnType<typeof useExplorer.getState>> = {}) => {
    const s = useExplorer.getState()
    const patch: Partial<ReturnType<typeof useExplorer.getState>> = { model, ...extra }
    const ids = syncRef.current?.ids
    if (ids?.size) {
      Object.assign(patch, remapReferences({
        selection: s.selection, world: s.world, hover: s.hover, mode: s.mode,
        changeTypeIds: s.changeTypeIds, drag: s.drag,
      }, ids))
    }
    const world = patch.world === undefined ? s.world : patch.world
    const sel = patch.selection ?? s.selection
    const comps = sel.components.filter((c) => model.components[c]?.parent === world)
    const connections = sel.connections?.filter(id => model.connections[id])
    if (comps.length !== sel.components.length || connections?.length !== sel.connections?.length)
      patch.selection = { components: comps, connections }
    if (world !== ROOT && !model.components[world]) patch.world = ROOT
    useExplorer.setState(patch)
  }, [])

  const fail = (e: unknown) => useExplorer.getState().toast('error', e instanceof ApiError ? e.body.message : e instanceof Error ? e.message : String(e))

  // Mutations leave this tab strictly in order (they are already shown locally), so an
  // edit that depends on an earlier one never reaches the server first. Undo and
  // visibility changes wait their turn too, so they act on everything the user has done.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())
  const enqueue = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const run = queueRef.current.then(fn, fn)
    queueRef.current = run.catch(() => {})
    return run
  }, [])

  const undo = useCallback(async (expectedSeq?: number, restored?: string) => {
    playbackRef.current?.flush()
    try {
      const r = await enqueue(() => api.undo(id, newOpId(), expectedSeq))
      const name = restored ?? r.summary.match(/^Undid #\d+: Deleted "([^"]+)"/)?.[1]
      useExplorer.getState().toast('info', name ? `Restored ${name}` : 'Edit undone')
    } catch (e) {
      useExplorer.getState().toast('error', e instanceof ApiError ? e.body.message : String(e))
    }
  }, [id, enqueue])

  const sendOp = useCallback(
    async (op: Operation, waitForSave = false) => {
      const sync = syncRef.current
      if (!sync) return null
      const deleted = op.type === 'deleteComponents' ? (op.ids.length === 1
        ? sync.view().components[op.ids[0]]?.name : `${op.ids.length} components`) : undefined
      playbackRef.current?.flush()
      let local
      try {
        local = sync.submit(op)
      } catch (e) {
        fail(e)
        return null
      }
      present(sync.view())
      const saved = enqueue(() => api.op(id, sync.outgoing(op), local.opId)).then(
        (r) => {
          // ignore replies that arrive after this editor has gone away
          if (syncRef.current === sync && sync.committed(local.opId, r.revision, r.createdIds)) present(sync.view())
          if (deleted && syncRef.current === sync) useExplorer.getState().toast('info', `Deleted ${deleted}`, () => undo(r.seq, deleted))
          return syncRef.current === sync
        },
        (e) => {
          if (syncRef.current !== sync) return
          sync.drop(local.opId)
          present(sync.view())
          fail(e)
        },
      )
      if (waitForSave && !(await saved)) return null
      return { createdIds: local.result.createdIds }
    },
    [id, present, enqueue, undo],
  )

  useShortcuts({ editable: true, onUndo: undo })
  useWorldHistory()

  useEffect(() => {
    let es: EventSource | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let trackTimer: ReturnType<typeof setTimeout> | undefined
    let latestWorld: string | null = ROOT
    let first = true
    let closed = false
    const playback = new Playback()
    playbackRef.current = playback
    const follow = (world: string | null, finished = false) => {
      if (!useExplorer.getState().following) return
      latestWorld = world
      if (trackTimer !== undefined && !finished) return
      clearTimeout(trackTimer)
      trackTimer = setTimeout(() => {
        trackTimer = undefined
        useExplorer.getState().director?.followAgent(latestWorld)
      }, finished ? 600 : 120)
    }
    const resync = () => {
      playback.clear()
      es?.close()
      open()
    }
    const open = () => {
      es = new EventSource(`/api/projects/${id}/events`)
      wake.watch(es)
      es.addEventListener('snapshot', (ev) => {
        if (closed) return
        playback.clear()
        clearTimeout(trackTimer)
        trackTimer = undefined
        const d = JSON.parse((ev as MessageEvent).data) as { revision: number; document: ArchitectureDocument; isPublic: boolean; recentOps?: { opId: string; createdIds: string[] }[]; agentAt?: number | null; agentDone?: boolean }
        setRevision(d.revision)
        if (d.agentAt) agentSeen(d.agentAt, d.agentDone)
        if (!savingVisibility.current) setIsPublic(d.isPublic)
        const model = fromDocument(d.document)
        if (first) {
          syncRef.current = new ProjectSync(model, d.revision)
          const sync = syncRef.current
          resetExplorer({ model, editable: true, sendOp, resolveId: id => sync.ids.get(id) ?? id })
          useExplorer.setState({ following: true })
          first = false
          setReady(true)
        } else {
          syncRef.current!.snapshot(model, d.revision, d.recentOps ?? [])
          present(syncRef.current!.view())
        }
        setConn('live')
      })
      es.addEventListener('agent', (ev) => {
        if (closed) return
        const d = JSON.parse((ev as MessageEvent).data) as { at: number; done?: boolean }
        if (!d.done) return agentSeen(d.at)
        playback.push([() => {
          agentSeen(d.at, true)
          follow(ROOT, true)
        }])
      })
      es.addEventListener('change', (ev) => {
        if (closed) return
        const d = JSON.parse((ev as MessageEvent).data) as ChangeMsg
        const agent = d.entry.actor === 'agent'
        const split = agent ? splitChanges(d.changes) : []
        const parts = split.length ? split : [d.changes]
        playback.push(parts.map((part, i) => () => {
          const sync = syncRef.current
          if (!sync) return
          if (i === 0 && d.revision !== sync.revision + 1) return resync()
          if (i === parts.length - 1) {
            sync.change(d.revision, d.entry.opId, d.changes, d.entry.createdIds)
            setRevision(d.revision)
          } else sync.preview(part)
          const extra: Partial<ReturnType<typeof useExplorer.getState>> = {}
          if (agent) {
            const s = useExplorer.getState()
            if (i === 0) s.logAgent(d.entry.summary)
            const now = Date.now()
            const pulse = { ...s.agentPulse }
            for (const [cid, ch] of Object.entries(part.components)) if (ch.after) pulse[cid] = now
            extra.agentPulse = pulse
          }
          present(sync.view(), extra)
          if (agent) follow(editedWorld(part))
        }), agent)
      })
      es.addEventListener('visibility', (ev) => {
        if (closed) return
        const { isPublic } = JSON.parse((ev as MessageEvent).data) as { isPublic: boolean }
        if (!savingVisibility.current) setIsPublic(isPublic)
      })
      es.onerror = () => {
        if (closed) return
        setConn('reconnecting')
        // EventSource retries on its own unless the server refused outright (401/404).
        if (es?.readyState !== EventSource.CLOSED) return
        api.project(id).then(
          () => {
            if (!closed) retry = setTimeout(() => !closed && open(), 2000)
          },
          (e) => {
            if (closed) return
            if (e instanceof ApiError && e.status === 401) nav(`/?next=/edit/${id}`)
            else if (e instanceof ApiError && e.status === 404) {
              useExplorer.getState().toast('error', 'This project was deleted')
              nav('/projects')
            } else retry = setTimeout(() => !closed && open(), 4000)
          },
        )
      }
    }
    const wake = streamWake(open)
    api
      .project(id)
      .then(({ project }) => {
        if (closed) return
        setBase(new URL(project.editorUrl).origin)
        open()
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) nav(`/?next=/edit/${id}`)
        else if (e instanceof ApiError && e.status === 404) nav('/projects')
        else if (!closed) fail(e)
      })
    return () => {
      closed = true
      clearTimeout(retry)
      wake.dispose()
      playback.clear()
      if (playbackRef.current === playback) playbackRef.current = null
      clearTimeout(trackTimer)
      es?.close()
      syncRef.current = null
    }
  }, [id, nav, sendOp, present])

  const shareMenu = useRef<HTMLDetailsElement>(null)
  const [changingVisibility, setChangingVisibility] = useState(false)
  // Clicks during a save update the wanted state, which is sent once the current request finishes,
  // so a quick on-off ends where the user left it.
  const wantedPublic = useRef(isPublic)
  const toggleVisibility = async () => {
    const next = !isPublic
    setIsPublic(next)
    wantedPublic.current = next
    if (savingVisibility.current) return
    savingVisibility.current = true
    setChangingVisibility(true)
    let saved = !next
    try {
      while (saved !== wantedPublic.current) {
        const want = wantedPublic.current
        saved = (await enqueue(() => api.setVisibility(id, want))).isPublic
      }
    } catch (e) {
      fail(e)
    } finally {
      savingVisibility.current = false
      setChangingVisibility(false)
      setIsPublic(saved)
    }
  }

  useEffect(() => {
    if (!ready || !isPublic) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void uploadCard(id, revision, controller.signal).catch(e => {
        if (!controller.signal.aborted) console.warn('Share preview unavailable', e)
      })
    }, 1500)
    return () => { clearTimeout(timer); controller.abort() }
  }, [id, revision, ready, isPublic])

  const importReplace = async (file: File) => {
    try {
      const doc = JSON.parse(await file.text())
      const r = await sendOp({ type: 'replaceDocument', document: doc })
      if (r) useExplorer.getState().toast('info', 'Imported')
    } catch (e) {
      useExplorer.getState().toast('error', 'Could not read that file: ' + String((e as Error).message))
    }
  }

  const nameField = (
    <NameField initial={modelName} minWidth={nameWidth.current} cancel={() => setNaming(false)} save={async name => {
      if (name !== modelName && !(await sendOp({ type: 'setProject', name }, true))) return false
      setNaming(false)
      return true
    }} />
  )

  return (
    <div className="editor">
      <header className="top">
        <Link className={conn === 'live' ? 'logo' : 'logo reconnecting'} to="/projects" aria-label="Back to projects"><Logo /></Link>
        {ready && <>
          {naming ? nameField : <Breadcrumbs root={<button className="crumb here" title="Rename project" onClick={e => {
            nameWidth.current = e.currentTarget.offsetWidth
            setNaming(true)
          }}>{modelName || 'Untitled'}</button>} />}
          {agentFinished
            ? <span className="agent-pill done" role="status"><span className="dot" /><Label long="Agent done" short="Done" /></span>
            : agentConnected
            ? <span className="agent-pill on" role="status"><span className="dot" /><Label long="Agent connected" short="Connected" />
              {!following && <button className="follow" onClick={() => { useExplorer.setState({ following: true }); useExplorer.getState().director?.track() }}>Follow</button>}</span>
            : <button className={'agent-pill ' + (waiting ? 'waiting' : 'off')} onClick={() => setShowAgent(true)}><span className="dot" />{waiting ? <Label long="Waiting for agent" short="Waiting" /> : <Label long="Agent not connected" short="No agent" />}</button>}
          <div className="spacer" />
          <div className="right">
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) importReplace(f)
                e.target.value = ''
              }}
            />
            <button className="icon-btn undo-toolbar" data-concealed={!history.canUndo} disabled={!history.canUndo} data-tip="Undo" aria-label="Undo" aria-keyshortcuts="Control+Z Meta+Z" onClick={() => undo()}><Icon name="undo" /></button>
            <details className="more-menu">
              <summary className="icon-btn" aria-label="More actions"><Icon name="more" /></summary>
              <div className="menu panel" onClick={e => e.currentTarget.parentElement?.removeAttribute('open')}>
                <ThemePicker value={theme} onChange={next => void sendOp({ type: 'setProject', theme: next })} />
                <a className="row" href={`/api/projects/${id}/export`}>Export</a>
                <button className="row" onClick={() => fileRef.current?.click()}>Import</button>
                {isPublic && <a className="row" href={`/p/${id}`} target="_blank" rel="noreferrer">Open<span className="end"><Icon name="ext" /></span></a>}
                <button className="row undo-menu" disabled={!history.canUndo} onClick={() => undo()}>Undo</button>
              </div>
            </details>
            <Share menu={shareMenu} name={modelName} url={base + '/p/' + id}
              isPublic={isPublic} busy={changingVisibility} onTogglePublic={toggleVisibility} />
          </div>
        </>}
      </header>
      <div className="editor-body">
        <div className="stage">
          {ready && <div className="scene-fade quick" data-ready={sceneReady || (ready && rendererUnavailable)}><Explorer onReady={() => setSceneReady(true)} /></div>}
          <SceneLoading done={sceneReady || (ready && rendererUnavailable)} />
          {ready && <ControlsGuide />}
          <FadeOverlay />
          {ready && <><InsertPalette /><LevelStepper /><Inspector /><AgentLog /></>}
        </div>
      </div>
      <Toasts />
      {showAgent && <AgentDialog projectId={id} base={base} onClose={() => setShowAgent(false)} onCopied={() => { markWaiting(id); setWaiting(true) }} />}
    </div>
  )
}

function NameField({ initial, minWidth, save, cancel }: {
  initial: string
  /** Width of the name it replaces, so starting to rename never moves the rest of the bar. */
  minWidth: number
  save: (name: string) => Promise<boolean>
  cancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const finished = useRef(false)
  const submit = async () => {
    if (finished.current) return
    finished.current = true
    if (!(await save(value.trim()))) finished.current = false
  }
  return <form className="project-naming" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); void submit() }}>
    <input autoFocus style={{ width: (Math.max(4, value.length) + 1) + 'ch', minWidth }} aria-label="Project name" placeholder="Untitled" value={value}
      onFocus={e => e.target.select()} onChange={e => setValue(e.target.value)}
      onBlur={() => void submit()}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          void submit()
        }
        if (e.key === 'Escape' && !finished.current) {
          finished.current = true
          cancel()
        }
      }} />
  </form>
}

function editedWorld(changes: ChangeMsg['changes']): string | null {
  let world: string | null | undefined
  for (const ch of Object.values(changes.components)) {
    const c = ch.after ?? ch.before
    if (c) world = c.parent
  }
  if (world !== undefined) return world
  const model = useExplorer.getState().model
  for (const ch of Object.values(changes.connections)) {
    const end = (ch.after ?? ch.before)?.from
    if (end) world = 'componentId' in end ? model.components[end.componentId]?.parent ?? ROOT : end.parent
  }
  return world ?? useExplorer.getState().world
}

function Label({ long, short }: { long: string; short: string }) {
  return <><span className="hide-on-phone">{long}</span><span className="phone-only-inline">{short}</span></>
}

const AGENT_IDLE_MS = 5 * 60_000
const AGENT_DONE_SHOW_MS = 60 * 60_000
const APPROVAL_WAIT_MS = 15 * 60_000

export function Logo() {
  return (
    <svg width="32" height="28" viewBox={`-0.2 -0.2 ${LOGO_W + 0.4} ${LOGO_H + 0.4}`} aria-hidden>
      {LOGO_FACES.map(([face, points], i) => (
        <polygon key={i} points={points.join(' ')} fill={LOGO_FILLS[face]} stroke="currentColor" strokeWidth="0.12" strokeLinejoin="round" />
      ))}
    </svg>
  )
}

export function SceneLoading({ done }: { done: boolean }) {
  return <div className="loading scene-loading" data-done={done} aria-hidden={done}>
    <Logo />
    <i className="loading-bar" />
    <span className="meta" role="status">Loading project</span>
  </div>
}
